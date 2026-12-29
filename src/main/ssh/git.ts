import type { GitCommit, GitDetails, GitRepo, GitSync } from '../../shared/git';
import type { SftpLink } from '../files/sftp';
import { UserError } from '../ipc/router';
import { decodeInto, viaSh } from './quote';
import { runCommand } from './remote';

/*
 * Смотрим только обычные места и не заходим в скрытые папки и node_modules. Блокировок в чужой работе не создаём,
 * а программу слежения за файлами, которую мог назначить репозиторий, не запускаем.
 */
const GIT = 'export LC_ALL=C GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0; g() { git -c core.fsmonitor=false -c core.quotePath=false -C "$d" "$@"; }';
const LIST = `
: isobath git
${GIT}
command -v git >/dev/null 2>&1 || { echo none; exit 0; }
limit=; command -v timeout >/dev/null 2>&1 && limit="timeout 20"
$limit find "$HOME" /home /var/www /srv /opt /data -maxdepth 5 \\( -name node_modules -o -name vendor -o -name '.?*' ! -name .git \\) -prune -o -type d -name .git -print -prune 2>/dev/null | sort -u | head -n 60 | while IFS= read -r p; do
  d=\${p%/.git}
  printf 'repo\\t%s\\n' "$d"
  if s=$(g status --porcelain=v2 --branch --ignore-submodules=dirty 2>&1); then
    printf '%s\\n' "$s" | grep '^# branch'
    printf 'changed\\t%s\\n' "$(printf '%s\\n' "$s" | grep -vc '^#')"
    g log -1 --format='last%x09%h%x09%ct%x09%an%x09%x09%s' 2>/dev/null
    printf 'remote\\t%s\\n' "$(g config --get remote.origin.url)"
  else
    printf 'bad\\t%s\\n' "$(printf '%s' "$s" | head -n1)"
  fi
done
exit 0`;

/** В адресе бывает токен: https://имя:токен@github.com/… На экран он попасть не должен. */
export const withoutSecrets = (text: string): string => text.replace(/(\w+:\/\/)[^/\s@]+@/g, '$1');

const commitOf = ([hash = '', at = '', author = '', refs = '', ...subject]: string[]): GitCommit => ({
  hash, at: Number(at) * 1000 || 0, author, subject: subject.join('\t'), refs: refs.split(', ').filter((ref) => ref && !ref.endsWith('/HEAD')),
});

export function parseRepos(text: string): GitRepo[] {
  const repos: GitRepo[] = [];
  for (const line of text.split('\n')) {
    const tab = line.indexOf('\t');
    const [key, value] = tab < 0 ? [line, ''] : [line.slice(0, tab), line.slice(tab + 1)];
    if (key === 'repo') {
      if (value.startsWith('/')) repos.push({ path: value, branch: null, upstream: null, ahead: 0, behind: 0, changed: 0, last: null, remote: null, problem: null });
      continue;
    }
    const repo = repos.at(-1);
    if (!repo) continue;
    const head = /^# branch\.(head|upstream|ab) (.*)$/.exec(line);
    if (head?.[1] === 'head') repo.branch = head[2] === '(detached)' ? null : (head[2] ?? null);
    else if (head?.[1] === 'upstream') repo.upstream = head[2] ?? null;
    else if (head?.[1] === 'ab') [repo.ahead, repo.behind] = (/^\+(\d+) -(\d+)$/.exec(head[2] ?? '') ?? []).slice(1).map(Number).concat(0, 0) as [number, number];
    else if (key === 'changed') repo.changed = Number(value) || 0;
    else if (key === 'last') repo.last = commitOf(value.split('\t'));
    else if (key === 'remote') repo.remote = withoutSecrets(value) || null;
    else if (key === 'bad') repo.problem = /dubious ownership|permission denied/i.test(value) ? 'foreign' : 'broken';
  }
  return repos.map((repo) => ({ ...repo, ahead: repo.ahead || 0, behind: repo.behind || 0 }));
}

export function parseDetails(text: string): GitDetails {
  const [log = '', status = ''] = text.split('\n\0\n');
  return {
    commits: log.split('\n').filter(Boolean).map((line) => commitOf(line.split('\t'))),
    changes: status.split('\n').flatMap((line) => (/^[ MTADRCU?!]{2} ./.test(line) ? [{ code: line.slice(0, 2), path: line.slice(3) }] : [])),
  };
}

export function explainGit(said: string): string {
  if (/not possible to fast-forward|divergent branches/i.test(said)) return 'Ветки разошлись: на сервере есть свои коммиты. Объедините их в терминале.';
  if (/local changes|would be overwritten/i.test(said)) return 'На сервере изменены те же файлы. Обновление их затёрло бы, поэтому Git остановился.';
  if (/no tracking information|no remote repository|no upstream/i.test(said)) return 'У этой ветки нет удалённой, обновлять её неоткуда.';
  if (/permission denied \(|could not read username|authentication failed|terminal prompts disabled|host key verification/i.test(said)) return 'Серверу не удалось войти в удалённый репозиторий: нужен ключ или токен. Настройте вход в терминале.';
  if (/could not resolve host|connection (timed out|refused)|unable to access/i.test(said)) return 'Удалённый репозиторий не отвечает серверу.';
  const line = said.split('\n').find((one) => /^(fatal|error):/.test(one)) ?? said.split('\n')[0] ?? '';
  return `Git отказал: ${withoutSecrets(line).slice(0, 300) || 'без объяснения'}`;
}

const failed = (message: string): UserError => new UserError({ code: 'unknown', message });

/** Репозитории одного сервера. Команды идут только в папки, которые нашёл сам поиск. */
export class GitRepos {
  private known = new Set<string>();

  constructor(private readonly link: SftpLink) {}

  /** null – Git на сервере не установлен. */
  async list(): Promise<GitRepo[] | null> {
    const { code, out } = await runCommand(this.link.connection, viaSh(LIST), { timeout: 60_000, limit: 1024 * 1024 });
    if (code === null) throw failed('Поиск репозиториев занял слишком много времени.');
    if (out.trim() === 'none') return null;
    const repos = parseRepos(out);
    this.known = new Set(repos.map(({ path }) => path));
    return repos;
  }

  async details(path: string): Promise<GitDetails> {
    const { code, out } = await this.run(path, `g log -n 40 --format='%h%x09%ct%x09%an%x09%D%x09%s' 2>/dev/null; printf '\\n\\0\\n'; g status --porcelain --ignore-submodules=dirty 2>/dev/null | head -n 200`, 20_000);
    if (code === null) throw failed('Git не ответил вовремя. Повторите.');
    return parseDetails(out);
  }

  /** pull только вперёд: сам ничего не сливает и правок на сервере не трогает. */
  async sync(path: string, what: GitSync): Promise<void> {
    const { code, out } = await this.run(path, what === 'fetch' ? 'g fetch 2>&1 </dev/null' : 'g pull --ff-only 2>&1 </dev/null', 120_000);
    if (code !== 0) throw failed(code === null ? 'Git не ответил вовремя. Посмотрите состояние репозитория.' : explainGit(out.trim()));
  }

  private run(path: string, script: string, timeout: number): Promise<{ code: number | null; out: string }> {
    if (!this.known.has(path)) throw new UserError({ code: 'not-found', message: 'Этого репозитория в списке уже нет. Обновите список.' });
    return runCommand(this.link.connection, viaSh(`${GIT}; ${decodeInto('d', path)}; ${script}`), { timeout, limit: 1024 * 1024 });
  }
}
