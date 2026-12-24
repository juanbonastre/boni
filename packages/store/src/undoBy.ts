import type { DatabaseSync } from "node:sqlite";
import type { Label, Value } from "@boni/entities";
import { StoreError } from "./errors.ts";
import type { History } from "./history.ts";
import type { OpMeta, StoredEntity } from "./store.ts";

/**
 * «Deshacer lo que hizo este asistente desde ayer» (docs/datos.md DT-17): everything one actor changed since a moment,
 * taken back. A record nobody else touched since goes back operation by operation, as a run's Undo; in one others
 * changed too, each field goes back to what it held before that actor, except those another wrote after, which stay
 * and are told. It is all one run, so it can be taken back itself.
 */

/** Who made changes since a moment, to choose whose to take back. */
export interface ActorSince {
  /** `mcp:<device>`, `agent`, `user:<device>`, `automation:<id>`, `extension:<id>/<function>`, `import`… */
  who: string;
  changes: number;
  records: number;
  last: number;
}
/** What was not taken back, and who changed it after (null: its own Undo does not reach it). */
export interface Kept {
  target: string;
  /** The field, `$body`; null: the whole record, or a collection's own change. */
  field: string | null;
  by: string | null;
}
export interface UndoneBy {
  /** Operations of the actor whose effect is gone, whole or in some field. */
  changes: number;
  /** The records it changed. */
  records: string[];
  kept: Kept[];
  /** The actor's runs with nothing left of them: what they changed beside the log can go too. */
  runs: string[];
}

export interface UndoBy {
  actorsSince(at: number): ActorSince[];
  /**
   * Takes back what `who` changed at `at` or after, in the run of `meta`. `dry`: says what it would do and writes
   * nothing. More operations than `UNDO_BY_MAX` are refused (StoreError "too-big"): a later moment is asked for.
   */
  undoBy(who: string, at: number, meta: OpMeta, o?: { dry?: boolean }): UndoneBy;
}

/** Operations one call takes back at most: it holds the store while it writes (measured in undoBy.test.ts). */
export const UNDO_BY_MAX = 2000;

const BODY = "$body";
/** Who made an operation: an automation by its id, whatever device its run was for; the rest as the audit names it. */
const WHO = `CASE WHEN r.automation IS NOT NULL THEN 'automation:' || r.automation
  ELSE coalesce(o.by, CASE o.actor WHEN 'user' THEN 'user:' || coalesce(o.device, '?') ELSE o.actor END) END`;
const FROM = `FROM ops o INDEXED BY ops_at LEFT JOIN automation_runs r ON r.id = o.run`;

