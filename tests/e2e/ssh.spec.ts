import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import ssh2 from 'ssh2';
import { docker, expect, PASSWORD, Running, test, TestServer, USER, writtenByApp } from './app';

test('сервер добавляется по ключу только после сверки отпечатка', async ({ running, page, server, keyPath }) => {
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByText('Укажите адрес: имя или IP')).toBeVisible();

  await page.getByLabel('Название', { exact: true }).fill('web-01');
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByLabel('Файл ключа', { exact: true }).fill(keyPath);
  await page.getByRole('button', { name: 'Проверить' }).click();

  await expect(page.getByRole('heading', { name: 'Это точно ваш сервер?' })).toBeVisible();
  expect((await page.locator('.fp').innerText()).replaceAll(' ', '')).toBe(await server.fingerprint());
  await expect(page.getByText(/OpenSSH 9/)).toBeVisible();
  /* Пока человек не подтвердил ключ, сервер не видел даже имени пользователя. */
  expect(await docker('logs', server.name)).not.toContain(USER);

  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
  await expect(page.getByRole('heading', { name: 'Права администратора есть' })).toBeVisible();
  await page.getByRole('button', { name: 'Сохранить и открыть' }).click();

  await expect(page.getByText('Команды выполняются на сервере web-01')).toBeVisible();
  await running.shell.waitFor(/deploy@.*\$ /);
  await running.shell.run('echo "я $(whoami), $((6 * 7))"');
  await running.shell.waitFor('я deploy, 42');
});

test('пароль: ошибка объясняется, сохранённый зашифрован, незапомненный спрашивается снова', async ({ data, server }) => {
  let running = await Running.start(data);
  let { page } = running;
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByText('Пароль', { exact: true }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();

  const field = page.getByRole('textbox', { name: 'Пароль', exact: true });
  await field.fill('ne-tot-parol');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByText('Сервер не принял этот пароль')).toBeVisible();
  await field.fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
  await running.shell.waitFor(/\$ /);
  await running.stop();

  running = await Running.start(data);
  ({ page } = running);
  await page.getByRole('button', { name: /127\.0\.0\.1.*Нужен пароль/ }).click();
  await page.getByRole('textbox', { name: 'Пароль', exact: true }).fill(PASSWORD);
  await page.getByLabel('Запомнить на этом компьютере').check();
  await page.getByRole('button', { name: 'Войти' }).click();
  await running.shell.waitFor(/\$ /);
  await running.stop();

  running = await Running.start(data);
  await expect(running.page.getByText('На связи')).toBeVisible();
  await running.stop();
  const written = await writtenByApp(data);
  expect(written).toContain('"auth": "password"');
  expect(written).not.toContain(PASSWORD);
  expect(written).not.toContain('ne-tot-parol');
});

test('ключ с парольной фразой: фраза спрашивается, сам ключ никуда не копируется', async ({ running, page, data, server }) => {
  const phrase = 'tri-chayki';
  const pair = ssh2.utils.generateKeyPairSync('ed25519', { passphrase: phrase, cipher: 'aes256-ctr', rounds: 16 });
  await server.exec('sh', '-c', `echo '${pair.public}' >> /etc/ssh/authorized/${USER}`);
  const file = path.join(data, 'home', '.ssh', 'id_phrase');
  await writeFile(file, pair.private);

  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByLabel('Файл ключа', { exact: true }).fill(file);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
  await page.getByLabel('Парольная фраза', { exact: true }).fill('ne-ta');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByText('Фраза не подошла к ключу')).toBeVisible();
  await page.getByLabel('Парольная фраза', { exact: true }).fill(phrase);
  await page.getByLabel('Запомнить на этом компьютере').check();
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
  await running.shell.waitFor(/\$ /);
  await running.stop();

  const written = await writtenByApp(data);
  expect(written).toContain('id_phrase');
  expect(written).not.toContain(phrase);
  expect(written).not.toContain(pair.private.split('\n')[2]);
  expect(written).not.toContain('PRIVATE KEY');
});

