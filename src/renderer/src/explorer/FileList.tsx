import { ArrowDown, ArrowUp, Copy, CornerDownRight, Download, FolderOpen, Terminal } from 'lucide-react';
import { type KeyboardEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { Entry } from '../../../shared/files';
import { bytes, count, shortMoment } from '../lib/format';
import { byName, join, visible } from '../lib/paths';
import type { Explorer } from './explorer';
import { iconOf } from './icons';
import { useReveal, useRows } from './useRows';

const ROW = 32;
const HEAD = 28;

type Column = 'name' | 'size' | 'changed';
interface Order {
  by: Column;
  down: boolean;
}


/** Папки всегда сверху, внутри – по выбранному столбцу, при равенстве по имени. */
export function sortEntries(entries: readonly Entry[], { by, down }: Order): Entry[] {
  const sign = down ? -1 : 1;
  return [...entries].sort((a, b) => {
    if ((a.kind === 'folder') !== (b.kind === 'folder')) return a.kind === 'folder' ? -1 : 1;
    const main = by === 'name' ? byName.compare(a.name, b.name) : by === 'size' && a.kind === 'folder' ? 0 : a[by] - b[by];
    return main * sign || byName.compare(a.name, b.name);
  });
}

interface Props {
  explorer: Explorer;
  path: string;
  entries: Entry[];
  selected: string | null;
  onTerminal: (folder: string) => void;
}

export function FileList({ explorer, path, entries, selected, onTerminal }: Props) {
  const [order, setOrder] = useState<Order>({ by: 'name', down: false });
  const sorted = useMemo(() => sortEntries(entries, order), [entries, order]);
  const area = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { first, last } = useRows(area, box, sorted.length, ROW);
  const current = useMemo(() => sorted.findIndex(({ name }) => name === selected), [sorted, selected]);
  const [menu, setMenu] = useState<{ entry: Entry; x: number; y: number } | null>(null);
  const typed = useRef({ text: '', at: 0 });

  useReveal(area, box, current, ROW, HEAD);

  const pick = (index: number): void => {
    const entry = sorted[Math.max(0, Math.min(sorted.length - 1, index))];
    if (entry) explorer.select(entry.name);
  };

  /** Набор первых букв переходит к имени, как в проводнике Windows. */
  const jump = (letter: string): void => {
    const now = Date.now();
    typed.current = { text: now - typed.current.at < 800 ? typed.current.text + letter : letter, at: now };
    const text = typed.current.text.toLocaleLowerCase('ru');
    const from = text.length > 1 ? current : current + 1;
    const match = (entry: Entry): boolean => entry.name.toLocaleLowerCase('ru').startsWith(text);
    const found = sorted.findIndex((entry, index) => index >= from && match(entry));
    pick(found >= 0 ? found : Math.max(current, sorted.findIndex(match)));
  };

  const onKey = (event: KeyboardEvent): void => {
    const page = Math.max(1, Math.floor((area.current?.clientHeight ?? 320) / ROW) - 2);
    const entry = sorted[current];
    if (event.key === 'ArrowDown') pick(current + 1);
    else if (event.key === 'ArrowUp') pick(current - 1);
    else if (event.key === 'PageDown') pick(current + page);
    else if (event.key === 'PageUp') pick(current - page);
    else if (event.key === 'Home') pick(0);
    else if (event.key === 'End') pick(sorted.length - 1);
    else if (event.key === 'Enter' && entry) explorer.openEntry(entry);
    else if (event.key === 'Backspace') explorer.up();
    else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) jump(event.key);
    else return;
    event.preventDefault();
  };

  const showMenu = (event: MouseEvent): void => {
    event.preventDefault();
    const row = (event.target as Element).closest<HTMLElement>('[data-index]');
    const index = row ? Number(row.dataset['index']) : current;
    const entry = sorted[index];
    if (!entry) return;
    explorer.select(entry.name);
    if (row) return setMenu({ entry, x: event.clientX, y: event.clientY });
    /* Клавиша меню: показываем рядом с выбранной строкой. */
    const at = box.current?.getBoundingClientRect();
    setMenu({ entry, x: (at?.left ?? 0) + 40, y: (at?.top ?? 0) + (index + 1) * ROW });
  };

  const heading = (by: Column, label: string) => (
    <button type="button" aria-pressed={order.by === by} title={`Упорядочить: ${label.toLowerCase()}`} onClick={() => setOrder((now) => ({ by, down: now.by === by ? !now.down : by !== 'name' }))}>
      {label}
      {order.by === by && (order.down ? <ArrowDown className="i" aria-hidden="true" /> : <ArrowUp className="i" aria-hidden="true" />)}
    </button>
  );

  return (
    <div className="list" ref={area}>
      <div className="head">
        {heading('name', 'Имя')}
        {heading('size', 'Размер')}
        {heading('changed', 'Изменён')}
        <span className="own">Владелец</span>
      </div>
      <div
        className="items"
        role="listbox"
        tabIndex={0}
        aria-label={`${path}, ${count(sorted.length, 'строка', 'строки', 'строк')}`}
        aria-activedescendant={current >= first && current < last ? `item-${current}` : undefined}
        ref={box}
        style={{ height: sorted.length * ROW }}
        onKeyDown={onKey}
        onContextMenu={showMenu}
      >
        {sorted.slice(first, last).map((entry, offset) => {
          const index = first + offset;
          const Icon = iconOf(entry);
          return (
            <div
              key={entry.name}
              id={`item-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === current}
              aria-posinset={index + 1}
              aria-setsize={sorted.length}
              className="item"
              style={{ transform: `translateY(${index * ROW}px)` }}
              onClick={() => explorer.select(entry.name)}
              onDoubleClick={() => explorer.openEntry(entry)}
            >
              <span className="nm">
                <Icon className={`i${entry.kind === 'folder' && !entry.locked ? ' dir' : ''}`} aria-hidden="true" />
                <span className="ellipsis" title={visible(entry.name)}>{visible(entry.name)}</span>
                {entry.link && <CornerDownRight className="i lnk" aria-label={entry.link === 'ok' ? 'ссылка' : 'ссылка в никуда'} />}
              </span>
              <span className="num">{entry.kind === 'file' ? bytes(entry.size) : ''}</span>
              <span className="num ellipsis">{shortMoment(entry.changed)}</span>
              <span className="own ellipsis">{entry.owner}</span>
            </div>
          );
        })}
      </div>
      {menu && <RowMenu {...menu} path={join(path, menu.entry.name)} explorer={explorer} onTerminal={onTerminal} onClose={() => setMenu(null)} />}
    </div>
  );
}

function RowMenu({ entry, x, y, path, explorer, onTerminal, onClose }: { entry: Entry; x: number; y: number; path: string; explorer: Explorer; onTerminal: (folder: string) => void; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    element.showPopover();
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
    element.querySelector('button')?.focus();
  }, [x, y]);

  const item = (Icon: typeof Copy, label: string, action: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        menu.current?.hidePopover();
        action();
      }}
    >
      <Icon className="i" aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <div
      ref={menu}
      popover="auto"
      role="menu"
      className="menu at"
      onToggle={(event) => { if (event.newState === 'closed') onClose(); }}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = [...(menu.current?.querySelectorAll('button') ?? [])];
        buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length]?.focus();
      }}
    >
      {item(FolderOpen, 'Открыть', () => explorer.openEntry(entry))}
      {entry.kind === 'file' && item(Download, 'Скачать', () => void explorer.download(path))}
      {entry.kind === 'folder' && item(Terminal, 'Открыть терминал здесь', () => onTerminal(path))}
      {item(Copy, 'Скопировать путь', () => void window.isobath.clipboard.writeText(path))}
    </div>
  );
}
