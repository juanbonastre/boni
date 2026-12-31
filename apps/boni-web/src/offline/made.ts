/**
 * What is made and deleted on this device before the server has it (docs/datos.md §11.6, DT-47 to DT-49), for the
 * store: its list, kept by the app's own process at once with each change; and its way to the server, a row made here
 * once however many times it is sent, and one deleted only when nobody else changed it. What the screens do with each
 * answer is the store's.
 */
import { newId } from "@boni/entities";
import type { DataRow, DataValue, Offered } from "../core/agent.ts";
import {
  type DropRow,
  type MadeEntry,
  type MadeOp,
  madeBy,
  madeFirst,
  type NewRow,
  names,
  type Refused,
  renamedIn,
  rowOfMade,
} from "../core/made.ts";
import type { Wrote } from "./reader.ts";

export interface MadeOver {
  /** The app's own process makes these changes in its file and gives the list as it stays; null: it could not. */
  change(ops: readonly MadeOp[]): readonly unknown[] | null;
  user(): string;
  /** What this server does with what waits (`offlineCan`), asked before sending: one gone back would do it blindly. */
  can(): Promise<readonly string[]>;
  make(e: NewRow): Promise<Offered>;
  drop(e: DropRow): Promise<{ asked: boolean; back: boolean }>;
  /** It goes again later: `out`, the server was not reached; `failed`, it could not take this one. Null: refused. */
  later(e: unknown): "out" | "failed" | null;
  refused(e: unknown): Refused;
  /** The server has it as `e` says; `more`: it was changed here since, and goes again. */
  made(e: NewRow, a: Offered, more: boolean): Promise<void>;
  /** `asked`: it was not deleted, somebody changed it, and the Bandeja asks; `back`: it was brought back before. */
  dropped(e: DropRow, how: { asked: boolean; back: boolean }): void;
  /** A row of `type` made here has another id now (`was`, before): what was written elsewhere naming it names that one. */
  renamed(type: string, was: string, now: string): void;
  /** The list is another; it was `was`. */
  changed(was: readonly MadeEntry[]): void;
  /** One window at a time. */
  alone<T>(fn: () => Promise<T>): Promise<T>;
}

/** How a sending ended: `out`, the server was not reached; `old`, it is one that does nothing with this. */
export type SentHow = "done" | "out" | "old";

export class MadeHere {
  private readonly o: MadeOver;
  private list: readonly MadeEntry[] = [];
  /** What is on its way, by its id. */
  private readonly going = new Map<string, Promise<unknown>>();

  constructor(o: MadeOver) {
    this.o = o;
  }

  // ---------------------------------------------------------------- the list
  /** Changes in the app's file; false when it could not be written, and then nothing changed. */
  private change(...ops: MadeOp[]): boolean {
    const all = this.o.change(ops);
    if (!all) return false;
    const now = madeBy(all, this.o.user());
    const was = this.list;
    this.list = now;
    if (JSON.stringify(now) !== JSON.stringify(was)) this.o.changed(was);
    return true;
  }
  /** The list as it is now: another window, or the app with no window, may have changed it; or it is another account. */
  read = () => void this.change();
  private of = (id: string) => ({ by: this.o.user(), id });
  get entries() {
    return this.list;
  }
  /** Row `id` as it is made here and the server does not have it. */
  row(id: string): NewRow | undefined {
    return this.list.find((e): e is NewRow => e.kind === "new-row" && e.id === id);
  }
  gone(id: string): DropRow | undefined {
    return this.list.find((e): e is DropRow => e.kind === "drop-row" && e.id === id);
  }
  /** These rows as they are with what waits: without those deleted here, and `add`, with those made in `types`. */
  over(rows: readonly DataRow[], types: readonly string[] = []): DataRow[] {
    if (!this.list.length) return [...rows];
    const has = new Set(rows.map((r) => r.id));
    const mine = madeFirst(this.list)
      .rows.filter((e) => types.includes(e.type) && !has.has(e.id))
      .map(rowOfMade)
      .reverse();
    return [...mine, ...rows.filter((r) => !this.gone(r.id))];
  }
  /** The same for what is read of the device's copy (DT-45). */
  wrote(): Wrote[] {
    return this.list.map((e) =>
      e.kind === "drop-row"
        ? { row: e.id, gone: true as const }
        : { row: e.id, made: e.type, values: e.values, text: e.body, created: e.at, updated: e.at },
    );
  }

