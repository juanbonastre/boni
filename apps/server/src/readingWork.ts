/**
 * How much work reading what comes from outside may take (A-54, task 165): a count that goes down with each byte read
 * and each thing made, and stops the reading when it is spent. A file chooses its own shape: one of a few KB may point
 * at the same megabytes a thousand times, or say it has more than it holds, and a limit on its size says nothing of
 * the time it takes. Counted and not timed, so the same file gives the same reading on any machine.
 */

/** Bytes read or made for one file, or for one mail's attachments together: about a second of work. */
export const READING_WORK_MAX = 100_000_000;
/** Values of one file held at once (a PDF's objects, their entries), at most: some hundred MB in the worst shape. */
export const READING_VALUES_MAX = 1_000_000;

export class WorkSpent extends Error {
  constructor() {
    super("the reading takes more than it may");
  }
}

export class ReadingWork {
  private left: number;
  private values: number;
  constructor(left = READING_WORK_MAX, values = READING_VALUES_MAX) {
    this.left = left;
    this.values = values;
  }
  get spent(): boolean {
    return this.left < 0;
  }
  /** Counts `n` more; past the limit it throws, and so does every call after it. */
  spend(n: number): void {
    this.left -= Number.isFinite(n) && n > 0 ? n : 0;
    if (this.left < 0) throw new WorkSpent();
  }
  /** Counts `n` more values that stay in memory; past the limit, as `spend`. */
  hold(n: number): void {
    this.values -= n;
    if (this.values < 0) this.left = -1;
    this.spend(n);
  }
}
