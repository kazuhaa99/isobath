import type { Locator, Page } from '@playwright/test';
import { expect, Running, test, type TestServer } from './app';

const win = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
const dock = (page: Page, name: string): Locator => page.getByRole('group', { name: 'Окна' }).getByRole('button', { name });

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  await locator.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  return (await locator.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
};

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2);
  await page.mouse.move(from.x + by.x, from.y + by.y);
  await page.mouse.up();
}

/** Подменяет du на сервере: печатает две папки и зависает, как на огромном диске. */
const slowDu = (server: TestServer): Promise<string> =>
  server.exec('sh', '-c', `cat > /usr/local/bin/du <<'END'
#!/bin/sh
case "$*" in *d0*) exit 1;; *-xsk*) exit 0;; esac
printf '204800\\t/usr\\n102400\\t/home\\n'
echo "du: cannot read directory '/root': Permission denied" >&2
exec sleep 97
END
chmod +x /usr/local/bin/du`);

test('окна двигаются, меняют размер, и это помнится после перезапуска', async ({ data, server, keyPath }) => {
  test.slow();
  let running = await Running.start(data);
  await running.addByKey(server, keyPath);
  let load = win(running.page, 'Нагрузка');
  const start = await box(load);
  await drag(running.page, { x: start.x + 150, y: start.y + 18 }, { x: -200, y: -120 });
  const moved = await box(load);
  expect(Math.round(moved.x - start.x)).toBe(-200);
  expect(Math.round(moved.y - start.y)).toBe(-120);
  await drag(running.page, { x: moved.x + moved.width - 5, y: moved.y + moved.height - 5 }, { x: 60, y: 40 });
  const larger = await box(load);
  expect(Math.round(larger.width - moved.width)).toBe(60);
  expect(Math.round(larger.height - moved.height)).toBe(40);
  await running.page.getByRole('button', { name: 'Закрыть: Карта диска' }).click();
  await expect(win(running.page, 'Карта диска')).toBeHidden();
  await running.stop();

  running = await Running.start(data);
  const { page } = running;
  await page.getByRole('button', { name: /web-01.*На связи/ }).click();
  load = win(page, 'Нагрузка');
  await expect(load).toBeVisible();
  const again = await box(load);
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(again[side] - larger[side])).toBeLessThan(2);
  await expect(win(page, 'Карта диска')).toBeHidden();

  await page.getByRole('button', { name: 'Разложить окна' }).click();
  await expect(win(page, 'Карта диска')).toBeVisible();
  const home = await box(load);
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(home[side] - start[side])).toBeLessThan(2);
  await running.stop();
});

test('всё доступно с клавиатуры, а терминал получает свои клавиши', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  const explorer = win(page, 'Проводник');
  const bar = explorer.getByRole('group', { name: /стрелки двигают окно/ });
  const before = await box(explorer);
  await bar.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  const after = await box(explorer);
  expect(Math.round(after.y - before.y)).toBe(16);
  expect(Math.round(after.width - before.width)).toBe(-16);
  await page.keyboard.press('Enter');
  expect((await box(explorer)).width).toBeGreaterThan(before.width + 200);
  await page.keyboard.press('Enter');

  await page.keyboard.press('Control+Shift+Digit1');
  await expect(explorer).toBeHidden();
  await expect(dock(page, 'Проводник')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Shift+Digit1');
  await expect(explorer).toBeVisible();

  await page.locator('.xterm-screen').click();
  await running.shell.run('cat -v');
  await page.keyboard.press('Control+BracketRight');
  await page.keyboard.press('Control+Digit3');
  await page.keyboard.press('Enter');
  await running.shell.waitFor('^]^[');
});

test('окно сворачивается в свою кнопку и не забывает содержимое', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  await running.shell.run('echo "сейчас $((40 + 2))"');
  await running.shell.waitFor('сейчас 42');
  await page.getByRole('button', { name: 'Свернуть: PowerShell' }).click();
  await expect(win(page, 'PowerShell')).toBeHidden();
  await dock(page, 'PowerShell').click();
  await expect(win(page, 'PowerShell')).toBeVisible();
  await running.shell.run('echo "размер $(stty size)"');
  await running.shell.waitFor(/размер \d{2} \d{2,3}/);
  await page.getByRole('button', { name: 'Во весь стол: Карта диска' }).click();
  await dock(page, 'PowerShell').click();
  await page.locator('.xterm-screen').click({ trial: true });

  /* Уйти к списку серверов и вернуться: всё на своих местах. */
  await page.getByRole('tab', { name: 'Серверы' }).click();
  await page.getByRole('tab', { name: 'web-01' }).click();
  for (const name of ['Проводник', 'PowerShell', 'Нагрузка', 'Карта диска']) await expect(win(page, name)).toBeVisible();
});

test('нагрузка: настоящие числа, занятая программа названа', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  const load = win(page, 'Нагрузка');
  await expect(load.locator('figcaption').filter({ hasText: 'Процессор' })).toContainText(/\d+ % ?\d+ яд/);
  await expect(load.locator('figcaption').filter({ hasText: 'Память' })).toContainText(/[\d,]+ ГБ ?из [\d,]+ ГБ/);
  await server.exec('sh', '-c', 'cp /bin/dash /usr/local/bin/zanyata && (timeout 20 zanyata -c "while :; do :; done" >/dev/null 2>&1 &)');
  await expect(load.getByRole('listitem').filter({ hasText: 'zanyata' })).toBeVisible();
  await expect(load.locator('.ln').first()).toHaveAttribute('d', /^M.+L/);

  const watching = (): Promise<string> => server.exec('sh', '-c', 'pgrep -fc "[i]sobath processes" || true');
  expect(Number(await watching())).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Закрыть: Нагрузка' }).click();
  await expect.poll(watching).toBe('0');
});

