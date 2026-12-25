import { useLayoutEffect, useRef } from 'react';
import { seaBitmap, seaThumbnail } from '../lib/sea-cache';

interface Props {
  seed: string;
  small?: boolean;
  className?: string;
}

/** Карта глубин. Рисуется один раз картинкой, чтобы анимации окон не ждали её перерисовки. */
export function SeaMap({ seed, small = false, className = 'sea' }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const picture = small ? seaThumbnail(seed) : seaBitmap(seed);
    canvas.width = picture.width;
    canvas.height = picture.height;
    context.drawImage(picture, 0, 0);
  }, [seed, small]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
