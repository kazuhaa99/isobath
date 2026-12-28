import { useSyncExternalStore } from 'react';
import type { ServerStats } from '../../../shared/servers';
import { serverStore } from '../servers/store';

/** Сколько видно на графике. */
export const SPAN = 120_000;

export interface Point {
  at: number;
  /** Доли от 0 до 1. */
  cpu: number | null;
  memory: number | null;
}

/** Замеры копятся с запуска приложения, поэтому график полон, как только окно открыли. */
const histories = new Map<string, Point[]>();
const NONE: Point[] = [];
const listeners = new Set<() => void>();

const toPoint = ({ at, cpu, memory }: ServerStats): Point => ({ at, cpu, memory: memory && memory.total > 0 ? memory.used / memory.total : null });

serverStore.subscribe(() => {
  let changed = false;
  for (const { id, stats, state } of serverStore.get() ?? []) {
    const before = histories.get(id) ?? NONE;
    /* Последние данные прошлого запуска – не замер. */
    if (!stats || state.kind !== 'online' || before.at(-1)?.at === stats.at || Date.now() - stats.at > SPAN) continue;
    histories.set(id, [...before.filter(({ at }) => at > stats.at - SPAN - 6000), toPoint(stats)]);
    changed = true;
  }
  if (changed) listeners.forEach((listener) => listener());
});

export const useHistory = (serverId: string): Point[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => histories.get(serverId) ?? NONE,
  );
