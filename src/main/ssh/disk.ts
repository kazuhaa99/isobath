import { randomUUID } from 'node:crypto';
import type { ClientChannel } from 'ssh2';
import type { DiskInfo, DiskScan, DiskStart, ScanEntry, ScanState, ScanStep } from '../../shared/disk';
import type { SftpLink } from '../files/sftp';
import { UserError } from '../ipc/router';
import { decodeInto, viaSh } from './quote';
import { runText } from './remote';

/** Глубже не показываем: слои Docker лежат как раз на пятом уровне. */
const DEPTH = 5;
/** Мелочь глубоко внутри на карте не видна, она учтена в размере папки над ней. */
const SMALL = 256 * 1024;
const MAX_ENTRIES = 20_000;
const MAX_DENIED = 500;
const STEP = 400;

/* Только настоящие папки: в контейнерах отдельным диском числятся и файлы вроде /etc/hosts. */
const DISKS = `
export LC_ALL=C
df -Pkl 2>/dev/null | tail -n +2 | while read -r dev total used free share mount; do
  [ -d "$mount" ] && echo "$dev $total $used $free $mount"
done`;

export function parseDisks(text: string): DiskInfo[] {
  const seen = new Set<string>();
  const disks: DiskInfo[] = [];
  for (const line of text.split('\n')) {
    const match = /^(\S+) (\d+) (\d+) (\d+) (\/.*)$/.exec(line);
    if (!match) continue;
    const [, device = '', total, used, free, mount = '/'] = match;
    const bytes = (value: string | undefined): number => Number(value) * 1024;
    /* Временные диски в памяти, образы snap и загрузочный раздел человеку ни к чему. */
    if (mount !== '/' && (!device.startsWith('/dev/') || device.startsWith('/dev/loop') || bytes(total) < 1024 ** 3 || seen.has(device))) continue;
    seen.add(device);
    disks.push({ mount, total: bytes(total), used: bytes(used), free: bytes(free) });
  }
  return disks.sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : b.total - a.total));
}

/* exec оставляет тот же номер процесса, поэтому подсчёт можно остановить точно, а не ждать, пока он сам заметит обрыв. */
const scanScript = (mount: string): string => `
: isobath disk-map
export LC_ALL=C
${decodeInto('mount', mount)}
zero=
du -0 -d0 /dev/null >/dev/null 2>&1 && zero=-0
echo "$$ $zero"
if command -v ionice >/dev/null 2>&1; then exec ionice -c3 nice -n 19 du -xk $zero -d ${DEPTH} -- "$mount"; fi
exec nice -n 19 du -xk $zero -d ${DEPTH} -- "$mount"`;

/** Разбирает вывод du по мере поступления. */
export class ScanReader {
  pid: number | null = null;
  private rest: Buffer = Buffer.alloc(0);
  private separator = 10;

  push(chunk: Buffer): ScanEntry[] {
    let data = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    if (this.pid === null) {
      const end = data.indexOf(10);
      if (end < 0) {
        this.rest = data;
        return [];
      }
      const [pid, zero] = data.toString('latin1', 0, end).trim().split(' ');
      this.pid = Number(pid);
      if (zero === '-0') this.separator = 0;
      data = data.subarray(end + 1);
    }
    const entries: ScanEntry[] = [];
    let start = 0;
    for (let end = data.indexOf(this.separator); end >= 0; end = data.indexOf(this.separator, start)) {
      const match = /^(\d+)\t(\/[^]*)$/.exec(data.toString('utf8', start, end));
      if (match) entries.push([match[2] ?? '/', Number(match[1]) * 1024]);
      start = end + 1;
    }
    this.rest = Buffer.from(data.subarray(start));
    return entries;
  }
}

/** GNU du заключает имя в кавычки по правилам оболочки: 'a', "won't", 'a'$'\n''b'. */
export function deniedPath(line: string): string | null {
  const quoted = /^du: .*?((?:\$?'(?:[^'\\]|\\.)*'|"[^"]*"|\\')+): Permission denied$/.exec(line)?.[1];
  if (!quoted) return /^du: (\/.*): Permission denied$/.exec(line)?.[1] ?? null;
  const path = quoted.replace(/\$'((?:[^'\\]|\\.)*)'|'([^']*)'|"([^"]*)"|\\'/g, (_all, coded?: string, plain?: string, double?: string) => {
    if (coded !== undefined) return coded.replace(/\\([0-7]{3}|.)/g, (_one, code: string) => (code.length === 3 ? String.fromCharCode(parseInt(code, 8)) : ({ n: '\n', t: '\t', r: '\r' }[code] ?? code)));
    return plain ?? double ?? "'";
  });
  return path.startsWith('/') ? path : null;
}

