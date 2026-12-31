import type { DatabaseSync } from "node:sqlite";
import {
  type Entity,
  type FieldDef,
  join,
  type Label,
  type SchemaOp,
  type TypeDef,
  type Value,
} from "@boni/entities";
import { byOf } from "./audit.ts";
import { StoreError } from "./errors.ts";
import type { History } from "./history.ts";
import type { OpMeta, StoredEntity, Writes } from "./store.ts";
import { type Splice, splices } from "./textDiff.ts";

/**
 * Several who write the same record (docs/datos.md §4.4, DT-15 and DT-16). A write says what its writer had read, by
 * the record's version or by the number of the last operation seen; what changed since is compared field by field:
 * two different fields both go in, a person's value stays over that of what is no person, and what did not go in, or
 * was written over, is given back for the inbox to offer it. The order is the store's own, never a clock's.
 */

/** What its writer had read: that version of the record, or everything up to that operation. */
export type Read = { version: number } | { seq: number };

/** Who wrote a field, and in which operation. */
export interface Writer {
  seq: number;
  at: number;
  actor: string;
  device: string | null;
  run: string | null;
  by: string;
  /** A person's own hand: not an assistant's, an automation's, a connector's nor Boni's. */
  person: boolean;
}

/** One who wrote a field, and the value it had until then. */
export interface Wrote {
  by: Writer;
  was: Value;
}

/** One who wrote a field, over what, and what it put there. */
export interface Put extends Wrote {
  now: Value;
}

/** What a record was made with. */
export interface MadeWith {
  type: string;
  values: Record<string, Value>;
  body: string | null;
}

/** A field two wrote, a person and what is no person: the person's value stands, the other waits to be offered. */
export interface Clash {
  field: string;
  /** What it held when this write's author read it. */
  was: Value;
  /** The person's value: the one the record holds. */
  kept: Value;
  /** The other's, which it does not hold, with where it came from. */
  left: Value;
  label: Label;
  /** Whether the value left out is the one being written now (else it is the one that was there). */
  mine: boolean;
  /** Who wrote the field since: the person when the value left out is this write's, else who wrote what was there. */
  other: Writer;
}

export interface Merged {
  stored: StoredEntity;
  clashes: Clash[];
  /** The texts that hold both changes: what is stored is neither writer's own. */
  joined: string[];
  /** The fields this write says as they were read and others changed since: they hold the others' value. */
  asRead: string[];
  /** The fields others wrote since that reading, written here or not: this writer has not seen what they hold. */
  unseen: string[];
}

export interface MergeOptions {
  strict?: boolean;
  /** What this writer wrote itself, beside its own run's (an assistant whose every call is a run of its own). */
  own?: (w: Writer, field: string) => boolean;
}

export interface Merger {
  /**
   * `update` of a record that may have changed since `read`: what others wrote since in other fields stays. A field
   * both wrote is settled as DT-16 says; between two that are no person's, or with `strict`, the write is refused
   * whole (StoreError "conflict"), as it is when the record moved to the trash or to another collection, or a column
   * it writes changed.
   */
  merge(id: string, writes: Writes, meta: OpMeta, read: Read, o?: MergeOptions): Merged;
  /** The fields others wrote since that reading, but for what is this writer's own (`MergeOptions.own`). */
  unseen(id: string, read: Read, own: (w: Writer) => boolean): string[];
  /** Who wrote a field since it held a value its writer knows, the last first: everyone, when it never did. */
  writersSince(id: string, field: string, known: (v: Value) => boolean): Writer[];
  /** The same, with what each one put there and over what. */
  putSince(id: string, field: string, known: (v: Value) => boolean): Put[];
  /** Who changed a record after that operation, whatever they changed (deleted, moved, brought back), the last first. */
  changedAfter(id: string, seq: number): (Writer & { kind: string })[];
  /** What a record was made with; null when its history does not say (never made, or deleted for good). */
  madeWith(id: string): MadeWith | null;
  /**
   * Who wrote each field since everything up to `seq` was, and over what, the last first: what it held then is what the
   * last of the list found. A field not changed since is left out.
   */
  heldAt(id: string, seq: number): Record<string, Wrote[]>;
}

const BODY = "$body";
/** The device's name of what the server writes on its own for a person's calendar (a series' next days). */
export const SERVER_DEVICE = "server";
/** The records of Boni's own that a person writes through its code (pages.ts, memories.ts, ownViews.ts). */
export const PAGED: ReadonlySet<string> = new Set(["page", "memory", "view"]);

