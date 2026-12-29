/** Контейнеры Docker глазами окна. Имена и образы пришли с сервера, доверять им нельзя. */

export type ContainerState = 'running' | 'exited' | 'restarting' | 'paused' | 'created' | 'dead' | 'removing' | 'unknown';

export interface Container {
  id: string;
  name: string;
  image: string;
  state: ContainerState;
  /** Проверка здоровья, если она настроена в образе. */
  health: 'healthy' | 'unhealthy' | 'starting' | null;
  /** С каким кодом завершился. */
  exitCode: number | null;
  /** Слова Docker о времени, например «3 hours». */
  since: string;
  /** Порты, открытые наружу, например «80 → 8080». */
  ports: string[];
  /** Проект docker compose. */
  project: string | null;
  /** Доля одного ядра, поэтому бывает больше единицы. */
  cpu: number | null;
  memory: number | null;
}

export type ContainersView =
  | { kind: 'list'; list: Container[]; sudo: boolean }
  /** Docker не установлен. */
  | { kind: 'none' }
  /** Пользователь не в группе docker. */
  | { kind: 'denied' }
  | { kind: 'down'; message: string };

export type ContainerAction = 'start' | 'stop' | 'restart';
