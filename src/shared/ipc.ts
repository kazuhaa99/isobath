import type { CheckState, ImportCandidate, ServerDraft, ServerView } from './servers';

/** Все каналы между окном и основным процессом. Других нет. */
export const Channel = {
  appInfo: 'app:info',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',

  serversList: 'servers:list',
  serversRemove: 'servers:remove',
  serversConnect: 'servers:connect',
  serversDisconnect: 'servers:disconnect',
  serversSecret: 'servers:secret',
  serversTrustKey: 'servers:trust-key',
  serversImport: 'servers:import',
  serversPickKey: 'servers:pick-key',
  serversChanged: 'servers:changed',

  checkStart: 'check:start',
  checkTrust: 'check:trust',
  checkSecret: 'check:secret',
  checkSave: 'check:save',
  checkCancel: 'check:cancel',
  checkChanged: 'check:changed',

  terminalOpenLocal: 'terminal:open-local',
  terminalOpenServer: 'terminal:open-server',
  terminalInput: 'terminal:input',
  terminalResize: 'terminal:resize',
  terminalAck: 'terminal:ack',
  terminalClose: 'terminal:close',
  terminalData: 'terminal:data',
  terminalExit: 'terminal:exit',
} as const;

export type Channel = (typeof Channel)[keyof typeof Channel];

export type ErrorCode = 'bad-args' | 'not-allowed' | 'not-found' | 'shell-missing' | 'shell-failed' | 'offline' | 'unknown';

export interface Failure {
  code: ErrorCode;
  /** Готовый текст для человека: что случилось и что сделать. */
  message: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: Failure };

export interface AppInfo {
  version: string;
  platform: 'win32' | 'darwin' | 'linux' | 'other';
  /** Система умеет шифровать пароли. Если нет, приложение их не сохраняет. */
  canRemember: boolean;
}

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface OpenedShell {
  /** Как назвать оболочку на экране, например «PowerShell 7» или «bash». */
  title: string;
  /** Номер сборки Windows: по нему терминал знает, как консоль переносит строки. */
  windowsBuild?: number;
}

export type ServerProgram = 'shell' | 'pwsh';

export interface TerminalExit {
  exitCode: number | null;
  /** Оболочку оборвала потеря связи, а не выход из неё. */
  lost: boolean;
}

export interface IsobathApi {
  app: {
    info(): Promise<Result<AppInfo>>;
  };
  clipboard: {
    readText(): Promise<Result<string>>;
    writeText(text: string): Promise<Result<void>>;
  };
  servers: {
    list(): Promise<Result<ServerView[]>>;
    remove(id: string): Promise<Result<void>>;
    connect(id: string): Promise<Result<void>>;
    disconnect(id: string): Promise<Result<void>>;
    secret(id: string, secret: string, remember: boolean): Promise<Result<void>>;
    /** Новый ключ принимается только по отпечатку, который человек видел на экране. */
    trustKey(id: string, fingerprint: string): Promise<Result<void>>;
    importCandidates(): Promise<Result<ImportCandidate[]>>;
    pickKey(): Promise<Result<string | null>>;
    onChanged(listener: (servers: ServerView[]) => void): () => void;
  };
  check: {
    /** replaceId – сервер, который меняют. Пусто, если добавляют новый. */
    start(checkId: string, draft: ServerDraft, replaceId: string | null): Promise<Result<void>>;
    trust(checkId: string, fingerprint: string): Promise<Result<void>>;
    secret(checkId: string, secret: string, remember: boolean): Promise<Result<void>>;
    save(checkId: string): Promise<Result<string>>;
    cancel(checkId: string): Promise<Result<void>>;
    onChanged(listener: (checkId: string, state: CheckState) => void): () => void;
  };
  terminal: {
    /** Номер сеанса придумывает окно, поэтому первый вывод не может его обогнать. */
    openLocal(id: string, size: TerminalSize): Promise<Result<OpenedShell>>;
    openServer(id: string, serverId: string, program: ServerProgram, size: TerminalSize): Promise<Result<OpenedShell>>;
    input(id: string, data: string): void;
    resize(id: string, size: TerminalSize): void;
    /** Сколько символов уже нарисовано: по этому числу вывод притормаживается. */
    ack(id: string, chars: number): void;
    close(id: string): void;
    onData(listener: (id: string, data: string) => void): () => void;
    onExit(listener: (id: string, exit: TerminalExit) => void): () => void;
  };
}
