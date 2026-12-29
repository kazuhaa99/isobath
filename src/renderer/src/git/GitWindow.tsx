import { ArrowDown, ArrowUp, CloudDownload, FolderOpen, GitBranch, LockKeyhole, RefreshCw, Terminal, TriangleAlert, Unplug, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { GitCommit, GitDetails, GitRepo, GitSync } from '../../../shared/git';
import { Confirm } from '../components/Confirm';
import type { Desk } from '../desk/desks';
import { Frame, type Place } from '../desk/Frame';
import { Empty } from '../explorer/Empty';
import { Slow } from '../explorer/FileViewer';
import { count, shortMoment } from '../lib/format';
import { nameOf, shellPath, visible } from '../lib/paths';

const CODES: Record<string, string> = { M: 'изменён', A: 'добавлен', D: 'удалён', R: 'переименован', C: 'скопирован', T: 'другой вид', U: 'конфликт', '?': 'новый' };
export const changeWord = (code: string): string => (code.includes('U') || code === 'AA' || code === 'DD' ? 'конфликт' : (CODES[code.trim()[0] ?? ''] ?? 'изменён'));

/** Коротко о том, что требует внимания. */
export const repoNotes = ({ problem, changed, ahead, behind }: GitRepo): string[] => {
  if (problem) return [problem === 'foreign' ? 'принадлежит другому пользователю' : 'Git не смог его прочитать'];
  const notes = [
    behind ? `${count(behind, 'новый коммит', 'новых коммита', 'новых коммитов')} можно забрать` : '',
    ahead ? `${count(ahead, 'коммит', 'коммита', 'коммитов')} не ${ahead === 1 ? 'отправлен' : 'отправлено'}` : '',
    changed ? count(changed, 'файл изменён', 'файла изменено', 'файлов изменено') : '',
  ].filter(Boolean);
  return notes.length ? notes : ['без изменений'];
};

export function GitWindow({ place, desk, serverId, online }: { place: Place; desk: Desk; serverId: string; online: boolean }) {
  /* undefined – ещё не спрашивали, null – Git не установлен. */
  const [repos, setRepos] = useState<GitRepo[] | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [path, setPath] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setBusy(true);
    const result = await window.isobath.git.list(serverId);
    setBusy(false);
    setProblem(result.ok ? '' : result.error.message);
    if (result.ok) setRepos(result.value);
  }, [serverId]);
  useEffect(() => { if (online) void load(); }, [online, load]);

  const repo = repos?.find((one) => one.path === path) ?? repos?.[0];
  return (
    <Frame place={place} name="Git" icon={<GitBranch className="i" aria-hidden="true" />} className="git">
      {!online && repos && (
        <p className="stale" role="status">
          <Unplug className="i" aria-hidden="true" />
          Нет связи. Показано последнее, что было известно.
        </p>
      )}
      {problem && (
        <p className="stale" role="alert">
          <TriangleAlert className="i" aria-hidden="true" />
          {problem}
          <button type="button" className="icon-btn" aria-label="Закрыть сообщение" onClick={() => setProblem('')}>
            <X className="i" aria-hidden="true" />
          </button>
        </p>
      )}
      {repos === undefined && (busy || !problem ? <Slow title="Ищу репозитории" /> : (
        <Empty icon={TriangleAlert} bad title="Репозитории не прочитаны" text="Повторите, когда сервер ответит.">
          <button type="button" className="btn" disabled={!online} onClick={() => void load()}>Повторить</button>
        </Empty>
      ))}
      {repos === null && <Empty icon={GitBranch} title="Git на сервере не установлен" text="Когда он появится, репозитории будут видны здесь." />}
      {repos?.length === 0 && (
        <Empty icon={GitBranch} title="Репозиториев не нашлось" text="Приложение искало в вашей домашней папке, /home, /var/www, /srv, /opt и /data.">
          <button type="button" className="btn" disabled={!online || busy} onClick={() => void load()}>Поискать снова</button>
        </Empty>
      )}
      {repo && (
        <div className="git-in">
          <nav className="repos" aria-label="Репозитории">
            <div className="repos-bar">
              <span className="muted num">{count(repos?.length ?? 0, 'репозиторий', 'репозитория', 'репозиториев')}</span>
              <span className="grow" />
              <button type="button" className="icon-btn" disabled={!online || busy} title="Прочитать заново" aria-label="Прочитать репозитории заново" onClick={() => void load()}>
                <RefreshCw className="i" aria-hidden="true" />
              </button>
            </div>
            <ul>
              {repos?.map((one) => (
                <li key={one.path}>
                  <button type="button" aria-current={one === repo} title={visible(one.path)} onClick={() => setPath(one.path)}>
                    <b className="ellipsis">{visible(nameOf(one.path))}</b>
                    <span className="mono ellipsis">{one.problem ? '' : visible(one.branch ?? 'без ветки')}</span>
                    <small className="ellipsis">{repoNotes(one).join(', ')}</small>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <Repo key={repo.path} serverId={serverId} repo={repo} online={online} onChanged={load} onFolder={() => desk.openFolder(repo.path)} onTerminal={() => desk.openTerminalAt(repo.path)} onSuggest={(command) => desk.suggest(command)} />
        </div>
      )}
    </Frame>
  );
}

function Repo({ serverId, repo, online, onChanged, onFolder, onTerminal, onSuggest }: { serverId: string; repo: GitRepo; online: boolean; onChanged: () => Promise<void>; onFolder: () => void; onTerminal: () => void; onSuggest: (command: string) => void }) {
  const [details, setDetails] = useState<GitDetails | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<GitSync | null>(null);
  const [asking, setAsking] = useState(false);
  const { path, last, behind, changed } = repo;

  useEffect(() => {
    if (!online || repo.problem) return undefined;
    let gone = false;
    void window.isobath.git.details(serverId, path).then((result) => {
      if (gone) return;
      if (result.ok) setDetails(result.value);
      else setProblem(result.error.message);
    });
    return () => { gone = true; };
  }, [serverId, path, online, repo.problem, last?.hash, behind, changed]);

  const sync = async (what: GitSync): Promise<void> => {
    setAsking(false);
    setBusy(what);
    setProblem('');
    const result = await window.isobath.git.sync(serverId, path, what);
    if (!result.ok) setProblem(result.error.message);
    await onChanged();
    setBusy(null);
  };

  const name = visible(nameOf(path));
  if (repo.problem) {
    return (
      <div className="repo">
        <Empty icon={LockKeyhole} title={repo.problem === 'foreign' ? 'Это репозиторий другого пользователя' : 'Git не смог прочитать этот репозиторий'} text="Приложение подставит в терминал команду, которая покажет его состояние, а запустите её вы сами.">
          <button type="button" className="btn" disabled={!online} onClick={() => onSuggest(repo.problem === 'foreign' ? `sudo git -c safe.directory='*' -C ${shellPath(path)} status` : `git -C ${shellPath(path)} status`)}>
            <Terminal className="i" aria-hidden="true" />
            Подставить команду
          </button>
        </Empty>
      </div>
    );
  }
  return (
    <div className="repo">
      <div className="repo-head">
        <div className="repo-name">
          <h2 className="ellipsis">{name}</h2>
          <span className="mono muted ellipsis" title={visible(path)}>{visible(repo.remote ?? path)}</span>
        </div>
        <button type="button" className="icon-btn" title="Открыть папку" aria-label="Открыть папку репозитория" onClick={onFolder}>
          <FolderOpen className="i" aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn" disabled={!online} title="Терминал в этой папке" aria-label="Терминал в папке репозитория" onClick={onTerminal}>
          <Terminal className="i" aria-hidden="true" />
        </button>
        <button type="button" className="btn small" disabled={!online || busy !== null || !repo.remote} onClick={() => void sync('fetch')}>
          <CloudDownload className="i" aria-hidden="true" />
          {busy === 'fetch' ? 'Проверяю' : 'Проверить новое'}
        </button>
        {behind > 0 && (
          <button type="button" className="btn small primary" disabled={!online || busy !== null} onClick={() => setAsking(true)}>
            <ArrowDown className="i" aria-hidden="true" />
            {busy === 'pull' ? 'Обновляю' : 'Обновить'}
          </button>
        )}
      </div>
      {problem && (
        <p className="stale" role="alert">
          <TriangleAlert className="i" aria-hidden="true" />
          {problem}
        </p>
      )}
      <div className="repo-body" tabIndex={0} role="group" aria-label={`Состояние ${name}`}>
        <p className="repo-state">
          <span className="branch mono"><GitBranch className="i" aria-hidden="true" />{visible(repo.branch ?? 'без ветки')}</span>
          {repo.behind > 0 && <span className="num"><ArrowDown className="i" aria-hidden="true" />{repo.behind}</span>}
          {repo.ahead > 0 && <span className="num"><ArrowUp className="i" aria-hidden="true" />{repo.ahead}</span>}
          <span className="muted">{repoNotes(repo).join(', ')}</span>
        </p>
        {details && details.changes.length > 0 && (
          <section>
            <h3>Изменено на сервере</h3>
            <ul className="changes">
              {details.changes.map(({ code, path: file }) => <li key={code + file}><span className="muted">{changeWord(code)}</span><span className="mono ellipsis">{visible(file)}</span></li>)}
            </ul>
          </section>
        )}
        <section>
          <h3>Последние коммиты</h3>
          {details ? <Commits list={details.commits} /> : <p className="muted">{problem ? 'Не прочитаны' : 'Читаю историю'}</p>}
        </section>
      </div>
      {asking && (
        <Confirm title={`Обновить ${name}?`} text={`Git заберёт ${count(behind, 'новый коммит', 'новых коммита', 'новых коммитов')} командой git pull --ff-only. Файлы на сервере сменятся сразу. Если они изменены вручную и мешают, Git остановится и ничего не затрёт.`} action="Обновить" onConfirm={() => void sync('pull')} onCancel={() => setAsking(false)} />
      )}
    </div>
  );
}

function Commits({ list }: { list: GitCommit[] }) {
  if (!list.length) return <p className="muted">Коммитов ещё нет</p>;
  return (
    <ol className="commits">
      {list.map(({ hash, at, author, subject, refs }) => (
        <li key={hash}>
          <span className="subject">
            {refs.map((ref) => <span key={ref} className="ref mono">{visible(ref.replace(/^HEAD -> /, '').replace(/^tag: /, ''))}</span>)}
            {visible(subject)}
          </span>
          <small className="muted num">{`${visible(author)}, ${shortMoment(at)}`}</small>
          <small className="mono muted">{hash}</small>
        </li>
      ))}
    </ol>
  );
}
