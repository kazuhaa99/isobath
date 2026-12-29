import type { ServerProgram } from '../../../shared/ipc';
import { Explorer } from '../explorer/explorer';
import { nameOf, visible } from '../lib/paths';
import { serverStore } from '../servers/store';
import { TerminalSession } from '../terminal/session';
import { DiskModel } from '../disk/model';
import { type DeskWindow, homeLayout, type Layout, readLayout, type Rect, type Shown } from './layout';
import { forgetEntrance } from './opening';

export interface DeskTab {
  key: string;
  kind: ServerProgram | 'folder' | 'local';
  /** Имя папки для терминала, открытого из проводника. */
  label: string | null;
  session: TerminalSession;
}

interface Snapshot {
  tabs: DeskTab[];
  active: string;
  layout: Layout;
  /** Меняется, когда окна разложили заново: им надо доехать до новых мест. */
  arranged: number;
}

const storageKey = (serverId: string): string => `desk:${serverId}`;

/** Верхнее из окон, которые стоят на столе. */
export const frontOf = ({ order, windows }: Layout): DeskWindow | null => order.findLast((window) => windows[window].shown === 'open') ?? null;

/** Стол одного сервера: проводник, терминалы и расстановка. Живёт, пока открыта вкладка сервера. */
export class Desk {
  readonly explorer: Explorer;
  readonly disk: DiskModel;
  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();
  private folders = 0;

