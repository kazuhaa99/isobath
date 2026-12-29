import { useRef } from 'react';
import { Dialog } from './Dialog';

/** Вопрос перед действием на сервере. Фокус на отмене: случайный Enter ничего не изменит. */
export function Confirm({ title, text, action, onConfirm, onCancel }: { title: string; text: string; action: string; onConfirm: () => void; onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog title={title} onCancel={onCancel} focus={cancel}>
      <p>{text}</p>
      <div className="acts">
        <button type="button" className="btn primary" onClick={onConfirm}>
          {action}
        </button>
        <button type="button" ref={cancel} className="btn" onClick={onCancel}>
          Отменить
        </button>
      </div>
    </Dialog>
  );
}
