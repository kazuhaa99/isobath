import type { Stats } from 'ssh2';
import { IMAGE_LIMIT, PART_LIMIT, type Entry, type EntryKind, type FileMeta, type FilesStart, type Folder, type OpenedFile, type PlaceKind, type TextEncoding, type TextPart } from '../../shared/files';
import { UserError } from '../ipc/router';
import { decodeInto } from '../ssh/quote';
import { runText } from '../ssh/remote';
import { decodePart, readContent } from './content';
import { isSafeName, joinRemote } from './paths';
import { explain, type RawEntry, type Sftp, type SftpLink } from './sftp';

/** Кто мы на сервере: по этому видно, какие папки закрыты. */
interface Identity {
  uid: number;
  groups: Set<number>;
}

const ROOT: Identity = { uid: 0, groups: new Set() };

const PLACES: [PlaceKind, string][] = [
  ['settings', '/etc/nginx'],
  ['settings', '/etc/apache2'],
  ['settings', '/etc/httpd'],
  ['settings', '/etc/caddy'],
  ['sites', '/var/www'],
  ['sites', '/srv/www'],
  ['sites', '/usr/share/nginx/html'],
  ['logs', '/var/log'],
  ['databases', '/var/lib/postgresql'],
  ['databases', '/var/lib/mysql'],
  ['databases', '/var/lib/mongodb'],
  ['databases', '/var/lib/redis'],
  ['databases', '/var/lib/clickhouse'],
  ['containers', '/var/lib/docker'],
  ['containers', '/var/lib/containerd'],
  ['containers', '/var/lib/containers'],
];

/** Дальше имена не помогают, а память кончается. */
const MAX_ENTRIES = 200_000;

const kindOf = (stats: Stats): EntryKind => (stats.isDirectory() ? 'folder' : stats.isFile() ? 'file' : 'other');

/** Владелец есть только в строке, похожей на вывод ls. Не разобрали – показываем номер. */
export function ownerOf(longname: string, uid: number): string {
  const owner = /^\S{10}\S?\s+\d+\s+(\S+)\s/.exec(longname)?.[1];
  return owner && isSafeName(owner) ? owner : String(uid);
}

/** Пустит ли сервер внутрь, если судить по правам. Для папки нужны чтение и вход, для файла чтение. */
export function isLocked({ mode, uid, gid }: { mode: number; uid: number; gid: number }, me: Identity | null, folder: boolean): boolean {
  if (!me || me.uid === 0) return false;
  const shift = uid === me.uid ? 6 : me.groups.has(gid) ? 3 : 0;
  const need = folder ? 0o5 : 0o4;
  return ((mode >> shift) & need) !== need;
}

export function toEntry({ filename, longname, attrs }: RawEntry, target: Stats | null | undefined, me: Identity | null): Entry {
  /* target: undefined – не ссылка, null – ссылка в никуда. */
  const stats = target ?? attrs;
  const kind = target === null ? 'other' : kindOf(stats);
  return {
    name: filename,
    kind,
    link: target === undefined ? null : target ? 'ok' : 'broken',
    size: stats.size,
    changed: stats.mtime * 1000,
    owner: ownerOf(longname, attrs.uid),
    locked: kind !== 'other' && isLocked(stats, me, kind === 'folder'),
  };
}

/** Папки и файлы одного сервера. Только чтение. */
export class FileBrowser {
  private me: Promise<Identity | null> | null = null;
  private readonly reading = new Map<string, { stopped: boolean }>();

  constructor(private readonly link: SftpLink) {}

  async start(): Promise<FilesStart> {
    const sftp = await this.link.lane('browse');
    const home = await sftp.realpath('.').catch(() => '/');
    const candidates: [PlaceKind, string][] = [...PLACES, ['keys', joinRemote(home, '.ssh')]];
    const found = await Promise.all(candidates.map(([, path]) => sftp.stat(path).then((stats) => stats.isDirectory(), () => false)));
    return { home, places: candidates.flatMap(([kind, path], index) => (found[index] ? [{ kind, path }] : [])) };
  }

