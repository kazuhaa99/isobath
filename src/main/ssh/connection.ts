import type { Client } from 'ssh2';
import type { Raised, ServerProgram, TerminalSize } from '../../shared/ipc';
import type { DiskScan, ProcessLoad, ScanStep } from '../../shared/disk';
import type { ContainersView } from '../../shared/containers';
import type { DiskParts, Gpu, ServerFacts, ServerState, ServerStats, ServerView } from '../../shared/servers';
import { FileBrowser } from '../files/browser';
import { SftpLink } from '../files/sftp';
import { UserError } from '../ipc/router';
import { fingerprintOf, type KnownHosts } from '../store/known-hosts';
import type { SecretStore } from '../store/secrets';
import type { LastSeen, StoredServer } from '../store/servers';
import type { TerminalProcess } from '../terminal/manager';
import { prepareCredentials } from './auth';
import { openClient } from './connect';
import { DiskScanner } from './disk';
import { watchProcesses } from './processes';
import { ConnectError, type Problem } from './problem';
import { Containers } from './containers';
import { GitRepos } from './git';
import { elevate } from './sudo';
import { watchGpus } from './gpu';
import { measureDisk, readFacts, watchStats } from './remote';
import { openShell } from './shell';

export interface ConnectionDeps {
  secrets: SecretStore;
  knownHosts: KnownHosts;
  lastSeen: LastSeen;
  onChange(): void;
  onSeen(seen: LastSeen): void;
  onOnline(): void;
  lastScan: DiskScan | null;
  onScan(step: ScanStep): void;
  onScanned(scan: DiskScan): void;
  onProcesses(list: ProcessLoad[]): void;
  onContainers(view: ContainersView): void;
}

/** Паузы между попытками, секунды. Последняя повторяется. */
export const RETRY_SECONDS = [2, 5, 10, 20, 30, 60];
const DISK_FRESH = 6 * 60 * 60_000;
const SAVE_EVERY = 60_000;

/**
 * Связь с одним сервером: вход, показатели, переподключение.
 * После обрыва открывается новая связь; команды, набранные до него, не повторяются:
 * ввод нигде не копится, а новая оболочка начинается пустой.
 */
export class ServerConnection {
  readonly link = new SftpLink();
  readonly files = new FileBrowser(this.link);
  readonly disk: DiskScanner;
  readonly git = new GitRepos(this.link);
  readonly containers: Containers;
  private stopProcesses: (() => void) | null = null;
  private state: ServerState = { kind: 'idle' };
  private facts: ServerFacts | null = null;
  private stats: ServerStats | null;
  private gpus: Gpu[];
  private parts: DiskParts | null;
  private client: Client | null = null;
  private run: AbortController | null = null;
  private timer: NodeJS.Timeout | undefined;
  private attempts = 0;
  private pending: { secret: string; remember: boolean } | null = null;
  private savedAt = 0;
  /** Связь была и пропала, а не отсутствовала с самого начала. */
  private dropped = false;

  constructor(public server: StoredServer, private readonly deps: ConnectionDeps) {
    this.stats = deps.lastSeen.stats;
    this.gpus = deps.lastSeen.gpus;
    this.parts = deps.lastSeen.parts;
    this.containers = new Containers(this.link, (view) => deps.onContainers(view));
    this.disk = new DiskScanner(this.link, deps.lastScan, { step: (step) => deps.onScan(step), done: (scan) => deps.onScanned(scan) });
  }

  view(): ServerView {
    const { id, draft } = this.server;
    const key = this.deps.knownHosts.get(draft.host, draft.port);
    return { id, ...draft, fingerprint: key && fingerprintOf(key), state: this.state, facts: this.facts, stats: this.stats, parts: this.parts, gpus: this.gpus, elevated: this.link.elevated };
  }

  /** Просмотр файлов с правами администратора. Включает и выключает его только человек. */
  async raise(password: string | null): Promise<Raised> {
    const client = this.link.connection;
    const result = await elevate(client, this.passwords(password, this.containers.password));
    if (typeof result === 'string') return result;
    if (this.client !== client) throw new UserError({ code: 'offline', message: 'Нет связи с сервером. Повторите, когда она появится.' });
    this.link.elevate(result);
    this.deps.onChange();
    return 'on';
  }

  /** Права на Docker – отдельное согласие, но уже введённый пароль второй раз не спрашиваем. */
  raiseContainers(password: string | null): Promise<Raised> {
    return this.containers.raise(this.passwords(password, this.link.password));
  }

  private passwords(typed: string | null, known: string | null): (string | null)[] {
    return typed !== null ? [typed] : known !== null ? [null, known] : [null];
  }

  lower(): void {
    this.link.elevate(null);
    this.deps.onChange();
  }

  /** Подключиться сейчас: по просьбе человека или при запуске. */
  connect(): void {
    if (this.state.kind === 'online' || this.state.kind === 'connecting') return;
    this.attempts = 0;
    this.setState({ kind: 'connecting' });
    void this.attempt();
  }

  disconnect(): void {
    this.link.elevate(null);
    this.containers.forget();
    this.stop();
    this.dropped = false;
    this.setState({ kind: 'idle' });
  }

  provideSecret(secret: string, remember: boolean): void {
    if (this.state.kind !== 'needs-secret') return;
    this.pending = { secret, remember };
    this.connect();
  }

