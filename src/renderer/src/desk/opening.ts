import { type RefObject, useLayoutEffect, useState } from 'react';

/** Места, которые уже открывали. Вход проигрывается один раз, при возврате на вкладку всё стоит на местах. */
const entered = new Set<string>();

export function useFirstEntrance(place: RefObject<HTMLElement | null>, key: string): void {
  const [returning] = useState(() => entered.has(key));
  useLayoutEffect(() => {
    entered.add(key);
    if (returning) place.current?.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
  }, [place, key, returning]);
}

export const forgetEntrance = (key: string): void => void entered.delete(key);

/** Откуда раскрывается стол: место миниатюры, на которую нажали в списке. */
let origin: DOMRect | null = null;

export function openFrom(element: Element | null): void {
  origin = element?.getBoundingClientRect() ?? null;
}

/* Сборка сокращает 240ms до .24s, поэтому учитываем обе записи. */
const milliseconds = (value: string): number => Number.parseFloat(value) * (value.trim().endsWith('ms') ? 1 : 1000);

/** Миниатюра сервера вырастает в фон его стола. */
export function playOpening(sea: HTMLElement): void {
  const from = origin;
  origin = null;
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = sea.getBoundingClientRect();
  const style = getComputedStyle(sea);
  sea.animate(
    [{ transformOrigin: '0 0', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }],
    { duration: milliseconds(style.getPropertyValue('--slow')), easing: style.getPropertyValue('--ease').trim() },
  );
}
