import { plural } from './text';

const GB = 1024 ** 3;

/** 62,5 · 352 · 0,4 */
export function gigabytes(bytes: number): string {
  const value = bytes / GB;
  return value.toLocaleString('ru', { maximumFractionDigits: value >= 100 ? 0 : 1 });
}

const UNITS = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];

/** 412 Б · 1,1 КБ · 86 КБ · 1,2 ГБ */
export function bytes(size: number): string {
  const power = size < 1 ? 0 : Math.min(UNITS.length - 1, Math.floor(Math.log2(size) / 10));
  const value = size / 1024 ** power;
  return `${value.toLocaleString('ru', { maximumFractionDigits: power === 0 || value >= 10 ? 0 : 1 })} ${UNITS[power]}`;
}

/** Коротко для таблицы: «сегодня 15:40», «14 дек. 16:22», «3 мар. 2024». */
export function shortMoment(at: number, now = Date.now()): string {
  const date = new Date(at);
  const today = new Date(now);
  const time = date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `сегодня ${time}`;
  const day = date.toLocaleDateString('ru', { day: 'numeric', month: 'short' });
  return date.getFullYear() === today.getFullYear() ? `${day} ${time}` : `${day} ${date.getFullYear()}`;
}

/** Сколько осталось: «37 с», «4 мин», «2 ч 10 мин». */
export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} с`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ''}`;
}

export const percent = (share: number): string => `${Math.round(share * 100)} %`;

/** «23 декабря, 18:40», а для сегодняшнего дня «сегодня, 18:40». */
export function moment(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date(now).toDateString()) return `сегодня, ${time}`;
  return `${date.toLocaleDateString('ru', { day: 'numeric', month: 'long' })}, ${time}`;
}

/** Отпечаток группами по восемь знаков: так его легче сверять глазами. */
export const spaced = (fingerprint: string): string => fingerprint.match(/.{1,8}/g)?.join(' ') ?? fingerprint;

/** Как назвать вид ключа человеку и в каком файле сервер его держит. Незнакомый вид показываем как есть. */
export function hostKey(type: string): { name: string; file: string | null } {
  if (type === 'ssh-ed25519') return { name: 'ED25519', file: 'ssh_host_ed25519_key.pub' };
  if (type === 'ssh-rsa') return { name: 'RSA', file: 'ssh_host_rsa_key.pub' };
  if (type.startsWith('ecdsa-sha2-')) return { name: 'ECDSA', file: 'ssh_host_ecdsa_key.pub' };
  return { name: type, file: null };
}

export const count = (n: number, one: string, few: string, many: string): string => `${n.toLocaleString('ru')} ${plural(n, one, few, many)}`;
