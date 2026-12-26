import type { DatabaseSync } from "node:sqlite";
import type { Label, Value } from "@boni/entities";
import { StoreError } from "./errors.ts";
import type { History } from "./history.ts";
import type { OpMeta, StoredEntity } from "./store.ts";
import { splices } from "./textDiff.ts";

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
/** Whether something the actor put in a text is still in it after these changes, the oldest first: each of its letters. */
function remains(line: readonly { mine: boolean; was: Value; now: Value }[]): boolean {
  let text = line[0]?.was ?? "";
  // One mark for each letter of the text: whether the actor put it.
  let marks = typeof text === "string" ? "0".repeat(text.length) : "";
  for (const x of line) {
    const [from, to] = [text, x.now].map((v) => (typeof v === "string" ? v : "")) as [
      string,
      string,
    ];
    let next = "";
    let at = 0;
    for (const [cut, gone, came] of splices(from, to)) {
      next += marks.slice(at, cut) + (x.mine ? "1" : "0").repeat(came.length);
      at = cut + gone.length;
    }
    marks = next + marks.slice(at);
    text = to;
  }
  return [...marks].some((m, i) => m === "1" && (text as string).charAt(i).trim() !== "");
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
  asColumnsAre: (
    seq: number,
    type: string,
    values: Record<string, Value>,
    lost?: Set<string>,
  ) => Record<string, Value>;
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
  /** The columns, and the collections whole (no `field`), that taking back a collection's change would stop showing. */
  hides: (seq: number) => { type: string; field?: string }[];
  /** The records of a collection, those in the trash too: one can come back. */
  records: (type: string) => StoredEntity[];
  /** Whether a field is a text, where what two write can both stay. */
  isText: (type: string, field: string) => boolean;
}): UndoBy {
  const { db, history } = o;
  const automation = db.prepare("SELECT automation FROM automation_runs WHERE id = ?");
  /** Who made an operation of the history, as `WHO` names it: what an automation's run wrote is the automation's. */
  const whoDid = (row: Readonly<Record<string, unknown>>): string | null => {
    const its = row.run ? automation.get(row.run as string)?.automation : null;
    return its ? `automation:${its}` : ((row.by as string | null) ?? null);
  };

  /**
   * What another put where a collection's change let him, a column's values or a new collection's records, and is there
   * or would be once the actor's own is taken back: taking the change back too would take it out of his sight.
   */
  function inTheWay(seq: number, mine: ReadonlySet<number>): Omit<Kept, "target"> | null {
    for (const { type, field } of o.hides(seq))
      for (const { entity: e } of o.records(type)) {
        const theirs = history
          .read("WHERE target = ? AND seq > ? AND undoes IS NULL ORDER BY seq DESC", [e.id, seq])
          .filter(({ row }) => !mine.has(Number(row.seq)) && o.active(Number(row.seq)));
        for (const { row, content } of theirs) {
          const by = whoDid(row);
          if (field === undefined) return { field: null, by };
          const [was, now] = [content.before, content.after].map((x) => {
            const state = (x ?? {}) as State;
            return (state.entity ?? state).values;
          });
          if (!now || !Object.hasOwn(now, field) || same(was?.[field], now[field])) continue;
          if ((now[field] ?? null) !== null) return { field, by };
          break;
        }
      }
    return null;
  }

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
          by: whoDid(row),
          mine: set.has(Number(row.seq)),
          before,
          now,
          fields,
          moved: before.type !== undefined,
        };
      });
    // Its making, its going to the trash or another collection: the record's own, not a field's.
    const wholes = line.filter((x) => x.kind !== "update" || x.moved);
    const whole = wholes.at(-1);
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
    // Its goings to the trash and back since another's last: where the first of them found it is where it returns.
    const goings = wholes.slice(wholes.findLastIndex((x) => !x.mine) + 1);
    const trashed = goings[0]?.kind === "restore";
    const moves = goings.length > 0 && trashed !== (cur.entity.deleted !== undefined);
    // Brought back from the trash by the actor and changed by another after: it stays out of it.
    const lives = moves && trashed && lastOther && lastOther.seq > (goings[0]?.seq ?? 0);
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
      const lost = new Set<string>();
      const had =
        field === BODY
          ? (from.before.body ?? null)
          : (o.asColumnsAre(
              from.seq,
              cur.entity.type,
              { [field]: from.before.values?.[field] ?? null },
              lost,
            )[field] ?? null);
      // Its collection went inside another whose column has not what it said.
      if (lost.size) {
        kept.push({ target, field, by: wrote.at(-1)?.by ?? null });
        continue;
      }
      // Moved by another to a collection without that column, or where it is of another kind.
      if (movedBy && field !== BODY && !o.fits(cur.entity.type, field, had)) {
        kept.push({ target, field, by: movedBy.by });
        continue;
      }
      for (const s of tail) gone.add(s);
      // Words it wrote in a text before another did, which that one kept.
      const upTo = wrote.length - tail.length;
      const under = wrote.slice(0, upTo).map((x) => {
        const [was, now] = [x.before, x.now].map(
          (v) => (field === BODY ? v.body : v.values?.[field]) ?? null,
        );
        return { mine: x.mine, was: was ?? null, now: now ?? null };
      });
      if ((field === BODY || o.isText(cur.entity.type, field)) && remains(under))
        kept.push({ target, field, by: wrote[upTo - 1]?.by ?? null });
      if (same(had, now)) continue;
      if (field === BODY) state.body = had as string | null;
      else state.values[field] = had;
      state.labels[field] = from.before.labels?.[field] ?? null;
    }
    if (state.body !== undefined || Object.keys(state.values).length) o.update(target, state, meta);
    if (!lives) {
      if (moves) o.trash(target, meta, trashed);
      for (const x of goings) gone.add(x.seq);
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
    // With what it undid and brought back itself, which goes with its bringing back.
    const touched = new Set(left.map((x) => x.target));
    const all = ops.filter((x) => touched.has(x.target));
    const counted = new Set(left.map((x) => x.seq));
    const byTarget = grouped(all, (x) => x.target);
    const mine = new Set(all.map((x) => x.seq));
    const seqs = JSON.stringify([...mine]);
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
    for (const x of all) {
      if (mixed.has(x.target) || stays.has(x.target)) continue;
      const tip = o.inPlace(x.seq);
      if (tip === null) continue;
      const his = x.kind === "schema" ? inTheWay(tip, mine) : null;
      if (his) {
        // Its earlier changes there are tried too: the store refuses what is under this one, and that is said.
        const told = (k: Kept) => k.target === x.target && k.field === his.field;
        if (!out.kept.some(told)) out.kept.push({ target: x.target, ...his });
        continue;
      }
      try {
        o.undoOne(tip, meta);
        if (counted.has(x.seq)) out.changes++;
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
