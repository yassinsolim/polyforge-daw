/** How often the scheduler wakes, and how far ahead of the audio clock it writes. */
export const TICK_MS = 25;
export const LOOKAHEAD = 0.1;

/**
 * Look-ahead step clock. A rough timer wakes it, and it hands out every step that starts within the look-ahead,
 * stamped with its exact time, so timer jitter below the look-ahead is never heard.
 */
export class Scheduler {
  step = 0;
  running = false;
  private next = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly now: () => number,
    /** Length of a step in seconds, read as each step is scheduled, so tempo changes apply at once. */
    private readonly length: (step: number) => number,
    private readonly emit: (step: number, time: number) => void,
  ) {}

  start(delay = 0.05) {
    this.stop();
    this.step = 0;
    this.next = this.now() + delay;
    this.running = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    clearInterval(this.timer);
    this.running = false;
  }

  tick() {
    const now = this.now();
    while (this.running && this.next < now + LOOKAHEAD) {
      // After a stall longer than the look-ahead, skip what was missed rather than play it in a heap.
      if (this.next >= now - 0.02) this.emit(this.step, this.next);
      this.next += this.length(this.step);
      this.step++;
    }
  }
}
