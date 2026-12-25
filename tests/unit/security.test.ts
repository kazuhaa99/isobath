import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAsset } from '../../src/main/protocol';
import { APP_ORIGIN, CONTENT_SECURITY_POLICY, createSenderCheck, originOf, secureWebPreferences } from '../../src/main/security';

describe('настройки окна', () => {
  it('держат песочницу и изоляцию', () => {
    expect(secureWebPreferences).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false });
  });

  it('не дают окну выполнять чужой код и ходить в сеть', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self';");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe-eval');
  });
});

describe('кто спрашивает', () => {
  const trusted = createSenderCheck(APP_ORIGIN);
  const event = (url: string, main = true) => {
    const frame = { url };
    return { senderFrame: frame, sender: { mainFrame: main ? frame : { url } } } as never;
  };

  it('принимает только главный кадр приложения', () => {
    expect(trusted(event(`${APP_ORIGIN}/index.html`))).toBe(true);
    expect(trusted(event(`${APP_ORIGIN}/index.html`, false))).toBe(false);
    expect(trusted(event('https://example.com/'))).toBe(false);
    expect(trusted(event('isobath://app.evil.com/'))).toBe(false);
    expect(trusted(event('file:///C:/evil.html'))).toBe(false);
    expect(trusted({ senderFrame: null, sender: { mainFrame: null } } as never)).toBe(false);
  });

  it('не падает на битом адресе', () => {
    expect(originOf('не адрес')).toBe('');
  });
});

describe('файлы интерфейса', () => {
  const root = path.resolve('app', 'renderer');

  it('отдаёт файлы из своей папки', () => {
    expect(resolveAsset(root, 'isobath://app/')).toBe(path.join(root, 'index.html'));
    expect(resolveAsset(root, 'isobath://app/assets/a.js')).toBe(path.join(root, 'assets', 'a.js'));
  });

  it.each(['isobath://app/..%2f..%2fsecret.txt', 'isobath://app/%2e%2e%5c%2e%2e%5csecret.txt', 'isobath://app/a%00.js', 'isobath://app/%E0%A4%A'])(
    'не выпускает наружу: %s',
    (url) => {
      const file = resolveAsset(root, url);
      expect(file === null || file.startsWith(root + path.sep)).toBe(true);
    },
  );
});
