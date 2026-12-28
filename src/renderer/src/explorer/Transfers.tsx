import { Download, FolderSearch, RotateCw, Upload, X } from 'lucide-react';
import type { TransferView } from '../../../shared/files';
import { bytes, duration } from '../lib/format';
import { visible } from '../lib/paths';
import { useTransfers } from './transfer-store';

/** Настоящий ход передачи: сколько байтов дошло и с какой скоростью. */
export function Transfers({ serverId }: { serverId: string }) {
  const list = useTransfers(serverId);
  if (!list.length) return null;
  return (
    <ul className="moves" aria-label="Передачи">
      {list.map((transfer) => <Move key={transfer.id} transfer={transfer} />)}
    </ul>
  );
}

function Move({ transfer }: { transfer: TransferView }) {
  const { id, direction, total, done, state } = transfer;
  const down = direction === 'download';
  const name = visible(transfer.name);
  const over = state.kind === 'done' || state.kind === 'failed';
  const share = total ? Math.min(1, done / total) : 0;
  const Icon = down ? Download : Upload;
  return (
    <li className={`move${state.kind === 'failed' ? ' bad' : ''}`}>
      <Icon className="i" aria-label={down ? 'Скачивание' : 'Загрузка'} />
      <span className="ellipsis" title={name}>{name}</span>
      {over ? (
        <span className="grow" />
      ) : (
        <span className="track" role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
          <i style={{ transform: `scaleX(${share})` }} />
        </span>
      )}
      <span className="num told" role={over ? 'status' : undefined}>{describe(transfer)}</span>
      <span className="move-acts">
        {state.kind === 'done' && down && (
          <button type="button" className="icon-btn" title="Показать в папке" aria-label={`Показать ${name} в папке`} onClick={() => void window.isobath.transfers.show(id)}>
            <FolderSearch className="i" aria-hidden="true" />
          </button>
        )}
        {state.kind === 'failed' && (
          <button type="button" className="icon-btn" title="Повторить" aria-label={`Повторить ${name}`} onClick={() => window.isobath.transfers.retry(id)}>
            <RotateCw className="i" aria-hidden="true" />
          </button>
        )}
        <button type="button" className="icon-btn" title={over ? 'Убрать из списка' : 'Отменить'} aria-label={`${over ? 'Убрать из списка' : 'Отменить'} ${name}`} onClick={() => window.isobath.transfers.cancel(id)}>
          <X className="i" aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}

function describe({ state, done, total, direction, folder }: TransferView): string {
  switch (state.kind) {
    case 'queued':
      return 'Ждёт очереди';
    case 'waiting':
      return total ? `Ждёт связи, передано ${bytes(done)} из ${bytes(total)}` : 'Ждёт связи';
    case 'done':
      return direction === 'download' ? 'Сохранён в «Загрузки»' : `Загружен в ${visible(folder)}`;
    case 'failed':
      return state.message;
    case 'active': {
      const progress = total ? `${bytes(done)} из ${bytes(total)}` : 'Начинаю';
      if (!state.speed) return progress;
      return `${progress}, ${bytes(state.speed)}/с, осталось ${duration((total - done) / state.speed)}`;
    }
  }
}
