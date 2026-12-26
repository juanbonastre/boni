// The threads that read an account's store for long while the server goes on answering (docs/datos.md DT-36; docs/servidor.md, «Lecturas largas»): one that stays, for whole collections, and one of its own for each export and each check of the log.
import type { ServerResponse } from "node:http";
import { Worker } from "node:worker_threads";
import type { UserStore, Verification } from "@boni/store";
import type { Answer, Ask } from "./reads.ts";
import { stillStands } from "./reply.ts";

/** What it needs of the accounts' stores (agent.ts): each one open, and its file. */
interface Stores {
  store(account: number): UserStore;
  storePath(account: number): string;
  tz: string;
}

/** Longer than any of these reads takes, from when its turn comes: past it the thread is ended. */
const LONGEST_MS = 60_000;
/** How long who downloads an export may take no more of it: past it, it is cut, and its thread and its files let go. */
const STALLED_MS = 10 * 60_000;
/** A thread that ended by itself is not started again at once: something is wrong with it. */
const AGAIN_MS = 60_000;

/** What the thread of an export or a check is told (longWorker.ts). */
export type LongAsk = { read: "verify" } | { read: "export"; views: unknown; log: boolean };

interface Waiting {
  /** What was asked and of whom (`heavy`). */
  key: string;
  ok: (out: never) => void;
  no: (e: Error) => void;
}

/** A read too large for its thread (its memory, or its minute): the server does not try it, it would stop for everyone. */
export class TooHeavy extends Error {}

export class ReadThreads {
  private stores: Stores;
  private log: (line: string) => void;
  private worker: Worker | null = null;
  private ready = false;
  private endedAt = Number.NEGATIVE_INFINITY;
  private closed = false;
  private asked = 0;
  /** In the order they were asked, which is the order the thread reads them in: the first is being read. */
  private waiting = new Map<number, Waiting>();
  private late: ReturnType<typeof setTimeout> | undefined;
  /** What was too large for the thread: never read on the server, even while there is no thread. */
  private heavy = new Set<string>();
  private long = new Set<Worker>();
  private verifying = new Map<number, Promise<Verification>>();
  private stalledMs: number;

  constructor(
    stores: Stores,
    log: (line: string) => void = console.warn,
    stalledMs: number = STALLED_MS,
  ) {
    this.stores = stores;
    this.log = log;
    this.stalledMs = stalledMs;
  }

  /** Starts the thread that stays; until it says it is ready (it loads its code first) the server reads by itself. */
  start(): void {
    if (this.worker || this.closed || performance.now() - this.endedAt < AGAIN_MS) return;
    const worker = new Worker(new URL("./readWorker.ts", import.meta.url), {
      workerData: { zone: this.stores.tz },
    });
    this.worker = worker;
    worker.on("message", (m: { ready?: true; id: number; out?: never; failed?: string }) => {
      if (m.ready) {
        this.ready = true;
        return;
      }
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      this.turn();
      if (m.failed === undefined) return w.ok(m.out as never);
      // The kind of error alone: its words may be the owner's.
      this.log(`reading thread: it could not read (${m.failed}); the server does`);
      w.no(new Error(m.failed));
    });
    worker.on("error", (e) => this.end(worker, e));
    worker.on("exit", () => this.end(worker, new Error("the reading thread ended")));
    // It never keeps the process: what waits for it is a request, which does.
    worker.unref();
  }

  /** The minute of the read whose turn it is. */
  private turn(): void {
    clearTimeout(this.late);
    const worker = this.worker;
    if (worker && this.waiting.size)
      this.late = setTimeout(
        () => this.end(worker, new TooHeavy("a read took too long")),
        LONGEST_MS,
      );
  }

  private end(worker: Worker, e: Error): void {
    if (this.worker !== worker) return;
    this.worker = null;
    this.ready = false;
    this.endedAt = performance.now();
    if (!this.closed) this.log(`reading thread: ${e.message}; the server reads by itself`);
    clearTimeout(this.late);
    const large =
      e instanceof TooHeavy || (e as { code?: string }).code === "ERR_WORKER_OUT_OF_MEMORY";
    // Only the one being read was too large: the others wait for nothing worse than the server.
    const [first, ...others] = this.waiting.values();
    this.waiting.clear();
    if (first && large) this.heavy.add(first.key);
    first?.no(large ? new TooHeavy("too large to read") : e);
    for (const w of others) w.no(e instanceof TooHeavy ? new Error(e.message) : e);
    void worker.terminate();
  }