test('смена ключа сервера останавливает подключение до отправки пароля', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  const before = await server.fingerprint();
  await server.changeKey();
  const after = await server.fingerprint();
  expect(after).not.toBe(before);

  await expect(page.getByRole('heading', { name: /у web-01 другой ключ/ })).toBeVisible({ timeout: 15_000 });
  const shown = (await page.locator('.keys .mono').allInnerTexts()).map((text) => text.replaceAll(' ', ''));
  expect(shown).toEqual([before, after]);
  await page.waitForTimeout(3000);
  /* Журнал после перезапуска: подключения были, а попыток войти не было. */
  const log = (await docker('logs', server.name)).split('Received signal 15').at(-1);
  expect(log).toContain('[preauth]');
  expect(log).not.toMatch(/Accepted|Failed|Invalid user/);

  /* «Закрыть» возвращает к списку, но не снимает остановку: при открытии сервера предупреждение на месте. */
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Серверы', exact: true })).toBeVisible();
  await expect(page.getByText('Ключ сервера изменился')).toBeVisible();
  await page.getByRole('tab', { name: 'web-01' }).click();
  await expect(page.getByRole('heading', { name: /другой ключ/ })).toBeVisible();

  /* Пока человек сверял отпечаток, ключ сменился ещё раз: старый ответ не принимается. */
  const trust = page.getByRole('button', { name: 'Доверять новому ключу' });
  const compared = page.getByLabel('Новый отпечаток сверен и совпадает');
  await expect(trust).toBeDisabled();
  await compared.check();
  await server.changeKey();
  const latest = await server.fingerprint();
  await trust.click();
  await expect(page.getByText('Ключ сервера изменился ещё раз. Сверьте новый отпечаток.')).toBeVisible();
  await expect(compared).not.toBeChecked();
  expect((await page.locator('.keys .mono').last().innerText()).replaceAll(' ', '')).toBe(latest);

  await compared.check();
  await trust.click();
  await expect(page.getByText(/На связи/)).toBeVisible();
});

test('после обрыва связь возвращается, а команды не повторяются', async ({ running, page, server, keyPath }) => {
  const { shell } = running;
  await running.addByKey(server, keyPath);
  await shell.run('echo раз >> ~/count; echo "было $(wc -l < ~/count)"');
  await shell.waitFor('было 1');

  await docker('stop', '-t', '0', server.name);
  await expect(page.getByText('Связь потеряна. Ввод остановлен, прошлые команды не повторятся')).toBeVisible();
  await expect(page.getByText(/Нет связи, повтор через \d+ с/)).toBeVisible();
  /* Набранное без связи не должно выполниться и после её возвращения. */
  await shell.run('echo два >> ~/count');
  await shell.clear();
  await docker('start', server.name);

  await expect(page.getByText('Команды выполняются на сервере web-01')).toBeVisible({ timeout: 25_000 });
  await shell.waitFor(/deploy@.*\$ /);
  await shell.run('echo "строк: $(wc -l < ~/count)"');
  await shell.waitFor('строк: 1');
  expect(await shell.output()).not.toContain('echo раз');
});

test('молчаливый обрыв замечается сам', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  await docker('pause', server.name);
  await expect(page.getByText('Связь потеряна. Ввод остановлен, прошлые команды не повторятся')).toBeVisible({ timeout: 16_000 });
  await docker('unpause', server.name);
});

test('vim, htop и цвета работают, Ctrl+V в vim остаётся командой vim', async ({ running, page, server, keyPath }) => {
  const { shell } = running;
  await running.addByKey(server, keyPath);
  await running.setClipboard('из буфера');

  await shell.run('vim -u NONE -N /tmp/note.txt');
  await shell.waitFor('\u001b[?1049h');
  await page.keyboard.type('iпривет');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+V');
  await page.keyboard.press('Escape');
  await page.keyboard.type(':wq');
  await page.keyboard.press('Enter');
  await shell.waitFor('\u001b[?1049l');
  await shell.run('echo "в файле: $(cat /tmp/note.txt)"');
  await shell.waitFor('в файле: привет');

  await shell.clear();
  await shell.run('htop');
  await shell.waitFor(/Mem|F10/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath('htop.png') });
  await page.keyboard.press('q');
  await shell.run('stty size');
  await shell.waitFor(/\d+ \d+\r/);
});

