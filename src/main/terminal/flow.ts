/**
 * Тормоз для вывода. Команда может печатать быстрее, чем экран рисует; тогда вывод ставится
 * на паузу, пока окно не догонит. Иначе память растёт, а Ctrl+C срабатывает с опозданием.
 */
export class FlowControl {
  private pending = 0;
  private paused = false;

  constructor(
    private readonly stream: { pause(): void; resume(): void },
    private readonly high = 400_000,
    private readonly low = 100_000,
  ) {}

  sent(chars: number): void {
    this.pending += chars;
    if (!this.paused && this.pending > this.high) {
      this.paused = true;
      this.stream.pause();
    }
  }

  drawn(chars: number): void {
    this.pending = Math.max(0, this.pending - chars);
    if (this.paused && this.pending < this.low) {
      this.paused = false;
      this.stream.resume();
    }
  }
}
