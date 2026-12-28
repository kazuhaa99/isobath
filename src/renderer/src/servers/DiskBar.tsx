import type { DiskCategory, ServerView } from '../../../shared/servers';
import { gigabytes } from '../lib/format';

export const CATEGORIES: { key: DiskCategory; name: string; color: string }[] = [
  { key: 'system', name: 'Система', color: 'var(--c-system)' },
  { key: 'docker', name: 'Docker', color: 'var(--c-docker)' },
  { key: 'data', name: 'Данные', color: 'var(--c-data)' },
  { key: 'logs', name: 'Журналы', color: 'var(--c-logs)' },
  { key: 'home', name: 'Домашние папки', color: 'var(--c-home)' },
];
export const categoryName = (key: DiskCategory): string => CATEGORIES.find((one) => one.key === key)?.name ?? '';
export const REST = { name: 'Остальное', color: 'var(--c-rest)' };
export const FREE = { name: 'Свободно', color: 'var(--c-free)' };

/** Цветная полоса диска. То, что не удалось отнести ни к одному виду, честно показано отдельно. */
export function DiskBar({ stats, parts }: Pick<ServerView, 'stats' | 'parts'>) {
  const disk = stats?.disk;
  if (!disk) return null;
  const known = CATEGORIES.map(({ key, name, color }) => ({ name, color, bytes: parts?.parts[key] ?? 0 }));
  const rest = Math.max(0, disk.used - known.reduce((sum, { bytes }) => sum + bytes, 0));
  const segments = [...known, { ...REST, bytes: rest }, { ...FREE, bytes: Math.max(0, disk.total - disk.used) }].filter(({ bytes }) => bytes > disk.total / 2000);
  return (
    <span className="seg" role="img" aria-label={segments.map(({ name, bytes }) => `${name} ${gigabytes(bytes)} ГБ`).join(', ')}>
      {segments.map(({ name, color, bytes }) => (
        <i key={name} title={`${name}: ${gigabytes(bytes)} ГБ`} style={{ flexGrow: bytes / disk.total, background: color }} />
      ))}
    </span>
  );
}

export function DiskLegend() {
  return (
    <span className="legend">
      {[...CATEGORIES, REST, FREE].map(({ name, color }) => (
        <span key={name}>
          <i style={{ background: color }} />
          {name}
        </span>
      ))}
    </span>
  );
}
