import type { TerminalExit, TerminalSize } from '../../shared/ipc';
import { UserError } from '../ipc/router';
import { FlowControl } from './flow';

/** То, что умеет любой терминал: локальный PowerShell сейчас, SSH-сеанс дальше. */
export interface TerminalProcess {
  write(data: string): void;
  resize(size: TerminalSize): void;
  pause(): void;
  resume(): void;
  kill(): void;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exit: TerminalExit) => void): void;
}

/** Окно, которому принадлежит сеанс. */
export interface TerminalOwner {
  readonly id: number;
  data(sessionId: string, data: string): void;
  exit(sessionId: string, exit: TerminalExit): void;
}

interface Session {
  owner: TerminalOwner;
  process: TerminalProcess;
  flow: FlowControl;
}

const MAX_SESSIONS = 32;

export class TerminalManager {
  private readonly sessions = new Map<string, Session>();

  /** Место проверяем до запуска: серверная оболочка открывается не сразу. */
  reserve(id: string): void {
    if (this.sessions.has(id)) throw new UserError({ code: 'bad-args', message: 'Этот терминал уже открыт.' });
    if (this.sessions.size >= MAX_SESSIONS) {
      throw new UserError({ code: 'not-allowed', message: `Открыто ${MAX_SESSIONS} терминала. Закройте ненужные и повторите.` });
    }
  }

  open(owner: TerminalOwner, id: string, start: () => TerminalProcess): void {
    this.reserve(id);
    const process = start();
    const session: Session = { owner, process, flow: new FlowControl(process) };
    this.sessions.set(id, session);
    process.onData((data) => {
      if (this.sessions.get(id) !== session) return;
      session.flow.sent(data.length);
      owner.data(id, data);
    });
    process.onExit((exit) => {
      if (this.sessions.get(id) !== session) return;
      this.sessions.delete(id);
      owner.exit(id, exit);
    });
  }

  input(ownerId: number, id: string, data: string): void {
    this.find(ownerId, id)?.process.write(data);
  }

  resize(ownerId: number, id: string, size: TerminalSize): void {
    this.find(ownerId, id)?.process.resize(size);
  }

  ack(ownerId: number, id: string, chars: number): void {
    this.find(ownerId, id)?.flow.drawn(chars);
  }

  close(ownerId: number, id: string): void {
    const session = this.find(ownerId, id);
    if (!session) return;
    this.sessions.delete(id);
    session.process.kill();
  }

  /** Окно закрылось или перезагрузилось: его оболочки не должны остаться висеть. */
  closeAll(ownerId?: number): void {
    for (const [id, session] of this.sessions) {
      if (ownerId !== undefined && session.owner.id !== ownerId) continue;
      this.sessions.delete(id);
      session.process.kill();
    }
  }

  get size(): number {
    return this.sessions.size;
  }

  /** Чужой сеанс не находится, даже если номер угадан. */
  private find(ownerId: number, id: string): Session | undefined {
    const session = this.sessions.get(id);
    return session?.owner.id === ownerId ? session : undefined;
  }
}
