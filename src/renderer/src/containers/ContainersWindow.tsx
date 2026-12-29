import { Container as ContainerIcon, LockKeyhole, Play, RefreshCw, RotateCw, ScrollText, ShieldCheck, Square, Terminal, TriangleAlert, Unplug, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Container, ContainerAction, ContainersView } from '../../../shared/containers';
import { Confirm } from '../components/Confirm';
import { SudoDialog } from '../components/SudoDialog';
import type { Desk } from '../desk/desks';
import { Frame, type Place } from '../desk/Frame';
import { Empty } from '../explorer/Empty';
import { Slow } from '../explorer/FileViewer';
import { bytes, count, percent } from '../lib/format';
import { visible } from '../lib/paths';
import { cleanLog, describeContainer } from './status';

const NO_PROJECT = 'Без проекта';
const ACTIONS: Record<ContainerAction, { busy: string; title: string; text: string; action: string }> = {
  start: { busy: 'Запускаю', title: '', text: '', action: '' },
  stop: { busy: 'Останавливаю', title: 'Остановить', text: 'Всё, что он обслуживает, перестанет отвечать, пока вы не запустите его снова. Данные в томах останутся.', action: 'Остановить' },
  restart: { busy: 'Перезапускаю', title: 'Перезапустить', text: 'Несколько секунд он не будет отвечать, текущие соединения оборвутся.', action: 'Перезапустить' },
};

interface Props {
  place: Place;
  desk: Desk;
  serverId: string;
  serverName: string;
  online: boolean;
}

