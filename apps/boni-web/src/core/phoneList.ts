/**
 * The order the phone's lists open in when the collection's view gives none (task 221, 139): what has a day opens at
 * today, what comes first and what is past under it, the nearest first; anything else by its title. A birthday is not
 * a collection's day: only the field with that role is (docs/clases.md §6).
 */
import { listSections, type Section } from "@boni/views";
import type { DataRow, DataType } from "./agent.ts";
import { shownText } from "./cellText.ts";
import { deviceZone, today } from "./clock.ts";
import { fold, wordsOf } from "./formLogic.ts";
import { rowLine } from "./recordLine.ts";

export type PhoneSection = Section<DataRow>;

/** `phoneSections` of the core (`packages/views/src/listOrder.ts`), here and now. */
export const phoneSections = (
  def: DataType,
  rows: readonly DataRow[],
  o: { todo?: boolean; now?: string; zone?: string } = {},
): PhoneSection[] =>
  listSections(def, rows, { todo: o.todo, now: o.now ?? today(), zone: o.zone ?? deviceZone() });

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
const texts = new WeakMap<DataRow, { def: DataType; titles: object; lang: string; text: string }>();
function textOf(
  def: DataType,
  row: DataRow,
  titles: Readonly<Record<string, string>>,
  lang: string,
): string {
  const known = texts.get(row);
  if (known?.def === def && known.titles === titles && known.lang === lang) return known.text;
  const line = rowLine(def, row, titles, lang);
  const cells = def.fields.map((f) => shownText(f, row.values[f.id] ?? null, titles, lang));
  // A minus is typed as the keyboard has it.
  const text = fold([line.title, line.sub, ...cells].join("\n")).replaceAll("−", "-");
  texts.set(row, { def, titles, lang, text });
  return text;
}

/**
 * The rows with every word typed, in any order, in what their cells or their line say: one search for a table and for
 * the phone's list (task 309).
 */
export function foundRows(
  def: DataType,
  rows: readonly DataRow[],
  titles: Readonly<Record<string, string>>,
  query: string,
  lang: string,
): DataRow[] {
  const words = wordsOf(query.replaceAll("−", "-"));
  if (!words.length) return [...rows];
  return rows.filter((r) => {
    const text = textOf(def, r, titles, lang);
    return words.every((w) => text.includes(w));
  });
}
