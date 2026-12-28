import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import type { Failure, Result } from '../../shared/ipc';
import { invokeSchemas, sendSchemas, type InvokeArgs, type InvokeChannel, type SendArgs, type SendChannel } from '../../shared/schema';

/** Ошибка, текст которой можно показать человеку. */
export class UserError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.code);
  }
}

export interface Router {
  handle<C extends InvokeChannel, T>(channel: C, fn: (sender: WebContents, ...args: InvokeArgs<C>) => T | Promise<T>): void;
  on<C extends SendChannel>(channel: C, fn: (sender: WebContents, ...args: SendArgs<C>) => void): void;
}

type TrustCheck = (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;

const fail = (code: Failure['code'], message: string): Result<never> => ({ ok: false, error: { code, message } });

/**
 * Единственный вход из окна в основной процесс. Каждый вызов проходит две проверки:
 * кто спрашивает и что именно прислал. Содержимое аргументов в журнал не попадает.
 */
export function createRouter(ipc: Pick<IpcMain, 'handle' | 'on'>, isTrusted: TrustCheck): Router {
  return {
    handle(channel, fn) {
      ipc.handle(channel, async (event, ...raw: unknown[]): Promise<Result<unknown>> => {
        if (!isTrusted(event)) return fail('not-allowed', 'Запрос пришёл не из окна приложения и отклонён.');
        const parsed = invokeSchemas[channel].safeParse(raw);
        if (!parsed.success) return fail('bad-args', 'Приложение отправило неверный запрос. Перезапустите его.');
        try {
          return { ok: true, value: await fn(event.sender, ...(parsed.data as InvokeArgs<typeof channel>)) };
        } catch (error) {
          if (error instanceof UserError) return { ok: false, error: error.failure };
          console.error(`[ipc] ${channel}: ${error instanceof Error ? error.name : 'ошибка'}`);
          return fail('unknown', 'Что-то пошло не так. Повторите действие.');
        }
      });
    },
    on(channel, fn) {
      ipc.on(channel, (event, ...raw: unknown[]) => {
        if (!isTrusted(event)) return;
        const parsed = sendSchemas[channel].safeParse(raw);
        if (!parsed.success) return console.error(`[ipc] ${channel}: неверные аргументы`);
        try {
          fn(event.sender, ...(parsed.data as SendArgs<typeof channel>));
        } catch (error) {
          /* Ответа окно не ждёт. Например, сервер уже убрали из списка. */
          if (!(error instanceof UserError)) console.error(`[ipc] ${channel}: ${error instanceof Error ? error.name : 'ошибка'}`);
        }
      });
    },
  };
}
