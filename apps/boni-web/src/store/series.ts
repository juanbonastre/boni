/**
 * One day of a repeated event, or the whole of it (D-143): what is asked and what is changed.
 */

import {
  changeRecords,
  dayToIso,
  inColumns,
  isoToDay,
  recordDay,
  type Scope,
  type SeriesDone,
  type SeriesRecord,
  sharedChange,
  todayIn,
} from "@boni/calendar";
import { newId as entityId } from "@boni/entities";
import type { DataRow, DataValue, SeriesAsked } from "../core/agent.ts";
import { ApiError, OfflineError } from "../core/api.ts";
import { deviceZone, newId } from "../core/clock.ts";
import { kindsOf, LAST_KNOWN, lastKnown, repeating } from "../core/series.ts";
import { lateWrite, merged, named, rowWrite } from "../core/unsent.ts";
import { bringRowBack, removeRow, sendUnsent } from "./catchUp.ts";
import { loadTree } from "./collections.ts";
import { agent, keptAgent, reach, rowsChanged, unanswered, whyNot } from "./connection.ts";
import { filled, openedRow, removeLater, rowSaves } from "./editing.ts";
import { keepUnsent, madeHere, notDone, orKept, unreachable } from "./kept.ts";
import { madeLater, rowAgain } from "./sending.ts";
import { get, type SeriesHere, set, setUnsent, unsent, type View } from "./state.ts";
import { asSeen, dropRows, keepsRows, loadRows, OWN, rowEverywhere, rowOf } from "./views.ts";

/** How `row`, of a table of `type`, repeats; null: it does not, and nothing is asked. */
export function repeatsHere(type: string, row: DataRow): "each" | "one" | null {
  if (OWN(type)) return null;
  const its = get().rows[type];
  const kinds = kindsOf(get().dataTypes ?? []);
  return repeating(kinds, row.type ?? type, row, its && !its.left ? its.rows : undefined);
}
/** Which day was opened of a series kept in one record («Hoy»). */
export const dayOpened = (id: string): string | undefined => {
  const { view } = get();
  return view.kind === "row" && view.id === id ? view.day : undefined;
};
/** Row `id` as it is on the screen; read, when its events may repeat and it is not here. */
export async function rowToAsk(type: string, id: string): Promise<DataRow | null> {
  const here = rowOf(type, id) ?? openedRow(id);
  if (here || OWN(type) || !get().dataTypes?.find((x) => x.id === type)?.repeats) return here;
  return orKept(null, (a) => a.dataRow(id)).catch(() => null);
}
export async function repeatedOf(type: string, ids: readonly string[]): Promise<DataRow[]> {
  const rows = await Promise.all(ids.map((id) => rowToAsk(type, id)));
  return rows.flatMap((r) => (r && repeatsHere(type, r) ? [r] : []));
}

/**
 * Which ones it is for, asked as Boni Calendar does; null: it was let go. `its`: of the `n`, those that repeat; `days`:
 * the day opened of each, the same that is sent.
 */
export function askSeries(
  kind: "edit" | "delete",
  type: string,
  its: readonly DataRow[],
  n: number,
  days: ReadonlyMap<string, string | undefined>,
): Promise<Scope | null> {
  const [one] = its;
  const def = get().dataTypes?.find((x) => x.id === (one?.type ?? type));
  const alone = n === 1 && one && def?.repeats;
  const first = alone ? recordDay(alone, one.values) : null;
  const day = alone ? (days.get(one.id) ?? (first === null ? null : dayToIso(first))) : null;
  const title = alone ? String(one.values[def.titleField] ?? "") : "";
  const past = kind === "delete" && its.some((r) => repeatsHere(type, r) === "each");
  get().seriesAsk?.answer(null);
  return new Promise((done) =>
    set({
      seriesAsk: {
        kind,
        n,
        past,
        title,
        day,
        answer: (scope) => {
          set({ seriesAsk: null });
          done(scope);
        },
      },
    }),
  );
}
interface SeriesPart {
  of: { id: string; day?: string | undefined }[];
  scope: Scope;
  values?: Record<string, DataValue>;
  /** What each of `values` was written over. */
  was?: Record<string, DataValue[]>;
}
/**
 * Done on the server, all of it at once; out of its reach, on this device, each row as any that is changed or deleted
 * here (DT-47, DT-48). Its answer lost, it is asked again by its name before anything else.
 */
