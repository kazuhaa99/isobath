import type { ScanEntry } from '../../../shared/disk';
import type { DiskCategory } from '../../../shared/servers';
import { join, nameOf, parentOf } from '../lib/paths';
import { aboutOf, categoryOf, SPLIT } from './known';

export interface Node {
  path: string;
  /** Размер от du. Пусто, пока папка ещё считается: тогда известны только её части. */
  size: number | null;
  children: Node[];
}

/** Папки из вывода du. Внутренние приходят раньше внешних, поэтому недостающие создаём сами. */
export function buildTree(entries: readonly ScanEntry[], mount: string): Node {
  const root: Node = { path: mount, size: null, children: [] };
  const nodes = new Map([[mount, root]]);
  const node = (path: string): Node | null => {
    const ready = nodes.get(path);
    if (ready) return ready;
    const above = parentOf(path);
    const parent = above === null ? null : node(above);
    if (!parent) return null;
    const made: Node = { path, size: null, children: [] };
    nodes.set(path, made);
    parent.children.push(made);
    return made;
  };
  for (const [path, size] of entries) {
    const found = node(path);
    if (found) found.size = size;
  }
  return root;
}

/** Сколько уже подсчитано внутри папки. */
export const weight = (node: Node): number => node.size ?? node.children.reduce((sum, child) => sum + weight(child), 0);

export interface Tile {
  key: string;
  /** Пусто у «остального»: за ним нет одной папки. */
  path: string | null;
  name: string;
  size: number;
  category: DiskCategory;
  inside: { name: string; size: number }[];
}

const FILES: Record<string, string> = { '/': 'Файлы в корне диска' };

/** Что внутри папки: вложенные папки и остаток, то есть её собственные файлы и мелочь. */
function parts(node: Node): { name: string; size: number }[] {
  if (!node.children.length) return [];
  const inside = node.children.map((child) => ({ name: nameOf(child.path), size: weight(child) }));
  const rest = weight(node) - inside.reduce((sum, { size }) => sum + size, 0);
  return rest > 0 ? [...inside, { name: 'Остальное', size: rest }] : inside;
}

/** Прямоугольники карты. at – папка, в которую вошли, или пусто для всего диска. */
export function tilesOf(root: Node, at: Node | null): Tile[] {
  const tiles: Tile[] = [];
  const tile = (node: Node, name: string): void => {
    tiles.push({ key: node.path, path: node.path, name, size: weight(node), category: categoryOf(node.path), inside: parts(node) });
  };
  const rest = (node: Node, name: string): void => {
    if (node.size === null) return;
    const size = node.size - node.children.reduce((sum, child) => sum + weight(child), 0);
    if (size > 0) tiles.push({ key: `${node.path}\0`, path: null, name, size, category: categoryOf(node.path), inside: [] });
  };
  if (at) {
    for (const child of at.children) tile(child, nameOf(child.path));
    rest(at, at.children.length ? 'Файлы и мелкие папки' : 'Файлы');
    return gather(tiles);
  }
  const visit = (node: Node): void => {
    if (node === root || (SPLIT.has(node.path) && node.children.length)) {
      node.children.forEach(visit);
      rest(node, FILES[node.path] ?? `Остальное в ${node.path}`);
    } else tile(node, aboutOf(node.path).name);
  };
  visit(root);
  return gather(tiles);
}

/** Самые мелкие собираем по видам: отдельно их всё равно не видно и не нажать. */
function gather(tiles: Tile[]): Tile[] {
  const total = tiles.reduce((sum, { size }) => sum + size, 0);
  const small = tiles.filter(({ size }) => size < total * 0.004);
  const kept = tiles.filter(({ size }) => size >= total * 0.004);
  const groups = new Map<DiskCategory, number>();
  for (const { category, size } of small) groups.set(category, (groups.get(category) ?? 0) + size);
  for (const [category, size] of groups) if (size > 0) kept.push({ key: `small\0${category}`, path: null, name: 'Мелкие папки', size, category, inside: [] });
  return kept.sort((a, b) => b.size - a.size);
}

export function findNode(root: Node, path: string): Node | null {
  if (path === root.path) return root;
  let at: Node | undefined = root;
  for (const part of path.slice(root.path === '/' ? 0 : root.path.length).split('/').filter(Boolean)) {
    const next: string = join(at.path, part);
    at = at.children.find((child) => child.path === next);
    if (!at) return null;
  }
  return at;
}
