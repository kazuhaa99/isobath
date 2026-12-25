import { readFile } from 'node:fs/promises';
import { release, userInfo } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerMonitor, protocol, safeStorage, session, type WebContents } from 'electron';
import { Channel, type AppInfo } from '../shared/ipc';
import { createRouter, UserError } from './ipc/router';
import { serveApp } from './protocol';
import { APP_ORIGIN, APP_SCHEME, createSenderCheck, denyPermissions, lockNavigation, originOf, secureWebPreferences } from './security';
import { ignoreSystemAgent } from './ssh/auth';
import { parseSshConfig } from './ssh/config';
import { restrictToLocalhost } from './ssh/connect';
import { ServerManager } from './ssh/manager';
import { KnownHosts } from './store/known-hosts';
import { SecretStore } from './store/secrets';
import { ServerStore } from './store/servers';
import { TerminalManager, type TerminalOwner } from './terminal/manager';
import { startLocalShell } from './terminal/pty';
import { findLocalShell, shellEnv, type ShellCommand } from './terminal/shell';

/* Эти переменные работают только при разработке. В собранном приложении они не читаются. */
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const testing = !app.isPackaged && process.env['ISOBATH_TEST'] === '1';

const allowedOrigin = devUrl ? originOf(devUrl) : APP_ORIGIN;
const terminals = new TerminalManager();
let mainWindow: BrowserWindow | null = null;

/* Тесты не видят настоящий ~/.ssh и не могут подключиться дальше этого компьютера. */
const sshHome = testing ? join(app.getPath('userData'), 'home') : app.getPath('home');
if (testing) {
  restrictToLocalhost();
  ignoreSystemAgent();
}

app.enableSandbox();
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }]);
lockNavigation(app, allowedOrigin);

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Isobath',
    backgroundColor: '#C6D4DD',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#EEF2F5', symbolColor: '#12212E', height: 39 },
    /* тесты не должны выскакивать поверх работы */
    ...(testing ? { x: -20_000, y: 0, skipTaskbar: true, focusable: true } : {}),
    webPreferences: {
      ...secureWebPreferences,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      devTools: !app.isPackaged,
      backgroundThrottling: !testing,
    },
  });
  mainWindow = window;
  window.setMenuBarVisibility(false);
  window.once('ready-to-show', () => (testing ? window.showInactive() : window.show()));

  const contentsId = window.webContents.id;
  const closeShells = (): void => terminals.closeAll(contentsId);
  window.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeShells();
  });
  window.webContents.on('render-process-gone', closeShells);
  window.on('closed', () => {
    closeShells();
    mainWindow = null;
  });

  void window.loadURL(devUrl ?? `${APP_ORIGIN}/`);
}

function ownerOf(contents: WebContents): TerminalOwner {
  const send = (channel: string, ...args: unknown[]): void => {
    if (!contents.isDestroyed()) contents.send(channel, ...args);
  };
  return {
    id: contents.id,
    data: (id, data) => send(Channel.terminalData, id, data),
    exit: (id, exit) => send(Channel.terminalExit, id, exit),
  };
}

