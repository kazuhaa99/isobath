import { Monitor, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { AppearanceMenu } from './components/AppearanceMenu';
import { Brand } from './components/Brand';
import { SeaMap } from './components/SeaMap';
import { UpdateButton } from './components/UpdateButton';
import { closeDesk, forgetLayout } from './desk/desks';
import { openFrom, useFirstEntrance } from './desk/opening';
import { ServerDesk } from './desk/ServerDesk';
import { AddServer } from './servers/AddServer';
import { ServersView } from './servers/ServersView';
import { useServers } from './servers/store';
import { onTabKeys } from './lib/tabs';
import { TerminalSession } from './terminal/session';
import { TerminalWindow } from './terminal/TerminalWindow';

type Place = { kind: 'servers' } | { kind: 'edit'; id: string | null } | { kind: 'local' } | { kind: 'server'; id: string };

export function App() {
  const servers = useServers();
  const [place, setPlace] = useState<Place>({ kind: 'servers' });
  const [open, setOpen] = useState<string[]>([]);
  const [local] = useState(() => new TerminalSession({ kind: 'local' }));

  const find = (id: string | null) => servers?.find((server) => server.id === id) ?? null;
  const tabs = open.flatMap((id) => find(id) ?? []);
  const current = place.kind === 'server' ? find(place.id) : null;

  const openServer = (id: string): void => {
    setOpen((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setPlace({ kind: 'server', id });
  };
  const closeServer = (id: string): void => {
    closeDesk(id);
    setOpen((ids) => ids.filter((other) => other !== id));
    setPlace((now) => (now.kind === 'server' && now.id === id ? { kind: 'servers' } : now));
  };

  return (
    <div className="app">
      <header className="top">
        <Brand />
        <div className="tabs" role="tablist" aria-label="Открытые места" onKeyDown={onTabKeys}>
          <button type="button" role="tab" className="tab plain" aria-selected={place.kind === 'servers' || place.kind === 'edit'} onClick={() => setPlace({ kind: 'servers' })}>
            Серверы
          </button>
          <button type="button" role="tab" className="tab" aria-selected={place.kind === 'local'} onClick={() => setPlace({ kind: 'local' })}>
            <Monitor className="i" aria-hidden="true" />
            Этот компьютер
          </button>
          {tabs.map(({ id, name, state }) => (
            <div key={id} role="presentation" className={`tab${place.kind === 'server' && place.id === id ? ' on' : ''}`}>
              <button type="button" role="tab" aria-selected={place.kind === 'server' && place.id === id} aria-keyshortcuts="Delete" onClick={() => setPlace({ kind: 'server', id })}>
                <i className={`st${state.kind === 'online' ? '' : (state.kind === 'offline' && state.dropped) || state.kind === 'key-changed' ? ' lost' : ' off'}`} />
                {name}
              </button>
              <span className="x" aria-hidden="true" title={`Закрыть ${name}`} onClick={() => closeServer(id)}>
                <X className="i" />
              </span>
            </div>
          ))}
        </div>
        <span className="grow" />
        <UpdateButton />
        <AppearanceMenu />
      </header>

      {place.kind === 'servers' && (
        <ServersView
          onOpen={(server, thumbnail) => {
            openFrom(thumbnail);
            openServer(server.id);
          }}
          onAdd={() => setPlace({ kind: 'edit', id: null })}
          onEdit={({ id }) => setPlace({ kind: 'edit', id })}
          onRemoved={(id) => {
            closeServer(id);
            forgetLayout(id);
          }}
        />
      )}
      {place.kind === 'edit' && <AddServer key={place.id} editing={find(place.id)} onDone={openServer} onCancel={() => setPlace({ kind: 'servers' })} />}
      {current && <ServerDesk key={current.id} server={current} onEdit={() => setPlace({ kind: 'edit', id: current.id })} onLeave={() => setPlace({ kind: 'servers' })} />}
      {place.kind === 'local' && <LocalDesk session={local} />}
    </div>
  );
}

function LocalDesk({ session }: { session: TerminalSession }) {
  const desk = useRef<HTMLElement>(null);
  useFirstEntrance(desk, 'local');
  return (
    <main className="desk" ref={desk}>
      <SeaMap seed="этот компьютер" live />
      <TerminalWindow tabs={[{ key: 'local', label: 'Этот компьютер', session }]} active="local" onSelect={() => undefined} />
    </main>
  );
}