  constructor(readonly serverId: string) {
    this.explorer = new Explorer(serverId);
    this.disk = new DiskModel(serverId);
    this.snapshot = {
      tabs: [this.tab('shell', 'shell', null, null), { key: 'local', kind: 'local', label: null, session: new TerminalSession({ kind: 'local' }) }],
      active: 'shell',
      layout: readLayout(localStorage.getItem(storageKey(serverId))),
      arranged: 0,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  select(active: string): void {
    this.update({ active });
  }

  openPwsh(): void {
    const { tabs } = this.snapshot;
    if (!tabs.some(({ key }) => key === 'pwsh')) this.add(this.tab('pwsh', 'pwsh', null, null));
    this.select('pwsh');
  }

  /**
   * Терминал в нужной папке – всегда новая вкладка. В открытом терминале может работать программа,
   * и команда cd ушла бы в неё.
   */
  openTerminalAt(folder: string): void {
    this.folders += 1;
    const key = `folder-${this.folders}`;
    this.add(this.tab(key, 'folder', visible(nameOf(folder)), folder));
    this.showTerminal(key);
  }

  closeTab(key: string): void {
    const { tabs, active } = this.snapshot;
    const index = tabs.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    tabs[index]?.session.dispose();
    const rest = tabs.filter((tab) => tab.key !== key);
    this.update({ tabs: rest, active: active === key ? (rest[Math.max(0, index - 1)]?.key ?? 'shell') : active });
  }

  /** Набирает команду в терминале сервера. Запускает её человек. */
  suggest(command: string): void {
    const { tabs, active } = this.snapshot;
    const current = tabs.find(({ key }) => key === active);
    const fits = (tab: DeskTab | undefined): tab is DeskTab => tab !== undefined && (tab.kind === 'shell' || tab.kind === 'folder') && !tab.session.busyScreen;
    const target = fits(current) ? current : tabs.find(fits);
    if (target) this.showTerminal(target.key);
    else this.openTerminalAt(this.explorer.getSnapshot().home ?? '/');
    this.snapshot.tabs.find(({ key }) => key === this.snapshot.active)?.session.insert(command);
  }

  focus(window: DeskWindow): void {
    const { layout } = this.snapshot;
    if (layout.order.at(-1) !== window) this.arrange({ order: raise(layout.order, window) });
  }

  /** Кнопка на нижней панели: открывает окно, выводит вперёд, а переднее сворачивает. */
  press(window: DeskWindow): void {
    const { layout } = this.snapshot;
    if (layout.windows[window].shown === 'open' && frontOf(layout) === window) this.show(window, 'min');
    else this.show(window, 'open');
  }

  show(window: DeskWindow, shown: Shown): void {
    const { windows, order, large } = this.snapshot.layout;
    this.arrange({
      windows: { ...windows, [window]: { ...windows[window], shown } },
      order: shown === 'open' ? raise(order, window) : order,
      large: shown === 'open' || large !== window ? large : null,
    });
  }

  place(window: DeskWindow, rect: Rect): void {
    const { windows, large } = this.snapshot.layout;
    this.arrange({ windows: { ...windows, [window]: { ...windows[window], rect } }, large: large === window ? null : large });
  }

  resize(window: DeskWindow): void {
    const { large, order } = this.snapshot.layout;
    this.arrange({ large: large === window ? null : window, order: raise(order, window) });
  }

  /** «Разложить окна»: четыре основных на исходных местах, а контейнеры и Git, если открыты, сворачиваются в кнопки. */
  tidy(): void {
    this.update({ arranged: this.snapshot.arranged + 1 });
    const home = homeLayout();
    for (const window of ['containers', 'git'] as const) if (this.snapshot.layout.windows[window].shown !== 'closed') home.windows[window].shown = 'min';
    this.arrange({ ...home, order: ['git', 'containers', 'disk', 'load', 'terminal', 'explorer'] });
  }

  /** Открывает папку в проводнике из другого окна. */
  openFolder(path: string): void {
    this.explorer.go(path);
    if (this.snapshot.layout.large !== null && this.snapshot.layout.large !== 'explorer') this.arrange({ large: null });
    this.show('explorer', 'open');
  }

  online(): void {
    this.explorer.serverIsOnline();
    this.disk.serverIsOnline();
    for (const { session } of this.snapshot.tabs) session.serverIsOnline();
  }

  dispose(): void {
    this.explorer.dispose();
    this.disk.dispose();
    for (const { session } of this.snapshot.tabs) session.dispose();
  }

  private showTerminal(active: string): void {
    this.update({ active });
    this.show('terminal', 'open');
  }

  private arrange(change: Partial<Layout>): void {
    const layout = { ...this.snapshot.layout, ...change };
    localStorage.setItem(storageKey(this.serverId), JSON.stringify(layout));
    this.update({ layout });
  }

  private tab(key: string, kind: 'shell' | 'pwsh' | 'folder', label: string | null, folder: string | null): DeskTab {
    const session = new TerminalSession({ kind: 'server', serverId: this.serverId, program: kind === 'pwsh' ? 'pwsh' : 'shell', folder });
    session.onFolder = (path) => { if (this.snapshot.active === key) this.explorer.followTo(path); };
    return { key, kind, label, session };
  }

  /** Новые вкладки встают перед «Этот компьютер». */
  private add(tab: DeskTab): void {
    const { tabs } = this.snapshot;
    this.update({ tabs: [...tabs.slice(0, -1), tab, ...tabs.slice(-1)] });
  }

  private update(change: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }
}

const raise = (order: DeskWindow[], window: DeskWindow): DeskWindow[] => [...order.filter((other) => other !== window), window];

const desks = new Map<string, Desk>();
const online = new Set<string>();

/** Сервер убрали из списка: его расстановка больше не нужна. */
export const forgetLayout = (serverId: string): void => localStorage.removeItem(storageKey(serverId));

/* Оболочки открываются заново, как только основной процесс сообщил о связи. */
serverStore.subscribe(() => {
  for (const { id, state } of serverStore.get() ?? []) {
    if (state.kind !== 'online') online.delete(id);
    else if (!online.has(id)) {
      online.add(id);
      desks.get(id)?.online();
    }
  }
});

export const findDesk = (serverId: string): Desk | undefined => desks.get(serverId);

export function deskOf(serverId: string): Desk {
  const ready = desks.get(serverId) ?? new Desk(serverId);
  desks.set(serverId, ready);
  return ready;
}

export function closeDesk(serverId: string): void {
  desks.get(serverId)?.dispose();
  desks.delete(serverId);
  forgetEntrance(serverId);
}