export function ContainersWindow({ place, desk, serverId, serverName, online }: Props) {
  const [view, setView] = useState<ContainersView | null>(null);
  const [busy, setBusy] = useState<ReadonlyMap<string, ContainerAction>>(new Map());
  const [asked, setAsked] = useState<{ container: Container; action: ContainerAction } | null>(null);
  const [problem, setProblem] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [sudo, setSudo] = useState<{ asking: boolean; wrong: boolean; busy: boolean }>({ asking: false, wrong: false, busy: false });

  useEffect(() => {
    if (!online) return undefined;
    const off = window.isobath.containers.onView((from, next) => { if (from === serverId) setView(next); });
    window.isobath.containers.watch(serverId, true);
    return () => {
      off();
      window.isobath.containers.watch(serverId, false);
    };
  }, [serverId, online]);

  const raise = async (password: string | null): Promise<void> => {
    setSudo((now) => ({ ...now, busy: true }));
    setProblem('');
    const result = await window.isobath.containers.raise(serverId, password);
    if (!result.ok) setProblem(result.error.message);
    setSudo({ asking: result.ok && result.value !== 'on', wrong: result.ok && result.value === 'wrong-password', busy: false });
    if (result.ok && result.value === 'on') setView(null);
  };

  const act = async ({ id }: Container, action: ContainerAction): Promise<void> => {
    setAsked(null);
    setProblem('');
    setBusy((now) => new Map(now).set(id, action));
    const result = await window.isobath.containers.act(serverId, id, action);
    setBusy((now) => new Map([...now].filter(([other]) => other !== id)));
    if (!result.ok) setProblem(result.error.message);
  };

  const list = view?.kind === 'list' ? view.list : [];
  const groups = [...Map.groupBy(list, ({ project }) => project ?? NO_PROJECT)].sort(([a], [b]) => Number(a === NO_PROJECT) - Number(b === NO_PROJECT) || a.localeCompare(b));
  const running = list.filter(({ state }) => state === 'running').length;
  const chosen = list.find(({ id }) => id === opened);

  return (
    <Frame place={place} name="Контейнеры" icon={<ContainerIcon className="i" aria-hidden="true" />} className="boxes">
      {!online && view && (
        <p className="stale" role="status">
          <Unplug className="i" aria-hidden="true" />
          Нет связи. Показано последнее, что было известно.
        </p>
      )}
      {view?.kind === 'list' && view.sudo && (
        <p className="note with-act admin" role="status">
          <ShieldCheck className="i" aria-hidden="true" />
          Docker открыт через sudo.
          <button type="button" className="reveal" onClick={() => { setView(null); void window.isobath.containers.lower(serverId); }}>
            Выключить
          </button>
        </p>
      )}
      {problem && (
        <p className="stale" role="alert">
          <TriangleAlert className="i" aria-hidden="true" />
          {problem}
          <button type="button" className="icon-btn" aria-label="Закрыть сообщение" onClick={() => setProblem('')}>
            <X className="i" aria-hidden="true" />
          </button>
        </p>
      )}
      <div className="boxes-in">
        <div className="boxes-list">
          {!view && (online ? <Slow title="Спрашиваю Docker" /> : <Empty icon={Unplug} title="Нет связи" text="Контейнеры появятся, когда сервер ответит." />)}
          {view?.kind === 'none' && <Empty icon={ContainerIcon} title="Docker на сервере не установлен" text="Когда он появится, контейнеры будут видны здесь. Закройте окно и откройте его снова." />}
          {view?.kind === 'down' && <Empty icon={TriangleAlert} bad title="Docker не отвечает" text={`${view.message} Приложение проверяет его каждые несколько секунд.`} />}
          {view?.kind === 'denied' && (
            <Empty icon={LockKeyhole} title="Нет прав на Docker" text="Ваш пользователь не входит в группу docker. Можно работать через sudo: приложение будет смотреть контейнеры, а запускать и останавливать – только по вашей кнопке.">
              <button type="button" className="btn primary" disabled={sudo.busy || !online} onClick={() => void raise(null)}>
                <ShieldCheck className="i" aria-hidden="true" />
                {sudo.busy ? 'Проверяю sudo' : 'Открыть через sudo'}
              </button>
            </Empty>
          )}
          {view?.kind === 'list' && !list.length && <Empty icon={ContainerIcon} title="Контейнеров нет" text="Docker работает, но ни одного контейнера на сервере не создано." />}
          {list.length > 0 && <p className="boxes-sum num" role="status">{`Работает ${running} из ${count(list.length, 'контейнера', 'контейнеров', 'контейнеров')}`}</p>}
          {groups.map(([project, members]) => (
            <section key={project} aria-label={project}>
              {(groups.length > 1 || project !== NO_PROJECT) && <h3>{visible(project)}</h3>}
              <ul>
                {members.map((one) => (
                  <Row key={one.id} container={one} busy={busy.get(one.id) ?? null} online={online} opened={one.id === opened} onOpen={() => setOpened(one.id === opened ? null : one.id)}
                    onAct={(action) => (action === 'start' ? void act(one, action) : setAsked({ container: one, action }))} />
                ))}
              </ul>
            </section>
          ))}
        </div>
        {chosen && view?.kind === 'list' && (
          <Journal key={chosen.id} serverId={serverId} container={chosen} online={online} onClose={() => setOpened(null)}
            onSuggest={(command) => desk.suggest(`${view.sudo ? 'sudo ' : ''}${command}`)} />
        )}
      </div>
      {asked && (
        <Confirm title={`${ACTIONS[asked.action].title} ${visible(asked.container.name)}?`} text={ACTIONS[asked.action].text} action={ACTIONS[asked.action].action} onConfirm={() => void act(asked.container, asked.action)} onCancel={() => setAsked(null)} />
      )}
      {sudo.asking && (
        <SudoDialog serverName={serverName} text="Приложение будет запускать docker от имени администратора: само только смотрит, а запускает и останавливает по вашей кнопке." wrong={sudo.wrong} busy={sudo.busy}
          onSubmit={(password) => void raise(password)} onCancel={() => setSudo({ asking: false, wrong: false, busy: false })} />
      )}
    </Frame>
  );
}

