/** На Mac другие клавиши, кнопки окна слева, а в терминале zsh, а не PowerShell. */
export const isMac = navigator.platform.startsWith('Mac');

/** Как называется окно терминала. */
export const TERMINAL_NAME = isMac ? 'Терминал' : 'PowerShell';