test('список показывает нагрузку и диск, а без связи – прошлые данные с датой', async ({ data, server, keyPath }) => {
  let running = await Running.start(data);
  await running.addByKey(server, keyPath, 'web-01', 'Рабочие');
  let { page } = running;
  await page.getByRole('tab', { name: 'Серверы' }).click();
  const row = page.getByRole('listitem').getByRole('button').first();
  await expect(row).toContainText('На связи');
  await expect(row).toContainText(/\d+ %.*\d+ %/, { timeout: 10_000 });
  await expect(row).toContainText(/Занято [\d,]+ из [\d\s,]+ ГБ/);
  await expect(page.getByRole('heading', { name: 'Рабочие' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Свободно/ })).toBeVisible();

  await page.getByLabel('Поиск серверов').fill('нет такого');
  await expect(page.getByText('Ничего не нашлось')).toBeVisible();
  await page.getByLabel('Поиск серверов').fill('127.0');
  await expect(row).toBeVisible();
  await running.stop();

  await docker('stop', '-t', '0', server.name);
  running = await Running.start(data);
  ({ page } = running);
  const offline = page.getByRole('listitem').getByRole('button').first();
  await expect(offline).toContainText('Не в сети');
  await expect(offline).toContainText(/Данные: сегодня, \d\d:\d\d/);
  await expect(offline).toContainText(/Занято [\d,]+/);
  await running.stop();
});

test('при смене адреса сохранённый пароль не уходит на новый сервер', async ({ running, page, server }) => {
  const other = await TestServer.start();
  try {
    await page.getByRole('button', { name: 'Добавить сервер' }).click();
    await page.getByLabel('Название', { exact: true }).fill('web-01');
    await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
    await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
    await page.getByLabel('Пользователь', { exact: true }).fill(USER);
    await page.getByText('Пароль', { exact: true }).click();
    await page.getByRole('button', { name: 'Проверить' }).click();
    await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
    await page.getByRole('textbox', { name: 'Пароль', exact: true }).fill(PASSWORD);
    await page.getByLabel('Запомнить на этом компьютере').check();
    await page.getByRole('button', { name: 'Войти' }).click();
    await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
    await running.shell.waitFor(/\$ /);

    await page.getByRole('tab', { name: 'Серверы' }).click();
    await page.getByRole('button', { name: 'Действия с web-01' }).click();
    await page.getByRole('button', { name: 'Изменить' }).click();
    await page.getByLabel('Порт', { exact: true }).fill(String(other.port));
    await page.getByRole('button', { name: 'Проверить' }).click();
    await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
    await expect(page.getByRole('heading', { name: 'Нужен пароль' })).toBeVisible();
    expect(await docker('logs', other.name)).not.toMatch(/Accepted|Failed/);
  } finally {
    await other.remove();
  }
});

