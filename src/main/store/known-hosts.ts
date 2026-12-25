import { createHash } from 'node:crypto';
import { z } from 'zod';
import { JsonFile } from './json-file';

const entry = z.object({ type: z.string(), key: z.string(), confirmedAt: z.number() });
type Entries = Record<string, z.infer<typeof entry>>;

/** SHA256 в base64 без «=» – так же его печатает ssh-keygen -l. */
export function fingerprintOf(key: Buffer): string {
  return createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
}

/** Тип ключа записан в начале самого ключа: длина, затем имя. */
export function keyTypeOf(key: Buffer): string {
  if (key.length < 4) return 'неизвестный';
  const length = key.readUInt32BE(0);
  const name = key.subarray(4, 4 + length).toString('latin1');
  return length <= 64 && /^[\w@.-]+$/.test(name) ? name : 'неизвестный';
}

/** Ключи серверов, которые человек подтвердил сам. Автоматически сюда ничего не попадает. */
export class KnownHosts {
  private entries: Entries = {};
  private readonly file: JsonFile<Entries>;

  constructor(path: string) {
    this.file = new JsonFile(path, z.record(z.string(), entry), {});
  }

  async load(): Promise<void> {
    this.entries = await this.file.read();
  }

  get(host: string, port: number): Buffer | null {
    const found = this.entries[address(host, port)];
    return found ? Buffer.from(found.key, 'base64') : null;
  }

  async trust(host: string, port: number, key: Buffer): Promise<void> {
    this.entries[address(host, port)] = { type: keyTypeOf(key), key: key.toString('base64'), confirmedAt: Date.now() };
    await this.file.write(this.entries);
  }

  async forget(host: string, port: number): Promise<void> {
    if (!(address(host, port) in this.entries)) return;
    delete this.entries[address(host, port)];
    await this.file.write(this.entries);
  }
}

const address = (host: string, port: number): string => `${host.toLowerCase()}:${port}`;
