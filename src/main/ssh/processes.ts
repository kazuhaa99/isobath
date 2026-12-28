import type { Client } from 'ssh2';
import type { ProcessLoad } from '../../shared/disk';
import { viaSh } from './quote';

/* Время каждого процесса с его запуска. Нагрузку считаем сами по двум замерам: ps показал бы среднее за всю жизнь процесса. */
const PROCESSES = `
: isobath processes
export LC_ALL=C
[ -r /proc/stat ] || exit 0
while :; do
  head -n1 /proc/stat
  cat /proc/[0-9]*/stat 2>/dev/null | awk '{ p = match($0, /[)] [A-Za-z] /); if (p) { split(substr($0, p + 2), f, " "); a = index($0, "("); print $1, f[12] + f[13], substr($0, a + 1, p - a - 1) } }'
  echo .
  sleep 3
done`;

const TOP = 5;

interface Sample {
  total: number;
  processes: Map<string, { name: string; ticks: number }>;
}

export function parseProcesses(block: string): Sample {
  const lines = block.split('\n');
  const total = (lines.find((line) => line.startsWith('cpu ')) ?? '').trim().split(/\s+/).slice(1, 9).reduce((sum, value) => sum + Number(value), 0);
  const processes: Sample['processes'] = new Map();
  for (const line of lines) {
    const match = /^(\d+) (\d+) (.+)$/.exec(line);
    if (match) processes.set(match[1] ?? '', { name: match[3] ?? '', ticks: Number(match[2]) });
  }
  return { total, processes };
}

/** Кто занимал процессор между двумя замерами. Процессы с одним именем складываем. */
export function busiest(before: Sample, now: Sample): ProcessLoad[] {
  const elapsed = now.total - before.total;
  if (!(elapsed > 0)) return [];
  const sums = new Map<string, ProcessLoad>();
  for (const [pid, { name, ticks }] of now.processes) {
    const old = before.processes.get(pid);
    const sum = sums.get(name) ?? { name, count: 0, cpu: 0 };
    sum.count += 1;
    /* Номер мог достаться другому процессу, тогда прежний замер не годится. */
    if (old?.name === name && ticks >= old.ticks) sum.cpu += (ticks - old.ticks) / elapsed;
    sums.set(name, sum);
  }
  return [...sums.values()].filter(({ cpu }) => cpu >= 0.0005).sort((a, b) => b.cpu - a.cpu).slice(0, TOP);
}

/** Следит за программами, пока открыто окно нагрузки. Возвращает, как остановить. */
export function watchProcesses(client: Client, listener: (list: ProcessLoad[]) => void): () => void {
  let stopped = false;
  let close = (): void => undefined;
  client.exec(viaSh(PROCESSES), (error, channel) => {
    if (error) return;
    if (stopped) return void channel.close();
    close = () => channel.close();
    let buffer = '';
    let before: Sample | null = null;
    channel.setEncoding('utf8');
    channel.stderr.resume();
    channel.on('data', (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.indexOf('\n.\n'); end >= 0; end = buffer.indexOf('\n.\n')) {
        const now = parseProcesses(buffer.slice(0, end));
        buffer = buffer.slice(end + 3);
        if (before && !stopped) listener(busiest(before, now));
        before = now;
      }
      if (buffer.length > 4_000_000) buffer = '';
    });
  });
  return () => {
    stopped = true;
    close();
  };
}
