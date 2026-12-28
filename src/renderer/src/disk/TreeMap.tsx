import { hierarchy, treemap } from 'd3-hierarchy';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DiskCategory } from '../../../shared/servers';
import { bytes } from '../lib/format';
import { between, type Box, play } from '../lib/motion';
import { visible } from '../lib/paths';
import { categoryName } from '../servers/DiskBar';
import type { Tile } from './tree';

interface Props {
  tiles: Tile[];
  /** Сколько ещё не подсчитано. 0, когда подсчёт закончен. */
  pending: number;
  selected: string | null;
  /** Папка, внутрь которой вошли: вся карта одного цвета. */
  at: string | null;
  onSelect: (path: string) => void;
  onEnter: (path: string) => void;
}

interface Group {
  tile?: Tile | 'pending';
  children?: Group[];
}

interface Placed {
  tile: Tile | 'pending';
  box: Box;
}

const NARROW = '400 12px "IBM Plex Sans"';
const MEDIUM = '500 13px "IBM Plex Sans"';
const pen = document.createElement('canvas').getContext('2d');
const widths = new Map<string, number>();

function widthOf(text: string, font: string): number {
  const key = font + text;
  const ready = widths.get(key);
  if (ready !== undefined || !pen) return ready ?? 0;
  pen.font = font;
  const { width } = pen.measureText(text);
  if (widths.size > 5000) widths.clear();
  widths.set(key, width);
  return width;
}

function layout(tiles: Tile[], pending: number, at: string | null, width: number, height: number): Placed[] {
  const groups = new Map<DiskCategory, Group[]>();
  for (const tile of tiles) groups.set(tile.category, [...(groups.get(tile.category) ?? []), { tile }]);
  const inner: Group[] = at === null ? [...groups.values()].map((children) => ({ children })) : tiles.map((tile) => ({ tile }));
  if (pending > 0) inner.push({ tile: 'pending' });
  const root = hierarchy<Group>({ children: inner })
    .sum(({ tile }) => (!tile ? 0 : tile === 'pending' ? pending : tile.size))
    .sort((a, b) => Number(a.data.tile === 'pending') - Number(b.data.tile === 'pending') || (b.value ?? 0) - (a.value ?? 0));
  const drawn = treemap<Group>().size([width, height]).paddingInner((node) => (node.depth || at !== null ? 2 : 4)).round(true)(root);
  return drawn.leaves().flatMap(({ data, x0, y0, x1, y1 }) => (data.tile ? [{ tile: data.tile, box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }] : []));
}

const keyOf = (tile: Tile | 'pending'): string => (tile === 'pending' ? 'pending' : tile.key);

/** Площадь прямоугольника равна размеру папки. */
export function TreeMap({ tiles, pending, selected, at, onSelect, onEnter }: Props) {
  const map = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = map.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const placed = useMemo(() => (size.width && size.height ? layout(tiles, pending, at, size.width, size.height) : []), [tiles, pending, at, size]);

  /* Карта растёт по мере подсчёта: каждый прямоугольник едет со старого места на новое. */
  const before = useRef<{ at: string | null; size: typeof size; boxes: Map<string, Box> }>({ at: null, size, boxes: new Map() });
  useLayoutEffect(() => {
    const { boxes, at: was, size: old } = before.current;
    const next = new Map(placed.map(({ tile, box }) => [keyOf(tile), box]));
    before.current = { at, size, boxes: next };
    if (!boxes.size || !next.size) return;
    const element = map.current;
    if (!element) return;
    if (was !== at) {
      /* Вход: прямоугольник папки раскрывается на всю карту. Выход – обратно. */
      const door = at !== null ? boxes.get(at) : next.get(was ?? '');
      const sheet = element.querySelector('.sheet-in');
      const whole = { x: 0, y: 0, width: size.width, height: size.height };
      if (door && sheet) play(sheet, at !== null ? [{ transform: between(door, whole) }, { transform: 'none' }] : [{ transform: between({ x: 0, y: 0, width: whole.width ** 2 / Math.max(1, door.width), height: whole.height ** 2 / Math.max(1, door.height) }, whole), opacity: 0 }, { transform: 'none', opacity: 1 }], 'slow');
      return;
    }
    if (old.width !== size.width || old.height !== size.height) return;
    for (const node of element.querySelectorAll<HTMLElement>('[data-key]')) {
      const key = node.dataset['key'] ?? '';
      const from = boxes.get(key);
      const to = next.get(key);
      if (!to) continue;
      if (!from) play(node, [{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], 'base');
      else if (from.x !== to.x || from.y !== to.y || from.width !== to.width || from.height !== to.height) {
        const [fill, label] = node.children;
        if (fill) play(fill, [{ transform: between(from, to) }, { transform: 'none' }], 'slow');
        if (label) play(label, [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }], 'slow');
      }
    }
  }, [placed, at, size]);

  return (
    <div className="map" ref={map} role="group" aria-label="Папки по размеру">
      <div className="sheet-in">
        {placed.map(({ tile, box }) => (
          <TileView key={keyOf(tile)} tile={tile} box={box} pending={pending} pressed={tile !== 'pending' && tile.path !== null && tile.path === selected} onSelect={onSelect} onEnter={onEnter} />
        ))}
      </div>
    </div>
  );
}