export async function sendSeries(type: string, part: SeriesPart): Promise<SeriesHere> {
  const ids = part.of.map((x) => x.id);
  // What was written in them a moment ago is there first.
  await Promise.all(
    ids.flatMap((id): Promise<unknown>[] => [madeHere.settled(id), ...(rowSaves.get(id) ?? [])]),
  );
  const { of, ...what } = part;
  const ask: SeriesAsked = { ...what, rows: of, entry: newId(), make: entityId("e") };
  const keeps = keepsRows(type);
  let no: unknown = null;
  if (!keeps || !(get().lost || ids.some((id) => madeHere.row(id)))) {
    for (const again of [false, true]) {
      try {
        const r = await agent.changeSeries(ask, deviceZone());
        return { ...r, undo: async () => agent.undoHand(r.undo, true) };
      } catch (e) {
        if (!unanswered(e)) throw e;
        no = e;
      }
      await reach.settled();
      if (again || get().lost) break;
    }
    if (!keeps || !get().lost) throw no;
  }
  return seriesLater(ask, no);
}

/** The rows of the collections whose events repeat one to a record, as this device has them, and those asked about. */
async function seriesRows(kinds: ReturnType<typeof kindsOf>, ids: readonly string[]) {
  const all = new Map<string, SeriesRecord>();
  const take = (type: string, r: DataRow) => {
    if (!r.type || !all.has(r.id))
      all.set(r.id, { id: r.id, type: r.type ?? type, values: r.values });
  };
  for (const id of ids) {
    const r = await keptAgent.dataRow(id);
    if (r?.type) take(r.type, r);
  }
  if ([...all.values()].some((r) => repeating(kinds, r.type, r as DataRow) === "each"))
    for (const [type, k] of Object.entries(kinds))
      for (let after: string | undefined, more = !!k.series; more; ) {
        const part = await keptAgent.dataRows(type, after);
        for (const r of part.rows) take(type, r);
        after = part.next ?? undefined;
        more = !!after;
      }
  return all;
}
/** `ask` done on this device, worked out as the server does; `no`: why it was not done there, if it was sent. */
async function seriesLater(ask: SeriesAsked, no: unknown): Promise<SeriesHere> {
  const kinds = kindsOf(get().dataTypes ?? []);
  const { scope, values, entry } = ask;
  const all = await seriesRows(
    kinds,
    ask.rows.map((r) => r.id),
  );
  const records = [...all.values()];
  const of = ask.rows.map(({ id, day }) => ({ id, ...(day ? { day: isoToDay(day) ?? 0 } : {}) }));
  const [tz, now] = [deviceZone(), Date.now()];
  let make: string | null = ask.make;
  const nextId = () => {
    const id = make ?? entityId("e");
    make = null;
    return id;
  };
  const ctx = { newId: nextId, now, today: todayIn(tz, now), tz };
  const done: SeriesDone = changeRecords(
    kinds,
    records,
    { of, scope, ...(values ? { values } : {}) },
    ctx,
  );
  const [one] = ask.rows;
  const columns = (id: string | undefined) =>
    get().dataTypes?.find((x) => x.id === all.get(id ?? "")?.type);
  for (const s of done.set) s.values = inColumns(columns(one?.id), columns(s.id), s.values);
  // One in another collection may have no place for it.
  done.set = done.set.filter((s) => Object.keys(s.values).length);
  const n = done.gone.length + done.set.length + done.made.length;
  if (!n) throw new ApiError(409, "changed", "changed");
  const last = scope === "this" ? new Set<string>() : lastKnown(kinds, records, done);
  const typeOf = (id: string) => (all.get(id) as SeriesRecord).type;
  const back: (() => unknown)[] = [];
  const undo = async () => {
    // One by one: what fails can be asked for again, and it goes on from there.
    for (let f = back.at(-1); f; f = back.at(-1)) {
      await f();
      back.pop();
    }
    goesLater();
  };
  try {
    for (const m of done.made) {
      const from = all.get(m.from);
      if (!from) continue;
      const row = filled({ ...(from.values as DataRow["values"]), ...m.values });
      const { body } = (await keptAgent.dataRow(m.from)) ?? {};
      if (!madeHere.add(from.type, row, body, m.id)) throw new OfflineError("not kept");
      back.push(() => removeRow(from.type, m.id).then(() => dropRows(from.type, [m.id])));
    }
    for (const s of done.set) {
      const r = all.get(s.id);
      if (!r) continue;
      const had = Object.fromEntries(
        Object.keys(s.values).map((f) => [f, (r.values[f] ?? null) as DataValue]),
      );
      rowLater(r, s.values, had, last.has(s.id));
      back.push(() =>
        rowLater({ ...r, values: { ...r.values, ...s.values } }, had, s.values, last.has(s.id)),
      );
    }
    // Off the screen together: there may be years of them, and each takes a moment to be kept as deleted.
    for (const type of new Set(done.gone.map(typeOf)))
      dropRows(
        type,
        done.gone.filter((id) => typeOf(id) === type),
      );
    for (const id of done.gone) {
      await removeLater(typeOf(id), id, `${entry}:${id}${last.has(id) ? LAST_KNOWN : ""}`, no);
      back.push(() => bringRowBack(id));
    }
  } catch (e) {
    await undo();
    await Promise.all([...new Set(done.gone.map(typeOf))].map((type) => loadRows(type)));
    throw e;
  }
  goesLater();
  return { gone: done.gone, made: done.made.map((m) => m.id), n, undo };
}
/** What was just left waiting on this device goes, or is said to wait. */
function goesLater() {
  keepUnsent();
  if (!get().lost && !unreachable) void sendUnsent();
  else madeLater();
}
/** `values` written in a row over `had`, to go with what waits; `last`: `LAST_KNOWN`. */
function rowLater(
  r: SeriesRecord,
  values: Record<string, DataValue>,
  had: Record<string, DataValue>,
  last = false,
) {
  const was = Object.fromEntries(Object.entries(had).map(([f, v]) => [f, [v]]));
  if (!madeHere.edit(r.id, values)) {
    const w = asSeen(r.type, rowWrite(r.id, values, undefined, Date.now(), was));
    setUnsent(merged(unsent, lateWrite(named(w, () => newId() + (last ? LAST_KNOWN : "")))));
  }
  const row = { id: r.id, values: { ...(r.values as DataRow["values"]), ...values } };
  rowEverywhere({ ...row, updated: Date.now() }, Object.keys(values));
}