/** Whether an operation was made by a person's hand: in no run, by a person's device or by who he shares it with. */
export function byHand(
  o: { actor: string; device: string | null; run: string | null; by: string | null },
  type?: string,
): boolean {
  if (o.run !== null || o.device === SERVER_DEVICE) return false;
  if (o.actor === "user") return o.by === null || /^(user|account):/.test(o.by);
  return (
    o.actor === "system" &&
    (o.by ?? "system") === "system" &&
    o.device !== null &&
    PAGED.has(type ?? "")
  );
}

const json = (v: unknown) => JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => json(a) === json(b);

/**
 * Two changes of one text, both in it; null when they touch, at a single place even: a clash. A piece never cuts a
 * word (textDiff.ts), so what comes out is made of whole pieces of each.
 */
export function mergeText(was: string, one: string, other: string): string | null {
  const a = splices(was, one);
  const b = splices(was, other);
  const out: Splice[] = [];
  const end = (s: Splice) => s[0] + s[1].length;
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    const x = a[i];
    const y = b[j];
    if (x && y) {
      if (same(x, y)) {
        out.push(x);
        i++;
        j++;
        continue;
      }
      if (x[0] <= end(y) && y[0] <= end(x)) return null;
    }
    if (x && (!y || x[0] < y[0])) {
      out.push(x);
      i++;
    } else {
      out.push(y as Splice);
      j++;
    }
  }
  let text = "";
  let at = 0;
  for (const [from, gone, came] of out) {
    text += was.slice(at, from) + came;
    at = from + gone.length;
  }
  return text + was.slice(at);
}

/**
 * A text with what others wrote in it since it was read (`list`, the last first) and what this writer says now, which
 * takes the place of what it wrote there itself; null when they touch.
 */
function together(
  list: readonly Wrote[],
  now: Value,
  mine: Value,
  own: (x: Wrote) => boolean,
): string | null {
  const read = list.at(-1)?.was ?? null;
  if (![read, now, mine].every((v) => typeof v === "string")) return null;
  // Without its own changes, the last first: each is taken out of what came after it.
  let theirs: string | null = now as string;
  list.forEach((x, i) => {
    const after = i === 0 ? now : (list[i - 1]?.was ?? null);
    if (theirs === null || !own(x)) return;
    theirs =
      typeof x.was === "string" && typeof after === "string"
        ? mergeText(after, x.was, theirs)
        : null;
  });
  if (theirs !== null) return mergeText(read as string, theirs, mine as string);
  const then = list.findLast((x) => !own(x))?.was;
  return typeof then === "string" ? mergeText(then, now as string, mine as string) : null;
}

interface Said {
  values?: Record<string, Value>;
  body?: string | null;
  type?: string;
  version?: number;
  entity?: Entity;
}

