import { describe, expect, it, vi } from 'vitest';
import type { TerminalExit } from '../../src/shared/ipc';
import { FlowControl } from '../../src/main/terminal/flow';
import { TerminalManager, type TerminalOwner, type TerminalProcess } from '../../src/main/terminal/manager';
import { findLocalShell, findPowerShell, shellEnv } from '../../src/main/terminal/shell';

describe('поиск PowerShell', () => {
  const env = { ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\Windows', Path: 'C:\\tools;.;bin;"D:\\ps 7"' };
  const has = (...files: string[]) => (file: string) => files.includes(file);
  const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
  const builtin = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

  it('предпочитает PowerShell 7', () => {
    expect(findPowerShell(env, has(pwsh, builtin))).toMatchObject({ file: pwsh, title: 'PowerShell 7' });
  });

  it('находит pwsh в PATH, в том числе в кавычках', () => {
    expect(findPowerShell(env, has('D:\\ps 7\\pwsh.exe', builtin))?.file).toBe('D:\\ps 7\\pwsh.exe');
  });

  it('не берёт pwsh из относительных папок PATH', () => {
    expect(findPowerShell(env, has('.\\pwsh.exe', 'pwsh.exe', 'bin\\pwsh.exe', builtin))?.file).toBe(builtin);
  });

  it('без pwsh открывает встроенный, а без обоих честно говорит «нет»', () => {
    expect(findPowerShell(env, has(builtin))).toMatchObject({ file: builtin, title: 'PowerShell 5.1' });
    expect(findPowerShell(env, has())).toBeNull();
  });

  it('понимает PATH в любом регистре', () => {
    expect(findPowerShell({ PATH: 'C:\\x', SYSTEMROOT: 'C:\\Windows' }, has('C:\\x\\pwsh.exe'))?.file).toBe('C:\\x\\pwsh.exe');
  });

  it('на Linux без pwsh открывает обычную оболочку', () => {
    expect(findLocalShell('linux', { PATH: '/usr/bin', SHELL: '/bin/bash' }, has('/bin/bash'))).toMatchObject({ file: '/bin/bash', title: 'bash' });
  });

  it('на Mac открывает оболочку пользователя, а если она не указана – zsh', () => {
    expect(findLocalShell('darwin', { PATH: '/usr/bin:/bin', SHELL: '/opt/homebrew/bin/fish' }, has('/opt/homebrew/bin/fish', '/bin/zsh'))).toMatchObject({ file: '/opt/homebrew/bin/fish', title: 'fish' });
    expect(findLocalShell('darwin', { PATH: '/usr/bin:/bin' }, has('/bin/zsh', '/bin/sh'))).toEqual({ file: '/bin/zsh', args: ['-l'], title: 'zsh' });
  });
});

it('в оболочку не попадают внутренние переменные', () => {
  const env = shellEnv({ Path: 'C:\\x', ELECTRON_RUN_AS_NODE: '1', ISOBATH_TEST: '1', NODE_OPTIONS: '--inspect', npm_config_x: '1', EMPTY: undefined }, '0.1.0', 'win32');
  expect(env).toEqual({ Path: 'C:\\x', TERM_PROGRAM: 'Isobath', TERM_PROGRAM_VERSION: '0.1.0', COLORTERM: 'truecolor' });
});

it('на Mac оболочка получает UTF-8, если язык не задан, и не теряет заданный', () => {
  expect(shellEnv({}, '0.1.0', 'darwin')['LANG']).toBe('en_US.UTF-8');
  expect(shellEnv({ LANG: 'ru_RU.UTF-8' }, '0.1.0', 'darwin')['LANG']).toBe('ru_RU.UTF-8');
  expect(shellEnv({ LC_ALL: 'ru_RU.UTF-8' }, '0.1.0', 'darwin')['LANG']).toBeUndefined();
  expect(shellEnv({}, '0.1.0', 'linux')['LANG']).toBeUndefined();
});

describe('тормоз вывода', () => {
  it('ставит на паузу и отпускает, когда экран догнал', () => {
    const stream = { pause: vi.fn(), resume: vi.fn() };
    const flow = new FlowControl(stream, 100, 20);
    flow.sent(100);
    expect(stream.pause).not.toHaveBeenCalled();
    flow.sent(1);
    flow.sent(50);
    expect(stream.pause).toHaveBeenCalledOnce();
    flow.drawn(100);
    expect(stream.resume).not.toHaveBeenCalled();
    flow.drawn(40);
    expect(stream.resume).toHaveBeenCalledOnce();
  });

  it('не уходит в минус, если окно подтвердило лишнее', () => {
    const stream = { pause: vi.fn(), resume: vi.fn() };
    const flow = new FlowControl(stream, 100, 20);
    flow.drawn(1_000_000);
    flow.sent(101);
    expect(stream.pause).toHaveBeenCalledOnce();
  });
});

describe('сеансы', () => {
  function fake() {
    let data: (text: string) => void = () => undefined;
    let exit: (exit: TerminalExit) => void = () => undefined;
    const process = {
      write: vi.fn(), resize: vi.fn(), pause: vi.fn(), resume: vi.fn(), kill: vi.fn(),
      onData: (fn: typeof data) => { data = fn; },
      onExit: (fn: typeof exit) => { exit = fn; },
    } satisfies TerminalProcess;
    return { process, print: (text: string) => data(text), end: (exitCode: number) => exit({ exitCode, lost: false }) };
  }
  const owner = (id: number) => ({ id, data: vi.fn(), exit: vi.fn() }) satisfies TerminalOwner;

  it('передаёт вывод и код выхода владельцу', () => {
    const manager = new TerminalManager();
    const me = owner(1);
    const shell = fake();
    manager.open(me, 'a', () => shell.process);
    shell.print('привет');
    shell.end(3);
    expect(me.data).toHaveBeenCalledWith('a', 'привет');
    expect(me.exit).toHaveBeenCalledWith('a', { exitCode: 3, lost: false });
    expect(manager.size).toBe(0);
  });

  it('чужое окно не может ни писать, ни закрыть', () => {
    const manager = new TerminalManager();
    const shell = fake();
    manager.open(owner(1), 'a', () => shell.process);
    manager.input(2, 'a', 'rm');
    manager.close(2, 'a');
    expect(shell.process.write).not.toHaveBeenCalled();
    expect(shell.process.kill).not.toHaveBeenCalled();
    manager.input(1, 'a', 'dir');
    expect(shell.process.write).toHaveBeenCalledWith('dir');
  });

  it('после закрытия вывод не приходит, а оболочка завершена', () => {
    const manager = new TerminalManager();
    const me = owner(1);
    const shell = fake();
    manager.open(me, 'a', () => shell.process);
    manager.close(1, 'a');
    shell.print('поздно');
    shell.end(0);
    expect(shell.process.kill).toHaveBeenCalledOnce();
    expect(me.data).not.toHaveBeenCalled();
    expect(me.exit).not.toHaveBeenCalled();
  });

  it('закрытие окна завершает только его оболочки', () => {
    const manager = new TerminalManager();
    const [first, second] = [fake(), fake()];
    manager.open(owner(1), 'a', () => first.process);
    manager.open(owner(2), 'b', () => second.process);
    manager.closeAll(1);
    expect(first.process.kill).toHaveBeenCalledOnce();
    expect(second.process.kill).not.toHaveBeenCalled();
  });

  it('не открывает второй сеанс с тем же номером и держит предел', () => {
    const manager = new TerminalManager();
    manager.open(owner(1), 'a', () => fake().process);
    expect(() => manager.open(owner(1), 'a', () => fake().process)).toThrow();
    for (let i = 1; i < 32; i++) manager.open(owner(1), `s${i}`, () => fake().process);
    const start = vi.fn(() => fake().process);
    expect(() => manager.open(owner(1), 'ещё', start)).toThrow();
    expect(start).not.toHaveBeenCalled();
  });
});
