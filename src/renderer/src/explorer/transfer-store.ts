import { useMemo, useSyncExternalStore } from 'react';
import type { TransferView } from '../../../shared/files';

/** Передачи всех серверов. Настоящий ход считает основной процесс. */
let list: TransferView[] = [];
const listeners = new Set<() => void>();
const finished = new Set<(transfer: TransferView) => void>();

function set(next: TransferView[]): void {
  const before = new Map(list.map(({ id, state }) => [id, state.kind]));
  list = next;
  listeners.forEach((listener) => listener());
  for (const transfer of next) {
    if (transfer.state.kind === 'done' && before.get(transfer.id) !== 'done') finished.forEach((listener) => listener(transfer));
  }
}

window.isobath.transfers.onChanged(set);
void window.isobath.transfers.list().then((result) => { if (result.ok && !list.length) set(result.value); });

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useTransfers(serverId: string): TransferView[] {
  const all = useSyncExternalStore(subscribe, () => list);
  return useMemo(() => all.filter((transfer) => transfer.serverId === serverId), [all, serverId]);
}

export function onFinished(listener: (transfer: TransferView) => void): () => void {
  finished.add(listener);
  return () => finished.delete(listener);
}
