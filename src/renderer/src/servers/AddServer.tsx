import { Check, Copy, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { serverDraft } from '../../../shared/schema';
import type { AuthMethod, CheckState, ImportCandidate, ServerDraft, ServerView } from '../../../shared/servers';
import { Field } from '../components/Field';
import { SecretForm } from '../components/SecretForm';
import { SeaMap } from '../components/SeaMap';
import { KeyChanged } from '../desk/ServerPanel';
import { hostKey, spaced } from '../lib/format';
import { serverStore } from './store';

interface Props {
  /** Сервер, который меняют. Пусто, если добавляют новый. */
  editing: ServerView | null;
  onDone: (id: string) => void;
  onCancel: () => void;
}

interface Form {
  name: string;
  group: string;
  host: string;
  port: string;
  user: string;
  auth: AuthMethod;
  keyPath: string;
}

const METHODS: [AuthMethod, string][] = [['key', 'По ключу'], ['agent', 'SSH-агент'], ['password', 'Пароль']];
const EMPTY: Form = { name: '', group: '', host: '', port: '22', user: '', auth: 'key', keyPath: '' };

const formOf = ({ name, group, host, port, user, auth, keyPath }: ServerView): Form => ({ name, group, host, port: String(port), user, auth, keyPath: keyPath ?? '' });

/** Что исправить в форме, по полям. */
function mistakes(form: Form): Partial<Record<keyof Form, string>> {
  const found: Partial<Record<keyof Form, string>> = {};
  if (!form.host.trim()) found.host = 'Укажите адрес: имя или IP';
  else if (/[\s/@]/.test(form.host.trim())) found.host = 'Только адрес, без имени пользователя и пути';
  if (!/^\d{1,5}$/.test(form.port) || Number(form.port) < 1 || Number(form.port) > 65535) found.port = 'От 1 до 65535';
  if (!form.user.trim()) found.user = 'Под каким именем входить на сервер';
  if (form.auth === 'key' && !form.keyPath.trim()) found.keyPath = 'Выберите файл ключа';
  return found;
}

function draftOf(form: Form): ServerDraft | null {
  const parsed = serverDraft.safeParse({
    name: form.name.trim() || form.host.trim(),
    group: form.group,
    host: form.host,
    port: Number(form.port),
    user: form.user,
    auth: form.auth,
    keyPath: form.auth === 'key' ? form.keyPath : null,
  });
  return parsed.success ? parsed.data : null;
}

export function AddServer({ editing, onDone, onCancel }: Props) {
  const [form, setForm] = useState<Form>(() => (editing ? formOf(editing) : EMPTY));
  const [showMistakes, setShowMistakes] = useState(false);
  const [candidates, setCandidates] = useState<ImportCandidate[] | null>(editing ? [] : null);
  const [check, setCheck] = useState<{ id: string; state: CheckState | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const checkId = useRef<string | null>(null);
  const wrong = showMistakes ? mistakes(form) : {};
  const groups = [...new Set((serverStore.get() ?? []).map(({ group }) => group).filter(Boolean))];

  useEffect(() => {
    if (!editing) void window.isobath.servers.importCandidates().then((result) => setCandidates(result.ok ? result.value : []));
  }, [editing]);

  useEffect(() => {
    const off = window.isobath.check.onChanged((id, state) => { if (id === checkId.current) setCheck({ id, state }); });
    return () => {
      off();
      if (checkId.current) void window.isobath.check.cancel(checkId.current);
    };
  }, []);

  /** Данные изменились, значит прошлая проверка уже ни о чём не говорит. */
  const change = (part: Partial<Form>): void => {
    setForm((old) => ({ ...old, ...part }));
    setProblem(null);
    if (!checkId.current) return;
    void window.isobath.check.cancel(checkId.current);
    checkId.current = null;
    setCheck(null);
  };

  const start = (): void => {
    const draft = Object.keys(mistakes(form)).length === 0 ? draftOf(form) : null;
    if (!draft) return setShowMistakes(true);
    const id = crypto.randomUUID();
    checkId.current = id;
    setProblem(null);
    setCheck({ id, state: null });
    void window.isobath.check.start(id, draft, editing?.id ?? null).then((result) => { if (!result.ok) setProblem(result.error.message); });
  };

  const save = async (): Promise<void> => {
    if (!check) return;
    const result = await window.isobath.check.save(check.id);
    if (!result.ok) return setProblem(result.error.message);
    checkId.current = null;
    onDone(result.value);
  };

  const field = (key: 'name' | 'group' | 'host' | 'port' | 'user', label: string, options: { hint?: string; mono?: boolean; list?: string } = {}) => (
    <Field label={label} {...options} mistake={wrong[key]} value={form[key]} onChange={(event) => change({ [key]: event.target.value })} />
  );

  /* Список из ~/.ssh/config стоит над полями: ждём его, чтобы форма не съехала вниз под рукой. */
  if (candidates === null) return <main className="add" aria-busy="true" />;

  return (
    <main className="add">
      <form
        className="add-l"
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <h1>{editing ? `Изменить ${editing.name}` : 'Новый сервер'}</h1>
        {candidates.length > 0 && (
          <div className="imports">
            <p>Найдены в ~/.ssh/config</p>
            <ul>
              {candidates.map((candidate) => {
                const chosen = form.name === candidate.name && form.host === candidate.host;
                return (
                <li key={candidate.name}>
                  <button
                    type="button"
                    disabled={candidate.blocked !== null}
                    aria-pressed={chosen}
                    onClick={() => change({ name: candidate.name, host: candidate.host, port: String(candidate.port), user: candidate.user, auth: candidate.keyPath ? 'key' : 'agent', keyPath: candidate.keyPath ?? '' })}
                  >
                    <b className="ellipsis">{candidate.name}</b>
                    {candidate.blocked ? <span className="why">{candidate.blocked}</span> : <span className="mono muted ellipsis">{`${candidate.user}@${candidate.host}`}</span>}
                    {chosen && <Check className="i" aria-hidden="true" />}
                  </button>
                </li>
                );
              })}
            </ul>
          </div>
        )}
        <div className="pair">
          {field('name', 'Название', { hint: 'Если пусто, будет адрес' })}
          {field('group', 'Группа', { list: 'groups', hint: 'Можно оставить пустым' })}
          <datalist id="groups">{groups.map((group) => <option key={group} value={group} />)}</datalist>
        </div>
        <div className="pair port">
          {field('host', 'Адрес', { mono: true })}
          {field('port', 'Порт', { mono: true })}
        </div>
        {field('user', 'Пользователь', { mono: true })}
        <div className="field">
          <span id="auth-label">Вход</span>
          <div className="choice" role="radiogroup" aria-labelledby="auth-label">
            {METHODS.map(([method, label]) => (
              <label key={method}>
                <input type="radio" name="auth" checked={form.auth === method} onChange={() => change({ auth: method })} />
                {label}
              </label>
            ))}
          </div>
        </div>
        {form.auth === 'key' && (
          <div className="with-button">
            <Field label="Файл ключа" mono hint="Сохранится только путь, сам ключ останется на месте" mistake={wrong.keyPath} value={form.keyPath} onChange={(event) => change({ keyPath: event.target.value })} />
            <button type="button" className="btn" onClick={() => void window.isobath.servers.pickKey().then((result) => { if (result.ok && result.value) change({ keyPath: result.value }); })}>
              Выбрать
            </button>
          </div>
        )}
        {form.auth === 'agent' && <p className="muted">Ключи отдаст SSH-агент этого компьютера. В приложение они не попадают.</p>}
        {form.auth === 'password' && <p className="muted">Пароль приложение спросит на шаге входа, когда ключ сервера уже подтверждён.</p>}
        <div className="acts">
          <button type="submit" className={check ? 'btn' : 'btn primary'}>
            Проверить
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Отменить
          </button>
        </div>
      </form>
      <div className="add-r">
        {check ? <Steps key={check.id} id={check.id} state={check.state} name={form.name.trim() || form.host.trim()} saveLabel={editing ? 'Сохранить' : 'Сохранить и открыть'} problem={problem} onSave={() => void save()} onCancel={onCancel} onProblem={setProblem} /> : <Intro />}
      </div>
    </main>
  );
}

const Intro = () => (
  <div className="intro">
    <h2>Что проверит приложение</h2>
    <ol>
      <li>Отвечает ли сервер.</li>
      <li>Тот ли это сервер: покажет отпечаток его ключа и подождёт вашего ответа.</li>
      <li>Пускает ли он вас.</li>
      <li>Есть ли у вас права администратора.</li>
    </ol>
    <p>До второго шага ни имя, ни пароль на сервер не отправляются.</p>
  </div>
);

type Mark = 'wait' | 'now' | 'done' | 'bad';

function Step({ mark, number, title, children }: { mark: Mark; number: number; title: string; children?: ReactNode }) {
  return (
    <li className={`step ${mark}`} aria-current={mark === 'now' ? 'step' : undefined}>
      <span className="dot">{mark === 'done' ? <Check className="i" aria-hidden="true" /> : mark === 'bad' ? <X className="i" aria-hidden="true" /> : number}</span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    </li>
  );
}

const ADMIN = {
  root: ['Вы вошли как root', 'Это полные права. Для обычной работы безопаснее отдельный пользователь.'],
  sudo: ['Права администратора есть', 'Пользователь может запускать команды через sudo. Само приложение sudo не запускает.'],
  none: ['Прав администратора нет', 'Работать можно, но часть папок будет закрыта, а карта диска окажется неполной.'],
} as const;

interface StepsProps {
  id: string;
  state: CheckState | null;
  name: string;
  saveLabel: string;
  problem: string | null;
  onSave: () => void;
  onCancel: () => void;
  onProblem: (message: string) => void;
}

function Steps({ id, state, name, saveLabel, problem, onSave, onCancel, onProblem }: StepsProps) {
  const { reach, key, login, admin } = state ?? { reach: { status: 'busy' as const }, key: { status: 'wait' as const }, login: { status: 'wait' as const }, admin: { status: 'wait' as const } };
  const trust = async (fingerprint: string): Promise<void> => {
    const result = await window.isobath.check.trust(id, fingerprint);
    if (!result.ok) onProblem(result.error.message);
  };

  return (
    <ol className="steps" aria-live="polite">
      {reach.status === 'fail' ? (
        <Step mark="bad" number={1} title="Сервер не ответил">
          <p>{reach.message}</p>
        </Step>
      ) : (
        <Step mark={reach.status === 'ok' ? 'done' : 'now'} number={1} title={reach.status === 'ok' ? 'Сервер отвечает' : 'Жду ответа сервера'}>
          {reach.status === 'ok' && <p className="num">{[`${reach.ms} мс`, reach.software].filter(Boolean).join(', ')}</p>}
        </Step>
      )}

      {key.status === 'ask' ? (
        <Step mark="now" number={2} title="Это точно ваш сервер?">
          <div className="key">
            <div className="pic">
              <SeaMap seed={key.fingerprint} />
            </div>
            <div className="in">
              <div>
                <p>Отпечаток SHA256, ключ {hostKey(key.type).name}</p>
                <p className="fp">{spaced(key.fingerprint)}</p>
              </div>
              <p>Сравните отпечаток с тем, что прислал хостинг или администратор.{hostKey(key.type).file && ' Если есть доступ к серверу другим путём, выполните на нём:'}</p>
              {hostKey(key.type).file && <Command text={`ssh-keygen -lf /etc/ssh/${hostKey(key.type).file}`} />}
              <p>Карта нарисована из этого ключа и станет фоном рабочего стола. Если ключ сменится, изменится и она, а приложение остановит подключение.</p>
              <div className="acts">
                <button type="button" className="btn primary" onClick={() => void trust(key.fingerprint)}>
                  Отпечаток совпадает
                </button>
                <button type="button" className="btn" onClick={onCancel}>
                  Отменить
                </button>
              </div>
            </div>
          </div>
        </Step>
      ) : key.status === 'changed' ? (
        <Step mark="bad" number={2} title="Ключ сервера изменился">
          <KeyChanged name={name} expected={key.expected} actual={key.actual} onClose={onCancel} onTrust={async () => { await trust(key.actual); return null; }} />
        </Step>
      ) : (
        <Step mark={key.status === 'ok' ? 'done' : 'wait'} number={2} title={key.status === 'ok' ? 'Ключ сервера подтверждён' : 'Ключ сервера'}>
          {key.status === 'ok' && <p className="mono">SHA256:{key.fingerprint}</p>}
        </Step>
      )}

      {login.status === 'ask' ? (
        <Step mark="now" number={3} title={login.secret === 'password' ? 'Нужен пароль' : 'Ключ защищён парольной фразой'}>
          <SecretForm key={String(login.wrong)} kind={login.secret} wrong={login.wrong} onSubmit={(secret, remember) => void window.isobath.check.secret(id, secret, remember)} />
        </Step>
      ) : login.status === 'fail' ? (
        <Step mark="bad" number={3} title="Войти не получилось">
          <p>{login.message}</p>
        </Step>
      ) : (
        <Step mark={login.status === 'ok' ? 'done' : login.status === 'busy' ? 'now' : 'wait'} number={3} title={{ ok: 'Вход выполнен', busy: 'Вхожу на сервер', wait: 'Вход' }[login.status]} />
      )}

      {admin.status === 'ok' ? (
        <Step mark="done" number={4} title={ADMIN[admin.level][0]}>
          <p>{ADMIN[admin.level][1]}</p>
          <div className="acts">
            <button type="button" className="btn primary" onClick={onSave}>
              {saveLabel}
            </button>
          </div>
        </Step>
      ) : (
        <Step mark={admin.status === 'busy' ? 'now' : 'wait'} number={4} title={admin.status === 'busy' ? 'Проверяю права' : 'Права администратора'} />
      )}
      {problem && (
        <li className="wrong" role="alert">
          {problem}
        </li>
      )}
    </ol>
  );
}

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="cmd">
      {text}
      <button
        type="button"
        className="icon-btn"
        title="Скопировать"
        aria-label={copied ? 'Скопировано' : 'Скопировать команду'}
        onClick={() => {
          void window.isobath.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="i" aria-hidden="true" /> : <Copy className="i" aria-hidden="true" />}
      </button>
    </div>
  );
}
