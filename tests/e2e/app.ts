import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { test as base, _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import ssh2 from 'ssh2';

const run = promisify(execFile);
export const IMAGE = 'isobath-test-ssh';
export const USER = 'deploy';
export const PASSWORD = 'pristan-7';
/** Окно терминала на Mac называется иначе. */
export const TERMINAL = process.platform === 'darwin' ? 'Терминал' : 'PowerShell';

export const docker = async (...args: string[]): Promise<string> => {
  const { stdout, stderr } = await run('docker', args, { encoding: 'utf8' });
  return `${stdout}${stderr}`.trim();
};

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail).listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => done(typeof address === 'object' && address ? address.port : 0));
    });
  });

/** Одноразовый SSH-сервер в Docker. Слушает только этот компьютер. */
export class TestServer {
  private constructor(readonly name: string, readonly port: number, readonly privateKey: string) {}

  static async start(): Promise<TestServer> {
    const keys = ssh2.utils.generateKeyPairSync('ed25519');
    const port = await freePort();
    const name = `isobath-test-${port}`;
    await docker('run', '-d', '--name', name, '-p', `127.0.0.1:${port}:22`, '-e', `AUTHORIZED_KEY=${keys.public}`, IMAGE);
    const server = new TestServer(name, port, keys.private);
    await server.listening();
    return server;
  }

  exec(...command: string[]): Promise<string> {
    return docker('exec', this.name, ...command);
  }

  async listening(): Promise<void> {
    await expect.poll(() => docker('logs', this.name), { timeout: 10_000 }).toContain('Server listening');
  }

  async fingerprint(): Promise<string> {
    const line = await this.exec('ssh-keygen', '-lf', '/etc/ssh/keys/ssh_host_ed25519_key.pub');
    return /SHA256:(\S+)/.exec(line)?.[1] ?? '';
  }

  /** Как после переустановки сервера: адрес тот же, ключ другой. */
  async changeKey(): Promise<void> {
    await this.exec('sh', '-c', 'rm /etc/ssh/keys/*');
    await docker('restart', '-t', '0', this.name);
    await expect.poll(() => this.exec('sh', '-c', 'cat /etc/ssh/keys/*.pub && pgrep -x sshd').catch(() => ''), { timeout: 10_000 }).toContain('ssh-ed25519');
  }

  remove(): Promise<string> {
    return docker('rm', '-f', this.name);
  }
}

/** Помощник для терминала: печатает в окно и читает настоящий вывод оболочки. */
export class Shell {
  constructor(private readonly page: Page) {}

  output(): Promise<string> {
    return this.page.evaluate(() => (window as unknown as { __out: string }).__out);
  }

  clear(): Promise<void> {
    return this.page.evaluate(() => { (window as unknown as { __out: string }).__out = ''; });
  }

  async run(command: string): Promise<void> {
    await this.page.keyboard.type(command);
    await this.page.keyboard.press('Enter');
  }

  async waitFor(text: string | RegExp, timeout = 8_000): Promise<void> {
    const pattern = typeof text === 'string' ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : text;
    await expect.poll(() => this.output(), { timeout }).toMatch(pattern);
  }
}

/** Запущенное приложение со своей папкой данных. Папку можно передать следующему запуску. */
export class Running {
  /** Чтобы упавший тест не оставлял за собой запущенное приложение. */
  static readonly started = new Set<Running>();

  private constructor(readonly data: string, readonly app: ElectronApplication, readonly page: Page, readonly shell: Shell, readonly errors: string[]) {
    Running.started.add(this);
  }

  static async start(data: string, env: Record<string, string> = {}): Promise<Running> {
    const app = await _electron.launch({
      args: ['.', `--user-data-dir=${data}`],
      env: { ...(process.env as Record<string, string>), SSH_AUTH_SOCK: '', ...env, ISOBATH_TEST: '1' },
    });
    /* Буфер обмена в тестах свой, настоящий не трогаем. */
    await app.evaluate(({ clipboard }) => {
      const store = globalThis as { __clip?: string };
      clipboard.readText = async () => store.__clip ?? '';
      clipboard.writeText = async (text) => { store.__clip = text; };
    });
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    /* Подписываемся и начинаем с чистого листа, чтобы не пропустить первые строки. */
    await page.addInitScript(() => {
      const store = window as unknown as { __out: string };
      store.__out = '';
      window.isobath?.terminal.onData((_id, data) => { store.__out += data; });
    });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
    return new Running(data, app, page, new Shell(page), errors);
  }

