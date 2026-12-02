// Time source for the session (presence throttling) and the in-memory
// network. Production uses the system clock; tests use `ManualClock` so that
// nothing depends on real timing.

export type TimerHandle = number;

export interface Clock {
  now: () => number;
  setTimeout: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimeout: (handle: TimerHandle) => void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) =>
    globalThis.setTimeout(callback, delayMs) as unknown as TimerHandle,
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

interface ScheduledTimer {
  handle: TimerHandle;
  at: number;
  callback: () => void;
}

/**
 * A clock that only moves when told to. Timers due at the same time run in
 * the order they were scheduled, so a test run is fully reproducible.
 */
export class ManualClock implements Clock {
  private time: number;
  private nextHandle = 1;
  private timers: ScheduledTimer[] = [];

  constructor(start = 0) {
    this.time = start;
  }

  now = (): number => this.time;

  setTimeout = (callback: () => void, delayMs: number): TimerHandle => {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.timers.push({
      handle,
      at: this.time + Math.max(0, delayMs),
      callback,
    });
    return handle;
  };

  clearTimeout = (handle: TimerHandle): void => {
    this.timers = this.timers.filter((timer) => timer.handle !== handle);
  };

  /** Number of timers that have not fired yet. */
  get pending(): number {
    return this.timers.length;
  }

  /** Moves time forward, running every timer that falls due on the way. */
  advance(ms: number): void {
    const target = this.time + Math.max(0, ms);
    for (;;) {
      const next = this.nextDue(target);
      if (!next) {
        break;
      }
      this.timers = this.timers.filter((timer) => timer !== next);
      this.time = next.at;
      next.callback();
    }
    this.time = target;
  }

  /** Runs timers until none are left (timers may schedule more timers). */
  runAll(maxSteps = 100_000): void {
    for (let step = 0; step < maxSteps; step++) {
      const next = this.nextDue(Number.POSITIVE_INFINITY);
      if (!next) {
        return;
      }
      this.advance(next.at - this.time);
    }
    throw new Error("ManualClock.runAll: timers keep scheduling timers");
  }

  private nextDue(limit: number): ScheduledTimer | null {
    let best: ScheduledTimer | null = null;
    for (const timer of this.timers) {
      if (timer.at > limit) {
        continue;
      }
      if (
        !best ||
        timer.at < best.at ||
        (timer.at === best.at && timer.handle < best.handle)
      ) {
        best = timer;
      }
    }
    return best;
  }
}