interface Op {
  seq: number;
  kind: string;
  target: string;
  run: string | null;
  undoes: number | null;
}
interface State {
  values?: Record<string, Value>;
  labels?: Record<string, Label | null>;
  body?: string | null;
  type?: string;
  entity?: { values?: Record<string, Value>; body?: string };
}
/** Thrown to leave a dry run's writes undone. */
class Dry extends Error {
  readonly out: UndoneBy;
  constructor(out: UndoneBy) {
    super("dry");
    this.out = out;
  }
}
function grouped<K, V>(list: readonly V[], key: (v: V) => K): Map<K, V[]> {
  const out = new Map<K, V[]>();
  for (const v of list) {
    const had = out.get(key(v));
    if (had) had.push(v);
    else out.set(key(v), [v]);
  }
  return out;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function openUndoBy(o: {
  db: DatabaseSync;
  history: Pick<History, "read">;
  tx: <T>(fn: () => T) => T;
  /** Whether a transaction is open already: a dry run needs its own, to leave nothing. */
  busy: () => boolean;
  readEntity: (id: string, body?: boolean) => StoredEntity | null;
  active: (seq: number) => boolean;
  inPlace: (seq: number) => number | null;
  onPurged: (seq: number) => boolean;
  undoOne: (seq: number, meta: OpMeta) => number;
  /** Values of before operation `seq` as the columns are now. */
  asColumnsAre: (seq: number, type: string, values: Record<string, Value>) => Record<string, Value>;
  /** Whether a collection has that column and it takes that value. */
  fits: (type: string, field: string, value: Value) => boolean;
  update: (
    id: string,
    state: {
      values: Record<string, Value>;
      labels: Record<string, Label | null>;
      body?: string | null;
    },
    meta: OpMeta,
  ) => unknown;
  trash: (id: string, meta: OpMeta, deleted: boolean) => unknown;
}): UndoBy {
  const { db, history } = o;

  /** Whether an operation after `seq` on that record, still in effect, is not one of these. */
  const others = db.prepare(
    `SELECT o.seq FROM ops o WHERE o.target = ? AND o.seq > ? AND o.undoes IS NULL
       AND o.seq NOT IN (SELECT value FROM json_each(?)) ORDER BY o.seq`,
  );

  const earlier = db.prepare(
    "SELECT seq FROM ops WHERE run = ? AND at < ? AND undoes IS NULL AND kind <> 'purge'",
  );

  /** A record others changed too: each field on its own. */
  function byField(target: string, ops: readonly Op[], meta: OpMeta, kept: Kept[]): number {
    const cur = o.readEntity(target);
    if (!cur) return 0;
    const set = new Set(ops.map((x) => x.seq));
    const first = Math.min(...set);
    // What is in effect since the actor's first change: what was undone, and its undo, say nothing.
    const line = history
      .read("WHERE target = ? AND seq >= ? AND undoes IS NULL ORDER BY seq", [target, first])
      .filter(({ row }) => o.active(Number(row.seq)))
      .map(({ row, content }) => {
        const before = (content.before ?? {}) as State;
        const after = (content.after ?? {}) as State;
        const now = after.entity ?? after;
        const fields = new Set(
          Object.keys(now.values ?? {}).filter((f) => !same(before.values?.[f], now.values?.[f])),
        );
        if (now.body !== undefined && !same(before.body, now.body)) fields.add(BODY);
        return {
          seq: Number(row.seq),
          kind: row.kind as string,
          by: (row.by as string | null) ?? null,
          mine: set.has(Number(row.seq)),
          before,
          fields,
          moved: before.type !== undefined,
        };
      });
    // Its making, its going to the trash or another collection: the record's own, not a field's.
    const whole = line.findLast((x) => x.kind !== "update" || x.moved);
    const made = line.find((x) => x.mine && x.kind === "create");
    const lastOther = line.findLast((x) => !x.mine);
    if (made || line.some((x) => x.mine && x.moved)) {
      kept.push({ target, field: null, by: lastOther?.by ?? null });
      return 0;
    }
    if (whole && !whole.mine && cur.entity.deleted !== undefined) {
      kept.push({ target, field: null, by: whole.by });
      return 0;
    }
    // Brought back from the trash by the actor and changed by another after: it stays out of it.
    const lives = whole?.mine && whole.kind === "restore" && lastOther && lastOther.seq > whole.seq;
    if (lives) kept.push({ target, field: null, by: lastOther.by });
    const movedBy = line.findLast((x) => x.moved);
    const gone = new Set<number>();
    const state: Parameters<typeof o.update>[1] = { values: {}, labels: {} };
    for (const field of new Set(line.flatMap((x) => (x.mine ? [...x.fields] : [])))) {
      const wrote = line.filter((x) => x.fields.has(field));
      // From the end back while they are the actor's: what the first of them found is what goes back.
      let from: (typeof wrote)[number] | null = null;
      const tail: number[] = [];
      for (const x of wrote.toReversed()) {
        if (!x.mine) break;
        from = x;
        tail.push(x.seq);
      }
      const now = field === BODY ? cur.entity.body : cur.entity.values[field];
      if (!from) {
        const last = wrote.at(-1);
        const his = wrote.find((x) => x.mine);
        const had = field === BODY ? his?.before.body : his?.before.values?.[field];
        if (!same(had, now)) kept.push({ target, field, by: last?.by ?? null });
        continue;
      }
      const had =
        field === BODY
          ? (from.before.body ?? null)
          : (o.asColumnsAre(from.seq, cur.entity.type, {
              [field]: from.before.values?.[field] ?? null,
            })[field] ?? null);
      // Moved by another to a collection without that column, or where it is of another kind.
      if (movedBy && field !== BODY && !o.fits(cur.entity.type, field, had)) {
        kept.push({ target, field, by: movedBy.by });
        continue;
      }
      for (const s of tail) gone.add(s);
      if (same(had, now)) continue;
      if (field === BODY) state.body = had as string | null;
      else state.values[field] = had;
      state.labels[field] = from.before.labels?.[field] ?? null;
    }
    if (state.body !== undefined || Object.keys(state.values).length) o.update(target, state, meta);
    if (whole?.mine && !lives && (whole.kind === "delete" || whole.kind === "restore")) {
      const trashed = o.readEntity(target, false)?.entity.deleted !== undefined;
      if (trashed === (whole.kind === "delete")) o.trash(target, meta, !trashed);
      gone.add(whole.seq);
    }
    return gone.size;
  }

  function takeBack(who: string, at: number, meta: OpMeta): UndoneBy {
    const ops = (
      db
        .prepare(
          `SELECT o.seq, o.kind, o.target, o.run, o.undoes ${FROM}
           WHERE o.at >= ? AND o.kind <> 'purge' AND ${WHO} = ? ORDER BY o.seq DESC LIMIT ?`,
        )
        .all(at, who, UNDO_BY_MAX + 1) as unknown as Op[]
    ).filter((x) => !o.onPurged(x.seq));
    if (ops.length > UNDO_BY_MAX)
      throw new StoreError("too-big", `more than ${UNDO_BY_MAX} changes to take back`);
    const left = ops.filter((x) => o.inPlace(x.seq) !== null);
    const out: UndoneBy = { changes: 0, records: [], kept: [], runs: [] };
    const byTarget = grouped(left, (x) => x.target);
    const seqs = JSON.stringify(left.map((x) => x.seq));
    // The runs that did something before then, which stays: they are not undone whole.
    const older = new Set(
      [...new Set(left.map((x) => x.run))].filter(
        (run) =>
          run !== null &&
          (earlier.all(run, at) as { seq: number }[]).some((x) => o.active(Number(x.seq))),
      ),
    );
    // The records others changed too go apart; the rest, all together, newest first, as a run's Undo.
    const mixed = new Set(
      [...byTarget].flatMap(([target, list]) =>
        list[0]?.kind !== "schema" &&
        (others.all(target, (list.at(-1) as Op).seq, seqs) as { seq: number }[]).some((x) =>
          o.active(Number(x.seq)),
        )
          ? [target]
          : [],
      ),
    );
    const records = new Set<string>();
    const stays = new Set<string>();
    for (const x of left) {
      if (mixed.has(x.target) || stays.has(x.target)) continue;
      const tip = o.inPlace(x.seq);
      if (tip === null) continue;
      try {
        o.undoOne(tip, meta);
        out.changes++;
        if (x.kind !== "schema") records.add(x.target);
      } catch (e) {
        if (!(e instanceof StoreError)) throw e;
        // A collection's own change others built on; what a record's needs is gone. The rest goes on.
        stays.add(x.target);
        out.kept.push({ target: x.target, field: null, by: null });
      }
    }
    for (const target of mixed) {
      const n = byField(target, byTarget.get(target) as Op[], meta, out.kept);
      out.changes += n;
      if (n) records.add(target);
    }
    out.records = [...records];
    const partly = new Set(out.kept.map((k) => k.target));
    const runs = grouped(left, (x) => x.run);
    out.runs = [...runs].flatMap(([run, list]) =>
      run !== null && !older.has(run) && list.every((x) => !partly.has(x.target)) ? [run] : [],
    );
    return out;
  }

  return {
    actorsSince(at) {
      return (
        db
          .prepare(
            `SELECT ${WHO} AS who, count(*) AS changes, count(DISTINCT o.target) AS records, max(o.at) AS last ${FROM}
             WHERE o.at >= ? AND o.kind <> 'purge' GROUP BY 1 ORDER BY last DESC`,
          )
          .all(at) as unknown as ActorSince[]
      ).map((r) => ({
        who: r.who,
        changes: Number(r.changes),
        records: Number(r.records),
        last: Number(r.last),
      }));
    },
    undoBy(who, at, meta, opts = {}) {
      if (!opts.dry) return o.tx(() => takeBack(who, at, meta));
      if (o.busy()) throw new StoreError("invalid", "a dry run needs its own transaction");
      try {
        return o.tx(() => {
          throw new Dry(takeBack(who, at, meta));
        });
      } catch (e) {
        if (e instanceof Dry) return e.out;
        throw e;
      }
    },
  };
}
