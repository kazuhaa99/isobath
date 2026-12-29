import type { Failure } from '../../../shared/ipc';
import type { Entry, FileContent, FileMeta, QuickPlace, UploadPlan } from '../../../shared/files';
import { ancestors, join, nameOf, parentOf } from '../lib/paths';
import { onFinished } from './transfer-store';

export interface FolderState {
  /** Идёт чтение. Прежнее содержимое остаётся на экране, пока не придёт новое. */
  loading: { requestId: string; count: number } | null;
  entries: Entry[] | null;
  partial: boolean;
  problem: Failure | null;
}

export interface FileState {
  path: string;
  meta: FileMeta | null;
  content: FileContent | null;
  /** Читаем первый раз или догружаем продолжение. */
  busy: boolean;
  problem: Failure | null;
}

interface Snapshot {
  /** Пусто, пока сервер ни разу не ответил. */
  home: string | null;
  places: QuickPlace[];
  problem: Failure | null;
  path: string;
  file: FileState | null;
  folders: ReadonlyMap<string, FolderState>;
  open: ReadonlySet<string>;
  selected: string | null;
  canBack: boolean;
  follow: boolean;
  plan: UploadPlan | null;
  /** Последняя неудача загрузки или скачивания, которую надо показать словами. */
  notice: string | null;
  /** Спрашиваем пароль sudo. */
  asking: { wrong: boolean } | null;
  raising: boolean;
}

type Spot = { path: string; file: string | null };

const EMPTY: FolderState = { loading: null, entries: null, partial: false, problem: null };
const lostLink: Failure = { code: 'offline', message: 'Нет связи с сервером. Повторите, когда она появится.' };

/** Проводник одного сервера. Живёт отдельно от окна, поэтому помнит место, пока открыта вкладка. */
export class Explorer {
  private snapshot: Snapshot = {
    home: null, places: [], problem: null, path: '/', file: null, folders: new Map(), open: new Set(['/']),
    selected: null, canBack: false, follow: true, plan: null, notice: null, asking: null, raising: false,
  };
  private readonly listeners = new Set<() => void>();
  private readonly history: Spot[] = [];
  private starting = false;
  /** Папки, которые изменились, пока их читали. */
  private readonly stale = new Set<string>();
  private readonly off: (() => void)[];

