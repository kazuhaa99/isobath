import { useLayoutEffect, useRef } from 'react';
import { useDark, useLiveSea } from '../lib/appearance';
import { seaBitmap, seaThumbnail } from '../lib/sea-cache';
import { startWaves } from '../lib/sea-waves';

interface Props {
  seed: string;
  small?: boolean;
  /** Фон стола: колышется, если человек этого не выключил. */
  live?: boolean;
  className?: string;
}

/** Карта глубин. Рисуется один раз картинкой, чтобы анимации окон не ждали её перерисовки. */
export function SeaMap({ seed, small = false, live = false, className = 'sea' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  const dark = useDark();
  const waves = useLiveSea() && live;

  useLayoutEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;
    const picture = small ? seaThumbnail(seed) : seaBitmap(seed);
    canvas.width = picture.width;
    canvas.height = picture.height;
    context.drawImage(picture, 0, 0);
    return waves ? (startWaves(picture, canvas) ?? undefined) : undefined;
  }, [seed, small, dark, waves]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
