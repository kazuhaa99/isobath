/** Расстановка окон на столе. Без React: только числа. */

export const WINDOWS = ['explorer', 'terminal', 'load', 'disk', 'containers', 'git'] as const;
export type DeskWindow = (typeof WINDOWS)[number];
/** Эти окна делят стол без наложения. Остальные закрыты, пока их не попросят, и ложатся поверх. */
export const TILED: readonly DeskWindow[] = ['explorer', 'terminal', 'load', 'disk'];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

/** open – на столе, min – свёрнуто в свою кнопку, closed – закрыто. */
export type Shown = 'open' | 'min' | 'closed';

export interface Placed {
  shown: Shown;
  /** Доли стола, чтобы расстановка пережила смену размера. Пусто – место по умолчанию. */
  rect: Rect | null;
}

export interface Layout {
  windows: Record<DeskWindow, Placed>;
  /** Кто над кем: последний – сверху. */
  order: DeskWindow[];
  /** Окно во весь стол. */
  large: DeskWindow | null;
}

export const MIN: Size = { w: 360, h: 200 };

const placed = (shown: Shown = 'open'): Placed => ({ shown, rect: null });

export const homeLayout = (): Layout => ({
  windows: { explorer: placed(), terminal: placed(), load: placed(), disk: placed(), containers: placed('closed'), git: placed('closed') },
  order: ['git', 'containers', 'disk', 'load', 'explorer', 'terminal'],
  large: null,
});

/** Исходная раскладка: слева проводник и терминал, справа карта диска и нагрузка. */
export function homeRect(window: DeskWindow, area: Size): Rect {
  if (!TILED.includes(window)) {
    const shift = window === 'git' ? 32 : 0;
    const w = Math.round(Math.min(area.w - 24, Math.max(MIN.w, area.w * 0.66)));
    const h = Math.round(Math.min(area.h - 24, Math.max(MIN.h, area.h * 0.72)));
    return { w, h, x: Math.min(area.w - w, Math.round((area.w - w) / 2) + shift), y: Math.min(area.h - h, Math.round((area.h - h) / 2) + shift) };
  }
  const margin = area.h < 680 ? 12 : 24;
  const gap = area.h < 680 ? 12 : 16;
  const inner = { w: area.w - 2 * margin - gap, h: area.h - 2 * margin - gap };
  const left = Math.round(inner.w * 0.585);
  const top = Math.round(inner.h * (window === 'explorer' || window === 'terminal' ? 0.56 : 0.53));
  const onLeft = window === 'explorer' || window === 'terminal';
  const above = window === 'explorer' || window === 'disk';
  return {
    x: onLeft ? margin : margin + left + gap,
    y: above ? margin : margin + top + gap,
    w: onLeft ? left : inner.w - left,
    h: above ? top : inner.h - top,
  };
}

const between = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Окно нельзя потерять за краем: заголовок всегда можно ухватить. */
export function clampRect(rect: Rect, area: Size): Rect {
  const w = between(rect.w, Math.min(MIN.w, area.w), area.w);
  const h = between(rect.h, Math.min(MIN.h, area.h), area.h);
  return { w, h, x: between(rect.x, Math.min(0, 120 - w), Math.max(0, area.w - 120)), y: between(rect.y, 0, Math.max(0, area.h - 36)) };
}

export function rectOf(layout: Layout, window: DeskWindow, area: Size): Rect {
  if (layout.large === window) return { x: 8, y: 8, w: area.w - 16, h: area.h - 16 };
  const { rect } = layout.windows[window];
  if (!rect) return homeRect(window, area);
  return clampRect({ x: rect.x * area.w, y: rect.y * area.h, w: rect.w * area.w, h: rect.h * area.h }, area);
}

export const toShares = (rect: Rect, area: Size): Rect => ({ x: rect.x / area.w, y: rect.y / area.h, w: rect.w / area.w, h: rect.h / area.h });

const isShare = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 5;

/** Сохранённая расстановка. Что не разобралось, встаёт на место по умолчанию. */
export function readLayout(text: string | null): Layout {
  const home = homeLayout();
  if (!text) return home;
  let raw: { windows?: Record<string, { shown?: unknown; rect?: Partial<Rect> | null } | undefined>; order?: unknown; large?: unknown };
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    return home;
  }
  for (const window of WINDOWS) {
    const saved = raw?.windows?.[window];
    if (saved?.shown === 'open' || saved?.shown === 'min' || saved?.shown === 'closed') home.windows[window].shown = saved.shown;
    const { x, y, w, h } = saved?.rect ?? {};
    if (isShare(x) && isShare(y) && isShare(w) && isShare(h)) home.windows[window].rect = { x, y, w, h };
  }
  /* В записи прежней версии новых окон нет: кладём их под остальные. */
  if (Array.isArray(raw?.order)) {
    const saved = WINDOWS.filter((window) => (raw.order as unknown[]).includes(window));
    if (saved.length === raw.order.length && TILED.every((window) => saved.includes(window))) home.order = [...WINDOWS.filter((window) => !saved.includes(window)), ...(raw.order as DeskWindow[])];
  }
  if (WINDOWS.includes(raw?.large as DeskWindow)) home.large = raw.large as DeskWindow;
  return home;
}
