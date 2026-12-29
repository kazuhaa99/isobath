import type { Gpu } from '../../../shared/servers';
import { gigabytes, percent } from '../lib/format';

const details = ({ load, memory, heat }: Gpu): string[] => [
  load === null ? '' : `загрузка ${percent(load)}`,
  memory ? `память ${gigabytes(memory.used)} из ${gigabytes(memory.total)} ГБ` : '',
  heat === null ? '' : `${heat} °C`,
].filter(Boolean);

/** Одинаковые карты складываем: восемь строк про одно и то же заняли бы пол-экрана. */
export function groupGpus(gpus: readonly Gpu[]): { gpu: Gpu; many: number; each: string }[] {
  return [...Map.groupBy(gpus, ({ name }) => name)].map(([name, same]) => {
    const loads = same.flatMap(({ load }) => load ?? []);
    const memories = same.flatMap(({ memory }) => memory ?? []);
    const heats = same.flatMap(({ heat }) => heat ?? []);
    const sum = (list: number[]): number => list.reduce((total, value) => total + value, 0);
    return {
      many: same.length,
      each: same.length > 1 ? same.map((gpu, index) => `${index + 1}: ${details(gpu).join(', ') || 'нет данных'}`).join('\n') : '',
      gpu: {
        name,
        load: loads.length ? sum(loads) / loads.length : null,
        memory: memories.length ? { used: sum(memories.map(({ used }) => used)), total: sum(memories.map(({ total }) => total)) } : null,
        heat: heats.length ? Math.max(...heats) : null,
      },
    };
  });
}

export function GpuLine({ gpus }: { gpus: readonly Gpu[] }) {
  if (!gpus.length) return null;
  return (
    <span className="gpus num">
      {groupGpus(gpus).map(({ gpu, many, each }) => (
        <span key={gpu.name} title={each || undefined}>
          <b>{many > 1 ? `${many} × ${gpu.name}` : gpu.name}</b>
          {details(gpu).map((text) => ` · ${text}`)}
        </span>
      ))}
    </span>
  );
}
