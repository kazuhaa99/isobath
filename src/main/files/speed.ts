const WINDOW = 3000;

/** Скорость за последние секунды, а не за всё время: так видно, что происходит сейчас. */
export class Speed {
  private samples: { at: number; bytes: number }[] = [];

  add(bytes: number, at: number): void {
    this.samples.push({ at, bytes });
  }

  /** Байты в секунду или null, если прошло слишком мало времени. */
  value(now: number): number | null {
    const first = this.samples[0];
    if (!first) return null;
    const since = Math.max(first.at, now - WINDOW);
    if (now - since < 500) return null;
    this.samples = this.samples.filter(({ at }) => at >= now - WINDOW);
    return (this.samples.reduce((sum, { bytes }) => sum + bytes, 0) / (now - since)) * 1000;
  }

  reset(): void {
    this.samples = [];
  }
}
