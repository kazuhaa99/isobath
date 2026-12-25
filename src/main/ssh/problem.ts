import type { SecretKind } from '../../shared/servers';

/**
 * Почему не получилось подключиться.
 * network – стоит попробовать ещё раз, stop – само не пройдёт, secret – нужен пароль или фраза.
 */
export type Problem =
  | { kind: 'network'; message: string }
  | { kind: 'stop'; message: string }
  | { kind: 'secret'; secret: SecretKind; wrong: boolean }
  | { kind: 'key-changed'; expected: string; actual: string };

export class ConnectError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.kind);
  }
}

interface RawError {
  code?: unknown;
  level?: unknown;
  message?: unknown;
}

/** Переводит ошибку сети или ssh2 на человеческий язык. Исходный текст наружу не идёт. */
export function describeError(error: unknown, port: number): Problem {
  const { code, level, message } = (error ?? {}) as RawError;
  switch (code) {
    case 'ECONNREFUSED':
      return { kind: 'network', message: `Сервер не принимает подключения на порту ${port}. Проверьте порт и что SSH на нём запущен.` };
    case 'ETIMEDOUT':
      return { kind: 'network', message: 'Сервер не ответил за 10 секунд. Проверьте адрес, интернет и VPN.' };
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return { kind: 'network', message: 'Адрес не найден. Проверьте, нет ли в нём опечатки, и работает ли интернет.' };
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
    case 'EADDRNOTAVAIL':
      return { kind: 'network', message: 'До сервера нет пути. Проверьте интернет и VPN.' };
  }
  if (level === 'client-authentication') return { kind: 'stop', message: 'Сервер не разрешил вход.' };
  if (level === 'handshake' && typeof message === 'string' && message.includes('no matching')) {
    return { kind: 'stop', message: 'Сервер поддерживает только устаревшее шифрование. Обновите на нём OpenSSH.' };
  }
  return { kind: 'network', message: 'Сервер оборвал соединение. Проверьте, что по этому адресу отвечает SSH.' };
}
