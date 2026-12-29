import { ArrowLeft, ArrowUp, Folder, FolderOpen, FolderSync, FolderTree, LockKeyhole, RefreshCw, Terminal, TriangleAlert, Unplug, Upload, X } from 'lucide-react';
import { type DragEvent, Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Frame, type Place } from '../desk/Frame';
import { Dialog } from '../components/Dialog';
import { SudoDialog } from '../components/SudoDialog';
import { count } from '../lib/format';
import { join, parentOf, parts, shellPath, visible } from '../lib/paths';
import { reportCommand } from '../terminal/folder';
import { AdminLine, RaiseButton } from './Admin';
import { Empty } from './Empty';
import type { Explorer, ExplorerSnapshot } from './explorer';
import { FileList } from './FileList';
import { FileViewer, Slow } from './FileViewer';
import { noteFor } from './notes';
import { Sidebar } from './Sidebar';
import { Transfers } from './Transfers';
import { UploadDialog } from './UploadDialog';

interface Props {
  explorer: Explorer;
  serverName: string;
  online: boolean;
  shell: string | null;
  /** Файлы читаются с правами администратора. */
  elevated: boolean;
  /** Терминал сообщает свою папку. */
  tellsFolder: boolean;
  place: Place;
  onTerminal: (folder: string) => void;
  /** Набрать команду в терминале. Запускает её человек. */
  onSuggest: (command: string) => void;
}

export function ExplorerWindow({ explorer, serverName, online, shell, elevated, tellsFolder, place, onTerminal, onSuggest }: Props) {
  const state = useSyncExternalStore(explorer.subscribe, explorer.getSnapshot);
  const { path, file, canBack, follow, plan, notice, home } = state;
  const [teaching, setTeaching] = useState(false);

  return (
    <Frame place={place} name="Проводник" icon={<FolderTree className="i" aria-hidden="true" />} className="explorer">
      <div className="exp-tools">
        <button type="button" className="icon-btn" title="Назад" aria-label="Назад" disabled={!canBack} onClick={() => explorer.back()}>
          <ArrowLeft className="i" aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn" title="На уровень выше" aria-label="На уровень выше" disabled={!file && parentOf(path) === null} onClick={() => explorer.up()}>
          <ArrowUp className="i" aria-hidden="true" />
        </button>
        <Crumbs explorer={explorer} path={file?.path ?? path} isFile={file !== null} />
        <button type="button" className="icon-btn" title="Прочитать заново" aria-label="Прочитать заново" disabled={!online} onClick={() => explorer.refresh()}>
          <RefreshCw className="i" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-pressed={follow && tellsFolder}
          aria-label="Идти за терминалом"
          title={follow && tellsFolder ? 'Проводник идёт за командой cd. Нажмите, чтобы перестал' : 'Идти за командой cd в терминале'}
          onClick={() => (tellsFolder ? explorer.setFollow(!follow) : setTeaching(true))}
        >
          <FolderSync className="i" aria-hidden="true" />
        </button>
        <button type="button" className="btn small quiet" disabled={!online} onClick={() => onTerminal(path)} aria-label="Терминал здесь" title="Открыть терминал в этой папке">
          <Terminal className="i" aria-hidden="true" />
          <span className="long">Терминал здесь</span>
        </button>
        <button type="button" className="btn small quiet" disabled={!online || home === null} onClick={() => void explorer.pickUpload()} aria-label="Загрузить" title="Загрузить файлы в эту папку">
          <Upload className="i" aria-hidden="true" />
          <span className="long">Загрузить</span>
        </button>
      </div>
      {!online && (
        <p className="stale" role="status">
          <Unplug className="i" aria-hidden="true" />
          Нет связи. Показано то, что было прочитано раньше.
        </p>
      )}
      {elevated && <AdminLine explorer={explorer} />}
      <div className="exp">
        <Sidebar explorer={explorer} state={state} />
        <Main explorer={explorer} state={state} online={online} onTerminal={onTerminal} onSuggest={onSuggest} />
      </div>
      {notice && (
        <p className="stale" role="alert">
          <TriangleAlert className="i" aria-hidden="true" />
          {notice}
          <button type="button" className="icon-btn" aria-label="Закрыть сообщение" onClick={() => explorer.dismissNotice()}>
            <X className="i" aria-hidden="true" />
          </button>
        </p>
      )}
      <Transfers serverId={explorer.serverId} />
      {state.asking && <SudoDialog serverName={serverName} text="Приложение откроет закрытые папки от имени администратора и только для чтения." wrong={state.asking.wrong} busy={state.raising} onSubmit={(password) => void explorer.raise(password)} onCancel={() => explorer.cancelRaise()} />}
      {plan && <UploadDialog plan={plan} serverName={serverName} onConfirm={(replace) => void explorer.confirmUpload(replace)} onCancel={() => explorer.cancelUpload()} />}
      {teaching && (
        <TeachFollow
          shell={shell}
          onSuggest={(command) => {
            /* Закрываясь, окно вернуло бы фокус кнопке, и Enter нажал бы её, а не команду в терминале. */
            flushSync(() => setTeaching(false));
            explorer.setFollow(true);
            onSuggest(command);
          }}
          onCancel={() => setTeaching(false)}
        />
      )}
    </Frame>
  );
}

