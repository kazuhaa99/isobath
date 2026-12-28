import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { isLocked, ownerOf } from '../../src/main/files/browser';
import { decodePart, detectText, imageType, readContent } from '../../src/main/files/content';
import { isSafeName, localName, numbered } from '../../src/main/files/paths';
import { pump } from '../../src/main/files/pump';
import { Speed } from '../../src/main/files/speed';
import { TransferManager } from '../../src/main/files/transfers';
import { shellIn } from '../../src/main/ssh/quote';
import { invokeSchemas } from '../../src/shared/schema';

describe('имена', () => {
  it('имя с сервера не выводит за пределы папки', () => {
    for (const name of ['', '.', '..', '../etc/passwd', 'a/b', 'a\0b']) expect(isSafeName(name)).toBe(false);
    for (const name of ['-rf', '.env', 'Прайс «Зима» 2026.xlsx', '...', 'a\nb', '..\\..\\x']) expect(isSafeName(name)).toBe(true);
  });

  it('скачанный файл получает имя, которое примет Windows', () => {
    expect(localName('Прайс «Зима» 2026.xlsx')).toBe('Прайс «Зима» 2026.xlsx');
    expect(localName('..\\..\\Windows\\x.exe')).toBe('.._.._Windows_x.exe');
    expect(localName('a:b*c?"<>|.txt')).toBe('a_b_c_____.txt');
    expect(localName('CON')).toBe('_CON');
    expect(localName('com1.txt')).toBe('_com1.txt');
    expect(localName('конец. . ')).toBe('конец');
    expect(localName('фото\u202egpj.exe')).toBe('фото_gpj.exe');
    expect(localName('...')).toBe('файл');
  });

  it('занятое имя получает номер перед расширением', () => {
    expect(numbered('отчёт.pdf', 2)).toBe('отчёт (2).pdf');
    expect(numbered('backup.tar.gz', 3)).toBe('backup (3).tar.gz');
    expect(numbered('.env', 2)).toBe('.env (2)');
    expect(numbered('README', 2)).toBe('README (2)');
  });

  it('папка уходит в команду без единого особого знака', () => {
    const command = shellIn(`/var/\\'; touch hacked #\n`);
    expect(command).not.toContain('touch');
    expect(command.match(/'/g)).toHaveLength(2);
    const encoded = /echo (\S+) \|/.exec(command)?.[1] ?? '';
    expect(Buffer.from(encoded, 'base64').toString()).toBe(`/var/\\'; touch hacked #\n`);
  });

  it('путь из окна обязан быть полным и без нулевых символов', () => {
    const schema = invokeSchemas['files:list'];
    const id = '3f0c5d9e-8a51-4c67-9d3c-0f6f0b8a7c11';
    expect(schema.safeParse([id, id, '/var/www']).success).toBe(true);
    for (const bad of ['', 'var', '../x', '/a\0b', `/${'a'.repeat(5000)}`]) expect(schema.safeParse([id, id, bad]).success).toBe(false);
  });
});

describe('права и владельцы', () => {
  const me = { uid: 1000, groups: new Set([1000, 33]) };
  it('папке нужны чтение и вход, файлу хватает чтения', () => {
    expect(isLocked({ mode: 0o40700, uid: 0, gid: 0 }, me, true)).toBe(true);
    expect(isLocked({ mode: 0o40755, uid: 0, gid: 0 }, me, true)).toBe(false);
    expect(isLocked({ mode: 0o40754, uid: 0, gid: 0 }, me, true)).toBe(true);
    expect(isLocked({ mode: 0o100640, uid: 0, gid: 33 }, me, false)).toBe(false);
    expect(isLocked({ mode: 0o100044, uid: 1000, gid: 33 }, me, false)).toBe(true);
  });
  it('администратора не останавливает ничего, а без сведений о себе не гадаем', () => {
    expect(isLocked({ mode: 0o40000, uid: 5, gid: 5 }, { uid: 0, groups: new Set() }, true)).toBe(false);
    expect(isLocked({ mode: 0o40000, uid: 5, gid: 5 }, null, true)).toBe(false);
  });
  it('владелец берётся из строки сервера, а если её нет – номер', () => {
    expect(ownerOf('drwxr-xr-x    2 deploy   www-data     4096 Dec 20 10:00 shop', 1000)).toBe('deploy');
    expect(ownerOf('shop', 1000)).toBe('1000');
  });
});

describe('содержимое файлов', () => {
  it('двоичный файл не показывается как текст', () => {
    expect(readContent(Buffer.from([1, 2, 0, 4]), true)).toEqual({ kind: 'binary' });
    expect(detectText(Buffer.from(Array.from({ length: 200 }, (_, i) => (i % 31) + 1)), true)).toBeNull();
  });
  it('картинка узнаётся по содержимому, а не по имени', () => {
    expect(imageType(Buffer.from('\x89PNG\r\n\x1a\n0000', 'latin1'))).toBe('image/png');
    expect(imageType(Buffer.from('это не картинка вовсе'))).toBeNull();
  });
  it('Windows-1251 читается', () => {
    const bytes = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(readContent(bytes, true)).toMatchObject({ kind: 'text', encoding: 'windows-1251', text: 'Привет' });
  });
  it('буква на границе куска не теряется, где бы ни прошла граница', () => {
    const text = 'Щука 🐟 и ёж, plain ascii';
    const all = Buffer.from(text);
    for (let cut = 1; cut < all.length; cut += 1) {
      const head = all.subarray(0, cut);
      expect(detectText(head, false)).toBe('utf-8');
      const first = decodePart(head, 0, false, 'utf-8');
      const second = decodePart(all.subarray(first.next ?? 0), first.next ?? 0, true, 'utf-8');
      expect(first.text + second.text).toBe(text);
    }
  });
});

describe('передача', () => {
  const memory = (size: number) => Buffer.from(Array.from({ length: size }, (_, i) => i % 251));

  it('все байты доходят, даже если источник отдаёт понемногу', async () => {
    const from = memory(10_000);
    const to = Buffer.alloc(from.length);
    let seen = 0;
    const result = await pump(
      { read: async (into, at) => from.copy(into, 0, at, Math.min(from.length, at + 7)) },
      { write: async (data, at) => void data.copy(to, at) },
      { from: 0, total: from.length, signal: new AbortController().signal, onProgress: (n) => { seen += n; }, chunk: 100, parallel: 4 },
    );
    expect(result).toEqual({ solid: 10_000, error: null });
    expect(to.equals(from)).toBe(true);
    expect(seen).toBe(10_000);
  });

  it('после сбоя продолжает с места, до которого нет дыр', async () => {
    const from = memory(1000);
    const to = Buffer.alloc(from.length);
    const read = async (into: Buffer, at: number): Promise<number> => from.copy(into, 0, at);
    let broken = true;
    const write = async (data: Buffer, at: number): Promise<void> => {
      if (broken && at === 300) throw new Error('обрыв');
      data.copy(to, at);
    };
    const options = { total: 1000, signal: new AbortController().signal, onProgress: () => undefined, chunk: 100, parallel: 4 };
    const first = await pump({ read }, { write }, { ...options, from: 0 });
    expect(first.error).toBeInstanceOf(Error);
    expect(first.solid).toBe(300);
    broken = false;
    expect(await pump({ read }, { write }, { ...options, from: first.solid })).toEqual({ solid: 1000, error: null });
    expect(to.equals(from)).toBe(true);
  });

  it('файл, который стал короче, не считается переданным', async () => {
    const { error } = await pump({ read: async () => 0 }, { write: async () => undefined }, { from: 0, total: 10, signal: new AbortController().signal, onProgress: () => undefined });
    expect(error).not.toBeNull();
  });

  it('скорость считается по последним секундам', () => {
    const speed = new Speed();
    speed.add(1_000_000, 0);
    expect(speed.value(100)).toBeNull();
    for (let at = 10_000; at <= 13_000; at += 500) speed.add(500, at);
    expect(speed.value(13_000)).toBeCloseTo(1167, 0);
  });

  it('сервер без ответа не бросает файлы в «Загрузках», а загрузка без плана не начинается', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'isobath-unit-'));
    const changed = vi.fn();
    const manager = new TransferManager({ server: () => { throw new Error('нет такого'); }, downloads: () => folder, changed });
    expect(() => manager.upload('3f0c5d9e-8a51-4c67-9d3c-0f6f0b8a7c11', true)).toThrow();
    manager.download('s', '/a.txt');
    await vi.waitFor(() => expect(manager.list()[0]?.state.kind).toBe('failed'), 3000);
    expect(await readdir(folder)).toEqual([]);
    manager.dispose();
    await rm(folder, { recursive: true });
  });
});