test('карта диска: площадь по размеру, закрытые папки перечислены, объяснение и переход', async ({ running, page, server, keyPath }) => {
  await server.exec('sh', '-c', 'mkdir -p /var/lib/postgresql/base /var/log/nginx "/srv/Мои данные" && fallocate -l 200M /var/lib/postgresql/base/a && fallocate -l 100M /var/log/nginx/access.log && fallocate -l 50M "/srv/Мои данные/x"');
  await running.addByKey(server, keyPath);
  const disk = win(page, 'Карта диска');
  await expect(disk.getByText(/^сегодня/)).toBeVisible();
  await page.getByRole('button', { name: 'Во весь стол: Карта диска' }).click();
  await expect(disk.getByText(/Нет доступа: \d+ пап/)).toBeVisible();
  await expect(disk.getByText('/srv/closed', { exact: true })).toBeVisible();
  await expect(disk.getByText('/root', { exact: true })).toBeVisible();

  const base = disk.getByRole('button', { name: /^База PostgreSQL, 200 МБ, Данные/ });
  const logs = disk.getByRole('button', { name: /^Журналы сайта, 100 МБ, Журналы/ });
  const area = async (tile: Locator): Promise<number> => { const { width, height } = await box(tile); return width * height; };
  expect((await area(base)) / (await area(logs))).toBeGreaterThan(1.85);
  expect((await area(base)) / (await area(logs))).toBeLessThan(2.15);

  await logs.click();
  const side = disk.getByRole('complementary', { name: 'Про папку' });
  await expect(side).toContainText('Можно ли чистить? Да');
  await expect(side).toContainText('root');
  await base.click();
  await expect(side).toContainText('Можно ли чистить? Нет');
  await side.getByRole('button', { name: 'Показать, что внутри' }).click();
  await expect(disk.getByRole('button', { name: /^base, 200 МБ/ })).toBeVisible();
  await disk.getByRole('button', { name: 'Весь диск' }).click();
  await logs.click();
  await side.getByRole('button', { name: 'Открыть папку' }).click();
  await expect(page.getByRole('navigation', { name: 'Путь' })).toHaveText('/var/log/nginx');
  await expect(page.getByRole('option', { name: 'access.log' })).toBeVisible();
});

test('подсчёт приходит постепенно и останавливается на самом сервере', async ({ running, page, server, keyPath }) => {
  await slowDu(server);
  await running.addByKey(server, keyPath);
  const disk = win(page, 'Карта диска');
  await expect(disk.getByRole('button', { name: /^Программы, 200 МБ/ })).toBeVisible();
  await expect(disk.getByText('Подсчитано 300 МБ')).toBeVisible();
  const counting = (): Promise<string> => server.exec('sh', '-c', 'pgrep -fc "^sleep 97" || true');
  expect(await counting()).toBe('1');
  expect(await server.exec('sh', '-c', 'ps -o ni= -p $(pgrep -f "^sleep 97")')).toBe('19');
  await disk.getByRole('button', { name: 'Остановить' }).click();
  await expect(disk.getByText('Подсчёт остановлен, карта неполная')).toBeVisible();
  await expect.poll(counting).toBe('0');
  await expect(disk.getByRole('button', { name: /^Программы, 200 МБ/ })).toBeVisible();
});

test('обрыв во время подсчёта: карта говорит об этом и не считается готовой', async ({ running, page, server, keyPath }) => {
  await slowDu(server);
  await running.addByKey(server, keyPath);
  const disk = win(page, 'Карта диска');
  await expect(disk.getByText('Подсчитано 300 МБ')).toBeVisible();
  await server.exec('sh', '-c', 'pkill -f "sshd: deplo[y]" || true');
  await expect(disk.getByText('Связь пропала, карта неполная')).toBeVisible();
  await expect(win(page, 'Нагрузка').getByText(/Нет связи\. Последние данные: сегодня/)).toBeVisible();
});

test('готовая карта сохраняется и не считается заново сама', async ({ data, server, keyPath }) => {
  test.slow();
  let running = await Running.start(data);
  await running.addByKey(server, keyPath);
  await expect(win(running.page, 'Карта диска').getByText(/^сегодня/)).toBeVisible();
  await running.stop();
  await slowDu(server);

  running = await Running.start(data);
  await running.page.getByRole('button', { name: /web-01.*На связи/ }).click();
  const disk = win(running.page, 'Карта диска');
  await expect(disk.getByRole('button', { name: /^Программы/ })).toBeVisible();
  await expect(disk.getByText(/^сегодня/)).toBeVisible();
  expect(await server.exec('sh', '-c', 'pgrep -fc "^sleep 97" || true')).toBe('0');
  await disk.getByRole('button', { name: 'Посчитать заново' }).click();
  await expect(disk.getByText('Подсчитано 300 МБ')).toBeVisible();
  await running.stop();
});
