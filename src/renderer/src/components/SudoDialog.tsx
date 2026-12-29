import { useEffect, useRef } from 'react';
import { Dialog } from './Dialog';
import { Field } from './Field';

interface Props {
  serverName: string;
  /** Что приложение будет делать с этими правами. */
  text: string;
  wrong: boolean;
  busy: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

/** Поле не управляется React: так пароль не оседает в его состоянии. */
export function SudoDialog({ serverName, text, wrong, busy, onSubmit, onCancel }: Props) {
  const input = useRef<HTMLInputElement>(null);
  /* После ошибки сразу можно набирать снова. */
  useEffect(() => { if (!busy) input.current?.focus(); }, [busy]);
  return (
    <Dialog title={`Пароль для sudo на ${serverName}`} onCancel={onCancel} focus={input}>
      <p>{text} Пароль хранится в памяти, пока вы не выключите права или не закроете приложение.</p>
      <form
        className="sudo"
        onSubmit={(event) => {
          event.preventDefault();
          const field = input.current;
          if (!field?.value || busy) return;
          onSubmit(field.value);
          field.value = '';
        }}
      >
        <Field ref={input} type="password" label="Ваш пароль на сервере" mistake={wrong && !busy ? 'sudo не принял этот пароль. Введите другой.' : undefined} />
        <div className="acts">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Проверяю' : 'Открыть'}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Отменить
          </button>
        </div>
      </form>
    </Dialog>
  );
}
