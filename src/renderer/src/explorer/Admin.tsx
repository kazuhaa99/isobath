import { ShieldCheck } from 'lucide-react';
import type { Explorer } from './explorer';

export function RaiseButton({ explorer, busy }: { explorer: Explorer; busy: boolean }) {
  return (
    <button type="button" className="btn primary" disabled={busy} onClick={() => void explorer.raise(null)}>
      <ShieldCheck className="i" aria-hidden="true" />
      {busy ? 'Проверяю sudo' : 'Открыть как администратор'}
    </button>
  );
}

export function AdminLine({ explorer }: { explorer: Explorer }) {
  return (
    <p className="note with-act admin" role="status">
      <ShieldCheck className="i" aria-hidden="true" />
      Права администратора: видно всё, но только для чтения. Загрузка идёт от вашего имени.
      <button type="button" className="reveal" onClick={() => void explorer.lower()}>
        Выключить
      </button>
    </p>
  );
}
