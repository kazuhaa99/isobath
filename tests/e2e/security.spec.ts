import { expect, test } from './app';

test('у окна нет доступа к системе, только к перечисленным действиям', async ({ page }) => {
  const seen = await page.evaluate(() => ({
    node: ['require', 'process', 'module', 'Buffer', 'ipcRenderer'].filter((name) => name in window),
    api: Object.fromEntries(Object.entries(window.isobath).map(([name, part]) => [name, Object.keys(part).sort()])),
  }));
  expect(seen.node).toEqual([]);
  expect(seen.api).toEqual({
    app: ['info'],
      appearance: ['get', 'set'],
      update: ['apply', 'onChanged', 'state'],
    clipboard: ['readText', 'writeText'],
    servers: ['connect', 'disconnect', 'importCandidates', 'list', 'onChanged', 'pickKey', 'remove', 'secret', 'trustKey'],
    check: ['cancel', 'onChanged', 'save', 'secret', 'start', 'trust'],
    files: ['list', 'lower', 'more', 'onProgress', 'open', 'owner', 'raise', 'start', 'stop'],
    containers: ['act', 'logs', 'lower', 'onView', 'raise', 'watch'],
    git: ['details', 'list', 'sync'],
    disk: ['info', 'onStep', 'start', 'stop'],
    load: ['onProcesses', 'watch'],
    upload: ['dropped', 'forget', 'pick', 'start'],
    transfers: ['cancel', 'download', 'list', 'onChanged', 'retry', 'show'],
    terminal: ['ack', 'close', 'input', 'onData', 'onExit', 'openLocal', 'openServer', 'resize'],
  });
});

test('настройки окна действуют на самом деле', async ({ app }) => {
  const preferences = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> };
    const { sandbox, contextIsolation, nodeIntegration, webSecurity, webviewTag } = contents.getLastWebPreferences();
    return { sandbox, contextIsolation, nodeIntegration, webSecurity, webviewTag: webviewTag ?? false };
  });
  expect(preferences).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false });
});

test('неверные аргументы отклоняются в основном процессе', async ({ page }) => {
  const codes = await page.evaluate(async () => {
    const open = window.isobath.terminal.openLocal as (...args: unknown[]) => Promise<{ ok: boolean; error?: { code: string } }>;
    const results = [
      await open('не номер', { cols: 80, rows: 24 }),
      await open(crypto.randomUUID(), { cols: -1, rows: 24 }),
      await open(crypto.randomUUID(), { cols: 80, rows: 24, file: 'calc.exe' }),
    ];
    return results.map((result) => (result.ok ? 'пропущен' : result.error?.code));
  });
  expect(codes).toEqual(['bad-args', 'bad-args', 'bad-args']);
});

test('окно не открывает чужие страницы и не ходит в сеть', async ({ app, page }) => {
  const opened = await page.evaluate(() => window.open('https://example.com') !== null);
  expect(opened).toBe(false);
  await page.evaluate(() => { location.href = 'https://example.com/'; });
  await page.waitForTimeout(500);
  expect(page.url()).toBe('isobath://app/');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test('защита страницы запрещает чужой код и запросы', async ({ page, blocked }) => {
  blocked.expected = true;
  const policy = await page.evaluate(async () => {
    /* политику читаем из события о её нарушении */
    const violation = new Promise<string>((done) => document.addEventListener('securitypolicyviolation', (event) => done(event.originalPolicy), { once: true }));
    await fetch('https://example.com').catch(() => undefined);
    return violation;
  });
  expect(policy).toContain("script-src 'self';");
  expect(policy).toContain("connect-src 'none'");
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__injected = true';
    document.head.append(script);
    return '__injected' in window;
  });
  expect(ran).toBe(false);
});
