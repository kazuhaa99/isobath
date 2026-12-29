import { type BrowserWindow, nativeTheme } from 'electron';
import { z } from 'zod';
import type { Appearance } from '../shared/ipc';
import { appearance } from '../shared/schema';
import { JsonFile } from './store/json-file';

/** Цвета самого окна: пока грузится страница и под кнопками Windows. Те же, что --desk, --bg и --ink. */
const COLORS = {
  light: { desk: '#C6D4DD', bar: '#EEF2F5', ink: '#12212E' },
  dark: { desk: '#142331', bar: '#1A2834', ink: '#E3ECF2' },
};
export const windowColors = () => {
  const { desk, bar, ink } = nativeTheme.shouldUseDarkColors ? COLORS.dark : COLORS.light;
  return { backgroundColor: desk, titleBarOverlay: { color: bar, symbolColor: ink, height: 39 } };
};

export class AppearanceStore {
  value: Appearance = { theme: 'system', animated: true };
  private readonly file: JsonFile<Appearance>;

  constructor(path: string) {
    this.file = new JsonFile(path, appearance as z.ZodType<Appearance>, this.value);
  }

  async load(): Promise<void> {
    this.value = await this.file.read();
    nativeTheme.themeSource = this.value.theme;
  }

  async set(value: Appearance): Promise<void> {
    this.value = value;
    nativeTheme.themeSource = value.theme;
    await this.file.write(value);
  }
}

/** Тему могут сменить и здесь, и в настройках системы. */
export function followTheme(window: BrowserWindow): void {
  const paint = (): void => {
    const { backgroundColor, titleBarOverlay } = windowColors();
    window.setBackgroundColor(backgroundColor);
    if (process.platform === 'win32') window.setTitleBarOverlay(titleBarOverlay);
  };
  nativeTheme.on('updated', paint);
  window.once('closed', () => nativeTheme.off('updated', paint));
}
