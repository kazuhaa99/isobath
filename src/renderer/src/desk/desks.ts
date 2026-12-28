import type { ServerProgram } from '../../../shared/ipc';
import { Explorer } from '../explorer/explorer';
import { nameOf, visible } from '../lib/paths';
import { serverStore } from '../servers/store';
import { TerminalSession } from '../terminal/session';
import { forgetEntrance } from './opening';

export interface DeskTab {
  key: string;
  kind: ServerProgram | 'folder' | 'local';
  /** Имя папки для терминала, открытого из проводника. */
  label: string | null;
  session: TerminalSession;
}

export type DeskWindow = 'explorer' | 'terminal';

interface Snapshot {
  tabs: DeskTab[];
  active: string;
  /** Окна, которые стоят на столе. Остальные свёрнуты в нижнюю панель. */
  shown: Record<DeskWindow, boolean>;
  /** Окно во весь стол. */
  large: DeskWindow | null;
  front: DeskWindow;
}

/** Стол одного сервера: проводник, терминалы и расстановка. Живёт, пока открыта вкладка сервера. */
export class Desk {
  readonly explorer: Explorer;
  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();
  private folders = 0;

  constructor(readonly serverId: string) {
    this.explorer = new Explorer(serverId);
    this.snapshot = {
      tabs: [this.tab('shell', 'shell', null, null), { key: 'local', kind: 'local', label: null, session: new TerminalSession({ kind: 'local' }) }],
      active: 'shell',
      shown: { explorer: true, terminal: true },
      large: null,
      front: 'terminal',
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  select(active: string): void {
    this.update({ active, front: 'terminal' });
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

  focus(front: DeskWindow): void {
    if (this.snapshot.front !== front) this.update({ front });
  }

  /** Кнопка на нижней панели: показывает окно, выводит вперёд, а переднее сворачивает. */
  press(window: DeskWindow): void {
    const { shown, front, large } = this.snapshot;
    const covered = large !== null && large !== window;
    if (shown[window] && front === window && !covered) return this.hide(window);
    this.update({ shown: { ...shown, [window]: true }, front: window, large: covered ? null : large });
  }

  hide(window: DeskWindow): void {
    const { shown, large } = this.snapshot;
    const other: DeskWindow = window === 'explorer' ? 'terminal' : 'explorer';
    this.update({ shown: { ...shown, [window]: false }, large: large === window ? null : large, front: shown[other] ? other : window });
  }

  resize(window: DeskWindow): void {
    this.update({ large: this.snapshot.large === window ? null : window, front: window });
  }

  online(): void {
    this.explorer.serverIsOnline();
    for (const { session } of this.snapshot.tabs) session.serverIsOnline();
  }

  dispose(): void {
    this.explorer.dispose();
    for (const { session } of this.snapshot.tabs) session.dispose();
  }

  private showTerminal(active: string): void {
    const { shown, large } = this.snapshot;
    this.update({ active, front: 'terminal', shown: { ...shown, terminal: true }, large: large === 'explorer' ? null : large });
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

const desks = new Map<string, Desk>();
const online = new Set<string>();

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
