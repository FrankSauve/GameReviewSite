/** Apollo context for a save sent as the page goes away: the browser finishes it alone. */
export const OUTLIVES_PAGE = { fetchOptions: { keepalive: true } };

export type AutosaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

/**
 * `urgent` is a save that has to outlive the page, such as one made as the tab
 * closes; the caller sends it with `keepalive`.
 */
export type Save<T> = (value: T, urgent: boolean) => Promise<void>;

/**
 * Debounces saves and runs them one at a time, so the first save, which creates
 * the draft, is finished before any update names it. Only the latest value
 * waiting behind a save in flight is kept; one already saved is skipped.
 */
export class Autosaver<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { value: T; key: string } | null = null;
  private savedKey: string | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;
  private failed = false;

  constructor(
    private save: Save<T>,
    private readonly delayMs: number,
    private readonly onStatus: (status: AutosaveStatus) => void,
    private readonly describeError: (err: unknown) => string,
  ) {}

  /** The next save runs through this, so it sees the caller's latest state. */
  setSave(save: Save<T>): void {
    this.save = save;
  }

  /** Treats this value as already stored, so it is never saved again. */
  baseline(value: T): void {
    this.savedKey = JSON.stringify(value);
  }

  schedule(value: T): void {
    if (this.stopped) return;
    const key = JSON.stringify(value);
    if (key === this.savedKey && !this.running) {
      this.pending = null;
      this.clearTimer();
      return;
    }
    this.pending = { value, key };
    this.clearTimer();
    this.timer = setTimeout(() => void this.drain(false), this.delayMs);
  }

  /** Saves whatever is waiting now; true once all of it is stored. */
  async flush(urgent = false): Promise<boolean> {
    this.clearTimer();
    await this.drain(urgent);
    return !this.failed && !this.pending;
  }

  /** Drops anything waiting and saves nothing more until resumed; waits out a save in flight. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.pending = null;
    this.clearTimer();
    while (this.running) await this.running;
  }

  resume(): void {
    this.stopped = false;
  }

  private async drain(urgent: boolean): Promise<void> {
    while (this.running) await this.running;
    const next = this.pending;
    if (!next || this.stopped) return;
    this.pending = null;
    if (next.key === this.savedKey) return;

    this.onStatus({ kind: "saving" });
    this.running = (async () => {
      try {
        await this.save(next.value, urgent);
        this.savedKey = next.key;
        this.failed = false;
        if (!this.pending) this.onStatus({ kind: "saved" });
      } catch (err: unknown) {
        // Kept, so the next change or flush tries it again.
        this.pending ??= next;
        this.failed = true;
        this.onStatus({ kind: "error", message: this.describeError(err) });
      }
    })();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
    // A change made during the save waits for its own timer; a failure waits
    // for the next change or flush rather than retrying at once.
    if (this.pending && !this.timer && !this.failed) await this.drain(urgent);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
