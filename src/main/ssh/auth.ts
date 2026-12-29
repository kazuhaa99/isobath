import { open } from 'node:fs/promises';
import { connect } from 'node:net';
import ssh2 from 'ssh2';
import type { ServerDraft } from '../../shared/servers';
import { ConnectError } from './problem';

export type Credentials = { kind: 'key'; key: Buffer; passphrase: string | null } | { kind: 'agent'; socket: string } | { kind: 'password'; password: string };

const MAX_KEY_FILE = 64 * 1024;
const stop = (message: string): ConnectError => new ConnectError({ kind: 'stop', message });

/** Ключ читается с диска на время одного входа и нигде не сохраняется. */
async function readKey(file: string): Promise<Buffer> {
  let handle;
  try {
    handle = await open(file, 'r');
  } catch {
    throw stop('Файл ключа не найден или не открывается. Проверьте путь к нему.');
  }
  try {
    const { size } = await handle.stat();
    if (size > MAX_KEY_FILE) throw stop('Этот файл слишком большой для ключа. Выберите другой.');
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function checkKey(key: Buffer, passphrase: string | null): void {
  const parsed = passphrase === null ? ssh2.utils.parseKey(key) : ssh2.utils.parseKey(key, passphrase);
  if (parsed instanceof Error) {
    if (/no passphrase given/i.test(parsed.message)) throw new ConnectError({ kind: 'secret', secret: 'passphrase', wrong: false });
    if (passphrase !== null) throw new ConnectError({ kind: 'secret', secret: 'passphrase', wrong: true });
    throw stop('Приложение не понимает этот файл ключа. Нужен ключ OpenSSH, PEM или PuTTY.');
  }
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!first?.isPrivateKey()) throw stop('Это открытый ключ. Выберите закрытый: обычно он лежит рядом, но без «.pub» в имени.');
}

const reachable = (path: string): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect(path);
    const finish = (ok: boolean): void => {
      socket.destroy();
      done(ok);
    };
    socket.once('connect', () => finish(true)).once('error', () => finish(false));
  });

/** В тестах настоящий агент пользователя не трогаем. */
let systemAgent = true;
export const ignoreSystemAgent = (): void => { systemAgent = false; };

async function findAgent(): Promise<string> {
  const candidates = [process.env['SSH_AUTH_SOCK'], systemAgent && process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : undefined];
  for (const path of candidates) if (path && (await reachable(path))) return path;
  const how = process.platform === 'win32' ? 'Запустите службу «OpenSSH Authentication Agent»' : 'Запустите ssh-agent';
  throw stop(`SSH-агент не запущен. ${how} или выберите вход по ключу.`);
}

export async function prepareCredentials(draft: ServerDraft, secret: string | null): Promise<Credentials> {
  if (draft.auth === 'agent') return { kind: 'agent', socket: await findAgent() };
  if (draft.auth === 'password') {
    if (secret === null) throw new ConnectError({ kind: 'secret', secret: 'password', wrong: false });
    return { kind: 'password', password: secret };
  }
  const key = await readKey(draft.keyPath ?? '');
  checkKey(key, secret);
  return { kind: 'key', key, passphrase: secret };
}
