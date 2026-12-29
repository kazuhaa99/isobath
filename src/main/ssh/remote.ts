import type { Client } from 'ssh2';
import type { DiskCategory, ServerFacts, ServerStats } from '../../shared/servers';
import { viaSh } from './quote';

/** Запускает команду и отдаёт её вывод целиком. Только для коротких ответов. */
export function runText(client: Client, script: string, timeout = 10_000, limit = 64 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    client.exec(viaSh(script), (error, channel) => {
      if (error) return reject(error);
      const chunks: Buffer[] = [];
      let size = 0;
      const timer = setTimeout(() => channel.destroy(), timeout);
      channel.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size <= limit) chunks.push(chunk);
        else channel.destroy();
      });
      channel.stderr.resume();
      channel.on('close', () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
    });
  });
}

/** Выполняет готовую команду и возвращает код вместе с выводом. Код пуст, если она не успела или оборвалась. */
export function runCommand(client: Client, command: string, { input = null, timeout, limit }: { input?: string | null; timeout: number; limit: number }): Promise<{ code: number | null; out: string; said: string }> {
  return new Promise((resolve, reject) => {
    client.exec(command, (error, channel) => {
      if (error) return reject(error);
      const chunks: Buffer[] = [];
      let size = 0;
      let said = '';
      let code: number | null = null;
      const timer = setTimeout(() => channel.destroy(), timeout);
      channel.on('data', (chunk: Buffer) => {
        if (size < limit) chunks.push(chunk.subarray(0, limit - size));
        size += chunk.length;
      });
      channel.stderr.on('data', (chunk: Buffer) => { said = (said + chunk.toString('utf8')).slice(-4096); });
      channel.on('exit', (exit: number | null) => { code = exit; });
      channel.on('close', () => {
        clearTimeout(timer);
        resolve({ code, out: Buffer.concat(chunks).toString('utf8'), said });
      });
      channel.end(input === null ? '' : `${input}\n`);
    });
  });
}

/* sudo здесь не запускается: смотрим только, есть ли он и входит ли пользователь в нужную группу. */
const FACTS = `
echo "os=$(uname -s 2>/dev/null)"
echo "uid=$(id -u 2>/dev/null)"
echo "groups=$(id -Gn 2>/dev/null)"
echo "shell=\${SHELL##*/}"
command -v sudo >/dev/null 2>&1 && echo sudo=1
command -v pwsh >/dev/null 2>&1 && echo pwsh=1
echo "cores=$(nproc 2>/dev/null)"
echo "clock=$(date '+%s %z' 2>/dev/null)"
exit 0`;

/** Часы сервера: на сколько они расходятся с нашими и в каком он поясе. */
export function parseClock(text: string | undefined, now: number): ServerFacts['clock'] {
  const match = /^(\d{9,11}) ([+-])(\d\d)(\d\d)$/.exec(text ?? '');
  if (!match) return null;
  const zone = (Number(match[3]) * 60 + Number(match[4])) * (match[2] === '-' ? -1 : 1);
  const skew = Number(match[1]) * 1000 - now;
  /* Секунда-другая – это дорога до сервера, а не ошибка часов. */
  return { zone, skew: Math.abs(skew) < 3000 ? 0 : skew };
}

export function parseFacts(text: string, now = Date.now()): ServerFacts {
  const values = new Map(text.split('\n').map((line) => {
    const at = line.indexOf('=');
    return [line.slice(0, at), line.slice(at + 1).trim()] as const;
  }));
  const clean = (value: string | undefined, fallback: string): string => (value && /^[\w.+-]{1,32}$/.test(value) ? value : fallback);
  const groups = (values.get('groups') ?? '').split(/\s+/);
  const admin = values.get('uid') === '0' ? 'root' : values.has('sudo') && groups.some((group) => ['sudo', 'wheel', 'admin'].includes(group)) ? 'sudo' : 'none';
  return { os: clean(values.get('os'), ''), shell: clean(values.get('shell'), 'оболочка'), admin, pwsh: values.has('pwsh'), cores: Number(values.get('cores')) || null, clock: parseClock(values.get('clock'), now) };
}

export const readFacts = async (client: Client): Promise<ServerFacts> => parseFacts(await runText(client, FACTS));

/* Один тихий процесс на сервере вместо новой команды каждые три секунды. Обрыв связи его завершает. */
const STATS = `
: isobath stats
export LC_ALL=C
[ -r /proc/stat ] || exit 0
while :; do
  head -n1 /proc/stat
  grep -E "^(MemTotal|MemAvailable):" /proc/meminfo
  df -Pk / | tail -n1
  echo .
  sleep 3
done`;

