import { createRequire } from 'node:module';
import type { Client, ClientChannel, SFTPWrapper } from 'ssh2';
import { UserError } from '../ipc/router';
import { viaSh } from './quote';
import { runCommand, runText } from './remote';

/** Права администратора на просмотр. password пуст, если sudo его не спрашивает. */
export interface Elevation {
  server: string;
  password: string | null;
}

/* Только системные папки: программу из домашней от имени root запускать нельзя. */
const SERVERS = ['/usr/lib/openssh/sftp-server', '/usr/libexec/openssh/sftp-server', '/usr/lib/ssh/sftp-server', '/usr/libexec/sftp-server', '/usr/lib/sftp-server'];

/**
 * -R – только чтение: даже от имени root сервер откажет в любой записи.
 * -k – не брать недавно введённый пароль: иначе sudo иногда не читал бы нашу строку, и она попала бы в SFTP.
 */
const sudo = (command: string, password: string | null): string => viaSh(`LC_ALL=C exec sudo -k ${password === null ? '-n' : '-S'} -- ${command}`);
const commandOf = ({ server, password }: Elevation): string => sudo(`${server} -R`, password);

/** Скрипт от имени root. Пароль, если он нужен, отправляют первой строкой. */
export const asRoot = (script: string, password: string | null): string => sudo(viaSh(script), password);

function execute(client: Client, command: string): Promise<ClientChannel> {
  return new Promise((resolve, reject) => { client.exec(command, (error, channel) => (error ? reject(error) : resolve(channel))); });
}

const refused = (message: string): UserError => new UserError({ code: 'not-allowed', message });

/**
 * Проверяет, пустит ли sudo именно эту команду. Без пароля пробуем первым делом: на многих серверах он не нужен.
 * works узнаёт ответ самой программы: она могла завершиться с ошибкой, хотя sudo её пустил.
 */
export async function trySudo(client: Client, command: string, passwords: (string | null)[], works: (said: string) => boolean, denial: string): Promise<{ password: string | null } | 'needs-password' | 'wrong-password'> {
  if (!(await runText(client, 'command -v sudo >/dev/null 2>&1 && echo sudo; exit 0')).includes('sudo')) throw refused('На сервере нет программы sudo.');
  for (const password of passwords) {
    const { code, said } = await runCommand(client, sudo(command, password), { input: password, timeout: 20_000, limit: 4096 });
    if (code === 0 || works(said)) return { password };
    if (/not in the sudoers|not allowed to|may not run/i.test(said)) throw refused(denial);
    if (/must have a tty/i.test(said)) throw refused('sudo на этом сервере работает только из терминала.');
  }
  return passwords.at(-1) === null || passwords.length > 1 ? 'needs-password' : 'wrong-password';
}

/** sftp-server без запросов сразу завершается, поэтому проверяем ровно ту команду, которая понадобится. */
export async function elevate(client: Client, passwords: (string | null)[]): Promise<Elevation | 'needs-password' | 'wrong-password'> {
  const found = (await runText(client, `for file in ${SERVERS.join(' ')}; do [ -x "$file" ] && echo "$file" && break; done; exit 0`)).trim();
  const server = SERVERS.find((one) => one === found);
  if (!server) throw refused('На сервере нет программы sftp-server, без неё закрытые папки не показать.');
  const result = await trySudo(client, `${server} -R`, passwords, () => false, 'sudo не разрешает вам смотреть файлы от имени администратора.');
  return typeof result === 'string' ? result : { server, ...result };
}

interface Internals {
  _chanMgr: { update(id: number, channel: unknown): void };
}
interface ChannelInternals {
  incoming: { id: number };
  outgoing: unknown;
}
type RawSftp = SFTPWrapper & { _init(): void };

/**
 * SFTP поверх команды, а не службы sftp: ssh2 сама так не умеет, поэтому подменяем канал на её же класс.
 * Это внутреннее устройство ssh2 2.x. За ним следит тест «закрытая папка открывается через sudo».
 */
export async function sudoSftp(client: Client, elevation: Elevation): Promise<SFTPWrapper> {
  const { SFTP } = createRequire(import.meta.url)('ssh2/lib/protocol/SFTP.js') as { SFTP: new (client: Client, info: object) => RawSftp };
  const channel = await execute(client, commandOf(elevation));
  const { password } = elevation;
  if (password !== null) await new Promise<void>((sent) => { channel.write(`${password}\n`, () => sent()); });
  const { incoming, outgoing } = channel as unknown as ChannelInternals;
  const sftp = new SFTP(client, { type: 'session', incoming, outgoing });
  (client as unknown as Internals)._chanMgr.update(incoming.id, sftp);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sftp.end();
      reject(new Error('sudo не ответил'));
    }, 20_000);
    const failed = (): void => {
      clearTimeout(timer);
      reject(new Error('sudo закрыл канал'));
    };
    sftp.once('ready', () => {
      clearTimeout(timer);
      sftp.off('close', failed).off('error', failed);
      resolve(sftp);
    });
    sftp.once('close', failed).once('error', failed);
    sftp._init();
  });
}
