/**
 * A record in a list, as the phone's lists and «Buscar» write it (task 221): its title and, under it, what tells it
 * from another (`recordSays`) in the app's language. One named only by a code is told by that line, not by the code.
 */
import { isCodeTitle, type RecordSays, recordSays } from "@boni/views";
import type { DataRow, DataType } from "./agent.ts";
import { deviceZone, localInput, today } from "./clock.ts";
import { titleShown } from "./fileName.ts";
import { dateFormat, localeOf, money } from "./format.ts";

/** An amount as money, with its cents and a real minus sign: «−106,46 €», «−€106.46». */
export const moneyText = (v: { amount: number; currency: string }, lang: string): string =>
  money(v.amount, { currency: v.currency, locale: localeOf(lang) }).replace("-", "−");

/** The civil day of a date or of an instant on this device's clock («2026-12-21»); "" when it is neither. */
export function civilDay(v: unknown): string {
  if (typeof v !== "string") return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return localInput(v, deviceZone()).slice(0, 10);
}

/** A day as a list says it: «21 dic», with its year when it is not this one. */
export function dayText(v: unknown, lang: string, now = today()): string {
  const day = civilDay(v);
  if (!day) return "";
  const year = day.slice(0, 4) !== now.slice(0, 4);
  const f = dateFormat(localeOf(lang), {
    day: "numeric",
    month: "short",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
  return f.format(new Date(`${day}T12:00:00Z`));
}

export interface RecordLine {
  /** What it is called there; "": it has no name. */
  title: string;
  /** What tells it from another, under it. */
  sub: string;
}
const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");

export function lineOf(title: string, says: RecordSays | undefined, lang: string): RecordLine {
  const amount = says?.amount && moneyText(says.amount, lang);
  const day = says?.date && dayText(says.date, lang);
  if (isCodeTitle(title) && (amount || says?.words))
    return { title: join([amount, says?.words]), sub: day ?? "" };
  return { title, sub: join([amount, says?.words, day]) };
}

/** What a related record is called: «Sin título» only one that has none; «un registro», while its title is not here. */
export const linkedName = (
  title: string | undefined,
  t: (key: string) => string,
  def?: DataType,
): string => (title === undefined ? t("db.aRecord") : titleShown(def, title) || t("page.untitled"));

/** The line of a row this device holds; `titles`: of what its relations point to; `hide`: fields its view hides. */
export function rowLine(
  def: DataType,
  row: DataRow,
  titles: Readonly<Record<string, string>>,
  lang: string,
  hide: readonly string[] = [],
): RecordLine {
  const title = row.values[def.titleField];
  const fields = hide.length ? def.fields.filter((f) => !hide.includes(f.id)) : def.fields;
  return lineOf(
    typeof title === "string" ? titleShown(def, title) : "",
    recordSays({ ...def, fields }, row.values, (id) => titles[id]),
    lang,
  );
}
