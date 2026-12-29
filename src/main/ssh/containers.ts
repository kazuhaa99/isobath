import type { Client } from 'ssh2';
import type { Container, ContainerAction, ContainersView, ContainerState } from '../../shared/containers';
import type { Raised } from '../../shared/ipc';
import type { SftpLink } from '../files/sftp';
import { UserError } from '../ipc/router';
import { quote, viaSh } from './quote';
import { runCommand } from './remote';
import { asRoot, trySudo } from './sudo';

const PATHS = 'export LC_ALL=C PATH="$PATH:/usr/bin:/usr/local/bin:/snap/bin"';
const FIELDS = '{{.ID}}\\t{{.State}}\\t{{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}\\t{{.Label "com.docker.compose.project"}}';

/* Один процесс, пока открыто окно. Список приходит сразу, а нагрузка следом: её Docker меряет пару секунд. */
const WATCH = `
: isobath containers
${PATHS}
command -v docker >/dev/null 2>&1 || { printf 'none\\n.\\n'; exit 0; }
while :; do
  if said=$(docker ps -a --no-trunc --format ${quote(FIELDS)} 2>&1); then
    printf 'list\\n%s\\n.\\n' "$said" || exit 0
    printf 'stats\\n%s\\n.\\n' "$(docker stats --no-stream --no-trunc --format ${quote('{{.ID}}\\t{{.CPUPerc}}\\t{{.MemUsage}}')} 2>/dev/null)" || exit 0
  else
    printf 'error\\n%s\\n.\\n' "$(printf '%s' "$said" | head -c 600)" || exit 0
  fi
  sleep 2
done`;

const STATES: readonly string[] = ['running', 'exited', 'restarting', 'paused', 'created', 'dead', 'removing'];
const MAX = 500;

/** «0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 5432/tcp» → «8080 → 80». Закрытые снаружи порты не нужны. */
export function parsePorts(text: string): string[] {
  const open = text.split(', ').flatMap((one) => {
    const match = /^(.*):([\d-]+)->([\d-]+)\/(\w+)$/.exec(one);
    if (!match) return [];
    const [, host = '', outer = '', inner = '', protocol = ''] = match;
    const local = /^(127\.|\[?::1\]?$)/.test(host) ? 'только сервер: ' : '';
    return [`${local}${outer === inner ? outer : `${outer} → ${inner}`}${protocol === 'tcp' ? '' : ` ${protocol}`}`];
  });
  return [...new Set(open)];
}

const UNITS: Record<string, number> = { B: 1, KB: 1e3, KIB: 1024, MB: 1e6, MIB: 1024 ** 2, GB: 1e9, GIB: 1024 ** 3, TB: 1e12, TIB: 1024 ** 4 };

export function parseContainers(block: string): Container[] {
  return block.split('\n').flatMap((line): Container[] => {
    const parts = line.split('\t');
    const [id = '', state = '', name = '', image = '', status = '', ports = '', project = ''] = parts;
    if (parts.length !== 7 || !/^[0-9a-f]{64}$/.test(id)) return [];
    const health = /\((healthy|unhealthy|health: starting)\)/.exec(status)?.[1];
    return [{
      id,
      name: name.split(',')[0] ?? '',
      image: image.replace(/^sha256:([0-9a-f]{12}).*$/, '$1'),
      state: STATES.includes(state) ? (state as ContainerState) : 'unknown',
      health: health === 'health: starting' ? 'starting' : ((health as 'healthy' | 'unhealthy' | undefined) ?? null),
      exitCode: Number(/^(?:Exited|Restarting) \((\d+)\)/.exec(status)?.[1] ?? NaN) >= 0 ? Number(/\((\d+)\)/.exec(status)?.[1]) : null,
      since: status.replace(/^(Up|Exited|Restarting|Created|Dead)\s*/, '').replace(/\([^)]*\)/g, '').replace(/\s+ago$/, '').trim(),
      ports: parsePorts(ports),
      project: project || null,
      cpu: null,
      memory: null,
    }];
  }).slice(0, MAX);
}

export function parseUsage(block: string): Map<string, { cpu: number | null; memory: number | null }> {
  return new Map(block.split('\n').flatMap((line) => {
    const [id = '', cpu = '', memory = ''] = line.split('\t');
    if (!/^[0-9a-f]{64}$/.test(id)) return [];
    const size = /^([\d.]+)\s*([KMGT]?i?B)\b/i.exec(memory);
    const share = /^([\d.]+)%$/.exec(cpu);
    return [[id, { cpu: share ? Number(share[1]) / 100 : null, memory: size ? Math.round(Number(size[1]) * (UNITS[(size[2] ?? '').toUpperCase()] ?? NaN)) || 0 : null }] as const];
  }));
}

