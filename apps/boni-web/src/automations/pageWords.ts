/**
 * What an automation showed in a page's block, in the reader's words (docs/automatizaciones.md AU-134): its numbers with
 * their unit, its days and moments, its columns' names; and why a page's button did not start its automation (AU-131).
 */
import type { ShownCell, ShownField } from "@boni/views";
import * as M from "../core/chartMath.ts";
import type { FeedProblem } from "../core/pageLinks.ts";
import { fullWhen } from "./runWords.ts";
import { localeOf } from "./words.ts";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The unit a chart or a number is written with: an amount's currency, a time's minutes, or none (a count). */
export const unitOf = (f: ShownField | undefined): string =>
  f?.unit ?? (f?.measure === "count" ? "" : f?.type === "duration" ? "min" : "");

/** Numbers of one field shown together, alike; an amount in another currency than the euro says its code. */
export function numbersOf(
  values: readonly number[],
  f: ShownField | undefined,
): (v: number) => string {
  const unit = unitOf(f);
  const write = M.alike(values, unit, { digits: 2 });
  return unit && unit !== "EUR" && unit !== "min" ? (v) => `${write(v)} ${unit}` : write;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A value of a result as text, by its field: a day, a moment and a yes or no as the reader says them; else as it is. */
export function cellWords(
  t: T,
  lang: "es" | "en",
  zone: string,
  f: ShownField | undefined,
  v: ShownCell,
): string {
  if (v === null || v === "") return "";
  if (typeof v === "boolean") return t(v ? "shown.yes" : "shown.no");
  if (typeof v === "number") return numbersOf([v], f)(v);
  if (f?.type === "date" && DAY.test(v))
    return new Intl.DateTimeFormat(localeOf(lang), {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(Date.parse(`${v}T00:00Z`));
  const at = f?.type === "datetime" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(at) ? v : fullWhen(lang, zone, at);
}

/** How a column or a measure is called: «Suma de Importe», «Número de filas», its field's name, or its key. */
export function fieldWords(t: T, f: ShownField): string {
  if (f.measure === "count") return t("auto.measure.count");
  if (f.measure && f.name) return t(`auto.measure.${f.measure}`, { field: f.name });
  return f.name || f.key;
}

/** Why a page's button did not start its automation (buttons.ts), by the server's code; null for any other failure. */
const NOT_STARTED: readonly string[] = [
  "not-for-pages",
  "unpublished",
  "off",
  "running",
  "not-personal",
  "no-flow",
  "bad-value",
  "too-often",
  "needs-word",
];
export function notStartedWords(t: T, code: string, body: unknown): string | null {
  if (!NOT_STARTED.includes(code)) return null;
  const name = (body as { name?: unknown } | null)?.name;
  const field = typeof name === "string" ? name : "";
  return t(`button.start.${code}`, { field });
}

/** Why a block got no data from its automation (AU-135; the server's pageFeed.ts, or the app's own), in his words. */
export function unfedWords(t: T, p: FeedProblem): string {
  const of = p.detail ?? "";
  if (p.error === "bad-value") return t("feed.bad-value", { field: of });
  if (NOT_STARTED.includes(p.error)) return t(`button.start.${p.error}`);
  if (p.error.startsWith("show.")) return t(`auto.failure.${p.error}`);
  if (p.error === "failed" && of) return t("feed.failed.step", { step: of });
  return t(FEED_WORDS.includes(p.error) ? `feed.${p.error}` : "feed.failed", { n: of });
}
const FEED_WORDS: readonly string[] = [
  "not-reads",
  "many",
  "late",
  "offline",
  "personal",
  "unsaved",
];
