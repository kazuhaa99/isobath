import { z } from 'zod';
import { Channel } from './ipc';

/** Проверка аргументов каждого вызова. Лишние аргументы тоже считаются ошибкой. */

const id = z.uuid();
const size = z.strictObject({
  cols: z.int().min(2).max(1000),
  rows: z.int().min(1).max(1000),
});
/** Отпечаток SHA256 в base64 без хвостовых знаков «=». */
const fingerprint = z.string().regex(/^[A-Za-z0-9+/]{43}$/);
/** Полный путь на сервере. Внутри бывают любые знаки, кроме нулевого. */
const remotePath = z.string().min(1).max(4096).regex(/^\/[^\0]*$/);
const secret = z.string().min(1).max(4096);
/** Без управляющих символов: эти строки показываются на экране и уходят на сервер. */
const line = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}]*$/u);

/** Перевод строки закончил бы пароль раньше времени, и остаток ушёл бы в запущенную программу. */
const sudoPassword = z.string().min(1).max(1024).regex(/^[^\p{Cc}]*$/u).nullable();
/** Полный номер контейнера: он попадает в команду, поэтому только такие знаки. */
const containerId = z.string().regex(/^[0-9a-f]{64}$/);

export const serverDraft = z.strictObject({
  name: line(80).min(1),
  group: line(80),
  host: line(253).regex(/^[^\s/@]+$/),
  port: z.int().min(1).max(65535),
  user: line(64).regex(/^\S+$/),
  auth: z.enum(['key', 'agent', 'password']),
  keyPath: line(1024).min(1).nullable(),
}).refine((draft) => draft.auth !== 'key' || draft.keyPath !== null);

export const appearance = z.strictObject({ theme: z.enum(['system', 'light', 'dark']), animated: z.boolean() });

/** Больше этого за один раз не вставить: защита от случайной вставки огромного файла. */
export const MAX_INPUT = 1_000_000;

export const invokeSchemas = {
  [Channel.appInfo]: z.tuple([]),
  [Channel.appearanceGet]: z.tuple([]),
  [Channel.appearanceSet]: z.tuple([appearance]),
  [Channel.updateState]: z.tuple([]),
  [Channel.updateApply]: z.tuple([]),
  [Channel.clipboardRead]: z.tuple([]),
  [Channel.clipboardWrite]: z.tuple([z.string().max(10_000_000)]),

  [Channel.serversList]: z.tuple([]),
  [Channel.serversRemove]: z.tuple([id]),
  [Channel.serversConnect]: z.tuple([id]),
  [Channel.serversDisconnect]: z.tuple([id]),
  [Channel.serversSecret]: z.tuple([id, secret, z.boolean()]),
  [Channel.serversTrustKey]: z.tuple([id, fingerprint]),
  [Channel.serversImport]: z.tuple([]),
  [Channel.serversPickKey]: z.tuple([]),

  [Channel.checkStart]: z.tuple([id, serverDraft, id.nullable()]),
  [Channel.checkTrust]: z.tuple([id, fingerprint]),
  [Channel.checkSecret]: z.tuple([id, secret, z.boolean()]),
  [Channel.checkSave]: z.tuple([id]),
  [Channel.checkCancel]: z.tuple([id]),

  [Channel.filesStart]: z.tuple([id]),
  [Channel.filesList]: z.tuple([id, id, remotePath]),
  [Channel.filesOpen]: z.tuple([id, remotePath, z.boolean()]),
  [Channel.filesMore]: z.tuple([id, remotePath, z.int().min(1), z.enum(['utf-8', 'utf-16le', 'windows-1251'])]),

  [Channel.filesOwner]: z.tuple([id, remotePath]),
  [Channel.filesRaise]: z.tuple([id, sudoPassword]),
  [Channel.filesLower]: z.tuple([id]),

  [Channel.containersRaise]: z.tuple([id, sudoPassword]),
  [Channel.containersLower]: z.tuple([id]),
  [Channel.containersAct]: z.tuple([id, containerId, z.enum(['start', 'stop', 'restart'])]),
  [Channel.containersLogs]: z.tuple([id, containerId]),

  [Channel.gitList]: z.tuple([id]),
  [Channel.gitDetails]: z.tuple([id, remotePath]),
  [Channel.gitSync]: z.tuple([id, remotePath, z.enum(['fetch', 'pull'])]),

  [Channel.diskInfo]: z.tuple([id]),
  [Channel.diskStart]: z.tuple([id, remotePath]),

  [Channel.uploadPick]: z.tuple([id, remotePath]),
  [Channel.uploadDropped]: z.tuple([id, remotePath, z.array(z.string().min(1).max(32_767)).min(1).max(1000)]),
  [Channel.uploadStart]: z.tuple([id, z.boolean()]),

  [Channel.transfersList]: z.tuple([]),
  [Channel.transfersDownload]: z.tuple([id, remotePath]),
  [Channel.transfersShow]: z.tuple([id]),

  [Channel.terminalOpenLocal]: z.tuple([id, size]),
  [Channel.terminalOpenServer]: z.tuple([id, id, z.enum(['shell', 'pwsh']), size, remotePath.nullable()]),
} as const;

export const sendSchemas = {
  [Channel.filesStop]: z.tuple([id, id]),
  [Channel.diskStop]: z.tuple([id]),
  [Channel.containersWatch]: z.tuple([id, z.boolean()]),
  [Channel.loadWatch]: z.tuple([id, z.boolean()]),
  [Channel.uploadForget]: z.tuple([id]),
  [Channel.transfersCancel]: z.tuple([id]),
  [Channel.transfersRetry]: z.tuple([id]),
  [Channel.terminalInput]: z.tuple([id, z.string().min(1).max(MAX_INPUT)]),
  [Channel.terminalResize]: z.tuple([id, size]),
  [Channel.terminalAck]: z.tuple([id, z.int().min(1).max(50_000_000)]),
  [Channel.terminalClose]: z.tuple([id]),
} as const;

export type InvokeChannel = keyof typeof invokeSchemas;
export type SendChannel = keyof typeof sendSchemas;
export type InvokeArgs<C extends InvokeChannel> = z.infer<(typeof invokeSchemas)[C]>;
export type SendArgs<C extends SendChannel> = z.infer<(typeof sendSchemas)[C]>;
