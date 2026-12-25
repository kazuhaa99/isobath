import { useRef } from 'react';
import { Dialog } from '../components/Dialog';
import { count } from '../lib/format';
import { pasteLines } from './paste';

const PREVIEW = 12;

interface Props {
  text: string;
  /** «на этом компьютере» или «на сервере web-01» */
  where: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function PasteDialog({ text, where, onConfirm, onCancel }: Props) {
  const confirm = useRef<HTMLButtonElement>(null);
  const lines = pasteLines(text);
  const hidden = lines.length - PREVIEW;
  const single = lines.length === 1;

  return (
    <Dialog title={single ? 'Вставить и сразу выполнить?' : `Вставить ${count(lines.length, 'строку', 'строки', 'строк')}?`} onCancel={onCancel} focus={confirm}>
      <p>{single ? `В конце текста есть перевод строки, поэтому команда выполнится сразу ${where}.` : `Строки могут выполниться сразу, одна за другой, ${where}.`}</p>
      <pre className="preview" tabIndex={0}>
        {lines.slice(0, PREVIEW).join('\n')}
        {hidden > 0 && <span>{`\nи ещё ${count(hidden, 'строка', 'строки', 'строк')}`}</span>}
      </pre>
      <div className="acts">
        <button type="button" ref={confirm} className="btn primary" onClick={onConfirm}>
          Вставить
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Отменить
        </button>
      </div>
    </Dialog>
  );
}
