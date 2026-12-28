import { LayoutDashboard, LockKeyhole, RefreshCw, Terminal, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { DiskScan } from '../../../shared/disk';
import type { DiskCategory } from '../../../shared/servers';
import type { Desk } from '../desk/desks';
import { Frame, type Place } from '../desk/Frame';
import { Empty } from '../explorer/Empty';
import { bytes, count, moment, percent } from '../lib/format';
import { ancestors, visible } from '../lib/paths';
import { categoryName } from '../servers/DiskBar';
import { aboutOf } from './known';
import { TreeMap } from './TreeMap';
import { buildTree, findNode, tilesOf, weight } from './tree';

const ORDER: DiskCategory[] = ['system', 'docker', 'data', 'logs', 'home'];
const HIDDEN = 12;

export function DiskWindow({ desk, place, online }: { desk: Desk; place: Place; online: boolean }) {
  const { disk } = desk;
  const { disks, scan, mount, problem, selected, at, owners } = useSyncExternalStore(disk.subscribe, disk.getSnapshot);
  useEffect(() => { if (online) disk.open(); }, [disk, online]);

  const entries = scan?.entries;
  const root = useMemo(() => (entries ? buildTree(entries, scan?.disk.mount ?? '/') : null), [entries, scan?.disk.mount]);
  const inside = root && at ? findNode(root, at) : null;
  const tiles = useMemo(() => (root ? tilesOf(root, inside) : []), [root, inside]);

  const icon = <LayoutDashboard className="i" aria-hidden="true" />;
  if (!scan || !root) {
    return (
      <Frame place={place} name="Карта диска" icon={icon} className="disk-win">
        {problem || !online || disks?.length === 0 ? (
          <Empty icon={TriangleAlert} bad title="Карты пока нет" text={!online ? 'Нет связи с сервером. Подсчёт начнётся, когда она появится.' : (problem ?? 'Сервер не сообщил, какие на нём диски.')}>
            <button type="button" className="btn" disabled={!online} onClick={() => void disk.start(mount)}>
              Посчитать
            </button>
          </Empty>
        ) : (
          <div className="empty slow" role="status">
            <h2>Узнаю, какие на сервере диски</h2>
          </div>
        )}
      </Frame>
    );
  }

  const running = scan.state === 'running';
  const { total, used } = scan.disk;
  const counted = Math.min(used, weight(root));
  const rest = used - counted;
  const shares = new Map<DiskCategory, number>();
  for (const { category, size } of tilesOf(root, null)) shares.set(category, (shares.get(category) ?? 0) + size);
  const node = selected ? findNode(root, selected) : null;

  return (
    <Frame place={place} name="Карта диска" icon={icon} className="disk-win">
      <div className="disk">
        <div className="disk-main">
          <div className="disk-line">
            {disks && disks.length > 1 ? (
              <select className="input" aria-label="Диск" value={mount} disabled={!online} onChange={(event) => void disk.start(event.target.value)}>
                {disks.map((one) => <option key={one.mount} value={one.mount}>{one.mount === '/' ? 'Основной диск' : visible(one.mount)}</option>)}
              </select>
            ) : null}
            <Trail at={at} mount={scan.disk.mount} onGo={(path) => disk.enter(path)} />
            {!at && <span className="muted num">{`занято ${bytes(used)} из ${bytes(total)}`}</span>}
            <span className="grow" />
            <Progress scan={scan} counted={counted} online={online} onStart={() => void disk.start(scan.disk.mount)} onStop={() => disk.stop()} />
          </div>
          {problem && <p className="wrong" role="alert">{problem}</p>}
          <Bar shares={shares} rest={rest} running={running} free={total - used} />
          <TreeMap tiles={tiles} pending={running && !at ? rest : 0} at={at} selected={selected} onSelect={(path) => disk.select(path)} onEnter={(path) => { if (findNode(root, path)?.children.length) disk.enter(path); }} />
        </div>
        <aside className={`disk-side${node ? ' picked' : ''}`} aria-label="Про папку">
          {node ? (
            <Details key={node.path} desk={desk} path={node.path} size={weight(node)} used={used} owner={owners.get(node.path)} canEnter={node.children.length > 0 && at !== node.path} online={online} />
          ) : (
            <p className="muted">{running ? 'Папки появляются на карте по мере подсчёта. Нажмите на любую, чтобы узнать, что в ней и можно ли её чистить.' : 'Нажмите на папку, чтобы узнать, что в ней и можно ли её чистить.'}</p>
          )}
          {!running && <Denied scan={scan} rest={rest} />}
        </aside>
      </div>
    </Frame>
  );
}

function Trail({ at, mount, onGo }: { at: string | null; mount: string; onGo: (path: string | null) => void }) {
  if (!at) return <b className="whole">Весь диск</b>;
  const above = [...ancestors(at), at].filter((path) => path !== mount && path.startsWith(mount));
  return (
    <nav className="trail" aria-label="Где вы на карте">
      <button type="button" onClick={() => onGo(null)}>Весь диск</button>
      {above.map((path) => (
        <span key={path}>
          <i aria-hidden="true">/</i>
          {path === at ? <b aria-current="page">{visible(path.split('/').at(-1) ?? '')}</b> : <button type="button" onClick={() => onGo(path)}>{visible(path.split('/').at(-1) ?? '')}</button>}
        </span>
      ))}
    </nav>
  );
}

function Progress({ scan, counted, online, onStart, onStop }: { scan: DiskScan; counted: number; online: boolean; onStart: () => void; onStop: () => void }) {
  if (scan.state === 'running') {
    return (
      <>
        <span className="num muted" role="status">{`Подсчитано ${bytes(counted)}`}</span>
        <button type="button" className="btn small" onClick={onStop}>
          Остановить
        </button>
      </>
    );
  }
  const told = {
    done: moment(scan.at),
    stopped: 'Подсчёт остановлен, карта неполная',
    lost: 'Связь пропала, карта неполная',
    failed: 'Подсчёт прервался, карта неполная',
  }[scan.state];
  return (
    <>
      <span className={scan.state === 'done' ? 'muted num' : 'wrong'} role="status">{told}</span>
      <button type="button" className="btn small quiet" disabled={!online} onClick={onStart} title="Посчитать заново">
        <RefreshCw className="i" aria-hidden="true" />
        <span className="long">Посчитать заново</span>
      </button>
    </>
  );
}

function Bar({ shares, rest, running, free }: { shares: Map<DiskCategory, number>; rest: number; running: boolean; free: number }) {
  const parts = [
    ...ORDER.flatMap((name) => (shares.get(name) ? [{ key: name as string, label: categoryName(name), size: shares.get(name) ?? 0 }] : [])),
    ...(rest > 0 ? [{ key: running ? 'pending' : 'rest', label: running ? 'Ещё не подсчитано' : 'Не видно', size: rest }] : []),
    { key: 'free', label: 'Свободно', size: free },
  ];
  return (
    <>
      <div className="seg" role="img" aria-label={parts.map(({ label, size }) => `${label} ${bytes(size)}`).join(', ')}>
        {parts.map(({ key, label, size }) => <i key={key} className={`s-${key}`} title={`${label}: ${bytes(size)}`} style={{ flexGrow: size }} />)}
      </div>
      <ul className="legend">
        {parts.map(({ key, label, size }) => (
          <li key={key}>
            <i className={`s-${key}`} />
            {label}
            <b className="num">{bytes(size)}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

interface DetailsProps {
  desk: Desk;
  path: string;
  size: number;
  used: number;
  /** undefined – ещё спрашиваем, null – сервер не сказал. */
  owner: string | null | undefined;
  canEnter: boolean;
  online: boolean;
}

function Details({ desk, path, size, used, owner, canEnter, online }: DetailsProps) {
  const { name, what, category, clean, why, command } = aboutOf(path);
  return (
    <>
      <div className="title">
        <h2>{name}</h2>
        <button type="button" className="icon-btn" aria-label="Закрыть объяснение" title="Закрыть" onClick={() => desk.disk.select(null)}>
          <X className="i" aria-hidden="true" />
        </button>
        <span className="mono muted">{visible(path)}</span>
      </div>
      <p>{what}</p>
      <dl>
        <dt>Размер</dt>
        <dd className="num">{`${bytes(size)}, ${size / used < 0.01 ? 'меньше 1 %' : percent(size / used)} занятого`}</dd>
        <dt>Владелец</dt>
        <dd>{owner ?? (owner === null || !online ? 'не известен' : '…')}</dd>
        <dt>Вид</dt>
        <dd>{categoryName(category)}</dd>
      </dl>
      <div className={`answer${clean === 'Нет' ? ' no' : ''}`}>
        <h3>{`Можно ли чистить? ${clean}`}</h3>
        <p>{why}</p>
        {command && (
          <>
            <code>{command}</code>
            <button type="button" className="btn small" disabled={!online} onClick={() => desk.suggest(command)} title="Команда появится в терминале. Запустите её сами">
              <Terminal className="i" aria-hidden="true" />
              Подставить команду
            </button>
          </>
        )}
      </div>
      <div className="acts">
        <button type="button" className="btn primary" disabled={!online} onClick={() => desk.openFolder(path)}>
          Открыть папку
        </button>
        {canEnter && (
          <button type="button" className="btn" onClick={() => desk.disk.enter(path)}>
            Показать, что внутри
          </button>
        )}
      </div>
    </>
  );
}

/** Без этого списка сумма на карте выглядела бы полной. */
function Denied({ scan, rest }: { scan: DiskScan; rest: number }) {
  if (!scan.deniedTotal) {
    if (rest < scan.disk.used * 0.02) return null;
    return <p className="muted num">{`${bytes(rest)} в карту не вошло: это удалённые, но ещё открытые файлы и служебные данные диска.`}</p>;
  }
  const more = scan.deniedTotal - HIDDEN;
  return (
    <section>
      <h3>{`Нет доступа: ${count(scan.deniedTotal, 'папка', 'папки', 'папок')}`}</h3>
      <p className="muted num">{`Их размер в карту не вошёл. Всего на диске занято ${bytes(scan.disk.used)}, ${bytes(rest)} из них не видно.`}</p>
      <ul className="nope">
        {scan.denied.slice(0, HIDDEN).map((path) => (
          <li key={path}>
            <LockKeyhole className="i" aria-hidden="true" />
            <span className="mono ellipsis" title={visible(path)}>{visible(path)}</span>
          </li>
        ))}
        {more > 0 && <li className="muted">{`и ещё ${count(more, 'папка', 'папки', 'папок')}`}</li>}
      </ul>
    </section>
  );
}