function Crumbs({ explorer, path, isFile }: { explorer: Explorer; path: string; isFile: boolean }) {
  const names = parts(path);
  const line = useRef<HTMLElement>(null);
  /* В длинном пути важнее конец. */
  useEffect(() => {
    const element = line.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => { element.scrollLeft = element.scrollWidth; });
    element.scrollLeft = element.scrollWidth;
    observer.observe(element);
    return () => observer.disconnect();
  }, [path]);
  return (
    <nav className="crumbs" aria-label="Путь" ref={line}>
      <button type="button" aria-label="Корень диска" onClick={() => explorer.go('/')}>/</button>
      {names.map((name, index) => {
        const target = `/${names.slice(0, index + 1).join('/')}`;
        const last = index === names.length - 1;
        return (
          <Fragment key={target}>
            {index > 0 && <i aria-hidden="true">/</i>}
            {last && isFile ? <span aria-current="page">{visible(name)}</span> : (
              <button type="button" aria-current={last ? 'page' : undefined} onClick={() => explorer.go(target)}>{visible(name)}</button>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

interface MainProps {
  explorer: Explorer;
  state: ExplorerSnapshot;
  online: boolean;
  onTerminal: (folder: string) => void;
  onSuggest: (command: string) => void;
}

function Main({ explorer, state, online, onTerminal, onSuggest }: MainProps) {
  const { path, file, folders, home } = state;
  const [over, setOver] = useState(false);
  const hasFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files');
  const entry = file && (folders.get(parentOf(file.path) ?? '/')?.entries?.find(({ name }) => join(path, name) === file.path) ?? null);

  return (
    <div
      className="main"
      onDragOver={(event) => {
        if (!hasFiles(event) || home === null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = online ? 'copy' : 'none';
        setOver(online);
      }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (online && home !== null) void explorer.dropUpload([...event.dataTransfer.files]);
      }}
    >
      {file ? <FileViewer key={file.path} explorer={explorer} file={file} entry={entry} onSuggest={onSuggest} /> : <Contents explorer={explorer} state={state} online={online} onTerminal={onTerminal} onSuggest={onSuggest} />}
      {over && (
        <div className="drop">
          <Upload className="i" aria-hidden="true" />
          <p>
            Отпустите, чтобы загрузить в <b>{visible(path)}</b>
          </p>
        </div>
      )}
    </div>
  );
}

/** Содержимое папки или объяснение, почему его нет. */
function Contents({ explorer, state, online, onTerminal, onSuggest }: MainProps) {
  const { path, folders, selected, home, problem } = state;
  const folder = folders.get(path);
  if (home === null) {
    if (!problem) return <Slow title="Открываю файлы сервера" />;
    return (
      <Empty icon={TriangleAlert} bad title="Файлы не открылись" text={problem.message}>
        <button type="button" className="btn" onClick={() => void explorer.start()}>
          Повторить
        </button>
      </Empty>
    );
  }
  const name = visible(path);
  if (folder?.problem && !folder.entries) {
    if (folder.problem.code === 'no-access') {
      return (
        <Empty icon={LockKeyhole} title="Нет прав на эту папку" text={`${name} закрыта для вас. Администратор может открыть её здесь для чтения. Или приложение подставит команду в терминал, а запустите её вы сами.`}>
          <RaiseButton explorer={explorer} busy={state.raising} />
          <button type="button" className="btn" onClick={() => onSuggest(`sudo ls -la -- ${shellPath(path)}`)}>
            <Terminal className="i" aria-hidden="true" />
            Подставить команду
          </button>
        </Empty>
      );
    }
    return (
      <Empty icon={TriangleAlert} bad title="Папка не открылась" text={folder.problem.message}>
        <button type="button" className="btn" onClick={() => explorer.reload()}>
          Повторить
        </button>
      </Empty>
    );
  }
  if (!folder?.entries) {
    const got = folder?.loading?.count ?? 0;
    return (
      <Slow title={`Читаю ${name}`}>
        <FolderOpen className="i" aria-hidden="true" />
        <p className="num">{got ? `Уже получено ${count(got, 'имя', 'имени', 'имён')}. ` : ''}Можно открыть другую папку, не дожидаясь конца.</p>
        <div className="acts">
          <button type="button" className="btn" onClick={() => explorer.stop(path)}>
            Остановить
          </button>
        </div>
      </Slow>
    );
  }
  const note = noteFor(path, home);
  if (!folder.entries.length) {
    return (
      <Empty icon={Folder} title="Папка пустая" text="Перетащите сюда файлы с компьютера, чтобы загрузить их на сервер.">
        <button type="button" className="btn" disabled={!online} onClick={() => void explorer.pickUpload()}>
          <Upload className="i" aria-hidden="true" />
          Выбрать файлы
        </button>
      </Empty>
    );
  }
  return (
    <>
      {note && <p className="note">{note}</p>}
      {folder.partial && (
        <p className="note with-act">
          {`Показана только часть: ${count(folder.entries.length, 'строка', 'строки', 'строк')}.`}
          <button type="button" className="reveal" onClick={() => explorer.reload()}>
            Прочитать заново
          </button>
        </p>
      )}
      <FileList key={path} explorer={explorer} path={path} entries={folder.entries} selected={selected} onTerminal={onTerminal} />
    </>
  );
}

/** Оболочка сама не говорит, где она. Предлагаем команду, которая это включает в открытом терминале. */
function TeachFollow({ shell, onSuggest, onCancel }: { shell: string | null; onSuggest: (command: string) => void; onCancel: () => void }) {
  const main = useRef<HTMLButtonElement>(null);
  const command = shell && reportCommand(shell);
  return (
    <Dialog title="Проводник может идти за командой cd" onCancel={onCancel} focus={main}>
      <p>
        {command
          ? 'Терминал пока не сообщает, в какой он папке. Эта команда включит сообщения до закрытия терминала, файлы на сервере она не меняет. Приложение её подставит, а Enter нажмёте вы.'
          : 'Терминал не сообщает, в какой он папке, а для этой оболочки готовой команды нет. Проводник заработает вместе с ней, если она отправляет последовательность OSC 7.'}
      </p>
      {command && <pre className="preview" tabIndex={0}>{command}</pre>}
      <div className="acts">
        {command && (
          <button type="button" ref={main} className="btn primary" onClick={() => onSuggest(command)}>
            Подставить команду
          </button>
        )}
        <button type="button" className="btn" onClick={onCancel}>
          {command ? 'Отменить' : 'Закрыть'}
        </button>
      </div>
    </Dialog>
  );
}
