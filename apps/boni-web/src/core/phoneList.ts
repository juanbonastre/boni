/**
 * The order the phone's lists open in when the collection's view gives none (task 221, 139): what has a day opens at
 * today, what comes first and what is past under it, the nearest first; anything else by its title. A birthday is not
 * a collection's day: only the field with that role is (docs/clases.md §6).
 */
import type { DataRow, DataType } from "./agent.ts";
import { deviceZone, localInput, today } from "./clock.ts";
import { fold } from "./formLogic.ts";
import { rowLine } from "./recordLine.ts";

export interface PhoneSection {
  /** `all`: one list with no heading. */
  key: "all" | "next" | "past" | "undated";
  rows: DataRow[];
}

/** When a row is, to compare by («2026-12-21 09:30»; "": no day), and the last day it takes up. */
function whenOf(
  def: DataType,
  zone: string,
): ((r: DataRow) => { at: string; last: string }) | null {
  const { date, start, time, endDate, end } = def.roles ?? {};
  const text = (r: DataRow, f: string | undefined) => {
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
      const at = localInput(text(r, start), zone).replace("T", " ");
      const last = localInput(text(r, end), zone).slice(0, 10);
      return { at, last: last > at ? last : at.slice(0, 10) };
    };
  return null;
}

export function phoneSections(
  def: DataType,
  rows: readonly DataRow[],
  /** `todo`: what is still to do goes in one list, the soonest first, late or not. */
  o: { lang: string; todo?: boolean; now?: string; zone?: string },
): PhoneSection[] {
  const when = whenOf(def, o.zone ?? deviceZone());
  if (!when) {
    // Boni's own records have no title to go by: the latest first, as they come.
    if (def.system) return [{ key: "all", rows: [...rows] }];
    const by = new Intl.Collator(o.lang, { sensitivity: "base", numeric: true });
    const title = (r: DataRow) => String(r.values[def.titleField] ?? "");
    const sorted = [...rows].sort(
      (a, b) => +!title(a) - +!title(b) || by.compare(title(a), title(b)),
    );
    return [{ key: "all", rows: sorted }];
  }
  const now = o.now ?? today();
  const dated = rows.map((row) => ({ row, ...when(row) }));
  const up = (a: { at: string }, b: { at: string }) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  const take = (xs: typeof dated) => xs.map((x) => x.row);
  const undated = take(dated.filter((x) => !x.at));
  const known = dated.filter((x) => x.at).sort(up);
  if (o.todo) return [{ key: "all", rows: [...take(known), ...undated] }];
  const sections: PhoneSection[] = [
    { key: "next", rows: take(known.filter((x) => x.last >= now)) },
    { key: "past", rows: take(known.filter((x) => x.last < now).reverse()) },
    { key: "undated", rows: undated },
  ];
  const some = sections.filter((s) => s.rows.length);
  // Alone, what there is needs no heading.
  return some.length === 1 ? [{ key: "all", rows: some[0]?.rows ?? [] }] : some;
}

/** The first `limit` rows of the sections. */
export function firstRows(sections: readonly PhoneSection[], limit: number): PhoneSection[] {
  let left = limit;
  return sections.flatMap((s) => {
    const rows = s.rows.slice(0, Math.max(0, left));
    left -= rows.length;
    return rows.length ? [{ ...s, rows }] : [];
  });
}

/** What each row is found by: read once while it is the same, not at every key typed. */
const texts = new WeakMap<DataRow, { titles: object; lang: string; text: string }>();
function textOf(
  def: DataType,
  row: DataRow,
  titles: Readonly<Record<string, string>>,
  lang: string,
): string {
  const known = texts.get(row);
  if (known?.titles === titles && known.lang === lang) return known.text;
  const line = rowLine(def, row, titles, lang);
  const says = def.fields.flatMap((f) => {
    const v = row.values[f.id];
    const all = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string");
    if (f.type === "text" || f.type === "email" || f.type === "phone") return all;
    if (f.type === "relation") return all.map((id) => titles[id] ?? "");
    return all.map((id) => f.options?.find((x) => x.id === id)?.name ?? "");
  });
  // A minus is typed as the keyboard has it.
  const text = fold([line.title, line.sub, ...says].join("\n")).replaceAll("−", "-");
  texts.set(row, { titles, lang, text });
  return text;
}

/** The rows with every word typed in their title, their line, their texts or their options' names. */
export function foundRows(
  def: DataType,
  rows: readonly DataRow[],
  titles: Readonly<Record<string, string>>,
  query: string,
  lang: string,
): DataRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...rows];
  return rows.filter((r) => {
    const text = textOf(def, r, titles, lang);
    return words.every((w) => text.includes(w));
  });
}
