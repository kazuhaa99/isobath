import { type RefObject, useLayoutEffect, useState } from 'react';
import { between, play } from '../lib/motion';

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

/** Миниатюра сервера вырастает в фон его стола. */
export function playOpening(sea: HTMLElement): void {
  const from = origin;
  origin = null;
  if (from) play(sea, [{ transformOrigin: '0 0', transform: between(from, sea.getBoundingClientRect()) }, { transformOrigin: '0 0', transform: 'none' }], 'slow');
}