test('вход через SSH-агент', async ({ data, server }) => {
  /* Настоящего агента пользователя тесты не касаются: отвечает подставной, с одноразовым ключом. */
  const key = ssh2.utils.parseKey(server.privateKey);
  if (key instanceof Error) throw key;
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\isobath-test-${server.port}` : path.join(data, 'agent.sock');
  const agent = createServer((socket) => {
    const protocol = new ssh2.AgentProtocol(false);
    protocol.on('identities', (request) => protocol.getIdentitiesReply(request, [key]));
    protocol.on('sign', (request, _key, bytes) => protocol.signReply(request, key.sign(bytes) as Buffer));
    socket.on('error', () => undefined);
    socket.pipe(protocol).pipe(socket);
  });
  await new Promise<void>((done) => agent.listen(pipe, done));
  const running = await Running.start(data, { SSH_AUTH_SOCK: pipe });
  const { page } = running;
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByText('SSH-агент', { exact: true }).click();
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
  await expect(page.getByRole('heading', { name: 'Вход выполнен' })).toBeVisible();
  await running.stop();
  agent.close();
});

test('в узком окне ничего не уходит за край', async ({ app, page, running, server, keyPath }) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(960, 700));
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
  await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
  await page.getByLabel('Пользователь', { exact: true }).fill(USER);
  await page.getByLabel('Файл ключа', { exact: true }).fill(keyPath);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.locator('.cmd')).toBeVisible();
  const sticksOut = (inner: string, outer: string) =>
    page.evaluate(([a, b]) => document.querySelector(a as string)!.getBoundingClientRect().right - document.querySelector(b as string)!.getBoundingClientRect().right, [inner, outer]);
  expect(await sticksOut('.cmd', '.key')).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
  await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
  await running.shell.waitFor(/\$ /);
  await page.getByRole('tab', { name: 'Серверы' }).click();
  await expect(page.getByRole('img', { name: /Свободно/ })).toBeVisible();
  expect(await sticksOut('.seg', '.srow')).toBeLessThan(0);
  expect(await page.evaluate(() => document.querySelector('.servers')!.scrollWidth <= document.querySelector('.servers')!.clientWidth)).toBe(true);
});

test('импорт берёт серверы из ~/.ssh/config', async ({ data }) => {
  await writeFile(path.join(data, 'home', '.ssh', 'config'), 'Host shop\n  HostName 192.0.2.10\n  User ivan\n  Port 2222\n  IdentityFile ~/.ssh/id_shop\n\nHost inside\n  HostName 192.0.2.20\n  ProxyJump shop\n');
  const running = await Running.start(data);
  const { page } = running;
  await page.getByRole('button', { name: 'Добавить сервер' }).click();
  await expect(page.getByRole('button', { name: /inside/ })).toBeDisabled();
  await expect(page.getByText('Подключение через другой сервер пока не поддерживается')).toBeVisible();
  await page.getByRole('button', { name: /shop/ }).click();
  await expect(page.getByLabel('Адрес', { exact: true })).toHaveValue('192.0.2.10');
  await expect(page.getByLabel('Порт', { exact: true })).toHaveValue('2222');
  await expect(page.getByLabel('Пользователь', { exact: true })).toHaveValue('ivan');
  await expect(page.getByLabel('Файл ключа', { exact: true })).toHaveValue(path.join(data, 'home', '.ssh', 'id_shop'));
  /* Предохранитель тестов: дальше этого компьютера приложение не подключается. */
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByRole('heading', { name: 'Сервер не ответил' })).toBeVisible();
  await running.stop();
});

test('PowerShell на сервере предлагается, если установлен', async ({ running, page, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  await page.getByRole('button', { name: 'Открыть PowerShell' }).click();
  await running.shell.waitFor('PowerShell 7 (заглушка)');
  await expect(page.getByRole('tab', { name: 'PowerShell на сервере' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Этот компьютер' }).last().click();
  await expect(page.getByText('Команды выполняются на этом компьютере')).toBeVisible();
});

test('убранный сервер забывается целиком', async ({ running, page, data, server, keyPath }) => {
  await running.addByKey(server, keyPath);
  await page.getByRole('tab', { name: 'Серверы' }).click();
  await page.getByRole('button', { name: 'Действия с web-01' }).click();
  await page.getByRole('button', { name: 'Убрать из списка' }).click();
  await page.getByRole('button', { name: 'Убрать', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Серверов пока нет' })).toBeVisible();
  await running.stop();
  const written = await writtenByApp(data);
  expect(written).not.toContain('web-01');
  expect(written).not.toContain('ssh-ed25519');
});
