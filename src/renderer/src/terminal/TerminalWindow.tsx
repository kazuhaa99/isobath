import { Monitor, RotateCw, Search, Server, Terminal as TerminalIcon, TriangleAlert, Unplug, X } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { PasteDialog } from './PasteDialog';
import { SearchBar } from './SearchBar';
import type { TerminalSession } from './session';

export interface TerminalTab {
  key: string;
  label: string;
  session: TerminalSession;
  title?: string | undefined;
  /** Вкладку можно закрыть. */
  onClose?: (() => void) | undefined;
}

interface Props {
  tabs: TerminalTab[];
  active: string;
  onSelect: (key: string) => void;
  /** Название сервера, к которому относятся серверные вкладки. */
  serverName?: string;
  /** Дополнительное действие в полосе «где выполняются команды». */
  offer?: ReactNode;
  /** Кнопки окна. */
  controls?: ReactNode;
  className?: string;
  onFocus?: () => void;
}

export function TerminalWindow({ tabs, active, onSelect, serverName = '', offer, controls, className = '', onFocus }: Props) {
  const tab = tabs.find(({ key }) => key === active) ?? tabs[0];
  if (!tab) return null;
  return (
    <section className={`win term${className}`} aria-label="PowerShell" onPointerDownCapture={onFocus} onFocusCapture={onFocus}>
      <div className="bar">
        <TerminalIcon className="i" aria-hidden="true" />
        <span className="name">PowerShell</span>
        <div className="tts" role="tablist" aria-label="Терминалы">
          {tabs.map(({ key, label, session, title, onClose }) => (
            <div key={key} role="presentation" className={`tt ${session.place.kind === 'local' ? 'loc' : 'srv'}`} aria-selected={key === tab.key}>
              <button type="button" role="tab" aria-selected={key === tab.key} title={title} onClick={() => onSelect(key)}>
                {session.place.kind === 'local' ? <Monitor className="i" aria-hidden="true" /> : <Server className="i" aria-hidden="true" />}
                <span className="ellipsis">{label}</span>
              </button>
              {onClose && (
                <button type="button" className="x" title="Закрыть терминал" aria-label={`Закрыть терминал ${label}`} onClick={onClose}>
                  <X className="i" aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>
        <span className="grow" />
        <button type="button" className="icon-btn" title="Найти, Ctrl+Shift+F" aria-label="Найти в терминале" onClick={() => tab.session.openSearch()}>
          <Search className="i" aria-hidden="true" />
        </button>
        {controls}
      </div>
      <TerminalBody key={tab.key} session={tab.session} serverName={serverName} offer={offer} />
    </section>
  );
}

function TerminalBody({ session, serverName, offer }: { session: TerminalSession; serverName: string; offer: ReactNode }) {
  const { status, pendingPaste, searchOpen, search } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const screen = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (screen.current ? session.attach(screen.current) : undefined), [session]);

  const local = session.place.kind === 'local';
  const where = local ? 'на этом компьютере' : `на сервере ${serverName}`;
  const lost = status.kind === 'lost';

  return (
    <>
      <div className={`where ${lost ? 'lost' : local ? 'loc' : 'srv'}`} role="status">
        {lost ? <Unplug className="i" aria-hidden="true" /> : local ? <Monitor className="i" aria-hidden="true" /> : <Server className="i" aria-hidden="true" />}
        {lost ? 'Связь потеряна. Ввод остановлен, прошлые команды не повторятся' : `Команды выполняются ${where}`}
        <span className="shell">{'title' in status ? status.title : ''}</span>
        {status.kind === 'running' && offer}
      </div>
      <div className="body">
        {searchOpen && <SearchBar session={session} result={search} />}
        <div className="screen" ref={screen} />
        {status.kind === 'exited' && (
          <div className="strip" role="status">
            <span>{status.exitCode ? `Терминал закрылся с кодом ${status.exitCode}` : 'Терминал закрыт'}</span>
            <button type="button" className="btn small" onClick={() => session.restart()}>
              <RotateCw className="i" aria-hidden="true" />
              Открыть снова
            </button>
          </div>
        )}
        {status.kind === 'failed' && (
          <div className="term-empty" role="alert">
            <TriangleAlert className="i" aria-hidden="true" />
            <h2>Терминал не открылся</h2>
            <p>{status.message}</p>
            <button type="button" className="btn" onClick={() => session.restart()}>
              Повторить
            </button>
          </div>
        )}
      </div>
      {pendingPaste !== null && <PasteDialog text={pendingPaste} where={where} onConfirm={() => session.confirmPaste()} onCancel={() => session.cancelPaste()} />}
    </>
  );
}
