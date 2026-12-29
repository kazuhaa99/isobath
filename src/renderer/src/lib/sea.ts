import { contours } from 'd3-contour';

/** Карта глубин из строки. Одна строка всегда даёт один рисунок, другая строка – другой. */

export const SEA_WIDTH = 1440;
export const SEA_HEIGHT = 900;
const COLS = 160;
const ROWS = 100;
const GRID = 24;
const LEVELS = [0.12, 0.22, 0.32, 0.43, 0.54, 0.64, 0.74, 0.83, 0.91, 0.97];

export interface Sea {
  /** Контуры от мелкого к глубокому, в виде путей SVG. */
  paths: string[];
  depths: { x: number; y: number; metres: number }[];
}

function randomFrom(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (n: number): number => ((n % GRID) + GRID) % GRID;

export function buildSea(seed: string): Sea {
  const random = randomFrom(seed);
  const grid = Array.from({ length: GRID * GRID }, random);
  const offset = random() * 6;
  const tilt = random() * Math.PI * 2;

  const noise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = smooth(x - xi);
    const v = smooth(y - yi);
    const at = (a: number, b: number): number => grid[wrap(b) * GRID + wrap(a)] ?? 0;
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };

  /* Каждый слой повёрнут на свой угол, иначе на карте проступают прямые линии сетки. */
  const layer = (x: number, y: number, scale: number, angle: number): number => {
    const [cos, sin] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
    return noise(x * cos - y * sin + offset, x * sin + y * cos + offset);
  };

  const values: number[] = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const slope = (x / COLS - 0.5) * Math.cos(tilt) + (y / ROWS - 0.5) * Math.sin(tilt);
      values.push(layer(x, y, 1 / 32, tilt) * 0.62 + layer(x, y, 1 / 15, tilt + 1) * 0.26 + layer(x, y, 1 / 7.5, tilt + 2) * 0.07 + slope * 0.16);
    }
  }

  const sorted = values.toSorted((p, q) => p - q);
  const quantile = (p: number): number => sorted[Math.floor(p * (sorted.length - 1))] ?? 0;
  const low = quantile(0);
  const range = quantile(1) - low || 1;
  const sx = SEA_WIDTH / COLS;
  const sy = SEA_HEIGHT / ROWS;

  const paths = contours()
    .size([COLS, ROWS])
    .thresholds(LEVELS.map(quantile))(values)
    .map((contour) =>
      contour.coordinates
        .flatMap((polygon) => polygon.map((ring) => `M${ring.map(([x = 0, y = 0]) => `${(x * sx).toFixed(1)},${(y * sy).toFixed(1)}`).join('L')}Z`))
        .join(''),
    );

  const depths: Sea['depths'] = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 11; col++) {
      if (random() < 0.35) continue;
      const x = (col + 0.2 + random() * 0.6) * 131;
      const y = (row + 0.2 + random() * 0.6) * 128;
      const value = values[Math.min(ROWS - 1, Math.floor(y / sy)) * COLS + Math.min(COLS - 1, Math.floor(x / sx))] ?? low;
      depths.push({ x, y, metres: Math.round(2 + ((value - low) / range) * 46) });
    }
  }
  return { paths, depths };
}

/** small – для миниатюры: линии толще, чтобы пережили уменьшение, а цифры не нужны. */
export function drawSea(context: CanvasRenderingContext2D, sea: Sea, small = false): void {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string): string => style.getPropertyValue(name).trim();
  const bands = [1, 2, 3, 4, 5, 6].map((step) => token(`--sea-${step}`));
  const [shallow = ''] = bands;
  context.fillStyle = shallow;
  context.fillRect(0, 0, SEA_WIDTH, SEA_HEIGHT);
  context.strokeStyle = token(small ? '--sea-line-small' : '--sea-line');
  context.lineWidth = small ? 7 : 0.8;
  sea.paths.forEach((data, index) => {
    const path = new Path2D(data);
    context.fillStyle = bands[Math.min(bands.length - 1, Math.floor((index + 1) / 2))] ?? shallow;
    context.fill(path);
    context.stroke(path);
  });
  if (small) return;
  context.font = '400 10px "IBM Plex Mono"';
  context.fillStyle = token('--sea-number');
  for (const { x, y, metres } of sea.depths) context.fillText(String(metres), x, y);
}
