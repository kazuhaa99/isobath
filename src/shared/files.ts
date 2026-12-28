/** Файлы сервера глазами окна. Имена и содержимое пришли с сервера, доверять им нельзя. */

export type EntryKind = 'folder' | 'file' | 'other';

export interface Entry {
  name: string;
  /** Для ссылки – вид того, на что она ведёт. */
  kind: EntryKind;
  link: 'ok' | 'broken' | null;
  size: number;
  /** Время изменения, миллисекунды. */
  changed: number;
  owner: string;
  /** По правам видно, что нас сюда не пустят. Окончательный ответ даёт только сервер. */
  locked: boolean;
}

export interface Folder {
  entries: Entry[];
  /** Прочитано не всё: чтение остановили или файлов слишком много. */
  partial: boolean;
}

export type PlaceKind = 'settings' | 'sites' | 'logs' | 'databases' | 'containers' | 'keys';

export interface QuickPlace {
  kind: PlaceKind;
  path: string;
}

export interface FilesStart {
  home: string;
  places: QuickPlace[];
}

export type TextEncoding = 'utf-8' | 'utf-16le' | 'windows-1251';

export interface TextPart {
  text: string;
  /** С какого байта читать дальше. Пусто, если файл прочитан до конца. */
  next: number | null;
}

export interface FileMeta {
  size: number;
  changed: number;
}

export type FileContent =
  | ({ kind: 'text'; encoding: TextEncoding } & TextPart)
  | { kind: 'image'; type: string; bytes: Uint8Array<ArrayBuffer> }
  /** Картинка больше 5 МБ: целиком её читаем только по просьбе. */
  | { kind: 'large-image' }
  | { kind: 'binary' };

export interface OpenedFile {
  meta: FileMeta;
  content: FileContent;
}

export interface UploadFile {
  name: string;
  size: number;
  /** На сервере уже есть файл с таким именем. */
  existing: (FileMeta & { /** Принадлежит другому: после замены владелец сменится. */ foreign: boolean }) | null;
  /** Почему этот файл загрузить нельзя. */
  blocked: string | null;
}

export interface UploadPlan {
  id: string;
  folder: string;
  files: UploadFile[];
  /** Свободно на диске сервера. Пусто, если сервер не сообщает. */
  free: number | null;
}

export type TransferState =
  | { kind: 'queued' }
  /** speed – байты в секунду. Пусто, пока не по чему считать. */
  | { kind: 'active'; speed: number | null }
  /** Связь пропала. Передача продолжится с того же места. */
  | { kind: 'waiting' }
  | { kind: 'done' }
  | { kind: 'failed'; message: string };

export interface TransferView {
  id: string;
  serverId: string;
  direction: 'download' | 'upload';
  name: string;
  /** Папка на сервере. */
  folder: string;
  total: number;
  done: number;
  state: TransferState;
}

/** Больше этого за один раз не читаем. */
export const PART_LIMIT = 5 * 1024 * 1024;
/** Картинку больше этой не показываем, её лучше скачать. */
export const IMAGE_LIMIT = 50 * 1024 * 1024;
