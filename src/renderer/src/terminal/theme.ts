import type { ITheme } from '@xterm/xterm';

const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Общие цвета берутся из tokens.css, остальные – палитра ANSI, она есть только здесь. */
export const terminalTheme = (): ITheme => ({
  background: token('--term'),
  foreground: token('--term-ink'),
  cursor: token('--term-ink'),
  cursorAccent: token('--term'),
  selectionBackground: '#2B5C8C',
  selectionInactiveBackground: '#24435F',
  scrollbarSliderBackground: 'rgba(138, 160, 177, .28)',
  scrollbarSliderHoverBackground: 'rgba(138, 160, 177, .45)',
  scrollbarSliderActiveBackground: 'rgba(138, 160, 177, .6)',
  black: token('--term-raised'),
  red: '#F08A7E',
  green: '#8FD3A8',
  yellow: '#F0C074',
  blue: '#8CBCF5',
  magenta: '#C9A6F0',
  cyan: '#8FD3C8',
  white: '#D6E2EA',
  brightBlack: '#7C94A6',
  brightRed: '#FFA99F',
  brightGreen: '#B0E6C3',
  brightYellow: '#FFD996',
  brightBlue: '#B3D4FF',
  brightMagenta: '#DFC5FF',
  brightCyan: '#B5EBE1',
  brightWhite: '#FFFFFF',
});