export function openMerger(o: {
  db: DatabaseSync;
  history: Pick<History, "read">;
  tx: <T>(fn: () => T) => T;
  readEntity: (id: string, body?: boolean) => StoredEntity | null;
  /** The collection's definition and those it is in. */
  chain: (type: string) => TypeDef[];
  prepare: (
    def: TypeDef,
    writes: Writes,
    meta: OpMeta,
    had: Readonly<Record<string, Value>>,
  ) => { values: Record<string, Value>; body?: string | null | undefined };
  update: (id: string, writes: Writes, meta: OpMeta) => StoredEntity;
  /** The columns of a collection now, if it is there. */
  columns: (type: string) => readonly FieldDef[] | undefined;
}): Merger {
  const { db, history } = o;

  const writerOf = (row: Record<string, unknown>, type: string | undefined): Writer => {
    const actor = row.actor as string;
    const device = (row.device as string | null) ?? null;
    const run = (row.run as string | null) ?? null;
    const by = (row.by as string | null) ?? byOf(actor, device);
    return {
      seq: Number(row.seq),
      at: Number(row.at),
      actor,
      device,
      run,
      by,
      person: byHand({ actor, device, run, by }, type),
    };
  };

  /** A record's changes, newest first, a few at a time: most writes come one or two changes late. */
  function* changesOf(id: string) {
    let before = Number.MAX_SAFE_INTEGER;
    for (let n = 2; ; n = Math.min(n * 2, 64)) {
      const page = history.read(
        "WHERE target = ? AND seq < ? AND kind <> 'purge' ORDER BY seq DESC LIMIT ?",
        [id, before, n],
      );
      yield* page;
      if (page.length < n) return;
      before = Number(page.at(-1)?.row.seq);
    }
  }

  /** The fields one change wrote another value in, each with the one of before and the new one. */
  function wrote(content: {
    before: unknown;
    after: unknown;
  }): [field: string, was: Value, now: Value][] {
    const before = (content.before ?? {}) as Said;
    const after = (content.after ?? {}) as Said;
    const now = after.entity ?? after;
    const out: [string, Value, Value][] = [];
    for (const [f, v] of Object.entries(now.values ?? {})) {
      const was = before.values?.[f] ?? null;
      if (!same(was, v)) out.push([f, was, v ?? null]);
    }
    if (now.body !== undefined && !same(before.body, now.body))
      out.push([BODY, before.body ?? null, now.body ?? null]);
    return out;
  }

  /** What changed in a record since it was read: who wrote each field since, over what, the last first. */
  function since(id: string, type: string, read: Read) {
    const writers = new Map<string, Wrote[]>();
    let moved = false;
    let seq = 0;
    for (const { row, content } of changesOf(id)) {
      const after = content.after as Said | null;
      const version = after?.version ?? after?.entity?.version;
      const seen =
        "seq" in read
          ? Number(row.seq) <= read.seq
          : version !== undefined && version <= read.version;
      if (seen) {
        seq = Number(row.seq);
        break;
      }
      if (row.kind !== "update" || (content.before as Said | null)?.type !== undefined)
        moved = true;
      for (const [f, was] of wrote(content))
        writers.set(f, [...(writers.get(f) ?? []), { by: writerOf(row, type), was }]);
    }
    return { writers, moved, seq };
  }

  /**
   * Whether one of these fields' columns changed kind, or lost or renamed an option, after `seq`, also for being another
   * mother's column since its collection was moved: what was read is of another. An option more changes nothing of what
   * was read (a write may bring its own).
   */
  function columnChanged(defs: readonly TypeDef[], seq: number, fields: readonly string[]) {
    // Each one's undo says how the column was.
    const ops = db.prepare(
      "SELECT before ->> '$.op' AS op FROM ops WHERE target = ? AND kind = 'schema' AND seq > ?",
    );
    const is = (id: string) => defs[0]?.fields.find((f) => f.id === id);
    const others = (id: string, options: FieldDef["options"] = []) =>
      options.some((x) => is(id)?.options?.find((y) => y.id === x.id)?.name !== x.name);
    return defs.some((d) =>
      (ops.all(d.id, seq) as { op: string }[]).some((r) => {
        const op = JSON.parse(r.op) as SchemaOp;
        if (op.op === "change_field_type" || op.op === "set_field_id")
          return fields.includes(op.field);
        if (op.op === "set_parent") {
          const mother = op.parent === null ? [] : (o.columns(op.parent) ?? []);
          return fields.some((id) => {
            const was = op.own?.find((f) => f.id === id) ?? mother.find((f) => f.id === id);
            return was && (was.type !== is(id)?.type || others(id, was.options));
          });
        }
        return op.op === "set_options" && fields.includes(op.field) && others(op.field, op.options);
      }),
    );
  }

  function putSince(id: string, field: string, known: (v: Value) => boolean): Put[] {
    const type = o.readEntity(id, false)?.entity.type;
    const out: Put[] = [];
    for (const { row, content } of changesOf(id)) {
      const change = wrote(content).find(([f]) => f === field);
      if (!change) continue;
      const [, was, now] = change;
      if (known(now)) break;
      out.push({ by: writerOf(row, type), was, now });
      if (known(was)) break;
    }
    return out;
  }

  const refused = (id: string, why: string) =>
    new StoreError("conflict", `"${id}" changed since it was read: ${why}`, id);

  return {
    merge: (id, writes, meta, read, opts = {}) =>
      o.tx(() => {
        const cur = o.readEntity(id);
        if (!cur) throw new StoreError("not-found", `no entity "${id}"`);
        const all = () => ({
          stored: o.update(id, writes, meta),
          clashes: [],
          joined: [],
          asRead: [],
          unseen: [],
        });
        const e = cur.entity;
        if ("version" in read && read.version === e.version) return all();
        if (e.deleted !== undefined) throw refused(id, "it is in the trash");
        if ("version" in read && read.version > e.version) throw refused(id, "no such version yet");
        const { writers, moved, seq } = since(id, e.type, read);
        if (moved) throw refused(id, "it was moved, deleted or restored");
        const defs = o.chain(e.type);
        const def = defs[0] as TypeDef;
        if (columnChanged(defs, seq, Object.keys(writes))) throw refused(id, "a column changed");
        const said = o.prepare(def, writes, meta, e.values);
        const by = meta.by ?? byOf(meta.actor, meta.device);
        const person = byHand(
          { actor: meta.actor, device: meta.device ?? null, run: meta.run ?? null, by },
          e.type,
        );
        const go: Writes = {};
        const clashes: Clash[] = [];
        const joined: string[] = [];
        const asRead: string[] = [];
        const ownIn = (f: string) => (x: { by: Writer }) =>
          (meta.run !== undefined && x.by.run === meta.run) || !!opts.own?.(x.by, f);
        for (const [f, w] of Object.entries(writes)) {
          const own = ownIn(f);
          const text = f === BODY || def.fields.find((x) => x.id === f)?.type === "longtext";
          const list = writers.get(f) ?? [];
          // What others wrote that this writer has not seen. Its own later value settled what was under it; a text may
          // still hold their words, joined with its own.
          const until = text ? -1 : list.findIndex(own);
          const others = until < 0 ? list.filter((x) => !own(x)) : list.slice(0, until);
          const now = f === BODY ? (e.body ?? null) : (e.values[f] ?? null);
          const mine = (f === BODY ? said.body : said.values[f]) ?? null;
          const again = list.some(own);
          // What it held before the first of them: what was read, or what this writer wrote on it since.
          const then = others.at(-1)?.was ?? null;
          if (!others.length || same(then, now)) {
            go[f] = w;
            continue;
          }
          // In a text every writer's words may be there; any other value is the last one's.
          const held = text ? others : others.slice(0, 1);
          const other = held.find((x) => x.by.person !== person)?.by;
          // Both wrote the same, or this one says only what it read: what is there stays. Who wrote there since and says
          // again what it had is taking back or repeating its own.
          if (same(mine, now)) continue;
          if (same(mine, then) && !again) {
            asRead.push(f);
            continue;
          }
          if (opts.strict) throw refused(id, `another wrote ${f}`);
          const both = text ? together(list, now, mine, own) : null;
          if (both !== null) {
            if (both === now) continue;
            const had = cur.labels[f];
            go[f] = { value: both, label: had ? join(had, w.label) : w.label };
            joined.push(f);
            continue;
          }
          if (!person && !other) throw refused(id, `another wrote ${f}`);
          // Between two persons the last one is right; the other's stays in the history.
          if (person) go[f] = w;
          if (!other) continue;
          clashes.push({
            field: f,
            was: then,
            kept: person ? mine : now,
            left: person ? now : mine,
            label: person ? (cur.labels[f] ?? w.label) : w.label,
            mine: !person,
            other,
          });
        }
        return {
          stored: Object.keys(go).length ? o.update(id, go, meta) : cur,
          clashes,
          joined,
          asRead,
          unseen: [...writers].filter(([f, l]) => l.some((x) => !ownIn(f)(x))).map(([f]) => f),
        };
      }),
    unseen(id, read, own) {
      const type = o.readEntity(id, false)?.entity.type;
      if (type === undefined) return [];
      return [...since(id, type, read).writers]
        .filter(([, l]) => l.some((x) => !own(x.by)))
        .map(([f]) => f);
    },
    writersSince: (id, field, known) => putSince(id, field, known).map((x) => x.by),
    putSince,
    changedAfter(id, seq) {
      const type = o.readEntity(id, false)?.entity.type;
      const rows = db
        .prepare(
          "SELECT seq, at, actor, device, run, by, kind FROM ops WHERE target = ? AND seq > ? ORDER BY seq DESC",
        )
        .all(id, seq) as Record<string, unknown>[];
      return rows.map((r) => ({ ...writerOf(r, type), kind: String(r.kind) }));
    },
    madeWith(id) {
      const [made] = history.read("WHERE target = ? AND kind = 'create' ORDER BY seq LIMIT 1", [
        id,
      ]);
      const e = (made?.content.after as Said | null)?.entity;
      return e ? { type: e.type, values: e.values, body: e.body ?? null } : null;
    },
    heldAt(id, seq) {
      const type = o.readEntity(id, false)?.entity.type ?? "";
      return Object.fromEntries(since(id, type, { seq }).writers);
    },
  };
}