interface CpuSample {
  idle: number;
  total: number;
}

export function parseStats(block: string, previous: CpuSample | null, now: number): { stats: ServerStats; sample: CpuSample | null } {
  const lines = block.split('\n');
  const find = (start: string): string => lines.find((line) => line.startsWith(start)) ?? '';

  const ticks = find('cpu ').trim().split(/\s+/).slice(1, 9).map(Number);
  const sample = ticks.length >= 4 && ticks.every(Number.isFinite) ? { idle: (ticks[3] ?? 0) + (ticks[4] ?? 0), total: ticks.reduce((sum, value) => sum + value, 0) } : null;
  const elapsed = sample && previous ? sample.total - previous.total : 0;
  const cpu = sample && previous && elapsed > 0 ? Math.min(1, Math.max(0, 1 - (sample.idle - previous.idle) / elapsed)) : null;

  const kilobytes = (line: string): number => Number(/(\d+)\s*kB/.exec(line)?.[1] ?? NaN) * 1024;
  const total = kilobytes(find('MemTotal:'));
  const available = kilobytes(find('MemAvailable:'));

  const disk = /\s(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+\/$/.exec(lines.find((line) => line.endsWith(' /')) ?? '');
  const [size, used, free] = (disk ?? []).slice(1).map((value) => Number(value) * 1024);

  return {
    sample,
    stats: {
      at: now,
      cpu,
      memory: total > 0 && available >= 0 ? { total, used: Math.max(0, total - available) } : null,
      disk: size && used !== undefined && free !== undefined ? { total: size, used, free } : null,
    },
  };
}

/** Показатели раз в три секунды, пока жива связь. */
export function watchStats(client: Client, listener: (stats: ServerStats) => void): void {
  client.exec(viaSh(STATS), (error, channel) => {
    if (error) return;
    let buffer = '';
    let sample: CpuSample | null = null;
    channel.setEncoding('utf8');
    channel.stderr.resume();
    channel.on('data', (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.indexOf('\n.\n'); end >= 0; end = buffer.indexOf('\n.\n')) {
        const parsed = parseStats(buffer.slice(0, end), sample, Date.now());
        buffer = buffer.slice(end + 3);
        sample = parsed.sample;
        listener(parsed.stats);
      }
      if (buffer.length > 16_384) buffer = '';
    });
  });
}

const FOLDERS: Record<DiskCategory, string[]> = {
  system: ['/usr', '/opt', '/boot', '/etc', '/var/cache', '/var/lib/apt', '/var/lib/dpkg', '/var/lib/snapd'],
  docker: ['/var/lib/docker', '/var/lib/containerd'],
  data: ['/var/www', '/srv', '/data', '/var/lib/postgresql', '/var/lib/mysql', '/var/lib/mongodb', '/var/lib/redis', '/var/lib/clickhouse'],
  logs: ['/var/log'],
  home: ['/home', '/root'],
};

/*
 * Пути постоянные, поэтому подстановка безопасна. Папки на других дисках и ссылки пропускаем,
 * приоритет самый низкий, чтобы подсчёт не мешал работе сервера.
 */
const DISK = `
: isobath disk
export LC_ALL=C
low="nice -n 19"
command -v ionice >/dev/null 2>&1 && low="ionice -c3 nice -n 19"
root=$(stat -c %d / 2>/dev/null)
for dir in ${Object.values(FOLDERS).flat().join(' ')}; do
  [ -d "$dir" ] && [ ! -L "$dir" ] || continue
  [ "$(stat -c %d "$dir" 2>/dev/null)" = "$root" ] || continue
  size=$($low du -xsk "$dir" 2>/dev/null) && echo "ok $size" || echo "part $size"
done`;

/** Папки, в которые пустили не везде, не считаем: их размер был бы неправдой. */
export function parseDiskParts(text: string): Partial<Record<DiskCategory, number>> {
  const parts: Partial<Record<DiskCategory, number>> = {};
  for (const line of text.split('\n')) {
    const match = /^ok (\d+)\s+(\/\S+)$/.exec(line);
    if (!match) continue;
    const category = (Object.keys(FOLDERS) as DiskCategory[]).find((name) => FOLDERS[name].includes(match[2] ?? ''));
    if (category) parts[category] = (parts[category] ?? 0) + Number(match[1]) * 1024;
  }
  return parts;
}

export const measureDisk = async (client: Client): Promise<Partial<Record<DiskCategory, number>>> => parseDiskParts(await runText(client, DISK, 10 * 60_000));

