import { ApiError, mayHaveArrived, OfflineError } from "./api.ts";
import type { ActionRequest, ActionResult } from "./contract.ts";
import { readJson, Serial, type TextStore } from "./storage.ts";

/** A capture the server has not accepted yet, or that it rejected later (kept to show it). */
export interface QueuedAction {
  request: ActionRequest;
  error?: string | null;
  /** With `error`: why, by the form's field, for the form to mark each when it is opened to correct it (task 244). */
  field_errors?: Record<string, string>;
  /** Not sent before this time (epoch ms): a capture whose toast still offers Undo. */
  hold_until?: number | null;
  /** It left once and nothing was heard of it: the server may have it, so taking it back asks there too. */
  tried?: boolean;
}

/** Waiting to be sent (not rejected, not held back for its Undo). */
export const isPending = (i: QueuedAction, now = Date.now()) =>
  !i.error && !((i.hold_until ?? 0) > now);

/** Not at the server: waiting to be sent, or refused by it, which only the user settles (task 244). */
export const isUnsent = (i: QueuedAction, now = Date.now()) => !!i.error || isPending(i, now);

/**
 * What was refused of it, by the form's field. An app of before and the phone's worker keep one text, «message; field:
 * why; …»: what reads as a field there is one if the form has it.
 */
export function refusedFields(i: QueuedAction): Record<string, string> {
  if (i.field_errors) return i.field_errors;
  const parts = (i.error ?? "").split("; ").flatMap((p) => {
    const m = /^([\w-]+): (.+)$/.exec(p);
    return m ? [[m[1] as string, m[2] as string]] : [];
  });
  return Object.fromEntries(parts);
}

/** Kept as the reason of one refused with only a code, which is never shown (D-159): the screen has its words. */
export const NO_WORDS = "refused";

/** Why it was refused, in words: a field by its name in the form (`label`), and with none, the server's own. */
export function refusedWhy(i: QueuedAction, label: (field: string) => string | undefined): string {
  const said = Object.entries(refusedFields(i)).flatMap(([f, why]) => {
    const name = label(f);
    return name ? [`${name}: ${why}`] : i.field_errors ? [why] : [];
  });
  return said.join("; ") || (i.error ?? "");
}

/**
 * Captures that could not reach the server. Every request keeps its `client_id`, so sending it twice never
 * duplicates an expense (the server is idempotent). Order is kept. Same file and format as the first client.
 */
export class OfflineQueue {
  private readonly store: TextStore;
  private readonly file: string;
  /** One change of the file at a time, never held while the network answers. */
  private readonly serial = new Serial();
  /** One delivery of what waits at a time, and the one that is at the server now. */
  private readonly sending = new Serial();
  private going: { id: string; over: Promise<void> } | null = null;

  constructor(store: TextStore, file = "queue.json") {
    this.store = store;
    this.file = file;
  }

  async items(): Promise<QueuedAction[]> {
    const list = await readJson<QueuedAction[]>(this.store, this.file);
    return Array.isArray(list) ? list : [];
  }

  async pending(): Promise<number> {
    return (await this.items()).filter((i) => isPending(i)).length;
  }

  private save(items: QueuedAction[]) {
    return items.length
      ? this.store.write(this.file, JSON.stringify(items))
      : this.store.remove(this.file);
  }

  /** A refused one waits to be sent again: as it is, or with what was corrected in it (`request`). */
  again(clientId: string, request?: ActionRequest, tried = false): Promise<void> {
    return this.serial.run(async () => {
      const items = await this.items();
      const now = (i: QueuedAction): QueuedAction => ({
        request: request ?? i.request,
        ...(tried || i.tried ? { tried: true } : {}),
      });
      await this.save(items.map((i) => (i.request.client_id === clientId ? now(i) : i)));
    });
  }

  /** In the queue as it is said now: in its place if it is there, else the last (what is being sent is kept too). */
  put(item: QueuedAction): Promise<void> {
    return this.serial.run(async () => {
      const items = await this.items();
      const at = items.findIndex((i) => i.request.client_id === item.request.client_id);
      await this.save(at < 0 ? [...items, item] : items.with(at, item));
    });
  }