  /**
   * A read done by the thread, or null: it is not there or could not, and whoever asks reads by itself, as ever. One
   * that was too large for it is an error instead, now and when it is asked again with no thread there.
   */
  async ask<A extends Ask>(account: number, ask: A): Promise<Answer<A> | null> {
    this.start();
    const worker = this.worker;
    const key = JSON.stringify(
      ask.read === "rows"
        ? [account, ask.type, ask.after]
        : ask.read === "copy"
          ? [account, "copy", ask.asked.whole, ask.asked.after, ask.asked.since]
          : [account, ask.tool, ask.args.collection, ask.device],
    );
    if (!worker || !this.ready) {
      if (this.heavy.has(key)) throw new TooHeavy("too large to read");
      return null;
    }
    const id = ++this.asked;
    try {
      return await new Promise<Answer<A>>((ok, no) => {
        this.waiting.set(id, { key, ok: ok as Waiting["ok"], no });
        if (this.waiting.size === 1) this.turn();
        worker.postMessage({ id, path: this.stores.storePath(account), ask });
      });
    } catch (e) {
      if (e instanceof TooHeavy) throw e;
      return null;
    }
  }

  private longRead(account: number, ask: LongAsk): Worker {
    const worker = new Worker(new URL("./longWorker.ts", import.meta.url), {
      workerData: { path: this.stores.storePath(account), zone: this.stores.tz, ask },
    });
    this.long.add(worker);
    worker.once("exit", () => this.long.delete(worker));
    return worker;
  }

  /** The whole log of the store checked (`audit.verify`), on a thread of its own; asked again meanwhile, the same one. */
  verify(account: number): Promise<Verification> {
    const going = this.verifying.get(account);
    if (going) return going;
    const worker = this.longRead(account, { read: "verify" });
    const asked = new Promise<Verification>((ok, no) => {
      worker.once("message", ok);
      worker.once("error", no);
      worker.once("exit", () => no(new Error("the thread that checks ended without an answer")));
    }).finally(() => this.verifying.delete(account));
    this.verifying.set(account, asked);
    return asked;
  }

  /**
   * The account's zip (`exportChunks`) made by a thread of its own and sent at the pace of who downloads it. `head`
   * runs once there is something to send, so what fails before it is an error's answer; what fails later cuts the
   * download, and the app sees that it is not whole. So does taking nothing more of it for long (`STALLED_MS`).
   */
  async sendExport(
    account: number,
    o: { views: unknown; log: boolean },
    res: ServerResponse,
    head: () => void,
  ): Promise<void> {
    // The files its records name stay until it has read them, and no month of what Boni records closes meanwhile.
    const store = this.stores.store(account);
    const holds = [store.files.hold(), store.observations.hold()];
    const worker = this.longRead(account, { read: "export", ...o });
    const gone = () => void worker.terminate();
    res.once("close", gone);
    let stalled: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((ok, no) => {
        let started = false;
        let unsent = 0;
        const watch = () => {
          clearTimeout(stalled);
          if (unsent) stalled = setTimeout(() => res.destroy(), this.stalledMs);
        };
        worker.on(
          "message",
          (m: { part: Uint8Array<ArrayBuffer>; size: number } | { end: true }) => {
            if (res.destroyed) return;
            // Its session closed from elsewhere: cut as any download that is not whole.
            if (!stillStands(res.req)) return void res.destroy();
            if (!started) head();
            started = true;
            if ("end" in m) return ok();
            if (!unsent++) watch();
            res.write(m.part.subarray(0, m.size), (e) => {
              unsent--;
              watch();
              // Sent: the thread fills it again.
              if (!e) worker.postMessage(m.part, [m.part.buffer]);
            });
          },
        );
        worker.once("error", no);
        worker.once("exit", () =>
          res.destroyed ? ok() : no(new Error("the thread that exports ended before its end")),
        );
      });
      if (!res.destroyed) res.end();
    } catch (e) {
      if (res.headersSent) res.destroy();
      throw e;
    } finally {
      clearTimeout(stalled);
      res.off("close", gone);
      for (const release of holds) release();
      void worker.terminate();
    }
  }

  /** Ends what is being read (the server stops). */
  async close(): Promise<void> {
    this.closed = true;
    const all = [...this.long, ...(this.worker ? [this.worker] : [])];
    await Promise.all(all.map((w) => w.terminate()));
  }
}