  setClipboard(text: string): Promise<void> {
    return this.app.evaluate((_electron, value) => { (globalThis as { __clip?: string }).__clip = value; }, text);
  }

  clipboard(): Promise<string | undefined> {
    return this.app.evaluate(() => (globalThis as { __clip?: string }).__clip);
  }

  async stop(): Promise<void> {
    if (Running.started.delete(this)) await this.app.close();
  }

  /** Проходит проверку по ключу и открывает стол сервера. */
  async addByKey(server: TestServer, keyPath: string, name = 'web-01', group = ''): Promise<void> {
    const { page } = this;
    await page.getByRole('button', { name: 'Добавить сервер' }).click();
    await page.getByLabel('Название', { exact: true }).fill(name);
    if (group) await page.getByLabel('Группа', { exact: true }).fill(group);
    await page.getByLabel('Адрес', { exact: true }).fill('127.0.0.1');
    await page.getByLabel('Порт', { exact: true }).fill(String(server.port));
    await page.getByLabel('Пользователь', { exact: true }).fill(USER);
    await page.getByLabel('Файл ключа', { exact: true }).fill(keyPath);
    await page.getByRole('button', { name: 'Проверить' }).click();
    await page.getByRole('button', { name: 'Отпечаток совпадает' }).click();
    await page.getByRole('button', { name: 'Сохранить и открыть' }).click();
    await expect(page.getByText(`Команды выполняются на сервере ${name}`)).toBeVisible();
    await this.shell.waitFor(/\$ /);
  }
}

interface Fixtures {
  /** Тест сам вызывает отказ защиты, и сообщение о нём в консоли ожидаемо. */
  blocked: { expected: boolean };
  /** Папка данных приложения. Внутри home/.ssh – подставной домашний каталог. */
  data: string;
  running: Running;
  app: ElectronApplication;
  page: Page;
  /** Открытая вкладка «Этот компьютер» с готовым приглашением PowerShell. */
  shell: Shell;
  server: TestServer;
  keyPath: string;
}

export const test = base.extend<Fixtures>({
  blocked: async ({}, use) => use({ expected: false }),
  data: async ({}, use) => {
    const data = await realpath(await mkdtemp(path.join(tmpdir(), 'isobath-test-')));
    await mkdir(path.join(data, 'home', '.ssh'), { recursive: true });
    await use(data);
    await Promise.all([...Running.started].filter((running) => running.data === data).map((running) => running.stop().catch(() => undefined)));
    await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
  running: async ({ data, blocked }, use) => {
    const running = await Running.start(data);
    await use(running);
    await running.stop().catch(() => undefined);
    expect(blocked.expected ? running.errors.filter((text) => !text.includes('Content Security Policy')) : running.errors).toEqual([]);
  },
  app: async ({ running }, use) => use(running.app),
  page: async ({ running }, use) => use(running.page),
  shell: async ({ running }, use) => {
    await running.page.getByRole('tab', { name: 'Этот компьютер' }).click();
    await running.shell.waitFor(/PS [A-Z]:\\.*>/);
    await use(running.shell);
  },
  server: async ({}, use) => {
    const server = await TestServer.start();
    await use(server);
    await server.remove();
  },
  keyPath: async ({ data, server }, use) => {
    const file = path.join(data, 'home', '.ssh', 'id_test');
    await writeFile(file, server.privateKey);
    await use(file);
  },
});

/** Весь текст файлов, которые приложение записало у себя. Подставной домашний каталог не в счёт. */
export async function writtenByApp(data: string): Promise<string> {
  const files = (await readdir(data, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && !entry.parentPath.startsWith(path.join(data, 'home')));
  const parts = await Promise.all(files.map((entry) => readFile(path.join(entry.parentPath, entry.name)).catch(() => Buffer.alloc(0))));
  /* Ищем и обычный текст, и UTF-16, которым пишет Chromium. */
  return parts.map((part) => `${part.toString('latin1')}\n${part.toString('utf16le')}`).join('\n');
}

export { expect };
