import { randomUUID } from 'node:crypto';
import type { Raised, ServerProgram, TerminalSize } from '../../shared/ipc';
import type { ContainersView } from '../../shared/containers';
import type { ProcessLoad, ScanStep } from '../../shared/disk';
import type { CheckState, ServerDraft, ServerView } from '../../shared/servers';
import type { FileBrowser } from '../files/browser';
import type { TransferServer } from '../files/transfers';
import { UserError } from '../ipc/router';
import { fingerprintOf, type KnownHosts } from '../store/known-hosts';
import type { SecretStore } from '../store/secrets';
import type { ServerStore, StoredServer } from '../store/servers';
import type { TerminalProcess } from '../terminal/manager';
import { ServerCheck } from './check';
import { probeHostKey } from './connect';
import { ServerConnection } from './connection';
import type { Containers } from './containers';
import type { DiskScanner } from './disk';
import type { GitRepos } from './git';

interface Events {
  servers(list: ServerView[]): void;
  check(checkId: string, state: CheckState): void;
  online(id: string): void;
  scan(id: string, step: ScanStep): void;
  processes(id: string, list: ProcessLoad[]): void;
  containers(id: string, view: ContainersView): void;
}

const sameLogin = (a: ServerDraft, b: ServerDraft): boolean =>
  a.host === b.host && a.port === b.port && a.user === b.user && a.auth === b.auth && a.keyPath === b.keyPath;

export class ServerManager {
  private readonly connections = new Map<string, ServerConnection>();
  private readonly checks = new Map<string, ServerCheck>();
  private scheduled = false;

  constructor(private readonly store: ServerStore, private readonly knownHosts: KnownHosts, private readonly secrets: SecretStore, private readonly events: Events) {
    for (const server of store.servers) this.add(server);
  }

  /** При запуске подключаемся ко всем: иначе список показывал бы одни прошлые данные. */
  connectAll(): void {
    for (const connection of this.connections.values()) connection.connect();
  }

  /** Компьютер проснулся: ждать очередной попытки незачем. Отключённые человеком не трогаем. */
  resume(): void {
    for (const connection of this.connections.values()) if (connection.view().state.kind === 'offline') connection.connect();
  }

  list(): ServerView[] {
    return [...this.connections.values()].map((connection) => connection.view());
  }

  connect(id: string): void {
    this.find(id).connect();
  }

  disconnect(id: string): void {
    this.find(id).disconnect();
  }

  provideSecret(id: string, secret: string, remember: boolean): void {
    this.find(id).provideSecret(secret, remember);
  }

  /** Человек сверил отпечаток и решил доверять новому ключу. Сам ключ берём заново с сервера. */
  async trustChangedKey(id: string, fingerprint: string): Promise<void> {
    const connection = this.find(id);
    const { state, host, port } = connection.view();
    const again = new UserError({ code: 'not-allowed', message: 'Ключ сервера изменился ещё раз. Сверьте новый отпечаток.' });
    if (state.kind !== 'key-changed' || state.actual !== fingerprint) throw again;
    const { key } = await probeHostKey({ host, port }, AbortSignal.timeout(20_000)).catch(() => {
      throw new UserError({ code: 'offline', message: 'Сервер не ответил, поэтому ключ не принят. Повторите, когда он будет на связи.' });
    });
    const actual = fingerprintOf(key);
    if (actual !== fingerprint) {
      connection.showActualKey(actual);
      throw again;
    }
    await this.knownHosts.trust(host, port, key);
    connection.connect();
  }

  /** Убирает сервер из приложения вместе с паролем. На самом сервере ничего не меняется. */
  async remove(id: string): Promise<void> {
    const connection = this.find(id);
    const { host, port } = connection.view();
    connection.disconnect();
    this.connections.delete(id);
    await this.store.remove(id);
    await this.secrets.forget(id);
    if (!this.store.servers.some(({ draft }) => draft.host === host && draft.port === port)) await this.knownHosts.forget(host, port);
    this.changed();
  }

