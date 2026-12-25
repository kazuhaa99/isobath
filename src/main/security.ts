import type { App, BrowserWindowConstructorOptions, IpcMainEvent, IpcMainInvokeEvent, Session } from 'electron';

/** Адрес собственного протокола, с которого грузится собранный интерфейс. */
export const APP_SCHEME = 'isobath';
export const APP_ORIGIN = `${APP_SCHEME}://app`;

/** Настройки окна, от которых зависит защита. Менять их нельзя, за этим следит тест. */
export const secureWebPreferences = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  spellcheck: false,
} as const satisfies BrowserWindowConstructorOptions['webPreferences'];

/**
 * Скрипты только свои, сети у окна нет: соединяется с серверами основной процесс.
 * Встроенные стили нужны xterm.js, он раскрашивает ими текст.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function originOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

/** Принимаем вызовы только от главного кадра нашего интерфейса. */
export function createSenderCheck(allowedOrigin: string) {
  return (event: Pick<IpcMainEvent | IpcMainInvokeEvent, 'sender' | 'senderFrame'>): boolean => {
    const frame = event.senderFrame;
    return frame !== null && frame === event.sender.mainFrame && originOf(frame.url) === allowedOrigin;
  };
}

/** Окну не нужны камера, уведомления, геопозиция и прочее, поэтому отказываем во всём. */
export function denyPermissions(session: Session): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
}

/** Никаких новых окон, переходов на другие адреса и вложенных страниц. */
export function lockNavigation(app: Pick<App, 'on'>, allowedOrigin: string): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => {
      if (originOf(event.url) !== allowedOrigin) event.preventDefault();
    });
    contents.on('will-redirect', (event) => {
      if (originOf(event.url) !== allowedOrigin) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}
