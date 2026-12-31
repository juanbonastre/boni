/**
 * The order a list opens in when its view gives none (task 221, 139; D-168): what has a day opens at today, what comes
 * first and what is past under it, the nearest first; anything else by its title. A birthday is not a collection's day:
 * only the field with that role is (docs/clases.md §6). One for the app's lists and for a list as a widget.
 */
import { compareWords } from "@boni/entities";
import { wallClock } from "./dates.ts";

/** What of a collection decides the order; the app's and the server's both say it. */
export interface ListedType {
  titleField: string;
  /** One of Boni's own. */
  system?: unknown;
  roles?: { date?: string; start?: string; time?: string; endDate?: string; end?: string };
}
type Row = { values: Readonly<Record<string, unknown>> };

export interface Section<R> {
  /** `all`: one list with no heading. */
  key: "all" | "next" | "past" | "undated";
  rows: R[];
}

/** When a row is, to compare by («2026-12-21 09:30»; "": no day), and the last day it takes up. */
function whenOf(def: ListedType, zone: string): ((r: Row) => { at: string; last: string }) | null {
  const { date, start, time, endDate, end } = def.roles ?? {};
  const text = (r: Row, f: string | undefined) => {
    const v = f ? r.values[f] : null;
    return typeof v === "string" ? v : "";
  };
  if (date)
    return (r) => {
      const day = text(r, date).slice(0, 10);
      const last = text(r, endDate).slice(0, 10);
      return { at: day && `${day} ${text(r, time)}`, last: last > day ? last : day };
    };
  if (start)
    return (r) => {
      const from = wallClock(text(r, start), zone);
      const last = wallClock(text(r, end), zone).day;
      return {
        at: from.day && `${from.day} ${from.time}`,
        last: last > from.day ? last : from.day,
      };
    };
  return null;
}

export function listSections<R extends Row>(
  def: ListedType,
  rows: readonly R[],
  /** `todo`: what is still to do goes in one list, the soonest first, late or not. */
  o: { todo?: boolean; now: string; zone: string },
): Section<R>[] {
  const when = whenOf(def, o.zone);
  if (!when) {
    // Boni's own records have no title to go by: the latest first, as they come.
    if (def.system) return [{ key: "all", rows: [...rows] }];
    const title = (r: R) => String(r.values[def.titleField] ?? "");
    const sorted = [...rows].sort(
      (a, b) => +!title(a) - +!title(b) || compareWords(title(a), title(b)),
    );
    return [{ key: "all", rows: sorted }];
  }
  const dated = rows.map((row) => ({ row, ...when(row) }));
  const up = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  const take = (xs: typeof dated) => xs.map((x) => x.row);
  const undated = take(dated.filter((x) => !x.at));
  const known = dated.filter((x) => x.at).sort(up);
  if (o.todo) return [{ key: "all", rows: [...take(known), ...undated] }];
  const sections: Section<R>[] = [
    { key: "next", rows: take(known.filter((x) => x.last >= o.now)) },
    { key: "past", rows: take(known.filter((x) => x.last < o.now).reverse()) },
    { key: "undated", rows: undated },
  ];
  const some = sections.filter((s) => s.rows.length);
  // Alone, what there is needs no heading.
  return some.length === 1 ? [{ key: "all", rows: some[0]?.rows ?? [] }] : some;
}