  // ---------------------------------------------------------------- written here
  /** A row made here, with its id from the start; null when this device could not keep it. */
  add(
    type: string,
    values: Record<string, DataValue>,
    body = "",
    id: string = newId("e"),
  ): NewRow | null {
    const at = Date.now();
    if (!this.change({ do: "new", ...this.of(id), type, values, body, at })) return null;
    return this.row(id) ?? null;
  }
  /** What is written in a row the server does not have goes in it. False: the server has it, and it is another change. */
  edit(id: string, values: Record<string, DataValue>, body?: string): boolean {
    if (!this.row(id)) return false;
    const text = body === undefined ? {} : { body };
    if (!this.change({ do: "edit", ...this.of(id), values, ...text, at: Date.now() })) return false;
    return !!this.row(id);
  }
  /**
   * A row deleted here. One made here and never sent goes with nothing to send. `entry`: the name of this deletion,
   * which it may have been sent with already (D-119). `point`: until where this device had
   * everything, and which changes since are its own.
   */
  delete(
    id: string,
    what: { type: string; title: string; entry: string },
    point: Pick<DropRow, "seen" | "mark" | "own">,
  ): boolean {
    const it = { ...this.of(id), ...what, ...point };
    return this.change({ do: "drop", ...it, at: Date.now() });
  }
  /** That deletion was sent, and its answer lost: the server may have done it. */
  wasSent = (id: string) => void this.change({ do: "try", ...this.of(id) });
  /** «Deshacer» of a deletion that waits. False: there is none, or it was sent and may be done on the server. */
  async undelete(id: string): Promise<boolean> {
    await this.settled(id);
    const drop = this.gone(id);
    return !!drop && !drop.tried && this.change({ do: "undrop", ...this.of(id) });
  }
  /** «Deshacer» of the deletion of a row that never got to the server: it waits again as it was. */
  again({ id, type, values, body, at, tried, sent }: NewRow): boolean {
    const it = { do: "new" as const, ...this.of(id), type, values, body, at };
    const was = { ...(tried ? { tried } : {}), ...(sent ? { sent } : {}) };
    return this.change({ do: "out", ...this.of(id) }, { ...it, ...was });
  }
  /** He lets go of it, or it is where it was meant to be. */
  forget = (id: string) => this.change({ do: "out", ...this.of(id) });
  /** Changes of the server's log that this device made, for its deletions. */
  own(id: string, own: readonly number[]) {
    if (own.length && this.gone(id)) this.change({ do: "own", ...this.of(id), own: [...own] });
  }
  /** What was on its way to the server for `id` has its answer, or none. */
  async settled(id: string) {
    await this.going.get(id)?.catch(() => undefined);
  }

