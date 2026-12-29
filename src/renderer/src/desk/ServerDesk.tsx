import { Activity, Container, FolderTree, GitBranch, LayoutDashboard, LayoutGrid, Terminal } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ServerView } from '../../../shared/servers';
import { Countdown } from '../components/Countdown';
import { SeaMap } from '../components/SeaMap';
import { ContainersWindow } from '../containers/ContainersWindow';
import { DiskWindow } from '../disk/DiskWindow';
import { ExplorerWindow } from '../explorer/ExplorerWindow';
import { GitWindow } from '../git/GitWindow';
import { between, play } from '../lib/motion';
import { LoadWindow } from '../load/LoadWindow';
import { TerminalWindow } from '../terminal/TerminalWindow';
import { type Desk, deskOf, findDesk, frontOf } from './desks';
import type { Place } from './Frame';
import { TERMINAL_NAME } from '../lib/platform';
import { type DeskWindow, type Placed, rectOf, type Size, WINDOWS } from './layout';
import { playOpening, useFirstEntrance } from './opening';
import { ServerPanel } from './ServerPanel';

/** onLeave: закрыть предупреждение о ключе и вернуться к списку. При следующем открытии сервера оно появится снова. */
export function ServerDesk({ server, onEdit, onLeave }: { server: ServerView; onEdit: () => void; onLeave: () => void }) {
  const place = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLElement>(null);
  const { state } = server;

  /* До playOpening: раскрытие из списка должно остаться. */
  useFirstEntrance(place, server.id);

  useLayoutEffect(() => {
    const sea = area.current?.querySelector<HTMLElement>('.sea');
    if (sea) playOpening(sea);
  }, []);

  /* Окна появляются с первой связью и остаются, даже если она пропадёт: в них прочитанное и история вывода. */
  const desk = state.kind === 'online' ? deskOf(server.id) : (findDesk(server.id) ?? null);
  const needsPerson = state.kind !== 'online' && !(desk && (state.kind === 'offline' || state.kind === 'connecting'));
  const panel = <ServerPanel server={server} onEdit={onEdit} onClose={onLeave} />;

  return (
    <div className="place" ref={place}>
      <main className={`desk${desk ? ' free' : ''}`} ref={area}>
        <SeaMap seed={server.fingerprint ?? server.id} live />
        {desk && <Windows desk={desk} server={server} />}
        {needsPerson && (desk ? <div className="over">{panel}</div> : panel)}
      </main>
      <Dock server={server} desk={desk} />
    </div>
  );
}

const NAMES: Record<DeskWindow, string> = { explorer: 'Проводник', terminal: TERMINAL_NAME, load: 'Нагрузка', disk: 'Карта диска', containers: 'Контейнеры', git: 'Git' };
/* 5 раскладывает окна с первой версии, поэтому новые окна идут дальше. */
const KEYS: Record<DeskWindow, number> = { explorer: 1, terminal: 2, load: 3, disk: 4, containers: 6, git: 7 };
const TIDY = 5;
const ICONS = { explorer: FolderTree, terminal: Terminal, load: Activity, disk: LayoutDashboard, containers: Container, git: GitBranch };

