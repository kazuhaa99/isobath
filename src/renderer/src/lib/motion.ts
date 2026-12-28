/* Сборка сокращает 240ms до .24s, поэтому учитываем обе записи. */
const milliseconds = (value: string): number => Number.parseFloat(value) * (value.trim().endsWith('ms') ? 1 : 1000);

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Движение с длительностью и кривой из tokens.css. Если в системе просят меньше движения, его нет. */
export function play(element: Element, frames: Keyframe[], speed: 'fast' | 'base' | 'enter' | 'slow', options: KeyframeAnimationOptions = {}): Animation | null {
  if (calm.matches) return null;
  const style = getComputedStyle(document.documentElement);
  return element.animate(frames, { duration: milliseconds(style.getPropertyValue(`--${speed}`)), easing: style.getPropertyValue('--ease').trim(), ...options });
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Сдвиг и сжатие, с которыми новое место выглядит как старое. Начало координат – левый верхний угол. */
export const between = (from: Box, to: Box): string => `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / Math.max(1, to.width)}, ${from.height / Math.max(1, to.height)})`;
