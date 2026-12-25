import { plural } from './text';

const GB = 1024 ** 3;

/** 62,5 · 352 · 0,4 */
export function gigabytes(bytes: number): string {
  const value = bytes / GB;
  return value.toLocaleString('ru', { maximumFractionDigits: value >= 100 ? 0 : 1 });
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
