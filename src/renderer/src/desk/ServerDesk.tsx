import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ServerView } from '../../../shared/servers';
import { Countdown } from '../components/Countdown';
import { SeaMap } from '../components/SeaMap';
import { TerminalWindow } from '../terminal/TerminalWindow';
import { type DeskTab, deskOf } from './desks';
import { playOpening, useFirstEntrance } from './opening';
import { ServerPanel } from './ServerPanel';

const LABELS: Record<Exclude<DeskTab, 'shell'>, string> = { pwsh: 'PowerShell на сервере', local: 'Этот компьютер' };

export function ServerDesk({ server, onEdit }: { server: ServerView; onEdit: () => void }) {
  const desk = deskOf(server.id);
  const [tab, setTab] = useState<DeskTab>('shell');
  const [pwshOpen, setPwshOpen] = useState(() => desk.has('pwsh'));
  const place = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLElement>(null);
  const { state, facts } = server;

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

  /* Окно терминала появляется с первой связью и остаётся, даже если она пропадёт: в нём история вывода. */
  const ready = state.kind === 'online' || desk.has('shell');
  const tabs = ready
    ? (['shell', ...(pwshOpen ? (['pwsh'] as const) : []), 'local'] as const).map((key) => ({ key, label: key === 'shell' ? server.name : LABELS[key], session: desk.session(key) }))
    : [];
  const needsPerson = state.kind !== 'online' && !(keyChanged && aside) && !(ready && (state.kind === 'offline' || state.kind === 'connecting'));

  return (
    <div className="place" ref={place}>
      <main className="desk" ref={area}>
        <SeaMap seed={server.fingerprint ?? server.id} />
        {ready && (
          <TerminalWindow
            tabs={tabs}
            active={tab}
            onSelect={(key) => setTab(key as DeskTab)}
            serverName={server.name}
            offer={
              facts?.pwsh && !pwshOpen && tab === 'shell' ? (
                <button type="button" onClick={() => { setPwshOpen(true); setTab('pwsh'); }}>
                  Открыть PowerShell
                </button>
              ) : null
            }
          />
        )}
        {needsPerson && (ready ? <div className="over"><ServerPanel server={server} onEdit={onEdit} onClose={() => setAside(true)} /></div> : <ServerPanel server={server} onEdit={onEdit} onClose={() => setAside(true)} />)}
      </main>
      <Dock server={server} onCompare={keyChanged && aside ? () => setAside(false) : null} />
    </div>
  );
}

function Dock({ server, onCompare }: { server: ServerView; onCompare: (() => void) | null }) {
  const { state } = server;
  const lost = (state.kind === 'offline' && state.dropped) || state.kind === 'key-changed';
  return (
    <footer className={`dock${lost ? ' lost' : ''}`}>
      <span className="thumb">
        <SeaMap seed={server.fingerprint ?? server.id} small className="" />
      </span>
      <div>
        <strong>{server.name}</strong>
        <span className="state num" role="status">
          <i className={`st${state.kind === 'online' ? '' : lost ? ' lost' : ' off'}`} />
          {describe(server)}
        </span>
      </div>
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
    </footer>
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
