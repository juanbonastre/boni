import { ROWS } from "@boni/views";
import type { T } from "../i18n.ts";
import { isOfCollection } from "./anyChart.ts";
import type { ChartCatalog, ChartFilterRule, ChartSpec, Dimension, Period } from "./contract.ts";

/**
 * Pure logic of the chart editor: defaults, keeping a definition coherent while the user changes one option at a
 * time, and the texts of the chart list. The server validates again on save and preview.
 */

/** Kinds that can split the data into several series. */
export const SPLIT_KINDS = new Set(["bar", "stacked_bar", "line", "area", "table"]);
/** Kinds that rank categories rather than show time. */
const CATEGORY_KINDS = new Set(["hbar", "donut", "table"]);
export const isCategoryKind = (kind: string) => CATEGORY_KINDS.has(kind);

export const newSpec = (title: string): ChartSpec => ({
  id: "",
  title,
  kind: "bar",
  measure: "spending",
  x: { field: "date", granularity: "month" },
  split: null,
  period: { kind: "last_months", months: 12 },
  filters: [],
  compare: "none",
  top: null,
  sort: "auto",
  drilldown: false,
  home: true,
  color: null,
  style: {},
});

/** A new one that starts by asking of which collection it is, as a page's blocks do (D-138). */
export const newOfAny = (title: string): ChartSpec => ({
  ...newSpec(title),
  collection: "",
  measure: ROWS,
});

/** This chart, made anew of another collection («null», the money): its looks stay, what named a column does not. */
export const madeOf = (spec: ChartSpec, collection: string | null, cat: ChartCatalog): ChartSpec =>
  normalize(
    {
      ...newSpec(spec.title),
      id: spec.id,
      kind: spec.kind,
      home: spec.home,
      color: spec.color,
      style: spec.style,
      collection,
      x: null,
      // With no day in it, all of it counts.
      ...(collection === null || cat.fields.some((f) => f.id === "date")
        ? {}
        : { period: { kind: "all" } }),
      ...(collection === null ? {} : { measure: ROWS }),
    },
    cat,
  );

export const duplicate = (spec: ChartSpec, copyLabel: string): ChartSpec => ({
  ...spec,
  id: "",
  title: `${spec.title} (${copyLabel})`,
});

export const defaultX = (kind: string): Dimension =>
  CATEGORY_KINDS.has(kind) ? { field: "group" } : { field: "date", granularity: "month" };

function withGranularity(d: Dimension | null): Dimension | null {
  if (!d) return null;
  if (d.field === "date" && !d.granularity) return { ...d, granularity: "month" };
  if (d.field !== "date" && d.granularity) return { field: d.field };
  return d;
}

/** What a collection's chart may show side by side, the best first: a choice, a list or a record, then any text. */
function groupsOf(cat: ChartCatalog): string[] {
  const rank = (kind: string) => ["set", "multi"].indexOf(kind) + 1 || 3;
  return cat.fields
    .filter((f) => f.can_group !== false && f.id !== "date")
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .map((f) => f.id);
}

/** The same for a chart of a collection, whose columns only its catalogue knows: with none, nothing is made up. */
function ofColumns(spec: ChartSpec, cat: ChartCatalog | null | undefined): ChartSpec {
  let s = spec;
  if (s.kind === "number") s = { ...s, x: null, split: null, top: null, sort: "auto" };
  if (!SPLIT_KINDS.has(s.kind)) s = { ...s, split: null };
  // A point opens the rows it counts: there is no detail in between.
  s = { ...s, drilldown: false, x: withGranularity(s.x), split: withGranularity(s.split) };
  if (cat?.fields.length) {
    const groups = groupsOf(cat);
    const day = cat.fields.some((f) => f.id === "date");
    const byDay: Dimension | null = day ? { field: "date", granularity: "month" } : null;
    const other = (x: Dimension | null): Dimension | null => {
      const id = groups.find((g) => g !== x?.field);
      return id ? { field: id } : null;
    };
    // What names a day that went stays as it is, for the editor to say it and to be right again if it comes back.
    if (!day && s.period.kind === "all") s = { ...s, compare: "none" };
    if (s.kind !== "number" && !s.x)
      s = { ...s, x: CATEGORY_KINDS.has(s.kind) ? (other(null) ?? byDay) : (byDay ?? other(null)) };
    const same =
      s.x?.field === s.split?.field &&
      (s.x?.granularity ?? null) === (s.split?.granularity ?? null);
    if (s.split && same) s = { ...s, split: other(s.x) };
    if (s.kind === "stacked_bar" && !s.split) {
      // Its only column, already across: each bar is a month instead.
      const split = other(s.x);
      s = split ? { ...s, split } : { ...s, x: byDay ?? s.x, split: byDay ? s.x : null };
    }
  }
  return s.split ? { ...s, compare: "none" } : s;
}

/** Keeps a definition coherent after one change (the kind, the axis, the split...). `cat`: its catalogue. */
export function normalize(spec: ChartSpec, cat?: ChartCatalog | null): ChartSpec {
  return settled(isOfCollection(spec) ? ofColumns(spec, cat) : ofMoney(spec));
}

