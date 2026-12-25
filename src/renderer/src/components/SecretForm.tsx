import { useEffect, useRef, useState } from 'react';
import type { SecretKind } from '../../../shared/servers';
import { useAppInfo } from '../lib/app-info';
import { Field } from './Field';

interface Props {
  kind: SecretKind;
  wrong: boolean;
  onSubmit: (secret: string, remember: boolean) => void;
}

/** Поле не управляется React: так пароль не оседает в его состоянии. */
export function SecretForm({ kind, wrong, onSubmit }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [remember, setRemember] = useState(false);
  const canRemember = useAppInfo()?.canRemember ?? false;

  useEffect(() => input.current?.focus(), []);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const field = input.current;
        if (!field?.value) return;
        onSubmit(field.value, remember);
        field.value = '';
      }}
    >
      <Field
        ref={input}
        type="password"
        label={kind === 'password' ? 'Пароль' : 'Парольная фраза'}
        mistake={wrong ? (kind === 'password' ? 'Сервер не принял этот пароль. Введите другой.' : 'Фраза не подошла к ключу. Введите другую.') : undefined}
      />
      {canRemember ? (
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Запомнить на этом компьютере
        </label>
      ) : (
        <small className="muted">Система не может надёжно сохранить пароль, поэтому приложение спросит его при следующем запуске.</small>
      )}
      <div className="acts" style={{ marginTop: 0 }}>
        <button type="submit" className="btn primary">
          Войти
        </button>
      </div>
    </form>
  );
}
