import { FolderTree, Maximize2, Minimize2, Minus, Terminal } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ServerView } from '../../../shared/servers';
import { Countdown } from '../components/Countdown';
import { SeaMap } from '../components/SeaMap';
import { ExplorerWindow } from '../explorer/ExplorerWindow';
import { TerminalWindow } from '../terminal/TerminalWindow';
import { type Desk, type DeskWindow, deskOf, findDesk } from './desks';
import { playOpening, useFirstEntrance } from './opening';
import { ServerPanel } from './ServerPanel';

export function ServerDesk({ server, onEdit }: { server: ServerView; onEdit: () => void }) {
  const place = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLElement>(null);
  const { state } = server;

  /* До playOpening: раскрытие из списка должно остаться. */
  useFirstEntrance(place, server.id);

  /* Предупреждение о ключе можно убрать со стола и вернуть кнопкой на нижней панели. */
  const keyChanged = state.kind === 'key-changed';
  const [aside, setAside] = useState(false);
  useEffect(() => { if (!keyChanged) setAside(false); }, [keyChanged]);

  useLayoutEffect(() => {
    const sea = area.current?.querySelector<HTMLElement>('.sea');
    if (sea) playOpening(sea);
  }, []);

  /* Окна появляются с первой связью и остаются, даже если она пропадёт: в них прочитанное и история вывода. */
  const desk = state.kind === 'online' ? deskOf(server.id) : (findDesk(server.id) ?? null);
  const needsPerson = state.kind !== 'online' && !(keyChanged && aside) && !(desk && (state.kind === 'offline' || state.kind === 'connecting'));
  const panel = <ServerPanel server={server} onEdit={onEdit} onClose={() => setAside(true)} />;

  return (
    <div className="place" ref={place}>
      <main className="desk" ref={area}>
        <SeaMap seed={server.fingerprint ?? server.id} />
        {desk && <Windows desk={desk} server={server} />}
        {needsPerson && (desk ? <div className="over">{panel}</div> : panel)}
      </main>
      <Dock server={server} desk={desk} onCompare={keyChanged && aside ? () => setAside(false) : null} />
    </div>
  );
}

const NAMES: Record<DeskWindow, string> = { explorer: 'Проводник', terminal: 'PowerShell' };

function Windows({ desk, server }: { desk: Desk; server: ServerView }) {
  const { tabs, active, shown, large, front } = useSyncExternalStore(desk.subscribe, desk.getSnapshot);
  const session = tabs.find(({ key }) => key === active)?.session;
  const tellsFolder = useSyncExternalStore(session?.subscribe ?? desk.subscribe, () => session?.getSnapshot().tellsFolder ?? false);
  const { facts, name, state } = server;
  const onDesk = (window: DeskWindow): boolean => shown[window] && (large === null || large === window);
  const both = onDesk('explorer') && onDesk('terminal');

  const controls = (window: DeskWindow): ReactNode => {
    const wide = large === window;
    return (
      <>
        <button type="button" className="icon-btn" title="Свернуть" aria-label={`Свернуть: ${NAMES[window]}`} onClick={() => desk.hide(window)}>
          <Minus className="i" aria-hidden="true" />
        </button>
        {(both || wide) && (
          <button type="button" className="icon-btn" title={wide ? 'Вернуть размер' : 'Во весь стол'} aria-label={`${wide ? 'Вернуть размер' : 'Во весь стол'}: ${NAMES[window]}`} onClick={() => desk.resize(window)}>
            {wide ? <Minimize2 className="i" aria-hidden="true" /> : <Maximize2 className="i" aria-hidden="true" />}
          </button>
        )}
      </>
    );
  };
  const look = (window: DeskWindow): string => (front === window || !both ? ' active' : '');

  return (
    <>
      {onDesk('explorer') && (
        <ExplorerWindow
          explorer={desk.explorer}
          serverName={name}
          online={state.kind === 'online'}
          shell={facts?.shell ?? null}
          tellsFolder={tellsFolder}
          className={look('explorer')}
          controls={controls('explorer')}
          onTerminal={(folder) => desk.openTerminalAt(folder)}
          onSuggest={(command) => desk.suggest(command)}
          onFocus={() => desk.focus('explorer')}
        />
      )}
      {onDesk('terminal') && (
        <TerminalWindow
          tabs={tabs.map(({ key, kind, label, session: own }) => ({
            key,
            label: label ?? (kind === 'pwsh' ? 'PowerShell на сервере' : kind === 'local' ? 'Этот компьютер' : name),
            session: own,
            title: own.place.kind === 'server' ? (own.place.folder ?? undefined) : undefined,
            onClose: kind === 'folder' ? () => desk.closeTab(key) : undefined,
          }))}
          active={active}
          onSelect={(key) => desk.select(key)}
          serverName={name}
          className={look('terminal')}
          controls={controls('terminal')}
          onFocus={() => desk.focus('terminal')}
          offer={
            facts?.pwsh && active === 'shell' && !tabs.some(({ key }) => key === 'pwsh') ? (
              <button type="button" onClick={() => desk.openPwsh()}>
                Открыть PowerShell
              </button>
            ) : null
          }
        />
      )}
    </>
  );
}

