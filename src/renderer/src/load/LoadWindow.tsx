import { Activity, Unplug } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ProcessLoad } from '../../../shared/disk';
import type { ServerView } from '../../../shared/servers';
import { Frame, type Place } from '../desk/Frame';
import { count, gigabytes, moment, percent } from '../lib/format';
import { play } from '../lib/motion';
import { visible } from '../lib/paths';
import { type Point, SPAN, useHistory } from './history';
import { programNote } from './programs';

export function LoadWindow({ server, place }: { server: ServerView; place: Place }) {
  const { id, state, stats, facts } = server;
  const online = state.kind === 'online';
  const points = useHistory(id);
  const [programs, setPrograms] = useState<ProcessLoad[] | null>(null);

  useEffect(() => {
    if (!online) return undefined;
    const off = window.isobath.load.onProcesses((from, list) => { if (from === id) setPrograms(list); });
    window.isobath.load.watch(id, true);
    return () => {
      off();
      window.isobath.load.watch(id, false);
    };
  }, [id, online]);

  const memory = stats?.memory;
  return (
    <Frame place={place} name="Нагрузка" icon={<Activity className="i" aria-hidden="true" />} className="load-win">
      {!online && stats && (
        <p className="stale" role="status">
          <Unplug className="i" aria-hidden="true" />
          Нет связи. Последние данные: {moment(stats.at)}.
        </p>
      )}
      <div className="load">
        {stats || points.length ? (
          <>
            <div className="gauges">
              <Gauge name="Процессор" value={stats?.cpu == null ? '–' : percent(stats.cpu)} extra={facts?.cores ? count(facts.cores, 'ядро', 'ядра', 'ядер') : ''} points={points} of="cpu" />
              <Gauge name="Память" value={memory ? `${gigabytes(memory.used)} ГБ` : '–'} extra={memory ? `из ${gigabytes(memory.total)} ГБ` : ''} points={points} of="memory" />
            </div>
            <Programs list={online ? programs : null} online={online} />
          </>
        ) : (
          <div className="empty slow" role="status">
            <h2>Жду первый замер</h2>
            <p>{facts && facts.os !== 'Linux' ? 'Нагрузку приложение умеет читать только на Linux.' : 'Он придёт через несколько секунд.'}</p>
          </div>
        )}
      </div>
    </Frame>
  );
}

function Programs({ list, online }: { list: ProcessLoad[] | null; online: boolean }) {
  if (!online) return null;
  if (!list) return <p className="muted procs-note">Смотрю, какие программы заняты</p>;
  if (!list.length) return <p className="muted procs-note">Сейчас ни одна программа процессор не занимает</p>;
  return (
    <ul className="procs" aria-label="Что занимает процессор">
      {list.map(({ name, count: many, cpu }) => (
        <li key={name}>
          <span className="mono ellipsis">{visible(name)}</span>
          <span className="muted ellipsis">{[programNote(name), many > 1 ? count(many, 'процесс', 'процесса', 'процессов') : ''].filter(Boolean).join(', ')}</span>
          <span className="num">{(cpu * 100).toLocaleString('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %</span>
        </li>
      ))}
    </ul>
  );
}

/** Разрыв в замерах остаётся разрывом: соединять его линией значило бы придумать данные. */
export function pathsOf(points: readonly Point[], of: 'cpu' | 'memory', width: number, height: number): { line: string; area: string } {
  const last = points.at(-1)?.at ?? 0;
  const runs: [number, number][][] = [];
  let before = 0;
  for (const point of points) {
    const value = point[of];
    if (value === null) continue;
    const spot: [number, number] = [width * (1 - (last - point.at) / SPAN), height * (1 - value)];
    if (!runs.length || point.at - before > 10_000) runs.push([]);
    runs.at(-1)?.push(spot);
    before = point.at;
  }
  const draw = (run: [number, number][]): string => run.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');
  return {
    line: runs.map((run) => `M${draw(run)}`).join(''),
    area: runs.map((run) => `M${draw(run)}L${run.at(-1)?.[0].toFixed(1)},${height}L${run[0]?.[0].toFixed(1)},${height}Z`).join(''),
  };
}

function Gauge({ name, value, extra, points, of }: { name: string; value: string; extra: string; points: Point[]; of: 'cpu' | 'memory' }) {
  const plot = useRef<HTMLDivElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = plot.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* График сдвигается ровно на то время, которое прошло между замерами. */
  const last = points.at(-1)?.at ?? 0;
  const shown = useRef(last);
  useLayoutEffect(() => {
    const passed = last - shown.current;
    shown.current = last;
    if (drawing.current && passed > 0 && passed < 10_000) play(drawing.current, [{ transform: `translateX(${(plot.current?.clientWidth ?? 0) * (passed / SPAN)}px)` }, { transform: 'none' }], 'slow');
  }, [last]);

  const { line, area } = pathsOf(points, of, size.width, size.height);
  return (
    <figure className="gauge">
      <figcaption>
        <span>{name}</span>
        <span className="grow" />
        <b className="num">{value}</b>
        <span className="muted num">{extra}</span>
      </figcaption>
      <div className="plot" ref={plot}>
        <div className="grid" style={{ top: 0 }}>100 %</div>
        <div className="grid" style={{ top: '50%' }}>50 %</div>
        <svg ref={drawing} aria-hidden="true">
          <path className="ar" d={area} />
          <path className="ln" d={line} />
        </svg>
      </div>
      <div className="axis">
        <span>2 минуты назад</span>
        <span>сейчас</span>
      </div>
    </figure>
  );
}
