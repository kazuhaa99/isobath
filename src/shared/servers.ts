/** Серверы глазами окна. Паролей и содержимого ключей здесь нет и быть не может. */

export type AuthMethod = 'key' | 'agent' | 'password';

export interface ServerDraft {
  name: string;
  group: string;
  host: string;
  port: number;
  user: string;
  auth: AuthMethod;
  /** Путь к файлу ключа. Сам ключ приложение не копирует. */
  keyPath: string | null;
}

export type SecretKind = 'password' | 'passphrase';

export type ServerState =
  | { kind: 'idle' }
  | { kind: 'connecting' }
  | { kind: 'online'; ms: number }
  /** Нет связи. nextAttemptAt пуст, пока идёт сама попытка. */
  | { kind: 'offline'; message: string; since: number; dropped: boolean; nextAttemptAt: number | null }
  | { kind: 'needs-secret'; secret: SecretKind; wrong: boolean }
  /** Само не пройдёт: нужен человек. */
  | { kind: 'failed'; message: string }
  | { kind: 'key-changed'; expected: string; actual: string };

export type DiskCategory = 'system' | 'docker' | 'data' | 'logs' | 'home';

export interface ServerStats {
  at: number;
  /** Доля от 0 до 1. Пусто, пока нет двух замеров подряд. */
  cpu: number | null;
  memory: { used: number; total: number } | null;
  /** Байты на корневом диске. */
  disk: { used: number; total: number; free: number } | null;
}

export interface Gpu {
  name: string;
  /** Доля от 0 до 1. Здесь и ниже пусто – карта этого не сообщает. */
  load: number | null;
  /** Своя память карты, байты. */
  memory: { used: number; total: number } | null;
  /** Градусы Цельсия. */
  heat: number | null;
}

/** Размеры папок по видам, байты. Папки без доступа сюда не входят. */
export interface DiskParts {
  at: number;
  parts: Partial<Record<DiskCategory, number>>;
}

export type AdminLevel = 'root' | 'sudo' | 'none';

export interface ServerFacts {
  os: string;
  shell: string;
  admin: AdminLevel;
  /** На сервере установлен PowerShell. */
  pwsh: boolean;
  cores: number | null;
  /** zone – сдвиг пояса в минутах, skew – насколько часы сервера спешат, миллисекунды. */
  clock: { zone: number; skew: number } | null;
}

export interface ServerView extends ServerDraft {
  id: string;
  /** Отпечаток подтверждённого ключа, SHA256 без приставки. Из него рисуется карта глубин. */
  fingerprint: string | null;
  state: ServerState;
  facts: ServerFacts | null;
  stats: ServerStats | null;
  parts: DiskParts | null;
  /** Видеокарты NVIDIA и AMD. Пусто, если их нет или ответа ещё не было. */
  gpus: Gpu[];
  /** Файлы сейчас читаются с правами администратора. */
  elevated: boolean;
}

export interface ImportCandidate {
  name: string;
  host: string;
  port: number;
  user: string;
  keyPath: string | null;
  /** Почему этот сервер пока нельзя добавить. */
  blocked: string | null;
}

export interface CheckState {
  reach: { status: 'busy' } | { status: 'ok'; ms: number; software: string } | { status: 'fail'; message: string };
  key:
    | { status: 'wait' }
    | { status: 'ask'; type: string; fingerprint: string }
    | { status: 'ok'; fingerprint: string }
    | { status: 'changed'; expected: string; actual: string };
  login:
    | { status: 'wait' }
    | { status: 'busy' }
    | { status: 'ask'; secret: SecretKind; wrong: boolean }
    | { status: 'ok' }
    | { status: 'fail'; message: string };
  admin: { status: 'wait' } | { status: 'busy' } | { status: 'ok'; level: AdminLevel };
}
