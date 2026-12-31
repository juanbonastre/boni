/**
 * One day of a repeated event changed or deleted in Boni, and which ones that is for: this one, this and the following,
 * or all (task 390, D-143). What each record is left with is worked out as in Boni Calendar (`changeRecords`), and it
 * is written in one go, by hand of whoever asked, so that one «Deshacer» takes all of it back.
 */
import {
  changeRecords,
  inColumns,
  isoToDay,
  MS_DAY,
  type Scope,
  type SeriesAsk,
  type SeriesRecord,
  todayIn,
} from "@boni/calendar";
import { newId } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { allRepeats, seriesRecords } from "./calendarStore.ts";
import {
  changedSince,
  copyRow,
  DataError,
  getRow,
  ROW_ID,
  RowChanged,
  removeRow,
  updateRow,
  userTypes,
  writesOf,
} from "./data.ts";

/** What the app asks. Each of `rows` with the day of it that was in sight, where one record is all of them. */
interface Ask {
  rows: { id: string; day?: string }[];
  scope: Scope;
  /** What was written in it, over what (`was`, as in `updateRow`); without `values`, they go to the trash. */
  values?: Record<string, unknown>;
  was?: unknown;
  /** Its name, for it to be done once however late or often it comes (D-119). */
  entry: string;
  /** The id of the record a day set apart, or what follows it, is made with. */
  make?: string;
}

/** As many rows as a table's selection may ask for at once. */
const MOST_ROWS = 5_000;
const SCOPES: readonly unknown[] = ["this", "following", "all"];
/** As long as the names of any other write (offlineWrites.ts). */
const NAMES_KEPT_MS = 90 * MS_DAY;

function askOf(body: Record<string, unknown>): Ask | null {
  const { rows, scope, values, was, entry, make } = body;
  if (!Array.isArray(rows) || !rows.length) return null;
  if (rows.length > MOST_ROWS) throw new DataError("too-many", { max: MOST_ROWS });
  const fine = rows.every(
    (r) => typeof r?.id === "string" && (r.day === undefined || isoToDay(r.day) !== null),
  );
  if (!fine || !SCOPES.includes(scope)) return null;
  if (typeof entry !== "string" || !entry || entry.length > 60) return null;
  if (make !== undefined && !(typeof make === "string" && ROW_ID.test(make))) return null;
  if (values !== undefined) {
    if (typeof values !== "object" || values === null || rows.length !== 1) return null;
    if (Array.isArray(values) || !Object.keys(values).length) return null;
  }
  return { rows, scope, values, was, entry, make } as Ask;
}

export interface SeriesChanged {
  /** The changes of the log, for «Deshacer». */
  undo: number[];
  gone: string[];
  /** The record made for a day set apart, or for what follows it. */
  made: string[];
  rows: RowWritten[];
}

/** A record as a change of several left it, for the device's copy, which may be behind (DT-45). */
export interface RowWritten {
  id: string;
  /** The changes of the log that are it. */
  own: number[];
  gone?: true;
  /** Every column of it. */
  values?: Record<string, unknown>;
  updated?: number;
  /** Made, or back from the trash: whole, as the copy may not have it. */
  made?: string;
  created?: number;
  body?: string;
}
/** What the changes `seqs`, one after another, left the user's records `ids` as. */
export function writtenIn(
  store: UserStore,
  ids: Iterable<string>,
  seqs: readonly number[],
): RowWritten[] {
  const from = (seqs[0] ?? 0) - 1;
  const last = seqs.at(-1) ?? 0;
  const { types } = store.schema();
  const his = new Set(userTypes(store).map((t) => t.id));
  return [...new Set(ids)].flatMap((id): RowWritten[] => {
    const e = store.get(id)?.entity;
    const since = store.changedAfter(id, from).filter((w) => w.seq <= last);
    if (!e || !since.length || !his.has(e.type)) return [];
    const own = since.map((w) => w.seq);
    if (e.deleted !== undefined) return [{ id, own, gone: true }];
    const values = Object.fromEntries(
      (types[e.type]?.fields ?? []).map((f) => [f.id, e.values[f.id] ?? null]),
    );
    const { type, created, updated, body = "" } = e;
    const whole = since.some((w) => w.kind === "create" || w.kind === "restore");
    return [{ id, own, values, updated, ...(whole ? { made: type, created, body } : {}) }];
  });
}

/** The answers to the last ones, by their name: asked again because its answer was lost, it is the same. */
const answers = new WeakMap<
  UserStore,
  Map<string, Omit<SeriesChanged, "rows"> & { ids: string[] }>
