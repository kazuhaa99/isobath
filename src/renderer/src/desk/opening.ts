/** Откуда раскрывается стол: место миниатюры, на которую нажали в списке. */
let origin: DOMRect | null = null;

export function openFrom(element: Element | null): void {
  origin = element?.getBoundingClientRect() ?? null;
}

/** Миниатюра сервера вырастает в фон его стола. */
export function playOpening(sea: HTMLElement): void {
  const from = origin;
  origin = null;
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = sea.getBoundingClientRect();
  sea.animate(
    [{ transformOrigin: '0 0', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }],
    { duration: 240, easing: 'cubic-bezier(.2, .7, .2, 1)' },
  );
}
