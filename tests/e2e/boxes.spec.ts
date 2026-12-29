import type { Locator, Page } from '@playwright/test';
import { expect, PASSWORD, test, type TestServer } from './app';

const win = (page: Page, name: string): Locator => page.getByRole('region', { name, exact: true });
const open = (page: Page, name: string): Promise<void> => page.getByRole('group', { name: 'Окна' }).getByRole('button', { name }).click();

/** Настоящий Docker внутри контейнера не нужен: проверяем, что приложение запускает и как понимает ответ. */
const fakeDocker = (server: TestServer): Promise<string> =>
  server.exec('sh', '-c', `cat > /usr/bin/docker <<'END'
#!/bin/sh
[ "$(id -u)" = 0 ] || { echo "permission denied while trying to connect to the Docker daemon socket" >&2; exit 1; }
id=$(printf 'a%.0s' $(seq 64)); f=/run/fake-docker
[ -f $f ] || echo running > $f
echo "$*" >> /run/fake-docker.log
case "$1" in
  ps) [ "$2" = -q ] && exit 0
    if [ "$(cat $f)" = running ]; then s='Up 3 hours'; else s='Exited (1) 5 minutes ago'; fi
    printf '%s\\t%s\\tshop-web-1\\tshop:4.12\\t%s\\t0.0.0.0:8080->80/tcp\\tshop\\n' "$id" "$(cat $f)" "$s";;
  stats) printf '%s\\t12.50%%\\t64MiB / 1GiB\\n' "$id";;
  logs) printf '\\033[31mстрока журнала\\033[0m\\n';;
  stop) echo exited > $f;;
  start|restart) echo running > $f;;
esac
END
chmod +x /usr/bin/docker`);

test('контейнеры: через sudo видно состояние и журнал, а остановка ждёт согласия', async ({ running, page, server, keyPath }) => {
  await fakeDocker(server);
  await running.addByKey(server, keyPath);
  await open(page, 'Контейнеры');
  const boxes = win(page, 'Контейнеры');
  await expect(boxes.getByText('Нет прав на Docker')).toBeVisible();
  await boxes.getByRole('button', { name: 'Открыть через sudo' }).click();
  const field = page.getByLabel('Ваш пароль на сервере');
  await field.fill(PASSWORD);
  await field.press('Enter');
  await expect(boxes.getByText('Работает 1 из 1 контейнера')).toBeVisible();
  await expect(boxes.getByRole('listitem')).toContainText(/shop-web-1.*Работает.*3 часа · 8080 → 80.*13 %.*64 МБ/);

  await boxes.getByRole('button', { name: /^shop-web-1/ }).click();
  await expect(boxes.getByLabel('Последние строки журнала')).toHaveText('строка журнала');

  await boxes.getByRole('button', { name: 'Остановить shop-web-1' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Отменить' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await server.exec('cat', '/run/fake-docker.log')).not.toContain('stop');
  await boxes.getByRole('button', { name: 'Остановить shop-web-1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Остановить' }).click();
  await expect(boxes.getByText('Упал с кодом 1')).toBeVisible();
  await boxes.getByRole('button', { name: 'Запустить shop-web-1' }).click();
  await expect(boxes.getByText('Работает', { exact: true })).toBeVisible();

  /* Закрытое окно ничего на сервере не оставляет. */
  const watching = (): Promise<string> => server.exec('sh', '-c', 'pgrep -fc "[i]sobath containers" || true');
  expect(Number(await watching())).toBeGreaterThan(0);
  expect(await server.exec('sh', '-c', 'ps -eo args')).not.toContain(PASSWORD);
  await page.getByRole('button', { name: 'Закрыть: Контейнеры' }).click();
  await expect.poll(watching, { timeout: 10_000 }).toBe('0');
});

test('git: видно ветку и новые коммиты, обновление идёт только вперёд и после согласия', async ({ running, page, server, keyPath }) => {
  await server.exec('su', 'deploy', '-c', `set -e; cd ~; git config --global user.name Анна; git config --global user.email a@example.com; git config --global init.defaultBranch main
git init -q --bare origin.git; git clone -q origin.git work 2>/dev/null; cd work; echo 1 > app.txt; git add .; git commit -qm "Первый коммит"; git push -q origin main
cd ..; mkdir sites; git clone -q origin.git sites/shop; cd work; echo 2 > app.txt; git commit -qam "Новая цена"; git push -q origin main; echo x > ~/sites/shop/черновик.txt`);
  await server.exec('sh', '-c', 'git init -q /srv/root-repo');
  await running.addByKey(server, keyPath);
  await open(page, 'Git');
  const git = win(page, 'Git');
  const repo = (name: string): Locator => git.getByRole('navigation', { name: 'Репозитории' }).getByRole('button', { name: new RegExp(`^${name}`) });
  await expect(repo('root-repo')).toContainText('принадлежит другому пользователю');
  await repo('shop').click();
  await expect(git.getByText('черновик.txt')).toBeVisible();
  await expect(git.getByText('Первый коммит')).toBeVisible();
  await git.getByRole('button', { name: 'Проверить новое' }).click();
  await expect(repo('shop')).toContainText('1 новый коммит можно забрать');
  const head = (): Promise<string> => server.exec('su', 'deploy', '-c', 'cat ~/sites/shop/app.txt');
  expect(await head()).toBe('1');
  await git.getByRole('button', { name: 'Обновить', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Обновить' }).click();
  await expect(git.getByText('Новая цена')).toBeVisible();
  expect(await head()).toBe('2');
  expect(await server.exec('su', 'deploy', '-c', 'cat ~/sites/shop/черновик.txt')).toBe('x');
});