  // ---------------------------------------------------------------- sent
  /** One at a time each: asked for while it goes, it is that same one. */
  private async one<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const before = this.going.get(id);
    if (before) return before as Promise<T>;
    const p = fn().finally(() => this.going.delete(id));
    this.going.set(id, p);
    return p;
  }
  /**
   * A row made here to the server, as many times as it changes meanwhile. The answer is the row as the server has it, or
   * null when it is in the trash there. Refused, it is thrown and the entry stays as it was.
   */
  send(id: string): Promise<DataRow | null> {
    return this.one(id, async () => {
      const its = this.of(id);
      for (;;) {
        this.change({ do: "try", ...this.of(id) });
        const e = this.row(id);
        if (!e) return null;
        const a = await this.o.make(e);
        this.change({ do: "made", ...its, at: e.at });
        // Answered with another account in: it is on the server, and nothing of it is this one's.
        if (its.by !== this.o.user()) return null;
        const more = !!this.row(id);
        await this.o.made(e, a, more);
        if (!more) return a.row;
      }
    });
  }
  /** Asked before anything of these goes: what a server that does not know them would do with them cannot be undone. */
  private async phase<E extends MadeEntry>(
    needs: string,
    waits: () => E[],
    send: (e: E) => Promise<unknown>,
  ): Promise<SentHow> {
    this.read();
    if (!waits().length) return "done";
    return this.o.alone(async () => {
      try {
        if (!(await this.o.can()).includes(needs)) return "old";
      } catch {
        return "out";
      }
      const tried = new Set<string>();
      for (;;) {
        this.read();
        const e = waits().find((x) => !tried.has(x.id));
        if (!e) return "done";
        tried.add(e.id);
        try {
          await send(e);
        } catch (no) {
          const later = this.o.later(no);
          if (later === "out") return "out";
          if (later) continue;
          const why = this.o.refused(no);
          if (why.code === "taken" && e.kind === "new-row") this.renamed(e.id);
          else this.change({ do: "why", ...this.of(e.id), why });
        }
      }
    });
  }
  /**
   * Its id is of something else there (DT-47): the same row, as it is by now, with another, which goes in this same
   * sending; and the rows made here that name it name that one.
   */
  private renamed(id: string) {
    this.read();
    const e = this.row(id);
    if (!e) return;
    const { type, values, body, at } = e;
    const now = newId("e");
    const others = madeFirst(this.list).rows.flatMap((x): MadeOp[] => {
      const its = Object.entries(x.values).filter(([, v]) => names(v, new Set([id])));
      if (x.id === id || !its.length) return [];
      const named = Object.fromEntries(its.map(([f, v]) => [f, renamedIn(v, id, now)]));
      return [{ do: "edit", ...this.of(x.id), values: named, at: Date.now() }];
    });
    const again = { do: "new" as const, ...this.of(now), type, values, body, at };
    this.change({ do: "out", ...this.of(id) }, again, ...others);
    this.o.renamed(type, id, now);
  }
  /** What stopped it is not there any more: it goes again. */
  retry(id: string) {
    if (this.row(id)) this.edit(id, {});
  }
  /** Those made here, in the order they were. One the server refused waits for him (DT-49). */
  sendRows = () =>
    this.phase(
      "id",
      () => madeFirst(this.list).rows.filter((e) => !e.why),
      (e) => this.send(e.id),
    );
  /** Those deleted here, after everything else; `ready`: nothing written in it is still on its way. */
  sendDrops = (ready: (id: string) => boolean) =>
    this.phase(
      "seen",
      () => madeFirst(this.list).drops.filter((e) => !e.why && ready(e.id)),
      (e) =>
        this.one(e.id, async () => {
          const its = this.of(e.id);
          this.change({ do: "try", ...its });
          // Made here: what was written in it since it went is in the trash with it. Refused, there is nothing to add.
          const { row } = this.gone(e.id) ?? {};
          const a =
            row &&
            (await this.o.make(row).catch((no) => {
              if (this.o.later(no)) throw no;
              return this.o.refused(no).code;
            }));
          const now = this.gone(e.id);
          if (!now) return;
          // It never got there, and what has its id is something else.
          if (a === "taken") return void this.change({ do: "out", ...this.of(e.id) });
          const { asked, back } = await this.o.drop(now);
          if (its.by !== this.o.user()) return void this.change({ do: "out", ...its });
          // The row stays, and not all that was written in it went in: said as of any other.
          if (asked && row && a && typeof a === "object" && (a.text || a.not.length))
            await this.o.made(row, a, false);
          this.change({ do: "out", ...this.of(e.id) });
          this.o.dropped(now, { asked, back });
        }),
    );
  /** Whether a value names a row that the server does not have yet: what is written with it waits for that one. */
  namesOne(values: Record<string, DataValue>): boolean {
    const ids = new Set(this.list.filter((e) => e.kind === "new-row" && !e.why).map((e) => e.id));
    return ids.size > 0 && Object.values(values).some((v) => names(v, ids));
  }
}
