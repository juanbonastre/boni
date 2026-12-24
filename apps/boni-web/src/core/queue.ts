import { ApiError, OfflineError, TimeoutError } from "./api.ts";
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
  private readonly serial = new Serial();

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

  /** `holdUntil`: kept back until then (epoch ms), so Undo can take it out before it is sent. */
  add(request: ActionRequest, { holdUntil, tried }: { holdUntil?: number; tried?: boolean } = {}) {
    const item: QueuedAction = {
      request,
      ...(holdUntil ? { hold_until: holdUntil } : {}),
      ...(tried ? { tried } : {}),
    };
    return this.serial.run(async () => this.save([...(await this.items()), item]));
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

  /** Out of the queue: another account's are not this one's to send. Those that `kept` did not keep stay. */
  takeAll(kept: (items: QueuedAction[]) => Promise<void>) {
    return this.serial.run(async () => {
      const items = await this.items();
      if (!items.length) return;
      await kept(items);
      await this.save([]);
    });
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
   * Takes one out, once a delivery under way is over, and answers it; null when it was not here (that delivery took
   * it): what undoes it asks the server then.
   */
  dismiss(clientId: string): Promise<QueuedAction | null> {
    return this.serial.run(async () => {
      const items = await this.items();
      const out = items.find((i) => i.request.client_id === clientId);
      if (!out) return null;
      await this.save(items.filter((i) => i !== out));
      return out;
    });
  }

  /**
   * Sends pending items in order through `send`, stopping at the first one that can't reach the server.
   * Accepted (`ok`, or `queued` = the server keeps it in its own outbox): removed. Rejected (`invalid`,
   * `error`, a 4xx): kept with its message so the user can see what failed. Held items stay for a later flush.
   * Returns how many were delivered. What another tab or window put in the queue, or took out, while this one waited
   * for an answer stays so (task 246: the list was written back as it was read, and a capture made meanwhile was lost).
   */
  flush(send: (r: ActionRequest) => Promise<ActionResult>, now = Date.now()): Promise<number> {
    return this.serial.run(async () => {
      let delivered = 0;
      let offline = false;
      /** What each one tried is now (null: delivered), by its `client_id`. */
      const tried = new Map<string, QueuedAction | null>();
      for (const item of await this.items()) {
        if (offline || !isPending(item, now)) continue;
        const id = item.request.client_id;
        try {
          const r = await send(item.request);
          if (r.status === "ok" || r.status === "queued") {
            delivered++;
            tried.set(id, null);
          } else {
            const detail = [
              ...(r.message ? [r.message] : []),
              ...Object.entries(r.field_errors ?? {}).map(([k, v]) => `${k}: ${v}`),
            ].join("; ");
            const why = r.field_errors;
            tried.set(id, {
              ...item,
              error: detail || r.status,
              ...(why && Object.keys(why).length ? { field_errors: why } : {}),
            });
          }
        } catch (e) {
          if (e instanceof ApiError && e.status !== 401 && e.status < 500) {
            tried.set(id, { ...item, error: e.message });
          } else {
            // offline, a bad token or the server failing: try again later
            if (!(e instanceof OfflineError) && !(e instanceof ApiError)) throw e;
            offline = true;
            const unsent = e instanceof OfflineError && !(e instanceof TimeoutError);
            if (!unsent) tried.set(id, { ...item, tried: true });
          }
        }
      }
      if (tried.size)
        await this.save(
          (await this.items()).flatMap((i) => {
            const now = tried.get(i.request.client_id);
            return now === null ? [] : [now ?? i];
          }),
        );
      return delivered;
    });
  }
}
