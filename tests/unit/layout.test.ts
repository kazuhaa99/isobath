import { describe, expect, it } from 'vitest';
import { clampRect, homeLayout, homeRect, readLayout, rectOf, TILED, toShares, WINDOWS } from '../../src/renderer/src/desk/layout';

const area = { w: 1300, h: 600 };

describe('расстановка окон', () => {
  it('исходная раскладка помещается на стол и не накладывается', () => {
    for (const size of [area, { w: 960, h: 504 }, { w: 2560, h: 1300 }]) {
      const rects = TILED.map((window) => homeRect(window, size));
      for (const { x, y, w, h } of WINDOWS.map((window) => homeRect(window, size))) expect(x >= 0 && y >= 0 && x + w <= size.w && y + h <= size.h).toBe(true);
      for (const [index, a] of rects.entries()) {
        expect(a.x + a.w).toBeLessThanOrEqual(size.w);
        expect(a.y + a.h).toBeLessThanOrEqual(size.h);
        for (const b of rects.slice(index + 1)) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    }
  });

  it('окно не теряется за краем стола', () => {
    const lost = clampRect({ x: 9000, y: -500, w: 400, h: 300 }, area);
    expect(lost).toEqual({ x: 1180, y: 0, w: 400, h: 300 });
    expect(clampRect({ x: -9000, y: 9000, w: 10, h: 10 }, area)).toEqual({ x: -240, y: 564, w: 360, h: 200 });
  });

  it('место хранится в долях и переживает смену размера', () => {
    const layout = homeLayout();
    layout.windows.load.rect = toShares({ x: 130, y: 60, w: 650, h: 300 }, area);
    expect(rectOf(layout, 'load', { w: 2600, h: 1200 })).toEqual({ x: 260, y: 120, w: 1300, h: 600 });
  });

  it('в записи прежней версии новые окна закрыты и лежат снизу', () => {
    const old = readLayout(JSON.stringify({ windows: { load: { shown: 'min', rect: null } }, order: ['terminal', 'disk', 'load', 'explorer'], large: null }));
    expect(old.order).toEqual(['containers', 'git', 'terminal', 'disk', 'load', 'explorer']);
    expect([old.windows.load.shown, old.windows.containers.shown, old.windows.git.shown]).toEqual(['min', 'closed', 'closed']);
  });

  it('испорченная запись не ломает стол', () => {
    for (const text of [null, '', '{', '[]', 'null', '{"windows":{"disk":{"rect":{"x":"a"}}},"order":["disk"],"large":"evil"}']) expect(readLayout(text)).toEqual(homeLayout());
    const saved = homeLayout();
    saved.windows.disk = { shown: 'closed', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } };
    saved.large = 'explorer';
    expect(readLayout(JSON.stringify(saved))).toEqual(saved);
  });
});
