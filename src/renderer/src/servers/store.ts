import { useSyncExternalStore } from 'react';
import type { ServerView } from '../../../shared/servers';

/** Список серверов в окне – копия того, что прислал основной процесс. */
let list: ServerView[] | null = null;
const listeners = new Set<() => void>();

function set(next: ServerView[]): void {
  list = next;
  listeners.forEach((listener) => listener());
}

window.isobath.servers.onChanged(set);
void window.isobath.servers.list().then((result) => {
  if (result.ok && list === null) set(result.value);
});

export const serverStore = {
  get: (): ServerView[] | null => list,
  find: (id: string): ServerView | undefined => list?.find((server) => server.id === id),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useServers = (): ServerView[] | null => useSyncExternalStore(serverStore.subscribe, serverStore.get);
