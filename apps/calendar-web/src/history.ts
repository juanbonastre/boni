/**
 * The undo history: a step is what one edit of the user changed (each row it touched, before and after), and taking it
 * back changes only that in the rows as they are now. What arrived from elsewhere since stays.
 */
import { type CalEvent, eventToRow, type Model, type Row, rowToEvent } from "@boni/calendar";

/** A row an edit touched: null before when it made it, null after when it removed it. */
export interface RowStep {
  before: Row | null;
  after: Row | null;
}
export type Step = readonly RowStep[];

/** What an edit changed: rows it did not touch are the same objects in both. */
export function stepOf(prev: readonly Row[], next: readonly Row[]): Step {
  const was = new Map(prev.map((r) => [r.id, r]));
  const is = new Map(next.map((r) => [r.id, r]));
  return [
    ...prev
      .filter((r) => is.get(r.id) !== r)
      .map((r) => ({ before: r, after: is.get(r.id) ?? null })),
    ...next.filter((r) => !was.has(r.id)).map((r) => ({ before: null, after: r })),
  ];
}

/** The id a row has now: a new row's is a temporary one until the server gives it its own (`aliasOf`). */
export function idNow(
  id: string,
  has: (id: string) => boolean,
  aliasOf: (id: string) => string | undefined,
): string {
  let now = id;
  while (!has(now)) {
    const next = aliasOf(now);
    if (next === undefined) return now;
    now = next;
  }
  return now;
}

const unset = (v: unknown) => v === undefined || v === null || v === "";
const text = (v: unknown): string =>
  unset(v) ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const listed = (v: unknown) => (Array.isArray(v) ? v.join(", ") : text(v));
/** The same things, in any order and as many times as they are said. */
const alike = (a: readonly unknown[], b: readonly unknown[]) => {
  const [x, y] = [new Set(a.map(text)), new Set(b.map(text))];
  return x.size === y.size && [...x].every((v) => y.has(v));
};
/**
 * Whether two values are one. The server may give back what it was sent in another form (an empty value as no value, a
 * number as its text, a list as one text or in its own order): that is no change from elsewhere.
 */
const same = (a: unknown, b: unknown) =>
  text(a) === text(b) ||
  (Array.isArray(a) && Array.isArray(b) ? alike(a, b) : listed(a) === listed(b));

/** A text as the server keeps it: trimmed. */
const kept = (v: unknown) => (typeof v === "string" ? v.trim() : v);
/** One value taken back: the one before the step, unless it changed elsewhere after it. */
const back = <T>(now: T, before: T, after: T): T => (same(kept(now), kept(after)) ? before : now);

/**
 * The days taken out of a series: only the step's own go back, as the events made of them go too. One taken out
 * elsewhere since stays out (task 396).
 */
function daysBack(now: unknown, before: unknown, after: unknown): unknown {
  if (same(now, after)) return before;
  const [n, b, a] = [now, before, after].map((v) => (Array.isArray(v) ? v : []));
  if (!n || !b || !a) return now;
  const days = [
    ...n.filter((d) => b.includes(d) || !a.includes(d)),
    ...b.filter((d) => !a.includes(d) && !n.includes(d)),
  ];
  return alike(days, n) ? now : days.sort();
}

type Values = Record<string, unknown>;
/** Every value of three records taken back; `daysOut`: the one with the days taken out of a series. */
function allBack(now: Values, before: Values, after: Values, daysOut?: string): Values {
  const out: Values = {};
  for (const k of new Set([now, before, after].flatMap(Object.keys))) {
    const v = (k === daysOut ? daysBack : back)(now[k], before[k], after[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** `row` with what differs between `was` and `is` (two rows of its collection), or `row` when nothing does. */
function patched(row: Row, was: Row, is: Row): Row {
  const values = { ...row.values };
  let changed = false;
  for (const k of new Set([...Object.keys(was.values), ...Object.keys(is.values)])) {
    if (same(was.values[k], is.values[k])) continue;
    const v = is.values[k];
    if (v === undefined) delete values[k];
    else values[k] = v;
    changed = true;
  }
  if (!same(was.body, is.body)) changed = true;
  if (!changed) return row;
  const { body: _, ...rest } = row;
  const body = same(was.body, is.body) ? row.body : is.body;
  return { ...rest, values, ...(body ? { body } : {}) };
}

/** A row the step changed, with those columns (its body, its collection) as they were before it. */
function restored(now: Row, before: Row, after: Row, model: Model): Row {
  const { collectionId } = now;
  let row: Row;
  if (before.collectionId === collectionId && after.collectionId === collectionId) {
    const daysOut = model.viewOfCollection.get(collectionId)?.mapping.exdates;
    const values = allBack(now.values, before.values, after.values, daysOut) as Row["values"];
    const body = back(now.body, before.body, after.body);
    row = patched(now, now, { ...now, values, body });
  } else row = acrossCalendars(now, before, after, model);
  return row === now ? now : { ...row, updated: back(now.updated, before.updated, after.updated) };
}

/**
 * The same when the row moved to another calendar, by the step or since: two calendars may keep one thing in different
 * columns, so what changed is told from the events the rows stand for.
 */
function acrossCalendars(now: Row, before: Row, after: Row, model: Model): Row {
  // Moved by the step and still there: it goes back, as it was. Moved elsewhere since: it stays where it is.
  const goes =
    before.collectionId !== after.collectionId && now.collectionId === after.collectionId;
  const { id, created, updated } = now;
  const body = back(now.body, before.body, after.body);
  const row: Row = goes ? { ...before, id, created, updated, ...(body ? { body } : {}) } : now;
  const [n, b, a] = [now, before, after].map((r) => rowToEvent(model, r));
  const mine = goes ? b : n;
  if (!n || !b || !a || !mine) return row;
  const event = {
    ...allBack({ ...n }, { ...b }, { ...a }, "exdates"),
    props: allBack(n.props, b.props, a.props),
    calendarId: mine.calendarId,
  } as unknown as CalEvent;
  return patched(row, eventToRow(model, row, mine), eventToRow(model, row, event));
}

/**
 * Takes a step back on the rows of now. `done` is the step that did it: taking that one back is the redo. It is empty
 * when there was nothing left to take back, and then `rows` are the ones given.
 */
export function takeBack(
  step: Step,
  rows: Row[],
  model: Model,
  aliasOf: (id: string) => string | undefined,
): { rows: Row[]; done: Step } {
  const out = new Map(rows.map((r) => [r.id, r]));
  const done: RowStep[] = [];
  for (const { before, after } of step) {
    const id = idNow((before ?? after)?.id ?? "", (x) => out.has(x), aliasOf);
    const now = out.get(id) ?? null;
    // Made by the step: it goes. Removed by it: it comes back. Changed by it and gone elsewhere since: it stays gone.
    let row = now;
    if (!before) row = null;
    else if (!after) row = now ?? { ...before, id };
    else if (now) row = restored(now, before, after, model);
    if (row === now) continue;
    done.push({ before: now, after: row });
    if (row) out.set(id, row);
    else out.delete(id);
  }
  return done.length ? { rows: [...out.values()], done } : { rows, done };
}
