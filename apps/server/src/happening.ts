/**
 * What of his calendars makes a situation go on (docs/situaciones.md §4, D-179): for each of its signs, the stretches
 * with an event of the calendars it looks at, read as «Cuándo estás libre» reads them (free.ts), the outside ones too.
 * One he has not been able to read yet leaves its sign not known, never off.
 */
import {
  type CalEvent,
  daysAround,
  expandAll,
  fromLocal,
  normalizeTitle,
  toLocal,
} from "@boni/calendar";
import type { CalendarSource } from "./calendarStore.ts";
import { modelOf, ownEvents } from "./leftUndone.ts";
import type { EventSign, Stretch } from "./signTimes.ts";

export interface HappeningSource {
  calendar: Pick<CalendarSource, "snapshot"> | null;
  external: readonly { id: string; name: string }[];
  /** His own events with those of these outside calendars, and the ones with no copy here (`ExternalItems.merged`). */
  merged: (
    own: CalEvent[],
    ids: ReadonlySet<string>,
  ) => { events: readonly CalEvent[]; missing: { id: string }[] };
  /** The collections that others write in too. */
  shared: ReadonlySet<string>;
  /** Whether others wrote what one of his events says in these columns (hands.ts): in a calendar of his alone too. */
  others: (event: string, columns: readonly string[]) => boolean;
  tz: string;
}

export async function happening(
  s: HappeningSource,
  signs: readonly EventSign[],
  from: number,
  to: number,
): Promise<ReadonlyMap<string, readonly Stretch[] | null>> {
  const wanted = new Set(signs.flatMap((x) => x.calendars));
  const snap = (await s.calendar?.snapshot()) ?? { collections: [], views: [], rows: [] };
  const counts = (e: CalEvent) => wanted.has(e.calendarId);
  // Before they join too, as free.ts: one of a calendar nobody looks at would take the place of the outside one.
  const own = ownEvents(modelOf(snap, s.tz), snap.rows).filter(counts);
  const { events, missing } = s.merged(own, wanted);
  const outside = new Set([
    ...s.external.map((c) => c.id),
    ...snap.views.filter((v) => s.shared.has(v.collectionId)).map((v) => v.id),
  ]);
  // Whose an event is, by the columns that say what it is called, when, and that it is not done: read only of those that a
  // sign looks at.
  const columns = new Map(
    snap.views.map(({ id, mapping: m }) => [
      id,
      [
        m.title,
        ...Object.values(m.when),
        m.recurrence ?? "",
        m.series?.rule ?? "",
        m.task?.column ?? "",
      ],
    ]),
  );
  const whose = new Map<string, boolean>();
  const byOthers = (e: { id: string; calendar: string }) => {
    const had = whose.get(e.id) ?? s.others(e.id, columns.get(e.calendar) ?? []);
    whose.set(e.id, had);
    return had;
  };
  const days = daysAround(toLocal(from, s.tz).day, toLocal(to, s.tz).day);
  const all = expandAll(events.filter(counts), ...days).flatMap((e) => {
    // A task done is over, whatever its hour; one its calendar leaves free is still going on.
    if (e.isTask && e.done) return [];
    const { when: w } = e;
    const [start, end] =
      w.kind === "timed"
        ? [w.start, w.end]
        : [fromLocal(w.startDay, 0, s.tz), fromLocal(w.endDay + 1, 0, s.tz)];
    if (end <= from || start > to) return [];
    const title = normalizeTitle(e.title);
    return [
      {
        id: e.seriesId ?? e.id,
        calendar: e.calendarId,
        title,
        kind: w.kind === "timed" ? "timed" : "allDay",
        from: start,
        to: end,
        outside: outside.has(e.calendarId) || !!e.linked,
      },
    ];
  });
  const lost = new Set(missing.map((c) => c.id));
  return new Map(
    signs.map((x) => {
      if (x.calendars.some((c) => lost.has(c))) return [x.id, null];
      const title = normalizeTitle(x.title ?? "");
      const mine = all.filter(
        (e) =>
          x.calendars.includes(e.calendar) &&
          (x.lasts === "both" || x.lasts === e.kind) &&
          e.title.includes(title),
      );
      return [
        x.id,
        mine.map((e) => ({ from: e.from, to: e.to, outside: e.outside || byOthers(e) })),
      ];
    }),
  );
}
