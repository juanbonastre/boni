import {
  type CollectionProvider,
  type CollectionSnapshot,
  type Row,
  type RowChange,
  RULES_READ,
} from "@boni/calendar";
import { type LeftOut, type Outbox, type Remote, RemoteError, WINDOW } from "./remote.ts";

/** Ids the app gave to rows before the server made them, and the id the server gave them (a note's path). */
export const aliases = new Map<string, string>();

/**
 * Writing through Boni Calendar Server: the store's provider while the source is a server. Changes are
 * shown at once (the store already has them) and queued on the device; the queue is sent in order, now
 * or when the connection comes back, so nothing is lost offline. Each batch carries the version the
 * device had when it was made: the server refuses it (conflict) when one of its notes changed
 * elsewhere after that version, and then the device's change is dropped and the server's copy shown.
 * Only that change: when a request of several batches is refused, they go again one by one and the
 * others are kept. A queue that could not be sent is sent again by itself (`held`, task 215); one that did arrive
 * though its answer was lost is taken once (the server knows the ids this device gave).
 */
export interface WriterHooks {
  /** The connection to send through (null while there is none). */
  remote: () => Remote | null;
  /** The server version this device shows now. */
  version: () => number;
  /** Keeps the queue on the device. */
  save: (outbox: Outbox[]) => Promise<void>;
  /** Another window took this one's queue, thinking it gone: what was in it is that one's to send. */
  taken?: (outbox: Outbox[]) => boolean;
  /** A batch was taken (new rows now have their note path: show them by it). */
  sent: () => void;
  /**
   * A batch was refused because its notes changed elsewhere, or failed for good. Called with the batch already out of
   * the queue, before anything is awaited: the server's rows are shown again at once, so no edit is made on top of
   * the refused one.
   */
  rejected: (why: "conflict" | "failed", error: unknown, refused: readonly RowChange[]) => void;
  /**
   * The queue waits: there is no connection, the server is on its way or the session ended. `first`: the send before
   * this one had gone well. It is sent again by itself, but for a session that ended.
   */
  held?: (error: RemoteError, first: boolean) => void;
  /** The server took a batch but for these values, which their fields cannot keep. */
  left?: (left: readonly LeftOut[], sent: readonly RowChange[]) => void;
}

/** A queue that could not be sent goes again after this long, twice as long each time up to a minute. */
export const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 60_000;
/** A request with no answer by then is let go and sent again: a cut can leave one waiting for ever. */
export const ANSWER_MS = 30_000;

/** A change with the note path in place of a temporary id, once the server said which it is. */
export function withPath(c: RowChange): RowChange {
  if (c.op === "remove") {
    const path = aliases.get(c.id);
    return path ? { ...c, id: path } : c;
  }
  const path = aliases.get(c.row.id);
  return path ? { ...c, row: { ...c.row, id: path } } : c;
}

const idOf = (c: RowChange): string => (c.op === "remove" ? c.id : c.row.id);

/** The windows a batch is of, as the server is told: the one that made it and those whose changes it was made on. */
const windowsOf = (b: Outbox): string[] => [b.by ?? "", ...(b.over ?? [])];

/** Row changes applied to rows (keeps the objects of rows they do not touch). */
export function applyRowChanges(rows: readonly Row[], changes: readonly RowChange[]): Row[] {
  const out = rows.slice();
  for (const c of changes) {
    const id = idOf(c);
    const i = out.findIndex((r) => r.id === id);
    if (c.op === "remove") {
      if (i >= 0) out.splice(i, 1);
    } else if (i >= 0) out[i] = c.row;
    else out.push(c.row);
  }
  return out;
}

export class ServerWriter implements CollectionProvider {
  /** What is still to be sent (from an earlier session too). */
  outbox: Outbox[];
  /** Sent and taken, but the server's stream has not brought that version yet: still shown on top. */
  private taken: (Outbox & { version: number; windows: readonly string[] })[] = [];
  /**
   * New rows the server took but made no note of (no title yet): they live only on this device until
   * a later change gives them one (then the server says their path) or removes them.
   */
  private drafts = new Map<string, Row>();
  /** Ids of the server's rows in the last `over` (to tell a draft from an edit). */
  private serverIds = new Set<string>();
  private sending: Promise<void> | null = null;
  private readonly hooks: WriterHooks;

  constructor(hooks: WriterHooks, outbox: Outbox[] = []) {
    this.hooks = hooks;
    this.outbox = outbox;
  }

