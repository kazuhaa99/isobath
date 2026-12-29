import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron';
import { Channel, type IsobathApi } from '../shared/ipc';

/** Подписка на событие. Само событие Electron наружу не выдаём: через него виден ipcRenderer. */
function subscribe<A extends unknown[]>(channel: Channel, listener: (...args: A) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as A));
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

/** Весь мост: только перечисленные действия, общего «отправь что угодно» здесь нет. */
const api: IsobathApi = {
  app: {
    info: () => ipcRenderer.invoke(Channel.appInfo),
  },
  appearance: {
    get: () => ipcRenderer.invoke(Channel.appearanceGet),
    set: (value) => ipcRenderer.invoke(Channel.appearanceSet, value),
  },
  update: {
    state: () => ipcRenderer.invoke(Channel.updateState),
    apply: () => ipcRenderer.invoke(Channel.updateApply),
    onChanged: (listener) => subscribe(Channel.updateChanged, listener),
  },
  clipboard: {
    readText: () => ipcRenderer.invoke(Channel.clipboardRead),
    writeText: (text) => ipcRenderer.invoke(Channel.clipboardWrite, text),
  },
  servers: {
    list: () => ipcRenderer.invoke(Channel.serversList),
    remove: (id) => ipcRenderer.invoke(Channel.serversRemove, id),
    connect: (id) => ipcRenderer.invoke(Channel.serversConnect, id),
    disconnect: (id) => ipcRenderer.invoke(Channel.serversDisconnect, id),
    secret: (id, secret, remember) => ipcRenderer.invoke(Channel.serversSecret, id, secret, remember),
    trustKey: (id, fingerprint) => ipcRenderer.invoke(Channel.serversTrustKey, id, fingerprint),
    importCandidates: () => ipcRenderer.invoke(Channel.serversImport),
    pickKey: () => ipcRenderer.invoke(Channel.serversPickKey),
    onChanged: (listener) => subscribe(Channel.serversChanged, listener),
  },
  check: {
    start: (checkId, draft, replaceId) => ipcRenderer.invoke(Channel.checkStart, checkId, draft, replaceId),
    trust: (checkId, fingerprint) => ipcRenderer.invoke(Channel.checkTrust, checkId, fingerprint),
    secret: (checkId, secret, remember) => ipcRenderer.invoke(Channel.checkSecret, checkId, secret, remember),
    save: (checkId) => ipcRenderer.invoke(Channel.checkSave, checkId),
    cancel: (checkId) => ipcRenderer.invoke(Channel.checkCancel, checkId),
    onChanged: (listener) => subscribe(Channel.checkChanged, listener),
  },
  files: {
    start: (serverId) => ipcRenderer.invoke(Channel.filesStart, serverId),
    list: (serverId, requestId, path) => ipcRenderer.invoke(Channel.filesList, serverId, requestId, path),
    stop: (serverId, requestId) => ipcRenderer.send(Channel.filesStop, serverId, requestId),
    onProgress: (listener) => subscribe(Channel.filesProgress, listener),
    open: (serverId, path, whole) => ipcRenderer.invoke(Channel.filesOpen, serverId, path, whole),
    more: (serverId, path, from, encoding) => ipcRenderer.invoke(Channel.filesMore, serverId, path, from, encoding),
    owner: (serverId, path) => ipcRenderer.invoke(Channel.filesOwner, serverId, path),
    raise: (serverId, password) => ipcRenderer.invoke(Channel.filesRaise, serverId, password),
    lower: (serverId) => ipcRenderer.invoke(Channel.filesLower, serverId),
  },
  containers: {
    watch: (serverId, on) => ipcRenderer.send(Channel.containersWatch, serverId, on),
    onView: (listener) => subscribe(Channel.containersView, listener),
    raise: (serverId, password) => ipcRenderer.invoke(Channel.containersRaise, serverId, password),
    lower: (serverId) => ipcRenderer.invoke(Channel.containersLower, serverId),
    act: (serverId, id, action) => ipcRenderer.invoke(Channel.containersAct, serverId, id, action),
    logs: (serverId, id) => ipcRenderer.invoke(Channel.containersLogs, serverId, id),
  },
  git: {
    list: (serverId) => ipcRenderer.invoke(Channel.gitList, serverId),
    details: (serverId, path) => ipcRenderer.invoke(Channel.gitDetails, serverId, path),
    sync: (serverId, path, what) => ipcRenderer.invoke(Channel.gitSync, serverId, path, what),
  },
  disk: {
    info: (serverId) => ipcRenderer.invoke(Channel.diskInfo, serverId),
    start: (serverId, mount) => ipcRenderer.invoke(Channel.diskStart, serverId, mount),
    stop: (serverId) => ipcRenderer.send(Channel.diskStop, serverId),
    onStep: (listener) => subscribe(Channel.diskStep, listener),
  },
  load: {
    watch: (serverId, on) => ipcRenderer.send(Channel.loadWatch, serverId, on),
    onProcesses: (listener) => subscribe(Channel.loadProcesses, listener),
  },
  upload: {
    pick: (serverId, folder) => ipcRenderer.invoke(Channel.uploadPick, serverId, folder),
    /* Путь есть только у настоящего файла, который перетащил человек. Придумать его страница не может. */
    dropped: (serverId, folder, files) => ipcRenderer.invoke(Channel.uploadDropped, serverId, folder, files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
    start: (planId, replace) => ipcRenderer.invoke(Channel.uploadStart, planId, replace),
    forget: (planId) => ipcRenderer.send(Channel.uploadForget, planId),
  },
  transfers: {
    list: () => ipcRenderer.invoke(Channel.transfersList),
    download: (serverId, path) => ipcRenderer.invoke(Channel.transfersDownload, serverId, path),
    cancel: (id) => ipcRenderer.send(Channel.transfersCancel, id),
    retry: (id) => ipcRenderer.send(Channel.transfersRetry, id),
    show: (id) => ipcRenderer.invoke(Channel.transfersShow, id),
    onChanged: (listener) => subscribe(Channel.transfersChanged, listener),
  },
  terminal: {
    openLocal: (id, size) => ipcRenderer.invoke(Channel.terminalOpenLocal, id, size),
    openServer: (id, serverId, program, size, folder) => ipcRenderer.invoke(Channel.terminalOpenServer, id, serverId, program, size, folder),
    input: (id, data) => ipcRenderer.send(Channel.terminalInput, id, data),
    resize: (id, size) => ipcRenderer.send(Channel.terminalResize, id, size),
    ack: (id, chars) => ipcRenderer.send(Channel.terminalAck, id, chars),
    close: (id) => ipcRenderer.send(Channel.terminalClose, id),
    onData: (listener) => subscribe(Channel.terminalData, listener),
    onExit: (listener) => subscribe(Channel.terminalExit, listener),
  },
};

contextBridge.exposeInMainWorld('isobath', api);
