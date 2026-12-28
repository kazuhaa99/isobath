import { Download, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UpdateState } from '../../../shared/ipc';

/** Видна, только когда вышла новая версия. */
export function UpdateButton() {
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const off = window.isobath.update.onChanged(setUpdate);
    void window.isobath.update.state().then((result) => { if (result.ok && result.value) setUpdate(result.value); });
    return off;
  }, []);
  if (!update) return null;

  const ready = update.kind === 'ready';
  const apply = async (): Promise<void> => {
    const result = await window.isobath.update.apply();
    setProblem(result.ok ? '' : result.error.message);
  };
  return (
    <div className="update" role="status">
      {problem && <span>{problem}</span>}
      <button type="button" className="btn small" title={ready ? 'Новая версия скачана. Она установится сейчас или при выходе из приложения' : 'Откроется страница выпуска в браузере'} onClick={() => void apply()}>
        {ready ? <RotateCw className="i" aria-hidden="true" /> : <Download className="i" aria-hidden="true" />}
        {ready ? `Перезапустить в версию ${update.version}` : `Скачать версию ${update.version}`}
      </button>
    </div>
  );
}
