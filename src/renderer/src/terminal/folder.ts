/**
 * Папка из последовательности OSC 7: file://сервер/путь. Её присылает сама оболочка.
 * Текст команд мы не разбираем, поэтому без неё папку просто не знаем.
 */
export function parseFolder(data: string): { host: string; path: string } | null {
  const match = /^file:\/\/([^/]*)(\/.*)$/s.exec(data);
  if (!match || data.length > 8192) return null;
  const raw = match[2] ?? '/';
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    /* Некоторые оболочки не кодируют проценты в именах. */
  }
  if (path.includes('\0')) return null;
  const clean = path.replace(/\/+/g, '/');
  return { host: match[1] ?? '', path: clean.length > 1 ? clean.replace(/\/$/, '') : clean };
}

/** Команда, после которой bash или zsh сообщают папку. Действует до закрытия терминала, на сервере ничего не меняет. */
export function reportCommand(shell: string): string | null {
  const report = (host: string): string => `__cwd() { printf '\\033]7;file://%s%s\\033\\\\' "$${host}" "\${PWD//\\%/%25}"; }`;
  if (shell === 'bash') return `${report('HOSTNAME')}; PROMPT_COMMAND="__cwd;$PROMPT_COMMAND"`;
  if (shell === 'zsh') return `${report('HOST')}; precmd_functions+=(__cwd)`;
  return null;
}