/** В тестах PowerShell не читает профиль и не пишет команды в историю пользователя. */
function localShell(): ShellCommand | null {
  const shell = findLocalShell(process.platform, process.env);
  if (!shell || !testing || process.platform !== 'win32') return shell;
  return { ...shell, args: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', 'Set-PSReadLineOption -HistorySaveStyle SaveNothing'] };
}

function registerIpc(servers: ServerManager, secrets: SecretStore): void {
  const router = createRouter(ipcMain, createSenderCheck(allowedOrigin));

  router.handle(Channel.appInfo, (): AppInfo => {
    const { platform } = process;
    return { version: app.getVersion(), canRemember: secrets.canRemember, platform: platform === 'win32' || platform === 'darwin' || platform === 'linux' ? platform : 'other' };
  });
  router.handle(Channel.clipboardRead, () => clipboard.readText());
  router.handle(Channel.clipboardWrite, (_sender, text) => clipboard.writeText(text));

  router.handle(Channel.serversList, () => servers.list());
  router.handle(Channel.serversRemove, (_sender, id) => servers.remove(id));
  router.handle(Channel.serversConnect, (_sender, id) => servers.connect(id));
  router.handle(Channel.serversDisconnect, (_sender, id) => servers.disconnect(id));
  router.handle(Channel.serversSecret, (_sender, id, secret, remember) => servers.provideSecret(id, secret, remember));
  router.handle(Channel.serversTrustKey, (_sender, id, fingerprint) => servers.trustChangedKey(id, fingerprint));
  router.handle(Channel.serversImport, async () => {
    const text = await readFile(join(sshHome, '.ssh', 'config'), 'utf8').catch(() => '');
    return parseSshConfig(text, sshHome, userInfo().username);
  });
  router.handle(Channel.serversPickKey, async () => {
    const options = { title: 'Выберите закрытый ключ', defaultPath: join(sshHome, '.ssh'), properties: ['openFile', 'showHiddenFiles'] } satisfies Electron.OpenDialogOptions;
    const { filePaths } = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    return filePaths[0] ?? null;
  });

  router.handle(Channel.checkStart, (_sender, checkId, draft, replaceId) => servers.startCheck(checkId, draft, replaceId));
  router.handle(Channel.checkTrust, (_sender, checkId, fingerprint) => servers.trustCheck(checkId, fingerprint));
  router.handle(Channel.checkSecret, (_sender, checkId, secret, remember) => servers.secretForCheck(checkId, secret, remember));
  router.handle(Channel.checkSave, (_sender, checkId) => servers.saveCheck(checkId));
  router.handle(Channel.checkCancel, (_sender, checkId) => servers.cancelCheck(checkId));

  router.handle(Channel.terminalOpenServer, async (sender, id, serverId, program, size) => {
    terminals.reserve(id);
    const { process, title } = await servers.openShell(serverId, program, size);
    terminals.open(ownerOf(sender), id, () => process);
    return { title };
  });
  router.handle(Channel.terminalOpenLocal, (sender, id, size) => {
    const shell = localShell();
    if (!shell) {
      throw new UserError({ code: 'shell-missing', message: 'PowerShell не найден на этом компьютере. Установите его и повторите.' });
    }
    terminals.open(ownerOf(sender), id, () => startLocalShell(shell, size, app.getPath('home'), shellEnv(process.env, app.getVersion())));
    const build = process.platform === 'win32' ? Number(release().split('.')[2]) : NaN;
    return Number.isInteger(build) ? { title: shell.title, windowsBuild: build } : { title: shell.title };
  });
  router.on(Channel.terminalInput, (sender, id, data) => terminals.input(sender.id, id, data));
  router.on(Channel.terminalResize, (sender, id, size) => terminals.resize(sender.id, id, size));
  router.on(Channel.terminalAck, (sender, id, chars) => terminals.ack(sender.id, id, chars));
  router.on(Channel.terminalClose, (sender, id) => terminals.close(sender.id, id));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    if (!mainWindow) createWindow();
  });
  app.on('before-quit', () => terminals.closeAll());

  void app.whenReady().then(async () => {
    denyPermissions(session.defaultSession);
    serveApp(protocol, join(import.meta.dirname, '../renderer'));

    const file = (name: string): string => join(app.getPath('userData'), name);
    const store = new ServerStore(file('servers.json'), file('last-seen.json'));
    const knownHosts = new KnownHosts(file('known-hosts.json'));
    const secrets = new SecretStore(file('secrets.json'), safeStorage);
    await Promise.all([store.load(), knownHosts.load(), secrets.load()]);

    const toWindow = (channel: string, ...args: unknown[]): void => {
      if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(channel, ...args);
    };
    const servers = new ServerManager(store, knownHosts, secrets, {
      servers: (list) => toWindow(Channel.serversChanged, list),
      check: (checkId, state) => toWindow(Channel.checkChanged, checkId, state),
    });
    app.on('before-quit', () => servers.dispose());
    powerMonitor.on('resume', () => servers.resume());

    registerIpc(servers, secrets);
    servers.connectAll();
    createWindow();
  });
}
