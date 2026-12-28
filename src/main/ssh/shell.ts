import { StringDecoder } from 'node:string_decoder';
import type { Client, ClientChannel } from 'ssh2';
import type { ServerProgram, TerminalExit, TerminalSize } from '../../shared/ipc';
import { UserError } from '../ipc/router';
import type { TerminalProcess } from '../terminal/manager';
import { shellIn } from './quote';

const failed = (): UserError => new UserError({ code: 'shell-failed', message: 'Сервер не открыл терминал. Возможно, для этого пользователя он запрещён.' });

export function openShell(client: Client, program: ServerProgram, size: TerminalSize, folder: string | null): Promise<TerminalProcess> {
  const pty = { term: 'xterm-256color', cols: size.cols, rows: size.rows, width: 0, height: 0 };
  return new Promise((resolve, reject) => {
    const opened = (error: Error | undefined, channel: ClientChannel): void => (error ? reject(failed()) : resolve(wrap(channel)));
    if (program === 'pwsh') client.exec('pwsh -NoLogo', { pty }, opened);
    else if (folder) client.exec(shellIn(folder), { pty }, opened);
    else client.shell(pty, opened);
  });
}

function wrap(channel: ClientChannel): TerminalProcess {
  /* Буква может прийти двумя кусками, поэтому собираем UTF-8 сами. */
  const decoder = new StringDecoder('utf8');
  let exitCode: number | null = null;
  let finished = false;
  channel.on('exit', (code: number | null) => {
    finished = true;
    exitCode = code;
  });
  return {
    write: (data) => { if (channel.writable) channel.write(data); },
    resize: ({ cols, rows }) => { if (channel.writable) channel.setWindow(rows, cols, 0, 0); },
    pause: () => channel.pause(),
    resume: () => channel.resume(),
    kill: () => channel.close(),
    onData: (listener) => {
      channel.on('data', (chunk: Buffer) => {
        const text = decoder.write(chunk);
        if (text) listener(text);
      });
    },
    onExit: (listener: (exit: TerminalExit) => void) => {
      channel.on('close', () => listener({ exitCode, lost: !finished }));
    },
  };
}
