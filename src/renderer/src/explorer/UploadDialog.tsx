import { useRef } from 'react';
import type { UploadPlan } from '../../../shared/files';
import { Dialog } from '../components/Dialog';
import { bytes, count, shortMoment } from '../lib/format';
import { visible } from '../lib/paths';

interface Props {
  plan: UploadPlan;
  serverName: string;
  onConfirm: (replace: boolean) => void;
  onCancel: () => void;
}

/** Загрузка меняет сервер, поэтому сначала показываем, что именно изменится. */
export function UploadDialog({ plan, serverName, onConfirm, onCancel }: Props) {
  const main = useRef<HTMLButtonElement>(null);
  const ready = plan.files.filter(({ blocked }) => !blocked);
  const replaced = ready.filter(({ existing }) => existing);
  const fresh = ready.length - replaced.length;
  const size = ready.reduce((sum, file) => sum + file.size, 0);
  const tight = plan.free !== null && size > plan.free;
  const files = (n: number): string => count(n, 'файл', 'файла', 'файлов');
  const folder = visible(plan.folder);

  return (
    <Dialog title={ready.length ? `Загрузить ${files(ready.length)} на ${serverName}?` : 'Загрузить нечего'} onCancel={onCancel} focus={main}>
      <p>
        {ready.length > 0 && `Папка ${folder}, всего ${bytes(size)}. `}
        {tight && <span className="wrong">{`На сервере свободно только ${bytes(plan.free ?? 0)}. Освободите место и повторите.`}</span>}
      </p>
      <ul className="plan" tabIndex={0} aria-label="Файлы">
        {plan.files.map((file, index) => (
          <li key={index}>
            <code className="ellipsis" title={visible(file.name)}>{`put ${visible(file.name)}`}</code>
            <span className="num">{bytes(file.size)}</span>
            {file.blocked && <small className="wrong">{file.blocked}</small>}
            {file.existing && (
              <small className="wrong">
                {`Заменит файл на сервере: ${bytes(file.existing.size)}, изменён ${shortMoment(file.existing.changed)}${file.existing.foreign ? '. Владельцем станете вы' : ''}`}
              </small>
            )}
          </li>
        ))}
      </ul>
      <div className="acts">
        {ready.length > 0 && !tight && (
          <button type="button" ref={main} className="btn primary" onClick={() => onConfirm(replaced.length > 0 && fresh === 0)}>
            {replaced.length === 0 ? 'Загрузить' : fresh === 0 ? `Заменить ${files(replaced.length)}` : `Загрузить новые: ${fresh}`}
          </button>
        )}
        {replaced.length > 0 && fresh > 0 && !tight && (
          <button type="button" className="btn" onClick={() => onConfirm(true)}>
            {`Загрузить все и заменить: ${replaced.length}`}
          </button>
        )}
        <button type="button" className="btn" onClick={onCancel}>
          {ready.length && !tight ? 'Отменить' : 'Закрыть'}
        </button>
      </div>
    </Dialog>
  );
}