function Dock({ server, desk, onCompare }: { server: ServerView; desk: Desk | null; onCompare: (() => void) | null }) {
  const { state } = server;
  const lost = (state.kind === 'offline' && state.dropped) || state.kind === 'key-changed';
  return (
    <footer className={`dock${lost ? ' lost' : ''}`}>
      <div className="who">
        <span className="thumb">
          <SeaMap seed={server.fingerprint ?? server.id} small className="" />
        </span>
        <div>
          <strong className="ellipsis">{server.name}</strong>
          <span className="state num" role="status">
            <i className={`st${state.kind === 'online' ? '' : lost ? ' lost' : ' off'}`} />
            {describe(server)}
          </span>
        </div>
      </div>
      {desk && <Berths desk={desk} />}
      <div className="end">
        {state.kind === 'offline' && (
          <button type="button" className="btn small" disabled={state.nextAttemptAt === null} onClick={() => void window.isobath.servers.connect(server.id)}>
            Подключиться сейчас
          </button>
        )}
        {onCompare && (
          <button type="button" className="btn small" onClick={onCompare}>
            Сравнить ключи
          </button>
        )}
      </div>
    </footer>
  );
}

const ICONS = { explorer: FolderTree, terminal: Terminal };

/** Место каждого окна на нижней панели. Черта показывает, что окно стоит на столе. */
function Berths({ desk }: { desk: Desk }) {
  const { shown, front } = useSyncExternalStore(desk.subscribe, desk.getSnapshot);
  return (
    <div className="berths" role="group" aria-label="Окна">
      {(['explorer', 'terminal'] as const).map((window) => {
        const Icon = ICONS[window];
        return (
          <button key={window} type="button" className={`berth${shown[window] && front === window ? ' front' : ''}`} aria-pressed={shown[window]} onClick={() => desk.press(window)}>
            <Icon className="i" aria-hidden="true" />
            {NAMES[window]}
          </button>
        );
      })}
    </div>
  );
}

function describe({ state }: ServerView): ReactNode {
  switch (state.kind) {
    case 'online':
      return `На связи, ответ за ${state.ms} мс`;
    case 'connecting':
      return 'Подключаюсь';
    case 'offline':
      if (state.nextAttemptAt === null) return `${state.dropped ? 'Нет связи' : 'Не в сети'}, пробую подключиться`;
      return (
        <>
          {state.dropped ? 'Нет связи' : 'Не в сети'}, повтор через <Countdown until={state.nextAttemptAt} />
        </>
      );
    case 'needs-secret':
      return state.secret === 'password' ? 'Нужен пароль' : 'Нужна парольная фраза';
    case 'key-changed':
      return 'Ключ сервера изменился';
    case 'failed':
      return 'Вход не выполнен';
    case 'idle':
      return 'Не подключён';
  }
}
