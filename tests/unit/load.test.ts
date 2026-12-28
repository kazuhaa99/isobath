import { expect, it, vi } from 'vitest';

vi.stubGlobal('window', { isobath: { servers: { list: async () => ({ ok: true, value: [] }), onChanged: () => () => undefined } } });
vi.stubGlobal('matchMedia', () => ({ matches: true }));
const { pathsOf } = await import('../../src/renderer/src/load/LoadWindow');

it('график рисует замеры по времени, а разрыв связи остаётся разрывом', () => {
  const point = (at: number, cpu: number | null) => ({ at, cpu, memory: null });
  const { line, area } = pathsOf([point(0, 0.5), point(3000, 1), point(60_000, 0), point(120_000, null)], 'cpu', 120, 100);
  expect(line).toBe('M0.0,50.0L3.0,0.0M60.0,100.0');
  expect(area.match(/M/g)).toHaveLength(2);
  expect(pathsOf([], 'cpu', 120, 100).line).toBe('');
});