  async load(): Promise<CollectionSnapshot> {
    throw new Error("the server's rows come from its snapshot");
  }

  async apply(changes: readonly RowChange[]): Promise<void> {
    if (changes.length === 0) return;
    this.letGo();
    // Changes of another window that are shown and `version` lacks (`adopt`).
    const under = [...this.outbox.flatMap(windowsOf), ...this.taken.flatMap((t) => t.windows)];
    const over = [...new Set(under)].filter((w) => w !== WINDOW);
    // A record with a change of this device still shown over it was changed on that copy, of that one's version, and not
    // on what the stream brought under it since. The others of the same action are of now: a queue each.
    const shown = [...this.taken, ...this.outbox];
    const of = new Map<number, RowChange[]>();
    for (const c of changes) {
      const id = idOf(withPath(c));
      const under = shown.filter((b) => b.changes.some((x) => idOf(withPath(x)) === id));
      const base = Math.min(this.hooks.version(), ...under.map((b) => b.base));
      of.set(base, [...(of.get(base) ?? []), c]);
    }
    for (const [base, list] of of)
      this.outbox.push({
        base,
        changes: list,
        by: WINDOW,
        rules: RULES_READ,
        ...(over.length ? { over } : {}),
      });
    // The request leaves at once and the queue is kept on the device meanwhile: a window closed right after a
    // change (2026-11-04: an event made and the app closed within seconds was gone) must have done one or the other.
    const kept = this.hooks.save(this.outbox);
    void this.flush();
    await kept;
  }

  /** Lets go of what another window took while this one was frozen (task 246): sent again, it would go over newer. */
  private letGo(): void {
    if (!this.hooks.taken?.(this.outbox)) return;
    this.outbox.length = 0;
    this.alone = 0;
    this.holding = false;
  }

  /** Batches answered, out of the queue (a queue let go meanwhile has none of them). */
  private answered(batches: readonly Outbox[]): void {
    for (const b of batches) {
      const i = this.outbox.indexOf(b);
      if (i >= 0) this.outbox.splice(i, 1);
    }
  }

  /** Takes what a window that is gone left waiting: kept and sent from here, still as that window's. */
  adopt(left: readonly Outbox[]): Promise<void> {
    this.letGo();
    this.outbox.push(...left);
    const kept = this.hooks.save(this.outbox);
    void this.flush();
    return kept;
  }

  /** The server's rows (at `version`) with what this device changed and that version lacks on top. */
  over(rows: readonly Row[], version: number): Row[] {
    this.taken = this.taken.filter((t) => t.version > version);
    this.serverIds = new Set(rows.map((r) => r.id));
    for (const id of this.drafts.keys()) if (this.serverIds.has(id)) this.drafts.delete(id);
    const mine = [
      ...[...this.drafts.values()].map((row): RowChange => ({ op: "upsert", row })),
      ...this.taken.flatMap((t) => t.changes),
      ...this.outbox.flatMap((b) => b.changes),
    ];
    return mine.length === 0 ? (rows as Row[]) : applyRowChanges(rows, mine.map(withPath));
  }

