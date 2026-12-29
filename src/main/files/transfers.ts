import { randomBytes, randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { constants, copyFile, type FileHandle, link as hardLink, open, rm, stat, statfs, unlink } from 'node:fs/promises';
import { basename, join, posix } from 'node:path';
import type { TransferState, TransferView, UploadFile, UploadPlan } from '../../shared/files';
import { UserError } from '../ipc/router';
import { isSafeName, joinRemote, localName, numbered } from './paths';
import { pump, SourceChanged } from './pump';
import { type Sftp, type SftpLink, Status, statusOf } from './sftp';
import { Speed } from './speed';

const SYSTEM = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Система';

/** Сервер, с которым идёт обмен. */
export interface TransferServer {
  link: SftpLink;
  uid(): Promise<number | null>;
}

interface Job {
  view: TransferView;
  /** Полный путь на сервере. Для загрузки – куда ляжет готовый файл. */
  remote: string;
  local: string;
  /** Загрузка поверх существующего файла, на которую человек согласился. */
  replace: boolean;
  /** Временный файл: на компьютере при скачивании, на сервере при загрузке. */
  part: string | null;
  /** Размер и время источника: если они изменились, начинаем сначала. */
  stamp: string | null;
  speed: Speed;
  run: AbortController | null;
  /** Обрывы подряд без единого переданного байта. */
  stuck: number;
}

interface Planned {
  serverId: string;
  plan: UploadPlan;
  locals: string[];
}

interface Deps {
  server(id: string): TransferServer;
  downloads(): string;
  changed(list: TransferView[]): void;
}

const ACTIVE = 3;
const TICK = 250;
const MAX_PLANS = 8;

const failed = (message: string): UserError => new UserError({ code: 'unknown', message });
const megabytes = (bytes: number): string => `${Math.max(1, Math.ceil(bytes / 1024 ** 2)).toLocaleString('ru')} МБ`;
const localCode = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

/**
 * Скачивание и загрузка. Файл появляется под своим именем только целиком: до этого он лежит
 * рядом под временным. После обрыва связи передача продолжается с того же места.
 */
export class TransferManager {
  private readonly jobs = new Map<string, Job>();
  private readonly plans = new Map<string, Planned>();
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: Deps) {}

  list(): TransferView[] {
    return [...this.jobs.values()].map(({ view }) => ({ ...view }));
  }

  download(serverId: string, remote: string): string {
    const name = posix.basename(remote);
    if (!isSafeName(name)) throw new UserError({ code: 'bad-args', message: 'У этого файла нет имени.' });
    return this.add({ serverId, direction: 'download', name, folder: posix.dirname(remote), total: 0 }, { remote, local: '', replace: false });
  }

  /** Что получится, если загрузить эти файлы. На сервере пока ничего не меняется. */
  async plan(serverId: string, folder: string, paths: string[]): Promise<UploadPlan> {
    const server = this.deps.server(serverId);
    const sftp = await server.link.lane('browse');
    const [free, uid] = await Promise.all([sftp.free(folder), server.uid()]);
    const names = new Set<string>();
    const files = await Promise.all(paths.map(async (path): Promise<UploadFile> => {
      const name = basename(path);
      const local = await stat(path).catch(() => null);
      const file = { name, size: local?.size ?? 0, existing: null };
      if (!local) return { ...file, blocked: 'Не читается на этом компьютере' };
      if (!local.isFile()) return { ...file, blocked: 'Папки целиком пока не загружаются' };
      if (names.has(name)) return { ...file, blocked: 'Такое имя уже есть среди выбранных' };
      names.add(name);
      const there = await sftp.stat(joinRemote(folder, name)).catch((error: unknown) => {
        if (statusOf(error) === null) throw new UserError({ code: 'offline', message: 'Связь с сервером пропала. Повторите, когда она появится.' });
        return null;
      });
      if (there && !there.isFile()) return { ...file, blocked: 'На сервере так называется папка' };
      return { ...file, blocked: null, existing: there && { size: there.size, changed: there.mtime * 1000, foreign: uid !== null && uid !== 0 && uid !== there.uid } };
    }));
    const plan: UploadPlan = { id: randomUUID(), folder, files, free };
    this.plans.set(plan.id, { serverId, plan, locals: paths });
    for (const id of this.plans.keys()) if (this.plans.size > MAX_PLANS) this.plans.delete(id);
    return plan;
  }

  dropPlan(id: string): void {
    this.plans.delete(id);
  }

  /** Человек посмотрел план и согласился. Заменяем только то, что было в плане. */
  upload(planId: string, replace: boolean): void {
    const planned = this.plans.get(planId);
    if (!planned) throw new UserError({ code: 'not-found', message: 'Список файлов устарел. Выберите их заново.' });
    this.plans.delete(planId);
    const { serverId, plan, locals } = planned;
    plan.files.forEach((file, index) => {
      const local = locals[index];
      if (file.blocked || !local || (file.existing && !replace)) return;
      this.add({ serverId, direction: 'upload', name: file.name, folder: plan.folder, total: file.size }, { remote: joinRemote(plan.folder, file.name), local, replace: file.existing !== null });
    });
  }

  /** Останавливает передачу и убирает недописанный файл. Законченную просто убирает из списка. */
  cancel(id: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    if (job.run) job.run.abort();
    else void this.discard(job);
    this.publish();
    this.next();
  }

  retry(id: string): void {
    const job = this.jobs.get(id);
    if (job?.view.state.kind !== 'failed') return;
    job.stuck = 0;
    this.setState(job, { kind: 'queued' });
    this.next();
  }

  /** Путь скачанного файла, чтобы показать его в папке. */
  saved(id: string): string {
    const job = this.jobs.get(id);
    if (job?.view.direction !== 'download' || job.view.state.kind !== 'done') throw new UserError({ code: 'not-found', message: 'Этого файла уже нет в списке.' });
    return job.local;
  }

  /** Связь с сервером появилась. */
  online(serverId: string): void {
    for (const job of this.jobs.values()) {
      if (job.view.serverId === serverId && job.view.state.kind === 'waiting' && !job.run) this.setState(job, { kind: 'queued' });
    }
    this.next();
  }

  forgetServer(serverId: string): void {
    for (const [id, { view }] of this.jobs) if (view.serverId === serverId) this.cancel(id);
  }

  /** Сколько передач ещё не закончено. */
  get unfinished(): number {
    return [...this.jobs.values()].filter(({ view }) => view.state.kind !== 'done' && view.state.kind !== 'failed').length;
  }

  /** Человек решил закрыть приложение: убираем недописанное и здесь, и на сервере. */
  async abandon(): Promise<void> {
    const jobs = [...this.jobs.values()].filter(({ view }) => view.state.kind !== 'done');
    this.jobs.clear();
    await Promise.all(jobs.map(async (job) => {
      job.run?.abort();
      await this.discard(job);
    }));
  }

  /** Приложение закрывается: недокачанное не оставляем в «Загрузках». */
  dispose(): void {
    clearInterval(this.timer);
    for (const job of this.jobs.values()) {
      job.run?.abort();
      if (job.view.direction === 'download' && job.part) rmSync(job.part, { force: true });
    }
    this.jobs.clear();
  }

  private add(view: Omit<TransferView, 'id' | 'done' | 'state'>, rest: Pick<Job, 'remote' | 'local' | 'replace'>): string {
    const id = randomUUID();
    this.jobs.set(id, { ...rest, view: { ...view, id, done: 0, state: { kind: 'queued' } }, part: null, stamp: null, speed: new Speed(), run: null, stuck: 0 });
    this.publish();
    this.next();
    return id;
  }

  private next(): void {
    const jobs = [...this.jobs.values()];
    let active = jobs.filter(({ run }) => run).length;
    for (const job of jobs) {
      if (active >= ACTIVE) break;
      if (job.view.state.kind !== 'queued' || job.run) continue;
      active += 1;
      void this.run(job);
    }
    clearInterval(this.timer);
    if (active) this.timer = setInterval(() => this.tick(), TICK);
  }

  private async run(job: Job): Promise<void> {
    const run = new AbortController();
    job.run = run;
    job.speed.reset();
    this.setState(job, { kind: 'active', speed: null });
    const before = job.view.done;
    let link = null as SftpLink | null;
    try {
      ({ link } = this.deps.server(job.view.serverId));
      const sftp = await (job.view.direction === 'download' ? link.reader('transfer') : link.lane('transfer'));
      if (job.view.direction === 'download') await this.receive(job, sftp, run.signal);
      else await this.send(job, sftp, run.signal);
      job.run = null;
      if (run.signal.aborted) return void this.discard(job);
      job.view.done = job.view.total;
      this.setState(job, { kind: 'done' });
    } catch (error) {
      job.run = null;
      if (run.signal.aborted) return void this.discard(job);
      job.stuck = job.view.done > before ? 0 : job.stuck + 1;
      const lost = isLost(error);
      if (lost && link && !link.online) this.setState(job, { kind: 'waiting' });
      else if (lost && link && job.stuck < 3) {
        this.setState(job, { kind: 'waiting' });
        setTimeout(() => { if (link?.online) this.online(job.view.serverId); }, 500);
      } else this.setState(job, { kind: 'failed', message: await this.describe(error, job) });
    } finally {
      this.next();
    }
  }

  private async receive(job: Job, sftp: Sftp, signal: AbortSignal): Promise<void> {
    const { view, remote } = job;
    const stats = await sftp.stat(remote);
    if (!stats.isFile()) throw failed('Скачать можно только обычный файл.');
    this.checkStamp(job, stats.size, stats.mtime);
    const folder = this.deps.downloads();
    const disk = await statfs(folder).catch(() => null);
    if (disk && disk.bavail * disk.bsize < stats.size - view.done) {
      throw failed(`На этом компьютере не хватает места: нужно ${megabytes(stats.size - view.done)}, свободно ${megabytes(disk.bavail * disk.bsize)}.`);
    }

    job.part ??= join(folder, `${localName(view.name).slice(0, 150)}.${randomBytes(4).toString('hex')}.isobath-part`);
    if (view.done && !(await stat(job.part).catch(() => null))) view.done = 0;
    const file = await open(job.part, view.done ? 'r+' : 'w');
    let handle: Buffer | null = null;
    try {
      handle = await sftp.open(remote, 'r');
      const from = handle;
      /* Размер /proc и подобных файлов нулевой, а растущий журнал берём таким, каким он был в начале. */
      if (stats.size === 0) await drain(sftp, from, file, view);
      else {
        await this.pumpJob(job, signal, {
          read: (into, position) => sftp.read(from, into, 0, into.length, position),
        }, {
          write: async (data, position) => { await writeFully(file, data, position); },
        });
      }
    } finally {
      await file.close();
      if (handle) sftp.close(handle).catch(() => undefined);
    }
    if (signal.aborted) return;
    job.local = await settle(job.part, folder, localName(view.name));
    job.part = null;
  }

  private async send(job: Job, sftp: Sftp, signal: AbortSignal): Promise<void> {
    const { view } = job;
    const file = await open(job.local, 'r').catch(() => { throw failed('Файл на этом компьютере больше не открывается.'); });
    let handle: Buffer | null = null;
    try {
      const stats = await file.stat();
      this.checkStamp(job, stats.size, stats.mtimeMs);
      const free = await sftp.free(view.folder);
      if (free !== null && free < view.total - view.done) throw this.noSpace(view, free);

      /* Недописанный файл могли убрать с сервера, пока связи не было. Тогда начинаем новый. */
      if (job.part) {
        handle = await sftp.open(job.part, 'r+').catch((error: unknown) => {
          if (statusOf(error) !== Status.noFile) throw error;
          return null;
        });
      }
      if (!handle || !job.part) {
        const part = joinRemote(view.folder, `.isobath-${randomBytes(6).toString('hex')}.part`);
        handle = await sftp.open(part, 'wx');
        job.part = part;
        view.done = 0;
      }
      const to = handle;
      await this.pumpJob(job, signal, {
        read: async (into, position) => (await file.read(into, 0, into.length, position)).bytesRead,
      }, {
        write: (data, position) => sftp.write(to, data, position),
      });
      await sftp.close(handle);
      handle = null;
      if (signal.aborted) return;
      await this.finishUpload(job, sftp, job.part);
      job.part = null;
    } finally {
      await file.close();
      if (handle) sftp.close(handle).catch(() => undefined);
    }
  }

  /** Готовый временный файл встаёт на своё место. */
  private async finishUpload(job: Job, sftp: Sftp, part: string): Promise<void> {
    const exists = job.replace && (await sftp.stat(job.remote).then(() => true, (error: unknown) => {
      if (statusOf(error) !== Status.noFile) throw error;
      return false;
    }));
    if (!exists) {
      try {
        return await sftp.rename(part, job.remote);
      } catch (error) {
        if (statusOf(error) === Status.failure && (await sftp.lstat(job.remote).catch(() => null))) {
          throw failed('Пока файл загружался, на сервере появился другой с таким же именем. Он не тронут.');
        }
        throw error;
      }
    }
    /* Ссылка остаётся ссылкой: заменяем файл, на который она ведёт. */
    const target = await sftp.realpath(job.remote);
    const old = await sftp.stat(target);
    await sftp.chown(part, old.uid, old.gid).catch(() => undefined);
    await sftp.chmod(part, old.mode & 0o777);
    await sftp.replace(part, target);
  }

  private async pumpJob(job: Job, signal: AbortSignal, source: Parameters<typeof pump>[0], target: Parameters<typeof pump>[1]): Promise<void> {
    const { view } = job;
    const { solid, error } = await pump(source, target, {
      from: view.done,
      total: view.total,
      signal,
      onProgress: (bytes) => {
        view.done += bytes;
        job.speed.add(bytes, Date.now());
      },
    });
    if (!error) return;
    view.done = solid;
    if (!signal.aborted) throw error;
  }

  /** Источник изменился, пока связи не было: старое начало к новому концу не приклеиваем. */
  private checkStamp(job: Job, size: number, changed: number): void {
    const stamp = `${size}:${changed}`;
    if (job.stamp !== stamp) job.view.done = 0;
    job.stamp = stamp;
    job.view.total = size;
  }

  private noSpace(view: TransferView, free: number): UserError {
    return failed(`На сервере кончилось место: нужно ${megabytes(view.total)}, свободно ${megabytes(free)}. Освободите место и повторите.`);
  }

  private async describe(error: unknown, { view }: Job): Promise<string> {
    if (error instanceof UserError) return error.failure.message;
    if (error instanceof SourceChanged) return 'Файл изменился во время передачи. Повторите.';
    const down = view.direction === 'download';
    if (localCode(error) === 'ENOSPC') return 'На этом компьютере кончилось место. Освободите его и повторите.';
    if (localCode(error) === 'EPERM' || localCode(error) === 'EACCES') return `${SYSTEM} не разрешает писать в папку «Загрузки».`;
    switch (statusOf(error)) {
      case Status.noAccess:
        return down ? 'Нет прав на чтение этого файла.' : `Нет прав на запись в папку ${view.folder}.`;
      case Status.noFile:
        return down ? 'Этого файла на сервере уже нет.' : `Папки ${view.folder} на сервере уже нет.`;
      case Status.failure: {
        const free = down ? null : await this.deps.server(view.serverId).link.lane('transfer').then((sftp) => sftp.free(view.folder)).catch(() => null);
        if (free !== null && free < view.total - view.done) return this.noSpace(view, free).failure.message;
        return 'Сервер прервал передачу. Повторите.';
      }
      default:
        return 'Передача прервалась. Повторите.';
    }
  }

  /** Убирает недописанное. Удаляем только временный файл, который создали сами. */
  private async discard({ part, view }: Job): Promise<void> {
    if (!part) return;
    if (view.direction === 'download') return rm(part, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    await this.deps.server(view.serverId).link.lane('transfer').then((sftp) => sftp.unlink(part)).catch(() => undefined);
  }

  private setState(job: Job, state: TransferState): void {
    job.view.state = state;
    this.publish();
  }

  private tick(): void {
    const now = Date.now();
    for (const { view, speed } of this.jobs.values()) if (view.state.kind === 'active') view.state = { kind: 'active', speed: speed.value(now) };
    this.publish();
  }

  private publish(): void {
    this.deps.changed(this.list());
  }
}

/** Ошибка без кода SFTP и без кода файловой системы – это обрыв канала. */
function isLost(error: unknown): boolean {
  if (error instanceof UserError) return error.failure.code === 'offline';
  return !(error instanceof SourceChanged) && statusOf(error) === null && typeof localCode(error) !== 'string';
}

async function writeFully(file: FileHandle, data: Buffer, position: number): Promise<void> {
  for (let done = 0; done < data.length; ) done += (await file.write(data, done, data.length - done, position + done)).bytesWritten;
}

/** Файл без размера: читаем подряд, пока сервер отдаёт. */
async function drain(sftp: Sftp, handle: Buffer, file: FileHandle, view: TransferView): Promise<void> {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  view.done = 0;
  for (let got = 1; got > 0 && view.done < 64 * 1024 * 1024; ) {
    got = await sftp.read(handle, buffer, 0, buffer.length, view.done);
    await writeFully(file, buffer.subarray(0, got), view.done);
    view.done += got;
  }
  view.total = view.done;
}

/** Даёт скачанному файлу свободное имя. Ни ссылка, ни копия не заменят чужой файл, даже если он появился только что. */
async function settle(part: string, folder: string, name: string): Promise<string> {
  for (let n = 1; n < 10_000; n += 1) {
    const target = join(folder, n === 1 ? name : numbered(name, n));
    try {
      /* На флешках с exFAT жёстких ссылок нет, там копируем. */
      await hardLink(part, target).catch((error: unknown) => {
        if (localCode(error) === 'EEXIST') throw error;
        return copyFile(part, target, constants.COPYFILE_EXCL);
      });
      await unlink(part);
      return target;
    } catch (error) {
      if (localCode(error) !== 'EEXIST') throw error;
    }
  }
  throw failed('В папке «Загрузки» слишком много файлов с таким именем.');
}