function TileView({ tile, box, pending, pressed, onSelect, onEnter }: { tile: Tile | 'pending'; box: Box; pending: number; pressed: boolean; onSelect: (path: string) => void; onEnter: (path: string) => void }) {
  const waiting = tile === 'pending';
  const name = waiting ? 'Ещё не подсчитано' : visible(tile.name);
  const size = bytes(waiting ? pending : tile.size);
  const { width, height } = box;
  const room = width - 16;
  const one = widthOf(name, MEDIUM) <= room;
  const two = !one && height > 62 && Math.max(...name.split(' ').map((word) => widthOf(word, MEDIUM))) <= room && widthOf(name, MEDIUM) <= room * 1.7;
  const named = height > 26 && (one || two);
  const sized = height > (named ? (two ? 62 : 44) : 26) && widthOf(size, NARROW) <= room;
  const inner = (
    <>
      <span className="fill" />
      <span className="lb">
        {named && <span className={two ? 'two' : ''}>{`${name} `}</span>}
        {sized && <small className="num">{size}</small>}
        {!waiting && !two && <Inside tile={tile} width={width} height={height} />}
      </span>
    </>
  );
  const common = { 'data-key': keyOf(tile), title: `${name}, ${size}`, style: { left: box.x, top: box.y, width, height } };
  if (waiting || tile.path === null) return <div {...common} className={`tile ${waiting ? 'pending' : `c-${tile.category}`}`}>{inner}</div>;
  const { path } = tile;
  return (
    <button
      {...common}
      type="button"
      className={`tile c-${tile.category}`}
      aria-pressed={pressed}
      aria-label={`${name} ${size}, ${categoryName(tile.category)}`}
      onClick={() => onSelect(path)}
      onDoubleClick={() => onEnter(path)}
    >
      {inner}
    </button>
  );
}

/** Крупные части папки прямо внутри её прямоугольника. */
function Inside({ tile: { inside }, width, height }: { tile: Tile; width: number; height: number }) {
  if (inside.length < 2 || width < 150 || height < 130) return null;
  const root = hierarchy<{ name?: string; size?: number; children?: { name: string; size: number }[] }>({ children: inside }).sum((part) => part.size ?? 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const drawn = treemap<(typeof root)['data']>().size([width - 12, height - 54]).paddingInner(2).round(true)(root);
  return (
    <span className="kin" aria-hidden="true">
      {drawn.leaves().map(({ data, x0, y0, x1, y1 }, index) => {
        const name = visible(data.name ?? '');
        if (x1 - x0 < 3 || y1 - y0 < 3) return null;
        return (
          /* Подпись рисует CSS: для чтения с экрана имя папки уже есть у самой кнопки. */
          <i key={index} data-name={y1 - y0 > 24 && widthOf(name, NARROW) < x1 - x0 - 14 ? name : ''} style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }} />
        );
      })}
    </span>
  );
}
