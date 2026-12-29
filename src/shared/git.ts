/** Репозитории Git глазами окна. */

export interface GitRepo {
  path: string;
  /** Пусто, если HEAD не на ветке. */
  branch: string | null;
  upstream: string | null;
  /** Коммиты, которых нет на удалённом сервере, и наоборот. */
  ahead: number;
  behind: number;
  changed: number;
  last: GitCommit | null;
  /** Адрес без имени и токена. */
  remote: string | null;
  problem: 'foreign' | 'broken' | null;
}

export interface GitCommit {
  hash: string;
  at: number;
  author: string;
  subject: string;
  refs: string[];
}

export interface GitDetails {
  commits: GitCommit[];
  /** Две буквы состояния и путь, как в git status --short. */
  changes: { code: string; path: string }[];
}

export type GitSync = 'fetch' | 'pull';
