import { z } from 'zod';
import { JsonFile } from './json-file';

/** Часть Electron safeStorage, которая нужна здесь. */
export interface Vault {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

/**
 * Пароли и парольные фразы. На диск попадают только зашифрованными средствами системы.
 * Если шифрования нет, живут в памяти до закрытия приложения.
 */
export class SecretStore {
  private readonly memory = new Map<string, string>();
  private saved: Record<string, string> = {};
  private readonly file: JsonFile<Record<string, string>>;

  constructor(path: string, private readonly vault: Vault, private readonly platform: NodeJS.Platform = process.platform) {
    this.file = new JsonFile(path, z.record(z.string(), z.string()), {});
  }

  async load(): Promise<void> {
    this.saved = await this.file.read();
  }

  get canRemember(): boolean {
    if (!this.vault.isEncryptionAvailable()) return false;
    /* На Linux без хранилища ключей Electron «шифрует» известным всем паролем. Это не защита. */
    return this.platform !== 'linux' || !['basic_text', 'unknown'].includes(this.vault.getSelectedStorageBackend?.() ?? 'unknown');
  }

  get(id: string): string | null {
    const known = this.memory.get(id);
    if (known !== undefined) return known;
    const encrypted = this.saved[id];
    if (encrypted === undefined || !this.canRemember) return null;
    try {
      const text = this.vault.decryptString(Buffer.from(encrypted, 'base64'));
      this.memory.set(id, text);
      return text;
    } catch {
      return null;
    }
  }

  async set(id: string, secret: string, remember: boolean): Promise<void> {
    this.memory.set(id, secret);
    if (remember && this.canRemember) {
      this.saved[id] = this.vault.encryptString(secret).toString('base64');
      await this.file.write(this.saved);
    } else {
      await this.dropSaved(id);
    }
  }

  async forget(id: string): Promise<void> {
    this.memory.delete(id);
    await this.dropSaved(id);
  }

  private async dropSaved(id: string): Promise<void> {
    if (!(id in this.saved)) return;
    delete this.saved[id];
    await this.file.write(this.saved);
  }
}
