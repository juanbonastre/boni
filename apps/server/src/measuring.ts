// The server measured by itself, without a command on its machine (task 247; docs/servidor.md, «Medidas»): an account's store read by another thread, and what was slow these days.
import { Worker } from "node:worker_threads";
import type { UserStore } from "@boni/store";
import { storageCaughtUp } from "./audit.ts";
import type { CopiesSeen, KeptCopy } from "./backups.ts";
import type { StoreMeasures } from "./measures.ts";
import type { SlowDays, SlowView } from "./slowDays.ts";

/** Measures as recent as this are given again: they are asked by a person or an assistant, not by a clock. */
const FRESH_MS = 60_000;
/** Longer than any store takes; past it the thread is ended and the measure fails. */
const LONGEST_MS = 5 * 60_000;

/** What it needs of the accounts' stores (agent.ts): each one open, and its file. */
interface Stores {
  store(account: number): UserStore;
  storePath(account: number): string;
  tz: string;
}

export class ServerMeasures {
  private stores: Stores;
  private days: SlowDays | null;
  private seen: CopiesSeen | null;
  private last = new Map<number, StoreMeasures>();
  private going = new Map<number, Promise<StoreMeasures>>();
  private threads = new Set<Worker>();

  constructor(stores: Stores, days: SlowDays | null = null, seen: CopiesSeen | null = null) {
    this.stores = stores;
    this.days = days;
    this.seen = seen;
  }

  /** What was slow these days; null where nothing keeps it. */
  slow(now = Date.now()): SlowView | null {
    return this.days?.view(now) ?? null;
  }

  /** The account's copies and how each came out when it was opened (A-58); null where the server makes none. */
  copies(account: number): KeptCopy[] | null {
    return this.seen?.of(account) ?? null;
  }

  /** The account's measures: the last ones when they are fresh, and one reading at a time whoever asks. */
  of(account: number, now = Date.now()): Promise<StoreMeasures> {
    const last = this.last.get(account);
    if (last && now >= last.at && now - last.at < FRESH_MS) return Promise.resolve(last);
    const going = this.going.get(account);
    if (going) return going;
    const p = this.read(account, now)
      .then((m) => {
        this.last.set(account, m);
        return m;
      })
      .finally(() => this.going.delete(account));
    this.going.set(account, p);
    return p;
  }

  private async read(account: number, now: number): Promise<StoreMeasures> {
    // The sums kept in the store are brought up to date by who writes it, a slice at a time (task 107): the thread,
    // which cannot write, reads them.
    await storageCaughtUp(this.stores.store(account));
    const worker = new Worker(new URL("./measureWorker.ts", import.meta.url), {
      workerData: { path: this.stores.storePath(account), now, zone: this.stores.tz },
    });
    this.threads.add(worker);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<StoreMeasures>((ok, no) => {
        timer = setTimeout(() => no(new Error("measuring took too long")), LONGEST_MS);
        worker.once("message", ok);
        worker.once("error", no);
        worker.once("exit", () => no(new Error("the measuring thread ended without an answer")));
      });
    } finally {
      clearTimeout(timer);
      this.threads.delete(worker);
      void worker.terminate();
    }
  }

  /** Ends a reading under way (the server stops). */
  async close(): Promise<void> {
    await Promise.all([...this.threads].map((w) => w.terminate()));
  }
}
