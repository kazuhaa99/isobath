import { ChevronRight, Container, Database, Folder, FolderOpen, Globe, KeyRound, LockKeyhole, type LucideIcon, ScrollText, Settings2 } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import type { PlaceKind } from '../../../shared/files';
import { byName, join, nameOf, visible } from '../lib/paths';
import type { Explorer, ExplorerSnapshot, FolderState } from './explorer';
import { HINTS } from './notes';
import { reveal, useReveal, useRows } from './useRows';

const PLACES: Record<PlaceKind, [LucideIcon, string]> = {
  settings: [Settings2, 'Настройки сайта'],
  sites: [Globe, 'Файлы сайта'],
  logs: [ScrollText, 'Журналы'],
  databases: [Database, 'Базы данных'],
  containers: [Container, 'Контейнеры'],
  keys: [KeyRound, 'Ключи'],
};

const ROW = 28;

interface Row {
  path: string;
  name: string;
  depth: number;
  locked: boolean;
  /** null – внутри точно нет папок. */
  open: boolean | null;
  position: number;
  siblings: number;
}

/** Раскрытые папки одним списком, сверху вниз. */
export function treeRows(folders: ReadonlyMap<string, FolderState>, open: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const visit = (path: string, name: string, depth: number, locked: boolean, position: number, siblings: number): void => {
    const state = folders.get(path);
    const inside = state?.entries?.filter(({ kind }) => kind === 'folder').sort((a, b) => byName.compare(a.name, b.name));
    const closed = locked || state?.problem?.code === 'no-access';
    const leaf = closed || inside?.length === 0;
    rows.push({ path, name, depth, locked: closed, open: leaf ? null : open.has(path), position, siblings });
    if (!leaf && open.has(path)) inside?.forEach((entry, index) => visit(join(path, entry.name), entry.name, depth + 1, entry.locked, index + 1, inside.length));
  };
  visit('/', '/', 0, false, 1, 1);
  return rows;
}

export function Sidebar({ explorer, state }: { explorer: Explorer; state: ExplorerSnapshot }) {
  const { places, folders, open, path } = state;
  const area = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => treeRows(folders, open), [folders, open]);
  const { first, last } = useRows(area, box, rows.length, ROW);
  const current = rows.findIndex((row) => row.path === path);

  /* Новые строки проявляются, только если папку раскрыли, а не при прокрутке. */
  const known = useRef(new Set<string>());
  const settled = useRef(false);
  const fresh = useMemo(() => (settled.current ? new Set(rows.filter((row) => !known.current.has(row.path)).map((row) => row.path)) : new Set<string>()), [rows]);
  useEffect(() => {
    known.current = new Set(rows.map((row) => row.path));
    settled.current = rows.length > 1;
  }, [rows]);

  /* В самом начале важнее быстрые места наверху, чем своя папка в дереве. */
  useReveal(area, box, state.canBack ? current : -1, ROW);

  /* Папка у нижнего края раскрылась бы за ним: показываем её содержимое, но не прячем её саму. */
  const unfolding = useRef<string | null>(null);
  useEffect(() => {
    const at = rows.findIndex((row) => row.path === unfolding.current);
    const parent = rows[at];
    if (!parent || !rows[at + 1] || (rows[at + 1]?.depth ?? 0) <= parent.depth) return;
    unfolding.current = null;
    let end = at + 1;
    while ((rows[end + 1]?.depth ?? 0) > parent.depth) end += 1;
    reveal(area.current, box.current, end, ROW);
    reveal(area.current, box.current, at, ROW);
  }, [rows]);
  const toggle = (row: Row): void => {
    unfolding.current = row.open ? null : row.path;
    explorer.toggle(row.path);
  };

  const onKey = (event: KeyboardEvent): void => {
    const row = rows[current];
    const go = (next: Row | undefined): void => { if (next) explorer.go(next.path); };
    if (event.key === 'ArrowDown') go(rows[current + 1]);
    else if (event.key === 'ArrowUp') go(rows[current - 1]);
    else if (event.key === 'Home') go(rows[0]);
    else if (event.key === 'End') go(rows.at(-1));
    else if (event.key === 'ArrowRight' && row?.open === false) toggle(row);
    else if (event.key === 'ArrowRight' && row?.open) go(rows[current + 1]);
    else if (event.key === 'ArrowLeft' && row?.open) toggle(row);
    else if (event.key === 'ArrowLeft') go(rows.slice(0, Math.max(0, current)).findLast(({ depth }) => depth === (row?.depth ?? 0) - 1));
    else return;
    event.preventDefault();
  };

  const repeated = (kind: PlaceKind): boolean => places.filter((place) => place.kind === kind).length > 1;

  return (
    <nav className="side" aria-label="Папки" ref={area}>
      {places.length > 0 && (
        <>
          <h3>Быстрые места</h3>
          {places.map(({ kind, path: target }) => {
            const [Icon, label] = PLACES[kind];
            return (
              <button key={target} type="button" className="row" title={target} aria-current={target === path} onClick={() => explorer.go(target)}>
                <Icon className="i" aria-hidden="true" />
                {label}
                {repeated(kind) && <span className="hint ellipsis">{nameOf(target)}</span>}
              </button>
            );
          })}
        </>
      )}
      <h3 id="tree-title">Все папки</h3>
      <div
        className="tree"
        role="tree"
        aria-labelledby="tree-title"
        tabIndex={0}
        aria-activedescendant={current >= first && current < last ? `tree-${current}` : undefined}
        ref={box}
        style={{ height: rows.length * ROW }}
        onKeyDown={onKey}
      >
        {rows.slice(first, last).map((row, offset) => {
          const index = first + offset;
          const Icon = row.locked ? LockKeyhole : row.open ? FolderOpen : Folder;
          return (
            <div
              key={row.path}
              id={`tree-${index}`}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-posinset={row.position}
              aria-setsize={row.siblings}
              aria-expanded={row.open ?? undefined}
              aria-selected={row.path === path}
              className={`node${fresh.has(row.path) ? ' fresh' : ''}`}
              style={{ transform: `translateY(${index * ROW}px)` }}
              title={row.path}
              onClick={() => (row.path === path && row.open !== null ? toggle(row) : explorer.go(row.path))}
            >
              <div className="row" style={{ paddingInlineStart: 4 + Math.min(row.depth, 12) * 16 }}>
                <span
                  className="twist"
                  onClick={(event) => {
                    if (row.open === null) return;
                    event.stopPropagation();
                    toggle(row);
                  }}
                >
                  {row.open !== null && <ChevronRight className="i" aria-hidden="true" />}
                </span>
                <Icon className="i" aria-hidden="true" />
                <span className="ellipsis">{visible(row.name)}</span>
                {HINTS[row.path] && <span className="hint ellipsis">{HINTS[row.path]}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
