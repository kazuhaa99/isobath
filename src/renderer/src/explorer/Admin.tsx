import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Dialog } from '../components/Dialog';
import { Field } from '../components/Field';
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

/** Поле не управляется React: так пароль не оседает в его состоянии. */
export function SudoDialog({ explorer, serverName, wrong, busy }: { explorer: Explorer; serverName: string; wrong: boolean; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  /* После ошибки сразу можно набирать снова. */
  useEffect(() => { if (!busy) input.current?.focus(); }, [busy]);
  return (
    <Dialog title={`Пароль для sudo на ${serverName}`} onCancel={() => explorer.cancelRaise()} focus={input}>
      <p>Приложение откроет закрытые папки от имени администратора и только для чтения. Пароль хранится в памяти, пока вы не выключите права или не закроете приложение.</p>
      <form
        className="sudo"
        onSubmit={(event) => {
          event.preventDefault();
          const field = input.current;
          if (!field?.value || busy) return;
          void explorer.raise(field.value);
          field.value = '';
        }}
      >
        <Field ref={input} type="password" label="Ваш пароль на сервере" mistake={wrong && !busy ? 'sudo не принял этот пароль. Введите другой.' : undefined} />
        <div className="acts">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Проверяю' : 'Открыть'}
          </button>
          <button type="button" className="btn" onClick={() => explorer.cancelRaise()}>
            Отменить
          </button>
        </div>
      </form>
    </Dialog>
  );
}
