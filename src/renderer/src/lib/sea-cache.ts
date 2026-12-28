import { buildSea, drawSea, SEA_HEIGHT, SEA_WIDTH } from './sea';

/* Большая карта занимает около 12 МБ, поэтому держим только последние. */
const MAX_BITMAPS = 3;
const bitmaps = new Map<string, HTMLCanvasElement>();
const thumbnails = new Map<string, HTMLCanvasElement>();

/** Цвета карты зависят от темы, поэтому у каждой темы своя картинка. */
const keyOf = (seed: string): string => `${matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}:${seed}`;

function paint(seed: string, scale: number, small: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SEA_WIDTH * scale;
  canvas.height = SEA_HEIGHT * scale;
  const context = canvas.getContext('2d');
  if (context) {
    context.scale(scale, scale);
    drawSea(context, buildSea(seed), small);
  }
  return canvas;
}

export function seaBitmap(seed: string): HTMLCanvasElement {
  const key = keyOf(seed);
  const ready = bitmaps.get(key) ?? paint(seed, Math.min(2, Math.max(1.5, window.devicePixelRatio)), false);
  bitmaps.delete(key);
  bitmaps.set(key, ready);
  const [oldest] = bitmaps.keys();
  if (bitmaps.size > MAX_BITMAPS && oldest !== undefined) bitmaps.delete(oldest);
  return ready;
}

export function seaThumbnail(seed: string): HTMLCanvasElement {
  const key = keyOf(seed);
  const ready = thumbnails.get(key) ?? paint(seed, 0.125, true);
  thumbnails.set(key, ready);
  return ready;
}