  /** Out of the queue: another account's are not this one's to send. Those that `kept` did not keep stay. */
  takeAll(kept: (items: QueuedAction[]) => Promise<void>) {
    const take = async () => {
      const items = await this.items();
      if (!items.length) return;
      await kept(items);
      await this.save([]);
    };
    // Once what is being delivered is over: how it ended goes with it.
    return this.sending.run(() => this.serial.run(take));
  }

  /** Back in the queue, before what it has since; one already there is not put twice. */
  putBack(items: QueuedAction[]) {
    return this.serial.run(async () => {
      const now = await this.items();
      const here = new Set(now.map((i) => i.request.client_id));
      await this.save([...items.filter((i) => !here.has(i.request.client_id)), ...now]);
    });
  }

  /**
   * Takes one out, once its delivery is over if it is under way, and answers it; null when it was not here (that
   * delivery took it): what undoes it asks the server then.
   */
  async dismiss(clientId: string): Promise<QueuedAction | null> {
    let over: Promise<void> | null = null;
    const out = await this.serial.run(async () => {
      over = this.going?.id === clientId ? this.going.over : null;
      if (over) return null;
      const items = await this.items();
      const out = items.find((i) => i.request.client_id === clientId);
      if (!out) return null;
      await this.save(items.filter((i) => i !== out));
      return out;
    });
    if (!over) return out;
    // Waited for here, not in `serial`: its delivery ends by changing the file.
    await over;
    return this.dismiss(clientId);
  }

  /**
   * Sends pending items in order through `send`, stopping at the first one that can't reach the server.
   * Accepted (`ok`, or `queued` = the server keeps it in its own outbox): removed. Rejected (`invalid`,
   * `error`, a 4xx): kept with its message so the user can see what failed. Held items stay for a later flush.
   * Returns how many were delivered. What this window, another or another tab puts in the queue, or takes out, while one
   * waits for its answer does not wait for it, and stays so (tasks 246 and 332: on a poor network a new capture was not
   * on the device until the one before it had been answered).
   */
  flush(send: (r: ActionRequest) => Promise<ActionResult>, now = Date.now()): Promise<number> {
    return this.sending.run(async () => {
      let delivered = 0;
      for (const { request } of (await this.items()).filter((i) => isPending(i, now))) {
        const id = request.client_id;
        let over = () => {};
        // As it is now: taken out or held back meanwhile, it does not go.
        const item = await this.serial.run(async () => {
          const i = (await this.items()).find((x) => x.request.client_id === id);
          if (!i || !isPending(i, now)) return null;
          this.going = { id, over: new Promise<void>((done) => (over = done)) };
          return i;
        });
        if (!item) continue;
        try {
          const { is, stop } = await this.deliver(item, send);
          if (is !== item) await this.settle(id, is);
          if (!is) delivered++;
          if (stop) break;
        } finally {
          this.going = null;
          over();
        }
      }
      return delivered;
    });
  }

  /** What one is after being sent (null: delivered; the same: it never left), and whether the rest wait. */
  private async deliver(
    item: QueuedAction,
    send: (r: ActionRequest) => Promise<ActionResult>,
  ): Promise<{ is: QueuedAction | null; stop?: boolean }> {
    try {
      const r = await send(item.request);
      if (r.status === "ok" || r.status === "queued") return { is: null };
      const why = r.field_errors ?? {};
      const said = Object.entries(why).map(([k, v]) => `${k}: ${v}`);
      const detail = [...(r.message ? [r.message] : []), ...said].join("; ");
      return {
        is: {
          ...item,
          error: detail || NO_WORDS,
          ...(said.length ? { field_errors: why } : {}),
        },
      };
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401 && e.status < 500)
        return { is: { ...item, error: e.message === e.code ? NO_WORDS : e.message } };
      // offline, a bad token or the server failing: try again later
      if (!(e instanceof OfflineError) && !(e instanceof ApiError)) throw e;
      const unsent = e instanceof OfflineError && !mayHaveArrived(e);
      return { is: unsent ? item : { ...item, tried: true }, stop: true };
    }
  }

  private settle(id: string, is: QueuedAction | null): Promise<void> {
    return this.serial.run(async () => {
      await this.save(
        (await this.items()).flatMap((i) => (i.request.client_id !== id ? [i] : is ? [is] : [])),
      );
    });
  }
}
