import { KeyRound, LockKeyhole, Plug, TriangleAlert, Unplug } from 'lucide-react';
import { useState } from 'react';
import type { ServerView } from '../../../shared/servers';
import { Countdown } from '../components/Countdown';
import { SecretForm } from '../components/SecretForm';
import { SeaMap } from '../components/SeaMap';
import { spaced } from '../lib/format';

/** Что видно на столе, пока связи нет или нужен человек. */
export function ServerPanel({ server, onEdit, onClose }: { server: ServerView; onEdit: () => void; onClose: () => void }) {
  const { state, id, name } = server;
  const connect = (): void => void window.isobath.servers.connect(id);
  const edit = (
    <button type="button" className="btn" onClick={onEdit}>
      Изменить
    </button>
  );

  switch (state.kind) {
    case 'online':
      return null;
    case 'connecting':
      return (
        <section className="panel" role="status">
          <Plug className="i" aria-hidden="true" />
          <h2>Подключаюсь к {name}</h2>
          <p>Если сервер не ответит за 10 секунд, приложение скажет об этом.</p>
        </section>
      );
    case 'idle':
      return (
        <section className="panel">
          <Plug className="i" aria-hidden="true" />
          <h2>{name} не подключён</h2>
          <p>Связь с этим сервером вы отключили сами.</p>
          <div className="acts">
            <button type="button" className="btn primary" onClick={connect}>
              Подключиться
            </button>
          </div>
        </section>
      );
    case 'offline':
      return (
        <section className="panel bad" role="status">
          <Unplug className="i" aria-hidden="true" />
          <h2>{name} не отвечает</h2>
          <p>{state.message}</p>
          <p className="num">{state.nextAttemptAt === null ? 'Пробую подключиться' : <>Новая попытка через <Countdown until={state.nextAttemptAt} /></>}</p>
          <div className="acts">
            <button type="button" className="btn primary" onClick={connect} disabled={state.nextAttemptAt === null}>
              Подключиться сейчас
            </button>
            {edit}
          </div>
        </section>
      );
    case 'failed':
      return (
        <section className="panel bad" role="alert">
          <TriangleAlert className="i" aria-hidden="true" />
          <h2>Войти не получилось</h2>
          <p>{state.message}</p>
          <div className="acts">
            <button type="button" className="btn primary" onClick={connect}>
              Повторить
            </button>
            {edit}
          </div>
        </section>
      );
    case 'needs-secret':
      return (
        <section className="panel">
          <LockKeyhole className="i" aria-hidden="true" />
          <h2>{state.secret === 'password' ? `Пароль для ${server.user}@${server.host}` : 'Парольная фраза ключа'}</h2>
          <p>{state.secret === 'password' ? 'Без него сервер не пустит.' : 'Ключ защищён фразой. Без неё его не прочитать.'}</p>
          <SecretForm key={String(state.wrong)} kind={state.secret} wrong={state.wrong} onSubmit={(secret, remember) => void window.isobath.servers.secret(id, secret, remember)} />
        </section>
      );
    case 'key-changed':
      return <KeyChanged expected={state.expected} actual={state.actual} name={name} onClose={onClose} onTrust={async () => { const result = await window.isobath.servers.trustKey(id, state.actual); return result.ok ? null : result.error.message; }} />;
  }
}

interface KeyChangedProps {
  name: string;
  expected: string;
  actual: string;
  /** Возвращает, что пошло не так, или null. */
  onTrust: () => Promise<string | null>;
  onClose: () => void;
}

/** Подключение прервано. Принять новый ключ можно, но только осознанно и по отпечатку. */
export function KeyChanged({ name, expected, actual, onTrust, onClose }: KeyChangedProps) {
  /* Галочка относится к конкретному отпечатку: сменился он – сверять заново. */
  const [comparedKey, setComparedKey] = useState<string | null>(null);
  const compared = comparedKey === actual;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const trust = async (): Promise<void> => {
    setBusy(true);
    setProblem(await onTrust());
    setBusy(false);
  };
  return (
    <section className="panel bad wide" role="alert">
      <KeyRound className="i" aria-hidden="true" />
      <h2>Подключение остановлено: у {name} другой ключ</h2>
      <p>Так бывает после переустановки сервера. Но так же выглядит и подмена, когда вместо вашего сервера отвечает чужой. Пароль и ключ приложение не отправило.</p>
      <div className="keys">
        {([['Был подтверждён', expected], ['Отвечает сейчас', actual]] as const).map(([title, fingerprint]) => (
          <div key={title}>
            <span className="thumb">
              <SeaMap seed={fingerprint} small className="" />
            </span>
            <b>{title}</b>
            <span className="mono">{spaced(fingerprint)}</span>
          </div>
        ))}
      </div>
      <p>Узнайте новый отпечаток у хостинга или администратора и сравните его с нижним.</p>
      <label className="check">
        <input type="checkbox" checked={compared} onChange={(event) => setComparedKey(event.target.checked ? actual : null)} />
        Новый отпечаток сверен и совпадает
      </label>
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="acts">
        <button type="button" className="btn" disabled={!compared || busy} onClick={() => void trust()}>
          Доверять новому ключу
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Закрыть
        </button>
      </div>
    </section>
  );
}
