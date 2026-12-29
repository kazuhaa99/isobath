import { readFile } from 'node:fs/promises';
import { release, userInfo } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerMonitor, protocol, safeStorage, session, shell, type WebContents } from 'electron';
import { Channel, type AppInfo } from '../shared/ipc';
import { AppearanceStore, followTheme, windowColors } from './appearance';
import { TransferManager } from './files/transfers';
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
import { RELEASE_PAGE, type Updates, watchUpdates } from './update';

/* Эти переменные работают только при разработке. В собранном приложении они не читаются. */
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const testing = !app.isPackaged && process.env['ISOBATH_TEST'] === '1';

const allowedOrigin = devUrl ? originOf(devUrl) : APP_ORIGIN;
const terminals = new TerminalManager();
let mainWindow: BrowserWindow | null = null;
let transfers: TransferManager | null = null;
let updates: Updates | null = null;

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
    titleBarStyle: 'hidden',
    ...windowColors(),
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
  followTheme(window);
  window.setMenuBarVisibility(false);
  window.once('ready-to-show', () => (testing ? window.showInactive() : window.show()));

  window.on('close', (event) => {
    if (!transfers?.unfinished) return;
    event.preventDefault();
    void askToClose(window, transfers);
  });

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

/** Передача оборвалась бы молча, поэтому спрашиваем. */
async function askToClose(window: BrowserWindow, moves: TransferManager): Promise<void> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    title: 'Isobath',
    message: moves.unfinished === 1 ? 'Файл ещё передаётся' : `Файлы ещё передаются: ${moves.unfinished}`,
    detail: 'Если закрыть приложение, передача прервётся, а недописанные файлы удалятся.',
    buttons: ['Закрыть приложение', 'Продолжить передачу'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;
  /* Сервер может не ответить, а закрыться надо в любом случае. */
  await Promise.race([moves.abandon(), new Promise((resolve) => setTimeout(resolve, 3000))]);
  if (!window.isDestroyed()) window.close();
}

/** Без меню «Правка» на Mac не работают Cmd+C и Cmd+V. Cmd+W нет намеренно: он закрыл бы все терминалы. */
const MAC_MENU: Electron.MenuItemConstructorOptions[] = [
  {
    role: 'appMenu',
    submenu: [
      { role: 'about', label: 'О программе Isobath' },
      { type: 'separator' },
      { role: 'hide', label: 'Скрыть Isobath' },
      { role: 'hideOthers', label: 'Скрыть остальные' },
      { role: 'unhide', label: 'Показать все' },
      { type: 'separator' },
      { role: 'quit', label: 'Завершить Isobath' },
    ],
  },
  {
    label: 'Правка',
    submenu: [
      { role: 'undo', label: 'Отменить' },
      { role: 'redo', label: 'Повторить' },
      { type: 'separator' },
      { role: 'cut', label: 'Вырезать' },
      { role: 'copy', label: 'Скопировать' },
      { role: 'paste', label: 'Вставить' },
      { role: 'selectAll', label: 'Выбрать все' },
    ],
  },
  { label: 'Окно', submenu: [{ role: 'minimize', label: 'Свернуть' }, { role: 'zoom', label: 'Изменить масштаб окна' }] },
];

/**
 * В обычном меню Electron есть Ctrl+R и Ctrl+W: первое стёрло бы открытые терминалы, второе закрыло бы окно.
 * Оставляем только масштаб.
 */
