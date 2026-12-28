import { app, net } from 'electron';
import type { UpdateState } from '../shared/ipc';

const REPO = 'kazuhaa99/isobath';
/** Страница постоянная: адрес из ответа сети мы не открываем. */
export const RELEASE_PAGE = `https://github.com/${REPO}/releases/latest`;
const EVERY = 6 * 60 * 60 * 1000;

/** «v0.2.0» новее «0.1.9»? Непонятные и пробные версии не предлагаем. */
export function newerVersion(tag: unknown, current: string): string | null {
  const read = (text: string): number[] | null => /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(text)?.slice(1).map(Number) ?? null;
  const next = typeof tag === 'string' ? read(tag) : null;
  const now = read(current);
  if (!next || !now) return null;
  const at = next.findIndex((part, index) => part !== now[index]);
  return at >= 0 && (next[at] ?? 0) > (now[at] ?? 0) ? next.join('.') : null;
}

export interface Updates {
  readonly state: UpdateState | null;
  /** Перезапускает приложение в новую версию. Есть, только когда она уже скачана. */
  install(): void;
}

/**
 * Проверяет выпуски на GitHub при запуске и раз в шесть часов. О сервере и человеке ничего не отправляет.
 * Windows скачивает новую версию сама. На Mac система разрешает такую замену только приложениям
 * с сертификатом Apple, а его нет, поэтому там показываем, что версия вышла, и ведём на страницу.
 */
export function watchUpdates(changed: (state: UpdateState) => void): Updates {
  const updates = { state: null as UpdateState | null, install: (): void => undefined };
  const found = (state: UpdateState): void => {
    updates.state = state;
    changed(state);
  };
  let check: () => Promise<unknown>;

  if (process.platform === 'win32') {
    let ready: Promise<typeof import('electron-updater').autoUpdater> | null = null;
    const load = async () => {
      const { autoUpdater } = (await import('electron-updater')).default;
      autoUpdater.logger = null;
      autoUpdater.on('error', () => undefined);
      autoUpdater.on('update-downloaded', ({ version }) => {
        updates.install = () => autoUpdater.quitAndInstall(true, true);
        found({ kind: 'ready', version });
      });
      return autoUpdater;
    };
    check = async () => (await (ready ??= load())).checkForUpdates();
  } else {
    check = async () => {
      const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return;
      const version = newerVersion(((await response.json()) as { tag_name?: unknown }).tag_name, app.getVersion());
      if (version) found({ kind: 'available', version });
    };
  }

  /* Нет сети или выпусков – не повод тревожить человека, проверим в следующий раз. */
  const quietly = (): void => void check().catch(() => undefined);
  quietly();
  setInterval(quietly, EVERY).unref();
  return updates;
}
