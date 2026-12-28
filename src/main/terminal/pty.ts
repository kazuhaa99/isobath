import { spawn } from 'node-pty';
import type { TerminalSize } from '../../shared/ipc';
import { UserError } from '../ipc/router';
import type { TerminalProcess } from './manager';
import type { ShellCommand } from './shell';

export function startLocalShell(shell: ShellCommand, size: TerminalSize, cwd: string, env: Record<string, string>): TerminalProcess {
  let pty: ReturnType<typeof spawn>;
  try {
    pty = spawn(shell.file, shell.args, {
      name: 'xterm-256color',
      cols: size.cols,
      rows: size.rows,
      cwd,
      env,
      /*
       * Консоль из поставки node-pty, а не из Windows. При закрытии она не запускает
       * копию Electron в режиме Node: та мешала выходу и потребовала бы открытого RunAsNode.
       */
      useConptyDll: true,
    });
  } catch {
    const where = process.platform === 'win32' ? 'что он открывается из меню «Пуск»' : 'что эта оболочка открывается в обычном терминале';
    throw new UserError({ code: 'shell-failed', message: `${shell.title} не запустился. Проверьте, ${where}, и повторите.` });
  }
  let alive = true;
  return {
    write: (data) => { if (alive) pty.write(data); },
    resize: ({ cols, rows }) => { if (alive) pty.resize(cols, rows); },
    pause: () => pty.pause(),
    resume: () => pty.resume(),
    kill: () => {
      if (!alive) return;
      alive = false;
      try {
        pty.kill();
      } catch {
        /* оболочка успела закрыться сама */
      }
    },
    onData: (listener) => { pty.onData(listener); },
    onExit: (listener) => {
      pty.onExit(({ exitCode }) => {
        alive = false;
        listener({ exitCode, lost: false });
      });
    },
  };
}