  openShell(id: string, program: ServerProgram, size: TerminalSize, folder: string | null): Promise<{ process: TerminalProcess; title: string }> {
    return this.find(id).openShell(program, size, folder);
  }

  files(id: string): FileBrowser {
    return this.find(id).files;
  }

  raise(id: string, password: string | null): Promise<Raised> {
    return this.find(id).raise(password);
  }

  lower(id: string): void {
    this.find(id).lower();
  }

  containers(id: string): Containers {
    return this.find(id).containers;
  }

  raiseContainers(id: string, password: string | null): Promise<Raised> {
    return this.find(id).raiseContainers(password);
  }

  git(id: string): GitRepos {
    return this.find(id).git;
  }

  disk(id: string): DiskScanner {
    return this.find(id).disk;
  }

  watchLoad(id: string, on: boolean): void {
    this.find(id).watchLoad(on);
  }

  transferServer(id: string): TransferServer {
    const { link, files } = this.find(id);
    return { link, uid: () => files.uid() };
  }

  startCheck(checkId: string, draft: ServerDraft, replaceId: string | null): void {
    /* Пароль от прежнего адреса нельзя отправлять на новый, даже если человек подтвердил его ключ. */
    const saved = replaceId && sameLogin(this.find(replaceId).server.draft, draft) ? this.secrets.get(replaceId) : null;
    for (const id of this.checks.keys()) this.cancelCheck(id);
    const check = new ServerCheck(draft, replaceId, this.knownHosts, saved, (state) => this.events.check(checkId, state));
    this.checks.set(checkId, check);
    void check.start();
  }

  async trustCheck(checkId: string, fingerprint: string): Promise<void> {
    await this.findCheck(checkId).trust(fingerprint);
  }

  secretForCheck(checkId: string, secret: string, remember: boolean): void {
    this.findCheck(checkId).provideSecret(secret, remember);
  }

  async saveCheck(checkId: string): Promise<string> {
    const check = this.findCheck(checkId);
    const { secret } = check.finish();
    const before = check.replaceId ? this.find(check.replaceId).server.draft : null;
    const server: StoredServer = { id: check.replaceId ?? randomUUID(), draft: check.draft };
    this.cancelCheck(checkId);
    await this.store.save(server);
    if (secret) await this.secrets.set(server.id, secret.value, secret.remember);
    else if (before && !sameLogin(before, check.draft)) await this.secrets.forget(server.id);
    this.connections.get(server.id)?.dispose();
    this.add(server).connect();
    return server.id;
  }

  cancelCheck(checkId: string): void {
    this.checks.get(checkId)?.cancel();
    this.checks.delete(checkId);
  }

  dispose(): void {
    for (const id of [...this.checks.keys()]) this.cancelCheck(id);
    for (const connection of this.connections.values()) connection.dispose();
  }

  private add(server: StoredServer): ServerConnection {
    const connection = new ServerConnection(server, {
      secrets: this.secrets,
      knownHosts: this.knownHosts,
      lastSeen: this.store.lastSeen(server.id),
      onChange: () => this.changed(),
      onSeen: (seen) => void this.store.remember(server.id, seen),
      onOnline: () => this.events.online(server.id),
      lastScan: this.store.lastScan(server.id),
      onScan: (step) => this.events.scan(server.id, step),
      onScanned: (scan) => void this.store.rememberScan(server.id, scan),
      onContainers: (view) => this.events.containers(server.id, view),
      onProcesses: (list) => this.events.processes(server.id, list),
    });
    this.connections.set(server.id, connection);
    this.changed();
    return connection;
  }

  /** Несколько изменений подряд уходят в окно одним сообщением. */
  private changed(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.events.servers(this.list());
    });
  }

  private find(id: string): ServerConnection {
    const connection = this.connections.get(id);
    if (!connection) throw new UserError({ code: 'not-found', message: 'Этого сервера уже нет в списке.' });
    return connection;
  }

  private findCheck(id: string): ServerCheck {
    const check = this.checks.get(id);
    if (!check) throw new UserError({ code: 'not-found', message: 'Проверка уже закончилась. Начните её заново.' });
    return check;
  }
}