const depthOf = (path: string, mount: string): number => path.split('/').filter(Boolean).length - mount.split('/').filter(Boolean).length;

/** Подсчёт папок одного сервера. Одновременно идёт только один. */
export class DiskScanner {
  private scan: DiskScan | null;
  private stop_: ((state: ScanState) => void) | null = null;

  constructor(private readonly link: SftpLink, last: DiskScan | null, private readonly events: { step(step: ScanStep): void; done(scan: DiskScan): void }) {
    this.scan = last;
  }

  async info(): Promise<DiskStart> {
    const disks = this.link.online ? parseDisks(await runText(this.link.connection, DISKS).catch(() => '')) : [];
    return { disks: disks.length || !this.scan ? disks : [this.scan.disk], scan: this.scan };
  }

  async start(mount: string): Promise<void> {
    const client = this.link.connection;
    const disk = parseDisks(await runText(client, DISKS)).find((one) => one.mount === mount);
    if (!disk) throw new UserError({ code: 'not-found', message: 'Этот диск на сервере не найден.' });
    this.stop();
    const scan: DiskScan = { id: randomUUID(), disk, state: 'running', at: Date.now(), entries: [], denied: [], deniedTotal: 0 };
    this.scan = scan;

    await new Promise<void>((resolve, reject) => {
      client.exec(viaSh(scanScript(mount)), (error, channel) => {
        if (error) {
          scan.state = 'failed';
          return reject(new UserError({ code: 'unknown', message: 'Сервер не дал посчитать размеры папок.' }));
        }
        this.follow(scan, channel);
        resolve();
      });
    });
  }

  /** Останавливает du на сервере и оставляет то, что уже посчитано. */
  stop(): void {
    this.stop_?.('stopped');
  }

  private follow(scan: DiskScan, channel: ClientChannel): void {
    const reader = new ScanReader();
    let sent = 0;
    let errors = '';
    let finished = false;
    let over = false;

    const publish = (): void => {
      const { id, state, at, denied, deniedTotal } = scan;
      this.events.step({ id, state, at, denied, deniedTotal, from: sent, entries: scan.entries.slice(sent) });
      sent = scan.entries.length;
    };
    const timer = setInterval(publish, STEP);
    const end = (state: ScanState): void => {
      if (over) return;
      over = true;
      clearInterval(timer);
      this.stop_ = null;
      scan.state = state;
      scan.at = Date.now();
      publish();
      if (state === 'done') this.events.done(scan);
    };
    this.stop_ = (state) => {
      end(state);
      if (reader.pid && this.link.online) void runText(this.link.connection, `kill ${reader.pid}`).catch(() => undefined);
      channel.close();
    };

    channel.on('data', (chunk: Buffer) => {
      for (const entry of reader.push(chunk)) {
        const [path, size] = entry;
        if (over || scan.entries.length >= MAX_ENTRIES || (size < SMALL && depthOf(path, scan.disk.mount) > 2)) continue;
        scan.entries.push(entry);
      }
    });
    channel.stderr.setEncoding('utf8');
    channel.stderr.on('data', (chunk: string) => {
      const lines = (errors + chunk).split('\n');
      errors = (lines.pop() ?? '').slice(-8192);
      for (const line of lines) {
        const path = deniedPath(line);
        if (!path || over) continue;
        scan.deniedTotal += 1;
        if (scan.denied.length < MAX_DENIED) scan.denied.push(path);
      }
    });
    /* du завершается с ошибкой, если хоть куда-то не пустили. Это всё равно законченный подсчёт. */
    channel.on('exit', (code: number | null) => { finished = code === 0 || code === 1; });
    channel.on('close', () => {
      if (finished) return end('done');
      /* При обрыве канал закрывается чуть раньше самой связи. */
      setTimeout(() => end(this.link.online ? 'failed' : 'lost'), 200);
    });
  }
}
