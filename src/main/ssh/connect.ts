import { connect as connectTcp, type Socket } from 'node:net';
import ssh2, { type Client, type ConnectConfig } from 'ssh2';
import { fingerprintOf } from '../store/known-hosts';
import type { Credentials } from './auth';
import { ConnectError, describeError } from './problem';

export interface Address {
  host: string;
  port: number;
}

export interface HostKeyProbe {
  key: Buffer;
  ms: number;
  /** Чем представился сервер, например «OpenSSH 9.2p1». */
  software: string;
}

const TCP_TIMEOUT = 10_000;
const HANDSHAKE_TIMEOUT = 20_000;

/** В тестах приложение не может подключиться никуда, кроме этого компьютера. */
let onlyLocal = false;
export const restrictToLocalhost = (): void => { onlyLocal = true; };

function openSocket({ host, port }: Address, signal: AbortSignal): Promise<{ socket: Socket; ms: number }> {
  return new Promise((resolve, reject) => {
    if (onlyLocal && host !== '127.0.0.1') {
      reject(new Error(`в тестах подключение к ${host} запрещено`));
      return;
    }
    const started = performance.now();
    const socket = connectTcp({ host, port, noDelay: true });
    const fail = (error: unknown): void => {
      socket.destroy();
      reject(error);
    };
    const abort = (): void => fail(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    socket.setTimeout(TCP_TIMEOUT, () => fail({ code: 'ETIMEDOUT' }));
    socket.once('error', fail);
    socket.once('connect', () => {
      signal.removeEventListener('abort', abort);
      socket.setTimeout(0);
      socket.off('error', fail);
      resolve({ socket, ms: Math.max(1, Math.round(performance.now() - started)) });
    });
  });
}

/** Строка приветствия выглядит как SSH-2.0-OpenSSH_9.2p1 Debian-2. */
export function softwareName(banner: string): string {
  const name = /^SSH-[\d.]+-([\x21-\x7e]+)/.exec(banner)?.[1] ?? '';
  return name.replaceAll('_', ' ').slice(0, 60);
}

/**
 * Узнаёт ключ сервера и сразу отключается. Ни имя пользователя, ни пароль на этом шаге
 * не отправляются: сначала человек должен подтвердить, что сервер тот самый.
 */
export async function probeHostKey(address: Address, signal: AbortSignal): Promise<HostKeyProbe> {
  const { socket, ms } = await openSocket(address, signal).catch((error: unknown) => { throw new ConnectError(describeError(error, address.port)); });
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let software = '';
    let key: Buffer | null = null;
    socket.once('data', (data: Buffer) => { software = softwareName(data.toString('latin1')); });
    const abort = (): void => { client.destroy(); };
    signal.addEventListener('abort', abort, { once: true });
    client.on('error', (error) => { if (!key) reject(new ConnectError(describeError(error, address.port))); });
    client.on('close', () => {
      signal.removeEventListener('abort', abort);
      if (key) resolve({ key, ms, software });
      else reject(new ConnectError(describeError(null, address.port)));
    });
    client.connect({
      sock: socket,
      username: 'isobath',
      readyTimeout: HANDSHAKE_TIMEOUT,
      hostVerifier: (found: Buffer) => {
        key = Buffer.from(found);
        return false;
      },
    });
  });
}

function authConfig(credentials: Credentials): Partial<ConnectConfig> {
  switch (credentials.kind) {
    case 'key':
      return { privateKey: credentials.key, authHandler: ['publickey'], ...(credentials.passphrase === null ? {} : { passphrase: credentials.passphrase }) };
    case 'agent':
      return { agent: credentials.socket, authHandler: ['agent'] };
    case 'password':
      return { password: credentials.password, tryKeyboard: true, authHandler: ['password', 'keyboard-interactive'] };
  }
}

/** Входит на сервер. Если его ключ не совпал с подтверждённым, рвёт связь до отправки пароля. */
export async function openClient(address: Address, user: string, credentials: Credentials, expectedKey: Buffer, signal: AbortSignal): Promise<{ client: Client; ms: number }> {
  const { socket, ms } = await openSocket(address, signal).catch((error: unknown) => { throw new ConnectError(describeError(error, address.port)); });
  return new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let changed: string | null = null;
    let asked = false;
    const finish = (error?: unknown): void => {
      signal.removeEventListener('abort', abort);
      client.off('ready', ready).off('error', finish).off('close', closed);
      /* поздние ошибки разорванного соединения никому не нужны, но без слушателя уронят процесс */
      client.on('error', () => undefined);
      if (error === undefined) return resolve({ client, ms });
      client.destroy();
      if (changed) return reject(new ConnectError({ kind: 'key-changed', expected: fingerprintOf(expectedKey), actual: changed }));
      const problem = describeError(error, address.port);
      const denied = (error as { level?: unknown }).level === 'client-authentication';
      if (denied && credentials.kind === 'password') return reject(new ConnectError({ kind: 'secret', secret: 'password', wrong: true }));
      if (denied) problem.kind === 'stop' && (problem.message = `Сервер не принял ${credentials.kind === 'key' ? 'этот ключ' : 'ключи из агента'} для пользователя ${user}. Проверьте имя пользователя и что открытый ключ добавлен на сервер.`);
      return reject(new ConnectError(problem));
    };
    const ready = (): void => finish();
    const closed = (): void => finish({});
    const abort = (): void => finish(signal.reason ?? {});
    signal.addEventListener('abort', abort, { once: true });
    client.on('ready', ready).on('error', finish).on('close', closed);
    client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, answer) => {
      const [prompt] = prompts;
      /* Отвечаем паролем один раз и только на скрытый вопрос. Одноразовые коды пока не поддержаны. */
      const suits = !asked && prompts.length === 1 && prompt?.echo !== true && credentials.kind === 'password';
      asked = true;
      answer(suits ? [credentials.password] : []);
    });
    client.connect({
      sock: socket,
      username: user,
      readyTimeout: HANDSHAKE_TIMEOUT,
      keepaliveInterval: 4000,
      keepaliveCountMax: 2,
      hostVerifier: (key: Buffer) => {
        if (key.equals(expectedKey)) return true;
        changed = fingerprintOf(key);
        return false;
      },
      ...authConfig(credentials),
    });
  });
}