/** After a change of a series: what shows any of its events is read again. `from`: what was open when it was asked. */
export async function seriesShown(type: string, from: View) {
  // The day opened of one in a single record may be another record now, or none: from here on it is its next one. One
  // opened while the answer came is the one the person is looking at, and stays.
  const { view: open } = get();
  if (open === from && open.kind === "row" && open.day) set({ view: { ...open, day: undefined } });
  // One of them may be in another collection than the one on the screen.
  rowsChanged();
  await Promise.all([loadRows(type), loadTree()]);
  const { view, side } = get();
  for (const v of [view.kind === "row" ? view : null, side])
    if (v?.type) void rowAgain(v.type, v.id);
}
/** Why it was not done, in words. */
export async function seriesNot(type: string, e: unknown, from: View): Promise<string> {
  if (!(e instanceof ApiError && e.code === "changed"))
    return (await notDone(e)) ?? whyNot(e, "row");
  void seriesShown(type, from);
  return get().t("series.moved");
}

/** Whether a change of these fields of `row` is asked about: its box and its rule are that one's alone. */
export function asksSeries(type: string, row: DataRow, fields: readonly string[]): boolean {
  const { repeats } = get().dataTypes?.find((x) => x.id === (row.type ?? type)) ?? {};
  return !!repeats && sharedChange(repeats, fields) && repeatsHere(type, row) !== null;
}
/** The last value whose change was answered to be for that day alone, `<row>/<field>`: it goes on as any other. */
let onlyThat = "";
export const setOnlyThat = (to: typeof onlyThat) => {
  onlyThat = to;
};
export const aloneHere = (id: string, field: string) => {
  const it = onlyThat === `${id}/${field}`;
  if (it) onlyThat = "";
  return it;
};
