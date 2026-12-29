import type { ContainerAction, ContainersView } from './containers';
import type { DiskStart, ProcessLoad, ScanStep } from './disk';
import type { FilesStart, Folder, OpenedFile, TextEncoding, TextPart, TransferView, UploadPlan } from './files';
import type { GitDetails, GitRepo, GitSync } from './git';
import type { CheckState, ImportCandidate, ServerDraft, ServerView } from './servers';

/** Все каналы между окном и основным процессом. Других нет. */
export const Channel = {
  appInfo: 'app:info',
  appearanceGet: 'appearance:get',
  appearanceSet: 'appearance:set',
  updateState: 'update:state',
  updateApply: 'update:apply',
  updateChanged: 'update:changed',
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

  filesStart: 'files:start',
  filesList: 'files:list',
  filesStop: 'files:stop',
  filesProgress: 'files:progress',
  filesOpen: 'files:open',
  filesMore: 'files:more',
  filesOwner: 'files:owner',
  filesRaise: 'files:raise',
  filesLower: 'files:lower',

  containersWatch: 'containers:watch',
  containersView: 'containers:view',
  containersRaise: 'containers:raise',
  containersLower: 'containers:lower',
  containersAct: 'containers:act',
  containersLogs: 'containers:logs',

  gitList: 'git:list',
  gitDetails: 'git:details',
  gitSync: 'git:sync',

  diskInfo: 'disk:info',
  diskStart: 'disk:start',
  diskStop: 'disk:stop',
  diskStep: 'disk:step',

  loadWatch: 'load:watch',
  loadProcesses: 'load:processes',

  uploadPick: 'upload:pick',
  uploadDropped: 'upload:dropped',
  uploadStart: 'upload:start',
  uploadForget: 'upload:forget',

  transfersList: 'transfers:list',
  transfersDownload: 'transfers:download',
  transfersCancel: 'transfers:cancel',
  transfersRetry: 'transfers:retry',
  transfersShow: 'transfers:show',
  transfersChanged: 'transfers:changed',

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

export type ErrorCode = 'bad-args' | 'not-allowed' | 'not-found' | 'shell-missing' | 'shell-failed' | 'offline' | 'no-access' | 'unknown';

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

/** ready – скачана и ждёт перезапуска, available – вышла, скачать её должен человек. */
export interface UpdateState {
  kind: 'ready' | 'available';
  version: string;
}

export interface Appearance {
  theme: 'system' | 'light' | 'dark';
  /** Карта глубин на столе колышется. */
  animated: boolean;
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

/** Пустит ли sudo. needs-password – без пароля не пустил. */
export type Raised = 'on' | 'needs-password' | 'wrong-password';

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
  appearance: {
    get(): Promise<Result<Appearance>>;
    set(value: Appearance): Promise<Result<void>>;
  };
  update: {
    state(): Promise<Result<UpdateState | null>>;
    /** Ставит скачанную версию или открывает страницу выпуска. */
    apply(): Promise<Result<void>>;
    onChanged(listener: (state: UpdateState) => void): () => void;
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
  files: {
    start(serverId: string): Promise<Result<FilesStart>>;
    /** Одна папка, без вложенных. Номер запроса нужен, чтобы видеть ход и остановить чтение. */
    list(serverId: string, requestId: string, path: string): Promise<Result<Folder>>;
    stop(serverId: string, requestId: string): void;
    onProgress(listener: (requestId: string, count: number) => void): () => void;
    open(serverId: string, path: string, whole: boolean): Promise<Result<OpenedFile>>;
    more(serverId: string, path: string, from: number, encoding: TextEncoding): Promise<Result<TextPart>>;
    owner(serverId: string, path: string): Promise<Result<string | null>>;
    /** Читать файлы через sudo. Пароль остаётся в памяти приложения и на диск не попадает. */
    raise(serverId: string, password: string | null): Promise<Result<Raised>>;
    lower(serverId: string): Promise<Result<void>>;
  };
  containers: {
    /** Следить, пока открыто окно. */
    watch(serverId: string, on: boolean): void;
    onView(listener: (serverId: string, view: ContainersView) => void): () => void;
    /** Управлять Docker через sudo. */
    raise(serverId: string, password: string | null): Promise<Result<Raised>>;
    lower(serverId: string): Promise<Result<void>>;
    act(serverId: string, id: string, action: ContainerAction): Promise<Result<void>>;
    logs(serverId: string, id: string): Promise<Result<string>>;
  };
  git: {
    /** null – Git на сервере не установлен. */
    list(serverId: string): Promise<Result<GitRepo[] | null>>;
    details(serverId: string, path: string): Promise<Result<GitDetails>>;
    sync(serverId: string, path: string, what: GitSync): Promise<Result<void>>;
  };
  disk: {
    info(serverId: string): Promise<Result<DiskStart>>;
    start(serverId: string, mount: string): Promise<Result<void>>;
    stop(serverId: string): void;
    onStep(listener: (serverId: string, step: ScanStep) => void): () => void;
  };
  load: {
    /** Список программ приходит, только пока за ним следят. */
    watch(serverId: string, on: boolean): void;
    onProcesses(listener: (serverId: string, list: ProcessLoad[]) => void): () => void;
  };
  upload: {
    /** Окно выбора файлов. Пусто, если человек передумал. */
    pick(serverId: string, folder: string): Promise<Result<UploadPlan | null>>;
    /** Путь к файлу узнаёт мост: странице он не виден. */
    dropped(serverId: string, folder: string, files: File[]): Promise<Result<UploadPlan>>;
    /** Начинает загрузку по плану, который человек видел и подтвердил. */
    start(planId: string, replace: boolean): Promise<Result<void>>;
    forget(planId: string): void;
  };
  transfers: {
    list(): Promise<Result<TransferView[]>>;
    download(serverId: string, path: string): Promise<Result<string>>;
    /** Останавливает передачу, а законченную убирает из списка. */
    cancel(id: string): void;
    retry(id: string): void;
    /** Показывает скачанный файл в папке. */
    show(id: string): Promise<Result<void>>;
    onChanged(listener: (list: TransferView[]) => void): () => void;
  };
  terminal: {
    /** Номер сеанса придумывает окно, поэтому первый вывод не может его обогнать. */
    openLocal(id: string, size: TerminalSize): Promise<Result<OpenedShell>>;
    /** folder – в какой папке начать. Пусто – где решит сервер. */
    openServer(id: string, serverId: string, program: ServerProgram, size: TerminalSize, folder: string | null): Promise<Result<OpenedShell>>;
    input(id: string, data: string): void;
    resize(id: string, size: TerminalSize): void;
    /** Сколько символов уже нарисовано: по этому числу вывод притормаживается. */
    ack(id: string, chars: number): void;
    close(id: string): void;
    onData(listener: (id: string, data: string) => void): () => void;
    onExit(listener: (id: string, exit: TerminalExit) => void): () => void;
  };
}
