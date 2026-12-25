import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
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
  terminal: {
    openLocal: (id, size) => ipcRenderer.invoke(Channel.terminalOpenLocal, id, size),
    openServer: (id, serverId, program, size) => ipcRenderer.invoke(Channel.terminalOpenServer, id, serverId, program, size),
    input: (id, data) => ipcRenderer.send(Channel.terminalInput, id, data),
    resize: (id, size) => ipcRenderer.send(Channel.terminalResize, id, size),
    ack: (id, chars) => ipcRenderer.send(Channel.terminalAck, id, chars),
    close: (id) => ipcRenderer.send(Channel.terminalClose, id),
    onData: (listener) => subscribe(Channel.terminalData, listener),
    onExit: (listener) => subscribe(Channel.terminalExit, listener),
  },
};

contextBridge.exposeInMainWorld('isobath', api);
