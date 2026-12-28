import { describe, expect, it } from 'vitest';
import { bytes, duration, shortMoment } from '../../src/renderer/src/lib/format';
import { ancestors, parentOf, shellPath, visible } from '../../src/renderer/src/lib/paths';
import { noteFor } from '../../src/renderer/src/explorer/notes';
import { secrecyOf, secretLine } from '../../src/renderer/src/explorer/secrets';
import { parseFolder, reportCommand } from '../../src/renderer/src/terminal/folder';


describe('пути', () => {
  it('родитель и предки', () => {
    expect(parentOf('/')).toBeNull();
    expect(parentOf('/var')).toBe('/');
    expect(parentOf('/var/www')).toBe('/var');
    expect(ancestors('/')).toEqual(['/']);
    expect(ancestors('/var')).toEqual(['/']);
    expect(ancestors('/var/www/shop')).toEqual(['/', '/var', '/var/www']);
  });

  it('опасные знаки в имени видны', () => {
    expect(visible('перенос\nстроки')).toBe('перенос␊строки');
    expect(visible('фото\u202egpj.exe')).toBe('фото\uFFFDgpj.exe');
    expect(visible('Прайс «Зима» 2026.xlsx')).toBe('Прайс «Зима» 2026.xlsx');
  });

  it('путь в подставленной команде не запускает ничего сам', () => {
    expect(shellPath('/var/log')).toBe('/var/log');
    expect(shellPath('/a b')).toBe("'/a b'");
    expect(shellPath("/won't")).toBe(`'/won'\\''t'`);
    expect(shellPath('/$(touch x)')).toBe(`'/$(touch x)'`);
    const tricky = shellPath("/a\nrm -rf ~\\'");
    expect(tricky).toBe(`$'/a\\012rm -rf ~\\134\\047'`);
    expect(tricky).not.toMatch(/[\r\n]/);
  });
});

describe('скрытые значения', () => {
  it('узнаёт файлы с паролями', () => {
    for (const name of ['.env', '.env.local', '.env~', '.env.bak', 'prod.env', '.my.cnf', 'secrets.yml']) expect(secrecyOf(name, ''), name).toBe('values');
    for (const name of ['id_ed25519', 'server.key', 'tls.pem', '.pgpass', 'wp-config.php']) expect(secrecyOf(name, ''), name).toBe('whole');
    for (const name of ['id_ed25519.pub', 'environment', '.envoy.yaml', 'docker-compose.yml', 'keyboard']) expect(secrecyOf(name, ''), name).toBeNull();
    expect(secrecyOf('заметка.txt', 'x\n-----BEGIN RSA PRIVATE KEY-----\n')).toBe('whole');
  });

  it('прячет значения, старые значения в пояснениях и непонятные строки', () => {
    expect(secretLine('DB_PASSWORD=a=b')).toEqual({ kind: 'hidden', before: 'DB_PASSWORD=', value: 'a=b' });
    expect(secretLine('export TOKEN="x"')).toEqual({ kind: 'hidden', before: 'export TOKEN=', value: '"x"' });
    expect(secretLine('# OLD=parol')).toEqual({ kind: 'hidden', before: '# OLD=', value: 'parol' });
    expect(secretLine('хвост многострочного ключа')).toMatchObject({ kind: 'hidden' });
    expect(secretLine('# Настройки магазина')).toMatchObject({ kind: 'plain' });
    expect(secretLine('EMPTY=')).toMatchObject({ kind: 'plain' });
    expect(secretLine('[client]')).toMatchObject({ kind: 'plain' });
  });
});

describe('папка терминала', () => {
  it('OSC 7 разбирается, мусор отбрасывается', () => {
    expect(parseFolder('file://web-01/var/www')).toEqual({ host: 'web-01', path: '/var/www' });
    expect(parseFolder('file://web-01/%D0%B0%20b/')).toEqual({ host: 'web-01', path: '/а b' });
    expect(parseFolder('file://web-01/100%')).toEqual({ host: 'web-01', path: '/100%' });
    expect(parseFolder('file:///')).toEqual({ host: '', path: '/' });
    for (const bad of ['', '/var', 'http://a/b', 'file://a', 'file://a/%00']) expect(parseFolder(bad)).toBeNull();
  });
  it('готовая команда есть только для знакомых оболочек', () => {
    expect(reportCommand('bash')).toContain('PROMPT_COMMAND');
    expect(reportCommand('zsh')).toContain('precmd');
    expect(reportCommand('dash')).toBeNull();
  });
});

it('размеры, даты и сроки по-русски', () => {
  expect([0, 412, 1100, 88_064, 5 * 1024 ** 2, 1.2 * 1024 ** 3].map(bytes)).toEqual(['0 Б', '412 Б', '1,1 КБ', '86 КБ', '5 МБ', '1,2 ГБ']);
  const now = new Date(2026, 11, 28, 12).getTime();
  expect(shortMoment(new Date(2026, 11, 28, 9, 5).getTime(), now)).toBe('сегодня 09:05');
  expect(shortMoment(new Date(2026, 11, 14, 16, 22).getTime(), now)).toBe('14 дек. 16:22');
  expect(shortMoment(new Date(2024, 2, 3).getTime(), now)).toBe('3 мар. 2024');
  expect([0.2, 37, 240, 7800].map(duration)).toEqual(['1 с', '37 с', '4 мин', '2 ч 10 мин']);
});

it('объясняем только те папки, про которые точно знаем', () => {
  expect(noteFor('/home/deploy', '/home/deploy')).toBe('Ваша личная папка на сервере.');
  expect(noteFor('/var/www/shop', '/home/deploy')).toBe('Файлы сайта shop.');
  expect(noteFor('/var/www/shop/config', '/home/deploy')).toBeNull();
});
