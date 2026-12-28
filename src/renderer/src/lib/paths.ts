/** Пути на сервере. Всегда полные, с прямой чертой. */

export const join = (folder: string, name: string): string => `${folder === '/' ? '' : folder}/${name}`;

export const parts = (path: string): string[] => path.split('/').filter(Boolean);

export function parentOf(path: string): string | null {
  const names = parts(path);
  return names.length ? `/${names.slice(0, -1).join('/')}` : null;
}

export const nameOf = (path: string): string => parts(path).at(-1) ?? '/';

/** Все папки над этой, начиная с корня. */
export function ancestors(path: string): string[] {
  const names = parts(path);
  return ['/', ...names.slice(0, -1).map((_, index) => `/${names.slice(0, index + 1).join('/')}`)].slice(0, Math.max(1, names.length));
}

/**
 * Имя для экрана. Управляющие символы становятся видимыми значками, а знаки, меняющие направление письма,
 * заменяются: с ними «отчёт[RLO]gpj.exe» выглядел бы картинкой.
 */
export const visible = (name: string): string =>
  name
    .replace(/[\0-\x1f]/g, (char) => String.fromCharCode(0x2400 + char.charCodeAt(0)))
    .replace(/\x7f/g, '\u2421')
    .replace(/[\x80-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '\uFFFD');

/**
 * Путь для команды, которую человек увидит в терминале. Перевод строки внутри имени запустил бы её сразу,
 * поэтому управляющие символы и обратную черту пишем кодами.
 */
export function shellPath(path: string): string {
  if (/^[\w./@%+,:-]+$/.test(path)) return path;
  if (!/[\\\p{Cc}]/u.test(path)) return `'${path.replaceAll("'", `'\\''`)}'`;
  const coded = path.replace(/['\\\p{Cc}]/gu, (char) => [...new TextEncoder().encode(char)].map((byte) => `\\${byte.toString(8).padStart(3, '0')}`).join(''));
  return `$'${coded}'`;
}

/** Порядок как в проводнике Windows: числа по величине, латиница, потом кириллица. */
export const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
