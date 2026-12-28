import type { DiskInfo, DiskScan, ScanStep } from '../../../shared/disk';

interface Snapshot {
  disks: DiskInfo[] | null;
  scan: DiskScan | null;
  mount: string;
  problem: string | null;
  selected: string | null;
  /** Папка, внутрь которой вошли. */
  at: string | null;
  owners: ReadonlyMap<string, string | null>;
}

/** Карта диска одного сервера. Считает основной процесс, здесь только копия. */
export class DiskModel {
  private snapshot: Snapshot = { disks: null, scan: null, mount: '/', problem: null, selected: null, at: null, owners: new Map() };
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  private wanted = false;
  private loading = false;

  constructor(private readonly serverId: string) {
    this.off = window.isobath.disk.onStep((from, step) => { if (from === serverId) this.step(step); });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  dispose(): void {
    this.off();
    this.listeners.clear();
  }

  /** Окно карты открыли. Первый раз считаем сами, потом показываем готовое: подсчёт – работа для сервера. */
  open(): void {
    if (this.wanted) return;
    this.wanted = true;
    void this.load();
  }

  serverIsOnline(): void {
    if (this.wanted) void this.load();
  }

  private async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    const result = await window.isobath.disk.info(this.serverId);
    this.loading = false;
    if (!result.ok) return this.update({ problem: result.error.message });
    const { disks, scan } = result.value;
    this.update({ disks, scan, problem: null, mount: scan?.disk.mount ?? this.snapshot.mount });
    if (!scan && disks.length) void this.start(disks[0]?.mount ?? '/');
  }

  async start(mount: string): Promise<void> {
    this.update({ mount, at: null, selected: null, problem: null, owners: new Map() });
    const result = await window.isobath.disk.start(this.serverId, mount);
    if (!result.ok) return this.update({ problem: result.error.message });
    await this.load();
  }

  stop(): void {
    window.isobath.disk.stop(this.serverId);
  }

  select(selected: string | null): void {
    this.update({ selected });
    if (!selected || this.snapshot.owners.has(selected)) return;
    void window.isobath.files.owner(this.serverId, selected).then((result) => {
      if (result.ok) this.update({ owners: new Map(this.snapshot.owners).set(selected, result.value) });
    });
  }

  enter(at: string | null): void {
    this.update({ at });
  }

  private step({ from, entries, ...change }: ScanStep): void {
    const { scan } = this.snapshot;
    /* Пропустили сообщение или не застали начало: берём всё целиком. */
    if (!scan || scan.id !== change.id || scan.entries.length < from) return void this.load();
    this.update({ scan: { ...scan, ...change, entries: entries.length ? [...scan.entries.slice(0, from), ...entries] : scan.entries } });
  }

  private update(change: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
