import { createRequire } from 'node:module';
import type { Client, ClientChannel, SFTPWrapper } from 'ssh2';
import { UserError } from '../ipc/router';
import { viaSh } from './quote';
import { runText } from './remote';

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
const commandOf = ({ server, password }: Elevation): string => viaSh(`LC_ALL=C exec sudo -k ${password === null ? '-n' : '-S'} -- ${server} -R`);

function execute(client: Client, command: string): Promise<ClientChannel> {
  return new Promise((resolve, reject) => { client.exec(command, (error, channel) => (error ? reject(error) : resolve(channel))); });
}

/** Запускает ровно ту команду, которая понадобится, и сразу закрывает ей ввод: без запросов она просто завершится. */
async function attempt(client: Client, elevation: Elevation): Promise<{ ok: boolean; said: string }> {
  const channel = await execute(client, commandOf(elevation));
  return new Promise((resolve) => {
    let said = '';
    let code: number | null = null;
    const timer = setTimeout(() => channel.destroy(), 20_000);
    channel.resume();
    channel.stderr.setEncoding('utf8');
    channel.stderr.on('data', (text: string) => { said = (said + text).slice(-4096); });
    channel.on('exit', (exit: number | null) => { code = exit; });
    channel.on('close', () => {
      clearTimeout(timer);
      resolve({ ok: code === 0, said });
    });
    channel.end(elevation.password === null ? '' : `${elevation.password}\n`);
  });
}

const refused = (message: string): UserError => new UserError({ code: 'not-allowed', message });

/** Проверяет, пустит ли sudo. Без пароля пробуем первым делом: на многих серверах он не нужен. */
export async function elevate(client: Client, password: string | null): Promise<Elevation | 'needs-password' | 'wrong-password'> {
  const found = (await runText(client, `command -v sudo >/dev/null 2>&1 && echo sudo; for file in ${SERVERS.join(' ')}; do [ -x "$file" ] && echo "$file" && break; done; exit 0`)).trim().split('\n');
  if (!found.includes('sudo')) throw refused('На сервере нет программы sudo.');
  const server = SERVERS.find((one) => found.includes(one));
  if (!server) throw refused('На сервере нет программы sftp-server, без неё закрытые папки не показать.');

  const elevation = { server, password };
  const { ok, said } = await attempt(client, elevation);
  if (ok) return elevation;
  if (/not in the sudoers|not allowed to|may not run/i.test(said)) throw refused('sudo не разрешает вам смотреть файлы от имени администратора.');
  if (/must have a tty/i.test(said)) throw refused('sudo на этом сервере работает только из терминала.');
  return password === null ? 'needs-password' : 'wrong-password';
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