  /**
   * Sends the queue (one request for each run of batches of the same windows, or one per batch after a refusal); stops
   * at the first network error.
   */
  flush(): Promise<void> {
    this.sending ??= this.send().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  /**
   * After the server refused a request of several batches for good: how many of the first batches still go one per
   * request, so that only the refused one is dropped (a poison message must not take the rest of the queue).
   */
  private alone = 0;

  /** The next send of a queue that waits, and how long the one after it would. */
  private retry: ReturnType<typeof setTimeout> | undefined;
  private wait = RETRY_FIRST_MS;
  private holding = false;
  /** The request on its way, and whether the connection came back while it was. */
  private asked: AbortController | null = null;
  private back = false;

  /** How many changes wait after a send that failed (0 while all goes well: one on its way is no news). */
  get waiting(): number {
    return this.holding ? this.outbox.length : 0;
  }

  /** The device has a connection again: what waits goes now, also what hangs in a request from before the cut. */
  again(): void {
    this.wait = RETRY_FIRST_MS;
    this.back = this.sending !== null;
    this.asked?.abort();
    void this.flush();
  }

  /** No more sends by itself (another session's, or none, takes its place). */
  stop(): void {
    clearTimeout(this.retry);
  }

  private hold(e: RemoteError): void {
    const first = !this.holding;
    this.holding = true;
    if (e.transient || e.undated) {
      clearTimeout(this.retry);
      this.retry = setTimeout(() => void this.flush(), this.wait);
      this.wait = Math.min(RETRY_MAX_MS, this.wait * 2);
    }
    this.hooks.held?.(e, first);
  }

  /**
   * A refused change's records: the batches after it that touch them were made on top of it, so they lack the other
   * device's edit too, whatever version the device had by then. They go with the refused one's version, and the server
   * refuses them for the same reason instead of taking them over that edit (task 209).
   */
  private staleSince(base: number, refused: readonly RowChange[]): void {
    const ids = new Set(refused.map(idOf));
    for (const b of this.outbox)
      if (b.base > base && b.changes.some((c) => ids.has(idOf(withPath(c))))) b.base = base;
  }

  private async send(): Promise<void> {
    clearTimeout(this.retry);
    this.back = false;
    for (;;) {
      const remote = this.hooks.remote();
      if (!remote || this.outbox.length === 0) return;
      this.letGo();
      if (this.outbox.length === 0) return this.hooks.sent();
      // Never two windows' in one request: the server takes the last change of a record in it, so one's would go over
      // the other's without a word instead of being refused as a conflict (D-75).
      const [maker = "", ...over] = windowsOf(this.outbox[0] as Outbox);
      // Nor two versions': of a change made on what this window had read by then, the server would think that it had not.
      const { base, rules = 1 } = this.outbox[0] as Outbox;
      // Nor what this device kept waiting while its app was an older one (D-107).
      const other = this.outbox.findIndex(
        (b) =>
          b.base !== base ||
          (b.rules ?? 1) !== rules ||
          windowsOf(b).join() !== [maker, ...over].join(),
      );
      const n = this.alone > 0 ? 1 : other < 0 ? this.outbox.length : other;
      const batches = this.outbox.slice(0, n);
      const changes = batches.flatMap((b) => b.changes.map(withPath));
      const ctrl = new AbortController();
      this.asked = ctrl;
      const late = setTimeout(() => ctrl.abort(), ANSWER_MS);
      let left: readonly LeftOut[] = [];
      try {
        const r = await remote.apply(base, changes, ctrl.signal, [maker], over, rules);
        left = r.left ?? [];
        for (const [id, path] of Object.entries(r.aliases)) aliases.set(id, path);
        this.taken.push({ version: r.version, base, changes, windows: [maker, ...over] });
        for (const c of changes) {
          if (c.op === "remove") this.drafts.delete(c.id);
          else if (aliases.has(c.row.id) || this.serverIds.has(c.row.id))
            this.drafts.delete(c.row.id);
          else this.drafts.set(c.row.id, c.row);
        }
      } catch (e) {
        // No connection, no session, or a server on its way (a 502 from the proxy while it restarts: on 2026-11-04
        // a deploy's 502 dropped an event the owner had just made): kept, and sent again in a while (`hold`).
        if (
          e instanceof RemoteError &&
          // With no calendar, until its date column is back: it was not refused for what it says.
          (e.transient || e.undated || e.kind === "unauthorized")
        ) {
          // The connection came back while this one hung.
          if (this.back) {
            this.back = false;
            continue;
          }
          return this.hold(e);
        }
        // It answered: the next failure is a new cut.
        this.holding = false;
        this.wait = RETRY_FIRST_MS;
        // Several batches refused at once: each goes again on its own, in order, and only the one the server refuses
        // is dropped (task 209: an old change another tab had already sent took a new event with it). The
        // server takes a resent new row once (it knows the device's id), so sending again is safe.
        if (n > 1) {
          this.alone = n;
          continue;
        }
        if (this.alone > 0) this.alone--;
        this.answered(batches);
        const conflict = e instanceof RemoteError && e.kind === "conflict";
        if (conflict) this.staleSince(base, changes);
        const saved = this.hooks.save(this.outbox);
        this.hooks.rejected(conflict ? "conflict" : "failed", e, changes);
        await saved;
        continue;
      } finally {
        clearTimeout(late);
        this.asked = null;
      }
      this.back = false;
      this.holding = false;
      this.wait = RETRY_FIRST_MS;
      if (this.alone > 0) this.alone--;
      this.answered(batches);
      await this.hooks.save(this.outbox);
      this.hooks.sent();
      if (left.length) this.hooks.left?.(left, changes);
    }
  }
}
