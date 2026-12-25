import { useSyncExternalStore } from 'react';
import type { ServerView } from '../../../shared/servers';

/** Список серверов в окне – копия того, что прислал основной процесс. */
let list: ServerView[] | null = null;
/** Почему списка нет. Имеет смысл, только пока он не пришёл. */
let problem: string | null = null;
const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((listener) => listener());

function set(next: ServerView[]): void {
  list = next;
  problem = null;
  notify();
}

export async function loadServers(): Promise<void> {
  const result = await window.isobath.servers.list();
  if (list !== null) return;
  if (result.ok) return set(result.value);
  problem = result.error.message;
  notify();
}

window.isobath.servers.onChanged(set);
void loadServers();

export const serverStore = {
  get: (): ServerView[] | null => list,
  find: (id: string): ServerView | undefined => list?.find((server) => server.id === id),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useServersProblem = (): string | null => useSyncExternalStore(serverStore.subscribe, () => problem);
export const useServers = (): ServerView[] | null => useSyncExternalStore(serverStore.subscribe, serverStore.get);