>();
const ANSWERS_KEPT = 50;

const withRows = (
  store: UserStore,
  { ids, ...a }: Omit<SeriesChanged, "rows"> & { ids: string[] },
): SeriesChanged => ({ ...a, rows: writtenIn(store, ids, a.undo) });

/** The name of each deletion, which bringing that row back says is over (`takeDropBack`). */
const dropOf = (entry: string, id: string) => `drop ${entry}:${id}`;

export function changeSeries(
  store: UserStore,
  body: Record<string, unknown>,
  o: { tz: string; now: number; device: string },
): SeriesChanged {
  const ask = askOf(body);
  if (!ask) throw new DataError("bad-request");
  const { entry, values } = ask;
  const name = `series ${entry}`;
  const before = answers.get(store)?.get(entry);
  if (before) return withRows(store, before);
  if (store.journal.settledWrite(name)) return { undo: [], gone: [], made: [], rows: [] };
  const over = ask.rows.some((r) => store.journal.settledWrite(dropOf(entry, r.id)));
  if (over) throw new DataError("changed");

  const schema = store.schema();
  const kinds = allRepeats(store);
  const asked = ask.rows.flatMap(({ id }): SeriesRecord[] => {
    const e = store.get(id, { body: false })?.entity;
    // Of several, one that went meanwhile is where it was meant to be.
    if (e && e.deleted === undefined && userTypes(store).some((t) => t.id === e.type))
      return [{ id, type: e.type, values: e.values }];
    if (ask.rows.length > 1) return [];
    throw new DataError("not-found");
  });
  const [one] = asked;
  if (values && one) {
    // Refused as in a change of that one alone, before any of it is written.
    writesOf(store, one.type, values, o.device);
    const changed = changedSince(schema.types[one.type], one.values as never, values, ask.was);
    if (changed.length)
      throw new RowChanged(
        changed.map(([f]) => f),
        getRow(store, one.id),
      );
  }
  const ids = new Set(asked.map((r) => r.id));
  const series = new Set(
    asked.flatMap((r) => {
      const field = kinds[r.type]?.series?.id;
      return (field && String(r.values[field] ?? "").trim()) || [];
    }),
  );
  const others = [...series].flatMap((sid) => seriesRecords(store, kinds, sid));
  const all = [...asked, ...others.filter((r) => !ids.has(r.id))];
  let make = ask.make && !store.typesOf([ask.make]).size ? ask.make : undefined;
  const nextId = () => {
    const id = make ?? newId("e");
    make = undefined;
    return id;
  };
  const of = ask.rows
    .filter((r) => ids.has(r.id))
    .map(({ id, day }) => ({ id, ...(day ? { day: isoToDay(day) as number } : {}) }));
  const what: SeriesAsk = { of, scope: ask.scope, ...(values ? { values } : {}) };
  const ctx = { newId: nextId, now: o.now, today: todayIn(o.tz, o.now), tz: o.tz };
  const done = changeRecords(kinds, all, what, ctx);
  // That day is not one of them any more.
  if (!done.gone.length && !done.set.length && !done.made.length) throw new DataError("changed");

  const typeOf = new Map(all.map((r) => [r.id, r.type]));
  const columnsOf = (id: string) => schema.types[typeOf.get(id) ?? ""];
  const from = store.version();
  store.batch(() => {
    // First, as the record they are copied from is about to change.
    for (const m of done.made)
      copyRow(store, typeOf.get(m.from) ?? "", m.from, null, o.device, {
        id: m.id,
        values: m.values,
      });
    for (const s of done.set) {
      const v = one ? inColumns(columnsOf(one.id), columnsOf(s.id), s.values) : s.values;
      if (Object.keys(v).length) updateRow(store, s.id, v, o.device);
    }
    for (const id of done.gone) {
      removeRow(store, id, o.device);
      store.journal.settleWrite(dropOf(entry, id), "in", o.now, NAMES_KEPT_MS);
    }
    store.journal.settleWrite(name, "in", o.now, NAMES_KEPT_MS);
  });
  const answer = {
    undo: Array.from({ length: store.version() - from }, (_, i) => from + 1 + i),
    gone: done.gone,
    made: done.made.map((m) => m.id),
    ids: [...done.gone, ...[...done.set, ...done.made].map((x) => x.id)],
  };
  const kept = answers.get(store) ?? new Map();
  answers.set(store, kept.set(entry, answer));
  if (kept.size > ANSWERS_KEPT) kept.delete(kept.keys().next().value as string);
  return withRows(store, answer);
}
