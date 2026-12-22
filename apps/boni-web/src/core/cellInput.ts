import { civilFromDays, pad2, toLocal } from "@boni/calendar";
import { checkValue, FIELD_TYPES, type FieldType, MAX_LONGTEXT, MAX_TEXT } from "@boni/entities";
import type { T } from "../i18n.ts";
import type { DataField, DataValue } from "./agent.ts";
import { durationText, numberText, parseDuration, parseNumber } from "./answers.ts";
import { deviceZone } from "./clock.ts";

/**
 * What a person types in a collection's cell, read as its value before it is sent: by the language's rules, and
 * checked with the server's own function, so what the app takes the server takes. What does not read is said, never
 * stored as something else and never taken for an emptied cell.
 */

export type CellProblem =
  | "number"
  | "date"
  | "time"
  | "duration"
  | "url"
  | "email"
  | "phone"
  | "long";
export type CellRead = { ok: true; value: DataValue } | { ok: false; problem: CellProblem };

/** Laborious to type again: its editor stays open with what was typed. The rest go back to the value before. */
export const keepsTyped = (p: CellProblem) =>
  p === "url" || p === "email" || p === "phone" || p === "long";

/**
 * A day (or a day and time) whose year was typed with two digits, which a date input gives as the year 26: this
 * century's, the rule of Boni Calendar's quick create («31/12/26», packages/calendar/src/quick.ts).
 */
export const withCentury = (day: string) => day.replace(/^00(\d\d-)/, "20$1");

/** A year of four digits: «202» is one half typed. */
const fullYear = (day: string) => /^[1-9]\d{3}-/.test(day);

/** A day typed in a date input, with its century; null when it is not a whole day. */
export function readDay(text: string): string | null {
  const day = withCentury(text.trim());
  return fullYear(day) && checkValue({ type: "date" }, day).ok ? day : null;
}

/** «ejemplo.com» as the address it is; what already has a scheme, or is no web name, as it was typed. */
export const completeUrl = (text: string) =>
  /^[^\s/?#@:]+\.\p{L}[\p{L}\d-]+(:\d+)?([/?#].*)?$/u.test(text) ? `https://${text}` : text;

/** The instant of a day and time typed on this device. */
const instantOf = (local: string) => new Date(local).toISOString();

/** An instant as the day and time this device shows, which `instantOf` reads back. */
function localText(instant: string): string {
  const ms = Date.parse(instant);
  if (Number.isNaN(ms)) return "";
  const { day, minute } = toLocal(ms, deviceZone());
  const { y, m, d } = civilFromDays(day);
  const at = Math.floor(minute);
  return `${y}-${pad2(m)}-${pad2(d)}T${pad2(Math.floor(at / 60))}:${pad2(at % 60)}`;
}

/** An amount without its own currency's sign, so what a money cell shows reads back («1.234,50 €», «€1,234.50»). */
export function bareAmount(text: string, currency: string): string {
  let out = text.replace(currency, "");
  try {
    for (const locale of ["es-ES", "en-GB"]) {
      const sign = new Intl.NumberFormat(locale, { style: "currency", currency })
        .formatToParts(0)
        .find((x) => x.type === "currency")?.value;
      if (sign) out = out.replace(sign, "");
    }
  } catch {
    // Not a currency Intl knows: its code alone.
  }
  return out;
}

const isAmount = (v: DataValue): v is { amount: number; currency: string } =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A value as its editor opens with it: it reads back as the same one. */
export function cellText(field: DataField, value: DataValue, lang: string): string {
  if (value === null) return "";
  if (isAmount(value)) return numberText(value.amount, lang);
  if (typeof value === "number")
    return field.type === "duration" ? durationText(value) : numberText(value, lang);
  if (field.type === "datetime" && typeof value === "string") return localText(value);
  return String(value);
}

/**
 * `text` as `field`'s value. `unreadable`: the input holds something that is not a date or a time (its value is then
 * empty, and it is not an emptied cell). `was`: the value it had, whose currency an amount keeps.
 */
export function readCell(
  field: DataField,
  text: string,
  { lang, unreadable, was }: { lang: string; unreadable?: boolean; was?: DataValue },
): CellRead {
  const v = text.trim();
  const problem: CellProblem =
    field.type === "money"
      ? "number"
      : field.type === "datetime"
        ? "date"
        : field.type === "text" || field.type === "longtext"
          ? "long"
          : (field.type as CellProblem);
  const no: CellRead = { ok: false, problem };
  if (unreadable) return no;
  if (!v) return { ok: true, value: null };
  let value: DataValue = v;
  switch (field.type) {
    case "number":
      value = parseNumber(v, lang);
      break;
    case "money": {
      const currency = was != null && isAmount(was) ? was.currency : "EUR";
      const amount = parseNumber(bareAmount(v, currency), lang);
      value = amount === null ? null : { amount, currency };
      break;
    }
    case "duration":
      value = parseDuration(v);
      break;
    case "date":
      value = readDay(v);
      break;
    case "datetime": {
      const local = withCentury(v);
      value = fullYear(local) && !Number.isNaN(Date.parse(local)) ? instantOf(local) : null;
      break;
    }
    case "url":
      value = completeUrl(v);
      break;
  }
  if (value === null) return no;
  // A kind this app does not know yet (a newer server's) is the server's to check.
  if (!FIELD_TYPES.includes(field.type as FieldType)) return { ok: true, value };
  const checked = checkValue({ type: field.type as FieldType }, value);
  return checked.ok ? { ok: true, value: checked.value } : no;
}

/** Why it was not saved, in words. */
export function problemText(t: T, p: CellProblem, field: DataField, lang: string): string {
  if (p === "number") return t("ask.badNumber");
  if (p !== "long") return t(`db.bad.${p}`);
  const max = field.type === "longtext" ? MAX_LONGTEXT : MAX_TEXT;
  return t("db.tooLong", {
    n: new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES").format(max),
  });
}
