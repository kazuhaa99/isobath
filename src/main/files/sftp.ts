import type { Client, SFTPWrapper, Stats } from 'ssh2';
import { UserError } from '../ipc/router';
import { type Elevation, sudoSftp } from '../ssh/sudo';

/** Ответ сервера с кодом из протокола SFTP. Всё остальное – обрыв канала или связи. */
export const Status = { eof: 1, noFile: 2, noAccess: 3, failure: 4, unsupported: 8 } as const;

export const statusOf = (error: unknown): number | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'number' && code !== 6 && code !== 7 ? code : null;
};

export interface RawEntry {
  filename: string;
  longname: string;
  attrs: Stats;
}

type Done<T> = (error: Error | undefined | null, value: T) => void;

const promise = <T>(call: (done: Done<T>) => void): Promise<T> =>
  new Promise((resolve, reject) => {
    try {
      call((error, value) => (error ? reject(error) : resolve(value)));
    } catch (error) {
      reject(error as Error);
    }
  });

/** Те вызовы SFTP, которые нужны приложению, в виде обещаний. */
export class Sftp {
  constructor(private readonly raw: SFTPWrapper) {}

  stat = (path: string): Promise<Stats> => promise((done) => this.raw.stat(path, done));
  lstat = (path: string): Promise<Stats> => promise((done) => this.raw.lstat(path, done));
  realpath = (path: string): Promise<string> => promise((done) => this.raw.realpath(path, done));
  openFolder = (path: string): Promise<Buffer> => promise((done) => this.raw.opendir(path, done));
  /** Очередная порция имён, сколько сервер отдаёт за раз. Пусто – папка кончилась. */
  readFolder = (handle: Buffer): Promise<RawEntry[] | null> =>
    promise<RawEntry[]>((done) => this.raw.readdir(handle, done)).catch((error: unknown) => {
      if (statusOf(error) === Status.eof) return null;
      throw error;
    });

  open = (path: string, flags: 'r' | 'r+' | 'wx'): Promise<Buffer> => promise((done) => this.raw.open(path, flags, done));
  close = (handle: Buffer): Promise<void> => promise((done) => this.raw.close(handle, (error) => done(error, undefined)));
  write = (handle: Buffer, data: Buffer, position: number): Promise<void> =>
    promise((done) => this.raw.write(handle, data, 0, data.length, position, (error) => done(error, undefined)));
  chmod = (path: string, mode: number): Promise<void> => promise((done) => this.raw.chmod(path, mode, (error) => done(error, undefined)));
  chown = (path: string, uid: number, gid: number): Promise<void> => promise((done) => this.raw.chown(path, uid, gid, (error) => done(error, undefined)));
  unlink = (path: string): Promise<void> => promise((done) => this.raw.unlink(path, (error) => done(error, undefined)));
  /** Не заменяет существующий файл: сервер ответит ошибкой. */
  rename = (from: string, to: string): Promise<void> => promise((done) => this.raw.rename(from, to, (error) => done(error, undefined)));
  /** Заменяет существующий файл одним движением. */
  replace = (from: string, to: string): Promise<void> =>
    promise<void>((done) => this.raw.ext_openssh_rename(from, to, (error) => done(error, undefined))).catch((error: unknown) => {
      if (error instanceof Error && error.message.includes('not support')) {
        throw new UserError({ code: 'unknown', message: 'Этот сервер не умеет заменять файл сразу. Уберите старый файл сами и повторите.' });
      }
      throw error;
    });

  /** Сколько прочиталось. Сервер вправе вернуть меньше, чем просили, 0 – конец файла. */
  read = (handle: Buffer, into: Buffer, offset: number, length: number, position: number): Promise<number> =>
    promise<number>((done) => this.raw.read(handle, into, offset, length, position, done as never)).catch((error: unknown) => {
      if (statusOf(error) === Status.eof) return 0;
      throw error;
    });

  /** Читает подряд, пока не наберёт length или файл не кончится. */
  async readFully(handle: Buffer, length: number, position: number): Promise<Buffer> {
    const step = 64 * 1024;
    const chunks: Buffer[] = [];
    let got = 0;
    while (got < length) {
      const jobs: Promise<Buffer>[] = [];
      const base = position + got;
      const batch = Math.min(length - got, step * 16);
      for (let at = 0; at < batch; at += step) {
        const size = Math.min(step, batch - at);
        const buffer = Buffer.allocUnsafe(size);
        jobs.push(this.read(handle, buffer, 0, size, base + at).then((count) => buffer.subarray(0, count)));
      }
      for (const [index, part] of (await Promise.all(jobs)).entries()) {
        if (part.length === 0) return Buffer.concat(chunks, got);
        chunks.push(part);
        got += part.length;
        /* После короткого куска в порции дыра, поэтому остальное читаем заново с этого места. */
        if (part.length < Math.min(step, batch - index * step)) break;
      }
    }
    return Buffer.concat(chunks, got);
  }

