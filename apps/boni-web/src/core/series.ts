/**
 * The events that repeat, for the app (task 390, D-143): which rows are one day of several, so a change or a deletion
 * asks which ones it is for, and what a device without network marks of its own changes of a series.
 */
import {
  type Repeats,
  recordDay,
  repeatsAs,
  type SeriesDone,
  type SeriesRecord,
  type WhenMapping,
} from "@boni/calendar";
import type { DataRow, DataType } from "./agent.ts";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const texts = (v: unknown): v is Record<string, string> =>
  isObj(v) && Object.values(v).every((x) => typeof x === "string");

/** How the events of a collection repeat, as the server says it; an older one does not, and nothing is asked. */
export function repeatsFrom(v: unknown): Repeats | undefined {
  if (!isObj(v) || typeof v.tz !== "string" || !texts(v.when)) return undefined;
  const { kind, date, start } = v.when;
  if (!(kind === "split" && date) && !(kind === "range" && start)) return undefined;
  const { series, master, alone } = v;
  const each = texts(series) && series.id && series.rule;
  const one = texts(master) && master.rule && master.out;
  if (!each && !one) return undefined;
  return {
    when: v.when as unknown as WhenMapping,
    tz: v.tz,
    ...(each ? { series: series as Repeats["series"] } : {}),
    ...(one ? { master: master as Repeats["master"] } : {}),
    alone: Array.isArray(alone) ? alone.filter((x): x is string => typeof x === "string") : [],
  };
}

export const kindsOf = (types: readonly DataType[]): Record<string, Repeats> =>
  Object.fromEntries(types.flatMap((t) => (t.repeats ? [[t.id, t.repeats]] : [])));

const nameOf = (kinds: Readonly<Record<string, Repeats>>, r: Omit<SeriesRecord, "id">) => {
  const field = kinds[r.type]?.series?.id;
  return field ? String(r.values[field] ?? "").trim() : "";
};

/**
 * How a row repeats: `each`, one of several rows; `one`, all of them in it. Null when it does not. `all`: every row of
 * its collection, when all are here, where one that is left alone of its series is asked nothing.
 */
export function repeating(
  kinds: Readonly<Record<string, Repeats>>,
  type: string,
  row: Pick<DataRow, "values">,
  all?: readonly DataRow[],
): "each" | "one" | null {
  const as = repeatsAs(kinds[type], row.values);
  if (as !== "records") return as && "one";
  const its = nameOf(kinds, { type, values: row.values });
  const more = all?.filter(
    (r) => nameOf(kinds, { type: r.type ?? type, values: r.values }) === its,
  );
  return more && more.length < 2 ? null : "each";
}

/**
 * How the name ends of what is written in, or of the deletion of, the last event this device knows of a series, when it
 * is for the ones that follow too: the server may have made more since, that the device never saw
 * (apps/server/src/offlineWrites.ts).
 */
export const LAST_KNOWN = "+";
/** Those of `done` that are the last of their series here. */
export function lastKnown(
  kinds: Readonly<Record<string, Repeats>>,
  records: readonly SeriesRecord[],
  done: SeriesDone,
): Set<string> {
  const last = new Map<string, { id: string; day: number }>();
  for (const r of records) {
    const [kind, name] = [kinds[r.type], nameOf(kinds, r)];
    const day = kind && name ? recordDay(kind, r.values) : null;
    if (day !== null && day > (last.get(name)?.day ?? Number.NEGATIVE_INFINITY))
      last.set(name, { id: r.id, day });
  }
  const reached = new Set([...done.gone, ...done.set.map((x) => x.id)]);
  return new Set([...last.values()].map((x) => x.id).filter((id) => reached.has(id)));
}
