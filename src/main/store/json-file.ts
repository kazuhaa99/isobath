import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';

/** Файл настроек: проверяется при чтении, пишется целиком через временный файл. */
export class JsonFile<T> {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, private readonly schema: z.ZodType<T>, private readonly empty: T) {}

  async read(): Promise<T> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch {
      return structuredClone(this.empty);
    }
    try {
      return this.schema.parse(JSON.parse(text));
    } catch {
      /* Испорченный файл не затираем: из него ещё можно что-то достать руками. */
      await rename(this.file, `${this.file}.broken`).catch(() => undefined);
      console.error(`[store] ${path.basename(this.file)} повреждён, копия сохранена рядом`);
      return structuredClone(this.empty);
    }
  }

  write(value: T): Promise<void> {
    const text = JSON.stringify(value, null, 2);
    const next = this.queue.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, text, { mode: 0o600 });
      await rename(temporary, this.file);
    });
    this.queue = next.catch(() => undefined);
    return next;
  }
}