const isDown = (said: string): boolean => /docker daemon|docker API|is the docker/i.test(said);

/** Контейнеры одного сервера. Команды идут от имени пользователя, а через sudo – только после его согласия. */
export class Containers {
  private root: { password: string | null } | null = null;
  private stop: (() => void) | null = null;
  private usage = new Map<string, { cpu: number | null; memory: number | null }>();

  constructor(private readonly link: SftpLink, private readonly show: (view: ContainersView) => void) {}

  /** Пароль, который уже подошёл к sudo: второй раз его не спрашиваем. */
  get password(): string | null {
    return this.root?.password ?? null;
  }

  lower(): void {
    this.root = null;
    if (this.stop) this.watch(true);
  }

  forget(): void {
    this.root = null;
  }

  watch(on: boolean): void {
    this.stop?.();
    this.stop = null;
    if (on && this.link.online) this.stop = this.follow(this.link.connection);
  }

  async raise(passwords: (string | null)[]): Promise<Raised> {
    const client = this.link.connection;
    const result = await trySudo(client, 'docker ps -q', passwords, isDown, 'sudo не разрешает вам управлять Docker.');
    if (typeof result === 'string') return result;
    this.root = result;
    if (this.stop) this.watch(true);
    return 'on';
  }

  async act(id: string, action: ContainerAction): Promise<void> {
    const { code, out } = await this.docker(`${action} ${id}`, 90_000);
    if (code === 0) return;
    const said = out.trim().split('\n').at(-1)?.replace(/^Error response from daemon: /, '').slice(0, 300);
    throw new UserError({ code: 'unknown', message: code === null ? 'Docker не ответил вовремя. Посмотрите состояние контейнера в списке.' : `Docker отказал: ${said || 'без объяснения'}` });
  }

  /** Конец журнала. Обрезаем на сервере: журнал бывает на гигабайты. */
  async logs(id: string): Promise<string> {
    const { code, out } = await this.docker(`logs --tail 500 ${id}`, 20_000, ' | tail -c 200000');
    if (code === null) throw new UserError({ code: 'unknown', message: 'Журнал не пришёл вовремя. Повторите.' });
    return out;
  }

  private docker(args: string, timeout: number, after = ''): Promise<{ code: number | null; out: string }> {
    const script = `${PATHS}; docker ${args} 2>&1${after}`;
    return runCommand(this.link.connection, this.root ? asRoot(script, this.root.password) : viaSh(script), { input: this.root?.password ?? null, timeout, limit: 512 * 1024 });
  }

  private follow(client: Client): () => void {
    const { root } = this;
    let stopped = false;
    let close = (): void => undefined;
    let list: Container[] = [];
    const publish = (): void => this.show({ kind: 'list', sudo: root !== null, list: list.map((one) => ({ ...one, ...(one.state === 'running' ? this.usage.get(one.id) : {}) })) });

    client.exec(root ? asRoot(WATCH, root.password) : viaSh(WATCH), (error, channel) => {
      if (error) return;
      if (stopped) return void channel.close();
      close = () => channel.close();
      let buffer = '';
      channel.setEncoding('utf8');
      channel.stderr.resume();
      if (root?.password != null) channel.write(`${root.password}\n`);
      channel.on('data', (chunk: string) => {
        buffer += chunk;
        for (let end = buffer.indexOf('\n.\n'); end >= 0; end = buffer.indexOf('\n.\n')) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 3);
          if (stopped) return;
          const line = block.indexOf('\n');
          const kind = line < 0 ? block : block.slice(0, line);
          const rest = line < 0 ? '' : block.slice(line + 1);
          if (kind === 'list') {
            list = parseContainers(rest);
            publish();
          } else if (kind === 'stats') {
            this.usage = parseUsage(rest);
            publish();
          } else if (kind === 'none') this.show({ kind: 'none' });
          else if (/permission denied/i.test(rest)) this.show({ kind: 'denied' });
          else this.show({ kind: 'down', message: isDown(rest) ? 'Служба Docker на сервере не запущена.' : 'Docker на сервере не отвечает как обычно.' });
        }
        if (buffer.length > 4_000_000) buffer = '';
      });
    });
    return () => {
      stopped = true;
      close();
    };
  }
}
