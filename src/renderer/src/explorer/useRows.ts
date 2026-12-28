import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';

const EXTRA = 8;

/**
 * Какие строки сейчас видны. Рисуем только их, поэтому папка на 10 000 файлов
 * стоит столько же, сколько папка на 30. area – прокручиваемая область, box – место всех строк в ней.
 */
export function useRows(area: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, count: number, height: number): { first: number; last: number } {
  const [range, setRange] = useState({ first: 0, last: 40 });
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return undefined;
    const measure = (): void => {
      const top = (box.current?.getBoundingClientRect().top ?? 0) - element.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor(-top / height) - EXTRA);
      const last = Math.min(count, Math.ceil((element.clientHeight - top) / height) + EXTRA);
      setRange((now) => (now.first === first && now.last === last ? now : { first, last }));
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [area, box, count, height]);
  return range;
}

/** Держит выбранную строку на виду: и когда выбрали другую, и когда окно стало меньше. */
export function useReveal(area: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, index: number, height: number, head = 0): void {
  useEffect(() => {
    const element = area.current;
    if (!element || index < 0) return undefined;
    reveal(element, box.current, index, height, head);
    let size = element.clientHeight;
    const observer = new ResizeObserver(() => {
      if (element.clientHeight < size) reveal(element, box.current, index, height, head);
      size = element.clientHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [area, box, index, height, head]);
}

/** Прокручивает ровно настолько, чтобы строка стала видна. head – высота прилипшей шапки. */
export function reveal(area: HTMLElement | null, box: HTMLElement | null, index: number, height: number, head = 0): void {
  if (!area || !box || index < 0) return;
  const top = box.getBoundingClientRect().top - area.getBoundingClientRect().top + index * height;
  if (top < head) area.scrollTop += top - head;
  else if (top + height > area.clientHeight) area.scrollTop += top + height - area.clientHeight;
}
