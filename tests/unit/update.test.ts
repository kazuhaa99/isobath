import { expect, it, vi } from 'vitest';
import { groupGpus } from '../../src/renderer/src/servers/GpuLine';

vi.mock('electron', () => ({ app: {}, net: {} }));
const { newerVersion } = await import('../../src/main/update');

it('предлагает только версию новее нынешней', () => {
  expect(newerVersion('v0.2.0', '0.1.9')).toBe('0.2.0');
  expect(newerVersion('v0.1.10', '0.1.9')).toBe('0.1.10');
  for (const tag of ['v0.1.9', 'v0.1.8', 'v0.0.99', 'v1.0.0-beta', 'latest', '', null, undefined, 5]) expect(newerVersion(tag, '0.1.9')).toBeNull();
});

it('одинаковые видеокарты складываются в одну запись', () => {
  const card = (load: number | null, heat: number) => ({ name: 'A100', load, memory: { used: 10, total: 80 }, heat });
  const [all, ...rest] = groupGpus([card(0.2, 50), card(0.6, 70), card(null, 60)]);
  expect(rest).toEqual([]);
  expect(all).toMatchObject({ many: 3, gpu: { memory: { used: 30, total: 240 }, heat: 70 } });
  expect(all?.gpu.load).toBeCloseTo(0.4);
});
