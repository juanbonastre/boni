import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { Label, Value } from "@boni/entities";
import { opHashInput } from "./audit.ts";
import { StoreError } from "./errors.ts";
import { forwards, type Splice, splices } from "./textDiff.ts";

/**
 * A store's history as facts (docs/datos.md §4.3, DT-08 to DT-14; §6.2). What is now stays whole in `entities`; what
 * happened is a header per write and a fact per field that changed:
 *
 * - `ops`, the header: its number, when, who, run, device, what it was and what it undoes. Before D2 it also held every
 *   value of before and after, twice (`before`, `after`): the form of before, which this empties. A collection's own
 *   changes (`schema`) and the notes of what was deleted for good (`purge`), few and small, stay whole in it.
 * - `changes`: one row beside each header, with the record's version, its label, whether it was deleted for good since
 *   (`gone`), and a chain of its own over the header and the digest of its facts (`verify`).
 * - `facts`: record, field, change, kind, label, value. The value of before is the field's fact of before. A field
 *   written with what it had leaves none. A long text is its splices (textDiff.ts) and, every so many, whole; both
 *   start with the first 16 digits of the sha256 of the text they give. `$body` is the text, `$type` the collection.
 * - `facts_base`: what a field held just before a change, when no earlier fact says it (a record from before the log).
 * - `fact_labels`: each label once. `prov`: each field's last fact, with its label's number; `field_prov`, what
 *   everything reads, is a view of it once the form of before is gone.
 *
 * The move of a store that has the form of before, kept in `history_store` and made a step at a time (A-47):
 * `ops` → `converting` (each change's facts, then each compared with what the change said and chained) → `checking`
 * (both forms are written from here on; each record remade from its facts and compared with what it is) → `both` (the
 * facts are read; the form of before stays whole, for as long as the server says) → `emptying` (each change compared once more
 * and only then emptied) → `compact` (the next start packs the file) → `facts`. A store made now starts at the end.
 */

export type HistoryPhase =
  | "ops"
  | "converting"
  | "checking"
  | "both"
  | "emptying"
  | "compact"
  | "facts";
/**
 * `facts`: the move goes on and the facts are read. `ops`: the way back (DT-13): what is still whole in the form of
 * before is read from it and nothing moves; once emptied there is nothing to go back to but the copy of before.
 */
export type HistoryMode = "facts" | "ops";

/** How long one step holds the loop (A-47): one change of a very long text may take a little more. */
export const HISTORY_STEP_MS = 25;
/** A text at least this long is kept as splices; a shorter one, whole in its fact. */
const LONG = 256;
/**
 * A text's facts between two whole ones, at most (DT-09): reading one applies this many splices. Mercurial measured the
 * same trade for its chains: a few percent more space for a bounded read.
 */
const MAX_CHAIN = 24;

/** How many changes that do not say what they said are kept by number. */
const BADS = 50;

const VALUE = 1;
const WHOLE = 2;
const SPLICES = 3;
/** Only its label changed. */
const SAME = 4;
/** A collection's change left a value there that only a later change, or the record, says (while converting). */
const PENDING = 9;
/** What a record was found to hold that its history does not say (`VALUE` and `WHOLE`, not part of any change). */
const FOUND = 10;

const isText = (kind: number) => kind === WHOLE || kind === SPLICES || kind === WHOLE + FOUND;
const isValue = (kind: number) => kind === VALUE || kind === VALUE + FOUND;

export interface HistoryProgress {
  phase: HistoryPhase;
  mode: HistoryMode;
  /** The last change of the log, and up to which it is facts, is compared and is emptied. */
  last: number;
  converted: number;
  checked: number;
  emptied: number;
  /** Since when both forms are kept (epoch ms). */
  since: number | null;
  /** Records whose facts did not give what they are: what they held was added as found (§6.2, step 3). */
  found: number;
  /** Changes whose facts do not say what the form of before does, or records not remade: the move waits (`why`). */
  bad: string[];
  /** It found something of that and does not go on by itself; `begin` looks again. */
  stopped: boolean;
}

export interface HistoryStore {
  readonly mode: HistoryMode;
  phase(): HistoryPhase;
  status(): HistoryProgress;
  /** Step 1 is done (the copy of before, made by the server): the move may start, or go on after it stopped. */
  begin(): void;
  /** One step of the phase the move is in, some milliseconds long. */
  step(ms?: number): HistoryProgress;
  /**
   * How long both forms have been kept, in ms: each look adds what passed since the last one, `most` at most, so a clock
   * that was wrong for a while never makes it days (0 while they are not both kept).
   */
  keptBoth(now: number, most: number): number;
  /** The form of before may go: its copy is made. */
  beginEmptying(): void;
  /** How many there are, how many are a text whole, and the bytes of the facts. */
  counts(): { changes: number; facts: number; whole: number; bytes: number };
  /** A record made again from its facts alone (DT-10); null when they say nothing of it. */
  remade(id: string): Remade | null;
  /** Every record, in the trash too, made again and compared with what it is: how many, and those that differ. */
  compare(): { records: number; different: string[] };
}

export interface Remade {
  type: string;
  values: Record<string, Value>;
  body: string | null;
  /** Null when its history does not say. */
  trashed: boolean | null;
}