  /** Читает одну папку. Внутрь вложенных не заходит. */
  async list(requestId: string, path: string, progress: (count: number) => void): Promise<Folder> {
    const reading = { stopped: false };
    this.reading.set(requestId, reading);
    try {
      const [sftp, me] = await Promise.all([this.link.reader('browse'), this.link.elevated ? ROOT : this.identity()]);
      const handle = await sftp.openFolder(path);
      const entries: Entry[] = [];
      let partial = false;
      try {
        for (;;) {
          const raw = await sftp.readFolder(handle);
          if (!raw) break;
          const named = raw.filter(({ filename }) => isSafeName(filename));
          entries.push(...(await Promise.all(named.map(async (entry) => toEntry(entry, await this.target(sftp, path, entry), me)))));
          if (reading.stopped || entries.length >= MAX_ENTRIES) {
            partial = true;
            break;
          }
          progress(entries.length);
        }
      } finally {
        sftp.close(handle).catch(() => undefined);
      }
      return { entries, partial };
    } catch (error) {
      throw explain(error, path, 'folder');
    } finally {
      this.reading.delete(requestId);
    }
  }

  stop(requestId: string): void {
    const reading = this.reading.get(requestId);
    if (reading) reading.stopped = true;
  }

  /** Открывает файл для просмотра. Больше 5 МБ сразу не читаем, кроме картинки, о которой попросили. */
  open(path: string, whole: boolean): Promise<OpenedFile> {
    return this.withFile(path, async (sftp, handle, meta) => {
      const limit = whole ? Math.min(meta.size, IMAGE_LIMIT) : PART_LIMIT;
      /* У файлов из /proc размер нулевой, поэтому конец узнаём чтением: просим на байт больше. */
      const bytes = await sftp.readFully(handle, limit + 1, 0);
      const ended = bytes.length <= limit;
      return { meta, content: readContent(ended ? bytes : bytes.subarray(0, limit), ended) };
    });
  }

  more(path: string, from: number, encoding: TextEncoding): Promise<TextPart> {
    return this.withFile(path, async (sftp, handle) => {
      const bytes = await sftp.readFully(handle, PART_LIMIT + 1, from);
      const ended = bytes.length <= PART_LIMIT;
      return decodePart(ended ? bytes : bytes.subarray(0, PART_LIMIT), from, ended, encoding);
    });
  }

  /** Имя владельца папки. SFTP отдаёт только номер, поэтому спрашиваем командой. */
  async owner(path: string): Promise<string | null> {
    const name = (await runText(this.link.connection, `${decodeInto('path', path)}; stat -c %U -- "$path"`).catch(() => '')).trim();
    return /^[\w.@-]{1,64}\$?$/.test(name) && name !== 'UNKNOWN' ? name : null;
  }

  private async withFile<T>(path: string, read: (sftp: Sftp, handle: Buffer, meta: FileMeta) => Promise<T>): Promise<T> {
    try {
      const sftp = await this.link.reader('browse');
      const stats = await sftp.stat(path);
      /* Канал или устройство могли бы молчать бесконечно, поэтому открываем только обычные файлы. */
      if (!stats.isFile()) throw new UserError({ code: 'not-allowed', message: 'Это не обычный файл, а устройство или канал. Показать в нём нечего.' });
      const handle = await sftp.open(path, 'r');
      try {
        return await read(sftp, handle, { size: stats.size, changed: stats.mtime * 1000 });
      } finally {
        sftp.close(handle).catch(() => undefined);
      }
    } catch (error) {
      throw explain(error, path, 'file');
    }
  }

  private async target(sftp: Sftp, folder: string, { filename, attrs }: RawEntry): Promise<Stats | null | undefined> {
    if (!attrs.isSymbolicLink()) return undefined;
    return sftp.stat(joinRemote(folder, filename)).catch(() => null);
  }

  private identity(): Promise<Identity | null> {
    this.me ??= runText(this.link.connection, 'id -u; id -G').then(
      (text) => {
        const [uid = '', groups = ''] = text.trim().split('\n');
        return /^\d+$/.test(uid) ? { uid: Number(uid), groups: new Set(groups.split(/\s+/).map(Number)) } : null;
      },
      () => {
        this.me = null;
        return null;
      },
    );
    return this.me;
  }

  async uid(): Promise<number | null> {
    return (await this.identity())?.uid ?? null;
  }
}
