import { existsSync } from 'node:fs';
import path from 'node:path';

export interface ShellCommand {
  file: string;
  args: string[];
  title: string;
}

type Env = Record<string, string | undefined>;

/** На Windows имена переменных среды не различают регистр. */
const read = (env: Env, name: string): string | undefined => {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
};

/** Сначала PowerShell 7 (pwsh), если он установлен, иначе встроенный в Windows. */
export function findPowerShell(env: Env, exists: (file: string) => boolean = existsSync): ShellCommand | null {
  const { join, isAbsolute } = path.win32;
  const known = [read(env, 'ProgramW6432'), read(env, 'ProgramFiles')].flatMap((dir) => (dir ? [join(dir, 'PowerShell', '7')] : []));
  /* Относительные записи PATH пропускаем: иначе запустился бы файл из случайной папки. */
  const inPath = (read(env, 'Path') ?? '').split(';').map((dir) => dir.trim().replace(/^"|"$/g, '')).filter((dir) => dir && isAbsolute(dir));
  for (const dir of [...known, ...inPath]) {
    const file = join(dir, 'pwsh.exe');
    if (exists(file)) return { file, args: ['-NoLogo'], title: 'PowerShell 7' };
  }
  const builtin = join(read(env, 'SystemRoot') ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return exists(builtin) ? { file: builtin, args: ['-NoLogo'], title: 'PowerShell 5.1' } : null;
}

/** На macOS и Linux локальная вкладка открывает pwsh, а без него обычную оболочку. */
export function findLocalShell(platform: NodeJS.Platform, env: Env, exists: (file: string) => boolean = existsSync): ShellCommand | null {
  if (platform === 'win32') return findPowerShell(env, exists);
  for (const dir of (env['PATH'] ?? '').split(':').filter((item) => item.startsWith('/'))) {
    const file = path.posix.join(dir, 'pwsh');
    if (exists(file)) return { file, args: ['-NoLogo'], title: 'PowerShell' };
  }
  const shell = env['SHELL'];
  const usual = platform === 'darwin' ? '/bin/zsh' : '/bin/sh';
  const fallback = shell && path.posix.isAbsolute(shell) && exists(shell) ? shell : usual;
  return exists(fallback) ? { file: fallback, args: ['-l'], title: path.posix.basename(fallback) } : null;
}

/**
 * Среда для оболочки: всё как у пользователя, но без внутренних переменных Electron и сборки.
 * Приложение, открытое из Finder, не получает от macOS язык, и без него кириллица в оболочке ломается.
 */
export function shellEnv(env: Env, version: string, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || /^(ELECTRON_|ISOBATH_|NODE_OPTIONS$|NODE_ENV|VITE_|npm_)/i.test(name)) continue;
    clean[name] = value;
  }
  if (platform === 'darwin' && !clean['LANG'] && !clean['LC_ALL'] && !clean['LC_CTYPE']) clean['LANG'] = 'en_US.UTF-8';
  return { ...clean, TERM_PROGRAM: 'Isobath', TERM_PROGRAM_VERSION: version, COLORTERM: 'truecolor' };
}
