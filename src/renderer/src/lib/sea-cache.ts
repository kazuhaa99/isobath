import { buildSea, drawSea, SEA_HEIGHT, SEA_WIDTH } from './sea';

/* Большая карта занимает около 12 МБ, поэтому держим только последние. */
const MAX_BITMAPS = 3;
const bitmaps = new Map<string, HTMLCanvasElement>();
const thumbnails = new Map<string, HTMLCanvasElement>();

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
  const ready = bitmaps.get(seed) ?? paint(seed, Math.min(2, Math.max(1.5, window.devicePixelRatio)), false);
  bitmaps.delete(seed);
  bitmaps.set(seed, ready);
  const [oldest] = bitmaps.keys();
  if (bitmaps.size > MAX_BITMAPS && oldest !== undefined) bitmaps.delete(oldest);
  return ready;
}

export function seaThumbnail(seed: string): HTMLCanvasElement {
  const ready = thumbnails.get(seed) ?? paint(seed, 0.125, true);
  thumbnails.set(seed, ready);
  return ready;
}
