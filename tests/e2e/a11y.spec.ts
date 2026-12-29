import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { AxeResults } from 'axe-core';
import { expect, TERMINAL, test, USER } from './app';

const axe = readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** Проверяет экран правилами WCAG 2.2 AA. Возвращает нарушения коротко, чтобы их было видно в отчёте. */
async function problems(page: Page): Promise<string[]> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  await page.evaluate(`if (!window.axe) { ${await axe} }`);
  const { violations } = await page.evaluate(async (): Promise<AxeResults> => {
    const { axe: tool } = window as unknown as { axe: { run(context: object, options: object): Promise<AxeResults> } };
    /* Содержимое терминала рисует xterm: цвета там выбирает программа на сервере. */
    return tool.run({ exclude: ['.xterm'] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] });
  });
  /* Размер плитки на карте диска и есть данные: для этого в WCAG 2.5.8 есть исключение. */
  const essential = (id: string, target: unknown): boolean => id === 'target-size' && String(target).startsWith('button[data-key=');
  return violations.flatMap(({ id, nodes }) => nodes.filter(({ target }) => !essential(id, target)).map(({ target, failureSummary }) => `${id}: ${String(target)} ${failureSummary?.split('\n')[1]?.trim() ?? ''}`));
}

test('список и добавление сервера доступны', async ({ page, server, keyPath }) => {
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByText('Укажите адрес: имя или IP')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByLabel('Файл ключа', { exact: true }).fill(keyPath);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByRole('button', { name: 'Отпечаток совпадает' })).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
  await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
  await page.getByRole('tab', { name: 'Серверы' }).click();
  await expect(page.getByText('На связи')).toBeVisible();
  expect(await problems(page)).toEqual([]);
});

test('тёмная тема доступна, а живой фон останавливается по просьбе', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await problems(page)).toEqual([]);
  await page.getByRole('tab', { name: 'Этот компьютер' }).click();
  const seas = page.locator('canvas.sea');
  await expect(seas).toHaveCount(2);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(seas).toHaveCount(1);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await expect(seas).toHaveCount(2);
  await page.getByRole('button', { name: 'Оформление' }).click();
  await page.getByRole('button', { name: 'Живой фон' }).click();
  await expect(seas).toHaveCount(1);
  expect(await problems(page)).toEqual([]);
});

test('стол, проводник, карта и нагрузка доступны, в том числе без связи', async ({ running, page, server, keyPath, data }) => {
  test.slow();
  await running.addByKey(server, keyPath);
  await expect(page.getByRole('region', { name: 'Карта диска' }).getByText(/^сегодня/)).toBeVisible();
  await expect(page.getByRole('option').first()).toBeVisible();
  expect(await problems(page)).toEqual([]);

  await page.getByRole('button', { name: /^Программы/ }).click();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Во весь стол: Карта диска' }).click();
  expect(await problems(page)).toEqual([]);

  await page.getByRole('button', { name: 'Разложить окна' }).click();
  await page.getByRole('navigation', { name: 'Папки' }).getByRole('button', { name: 'Файлы сайта' }).click();
  await page.getByRole('option', { name: 'shop' }).dblclick();
  await page.getByRole('option', { name: 'docker-compose.yml' }).dblclick();
  await expect(page.locator('.cm-content')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('option', { name: '.env' }).dblclick();
  await expect(page.getByRole('button', { name: 'Показать DB_PASSWORD' })).toBeVisible();
  expect(await problems(page)).toEqual([]);

  const file = path.join(data, 'Новый.txt');
  await writeFile(file, 'x');
  await running.app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, [file]);
  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.keyboard.press('Escape');

  await server.exec('sh', '-c', 'pkill -f "sshd: deplo[y]" || true');
  await expect(page.getByText(/Нет связи\. Показано/)).toBeVisible();
  expect(await problems(page)).toEqual([]);
});

test('при «Уменьшить движение» всё появляется сразу', async ({ running, page, server, keyPath, data }) => {
  await mkdir(path.join(data, 'home', 'Downloads'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await running.addByKey(server, keyPath);
  const moving = (): Promise<number> => page.evaluate(() => document.getAnimations().filter((animation) => Number(animation.effect?.getComputedTiming().duration ?? 0) > 1).length);
  expect(await moving()).toBe(0);
  for (const name of ['Свернуть: Карта диска', 'Во весь стол: Проводник', 'Разложить окна']) {
    await page.getByRole('button', { name }).click();
    expect(await moving()).toBe(0);
  }
  await expect(page.getByRole('region', { name: 'Карта диска' })).toBeVisible();
});

test('масштаб 200 %: ничего не уходит за край и не пропадает', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  await running.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(2));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(800);
  const overflow = (): Promise<string[]> => page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.top, .servers, .add, .dock, .desk, .exp-tools, .disk-line')].filter((element) => element.getBoundingClientRect().right > innerWidth + 1 || element.scrollWidth > element.clientWidth + 1).map(({ className }) => className));
  await expect.poll(overflow).toEqual([]);
  for (const name of ['Проводник', TERMINAL, 'Нагрузка', 'Карта диска']) await expect(page.getByRole('group', { name: 'Окна' }).getByRole('button', { name })).toBeInViewport();
  await page.getByRole('tab', { name: 'Серверы' }).click();
  await expect.poll(overflow).toEqual([]);
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await expect.poll(overflow).toEqual([]);
});
