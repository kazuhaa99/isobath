import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, PASSWORD, type Running, test, type TestServer, writtenByApp } from './app';

const SHOP = '/var/www/shop';

/** Открывает папку по частям, как человек: через дерево и список. */
async function openShop(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Папки' }).getByRole('button', { name: 'Файлы сайта' }).click();
  await page.getByRole('option', { name: 'shop' }).dblclick();
  await expect(page.getByRole('option', { name: 'docker-compose.yml' })).toBeVisible();
}

/** Строки за краем не нарисованы, поэтому дерево прокручиваем, как человек. */
async function node(page: Page, name: string): Promise<Locator> {
  const item = page.getByRole('treeitem', { name, exact: true }).or(page.getByRole('treeitem', { name: new RegExp(`^${name} `) })).first();
  const side = page.locator('.side');
  await side.evaluate((element) => { element.scrollTop = 0; });
  await expect(async () => {
    if (await item.count()) return;
    await side.evaluate((element) => { element.scrollTop += 120; });
    expect(await item.count()).toBe(1);
  }).toPass({ intervals: [50], timeout: 5000 });
  return item;
}

const openItem = (page: Page, name: string): Promise<void> => page.getByRole('option', { name }).first().dblclick();

/** Подменяет окно выбора файлов: в тестах нажимать в нём некому. */
const choose = (running: Running, files: string[]): Promise<void> =>
  running.app.evaluate(({ dialog }, filePaths) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths }); }, files);

const md5 = async (server: TestServer, file: string): Promise<string> => (await server.exec('md5sum', file)).split(' ')[0] ?? '';

test.beforeEach(async ({ running, server, keyPath, data }) => {
  await mkdir(path.join(data, 'home', 'Downloads'));
  await running.addByKey(server, keyPath);
  await expect(running.page.getByRole('treeitem', { name: 'deploy' })).toBeVisible();
});

test('закрытая папка открывается через sudo, но только для чтения', async ({ page, server, data }) => {
  await page.getByRole('button', { name: 'Корень диска' }).click();
  await openItem(page, 'srv');
  await openItem(page, 'closed');
  await expect(page.getByText('Нет прав на эту папку')).toBeVisible();
  await page.getByRole('button', { name: 'Открыть как администратор' }).click();
  const field = page.getByLabel('Ваш пароль на сервере');
  await field.fill('не тот');
  await field.press('Enter');
  await expect(page.getByText('sudo не принял этот пароль')).toBeVisible();
  await field.fill(PASSWORD);
  await field.press('Enter');
  await expect(page.getByText('Права администратора')).toBeVisible();
  await openItem(page, 'file');
  await expect(page.locator('.cm-content')).toContainText('secret');
  /* Сервер запущен с -R, а пароля нет ни в списке процессов, ни на диске компьютера. */
  const processes = await server.exec('sh', '-c', 'ps -eo user,args');
  expect(processes).toMatch(/root .*sftp-server -R/);
  expect(processes).not.toContain(PASSWORD);
  expect(await writtenByApp(data)).not.toContain(PASSWORD);

  await page.getByRole('button', { name: 'Выключить' }).click();
  await expect(page.getByText('Нет прав на этот файл')).toBeVisible();
  await expect(page.getByText('secret', { exact: true })).toBeHidden();
  await expect.poll(() => server.exec('sh', '-c', 'pgrep -fc "sftp-server -[R]" || true')).toBe('0');
});

test('если sudo не спрашивает пароль, закрытая папка открывается сразу', async ({ page, server }) => {
  await server.exec('sh', '-c', 'echo "deploy ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/deploy');
  await page.getByRole('button', { name: 'Корень диска' }).click();
  await openItem(page, 'root');
  await page.getByRole('button', { name: 'Открыть как администратор' }).click();
  await expect(page.getByText('Права администратора')).toBeVisible();
  await expect(page.getByRole('option', { name: '.bashrc' })).toBeVisible();
});

