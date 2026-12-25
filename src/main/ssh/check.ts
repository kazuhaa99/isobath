import type { Client } from 'ssh2';
import type { CheckState, ServerDraft } from '../../shared/servers';
import { UserError } from '../ipc/router';
import { fingerprintOf, keyTypeOf, type KnownHosts } from '../store/known-hosts';
import { prepareCredentials } from './auth';
import { openClient, probeHostKey } from './connect';
import { ConnectError, type Problem } from './problem';
import { readFacts } from './remote';

const waiting = { status: 'wait' } as const;

/** Пошаговая проверка перед добавлением: отвечает ли, тот ли это сервер, пускает ли, есть ли права. */
export class ServerCheck {
  private state: CheckState = { reach: { status: 'busy' }, key: waiting, login: waiting, admin: waiting };
  private readonly run = new AbortController();
  private key: Buffer | null = null;
  private secret: { value: string; remember: boolean } | null = null;
  private client: Client | null = null;

  constructor(
    readonly draft: ServerDraft,
    readonly replaceId: string | null,
    private readonly knownHosts: KnownHosts,
    /** Сохранённый пароль. Передаётся, только если сервер и вход остались прежними. */
    private readonly saved: string | null,
    private readonly emit: (state: CheckState) => void,
  ) {}

  async start(): Promise<void> {
    this.update({});
    try {
      const { key, ms, software } = await probeHostKey(this.draft, this.run.signal);
      if (this.run.signal.aborted) return;
      this.key = key;
      const fingerprint = fingerprintOf(key);
      const known = this.knownHosts.get(this.draft.host, this.draft.port);
      const reach = { status: 'ok', ms, software } as const;
      if (!known) return this.update({ reach, key: { status: 'ask', type: keyTypeOf(key), fingerprint } });
      if (!known.equals(key)) return this.update({ reach, key: { status: 'changed', expected: fingerprintOf(known), actual: fingerprint } });
      this.update({ reach, key: { status: 'ok', fingerprint } });
      await this.login();
    } catch (error) {
      if (this.run.signal.aborted) return;
      this.update({ reach: { status: 'fail', message: messageOf(problemOf(error)) } });
    }
  }

  async trust(fingerprint: string): Promise<void> {
    const { status } = this.state.key;
    if (!this.key || (status !== 'ask' && status !== 'changed') || fingerprintOf(this.key) !== fingerprint) {
      throw new UserError({ code: 'not-allowed', message: 'Ключ сервера успел измениться. Начните проверку заново.' });
    }
    await this.knownHosts.trust(this.draft.host, this.draft.port, this.key);
    this.update({ key: { status: 'ok', fingerprint } });
    void this.login();
  }

  provideSecret(value: string, remember: boolean): void {
    if (this.state.login.status !== 'ask') return;
    this.secret = { value, remember };
    void this.login();
  }

  /** Отдаёт пароль, с которым удалось войти, чтобы сохранить его вместе с сервером. */
  finish(): { secret: { value: string; remember: boolean } | null } {
    if (this.state.login.status !== 'ok') throw new UserError({ code: 'not-allowed', message: 'Сначала закончите проверку сервера.' });
    return { secret: this.secret };
  }

  cancel(): void {
    this.run.abort();
    this.client?.end();
    this.client = null;
    this.secret = null;
  }

  private async login(): Promise<void> {
    if (!this.key) return;
    this.update({ login: { status: 'busy' }, admin: waiting });
    try {
      const credentials = await prepareCredentials(this.draft, this.secret?.value ?? this.saved);
      const { client } = await openClient(this.draft, this.draft.user, credentials, this.key, this.run.signal);
      if (this.run.signal.aborted) return void client.destroy();
      this.client = client;
      client.on('error', () => undefined);
      this.update({ login: { status: 'ok' }, admin: { status: 'busy' } });
      const facts = await readFacts(client).catch(() => null);
      if (!this.run.signal.aborted) this.update({ admin: { status: 'ok', level: facts?.admin ?? 'none' } });
      client.end();
    } catch (error) {
      if (this.run.signal.aborted) return;
      const problem = problemOf(error);
      if (problem.kind === 'secret') {
        this.secret = null;
        return this.update({ login: { status: 'ask', secret: problem.secret, wrong: problem.wrong } });
      }
      if (problem.kind === 'key-changed') return this.update({ key: { status: 'changed', expected: problem.expected, actual: problem.actual }, login: waiting });
      this.update({ login: { status: 'fail', message: messageOf(problem) } });
    }
  }

  private update(change: Partial<CheckState>): void {
    this.state = { ...this.state, ...change };
    this.emit(this.state);
  }
}

const problemOf = (error: unknown): Problem => (error instanceof ConnectError ? error.problem : { kind: 'network', message: 'Подключиться не удалось. Повторите проверку.' });
const messageOf = (problem: Problem): string => ('message' in problem ? problem.message : 'Подключиться не удалось.');
