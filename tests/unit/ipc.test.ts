import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRouter, UserError } from '../../src/main/ipc/router';
import { Channel } from '../../src/shared/ipc';
import { MAX_INPUT } from '../../src/shared/schema';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function setup(trusted = true) {
  const handlers = new Map<string, Handler>();
  const register = (channel: string, fn: Handler): void => void handlers.set(channel, fn);
  const router = createRouter({ handle: register, on: register } as never, () => trusted);
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)?.({ sender: { id: 1 } }, ...args);
  return { router, call };
}

afterEach(() => vi.restoreAllMocks());

describe('вызовы с ответом', () => {
  it('пропускает верные аргументы', async () => {
    const { router, call } = setup();
    const open = vi.fn(() => ({ title: 'PowerShell 7' }));
    router.handle(Channel.terminalOpenLocal, open);
    expect(await call(Channel.terminalOpenLocal, ID, { cols: 80, rows: 24 })).toEqual({ ok: true, value: { title: 'PowerShell 7' } });
    expect(open).toHaveBeenCalledWith({ id: 1 }, ID, { cols: 80, rows: 24 });
  });

  it.each([
    ['номер сеанса не UUID', ['../../etc', { cols: 80, rows: 24 }]],
    ['нулевой размер', [ID, { cols: 0, rows: 24 }]],
    ['дробный размер', [ID, { cols: 80.5, rows: 24 }]],
    ['огромный размер', [ID, { cols: 1e9, rows: 24 }]],
    ['лишнее поле: путь к чужой программе', [ID, { cols: 80, rows: 24, file: 'C:\\evil.exe' }]],
    ['лишний аргумент', [ID, { cols: 80, rows: 24 }, 'calc.exe']],
    ['нет аргументов', []],
    ['null вместо размера', [ID, null]],
  ])('отклоняет: %s', async (_name, args) => {
    const { router, call } = setup();
    const open = vi.fn(() => ({ title: '' }));
    router.handle(Channel.terminalOpenLocal, open);
    expect(await call(Channel.terminalOpenLocal, ...args)).toMatchObject({ ok: false, error: { code: 'bad-args' } });
    expect(open).not.toHaveBeenCalled();
  });

  it('не отвечает чужому отправителю', async () => {
    const { router, call } = setup(false);
    const read = vi.fn(() => 'секрет');
    router.handle(Channel.clipboardRead, read);
    expect(await call(Channel.clipboardRead)).toMatchObject({ ok: false, error: { code: 'not-allowed' } });
    expect(read).not.toHaveBeenCalled();
  });

  it('отдаёт понятный текст ошибки, а внутренний скрывает и не пишет в журнал', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { router, call } = setup();
    router.handle(Channel.clipboardRead, () => {
      throw new UserError({ code: 'shell-missing', message: 'PowerShell не найден.' });
    });
    expect(await call(Channel.clipboardRead)).toEqual({ ok: false, error: { code: 'shell-missing', message: 'PowerShell не найден.' } });

    router.handle(Channel.clipboardRead, () => {
      throw new Error('пароль: hunter2');
    });
    expect(JSON.stringify(await call(Channel.clipboardRead))).not.toContain('hunter2');
    expect(JSON.stringify(log.mock.calls)).not.toContain('hunter2');
  });
});

describe('сообщения без ответа', () => {
  it('отбрасывает неверный ввод и не пишет его в журнал', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { router, call } = setup();
    const input = vi.fn();
    router.on(Channel.terminalInput, input);
    call(Channel.terminalInput, ID, 'dir\r');
    call(Channel.terminalInput, ID, { toString: 'x' });
    call(Channel.terminalInput, ID, '');
    call(Channel.terminalInput, ID, 'x'.repeat(MAX_INPUT + 1));
    call(Channel.terminalInput, 'не номер', 'пароль');
    expect(input.mock.calls).toEqual([[{ id: 1 }, ID, 'dir\r']]);
    expect(log).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(log.mock.calls)).not.toContain('пароль');
  });

  it('не слушает чужого отправителя', () => {
    const { router, call } = setup(false);
    const input = vi.fn();
    router.on(Channel.terminalInput, input);
    call(Channel.terminalInput, ID, 'dir\r');
    expect(input).not.toHaveBeenCalled();
  });
});
