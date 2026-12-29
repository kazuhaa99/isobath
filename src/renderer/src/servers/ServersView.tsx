import { Pencil, Plug, Plus, Search, Trash2, Unplug } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ServerView } from '../../../shared/servers';
import { Countdown } from '../components/Countdown';
import { Dialog } from '../components/Dialog';
import { Menu } from '../components/Menu';
import { SeaMap } from '../components/SeaMap';
import { gigabytes, moment, percent } from '../lib/format';
import { seaBitmap } from '../lib/sea-cache';
import { DiskBar, DiskLegend } from './DiskBar';
import { GpuLine } from './GpuLine';
import { loadServers, useServers, useServersProblem } from './store';

interface Props {
  onOpen: (server: ServerView, thumbnail: Element | null) => void;
  onAdd: () => void;
  onEdit: (server: ServerView) => void;
  onRemoved: (id: string) => void;
}

const NO_GROUP = 'Без группы';

export function ServersView({ onOpen, onAdd, onEdit, onRemoved }: Props) {
  const servers = useServers();
  const problem = useServersProblem();
  const [query, setQuery] = useState('');
  const [removing, setRemoving] = useState<ServerView | null>(null);

  if (servers === null) {
    if (problem === null) return <main className="servers" aria-busy="true" />;
    return (
      <main className="servers">
        <div className="sheet blank" role="alert">
          <h1>Список серверов не открылся</h1>
          <p>{problem}</p>
          <button type="button" className="btn primary" onClick={() => void loadServers()}>
            Повторить
          </button>
        </div>
      </main>
    );
  }
  if (servers.length === 0) {
    return (
      <main className="servers">
        <div className="sheet blank">
          <h1>Серверов пока нет</h1>
          <p>Добавьте первый: понадобятся адрес, имя пользователя и ключ или пароль. Серверы из файла ~/.ssh/config можно взять готовыми.</p>
          <button type="button" className="btn primary" onClick={onAdd}>
            <Plus className="i" aria-hidden="true" />
            Добавить сервер
          </button>
        </div>
      </main>
    );
  }

  const wanted = query.trim().toLowerCase();
  const found = servers.filter(({ name, host, user, group }) => `${name}\n${user}@${host}\n${group}`.toLowerCase().includes(wanted));
  const groups = Map.groupBy(found, ({ group }) => group || NO_GROUP);
  const showGroups = servers.some(({ group }) => group);

  return (
    <main className="servers">
      <div className="sheet">
        <header>
          <h1>Серверы</h1>
          <div className="search">
            <Search className="i" aria-hidden="true" />
            <input className="input" type="search" placeholder="Поиск по названию или адресу" aria-label="Поиск серверов" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          <button type="button" className="btn primary" onClick={onAdd}>
            <Plus className="i" aria-hidden="true" />
            Добавить сервер
          </button>
        </header>
        <div className="srv-head srv-grid" aria-hidden="true">
          <span />
          <span>Сервер</span>
          <span>Состояние</span>
          <span className="r">Процессор</span>
          <span className="r">Память</span>
          <DiskLegend />
        </div>
        {found.length === 0 && (
          <div className="nothing" role="status">
            <h2>Ничего не нашлось</h2>
            <p>Проверьте название или адрес. Искать можно по любой их части.</p>
          </div>
        )}
        {[...groups].map(([group, list]) => (
          <section key={group} aria-label={showGroups ? group : 'Серверы'}>
            {showGroups && <h2 className="grp">{group}</h2>}
            <ul>
              {list.map((server) => (
                <ServerRow key={server.id} server={server} onOpen={onOpen} onEdit={() => onEdit(server)} onRemove={() => setRemoving(server)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {removing && (
        <RemoveDialog
          server={removing}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            void window.isobath.servers.remove(removing.id);
            onRemoved(removing.id);
            setRemoving(null);
          }}
        />
      )}
    </main>
  );
}

function ServerRow({ server, onOpen, onEdit, onRemove }: { server: ServerView; onOpen: Props['onOpen']; onEdit: () => void; onRemove: () => void }) {
  const thumbnail = useRef<HTMLSpanElement>(null);
  const { id, name, user, host, port, state, stats, parts, gpus } = server;
  const seed = server.fingerprint ?? id;
  const live = state.kind === 'online';
  const { disk = null, memory = null, cpu = null } = stats ?? {};
  /* Как в df: часть места система держит про запас, и записать туда нельзя. */
  const free = disk?.free ?? 0;
  const tight = disk !== null && free / disk.total < 0.12;
  /* Большую карту готовим заранее, чтобы стол раскрылся без задержки. */
  const prepare = (): void => void seaBitmap(seed);

  return (
    <li className={`srow${live ? '' : ' old'}`}>
      <button type="button" className="srv-grid" onPointerEnter={prepare} onFocus={prepare} onClick={() => onOpen(server, thumbnail.current)}>
        <span className="thumb" ref={thumbnail}>
          <SeaMap seed={seed} small className="" />
        </span>
        <span className="who">
          <strong className="ellipsis">{name}</strong>
          <span className="mono muted ellipsis">
            {user}@{host}
            {port === 22 ? '' : `:${port}`}
          </span>
        </span>
        <RowState server={server} />
        <span className={`r big num${live && cpu !== null && cpu > 0.85 ? ' hot' : ''}`}>{cpu === null ? '–' : percent(cpu)}</span>
        <span className={`r big num${live && memory && memory.used / memory.total > 0.9 ? ' hot' : ''}`}>{memory ? percent(memory.used / memory.total) : '–'}</span>
        <span className="space">
          {disk ? (
            <>
              <span className="dline num">
                <span>
                  Занято <b>{gigabytes(disk.used)}</b> из {gigabytes(disk.total)} ГБ
                </span>
                <span className={tight ? 'hot' : ''}>{tight ? `Мало места: ${gigabytes(free)} ГБ` : `Свободно ${gigabytes(free)} ГБ`}</span>
              </span>
              <DiskBar stats={stats} parts={parts} />
            </>
          ) : (
            <span className="muted">{live ? 'Размер диска неизвестен' : 'Данные появятся после подключения'}</span>
          )}
        </span>
        <GpuLine gpus={gpus} />
      </button>
      <Menu
        label={`Действия с ${name}`}
        items={[
          live || state.kind === 'offline' || state.kind === 'connecting'
            ? { label: 'Отключиться', icon: <Unplug className="i" aria-hidden="true" />, onSelect: () => void window.isobath.servers.disconnect(id) }
            : { label: 'Подключиться', icon: <Plug className="i" aria-hidden="true" />, onSelect: () => void window.isobath.servers.connect(id) },
          { label: 'Изменить', icon: <Pencil className="i" aria-hidden="true" />, onSelect: onEdit },
          { label: 'Убрать из списка', icon: <Trash2 className="i" aria-hidden="true" />, onSelect: onRemove },
        ]}
      />
    </li>
  );
}

function RowState({ server: { state, stats } }: { server: ServerView }) {
  const last = stats ? `Данные: ${moment(stats.at)}` : 'Данных ещё нет';
  switch (state.kind) {
    case 'online':
      return <StateText mark="" title="На связи" note={`Ответ за ${state.ms} мс`} />;
    case 'connecting':
      return <StateText mark=" off" title="Подключаюсь" note={last} />;
    case 'idle':
      return <StateText mark=" off" title="Не подключён" note={last} />;
    case 'offline':
      return (
        <StateText
          mark={state.dropped ? ' lost' : ' off'}
          title={state.dropped ? 'Связь потеряна' : 'Не в сети'}
          note={state.dropped && state.nextAttemptAt !== null ? <>Новая попытка через <Countdown until={state.nextAttemptAt} /></> : state.dropped ? 'Пробую подключиться' : last}
        />
      );
    case 'needs-secret':
      return <StateText mark=" off" title={state.secret === 'password' ? 'Нужен пароль' : 'Нужна парольная фраза'} note={last} />;
    case 'failed':
      return <StateText mark=" lost" title="Вход не выполнен" note={last} />;
    case 'key-changed':
      return <StateText mark=" lost" title="Ключ сервера изменился" note="Подключение остановлено" />;
  }
}

const StateText = ({ mark, title, note }: { mark: string; title: string; note: React.ReactNode }) => (
  <span>
    <span className={`state${mark === ' lost' ? ' hot' : ''}`}>
      <i className={`st${mark}`} />
      {title}
    </span>
    <small className="num">{note}</small>
  </span>
);

function RemoveDialog({ server, onCancel, onConfirm }: { server: ServerView; onCancel: () => void; onConfirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog title={`Убрать ${server.name} из списка?`} onCancel={onCancel} focus={cancel}>
      <p>Приложение забудет адрес, отпечаток ключа и сохранённый пароль. На самом сервере ничего не изменится.</p>
      <div className="acts">
        <button type="button" className="btn primary" onClick={onConfirm}>
          Убрать
        </button>
        <button type="button" ref={cancel} className="btn" onClick={onCancel}>
          Оставить
        </button>
      </div>
    </Dialog>
  );
}
