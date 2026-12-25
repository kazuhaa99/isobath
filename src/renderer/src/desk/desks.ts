import type { ServerProgram } from '../../../shared/ipc';
import { serverStore } from '../servers/store';
import { TerminalSession } from '../terminal/session';
import { forgetEntrance } from './opening';

export type DeskTab = ServerProgram | 'local';

/** Терминалы одного сервера. Живут, пока открыта его вкладка, даже если смотрят на другую. */
export class Desk {
  private readonly sessions = new Map<DeskTab, TerminalSession>();

  constructor(readonly serverId: string) {}

  session(tab: DeskTab): TerminalSession {
    const ready = this.sessions.get(tab);
    if (ready) return ready;
    const session = new TerminalSession(tab === 'local' ? { kind: 'local' } : { kind: 'server', serverId: this.serverId, program: tab });
    this.sessions.set(tab, session);
    return session;
  }

  has(tab: DeskTab): boolean {
    return this.sessions.has(tab);
  }

  online(): void {
    for (const session of this.sessions.values()) session.serverIsOnline();
  }

  dispose(): void {
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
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