function ofMoney(spec: ChartSpec): ChartSpec {
  let s: ChartSpec =
    spec.kind === "number"
      ? { ...spec, x: null, split: null, top: null, drilldown: false, sort: "auto" }
      : { ...spec, x: withGranularity(spec.x ?? defaultX(spec.kind)) };
  if (!SPLIT_KINDS.has(s.kind) && s.split) s = { ...s, split: null };
  if (s.kind === "stacked_bar" && !s.split) {
    s = { ...s, split: { field: s.x?.field === "group" ? "category" : "group" } };
  }
  const split = withGranularity(s.split);
  if (split) {
    const x = s.x;
    const clash =
      x != null &&
      x.field === split.field &&
      (x.granularity ?? null) === (split.granularity ?? null);
    s = {
      ...s,
      split: clash ? { field: split.field === "group" ? "category" : "group" } : split,
      compare: "none",
    };
  }
  return s;
}

/** What holds whatever it counts. */
function settled(spec: ChartSpec): ChartSpec {
  let s = spec;
  if (s.kind === "donut" && s.compare !== "none") s = { ...s, compare: "none" };
  if (s.x?.field === "date" && s.top != null) s = { ...s, top: null };
  // An empty box is not a number of months: it stays empty, and the editor says so (chartProblems.ts).
  const p = s.period;
  const period: Period =
    p.kind === "last_months"
      ? { kind: p.kind, months: p.months === undefined ? 12 : p.months }
      : p.kind === "last_days"
        ? { kind: p.kind, days: p.days === undefined ? 30 : p.days }
        : p.kind === "range"
          ? { kind: p.kind, start: p.start ?? null, end: p.end ?? null }
          : { kind: p.kind };
  return { ...s, period };
}

/**
 * A definition being edited: `spec`, the coherent one that is shown and saved, and `meant`, everything chosen so far,
 * also what the kind now on does not use. A look at «Cifra» and back leaves the chart as it was (problem 77).
 */
export interface Editing {
  spec: ChartSpec;
  meant: ChartSpec;
}
export const editingOf = (spec: ChartSpec): Editing => ({ spec, meant: spec });

/** One change, made on what is shown: only what it touched is chosen anew. */
export function edited(
  e: Editing,
  change: (s: ChartSpec) => ChartSpec,
  cat?: ChartCatalog | null,
): Editing {
  const next = change(e.spec);
  const touched = (Object.keys({ ...e.spec, ...next }) as (keyof ChartSpec)[]).filter(
    (k) => JSON.stringify(next[k]) !== JSON.stringify(e.spec[k]),
  );
  const meant = { ...e.meant, ...Object.fromEntries(touched.map((k) => [k, next[k]])) };
  return { spec: normalize(meant, cat), meant };
}

export const OPS = [
  "in",
  "not_in",
  "prefix",
  "not_prefix",
  "contains",
  "not_contains",
  "gte",
  "lte",
  "empty",
  "not_empty",
] as const;

/** Ops whose values are a list of options ("es", "empieza por"); the others take a text, a number or nothing. */
export const LIST_OPS = new Set(["in", "not_in", "prefix", "not_prefix"]);

/** `kind`, the field's in the catalogue: a number is «mayor o igual que», a day «desde». */
export function opLabel(t: T, field: string, op: string, kind?: string): string {
  if ((field === "amount" || kind === "number") && (op === "gte" || op === "lte"))
    return t(`op.amount.${op}`);
  if (field === "category" && (op === "prefix" || op === "not_prefix"))
    return t(`op.category.${op}`);
  return (OPS as readonly string[]).includes(op) ? t(`op.${op}`) : op;
}

export const needsValues = (op: string) => op !== "empty" && op !== "not_empty";

/** The filters that say something: one still waiting for its value filters nothing, and the server refuses it. */
export const givenFilters = (filters: readonly ChartFilterRule[]) =>
  filters.filter((f) => !needsValues(f.op) || f.values.length > 0);

/** A new filter on `field` with its first operation. */
export const newRule = (field: string, catalog: ChartCatalog): ChartFilterRule => ({
  field,
  op: catalog.fields.find((f) => f.id === field)?.ops[0] ?? "in",
  values: [],
});

export function periodLabel(t: T, p: Period): string {
  switch (p.kind) {
    case "last_months":
      return t("period.last_months", { n: p.months ?? 12 });
    case "last_days":
      return t("period.last_days", { n: p.days ?? 30 });
    case "range":
      return t("period.range", { start: p.start ?? "?", end: p.end ?? "?" });
    case "this_month":
    case "last_month":
    case "this_year":
    case "last_year":
    case "all":
      return t(`period.${p.kind}`);
    default:
      return p.kind;
  }
}

/** One line for the chart list: "Barras · Gasto · por mes · Últimos 12 meses · 2 filtros". */
export function describe(t: T, spec: ChartSpec, catalog: ChartCatalog | null): string {
  const label = (items: { id: string; label: string }[] | undefined, id: string) =>
    items?.find((i) => i.id === id)?.label ?? id;
  const parts = [label(catalog?.kinds, spec.kind), label(catalog?.measures, spec.measure)];
  if (spec.x) {
    const field = catalog?.fields.find((f) => f.id === spec.x?.field)?.label ?? spec.x.field;
    const by =
      spec.x.field === "date"
        ? label(catalog?.granularities, spec.x.granularity ?? "month")
        : field;
    parts.push(t("describe.by", { what: by.toLowerCase() }));
  }
  if (spec.split) {
    const field =
      catalog?.fields.find((f) => f.id === spec.split?.field)?.label ?? spec.split.field;
    parts.push(t("describe.series", { what: field.toLowerCase() }));
  }
  parts.push(periodLabel(t, spec.period));
  if (spec.compare !== "none") parts.push(label(catalog?.compares, spec.compare).toLowerCase());
  if (spec.filters.length) parts.push(t("describe.filters", { n: spec.filters.length }));
  return parts.join(" · ");
}
