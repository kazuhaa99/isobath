import { posix } from 'node:path';

/** Имя из ответа сервера. Косая черта и «..» вывели бы за пределы папки. */
export const isSafeName = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[/\0]/.test(name);

export const joinRemote = (folder: string, name: string): string => posix.join(folder, name);

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/** Имя, которое примет Windows: без запрещённых знаков, служебных имён и невидимых символов. */
export function localName(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 200);
  if (!clean) return 'файл';
  return RESERVED.test(clean) ? `_${clean}` : clean;
}

/** «отчёт.pdf» → «отчёт (2).pdf». Двойные расширения вроде .tar.gz не разрываем. */
export function numbered(name: string, n: number): string {
  const { base, ext } = /^(?<base>.+?)(?<ext>(\.tar)?\.[^.\s]{1,10})?$/s.exec(name)?.groups ?? {};
  return `${base ?? name} (${n})${ext ?? ''}`;
}
