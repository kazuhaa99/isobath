import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingerprintOf, keyTypeOf, KnownHosts } from '../../src/main/store/known-hosts';
import { SecretStore, type Vault } from '../../src/main/store/secrets';
import { ServerStore } from '../../src/main/store/servers';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'isobath-unit-')); });
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

const flip = (data: Buffer): Buffer => Buffer.from(data.map((byte) => byte ^ 0xa5));
const vault = (available: boolean, backend = 'dpapi'): Vault => ({
  isEncryptionAvailable: () => available,
  getSelectedStorageBackend: () => backend,
  encryptString: (text) => flip(Buffer.from(text)),
  decryptString: (data) => flip(data).toString(),
});

describe('пароли', () => {
  const file = () => path.join(dir, 'secrets.json');

  it('на диске лежат зашифрованными и читаются после перезапуска', async () => {
    const first = new SecretStore(file(), vault(true), 'win32');
    await first.set('a', 'hunter2', true);
    expect(await readFile(file(), 'utf8')).not.toContain('hunter2');
    const second = new SecretStore(file(), vault(true), 'win32');
    await second.load();
    expect(second.get('a')).toBe('hunter2');
  });

  it.each([['шифрования нет', vault(false), 'win32'], ['Linux без хранилища ключей', vault(true, 'basic_text'), 'linux']] as const)('не сохраняются, если %s', async (_name, weak, platform) => {
    const store = new SecretStore(file(), weak, platform);
    expect(store.canRemember).toBe(false);
    await store.set('a', 'hunter2', true);
    expect(store.get('a')).toBe('hunter2');
    expect(await readdir(dir)).toEqual([]);
  });

  it('без галочки «Запомнить» прежний сохранённый пароль стирается', async () => {
    const store = new SecretStore(file(), vault(true), 'win32');
    await store.set('a', 'старый', true);
    await store.set('a', 'новый', false);
    expect(await readFile(file(), 'utf8')).toBe('{}');
    expect(store.get('a')).toBe('новый');
  });
});

describe('ключи серверов', () => {
  const key = Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from('ssh-ed25519'), Buffer.alloc(36, 7)]);

  it('помнит подтверждённые отдельно для каждого порта', async () => {
    const hosts = new KnownHosts(path.join(dir, 'known.json'));
    await hosts.trust('Example.com', 22, key);
    const again = new KnownHosts(path.join(dir, 'known.json'));
    await again.load();
    expect(again.get('example.com', 22)?.equals(key)).toBe(true);
    expect(again.get('example.com', 2222)).toBeNull();
  });

  it('считает отпечаток как ssh-keygen и читает тип', () => {
    expect(fingerprintOf(key)).toMatch(/^[A-Za-z0-9+/]{43}$/);
    expect(keyTypeOf(key)).toBe('ssh-ed25519');
    expect(keyTypeOf(Buffer.from([255, 255, 255, 255, 1]))).toBe('неизвестный');
  });
});

it('испорченный список серверов не затирается', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const file = path.join(dir, 'servers.json');
  await writeFile(file, '[{"id": сломано');
  const store = new ServerStore(file, path.join(dir, 'seen.json'), path.join(dir, 'maps.json'));
  await store.load();
  expect(store.servers).toEqual([]);
  expect(await readFile(`${file}.broken`, 'utf8')).toContain('сломано');
});
