import path from 'node:path';
import type { ImportCandidate } from '../../shared/servers';

interface Block {
  patterns: string[];
  values: Map<string, string>;
}

const words = (text: string): string[] => [...text.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2] ?? '');
const matches = (pattern: string, name: string): boolean =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 'i').test(name);

/**
 * Читает ~/.ssh/config. Блоки Match пропускаем целиком: в них бывают команды,
 * а импорт списка не должен ничего запускать.
 */
export function parseSshConfig(text: string, home: string, currentUser: string): ImportCandidate[] {
  const blocks: Block[] = [{ patterns: ['*'], values: new Map() }];
  let skipping = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const match = /^([A-Za-z]+)(?:\s*=\s*|\s+)(.+)$/.exec(line);
    if (!match || line.startsWith('#')) continue;
    const key = (match[1] ?? '').toLowerCase();
    const value = match[2] ?? '';
    if (key === 'match') skipping = true;
    else if (key === 'host') {
      skipping = false;
      blocks.push({ patterns: words(value), values: new Map() });
    } else if (!skipping) {
      /* В OpenSSH действует первое найденное значение. */
      const { values } = blocks.at(-1) as Block;
      if (!values.has(key)) values.set(key, words(value)[0] ?? '');
    }
  }

  const names = [...new Set(blocks.flatMap(({ patterns }) => patterns).filter((name) => !/[*?!]/.test(name)))];
  return names.map((name) => {
    const suits = blocks.filter(({ patterns }) =>
      patterns.some((pattern) => !pattern.startsWith('!') && matches(pattern, name)) &&
      !patterns.some((pattern) => pattern.startsWith('!') && matches(pattern.slice(1), name)));
    const get = (key: string): string | null => suits.find(({ values }) => values.has(key))?.values.get(key) ?? null;
    const host = (get('hostname') ?? name).replaceAll('%h', name);
    const port = Number(get('port') ?? 22);
    const jump = [get('proxyjump'), get('proxycommand')].some((value) => value !== null && value.toLowerCase() !== 'none');
    return {
      name,
      host,
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 22,
      user: get('user') ?? currentUser,
      keyPath: resolveKey(get('identityfile'), home, { host, name }),
      blocked: jump ? 'Подключение через другой сервер пока не поддерживается' : null,
    };
  });
}

function resolveKey(value: string | null, home: string, names: { host: string; name: string }): string | null {
  if (!value || value.toLowerCase() === 'none') return null;
  const file = value.replace(/^~(?=[/\\]|$)/, home).replaceAll('%d', home).replaceAll('%h', names.host).replaceAll('%n', names.name);
  return path.isAbsolute(file) ? path.normalize(file) : path.join(home, file);
}
