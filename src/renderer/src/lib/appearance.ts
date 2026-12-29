import { useSyncExternalStore } from 'react';
import type { Appearance } from '../../../shared/ipc';

/** Выбор хранит основной процесс: ему нужен цвет окна раньше, чем загрузится страница. */
let chosen: Appearance = { theme: 'system', animated: true };
const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/* Тему окну сообщает Electron, поэтому тёмная она или светлая, знает сам браузер. */
const dark = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
dark.addEventListener('change', notify);
calm.addEventListener('change', notify);

void window.isobath.appearance.get().then((result) => {
  if (!result.ok) return;
  chosen = result.value;
  notify();
});

export function setAppearance(change: Partial<Appearance>): void {
  chosen = { ...chosen, ...change };
  notify();
  void window.isobath.appearance.set(chosen);
}

export const useAppearance = (): Appearance => useSyncExternalStore(subscribe, () => chosen);
export const useDark = (): boolean => useSyncExternalStore(subscribe, () => dark.matches);
/** Просьба системы уменьшить движение важнее выбора в приложении. */
export const useLiveSea = (): boolean => useSyncExternalStore(subscribe, () => chosen.animated && !calm.matches);