function Row({ container, busy, online, opened, onOpen, onAct }: { container: Container; busy: ContainerAction | null; online: boolean; opened: boolean; onOpen: () => void; onAct: (action: ContainerAction) => void }) {
  const { state, ports, cpu, memory } = container;
  const { mood, title, note } = describeContainer(container);
  const name = visible(container.name);
  const alive = state === 'running' || state === 'restarting' || state === 'paused';
  const disabled = busy !== null || !online;
  return (
    <li className={`box${opened ? ' on' : ''}`}>
      <button type="button" className="box-main" aria-expanded={opened} onClick={onOpen}>
        <i className={`st${mood === 'good' ? '' : mood === 'bad' ? ' lost' : ' off'}`} />
        <span className="box-name">
          <b className="ellipsis">{name}</b>
          <span className="mono muted ellipsis">{visible(container.image)}</span>
        </span>
        <span className="box-state">
          <span className={mood === 'bad' ? 'hot' : ''}>{busy ? ACTIONS[busy].busy : title}</span>
          <small className="muted ellipsis">{[note, ...ports].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="box-use num">
          <span>{cpu === null ? '' : percent(cpu)}</span>
          <small className="muted">{memory ? bytes(memory) : ''}</small>
        </span>
      </button>
      <span className="box-acts">
        {alive ? (
          <>
            <button type="button" className="icon-btn" disabled={disabled} title="Перезапустить" aria-label={`Перезапустить ${name}`} onClick={() => onAct('restart')}>
              <RotateCw className="i" aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn" disabled={disabled} title="Остановить" aria-label={`Остановить ${name}`} onClick={() => onAct('stop')}>
              <Square className="i" aria-hidden="true" />
            </button>
          </>
        ) : (
          <button type="button" className="icon-btn" disabled={disabled || state === 'removing'} title="Запустить" aria-label={`Запустить ${name}`} onClick={() => onAct('start')}>
            <Play className="i" aria-hidden="true" />
          </button>
        )}
      </span>
    </li>
  );
}

function Journal({ serverId, container, online, onClose, onSuggest }: { serverId: string; container: Container; online: boolean; onClose: () => void; onSuggest: (command: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState(0);
  const page = useRef<HTMLPreElement>(null);
  const { id, state } = container;
  /* В команду идёт только имя, которое разрешает сам Docker. */
  const name = /^[\w][\w.-]*$/.test(container.name) ? container.name : id.slice(0, 12);

  /* После запуска или остановки журнал тоже другой. */
  useEffect(() => {
    if (!online) return undefined;
    let gone = false;
    void window.isobath.containers.logs(serverId, id).then((result) => {
      if (gone) return;
      setProblem(result.ok ? '' : result.error.message);
      if (result.ok) setText(cleanLog(result.value));
    });
    return () => { gone = true; };
  }, [serverId, id, state, asked, online]);
  /* Важнее всего последние строки. */
  useLayoutEffect(() => { page.current?.scrollTo(0, page.current.scrollHeight); }, [text]);

  return (
    <section className="journal" aria-label={`Журнал ${visible(container.name)}`}>
      <div className="journal-bar">
        <ScrollText className="i" aria-hidden="true" />
        <b className="ellipsis">{visible(container.name)}</b>
        <span className="grow" />
        <button type="button" className="icon-btn" disabled={!online} title="Прочитать заново" aria-label="Прочитать журнал заново" onClick={() => setAsked(asked + 1)}>
          <RefreshCw className="i" aria-hidden="true" />
        </button>
        <button type="button" className="btn small quiet" disabled={!online} title="Подставить в терминал команду, которая показывает новые строки сразу" onClick={() => onSuggest(`docker logs -f --tail 100 ${name}`)}>
          <Terminal className="i" aria-hidden="true" />
          Следить
        </button>
        {state === 'running' && (
          <button type="button" className="btn small quiet" disabled={!online} title="Подставить команду, которая открывает оболочку внутри контейнера" onClick={() => onSuggest(`docker exec -it ${name} sh`)}>
            Войти внутрь
          </button>
        )}
        <button type="button" className="icon-btn" title="Закрыть журнал" aria-label="Закрыть журнал" onClick={onClose}>
          <X className="i" aria-hidden="true" />
        </button>
      </div>
      {problem ? <p className="stale" role="alert">{problem}</p> : <pre ref={page} tabIndex={0} aria-label="Последние строки журнала">{text === null ? 'Читаю журнал' : text.trimEnd() || 'Журнал пуст'}</pre>}
    </section>
  );
}