type Raw = Record<string, unknown>;
/** What a change said, in the shape the log has always given it (`LogRow`). */
export interface Content {
  before: Raw | null;
  after: Raw | null;
  label: Label | null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const print = (text: string) => sha(text).slice(0, 16);
/** What an update says of before and after, and a creation of its record. */
const STATE_KEYS = ["values", "labels", "body", "type", "version"];
const ENTITY_KEYS = ["id", "type", "values", "body", "created", "updated", "version"];
const parse = (x: unknown) => (typeof x === "string" ? JSON.parse(x) : null);
/** A value as a fact keeps it: null when there is none. */
const json = (v: unknown): string | null =>
  v === null || v === undefined ? null : JSON.stringify(v);
/**
 * Half of a character (an emoji cut in two): SQLite keeps U+FFFD for it in a text, so a record's own text (`$body`) is
 * that from the start, and a value with one stays as JSON, where it is escaped.
 */
const HALF = /\p{Surrogate}/gu;
const halved = (s: string) => s.search(HALF) >= 0;
const asKept = (body: string | null | undefined) =>
  typeof body === "string" ? body.replace(HALF, "\ufffd") : body;
const BODY = "$body";
const TYPE = "$type";
/** The changes whose values are facts; the others stay in `ops`. */
const ofRecord = (kind: string) => kind !== "schema" && kind !== "purge";

/** Its tables (a migration; it may run again over itself). A store with no change yet starts with facts alone. */
export function historyMigration(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS history_store (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS changes (
      seq INTEGER PRIMARY KEY, version INTEGER, label INTEGER, gone INTEGER NOT NULL DEFAULT 0, digest TEXT, hash TEXT
    );
    CREATE TABLE IF NOT EXISTS facts (
      record TEXT NOT NULL, field TEXT NOT NULL, change INTEGER NOT NULL, kind INTEGER NOT NULL, label INTEGER,
      value TEXT, PRIMARY KEY (record, field, change)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS facts_change ON facts(change);
    CREATE INDEX IF NOT EXISTS facts_pending ON facts(record, field, change) WHERE kind = ${PENDING};
    CREATE TABLE IF NOT EXISTS facts_base (
      record TEXT NOT NULL, field TEXT NOT NULL, change INTEGER NOT NULL, label INTEGER, value TEXT,
      PRIMARY KEY (record, field, change)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS fact_labels (id INTEGER PRIMARY KEY, label TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS prov (
      entity TEXT NOT NULL, field TEXT NOT NULL, change INTEGER NOT NULL, label INTEGER NOT NULL,
      PRIMARY KEY (entity, field)
    ) WITHOUT ROWID;`);
  if (db.prepare("SELECT 1 FROM history_store WHERE k = 'phase'").get()) return;
  const empty = !db.prepare("SELECT 1 FROM ops LIMIT 1").get();
  db.prepare("INSERT INTO history_store (k, v) VALUES ('phase', ?)").run(empty ? "facts" : "ops");
  if (empty) labelsAsView(db);
}

/** `field_prov` as a view of each field's last fact (DT-11): the same columns for whoever reads it. */
function labelsAsView(db: DatabaseSync): void {
  db.exec(`DROP TABLE field_prov;
    CREATE VIEW field_prov AS SELECT p.entity AS entity, p.field AS field, l.label AS label, p.change AS op
      FROM prov p JOIN fact_labels l ON l.id = p.label;
    INSERT OR REPLACE INTO history_store (k, v) VALUES ('view', '1');`);
}

/** What the store's own code uses besides `HistoryStore`. */
export interface History extends HistoryStore {
  /** Another connection wrote: what a server from before the facts left is converted first. Inside a transaction. */
  catchUp(): void;
  /** Whether a change's values are still written in `ops` (the form of before). */
  keepsOps(): boolean;
  /**
   * The facts of change `seq` (its header is in `ops`, chained), from what it says of before and after; `now`: the
   * values a collection's change left in its records, by record. Nothing while the form of before is the only one.
   */
  write(
    seq: number,
    before: unknown,
    after: unknown,
    label: Label | null,
    now?: Record<string, Record<string, Value>>,
  ): void;
  /** A field's label as it is now, from change `seq`. */
  label(id: string, field: string, label: Label | null, seq: number): void;
  /** The changes a `WHERE` of `ops` gives, each with what it said. */
  read(where: string, args?: (string | number)[]): { row: Raw; content: Content }[];
  /** The fields a change wrote, by id, whether its text, and whether it moved the record to another collection. */
  fieldsOf(row: Raw): { fields: string[]; body: boolean; moved: boolean };
  /** SQL: whether what the change `o` said was deleted for good since (D-73). */
  readonly goneSql: string;
  /** Everything the facts say of these records goes (D-73): the digests of the collections' changes it was taken from. */
  purge(ids: readonly string[]): Record<string, string>;
  /** A record's labels as they are now go (with the record). */
  unlabel(id: string): void;
  /** What holds every value and text the changes since that instant say, before and after, one string at a time. */
  saidSince(at: number): Iterable<string>;
  /** Whether the chain of the changes holds: null, or the first that does not. */
  broken(purged: ReadonlyMap<string, number>, left: ReadonlyMap<string, string>): string | null;
  /** The last change this move emptied: those before it have a hash of what `ops` no longer says. */
  emptiedUpTo(): number;
  /** The first change emptied whose own hash did not hold before (0: none). */
  unsound(): number;
}

interface FactRow {
  record: string;
  field: string;
  change: number;
  kind: number;
  label: number | null;
  value: string | null;
}
/** A fact with what its field held before, where no earlier fact says it (`facts_base`). */
interface BasedFact extends FactRow {
  based: 0 | 1;
  baseLabel: number | null;
  baseValue: string | null;
}

export function openHistory(
  db: DatabaseSync,
  o: {
    now: () => number;
    tx: <T>(fn: () => T) => T;
    mode?: HistoryMode;
    readOnly?: boolean;
  },
): History {
  const mode = o.mode ?? "facts";
  const q = <T>(sql: string) => {
    const s = db.prepare(sql);
    return {
      get: (...a: (string | number | null)[]) => s.get(...a) as T | undefined,
      all: (...a: (string | number | null)[]) => s.all(...a) as T[],
      run: (...a: (string | number | null)[]) => s.run(...a),
    };
  };
  const keyOf = q<{ v: string }>("SELECT v FROM history_store WHERE k = ?");
  const setKey = q(
    "INSERT INTO history_store (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
  );
  const num = (k: string) => Number(keyOf.get(k)?.v ?? 0);
  const phase = () => (keyOf.get("phase")?.v ?? "ops") as HistoryPhase;
  const setPhase = (p: HistoryPhase) => void setKey.run("phase", p);
  const lastOp = q<{ n: number }>("SELECT coalesce(max(seq), 0) AS n FROM ops");
  const lastChange = q<{ n: number }>("SELECT coalesce(max(seq), 0) AS n FROM changes");
  const chainEnd = q<{ seq: number; hash: string }>(
    "SELECT seq, hash FROM changes WHERE hash IS NOT NULL ORDER BY seq DESC LIMIT 1",
  );
  const behind = () => Number(lastOp.get()?.n) > Number(lastChange.get()?.n);

  // A new store whose owner wants the form of before starts with it; one an older server wrote in since, or
  // while this one is open, goes back to converting what came (its changes are whole in `ops`).
  const catchUp = () => {
    const p = phase();
    if (p !== "ops" && p !== "converting" && behind()) setPhase("converting");
  };
  if (!o.readOnly) {
    if (mode === "ops" && phase() === "facts" && !Number(lastOp.get()?.n))
      o.tx(() => {
        db.exec(`DROP VIEW field_prov;
          CREATE TABLE field_prov (
            entity TEXT NOT NULL, field TEXT NOT NULL, label TEXT NOT NULL, op INTEGER NOT NULL,
            PRIMARY KEY (entity, field)
          );`);
        setKey.run("view", "0");
        setPhase("ops");
      });
    else if (behind()) o.tx(catchUp);
  }

  /**
   * Whether `field_prov` is the view already: asked each time, since another connection may have ended the emptying
   * and a transaction that ended it may have been taken back.
   */
  const isView = () => num("view") === 1;

  /** Whether both forms, or only the facts, are written. */
  const writes = (p: HistoryPhase) => p !== "ops" && p !== "converting";
  const emptied = (p: HistoryPhase) => p === "emptying" || p === "compact" || p === "facts";
  /** Whether the log is read from the facts, or from `ops` where it is whole. */
  const reads = (p: HistoryPhase) => emptied(p) || (p === "both" && mode === "facts");

  // ------------------------------------------------------------ labels

  const labelId = q<{ id: number }>("SELECT id FROM fact_labels WHERE label = ?");
  const labelText = q<{ label: string }>("SELECT label FROM fact_labels WHERE id = ?");
  const addLabel = q("INSERT INTO fact_labels (label) VALUES (?)");
  const numbered = (text: string | null): number | null =>
    text === null ? null : Number(labelId.get(text)?.id ?? addLabel.run(text).lastInsertRowid);
  const labelAt = (id: number | null): string | null =>
    id === null ? null : (labelText.get(id)?.label ?? null);

  // ------------------------------------------------------------ reading a field

  const factAt = q<FactRow>(
    "SELECT * FROM facts WHERE record = ? AND field = ? AND change <= ? ORDER BY change DESC",
  );
  const factsUntil = db.prepare(
    "SELECT * FROM facts WHERE record = ? AND field = ? AND change <= ? ORDER BY change DESC",
  );
  const broke = (r: FactRow, why: string) =>
    new StoreError("broken", `the history of "${r.record}" (${r.field}, ${r.change}) ${why}`);

  /**
   * Reads fields as they were, keeping each field's last text read, so a record's history read in order applies each
   * splice once. One per read: what it keeps is never looked at again.
   */
  function reader() {
    const seen = new Map<string, { change: number; text: string }>();
    /** What a field held once change `seq` was done (undefined: no fact says); `last`: its last fact by then, if read. */
    const at = (
      record: string,
      field: string,
      seq: number,
      last = factAt.get(record, field, seq),
    ): Value | undefined => {
      // Nearly always a value as it is, in one search.
      if (!last) return undefined;
      if (isValue(last.kind)) return parse(last.value) as Value;
      const key = `${record}\n${field}`;
      const known = seen.get(key);
      const chain: FactRow[] = [];
      let text: string | null = null;
      for (const r of factsUntil.iterate(record, field, seq) as Iterable<FactRow>) {
        if (r.kind === SAME) continue;
        if (r.kind === PENDING) throw broke(r, "waits for its value");
        if (isValue(r.kind)) {
          if (chain.length) throw broke(r, "has a change of a text it does not hold");
          return parse(r.value) as Value;
        }
        if (known && known.change === r.change) text = known.text;
        else if (r.kind !== SPLICES) {
          text = (r.value as string).slice(16);
          if (print(text) !== (r.value as string).slice(0, 16)) throw broke(r, "does not check");
          if (seen.size > 200) seen.clear();
          seen.set(key, { change: r.change, text });
        } else {
          chain.push(r);
          continue;
        }
        break;
      }
      if (text === null) {
        if (chain[0]) throw broke(chain[0], "has no whole text to start from");
        return undefined;
      }
      const [end] = chain;
      if (!end) return text;
      for (const r of chain.reverse()) {
        text = forwards(text, JSON.parse((r.value as string).slice(16)) as Splice[]);
        if (text === null) throw broke(r, "does not apply");
      }
      if (print(text) !== (end.value as string).slice(0, 16)) throw broke(end, "does not check");
      if (seen.size > 200) seen.clear();
      seen.set(key, { change: end.change, text });
      return text;
    };
    /** What it held just before that change, and its label. */
    const before = (r: BasedFact): { value: Value; label: string | null } => {
      if (r.based) return { value: parse(r.baseValue) as Value, label: labelAt(r.baseLabel) };
      const prev = factAt.get(r.record, r.field, r.change - 1);
      if (!prev) return { value: null, label: null };
      return {
        value: at(r.record, r.field, r.change - 1, prev) ?? null,
        label: labelAt(prev.label),
      };
    };
    return { at, before };
  }
  type Reader = ReturnType<typeof reader>;

  // ------------------------------------------------------------ writing a field

  /** A field's last value as told by its fact: enough to know whether it is the one said (its text's print). */
  const lastOf = q<{ change: number; kind: number; value: string | null }>(
    `SELECT change, kind, CASE WHEN kind IN (${WHOLE}, ${SPLICES}, ${WHOLE + FOUND}) THEN substr(value, 1, 16) ELSE value END AS value
     FROM facts WHERE record = ? AND field = ? AND change < ? AND kind <> ${SAME} ORDER BY change DESC LIMIT 1`,
  );
  const lastLabel = q<{ label: number | null }>(
    "SELECT label FROM facts WHERE record = ? AND field = ? AND change < ? ORDER BY change DESC LIMIT 1",
  );
  const chainOf = q<{ kind: number; n: number }>(
    `SELECT kind, octet_length(value) AS n FROM facts WHERE record = ? AND field = ? AND change < ? AND kind <> ${SAME}
     ORDER BY change DESC LIMIT ${MAX_CHAIN + 1}`,
  );
  const putFact = q(
    "INSERT INTO facts (record, field, change, kind, label, value) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const putBase = q(
    "INSERT INTO facts_base (record, field, change, label, value) VALUES (?, ?, ?, ?, ?)",
  );
  const settle = q(
    "UPDATE facts SET kind = ?, value = ? WHERE record = ? AND field = ? AND change = ?",
  );

  const whole = (v: Value | undefined): [kind: number, value: string | null] =>
    typeof v === "string" && v.length >= LONG && !halved(v)
      ? [WHOLE, print(v) + v]
      : [VALUE, json(v)];

  /** The new value of a field that held `was`: its splices when they are the shorter way and the chain is not long. */
  function encoded(record: string, field: string, seq: number, was: Value, now: Value) {
    const all = whole(now);
    if (all[0] !== WHOLE || typeof was !== "string") return all;
    let sum = 0;
    let n = 0;
    for (const r of chainOf.all(record, field, seq)) {
      if (!isText(r.kind)) return all;
      if (r.kind !== SPLICES) {
        const change = JSON.stringify(splices(was, now as string));
        return sum + change.length > (now as string).length
          ? all
          : ([SPLICES, print(now as string) + change] as typeof all);
      }
      sum += Number(r.n);
      if (++n >= MAX_CHAIN) return all;
    }
    return all;
  }

  interface Side {
    value: Value;
    /** Its label's text. */
    label: string | null;
  }
  const anyOf = q<{ change: number }>(
    "SELECT change FROM facts WHERE record = ? AND change < ? LIMIT 1",
  );
  /**
   * A field's fact in change `seq`; none when nothing changed. `now` null: a value to be told later. `first`: no fact
   * says anything of the record yet, so none is looked for.
   */
  function put(
    record: string,
    field: string,
    seq: number,
    was: Side,
    now: Side | null,
    first = false,
  ): void {
    let prev = first ? undefined : lastOf.get(record, field, seq);
    if (prev?.kind === PENDING) {
      const [kind, value] = whole(was.value);
      settle.run(kind, value, record, field, prev.change);
      prev = {
        change: prev.change,
        kind,
        value: kind === WHOLE ? (value?.slice(0, 16) ?? null) : value,
      };
    }
    const wasJson = json(was.value);
    if (now && wasJson === json(now.value) && was.label === now.label) return;
    // What its last fact says it held is what it held, or this change says it itself.
    const told = !prev
      ? wasJson === null
      : isText(prev.kind)
        ? typeof was.value === "string" && print(was.value) === prev.value
        : prev.value === wasJson;
    const lab = first ? null : labelAt(lastLabel.get(record, field, seq)?.label ?? null);
    const same = told && lab === was.label;
    if (!same) putBase.run(record, field, seq, numbered(was.label), wasJson);
    if (!now) {
      putFact.run(record, field, seq, PENDING, numbered(was.label), null);
      return;
    }
    const [kind, value] =
      told && wasJson === json(now.value)
        ? [SAME, null]
        : told
          ? encoded(record, field, seq, was.value, now.value)
          : whole(now.value);
    putFact.run(record, field, seq, kind, numbered(now.label), value);
  }

  const provLabel = q<{ label: string }>(
    "SELECT label FROM field_prov WHERE entity = ? AND field = ?",
  );
  type Fields = { values?: Record<string, Value>; labels?: Record<string, Label | null> };
  type State = Fields & { body?: string | null; type?: string; version?: number };
  /** Every fact of a change, from what it says; what a collection's change left is in `now`, or told later. */
  function facts(
    seq: number,
    kind: string,
    target: string,
    before: Raw | null,
    after: Raw | null,
    now?: Record<string, Record<string, Value>>,
  ): void {
    if (kind === "schema") {
      const had = (before as { values?: Record<string, Record<string, Value>> } | null)?.values;
      for (const [id, values] of Object.entries(had ?? {}))
        for (const [f, value] of Object.entries(values)) {
          // Its label is not changed by its column's change.
          const l =
            now === undefined
              ? labelAt(lastLabel.get(id, f, seq)?.label ?? null)
              : (provLabel.get(id, f)?.label ?? null);
          const left = now?.[id];
          put(id, f, seq, { value, label: l }, left ? { value: left[f] ?? null, label: l } : null);
        }
      return;
    }
    if (kind !== "create" && kind !== "update") return;
    const made = (after as { entity?: State } | null)?.entity;
    const was = (kind === "create" ? {} : (before ?? {})) as State;
    const is = (
      kind === "create" ? { ...made, labels: (after as Fields | null)?.labels } : (after ?? {})
    ) as State;
    const side = (s: State, f: string): Side => ({
      value: (f === BODY ? asKept(s.body) : s.values?.[f]) ?? null,
      label: json(s.labels?.[f]),
    });
    const first = kind === "create" && !anyOf.get(target, seq);
    if (is.type !== undefined)
      put(
        target,
        TYPE,
        seq,
        { value: was.type ?? null, label: null },
        { value: is.type, label: null },
        first,
      );
    const fields = new Set([...Object.keys(is.values ?? {}), ...Object.keys(is.labels ?? {})]);
    if (is.body !== undefined) fields.add(BODY);
    for (const f of fields) put(target, f, seq, side(was, f), side(is, f), first);
  }

  // ------------------------------------------------------------ the chain

  const factsOf = q<BasedFact>(
    `SELECT f.*, b.change IS NOT NULL AS based, b.label AS baseLabel, b.value AS baseValue FROM facts f
     LEFT JOIN facts_base b ON b.record = f.record AND b.field = f.field AND b.change = f.change
     WHERE f.change = ? ORDER BY f.record, f.field`,
  );
  const labelOf = q<{ label: string }>(
    "SELECT l.label FROM changes c JOIN fact_labels l ON l.id = c.label WHERE c.seq = ?",
  );
  /** A change's label and what its facts say, in one line each; what was only found is not part of any. */
  const digestOf = (seq: number): string =>
    sha(
      [
        labelOf.get(seq)?.label ?? "",
        ...factsOf
          .all(seq)
          .filter((r) => r.kind < FOUND)
          .map((r) => {
            return JSON.stringify([
              r.record,
              r.field,
              r.kind,
              labelAt(r.label),
              r.value,
              ...(r.based ? [labelAt(r.baseLabel), r.baseValue] : []),
            ]);
          }),
      ].join("\n"),
    );
  const header = q<Raw>(
    `SELECT o.seq, o.at, o.actor, o.device, o.run, o.by, o.action, o.kind, o.target, o.undoes, o.hash,
       c.version, c.gone, c.digest, c.hash AS chained FROM ops o JOIN changes c ON c.seq = o.seq WHERE o.seq = ?`,
  );
  const link = (prev: string, r: Raw, digest: string): string =>
    sha(
      `${prev}\n${JSON.stringify([
        r.seq,
        r.at,
        r.actor,
        r.device,
        r.run,
        r.by,
        r.action,
        r.kind,
        r.target,
        r.undoes,
        r.hash,
        r.version,
        digest,
      ])}`,
    );
  const setLink = q("UPDATE changes SET digest = ?, hash = ? WHERE seq = ?");
  const linkBefore = q<{ hash: string }>(
    "SELECT hash FROM changes WHERE seq < ? ORDER BY seq DESC LIMIT 1",
  );
  /** What the facts of the collections' changes are since an earlier server's purge, by change (`convert`). */
  const leftOf = () => JSON.parse(keyOf.get("left")?.v ?? "{}") as Record<string, string>;
  const chain = (seq: number) => {
    const digest = digestOf(seq);
    setLink.run(digest, link(linkBefore.get(seq)?.hash ?? "", header.get(seq) as Raw, digest), seq);
  };
  /** The chain is made again from there, each change compared once more with what `ops` says of it (`convert`). */
  const chainAgain = q("UPDATE changes SET digest = NULL, hash = NULL WHERE seq >= ?");
  const addChange = q("INSERT INTO changes (seq, version, label, gone) VALUES (?, ?, ?, ?)");

  // ------------------------------------------------------------ reading a change

  const changeRow = q<{ version: number | null; label: number | null; gone: number }>(
    "SELECT version, label, gone FROM changes WHERE seq = ?",
  );
  const rawRow = q<Raw>("SELECT before, after, label FROM ops WHERE seq = ?");
  const wholeOf = (r: Raw): Content => ({
    before: parse(r.before),
    after: parse(r.after),
    label: parse(r.label),
  });
  /** Whether an earlier server deleted its record for good and the move has not got to that: it says nothing already. */
  const goesYet = q<{ seq: number }>(
    "SELECT seq FROM ops WHERE target = ? AND kind = 'purge' AND seq > ? AND seq > (SELECT coalesce(max(seq), 0) FROM changes)",
  );
  /** What a change of a record said, from its facts; null when they are not made yet. */
  function fromFacts(r: Raw, read: Reader): Content | null {
    const c = changeRow.get(r.seq as number);
    if (!c) return null;
    if (c.gone) return { before: null, after: null, label: null };
    const label = parse(labelAt(c.label)) as Label | null;
    const kind = r.kind as string;
    const version = c.version === null ? {} : { version: Number(c.version) };
    const earlier = c.version === null ? {} : { version: Number(c.version) - 1 };
    if (kind !== "create" && kind !== "update") return { before: earlier, after: version, label };
    const was: State = { values: {}, labels: {} };
    const is: State = { values: {}, labels: {} };
    for (const f of factsOf.all(r.seq as number)) {
      if (f.record !== r.target || f.kind >= FOUND) continue;
      const b = read.before(f);
      const value = f.kind === SAME ? b.value : (read.at(f.record, f.field, f.change, f) ?? null);
      if (f.field === TYPE) {
        is.type = value as string;
        if (b.value !== null) was.type = b.value as string;
        continue;
      }
      if (f.field === BODY) {
        is.body = value as string | null;
        was.body = b.value as string | null;
      } else {
        (is.values as Record<string, Value>)[f.field] = value;
        (was.values as Record<string, Value>)[f.field] = b.value;
      }
      (is.labels as Record<string, Label | null>)[f.field] = parse(labelAt(f.label));
      (was.labels as Record<string, Label | null>)[f.field] = parse(b.label);
    }
    if (kind === "update")
      return { before: { ...was, ...earlier } as Raw, after: { ...is, ...version } as Raw, label };
    const { labels, body, ...rest } = is;
    const entity = {
      id: r.target,
      type: rest.type,
      values: rest.values,
      created: r.at,
      updated: r.at,
      version: 1,
      ...(typeof body === "string" ? { body } : {}),
    };
    return { before: null, after: { entity, labels }, label };
  }
  const HEAD = "seq, at, actor, device, run, by, action, kind, target, undoes";
  /** A change's header, and what `ops` itself says of a collection's (never the long values of a record's: A-49). */
  const LEAN = `${HEAD}, CASE WHEN kind IN ('schema', 'purge') THEN before END AS before,
    CASE WHEN kind IN ('schema', 'purge') THEN after END AS after, CASE WHEN kind IN ('schema', 'purge') THEN label END AS label`;

  /**
   * All the facts of these records go, and what their changes said beside them (D-73). Gives the changes of their
   * collections that say something else since, with their digest now; one that did not hold before is left out, so it
   * goes on being found.
   */
  function forget(ids: readonly string[]): Record<string, string> {
    const touched = new Set<number>();
    const labels = new Set<number>();
    const mine = [
      "SELECT change, label FROM facts WHERE record = ?",
      "SELECT change, label FROM facts_base WHERE record = ?",
      "SELECT seq AS change, label FROM changes WHERE seq IN (SELECT seq FROM ops WHERE target = ? AND kind <> 'purge')",
    ].map((sql) => q<{ change: number; label: number | null }>(sql));
    const drop = [
      "UPDATE changes SET gone = 1, label = NULL WHERE seq IN (SELECT seq FROM ops WHERE target = ? AND kind <> 'purge')",
      "DELETE FROM facts WHERE record = ?",
      "DELETE FROM facts_base WHERE record = ?",
      "DELETE FROM prov WHERE entity = ?",
    ].map((sql) => q(sql));
    for (const id of ids)
      for (const m of mine)
        for (const f of m.all(id)) {
          touched.add(Number(f.change));
          if (f.label !== null) labels.add(Number(f.label));
        }
    let left: Record<string, string> | undefined;
    const held = [...touched].filter((n) => {
      const r = header.get(n);
      if (!r?.chained || ofRecord(r.kind as string)) return false;
      const now = digestOf(n);
      if (now === r.digest) return true;
      left ??= notesLeft();
      return left[n] === now || leftOf()[n] === now;
    });
    for (const id of ids) for (const d of drop) d.run(id);
    // A label nothing else has says where something that is gone came from.
    if (labels.size)
      db.prepare(
        `DELETE FROM fact_labels WHERE id IN (SELECT value FROM json_each(?))
           AND id NOT IN (SELECT label FROM facts WHERE label IS NOT NULL)
           AND id NOT IN (SELECT label FROM facts_base WHERE label IS NOT NULL)
           AND id NOT IN (SELECT label FROM changes WHERE label IS NOT NULL)
           AND id NOT IN (SELECT label FROM prov)`,
      ).run(JSON.stringify([...labels]));
    return Object.fromEntries(held.map((n) => [String(n), digestOf(n)]));
  }
  /** What the notes of «Borrar para siempre» say the collections' changes are since (`PurgeNote.facts`). */
  const notesLeft = (): Record<string, string> =>
    Object.assign(
      {},
      ...(
        db
          .prepare(
            "SELECT after FROM ops WHERE kind = 'purge' AND after LIKE '%\"facts\"%' ORDER BY seq",
          )
          .all() as { after: string }[]
      ).map((r) => (JSON.parse(r.after) as { facts?: Record<string, string> }).facts),
    );

  // ------------------------------------------------------------ the move

  const json2 = (v: unknown) => json(v) ?? "null";
  /** What a change's before or after says besides what its facts keep, by its key: it would go with the emptying. */
  function saysMore(kind: string, c: Content): string | undefined {
    const keys = (x: unknown, known: readonly string[]) =>
      Object.keys(x ?? {}).find((k) => !known.includes(k));
    if (kind === "create")
      return (
        keys(c.before, []) ??
        keys(c.after, ["entity", "labels"]) ??
        keys(c.after?.entity, ENTITY_KEYS)
      );
    const known = kind === "update" ? STATE_KEYS : ["version"];
    return keys(c.before, known) ?? keys(c.after, known);
  }
  /** Why the facts of a change do not say what `ops` says of it; null when they do (fields it did not change aside). */
  function differs(r: Raw, read: Reader): string | null {
    const c = changeRow.get(r.seq as number);
    if (!c) return "has no facts";
    if (r.before === null && r.after === null && r.label === null)
      return c.gone ? null : "is empty";
    if (labelAt(c.label) !== r.label) return "has another label";
    const version = r.kind === "create" ? 1 : ((parse(r.after) as State | null)?.version ?? null);
    if (c.version !== version) return "has another version";
    const raw = wholeOf(r);
    const more = saysMore(r.kind as string, raw);
    if (more) return `says something no fact keeps (${more})`;
    if (r.kind !== "create" && r.kind !== "update") return null;
    let got: Content | null;
    try {
      got = fromFacts(r, read);
    } catch (e) {
      if (e instanceof SyntaxError || e instanceof TypeError) return "cannot be read";
      return e instanceof Error ? e.message : String(e);
    }
    const flat = (x: Raw | null): State => {
      const s = (x ?? {}) as State & { entity?: State };
      return s.entity ? { ...s.entity, labels: s.labels } : s;
    };
    const [a, b, x, y] = [raw.before, raw.after, got?.before ?? null, got?.after ?? null].map(
      flat,
    ) as [State, State, State, State];
    // A record made with an empty text says only where that came from.
    const has = (s: State, f: string) =>
      (f === BODY && s.body !== undefined) || f in (s.values ?? {}) || f in (s.labels ?? {});
    const say = (s: State, f: string) =>
      `${json2(f === BODY ? asKept(s.body) : s.values?.[f])} ${json2(s.labels?.[f])}`;
    const keys = (s: State) => [...Object.keys(s.values ?? {}), ...Object.keys(s.labels ?? {})];
    for (const f of new Set([...keys(b), ...keys(y), BODY])) {
      if (!has(y, f)) {
        if (say(a, f) !== say(b, f)) return `says nothing of ${f}`;
      } else if (say(a, f) !== say(x, f) || say(b, f) !== say(y, f)) return `says another ${f}`;
    }
    if (json2(b.type) !== json2(y.type) || json2(a.type) !== json2(x.type))
      return "says another collection";
    return null;
  }
  /** The changes found not to say what they said: the first fifty, enough to know what they are. */
  type Bad = { seq: number; why: string };
  const bads = (): Bad[] => JSON.parse(keyOf.get("bad")?.v ?? "[]") as Bad[];
  const bad = (seq: number, why: string) => {
    const all = bads();
    if (all.length < BADS) setKey.run("bad", JSON.stringify([...all, { seq, why }]));
  };
  /** Nothing more moves until somebody looks; what `ops` still says is read from it (`read`). */
  const stop = () => {
    setKey.run("stopped", "1");
  };

  const nextOps = db.prepare("SELECT * FROM ops WHERE seq > ? ORDER BY seq LIMIT 200");
  const pending = q<FactRow>(`SELECT * FROM facts WHERE kind = ${PENDING} LIMIT 200`);
  const current = q<{ type: string; vals: string; body: string | null }>(
    "SELECT type, vals, body FROM entities WHERE id = ?",
  );
  /** The change being looked at, or (0) the record: what cannot be read is said by its number, or by its last change's. */
  let looking = 0;
  let record = "";
  const lastOpOf = q<{ n: number | null }>("SELECT max(seq) AS n FROM ops WHERE target = ?");
  /** Runs `each` over the changes after `from` until the time is up; whether none was left. */
  const over = (from: number, until: number, each: (r: Raw) => boolean | undefined): boolean => {
    let at = from;
    for (;;) {
      let n = 0;
      for (const r of nextOps.iterate(at) as Iterable<Raw>) {
        n++;
        at = r.seq as number;
        looking = at;
        if (each(r) === false) return false;
        if (performance.now() >= until) return false;
      }
      if (!n) return true;
    }
  };

  function convert(until: number): void {
    const done = over(Number(lastChange.get()?.n), until, (r) => {
      const seq = r.seq as number;
      const kind = r.kind as string;
      const c = wholeOf(r);
      const gone = ofRecord(kind) && r.before === null && r.after === null && r.label === null;
      addChange.run(
        seq,
        kind === "create" ? 1 : ((c.after as State | null)?.version ?? null),
        ofRecord(kind) ? numbered(r.label as string | null) : null,
        gone ? 1 : 0,
      );
      if (!gone) facts(seq, kind, r.target as string, c.before, c.after);
      // Deleted for good by an earlier server, which knows nothing of facts (D-73).
      if (kind === "purge") {
        const left = forget([r.target as string]);
        if (Object.keys(left).length) setKey.run("left", JSON.stringify({ ...leftOf(), ...left }));
      }
      return undefined;
    });
    if (!done) return;
    // Every change is here: what a column's change left where nothing changed since is what is there now.
    for (let some = pending.all(); some.length; some = pending.all()) {
      for (const f of some) {
        looking = 0;
        record = f.record;
        const e = current.get(record);
        const v = e ? ((JSON.parse(e.vals) as Record<string, Value>)[f.field] ?? null) : null;
        const [kind, value] = whole(v);
        settle.run(kind, value, f.record, f.field, f.change);
      }
      if (performance.now() >= until) return;
    }
    const read = reader();
    const chained = over(Number(chainEnd.get()?.seq ?? 0), until, (r) => {
      if (ofRecord(r.kind as string) && !(r.before === null && r.after === null)) {
        const why = differs(r, read);
        if (why) bad(r.seq as number, why);
      }
      chain(r.seq as number);
      return undefined;
    });
    // From here on both forms are written: nothing comes that is not facts too.
    if (chained) {
      setKey.run("cursor", "0");
      setPhase("checking");
    }
  }

  const nextRecords = db.prepare(
    "SELECT rowid AS n, id, type, vals, body, deleted FROM entities WHERE rowid > ? ORDER BY rowid LIMIT 200",
  );
  const labelsOf = q<{ field: string; label: string; op: number }>(
    "SELECT field, label, op FROM field_prov WHERE entity = ?",
  );
  const fieldsNamed = q<{ field: string; change: number }>(
    "SELECT field, max(change) AS change FROM facts WHERE record = ? GROUP BY field",
  );
  const putProv = q(
    `INSERT INTO prov (entity, field, change, label) VALUES (?, ?, ?, ?)
     ON CONFLICT(entity, field) DO UPDATE SET change = excluded.change, label = excluded.label`,
  );
  const dropLabels = q("DELETE FROM prov WHERE entity = ?");
  const taken = q<{ kind: number }>(
    "SELECT kind FROM facts WHERE record = ? AND field = ? AND change = ?",
  );
  /** A record as its facts say, compared with what it is; what they do not say is added as found. Whether they agree. */
  function check(e: Raw, read: Reader): boolean {
    const id = e.id as string;
    const values = JSON.parse(e.vals as string) as Record<string, Value>;
    const is = (f: string): Value =>
      f === BODY
        ? (e.body as string | null)
        : f === TYPE
          ? (e.type as string)
          : (values[f] ?? null);
    const last = new Map(fieldsNamed.all(id).map((r) => [r.field, Number(r.change)]));
    const view = isView();
    const labels = view ? [] : labelsOf.all(id);
    let ok = true;
    let found = false;
    for (const f of new Set([TYPE, BODY, ...Object.keys(values), ...last.keys()])) {
      let had: Value | undefined;
      try {
        had = read.at(id, f, Number.MAX_SAFE_INTEGER);
      } catch {
        had = undefined;
      }
      if (json(had) === json(is(f))) continue;
      found = true;
      // Before anything the history tells of that field; or, when it tells something else, as of the last change.
      const at = last.has(f) ? Number(lastOp.get()?.n) : 0;
      if (taken.get(id, f, at)) {
        ok = false;
        continue;
      }
      const [kind, value] = whole(is(f));
      const l = labels.find((x) => x.field === f)?.label ?? null;
      putFact.run(id, f, at, kind + FOUND, numbered(l), value);
      last.set(f, at);
    }
    if (found) setKey.run("found", String(num("found") + 1));
    // While it is a table it is what says each field's label: one an earlier server took away goes from here too.
    if (!view) dropLabels.run(id);
    for (const l of labels) {
      putProv.run(id, l.field, Number(l.op), numbered(l.label));
    }
    return ok;
  }
  function checking(until: number): void {
    const read = reader();
    let at = num("cursor");
    const from = at;
    let left = false;
    if (!at) setKey.run("wrong", "0");
    for (const e of nextRecords.iterate(from) as Iterable<Raw>) {
      at = Number(e.n);
      record = e.id as string;
      if (!check(e, read)) setKey.run("wrong", String(num("wrong") + 1));
      left = performance.now() >= until;
      if (left) break;
    }
    if (left || at !== from) {
      setKey.run("cursor", String(at));
      return;
    }
    setKey.run("cursor", "0");
    if (num("wrong") || bads().length) {
      stop();
      return;
    }
    const at0 = String(o.now());
    setKey.run("since", at0);
    setKey.run("looked", at0);
    setKey.run("kept", "0");
    setPhase("both");
  }

  const hashBefore = q<{ hash: string }>(
    "SELECT hash FROM ops WHERE seq < ? ORDER BY seq DESC LIMIT 1",
  );
  const emptyOp = q("UPDATE ops SET before = NULL, after = NULL, label = NULL WHERE seq = ?");
  const lessHistory = q("UPDATE storage_history SET bytes = bytes - ? WHERE target = ?");
  const counted = q<{ upto: number }>("SELECT upto FROM storage_sums WHERE part = 'ops'");
  function empty(until: number): void {
    const read = reader();
    const upto = Number(counted.get()?.upto ?? 0);
    const from = num("emptied");
    let at = from;
    const done = over(from, until, (r) => {
      const seq = r.seq as number;
      if (
        ofRecord(r.kind as string) &&
        !(r.before === null && r.after === null && r.label === null)
      ) {
        const why = differs(r, read);
        if (why) {
          if (!bads().some((b) => b.seq === seq)) bad(seq, why);
          stop();
          return false;
        }
        // A change its own hash did not hold for goes on being found by `verify`, which can no longer tell.
        if (!num("unsound") && r.hash !== sha(opHashInput(hashBefore.get(seq)?.hash ?? "", r)))
          setKey.run("unsound", String(seq));
        emptyOp.run(seq);
        // What the storage figures counted of it leaves its sum (A-28).
        if (seq <= upto)
          lessHistory.run(
            Buffer.byteLength((r.before as string | null) ?? "") +
              Buffer.byteLength((r.after as string | null) ?? ""),
            r.target as string,
          );
      }
      at = seq;
      return undefined;
    });
    if (at !== from) setKey.run("emptied", String(at));
    if (!done) return;
    if (!isView()) labelsAsView(db);
    setPhase("compact");
  }

  // ------------------------------------------------------------ the whole

  /** What a change touched, never what it left there (A-49). */
  const namesOf = q<{ record: string; field: string; kind: number }>(
    "SELECT record, field, kind FROM facts WHERE change = ? ORDER BY record, field",
  );
  const whatOf = q<{ kind: string; target: string }>("SELECT kind, target FROM ops WHERE seq = ?");
  const dropLabel = q("DELETE FROM prov WHERE entity = ? AND field = ?");
  /** `field_prov` while it is a table: a view takes none of these. */
  let oldLabels: { put: typeof dropLabel; drop: typeof dropLabel } | undefined;
  const old = () => {
    oldLabels ??= {
      put: q(
        `INSERT INTO field_prov (entity, field, label, op) VALUES (?, ?, ?, ?)
         ON CONFLICT(entity, field) DO UPDATE SET label = excluded.label, op = excluded.op`,
      ),
      drop: q("DELETE FROM field_prov WHERE entity = ? AND field = ?"),
    };
    return oldLabels;
  };

  const history: History = {
    mode,
    phase,
    catchUp,
    keepsOps: () => !emptied(phase()),
    status: () => ({
      phase: phase(),
      mode,
      last: Number(lastOp.get()?.n),
      converted: Number(lastChange.get()?.n),
      checked: num("cursor"),
      emptied: num("emptied"),
      since: keyOf.get("since") ? num("since") : null,
      found: num("found"),
      bad: [
        ...bads().map((b) => `change ${b.seq} ${b.why}`),
        ...(num("wrong") ? [`${num("wrong")} records not remade`] : []),
      ],
      stopped: num("stopped") === 1,
    }),
    begin: () =>
      o.tx(() => {
        if (mode !== "facts") return;
        if (phase() === "ops") setPhase("converting");
        if (!num("stopped")) return;
        // The changes are compared again from the first that did not agree, also when an earlier server wrote since (it
        // is converting again); the emptying goes on where it stopped, and compares it there.
        if (bads().length && (phase() === "checking" || phase() === "converting")) {
          chainAgain.run(Math.min(...bads().map((b) => b.seq)));
          setPhase("converting");
        }
        setKey.run("bad", "[]");
        setKey.run("stopped", "0");
      }),
    step(ms = HISTORY_STEP_MS) {
      if (mode !== "facts" || num("stopped")) return history.status();
      looking = 0;
      try {
        o.tx(() => {
          const until = performance.now() + ms;
          const p = phase();
          if (p === "converting") convert(until);
          else if (p === "checking") checking(until);
          else if (p === "emptying") empty(until);
        });
      } catch (e) {
        // What `ops` holds of that change, or its record, is no JSON, or none of ours: the same every time, so it is
        // said (never what it holds). Anything else (a full disk) is tried again.
        if (!(e instanceof SyntaxError || e instanceof TypeError)) throw e;
        o.tx(() => {
          if (looking) bad(looking, "cannot be read");
          else bad(Number(lastOpOf.get(record)?.n ?? 0), "left a record that cannot be read");
          stop();
        });
      }
      return history.status();
    },
    keptBoth: (now, most) =>
      o.tx(() => {
        if (mode !== "facts" || phase() !== "both") return 0;
        const kept = num("kept") + Math.min(Math.max(now - num("looked"), 0), most);
        setKey.run("kept", String(kept));
        setKey.run("looked", String(now));
        return kept;
      }),
    beginEmptying: () =>
      o.tx(() => {
        if (mode !== "facts" || phase() !== "both" || behind()) return;
        setKey.run("hollow", "1");
        setPhase("emptying");
      }),
    counts: () => {
      const r = db
        .prepare(
          `SELECT count(*) AS n, coalesce(sum(kind IN (${WHOLE}, ${WHOLE + FOUND})), 0) AS whole,
             coalesce(sum(coalesce(octet_length(value), 0) + octet_length(record) + octet_length(field)), 0) AS b FROM facts`,
        )
        .get() as { n: number; whole: number; b: number };
      const c = db.prepare("SELECT count(*) AS n FROM changes").get() as { n: number };
      return {
        changes: Number(c.n),
        facts: Number(r.n),
        whole: Number(r.whole),
        bytes: Number(r.b),
      };
    },
    remade(id) {
      const read = reader();
      const out: Remade = { type: "", values: {}, body: null, trashed: null };
      for (const { field } of fieldsNamed.all(id)) {
        const v = read.at(id, field, Number.MAX_SAFE_INTEGER) ?? null;
        if (field === TYPE) out.type = v as string;
        else if (field === BODY) out.body = v as string | null;
        else if (v !== null) out.values[field] = v;
      }
      if (!out.type) return null;
      const last = db
        .prepare(
          "SELECT kind FROM ops WHERE target = ? AND kind IN ('create', 'delete', 'restore') ORDER BY seq DESC LIMIT 1",
        )
        .get(id) as { kind: string } | undefined;
      out.trashed = last ? last.kind === "delete" : null;
      return out;
    },
    compare() {
      const different: string[] = [];
      let records = 0;
      const all = db.prepare("SELECT id, type, vals, body, deleted FROM entities");
      for (const e of all.iterate() as Iterable<Raw>) {
        records++;
        const values = Object.fromEntries(
          Object.entries(JSON.parse(e.vals as string)).filter(([, v]) => v !== null),
        );
        let r: Remade | null = null;
        try {
          r = history.remade(e.id as string);
        } catch {
          // Its facts do not hold: it is not remade.
        }
        const trashed = r?.trashed ?? e.deleted !== null;
        if (
          !isDeepStrictEqual(
            [r?.type, r?.values, r?.body, trashed],
            [e.type, values, e.body, e.deleted !== null],
          )
        )
          different.push(e.id as string);
      }
      return { records, different };
    },
    write(seq, before, after, label, now) {
      if (!writes(phase())) return;
      const { kind, target } = whatOf.get(seq) as { kind: string; target: string };
      addChange.run(
        seq,
        kind === "create" ? 1 : ((after as State | null)?.version ?? null),
        ofRecord(kind) ? numbered(json(label)) : null,
        0,
      );
      facts(seq, kind, target, before as Raw | null, after as Raw | null, now ?? {});
      chain(seq);
    },
    label(id, field, label, seq) {
      if (!isView()) {
        if (label === null) old().drop.run(id, field);
        else old().put.run(id, field, JSON.stringify(label), seq);
        if (!writes(phase())) return;
      }
      if (label === null) dropLabel.run(id, field);
      else putProv.run(id, field, seq, numbered(JSON.stringify(label)));
    },
    read(where, args = []) {
      // Until all of it is emptied, what `ops` still says is read from it: a change that does not agree is one of those.
      const p = phase();
      const lean = reads(p) && p !== "emptying";
      const read = reader();
      const said = (row: Raw): Content => {
        if (!ofRecord(row.kind as string)) return wholeOf(row);
        // What it does not say there is in the facts, whatever the move does now: it was emptied, or written after that.
        if (
          !lean &&
          (row.before !== null ||
            row.after !== null ||
            goesYet.get(row.target as string, row.seq as number))
        )
          return wholeOf(row);
        const kept = () => wholeOf(rawRow.get(row.seq as number) as Raw);
        try {
          return fromFacts(row, read) ?? kept();
        } catch (e) {
          // Its facts do not hold: what `ops` still says of it does.
          const content = kept();
          if (content.before === null && content.after === null) throw e;
          return content;
        }
      };
      // One change at a time, and a row goes on without its texts: a long note's whole log, as `ops` has it and as it
      // is given, did not fit twice in the server's memory (task 382).
      const out: { row: Raw; content: Content }[] = [];
      const rows = db.prepare(`SELECT ${lean ? LEAN : "*"} FROM ops ${where}`).iterate(...args);
      for (const whole of rows as Iterable<Raw>) {
        const { before: _before, after: _after, label: _label, ...row } = whole;
        out.push({ row, content: said(whole) });
      }
      return out;
    },
    fieldsOf(row) {
      const seq = row.seq as number;
      if (row.kind !== "create" && row.kind !== "update")
        return { fields: [], body: false, moved: false };
      const names = changeRow.get(seq)
        ? namesOf
            .all(seq)
            .flatMap((f) => (f.record === row.target && f.kind < FOUND ? f.field : []))
        : (() => {
            const after = (wholeOf(rawRow.get(seq) as Raw).after ?? {}) as State & {
              entity?: State;
            };
            const s = after.entity ?? after;
            return [
              ...Object.keys(s.values ?? {}),
              ...(s.body !== undefined ? [BODY] : []),
              ...(s.type !== undefined ? [TYPE] : []),
            ];
          })();
      return {
        fields: names.filter((f) => f !== BODY && f !== TYPE),
        body: names.includes(BODY),
        moved: row.kind === "update" && names.includes(TYPE),
      };
    },
    // A purge an earlier server made is not in `changes` yet: looked for only where `ops` says nothing, and only among
    // what came after the last one there.
    goneSql: `CASE WHEN o.kind IN ('schema', 'purge') OR o.before IS NOT NULL OR o.after IS NOT NULL THEN 0
      ELSE coalesce((SELECT c.gone OR EXISTS (SELECT 1 FROM ops p WHERE p.target = o.target AND p.kind = 'purge'
        AND p.seq > max(o.seq, (SELECT max(seq) FROM changes))) FROM changes c WHERE c.seq = o.seq), 1) END`,
    purge: forget,
    unlabel(id) {
      if (!isView()) db.prepare("DELETE FROM field_prov WHERE entity = ?").run(id);
    },
    *saidSince(at) {
      const { first } = db
        .prepare("SELECT coalesce(min(seq), 0) AS first FROM ops WHERE at >= ?")
        .get(at) as { first: number };
      if (!first) return;
      const strings = function* (sql: string): Iterable<string> {
        for (const r of db.prepare(sql).iterate(first) as Iterable<Record<string, unknown>>)
          for (const v of Object.values(r)) if (typeof v === "string") yield v;
      };
      yield* strings("SELECT before, after FROM ops WHERE seq >= ?");
      // Whole there until the emptying starts: from then on `ops` lacks some, also when the move goes back.
      if (!isView() && !num("hollow")) return;
      // A piece of a text never cuts a word (textDiff.ts), so what came and went is in the facts as they are; what
      // was there before the first of them is read once a field.
      yield* strings(
        `SELECT CASE WHEN kind IN (${WHOLE}, ${WHOLE + FOUND}) THEN substr(value, 17) ELSE value END FROM facts WHERE change >= ?`,
      );
      yield* strings("SELECT value FROM facts_base WHERE change >= ?");
      const read = reader();
      const touched = db.prepare(
        "SELECT record, field, min(change) AS n FROM facts WHERE change >= ? GROUP BY record, field",
      );
      for (const f of touched.iterate(first) as Iterable<{
        record: string;
        field: string;
        n: number;
      }>) {
        const was = json(read.at(f.record, f.field, f.n - 1));
        if (was) yield was;
      }
    },
    broken(purged, left) {
      const end = Number(chainEnd.get()?.seq ?? 0);
      const p = phase();
      if (p === "ops") return null;
      const since = leftOf();
      let prev = "";
      for (const { seq } of db
        .prepare("SELECT seq FROM ops WHERE seq <= ? ORDER BY seq")
        .iterate(writes(p) ? Number.MAX_SAFE_INTEGER : end) as Iterable<{ seq: number }>) {
        const r = header.get(seq);
        if (!r) return `ops:${seq}`;
        const now = digestOf(seq);
        // Deleted for good since: by an earlier server, its facts go when the move gets to that (`convert`).
        const by = ofRecord(r.kind as string) ? (purged.get(r.target as string) ?? 0) : 0;
        const gone = Number(seq) < by;
        const as =
          r.gone || (gone && by <= end)
            ? gone && r.gone && now === EMPTY
            : now === r.digest || left.get(String(seq)) === now || since[seq] === now;
        if (!as || r.chained !== link(prev, r, r.digest as string)) return `ops:${seq}`;
        prev = r.chained as string;
      }
      return null;
    },
    emptiedUpTo: () => num("emptied"),
    unsound: () => num("unsound"),
  };
  return history;
}
/** The digest of a change that says nothing any more. */
const EMPTY = sha("");

/** Whether a store waits to be packed after its history was emptied; `compactStore` says when it is done. */
export const historyWaits = (db: DatabaseSync): boolean => {
  const has = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'history_store'")
    .get();
  return (
    !!has &&
    (db.prepare("SELECT v FROM history_store WHERE k = 'phase'").get() as { v: string } | undefined)
      ?.v === "compact"
  );
};