  constructor(readonly serverId: string) {
    this.off = [
      window.isobath.files.onProgress((requestId, count) => {
        for (const [path, folder] of this.snapshot.folders) if (folder.loading?.requestId === requestId) this.setFolder(path, { loading: { requestId, count } });
      }),
      onFinished(({ serverId: from, direction, folder, name }) => {
        if (from !== serverId || direction !== 'upload' || !this.snapshot.folders.has(folder)) return;
        void this.read(folder);
        /* Список сам прокрутится к новому файлу. */
        if (folder === this.snapshot.path) this.select(name);
      }),
    ];
    void this.start();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  dispose(): void {
    this.off.forEach((off) => off());
    this.listeners.clear();
    if (this.snapshot.plan) window.isobath.upload.forget(this.snapshot.plan.id);
  }

  /** Связь появилась: продолжаем с того места, где были. */
  serverIsOnline(): void {
    if (this.snapshot.home === null) return void this.start();
    this.reload();
  }

  async start(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    this.update({ problem: null });
    const result = await window.isobath.files.start(this.serverId);
    this.starting = false;
    if (!result.ok) return this.update({ problem: result.error });
    const { home, places } = result.value;
    this.update({ home, places });
    void this.read('/');
    this.show({ path: home, file: null });
  }

  /** Открывает папку. Повторное открытие той же папки просто перечитывает её. */
  go(path: string): void {
    this.remember({ path, file: null });
    this.show({ path, file: null });
  }

  openFile(path: string): void {
    this.remember({ path: parentOf(path) ?? '/', file: path });
    this.show({ path: parentOf(path) ?? '/', file: path });
  }

  openEntry(entry: Entry): void {
    const path = join(this.snapshot.path, entry.name);
    if (entry.kind === 'folder') this.go(path);
    else this.openFile(path);
  }

  back(): void {
    const spot = this.history.pop();
    if (!spot) return;
    const from = this.snapshot.file ? nameOf(this.snapshot.file.path) : nameOf(this.snapshot.path);
    this.update({ canBack: this.history.length > 0 });
    this.show(spot);
    if (!spot.file) this.update({ selected: from });
  }

  up(): void {
    const { path, file } = this.snapshot;
    const parent = file ? path : parentOf(path);
    if (parent === null) return;
    const from = nameOf(file?.path ?? path);
    this.go(parent);
    this.update({ selected: from });
  }

  /** Проводник идёт за командой cd в терминале. */
  followTo(path: string): void {
    if (!this.snapshot.follow || this.snapshot.home === null || (path === this.snapshot.path && !this.snapshot.file)) return;
    this.go(path);
  }

  setFollow(follow: boolean): void {
    this.update({ follow });
  }

  select(selected: string | null): void {
    if (selected !== this.snapshot.selected) this.update({ selected });
  }

  toggle(path: string): void {
    const open = new Set(this.snapshot.open);
    if (open.delete(path)) return this.update({ open });
    open.add(path);
    this.update({ open });
    if (!this.snapshot.folders.get(path)?.entries) void this.read(path);
  }

  reload(): void {
    const { path, file } = this.snapshot;
    void this.read(path);
    if (file && !file.content) void this.readFile(file.path, false);
  }

  /** Кнопка «Прочитать заново»: открытый журнал тоже читаем с диска, а не показываем старый. */
  refresh(): void {
    void this.read(this.snapshot.path);
    if (this.snapshot.file) void this.readFile(this.snapshot.file.path, this.snapshot.file.content?.kind === 'image');
  }

  stop(path: string): void {
    const loading = this.snapshot.folders.get(path)?.loading;
    if (loading) window.isobath.files.stop(this.serverId, loading.requestId);
  }

  /** Читает картинку, которую из-за размера не открыли сразу. */
  readWhole(): void {
    if (this.snapshot.file) void this.readFile(this.snapshot.file.path, true);
  }

  async readMore(): Promise<void> {
    const { file } = this.snapshot;
    if (file?.content?.kind !== 'text' || file.content.next === null || file.busy) return;
    const { path, content } = file;
    this.setFile(path, { busy: true, problem: null });
    const result = await window.isobath.files.more(this.serverId, path, content.next ?? 0, content.encoding);
    if (!result.ok) return this.setFile(path, { busy: false, problem: result.error });
    this.setFile(path, { busy: false, content: { ...content, text: content.text + result.value.text, next: result.value.next } });
  }

  async download(path: string): Promise<void> {
    const result = await window.isobath.transfers.download(this.serverId, path);
    this.update({ notice: result.ok ? null : result.error.message });
  }

  async pickUpload(): Promise<void> {
    this.setPlan(await window.isobath.upload.pick(this.serverId, this.snapshot.path));
  }

  async dropUpload(files: File[]): Promise<void> {
    if (files.length) this.setPlan(await window.isobath.upload.dropped(this.serverId, this.snapshot.path, files));
  }

  async confirmUpload(replace: boolean): Promise<void> {
    const { plan } = this.snapshot;
    this.update({ plan: null });
    if (!plan) return;
    const result = await window.isobath.upload.start(plan.id, replace);
    this.update({ notice: result.ok ? null : result.error.message });
  }

  cancelUpload(): void {
    if (this.snapshot.plan) window.isobath.upload.forget(this.snapshot.plan.id);
    this.update({ plan: null });
  }

  /** Просмотр с правами администратора. Без пароля пробуем сразу, спрашиваем, только если sudo не пустил. */
  async raise(password: string | null): Promise<void> {
    if (this.snapshot.raising) return;
    this.update({ raising: true, notice: null });
    const result = await window.isobath.files.raise(this.serverId, password);
    this.update({ raising: false });
    if (!result.ok) return this.update({ asking: null, notice: result.error.message });
    if (result.value !== 'on') return this.update({ asking: { wrong: result.value === 'wrong-password' } });
    this.update({ asking: null });
    this.reread();
  }

  cancelRaise(): void {
    this.update({ asking: null });
  }

  /** Прочитанное с правами администратора на экране не оставляем. */
  async lower(): Promise<void> {
    await window.isobath.files.lower(this.serverId);
    this.reread();
  }

  /** Права сменились, поэтому прежние папки больше не верны. */
  private reread(): void {
    const { path, file } = this.snapshot;
    this.update({ folders: new Map(), file: null });
    this.show({ path, file: file?.path ?? null });
  }

  dismissNotice(): void {
    this.update({ notice: null });
  }

  private setPlan(result: Awaited<ReturnType<typeof window.isobath.upload.pick>>): void {
    if (!result.ok) this.update({ notice: result.error.message });
    else if (result.value) this.update({ plan: result.value, notice: null });
  }

  private remember(next: Spot): void {
    const { path, file } = this.snapshot;
    if (path === next.path && (file?.path ?? null) === next.file) return;
    this.history.push({ path, file: file?.path ?? null });
    if (this.history.length > 100) this.history.shift();
    this.update({ canBack: true });
  }

  private show({ path, file }: Spot): void {
    const open = new Set([...this.snapshot.open, ...ancestors(path)]);
    const moved = path !== this.snapshot.path;
    this.update({ path, open, file: null, selected: moved ? null : this.snapshot.selected });
    /* Содержимое папок сверху нужно дереву. Уже прочитанное не перечитываем. */
    for (const above of ancestors(path)) if (above !== path && !this.snapshot.folders.get(above)?.entries) void this.read(above);
    if (moved || !file || !this.snapshot.folders.get(path)?.entries) void this.read(path);
    if (file) void this.readFile(file, false);
  }

  private async read(path: string): Promise<void> {
    if (this.snapshot.folders.get(path)?.loading) return void this.stale.add(path);
    const requestId = crypto.randomUUID();
    this.setFolder(path, { loading: { requestId, count: 0 } });
    const result = await window.isobath.files.list(this.serverId, requestId, path).catch(() => ({ ok: false as const, error: lostLink }));
    if (result.ok) this.setFolder(path, { loading: null, problem: null, ...result.value });
    /* Без связи показываем последнее, что видели. Если папки больше нет или она закрыта, старое показывать нельзя. */
    else this.setFolder(path, { loading: null, problem: result.error, ...(result.error.code === 'offline' ? {} : { entries: null }) });
    if (this.stale.delete(path) && result.ok) void this.read(path);
  }

  private async readFile(path: string, whole: boolean): Promise<void> {
    const before = this.snapshot.file?.path === path ? this.snapshot.file : null;
    const state: FileState = { path, meta: before?.meta ?? null, content: before?.content ?? null, busy: true, problem: null };
    this.update({ file: state });
    const result = await window.isobath.files.open(this.serverId, path, whole);
    /* Пока файл читался, могли открыть другой. */
    if (this.snapshot.file !== state) return;
    this.update({ file: result.ok ? { ...state, busy: false, ...result.value } : { ...state, busy: false, problem: result.error } });
  }

  private setFile(path: string, change: Partial<FileState>): void {
    if (this.snapshot.file?.path === path) this.update({ file: { ...this.snapshot.file, ...change } });
  }

  private setFolder(path: string, change: Partial<FolderState>): void {
    const folders = new Map(this.snapshot.folders);
    folders.set(path, { ...EMPTY, ...folders.get(path), ...change });
    this.update({ folders });
  }

  private update(change: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

export type { Snapshot as ExplorerSnapshot };
