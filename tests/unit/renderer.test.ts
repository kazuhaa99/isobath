import { describe, expect, it } from 'vitest';
import { hostKey } from '../../src/renderer/src/lib/format';
import { buildSea } from '../../src/renderer/src/lib/sea';
import { plural } from '../../src/renderer/src/lib/text';
import { cleanPaste, needsConfirm, pasteLines } from '../../src/renderer/src/terminal/paste';

describe('вставка', () => {
  it('убирает управляющие символы, которыми подделывают конец вставки', () => {
    expect(cleanPaste('echo 1\u001b[201~\u0003\u009b31m')).toBe('echo 1[201~31m');
    expect(cleanPaste('a\tb\r\nc\rd')).toBe('a\tb\nc\nd');
    expect(cleanPaste('Прайс «Зима» 😀')).toBe('Прайс «Зима» 😀');
  });

  it('спрашивает, как только в тексте есть перевод строки', () => {
    expect(needsConfirm('dir')).toBe(false);
    expect(needsConfirm('dir\n')).toBe(true);
    expect(needsConfirm('dir\nls')).toBe(true);
  });

  it('считает строки без пустого хвоста', () => {
    expect(pasteLines('a\nb\n\n')).toEqual(['a', 'b']);
    expect(pasteLines('a\n\nb')).toEqual(['a', '', 'b']);
  });
});

it('склоняет числа', () => {
  const lines = [1, 2, 5, 11, 12, 21, 22, 25, 111, 101].map((n) => `${n} ${plural(n, 'строка', 'строки', 'строк')}`);
  expect(lines).toEqual(['1 строка', '2 строки', '5 строк', '11 строк', '12 строк', '21 строка', '22 строки', '25 строк', '111 строк', '101 строка']);
});

it('команда сверки подходит к виду ключа, а для незнакомого её нет', () => {
  expect(hostKey('ssh-rsa')).toEqual({ name: 'RSA', file: 'ssh_host_rsa_key.pub' });
  expect(hostKey('ecdsa-sha2-nistp256').file).toBe('ssh_host_ecdsa_key.pub');
  expect(hostKey('ssh-ed25519').name).toBe('ED25519');
  expect(hostKey('что-то новое; rm').file).toBeNull();
});

describe('карта глубин', () => {
  it('одинакова для одного ключа и разная для разных', () => {
    expect(buildSea('ключ А')).toEqual(buildSea('ключ А'));
    expect(buildSea('ключ А').paths).not.toEqual(buildSea('ключ Б').paths);
  });

  it('заполнена контурами и глубинами', () => {
    const sea = buildSea('ключ А');
    expect(sea.paths).toHaveLength(10);
    expect(sea.paths.every((path) => path.startsWith('M'))).toBe(true);
    expect(sea.depths.length).toBeGreaterThan(20);
    expect(sea.depths.every(({ metres }) => metres >= 2 && metres <= 48)).toBe(true);
  });
});
