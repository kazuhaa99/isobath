import { type InputHTMLAttributes, type Ref, useId } from 'react';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string | undefined;
  /** Что исправить. Показывается вместо подсказки. */
  mistake?: string | undefined;
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/** Поле с подписью. Подсказка связана с полем отдельно и не попадает в его имя. */
export function Field({ label, hint, mistake, mono = false, ref, ...input }: Props) {
  const id = useId();
  const note = mistake ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        ref={ref}
        id={id}
        className={`input${mono ? ' mono' : ''}`}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={mistake !== undefined}
        aria-describedby={note ? `${id}-note` : undefined}
      />
      {note && (
        <small id={`${id}-note`} className={mistake ? 'wrong' : ''} role={mistake ? 'alert' : undefined}>
          {note}
        </small>
      )}
    </div>
  );
}
