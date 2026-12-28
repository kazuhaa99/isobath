import { Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useRef } from 'react';
import type { Desk } from './desks';
import { clampRect, type DeskWindow, MIN, type Rect, type Size, toShares } from './layout';

/** Место окна на столе и действия с ним. */
export interface Place {
  desk: Desk;
  window: DeskWindow;
  rect: Rect;
  area: Size;
  large: boolean;
  front: boolean;
  level: number;
  element: RefObject<HTMLElement | null>;
}

interface Props {
  /** Пусто – окно не двигается и занимает всё место. */
  place?: Place | undefined;
  name: string;
  icon: ReactNode;
  className?: string;
  /** Что стоит в заголовке рядом с названием. */
  bar?: ReactNode;
  children: ReactNode;
}

const style = ({ rect, level }: Place): CSSProperties => ({ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: level });

const moved = (rect: Rect, x: number, y: number): Rect => ({ ...rect, x: rect.x + x, y: rect.y + y });
/* Правый нижний угол не уходит за край стола. */
const resized = (rect: Rect, x: number, y: number, area: Size): Rect => ({
  ...rect,
  w: Math.max(MIN.w, Math.min(rect.w + x, area.w - rect.x)),
  h: Math.max(MIN.h, Math.min(rect.h + y, area.h - rect.y)),
});

export function Frame({ place, name, icon, className = '', bar, children }: Props) {
  const own = useRef<HTMLElement>(null);
  const element = place?.element ?? own;

  /* Во время движения меняем само окно, а в общее состояние пишем один раз в конце: так ничего не перерисовывается зря. */
  const drag = (event: PointerEvent<HTMLElement>, change: (rect: Rect, x: number, y: number, area: Size) => Rect): void => {
    if (!place || event.button !== 0 || (event.target as Element).closest('button, [role="tab"]')) return;
    const { desk, window, rect, area } = place;
    const handle = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    let next = rect;
    let dragging = false;
    handle.setPointerCapture(event.pointerId);
    const move = (to: globalThis.PointerEvent): void => {
      const x = to.clientX - start.x;
      const y = to.clientY - start.y;
      /* Дрогнувшая рука – ещё не перетаскивание. */
      if (!dragging && Math.hypot(x, y) < 4) return;
      dragging = true;
      next = clampRect(change(rect, x, y, area), area);
      Object.assign(element.current?.style ?? {}, { left: `${next.x}px`, top: `${next.y}px`, width: `${next.w}px`, height: `${next.h}px` });
    };
    const finish = (): void => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      if (dragging) desk.place(window, toShares(next, area));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!place || event.target !== event.currentTarget) return;
    const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
    if (event.key === 'Enter') place.desk.resize(place.window);
    else if (step) {
      const [x = 0, y = 0] = step;
      place.desk.place(place.window, toShares(clampRect((event.shiftKey ? resized : moved)(place.rect, x, y, place.area), place.area), place.area));
    } else return;
    event.preventDefault();
  };

  const focus = (): void => place?.desk.focus(place.window);

  return (
    <section
      ref={element}
      className={`win${className ? ` ${className}` : ''}${place ? ' free' : ''}${!place || place.front ? ' active' : ''}`}
      aria-label={name}
      style={place && style(place)}
      onPointerDownCapture={focus}
      onFocusCapture={focus}
    >
      <div
        className="bar"
        {...(place && {
          tabIndex: 0,
          role: 'group',
          'aria-label': `${name}: стрелки двигают окно, Shift и стрелки меняют размер, Enter разворачивает`,
          onKeyDown: onKey,
          onPointerDown: (event: PointerEvent<HTMLElement>) => drag(event, moved),
          onDoubleClick: (event: { target: EventTarget }) => { if (!(event.target as Element).closest('button, [role="tab"]')) place.desk.resize(place.window); },
        })}
      >
        {icon}
        <span className="name">{name}</span>
        {bar ?? <span className="grow" />}
        {place && <Controls place={place} name={name} />}
      </div>
      {children}
      {place && !place.large && <div className="grip" aria-hidden="true" onPointerDown={(event) => drag(event, resized)} />}
    </section>
  );
}

function Controls({ place: { desk, window, large }, name }: { place: Place; name: string }) {
  return (
    <>
      <button type="button" className="icon-btn" title="Свернуть" aria-label={`Свернуть: ${name}`} onClick={() => desk.show(window, 'min')}>
        <Minus className="i" aria-hidden="true" />
      </button>
      <button type="button" className="icon-btn" title={large ? 'Вернуть размер' : 'Во весь стол'} aria-label={`${large ? 'Вернуть размер' : 'Во весь стол'}: ${name}`} onClick={() => desk.resize(window)}>
        {large ? <Minimize2 className="i" aria-hidden="true" /> : <Maximize2 className="i" aria-hidden="true" />}
      </button>
      <button type="button" className="icon-btn" title="Закрыть" aria-label={`Закрыть: ${name}`} onClick={() => desk.show(window, 'closed')}>
        <X className="i" aria-hidden="true" />
      </button>
    </>
  );
}