function Windows({ desk, server }: { desk: Desk; server: ServerView }) {
  const area = useRef<HTMLDivElement>(null);
  const { layout, arranged } = useSyncExternalStore(desk.subscribe, desk.getSnapshot);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return undefined;
    const measure = (): void => setSize((now) => (now?.w === element.clientWidth && now.h === element.clientHeight ? now : { w: element.clientWidth, h: element.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* Ctrl+Shift, а не Ctrl: просто Ctrl с цифрой нужен программам в терминале. */
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || document.querySelector('dialog[open]')) return;
      const key = Number(/^Digit([1-7])$/.exec(event.code)?.[1]);
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      const window = WINDOWS.find((one) => KEYS[one] === key);
      if (window) desk.press(window);
      else desk.tidy();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [desk]);

  const slots = size && WINDOWS.map((window) => (
    <Slot
      key={window}
      placed={layout.windows[window]}
      jump={`${arranged} ${layout.large === window}`}
      place={{ desk, window, area: size, rect: rectOf(layout, window, size), large: layout.large === window, front: frontOf(layout) === window, level: layout.order.indexOf(window) + 1 }}
      render={(place) => <Content place={place} desk={desk} server={server} />}
    />
  ));
  return <div className="windows" ref={area}>{slots}</div>;
}

/** Окно выходит из своей кнопки на нижней панели и сворачивается в неё. */
function Slot({ placed: { shown }, jump, place, render }: { placed: Placed; jump: string; place: Omit<Place, 'element'>; render: (place: Place) => ReactNode }) {
  const element = useRef<HTMLElement>(null);
  const [present, setPresent] = useState(shown === 'open');
  const was = useRef<{ shown: string | null; jump: string; box: DOMRect | null }>({ shown: null, jump, box: null });
  if (shown === 'open' && !present) setPresent(true);

  useLayoutEffect(() => {
    const node = element.current;
    const before = was.current;
    was.current = { shown, jump, box: before.box };
    if (!node) return undefined;
    const berth = document.getElementById(`berth-${place.window}`)?.getBoundingClientRect();
    if (shown !== 'open') {
      const box = node.getBoundingClientRect();
      const end = shown === 'min' && berth ? between(berth, box) : 'scale(.97)';
      const leaving = play(node, [{ transform: 'none', opacity: 1 }, { opacity: shown === 'min' ? 1 : 0, offset: 0.5 }, { transform: end, opacity: 0 }], shown === 'min' ? 'base' : 'fast', { fill: 'forwards' });
      if (!leaving) return void setPresent(false);
      leaving.onfinish = () => setPresent(false);
      return () => leaving.cancel();
    }
    if (before.shown === null) play(node, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 'enter', { fill: 'backwards', delay: WINDOWS.indexOf(place.window) * 30 });
    else if (before.shown !== 'open' && berth) play(node, [{ transform: between(berth, node.getBoundingClientRect()), opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], 'slow');
    else if (before.jump !== jump && before.box) {
      const now = node.getBoundingClientRect();
      if (now.x !== before.box.x || now.y !== before.box.y || now.width !== before.box.width || now.height !== before.box.height) play(node, [{ transform: between(before.box, now) }, { transform: 'none' }], 'slow');
    }
    return undefined;
  }, [shown, jump, present, place.window]);

  /* Запоминаем место после каждой отрисовки, чтобы знать, откуда ехать в следующий раз. */
  useLayoutEffect(() => {
    if (element.current && shown === 'open') was.current.box = new DOMRect((element.current.offsetParent?.getBoundingClientRect().x ?? 0) + place.rect.x, (element.current.offsetParent?.getBoundingClientRect().y ?? 0) + place.rect.y, place.rect.w, place.rect.h);
  });

  return present ? render({ ...place, element }) : null;
}

function Content({ place, desk, server }: { place: Place; desk: Desk; server: ServerView }) {
  const { tabs, active } = useSyncExternalStore(desk.subscribe, desk.getSnapshot);
  const session = tabs.find(({ key }) => key === active)?.session;
  const tellsFolder = useSyncExternalStore(session?.subscribe ?? desk.subscribe, () => session?.getSnapshot().tellsFolder ?? false);
  const { facts, name, state } = server;
  const online = state.kind === 'online';

  switch (place.window) {
    case 'explorer':
      return (
        <ExplorerWindow
          place={place}
          explorer={desk.explorer}
          serverName={name}
          online={online}
          shell={facts?.shell ?? null}
          elevated={server.elevated}
          tellsFolder={tellsFolder}
          onTerminal={(folder) => desk.openTerminalAt(folder)}
          onSuggest={(command) => desk.suggest(command)}
        />
      );
    case 'load':
      return <LoadWindow place={place} server={server} />;
    case 'disk':
      return <DiskWindow place={place} desk={desk} online={online} />;
    case 'containers':
      return <ContainersWindow place={place} desk={desk} serverId={server.id} serverName={name} online={online} />;
    case 'git':
      return <GitWindow place={place} desk={desk} serverId={server.id} online={online} />;
    case 'terminal':
      return (
        <TerminalWindow
          place={place}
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
          offer={
            facts?.pwsh && active === 'shell' && !tabs.some(({ key }) => key === 'pwsh') ? (
              <button type="button" onClick={() => desk.openPwsh()}>
                Открыть PowerShell
              </button>
            ) : null
          }
        />
      );
  }
}

function Dock({ server, desk }: { server: ServerView; desk: Desk | null }) {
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
        {state.kind === 'online' && server.facts?.clock && <ServerClock clock={server.facts.clock} />}
        {state.kind === 'offline' && (
          <button type="button" className="btn small" disabled={state.nextAttemptAt === null} onClick={() => void window.isobath.servers.connect(server.id)}>
            Подключиться сейчас
          </button>
        )}
        {desk && state.kind === 'online' && (
          <button type="button" className="btn small" aria-label="Разложить окна" title={`Разложить окна, Ctrl+Shift+${TIDY}`} onClick={() => desk.tidy()}>
            <LayoutGrid className="i" aria-hidden="true" />
            <span className="long">Разложить окна</span>
          </button>
        )}
      </div>
    </footer>
  );
}

/** Место каждого окна на нижней панели. Длинная черта – окно на столе, короткая – свёрнуто. */
function Berths({ desk }: { desk: Desk }) {
  const { layout } = useSyncExternalStore(desk.subscribe, desk.getSnapshot);
  const front = frontOf(layout);
  return (
    <div className="berths" role="group" aria-label="Окна">
      {WINDOWS.map((window) => {
        const Icon = ICONS[window];
        const { shown } = layout.windows[window];
        return (
          <button key={window} id={`berth-${window}`} type="button" className={`berth ${shown}${front === window ? ' front' : ''}`} aria-pressed={shown === 'open'} aria-label={NAMES[window]} title={`${NAMES[window]}, Ctrl+Shift+${KEYS[window]}`} onClick={() => desk.press(window)}>
            <Icon className="i" aria-hidden="true" />
            <span className="long">{NAMES[window]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Время на сервере: по нему записаны журналы и расписания. */
function ServerClock({ clock }: { clock: NonNullable<NonNullable<ServerView['facts']>['clock']> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const time = useMemo(() => new Date(now + clock.skew + clock.zone * 60_000).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }), [now, clock]);
  return <span className="muted num clock">{`На сервере ${time}`}</span>;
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
