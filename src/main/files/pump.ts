export interface Source {
  /** Возвращает, сколько байтов прочитано. 0 – данных больше нет. */
  read(into: Buffer, position: number): Promise<number>;
}

export interface Target {
  write(data: Buffer, position: number): Promise<void>;
}

export interface PumpOptions {
  from: number;
  total: number;
  signal: AbortSignal;
  /** Сколько байтов прибавилось. */
  onProgress(bytes: number): void;
  chunk?: number;
  parallel?: number;
}

export class SourceChanged extends Error {}

/**
 * Переносит байты несколькими кусками сразу: по одному на дальнем сервере было бы медленно.
 * При ошибке сообщает, до какого места всё записано без дыр: оттуда можно продолжить.
 */
export async function pump(source: Source, target: Target, { from, total, signal, onProgress, chunk = 64 * 1024, parallel = 32 }: PumpOptions): Promise<{ solid: number; error: unknown }> {
  let next = from;
  let failure: { error: unknown } | null = null;
  const busy = new Set<number>();

  const worker = async (): Promise<void> => {
    const buffer = Buffer.allocUnsafe(chunk);
    while (next < total && !failure && !signal.aborted) {
      const start = next;
      const size = Math.min(chunk, total - start);
      next += size;
      busy.add(start);
      try {
        let filled = 0;
        while (filled < size) {
          const got = await source.read(buffer.subarray(filled, size), start + filled);
          if (got === 0) throw new SourceChanged();
          filled += got;
        }
        if (signal.aborted) return;
        await target.write(buffer.subarray(0, size), start);
        busy.delete(start);
        onProgress(size);
      } catch (error) {
        failure ??= { error };
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  const problem = failure as { error: unknown } | null;
  return { solid: Math.min(next, ...busy), error: signal.aborted ? signal.reason : (problem?.error ?? null) };
}