  /** Свободное место на диске, где лежит папка. Умеют не все серверы. */
  async free(path: string): Promise<number | null> {
    try {
      const info = await promise<{ f_bavail: number | bigint; f_frsize: number | bigint }>((done) => this.raw.ext_openssh_statvfs(path, done));
      const bytes = Number(info.f_bavail) * Number(info.f_frsize);
      return Number.isFinite(bytes) ? bytes : null;
    } catch {
      return null;
    }
  }

  end(): void {
    this.raw.end();
  }
}

/** root-… – те же каналы с правами администратора. Они умеют только читать. */
type Lane = 'browse' | 'transfer' | 'root-browse' | 'root-transfer';

/**
 * SFTP одного сервера. Два канала: большая передача не должна задерживать открытие папок.
 * Каналы открываются при первой нужде и пропадают вместе со связью.
 */
export class SftpLink {
  private client: Client | null = null;
  private lanes = new Map<Lane, Promise<Sftp>>();
  /** Пароль sudo живёт только здесь, в памяти, пока человек не выключит права или не отключится. */
  private elevation: Elevation | null = null;

  attach(client: Client): void {
    this.client = client;
    this.lanes.clear();
  }

  detach(): void {
    this.client = null;
    this.lanes.clear();
  }

  get elevated(): boolean {
    return this.elevation !== null;
  }

  get password(): string | null {
    return this.elevation?.password ?? null;
  }

  elevate(elevation: Elevation | null): void {
    this.elevation = elevation;
    for (const name of ['root-browse', 'root-transfer'] as const) {
      void this.lanes.get(name)?.then((sftp) => sftp.end(), () => undefined);
      this.lanes.delete(name);
    }
  }

  /** Канал для чтения. Запись всегда идёт через lane, от имени самого пользователя. */
  reader(name: 'browse' | 'transfer'): Promise<Sftp> {
    return this.lane(this.elevation ? `root-${name}` : name);
  }

  get online(): boolean {
    return this.client !== null;
  }

  /** Связь для короткой служебной команды. */
  get connection(): Client {
    if (!this.client) throw offline();
    return this.client;
  }

  lane(name: Lane): Promise<Sftp> {
    const ready = this.lanes.get(name);
    if (ready) return ready;
    const { connection } = this;
    const elevation = name.startsWith('root-') ? this.elevation : null;
    const raw = elevation
      ? sudoSftp(connection, elevation)
      : new Promise<SFTPWrapper>((resolve, reject) => { connection.sftp((error, sftp) => (error ? reject(error) : resolve(sftp))); });
    const opening = raw.then(
      (sftp) => {
        sftp.once('close', () => { if (this.lanes.get(name) === opening) this.lanes.delete(name); });
        sftp.on('error', () => undefined);
        return new Sftp(sftp);
      },
      () => {
        if (this.client !== connection) throw offline();
        throw new UserError({ code: 'unknown', message: elevation ? 'sudo больше не пускает. Выключите права администратора и включите снова.' : 'Сервер не дал доступ к файлам. Возможно, на нём выключен SFTP.' });
      },
    );
    this.lanes.set(name, opening);
    opening.catch(() => { if (this.lanes.get(name) === opening) this.lanes.delete(name); });
    return opening;
  }
}

export const offline = (): UserError => new UserError({ code: 'offline', message: 'Нет связи с сервером. Повторите, когда она появится.' });

/** Переводит ответ сервера на человеческий язык. what – «папка» или «файл». */
export function explain(error: unknown, path: string, what: 'folder' | 'file'): UserError {
  if (error instanceof UserError) return error;
  switch (statusOf(error)) {
    case null:
      return offline();
    case Status.noAccess:
      return new UserError({ code: 'no-access', message: what === 'folder' ? 'Эту папку может читать только её владелец или администратор.' : 'Этот файл может читать только его владелец или администратор.' });
    case Status.noFile:
      /* Знак замены появляется там, где имя записано не в UTF-8. Обратно его не восстановить. */
      if (path.includes('\uFFFD')) return new UserError({ code: 'not-found', message: 'Имя записано в другой кодировке, поэтому открыть его отсюда нельзя. Откройте его в терминале.' });
      return new UserError({ code: 'not-found', message: what === 'folder' ? 'Этой папки на сервере уже нет.' : 'Этого файла на сервере уже нет.' });
    default:
      return new UserError({ code: 'unknown', message: what === 'folder' ? 'Сервер не смог прочитать эту папку.' : 'Сервер не смог прочитать этот файл.' });
  }
}