function setMenu(): void {
  const zoom: Electron.MenuItemConstructorOptions = {
    label: 'Вид',
    submenu: [
      { role: 'zoomIn', label: 'Крупнее', accelerator: 'CommandOrControl+=' },
      { role: 'zoomIn', accelerator: 'CommandOrControl+Plus', visible: false },
      { role: 'zoomOut', label: 'Мельче' },
      { role: 'resetZoom', label: 'Обычный размер' },
      { role: 'togglefullscreen', label: 'Во весь экран' },
    ],
  };
  const developer: Electron.MenuItemConstructorOptions[] = app.isPackaged ? [] : [{ label: 'Разработка', submenu: [{ role: 'toggleDevTools' }] }];
  const mac: Electron.MenuItemConstructorOptions[] = process.platform === 'darwin' ? MAC_MENU : [];
  Menu.setApplicationMenu(Menu.buildFromTemplate([...mac, zoom, ...developer]));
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
  const found = findLocalShell(process.platform, process.env);
  if (!found || !testing || process.platform !== 'win32') return found;
  return { ...found, args: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', 'Set-PSReadLineOption -HistorySaveStyle SaveNothing'] };
}

function registerIpc(servers: ServerManager, secrets: SecretStore, transfers: TransferManager, look: AppearanceStore): void {
  const router = createRouter(ipcMain, createSenderCheck(allowedOrigin));

  router.handle(Channel.appInfo, (): AppInfo => {
    const { platform } = process;
    return { version: app.getVersion(), canRemember: secrets.canRemember, platform: platform === 'win32' || platform === 'darwin' || platform === 'linux' ? platform : 'other' };
  });
  router.handle(Channel.appearanceGet, () => look.value);
  router.handle(Channel.appearanceSet, (_sender, value) => look.set(value));
  router.handle(Channel.updateState, () => updates?.state ?? null);
  router.handle(Channel.updateApply, async () => {
    if (updates?.state?.kind === 'available') return shell.openExternal(RELEASE_PAGE);
    /* Установщик закрыл бы приложение посреди передачи. */
    if (transfers.unfinished) throw new UserError({ code: 'not-allowed', message: 'Дождитесь конца передачи файлов.' });
    updates?.install();
  });
  router.handle(Channel.clipboardRead, () => clipboard.readText());
  router.handle(Channel.clipboardWrite, (_sender, text) => clipboard.writeText(text));

  router.handle(Channel.serversList, () => servers.list());
  router.handle(Channel.serversRemove, (_sender, id) => {
    transfers.forgetServer(id);
    return servers.remove(id);
  });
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

  router.handle(Channel.filesStart, (_sender, serverId) => servers.files(serverId).start());
  router.handle(Channel.filesList, (sender, serverId, requestId, path) =>
    servers.files(serverId).list(requestId, path, (count) => { if (!sender.isDestroyed()) sender.send(Channel.filesProgress, requestId, count); }));
  router.on(Channel.filesStop, (_sender, serverId, requestId) => servers.files(serverId).stop(requestId));
  router.handle(Channel.filesOpen, (_sender, serverId, path, whole) => servers.files(serverId).open(path, whole));
  router.handle(Channel.filesMore, (_sender, serverId, path, from, encoding) => servers.files(serverId).more(path, from, encoding));

  router.handle(Channel.filesOwner, (_sender, serverId, path) => servers.files(serverId).owner(path));

  router.handle(Channel.filesRaise, (_sender, serverId, password) => servers.raise(serverId, password));
  router.handle(Channel.filesLower, (_sender, serverId) => servers.lower(serverId));

  router.on(Channel.containersWatch, (_sender, serverId, on) => servers.containers(serverId).watch(on));
  router.handle(Channel.containersRaise, (_sender, serverId, password) => servers.raiseContainers(serverId, password));
  router.handle(Channel.containersLower, (_sender, serverId) => servers.containers(serverId).lower());
  router.handle(Channel.containersAct, (_sender, serverId, id, action) => servers.containers(serverId).act(id, action));
  router.handle(Channel.containersLogs, (_sender, serverId, id) => servers.containers(serverId).logs(id));

  router.handle(Channel.gitList, (_sender, serverId) => servers.git(serverId).list());
  router.handle(Channel.gitDetails, (_sender, serverId, path) => servers.git(serverId).details(path));
  router.handle(Channel.gitSync, (_sender, serverId, path, what) => servers.git(serverId).sync(path, what));

  router.handle(Channel.diskInfo, (_sender, serverId) => servers.disk(serverId).info());
  router.handle(Channel.diskStart, (_sender, serverId, mount) => servers.disk(serverId).start(mount));
  router.on(Channel.diskStop, (_sender, serverId) => servers.disk(serverId).stop());
  router.on(Channel.loadWatch, (_sender, serverId, on) => servers.watchLoad(serverId, on));

  router.handle(Channel.uploadPick, async (_sender, serverId, folder) => {
    const options = { title: 'Что загрузить на сервер', buttonLabel: 'Выбрать', properties: ['openFile', 'multiSelections'] } satisfies Electron.OpenDialogOptions;
    const { filePaths } = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    return filePaths.length ? transfers.plan(serverId, folder, filePaths) : null;
  });
  router.handle(Channel.uploadDropped, (_sender, serverId, folder, paths) => transfers.plan(serverId, folder, paths));
  router.handle(Channel.uploadStart, (_sender, planId, replace) => transfers.upload(planId, replace));
  router.on(Channel.uploadForget, (_sender, planId) => transfers.dropPlan(planId));

  router.handle(Channel.transfersList, () => transfers.list());
  router.handle(Channel.transfersDownload, (_sender, serverId, path) => transfers.download(serverId, path));
  router.on(Channel.transfersCancel, (_sender, id) => transfers.cancel(id));
  router.on(Channel.transfersRetry, (_sender, id) => transfers.retry(id));
  router.handle(Channel.transfersShow, (_sender, id) => shell.showItemInFolder(transfers.saved(id)));

  router.handle(Channel.terminalOpenServer, async (sender, id, serverId, program, size, folder) => {
    terminals.reserve(id);
    const { process, title } = await servers.openShell(serverId, program, size, folder);
    terminals.open(ownerOf(sender), id, () => process);
    return { title };
  });
  router.handle(Channel.terminalOpenLocal, (sender, id, size) => {
    const local = localShell();
    if (!local) {
      throw new UserError({ code: 'shell-missing', message: process.platform === 'win32' ? 'PowerShell не найден на этом компьютере. Установите его и повторите.' : 'На этом компьютере не нашлась командная оболочка.' });
    }
    terminals.open(ownerOf(sender), id, () => startLocalShell(local, size, app.getPath('home'), shellEnv(process.env, app.getVersion())));
    const build = process.platform === 'win32' ? Number(release().split('.')[2]) : NaN;
    return Number.isInteger(build) ? { title: local.title, windowsBuild: build } : { title: local.title };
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
  /* Окно одно, без него приложению нечего делать, поэтому и на Mac выходим вместе с ним. */
  app.on('window-all-closed', () => app.quit());

  void app.whenReady().then(async () => {
    denyPermissions(session.defaultSession);
    serveApp(protocol, join(import.meta.dirname, '../renderer'));

    const file = (name: string): string => join(app.getPath('userData'), name);
    const store = new ServerStore(file('servers.json'), file('last-seen.json'), file('disk-maps.json'));
    const knownHosts = new KnownHosts(file('known-hosts.json'));
    const secrets = new SecretStore(file('secrets.json'), safeStorage);
    const look = new AppearanceStore(file('appearance.json'));
    await Promise.all([store.load(), knownHosts.load(), secrets.load(), look.load()]);

    const toWindow = (channel: string, ...args: unknown[]): void => {
      if (mainWindow && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(channel, ...args);
    };
    const servers = new ServerManager(store, knownHosts, secrets, {
      servers: (list) => toWindow(Channel.serversChanged, list),
      check: (checkId, state) => toWindow(Channel.checkChanged, checkId, state),
      online: (id) => transfers?.online(id),
      scan: (id, step) => toWindow(Channel.diskStep, id, step),
      containers: (id, view) => toWindow(Channel.containersView, id, view),
      processes: (id, list) => toWindow(Channel.loadProcesses, id, list),
    });
    const moves = new TransferManager({
      server: (id) => servers.transferServer(id),
      downloads: () => (testing ? join(sshHome, 'Downloads') : app.getPath('downloads')),
      changed: (list) => toWindow(Channel.transfersChanged, list),
    });
    transfers = moves;
    /* Не before-quit: на Mac после Cmd+Q человек ещё может ответить «Продолжить передачу». */
    app.on('will-quit', () => {
      terminals.closeAll();
      moves.dispose();
      servers.dispose();
    });
    powerMonitor.on('resume', () => servers.resume());

    registerIpc(servers, secrets, moves, look);
    setMenu();
    servers.connectAll();
    createWindow();
    if (app.isPackaged) updates = watchUpdates((state) => toWindow(Channel.updateChanged, state));
  });
}
