import { execFileSync } from 'node:child_process';
import { expect, test } from './app';

const alive = (pid: number): boolean => execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8' }).includes(String(pid));

const childOf = (parent: number, name: string): number =>
  Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${parent} AND Name='${name}'").ProcessId`], { encoding: 'utf8' }).trim());

test('настоящий PowerShell выполняет команды и понимает русский текст', async ({ page, shell }) => {
  await shell.run('"итог: " + (6 * 7) + " при" + "вет"');
  await shell.waitFor('итог: 42 привет');
  await expect(page.getByText('Команды выполняются на этом компьютере')).toBeVisible();
});

test('ssh запускается из окна', async ({ shell }) => {
  await shell.run('ssh -V');
  await shell.waitFor(/OpenSSH[\w_ ]*\d/);
});

test('ширина терминала следует за окном', async ({ app, shell }) => {
  await shell.run('"ширина " + "до=" + [Console]::WindowWidth');
  await shell.waitFor(/ширина до=\d+/);
  const before = Number(/ширина до=(\d+)/.exec(await shell.output())?.[1]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1000, 700));
  await expect(async () => {
    await shell.run('"ширина " + "после=" + [Console]::WindowWidth');
    await shell.waitFor(/ширина после=\d+/);
    const after = Number([...(await shell.output()).matchAll(/ширина после=(\d+)/g)].at(-1)?.[1]);
    expect(after).toBeLessThan(before - 20);
  }).toPass();
});

test('несколько строк вставляются только после подтверждения', async ({ page, shell, running }) => {
  await running.setClipboard('"пер" + "вая"\n"вто" + "рая"\n');
  await page.keyboard.press('Control+V');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('Вставить 2 строки?');
  await expect(dialog.getByRole('button', { name: 'Вставить' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await shell.output()).not.toContain('пер');

  await page.keyboard.press('Control+V');
  await dialog.getByRole('button', { name: 'Вставить' }).click();
  await shell.waitFor('первая');
  await page.keyboard.press('Enter');
  await shell.waitFor('вторая');
});

test('одна строка вставляется сразу и сама не выполняется', async ({ page, shell, running }) => {
  await running.setClipboard('"од" + "на"');
  await page.keyboard.press('Control+V');
  await expect(page.getByRole('dialog')).toBeHidden();
  await shell.waitFor('од');
  expect(await shell.output()).not.toContain('одна');
  await page.keyboard.press('Enter');
  await shell.waitFor('одна');
});

test('Ctrl+C прерывает программу, а при выделении копирует', async ({ page, shell, running }) => {
  await shell.run('ping -t 127.0.0.1');
  await shell.waitFor(/TTL=/);
  await page.keyboard.press('Control+C');
  /* Windows сбрасывает набранное вместе с прерванной программой, поэтому ждём приглашение. */
  await shell.waitFor(/Control-C[\s\S]*PS [A-Z]:\\.*>/);
  await shell.run('"по" + "сле"');
  await shell.waitFor('после');

  const box = await page.locator('.xterm-screen').boundingBox();
  if (!box) throw new Error('экран терминала не найден');
  await page.mouse.dblclick(box.x + 12, box.y + 8);
  await page.keyboard.press('Control+C');
  await expect.poll(() => running.clipboard()).toBeTruthy();
});

test('поиск находит и считает совпадения', async ({ page, shell }) => {
  await shell.run('1..5 | % { "якорь" + "-$_" }');
  await shell.waitFor('якорь-5');
  await page.keyboard.press('Control+Shift+F');
  const input = page.getByRole('textbox', { name: 'Найти в терминале' });
  await input.fill('якорь-');
  await expect(page.locator('.find .count')).toHaveText('5 из 5');
  await input.press('Enter');
  await expect(page.locator('.find .count')).toHaveText('4 из 5');
  await input.fill('нет такого');
  await expect(page.locator('.find .count')).toHaveText('Не найдено');
  await input.press('Escape');
  await expect(input).toBeHidden();
  await shell.run('"фокус " + "вернулся"');
  await shell.waitFor('фокус вернулся');
});

test('после exit терминал можно открыть снова', async ({ page, shell }) => {
  await shell.run('exit 3');
  await expect(page.getByText('Терминал закрылся с кодом 3')).toBeVisible();
  await page.getByRole('button', { name: 'Открыть снова' }).click();
  await expect(page.getByText('Терминал закрылся с кодом 3')).toBeHidden();
  await expect(page.getByText(/^PowerShell (7|5\.1)$/)).toBeVisible();
  await shell.run('"снова " + "работает"');
  await shell.waitFor('снова работает');
});

test('поток из 20 000 строк не подвешивает окно', async ({ page, shell }) => {
  await shell.run('$t = "x" * 100; for ($i = 0; $i -lt 20000; $i++) { [Console]::WriteLine("$i $t") }; "ко" + "нец"');
  await shell.waitFor(/\b2000 x/);
  const longest = await page.evaluate(
    () => new Promise<number>((done) => {
      let last = performance.now();
      const start = last;
      let worst = 0;
      const step = (now: number): void => {
        worst = Math.max(worst, now - last);
        last = now;
        if (now - start < 1500) requestAnimationFrame(step);
        else done(worst);
      };
      requestAnimationFrame(step);
    }),
  );
  expect(longest).toBeLessThan(250);
  await shell.waitFor('конец');
});

test('закрытие приложения не оставляет ни оболочки, ни программы в ней', async ({ app, shell }) => {
  await shell.run('"pid" + "=$PID"; ping -t 127.0.0.1');
  await shell.waitFor(/pid=\d+/);
  await shell.waitFor(/TTL=/);
  const pid = Number(/pid=(\d+)/.exec(await shell.output())?.[1]);
  const ping = childOf(pid, 'PING.EXE');
  expect([alive(pid), alive(ping)]).toEqual([true, true]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => undefined);
  await expect.poll(() => [alive(pid), alive(ping)], { timeout: 10_000 }).toEqual([false, false]);
});
