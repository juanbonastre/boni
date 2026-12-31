import type { DataField, DataValue } from "./agent.ts";
import { parseNumber } from "./answers.ts";
import { bareAmount, type CellRead, cellText, readCell, readDay } from "./cellInput.ts";
import { deviceZone, localInput, nowIso } from "./clock.ts";
import type { FormComponent, FormField, Json, Option, TextField } from "./contract.ts";

/** Pure form logic: initial values, visibility, client-side checks, values sent to the server. */

export type Values = Record<string, Json>;

/** A text that fills a column of another kind (an hour, a length, an address), as its cell would be. */
const cellOf = (f: TextField): DataField =>
  ({ id: f.id, name: f.label, type: f.column ?? "text" }) as DataField;
/** What such a field holds, as it is typed: what a shortcut or a refused one kept reads back as the same. */
export const typedText = (f: TextField, v: Json | undefined, lang: string): string =>
  isEmpty(v) ? "" : cellText(cellOf(f), v as DataValue, lang);
const readTyped = (f: TextField, v: Json | undefined, lang: string): CellRead =>
  readCell(cellOf(f), typedText(f, v, lang), { lang });

/** A day, or a day and an hour: when it is noted down, never what a shortcut keeps. */
export const isMoment = (f: FormField): boolean =>
  f.type === "date" || (f.type === "text" && f.column === "datetime");

export function initialValues(form: FormComponent, today: string): Values {
  const v: Values = {};
  for (const f of form.fields) {
    switch (f.type) {
      case "amount":
        v[f.id] = f.default ?? null;
        break;
      case "text":
        v[f.id] = f.starts === "now" ? localInput(nowIso(), deviceZone()) : (f.default ?? "");
        break;
      case "date":
        v[f.id] = f.default === undefined || f.default === "today" ? today : f.default;
        break;
      case "choice":
        v[f.id] = f.default ?? null;
        break;
      case "multi_choice":
        v[f.id] = [...(f.default ?? [])];
        break;
      case "toggle":
        v[f.id] = f.default ?? false;
        break;
      default:
        v[f.id] = null;
    }
  }
  return v;
}

function same(a: Json, b: Json): boolean {
  if (typeof a === "boolean" || typeof b === "boolean") return String(a) === String(b);
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return a === b || (a !== null && b !== null && String(a) === String(b));
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isVisible(field: FormField, values: Values): boolean {
  const cond = field.visible_when;
  return !cond || same(values[cond.field] ?? null, cond.equals);
}

export function isEmpty(v: Json | undefined): boolean {
  if (v === undefined || v === null) return true;
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === "string" && v.trim() === "";
}

/**
 * An amount as typed or pasted, by the language's rules as a cell's («2.500» is 2500 in Spanish, «45,90 €» is 45.9);
 * null if it is not a number.
 */
export const parseAmount = (text: string, lang: string, currency = "EUR"): number | null =>
  parseNumber(
    bareAmount(text, currency)
      .trim()
      .replace(/(\d)[.,]$/, "$1"),
    lang,
  );

export type ErrorCode =
  | "required"
  | "not-a-number"
  | "too-low"
  | "too-high"
  | `bad-${"date" | "time" | "duration" | "url" | "email" | "phone"}`;

/**
 * Required fields, amounts and dates, checked before sending (the server checks everything again). `unreadable`: the
 * fields of a day or an hour that hold something which is none (their value is then empty).
 */
export function clientErrors(
  form: FormComponent,
  values: Values,
  lang: string,
  unreadable: readonly string[] = [],
): Record<string, ErrorCode> {
  const errors: Record<string, ErrorCode> = {};
  for (const f of form.fields) {
    if (!isVisible(f, values)) continue;
    const v = values[f.id];
    if (f.required && isEmpty(v)) errors[f.id] = "required";
    if (f.type === "amount" && !isEmpty(v)) {
      const n = typeof v === "number" ? v : parseAmount(String(v), lang, f.currency ?? undefined);
      if (n === null) errors[f.id] = "not-a-number";
      else if (f.min != null && n < f.min) errors[f.id] = "too-low";
      else if (f.max != null && n > f.max) errors[f.id] = "too-high";
    }
    if (
      f.type === "date" &&
      (unreadable.includes(f.id) || (!isEmpty(v) && readDay(String(v)) === null))
    )
      errors[f.id] = "bad-date";
    if (f.type === "text" && f.column) {
      const read = readTyped(f, v, lang);
      if (unreadable.includes(f.id) || !read.ok)
        errors[f.id] =
          `bad-${read.ok ? (f.column === "time" ? "time" : "date") : read.problem}` as ErrorCode;
    }
  }
  return errors;
}

/** Values to send: hidden fields dropped, amounts as numbers, a year typed with two digits as this century's. */
export function payload(form: FormComponent, values: Values, lang: string): Values {
  const out: Values = {};
  for (const f of form.fields) {
    if (!isVisible(f, values) || f.type === "unknown") continue;
    const v = values[f.id] ?? null;
    out[f.id] = v;
    if (f.type === "text" && f.column) {
      const read = readTyped(f, v, lang);
      if (read.ok) out[f.id] = read.value as Json;
      continue;
    }
    if (typeof v !== "string" || isEmpty(v)) continue;
    if (f.type === "amount") out[f.id] = parseAmount(v, lang, f.currency ?? undefined) ?? v;
    else if (f.type === "date") out[f.id] = readDay(v) ?? v;
  }
  return out;
}

/** Lowercase without accents: "Peña" -> "pena" (same matching as the server's option search). */
export const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The words typed in a search, folded. */
export const wordsOf = (q: string): string[] => fold(q).split(/\s+/).filter(Boolean);
/** Whether a text has every one of those words, anywhere and in any order. */
export const hasWords = (text: string, words: readonly string[]): boolean => {
  const said = fold(text);
  return words.every((w) => said.includes(w));
};

/** Options whose label, value or hint contain every word of `query` (accent and case insensitive). */
export function filterOptions(options: Option[], query: string): Option[] {
  const words = fold(query)
    .split(/[\s/-]+/)
    .filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => {
    const text = fold(`${o.label} ${o.value} ${o.hint ?? ""}`);
    return words.every((w) => text.includes(w));
  });
}

/** "2026-10-12" shifted by whole days (civil dates, no time zone involved). */
export function shiftIso(iso: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