test('дерево раскрывается по одной папке, быстрые места – только настоящие', async ({ page }) => {
  const side = page.getByRole('navigation', { name: 'Папки' });
  await expect(side.getByRole('button', { name: 'Файлы сайта' })).toBeVisible();
  await expect(side.getByRole('button', { name: 'Журналы' })).toBeVisible();
  for (const absent of ['Настройки сайта', 'Базы данных', 'Контейнеры', 'Ключи']) await expect(side.getByRole('button', { name: absent })).toHaveCount(0);

  await expect(page.getByRole('treeitem', { name: 'www' })).toHaveCount(0);
  await (await node(page, 'var')).locator('.twist').click();
  await expect(page.getByRole('treeitem', { name: 'www' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'shop' })).toHaveCount(0);
  await expect((await node(page, 'root'))).not.toHaveAttribute('aria-expanded');

  /* Всё то же с клавиатуры. */
  await (await node(page, 'www')).click();
  await page.getByRole('tree').press('ArrowRight');
  await expect(page.getByRole('treeitem', { name: 'shop' })).toBeVisible();
  await page.getByRole('tree').press('ArrowDown');
  await page.getByRole('tree').press('ArrowDown');
  await expect(page.getByRole('treeitem', { name: 'shop' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('option', { name: 'docker-compose.yml' })).toBeVisible();
});

test('трудные имена показаны как есть и открываются', async ({ page, server }) => {
  await openShop(page);
  await openItem(page, '<img src=x onerror=alert(1)>.txt');
  await expect(page.getByRole('heading', { name: '<img src=x onerror=alert(1)>.txt', exact: true })).toBeVisible();
  await expect(page.locator('.cm-content')).toHaveText('x');
  expect(await page.locator('img[src="x"]').count()).toBe(0);
  await page.getByRole('button', { name: 'Назад' }).click();

  for (const name of ['$(touch hacked) ; rm -rf.txt', "won't delete.txt", 'перенос␊строки.txt', '-rf', 'двойные "кавычки".txt']) {
    await openItem(page, name);
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.locator('.cm-content')).toBeVisible();
    await page.getByRole('button', { name: 'Назад' }).click();
  }
  await openItem(page, 'битая ссылка');
  await expect(page.getByText('Ссылка ведёт в никуда')).toBeVisible();
  expect(await server.exec('sh', '-c', `ls ${SHOP} /home/deploy | grep -c hacked`).catch(() => '1')).toMatch(/^1/);
});

test('значения .env скрыты, пока их не попросят показать', async ({ page }) => {
  await openShop(page);
  await openItem(page, '.env');
  const main = page.locator('.main');
  await expect(main).toContainText('DB_PASSWORD=');
  await expect(main).toContainText('# Настройки магазина');
  for (const secret of ['production', 'vydumannyy-parol', 'staryy-parol']) await expect(main).not.toContainText(secret);
  await page.getByRole('button', { name: 'Показать DB_PASSWORD' }).click();
  await expect(main).toContainText('vydumannyy-parol');
  await expect(main).not.toContainText('production');
  await page.getByRole('button', { name: 'Назад' }).click();
  await openItem(page, '.env');
  await expect(main).toContainText('DB_PASSWORD=');
  await expect(main).not.toContainText('vydumannyy-parol');
  await page.getByRole('button', { name: 'Назад' }).click();

  await openItem(page, 'config');
  await openItem(page, 'deploy.pem');
  await expect(page.getByText('Содержимое скрыто')).toBeVisible();
  await expect(main).not.toContainText('vydumannyy-klyuch');
  await page.getByRole('button', { name: 'Назад' }).click();
  await openItem(page, 'windows.txt');
  await expect(page.locator('.cm-content')).toHaveText('Привет');
});

test('большой файл читается с начала, двоичный не показан текстом, картинка видна', async ({ page }) => {
  await openShop(page);
  await openItem(page, 'big.log');
  await expect(page.getByText(/Показано начало: 5 МБ из 5,\d МБ/)).toBeVisible();
  await page.getByRole('button', { name: 'Загрузить дальше' }).click();
  await expect(page.getByText(/Показано начало/)).toBeHidden();
  await page.locator('.cm-content').press(process.platform === 'darwin' ? 'End' : 'Control+End');
  await expect(page.locator('.cm-content')).toContainText('запрос 89999 GET');
  await page.getByRole('button', { name: 'Назад' }).click();

  await openItem(page, 'public');
  await openItem(page, 'data.bin');
  await expect(page.getByText('Это не текст и не картинка')).toBeVisible();
  await page.getByRole('button', { name: 'Назад' }).click();
  await openItem(page, 'img');
  await openItem(page, 'fon.png');
  await expect(page.getByText('48 × 32')).toBeVisible();
});

test('открытый файл можно прочитать заново', async ({ page, server }) => {
  await openShop(page);
  await openItem(page, 'docker-compose.yml');
  await expect(page.locator('.cm-content')).toContainText('shop-web:4.12');
  await server.exec('sh', '-c', `echo '# дописали' >> ${SHOP}/docker-compose.yml`);
  await page.getByRole('button', { name: 'Прочитать заново' }).click();
  await expect(page.locator('.cm-content')).toContainText('# дописали');
});

test('нет прав: объясняем и подставляем команду, но не запускаем', async ({ running, page }) => {
  await (await node(page, 'root')).click();
  await expect(page.getByText('Нет прав на эту папку')).toBeVisible();
  await running.shell.clear();
  await page.getByRole('button', { name: 'Подставить команду' }).click();
  await running.shell.waitFor('sudo ls -la -- /root');
  await page.waitForTimeout(700);
  /* Команда набрана, но sudo не спрашивал пароль: Enter никто не нажимал. */
  expect(await running.shell.output()).not.toMatch(/password for|пароль/i);
});

test('пустая папка предлагает загрузить файлы', async ({ page }) => {
  await openShop(page);
  await openItem(page, 'пустая');
  await expect(page.getByText('Папка пустая')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать файлы' })).toBeVisible();
});

test('папка на 10 000 файлов не подвешивает окно', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Папки' }).getByRole('button', { name: 'Файлы сайта' }).click();
  await expect(page.getByRole('option', { name: 'many' })).toBeVisible();
  await page.evaluate(() => {
    const store = window as unknown as { __gap: number };
    store.__gap = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      store.__gap = Math.max(store.__gap, now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openItem(page, 'many');
  const list = page.getByRole('listbox');
  await expect(list).toHaveAccessibleName('/var/www/many, 10\u00a0000 строк');
  await list.press('End');
  await expect(page.getByRole('option', { name: 'file-10000.txt' })).toBeVisible();
  await list.press('Home');
  await expect(page.getByRole('option', { name: 'file-00001.txt' })).toBeVisible();
  expect(await page.getByRole('option').count()).toBeLessThan(80);
  expect(await page.evaluate(() => (window as unknown as { __gap: number }).__gap)).toBeLessThan(400);
});

test('скачивание: файл цел, занятое имя не затирается', async ({ page, server, data }) => {
  const downloads = path.join(data, 'home', 'Downloads');
  await writeFile(path.join(downloads, 'big.log'), 'мой старый файл');
  await openShop(page);
  await page.getByRole('option', { name: 'big.log' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Скачать' }).click();
  await expect(page.getByText('Сохранён в «Загрузки»')).toBeVisible();
  expect((await readdir(downloads)).sort()).toEqual(['big (2).log', 'big.log']);
  expect(await readFile(path.join(downloads, 'big.log'), 'utf8')).toBe('мой старый файл');
  const { createHash } = await import('node:crypto');
  expect(createHash('md5').update(await readFile(path.join(downloads, 'big (2).log'))).digest('hex')).toBe(await md5(server, `${SHOP}/big.log`));
});

test('отмена скачивания убирает недокачанный файл', async ({ page, server, data }) => {
  const downloads = path.join(data, 'home', 'Downloads');
  await server.exec('sh', '-c', `truncate -s 3G ${SHOP}/huge.bin`);
  await openShop(page);
  await page.getByRole('option', { name: 'huge.bin' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Скачать' }).click();
  await expect(page.getByText(/из 3 ГБ, .*\/с, осталось/)).toBeVisible();
  expect(await readdir(downloads)).toHaveLength(1);
  await page.getByRole('button', { name: 'Отменить huge.bin' }).click();
  await expect(page.getByRole('list', { name: 'Передачи' })).toBeHidden();
  await expect.poll(() => readdir(downloads)).toEqual([]);
});

test('обрыв связи: скачивание ждёт и продолжается, файл цел', async ({ page, server, data }) => {
  test.slow();
  const downloads = path.join(data, 'home', 'Downloads');
  await server.exec('sh', '-c', `head -c 200M /dev/urandom > ${SHOP}/half.bin`);
  await openShop(page);
  await page.getByRole('option', { name: 'half.bin' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Скачать' }).click();
  await expect(page.getByText(/ из 200 МБ, /)).toBeVisible();
  await server.exec('sh', '-c', 'pkill -f "sshd: deplo[y]" || true');
  await expect(page.getByText(/Ждёт связи, передано [\d,]+ МБ из 200 МБ/)).toBeVisible();
  await expect(page.getByText('Сохранён в «Загрузки»')).toBeVisible({ timeout: 40_000 });
  const { createHash } = await import('node:crypto');
  expect(createHash('md5').update(await readFile(path.join(downloads, 'half.bin'))).digest('hex')).toBe(await md5(server, `${SHOP}/half.bin`));
});

test('загрузка: без согласия ничего не меняется, замена только с согласия', async ({ running, page, server, data }) => {
  const fresh = path.join(data, 'Отчёт за декабрь.txt');
  const old = path.join(data, "won't delete.txt");
  await writeFile(fresh, 'новый');
  await writeFile(old, 'заменённый');
  await server.exec('chmod', '640', `${SHOP}/won't delete.txt`);
  await openShop(page);
  await choose(running, [fresh, old, data]);

  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`Папка ${SHOP}`);
  await expect(dialog).toContainText('put Отчёт за декабрь.txt');
  await expect(dialog).toContainText('Заменит файл на сервере');
  await expect(dialog).toContainText('Папки целиком пока не загружаются');
  await dialog.getByRole('button', { name: 'Отменить' }).click();
  expect(await server.exec('ls', '-A', SHOP)).not.toContain('Отчёт');

  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await dialog.getByRole('button', { name: 'Загрузить новые' }).click();
  await expect(page.getByRole('option', { name: 'Отчёт за декабрь.txt' })).toBeVisible();
  expect(await server.exec('cat', `${SHOP}/won't delete.txt`)).toBe('Не удаляйте');

  await choose(running, [old]);
  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await dialog.getByRole('button', { name: 'Заменить 1 файл' }).click();
  await expect.poll(() => server.exec('cat', `${SHOP}/won't delete.txt`)).toBe('заменённый');
  expect(await server.exec('stat', '-c', '%a %U', `${SHOP}/won't delete.txt`)).toBe('640 deploy');
  expect(await server.exec('ls', '-A', SHOP)).not.toContain('.isobath-');
});

test('загрузка перетаскиванием, в закрытую папку – понятный отказ', async ({ page, server }) => {
  await openShop(page);
  /* Файл из памяти страницы пути не имеет, поэтому мост его не пропустит: подделать путь нельзя. */
  const forged = await page.evaluate(() => window.isobath.upload.dropped('3f0c5d9e-8a51-4c67-9d3c-0f6f0b8a7c11', '/tmp', [new File(['x'], 'C:\\secret.txt')]));
  expect(forged.ok).toBe(false);

  const drop = async (): Promise<void> => {
    const input = await page.evaluateHandle(() => {
      const element = document.createElement('input');
      element.type = 'file';
      element.id = 'test-drop';
      document.body.append(element);
      return element;
    });
    await input.asElement()?.setInputFiles(path.resolve('package.json'));
    await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('#test-drop');
      const transfer = new DataTransfer();
      for (const file of input?.files ?? []) transfer.items.add(file);
      input?.remove();
      for (const type of ['dragover', 'drop']) document.querySelector('.main')?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
  };
  await drop();
  await page.getByRole('dialog').getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByRole('option', { name: 'package.json' })).toBeVisible();
  expect(await server.exec('cat', `${SHOP}/package.json`)).toContain('"isobath"');

  await (await node(page, 'etc')).click();
  await expect(page.getByRole('listbox')).toHaveAccessibleName(/^\/etc,/);
  await drop();
  await page.getByRole('dialog').getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByText('Нет прав на запись в папку /etc.')).toBeVisible();
});

test('терминал открывается в папке с трудным именем', async ({ running, page, server }) => {
  const evil = `a'\\'; touch pwned #$(id)`;
  await server.exec('mkdir', '-p', `/home/deploy/${evil}`);
  await server.exec('chmod', '777', `/home/deploy/${evil}`);
  await page.getByRole('button', { name: 'Прочитать заново' }).click();
  await openItem(page, evil);
  await expect(page.getByText('Папка пустая')).toBeVisible();
  await running.shell.clear();
  await page.getByRole('button', { name: 'Терминал здесь' }).click();
  await expect(page.getByRole('tab', { name: evil })).toHaveAttribute('aria-selected', 'true');
  await running.shell.waitFor(/\$ /);
  await running.shell.run('pwd | md5sum; echo "$0"');
  const { createHash } = await import('node:crypto');
  await running.shell.waitFor(createHash('md5').update(`/home/deploy/${evil}\n`).digest('hex'));
  expect(await server.exec('sh', '-c', 'find /home /tmp / -maxdepth 1 -name "pwned*"')).toBe('');
  await page.getByRole('tab', { name: evil }).press('Delete');
  await expect(page.getByRole('tab', { name: evil })).toHaveCount(0);
});

test('проводник идёт за cd, когда оболочка сообщает папку, и не идёт, когда выключен', async ({ running, page }) => {
  const crumbs = page.getByRole('navigation', { name: 'Путь' });
  await running.shell.run('cd /var/log');
  await page.waitForTimeout(500);
  await expect(crumbs).toHaveText('/home/deploy');

  await page.getByRole('button', { name: 'Идти за терминалом' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Подставить команду' }).click();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Идти за терминалом' })).toHaveAttribute('aria-pressed', 'true');
  await expect(crumbs).toHaveText('/home/deploy');
  await running.shell.run("cd '/var/www/shop/Фото товаров'");
  await expect(crumbs).toHaveText('/var/www/shop/Фото товаров');

  await page.getByRole('button', { name: 'Идти за терминалом' }).click();
  await page.locator('.xterm-screen').click();
  await running.shell.run('cd /etc');
  await page.waitForTimeout(500);
  await expect(crumbs).toHaveText('/var/www/shop/Фото товаров');
});

test('без связи остаётся прочитанное, после неё проводник работает дальше', async ({ page, server }) => {
  await openShop(page);
  await server.exec('sh', '-c', 'pkill -f "sshd: deplo[y]" || true');
  await expect(page.getByText('Нет связи. Показано то, что было прочитано раньше.')).toBeVisible();
  await expect(page.getByRole('option', { name: 'docker-compose.yml' })).toBeVisible();
  await server.exec('sh', '-c', `touch ${SHOP}/после-обрыва.txt`);
  await expect(page.getByRole('option', { name: 'после-обрыва.txt' })).toBeVisible({ timeout: 15_000 });
});

test('обрыв связи: загрузка на сервер ждёт и продолжается, файл цел', async ({ running, page, server, data }) => {
  test.slow();
  const { createHash, randomBytes } = await import('node:crypto');
  const file = path.join(data, 'большой.bin');
  const bytes = randomBytes(150 * 1024 * 1024);
  await writeFile(file, bytes);
  await openShop(page);
  await choose(running, [file]);
  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByText(/ из 150 МБ, /)).toBeVisible();
  await server.exec('sh', '-c', 'pkill -f "sshd: deplo[y]" || true');
  await expect(page.getByText(/Ждёт связи, передано [\d,]+ (КБ|МБ) из 150 МБ/)).toBeVisible();
  expect(await server.exec('ls', '-A', SHOP)).not.toContain('большой.bin');
  await expect(page.getByText(`Загружен в ${SHOP}`)).toBeVisible({ timeout: 40_000 });
  expect(await md5(server, `${SHOP}/большой.bin`)).toBe(createHash('md5').update(bytes).digest('hex'));
  expect(await server.exec('ls', '-A', SHOP)).not.toContain('.isobath-');
});

test('при закрытии во время передачи приложение спрашивает и убирает недописанное', async ({ running, page, server, data }) => {
  const file = path.join(data, 'большой.bin');
  await writeFile(file, Buffer.alloc(300 * 1024 * 1024, 7));
  await openShop(page);
  await choose(running, [file]);
  await running.app.evaluate(({ dialog }) => {
    const store = globalThis as { __asked?: string[]; __answer?: number };
    store.__asked = [];
    store.__answer = 1;
    dialog.showMessageBox = (async (_window: unknown, options: { message: string }) => {
      store.__asked?.push(options.message);
      return { response: store.__answer ?? 1, checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;
  });
  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Загрузить' }).click();
  await expect(page.getByText(/ из 300 МБ, /)).toBeVisible();
  const close = (): Promise<void> => running.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await close();
  await expect(page.getByText(/ из 300 МБ/)).toBeVisible();
  expect(await running.app.evaluate(() => (globalThis as { __asked?: string[] }).__asked)).toEqual(['Файл ещё передаётся']);

  await running.app.evaluate(() => { (globalThis as { __answer?: number }).__answer = 0; });
  const closed = running.app.waitForEvent('close');
  await close();
  await closed;
  expect(await server.exec('ls', '-A', SHOP)).not.toMatch(/\.isobath-|большой/);
});
