/** Карта диска глазами окна. Пути пришли с сервера, доверять им нельзя. */

export interface DiskInfo {
  /** Где подключён диск: «/» или, например, «/data». */
  mount: string;
  total: number;
  used: number;
  free: number;
}

export type ScanState =
  | 'running'
  | 'done'
  /** Остановил человек. */
  | 'stopped'
  /** Пропала связь. */
  | 'lost'
  | 'failed';

/** Папка и её размер в байтах вместе со всем, что внутри. */
export type ScanEntry = [path: string, size: number];

export interface DiskScan {
  id: string;
  disk: DiskInfo;
  state: ScanState;
  /** Когда закончился или прервался подсчёт. Пока идёт – когда начался. */
  at: number;
  entries: ScanEntry[];
  /** Папки, в которые не пустили. Их размер в карту не вошёл. */
  denied: string[];
  deniedTotal: number;
}

/** Что прибавилось с прошлого сообщения. from – сколько папок окно уже должно знать. */
export interface ScanStep extends Omit<DiskScan, 'disk' | 'entries'> {
  from: number;
  entries: ScanEntry[];
}

export interface DiskStart {
  disks: DiskInfo[];
  /** Идущий или последний подсчёт. */
  scan: DiskScan | null;
}

/** Программа и её доля всего процессора, от 0 до 1. Одинаковые процессы сложены. */
export interface ProcessLoad {
  name: string;
  count: number;
  cpu: number;
}