  /** Пока человек сверял отпечаток, ключ сменился снова: показываем тот, что отвечает сейчас. */
  showActualKey(actual: string): void {
    if (this.state.kind === 'key-changed') this.setState({ ...this.state, actual });
  }

  async openShell(program: ServerProgram, size: TerminalSize, folder: string | null): Promise<{ process: TerminalProcess; title: string }> {
    if (!this.client) throw new UserError({ code: 'offline', message: 'Нет связи с сервером. Терминал откроется, когда она появится.' });
    const process = await openShell(this.client, program, size, folder);
    return { process, title: program === 'pwsh' ? 'PowerShell' : (this.facts?.shell ?? 'оболочка') };
  }

  /** Программы видны, пока открыто окно нагрузки: незачем зря спрашивать сервер. */
  watchLoad(on: boolean): void {
    this.stopProcesses?.();
    this.stopProcesses = on && this.client ? watchProcesses(this.client, (list) => this.deps.onProcesses(list)) : null;
  }

  dispose(): void {
    this.stop();
    this.saveSeen();
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.disk.stop();
    this.watchLoad(false);
    this.containers.watch(false);
    this.run?.abort();
    this.run = null;
    this.client?.end();
    this.client = null;
    this.link.detach();
    this.pending = null;
  }

  private async attempt(): Promise<void> {
    clearTimeout(this.timer);
    this.run?.abort();
    const run = new AbortController();
    this.run = run;
    const { draft, id } = this.server;
    try {
      const expected = this.deps.knownHosts.get(draft.host, draft.port);
      if (!expected) throw new ConnectError({ kind: 'stop', message: 'Ключ этого сервера ещё не подтверждён. Откройте «Изменить» и пройдите проверку.' });
      const credentials = await prepareCredentials(draft, this.pending?.secret ?? this.deps.secrets.get(id));
      const { client, ms } = await openClient(draft, draft.user, credentials, expected, run.signal);
      if (run.signal.aborted) return void client.destroy();
      this.online(client, ms, run);
    } catch (error) {
      if (run.signal.aborted) return;
      this.failed(error instanceof ConnectError ? error.problem : { kind: 'network', message: 'Подключиться не удалось.' });
    }
  }

  private online(client: Client, ms: number, run: AbortController): void {
    this.client = client;
    this.link.attach(client);
    this.attempts = 0;
    this.dropped = false;
    /* Пароль сохраняем только после удачного входа, чтобы не запомнить опечатку. */
    if (this.pending) {
      void this.deps.secrets.set(this.server.id, this.pending.secret, this.pending.remember);
      this.pending = null;
    }
    client.once('close', () => {
      if (run.signal.aborted) return;
      this.client = null;
      this.link.detach();
      this.saveSeen();
      this.dropped = true;
      this.offline('Связь потеряна.');
    });
    this.setState({ kind: 'online', ms });
    this.deps.onOnline();
    void this.observe(client, run.signal);
  }

  private async observe(client: Client, signal: AbortSignal): Promise<void> {
    try {
      watchStats(client, (stats) => {
        if (signal.aborted) return;
        this.stats = stats;
        if (Date.now() - this.savedAt > SAVE_EVERY) this.saveSeen();
        this.deps.onChange();
      });
      watchGpus(client, (gpus) => {
        if (signal.aborted) return;
        this.gpus = gpus;
        this.deps.onChange();
      });
      const facts = await readFacts(client);
      if (signal.aborted) return;
      this.facts = facts;
      this.deps.onChange();
      if (facts.os === 'Linux' && Date.now() - (this.parts?.at ?? 0) > DISK_FRESH) {
        const parts = await measureDisk(client);
        if (signal.aborted || !this.client) return;
        this.parts = { at: Date.now(), parts };
        this.saveSeen();
        this.deps.onChange();
      }
    } catch {
      /* Показатели – не главное: без них терминал работает как прежде. */
    }
  }

  private failed(problem: Problem): void {
    if (problem.kind === 'network') return this.offline(problem.message);
    this.pending = null;
    if (problem.kind === 'secret') {
      if (problem.wrong) void this.deps.secrets.forget(this.server.id);
      return this.setState({ kind: 'needs-secret', secret: problem.secret, wrong: problem.wrong });
    }
    if (problem.kind === 'key-changed') return this.setState(problem);
    this.setState({ kind: 'failed', message: problem.message });
  }

  private offline(message: string): void {
    const { dropped } = this;
    const since = this.state.kind === 'offline' ? this.state.since : Date.now();
    const seconds = RETRY_SECONDS[Math.min(this.attempts, RETRY_SECONDS.length - 1)] ?? 60;
    this.attempts += 1;
    this.setState({ kind: 'offline', message, since, dropped, nextAttemptAt: Date.now() + seconds * 1000 });
    this.timer = setTimeout(() => {
      this.setState({ kind: 'offline', message, since, dropped, nextAttemptAt: null });
      void this.attempt();
    }, seconds * 1000);
  }

  private saveSeen(): void {
    if (!this.stats && !this.parts) return;
    this.savedAt = Date.now();
    this.deps.onSeen({ stats: this.stats, parts: this.parts, gpus: this.gpus });
  }

  private setState(state: ServerState): void {
    this.state = state;
    this.deps.onChange();
  }
}
