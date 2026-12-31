import type { Entity, FieldType, TypeDef } from "@boni/entities";
import {
  type ChartData,
  type ChartSpec,
  chartRecords,
  computeChart,
  type FilterRule,
  validate,
} from "./chart.ts";
import type { ChartLang } from "./chartWords.ts";
import type { DayClock } from "./dates.ts";
import { entityMonths, entityProfile } from "./entities.ts";
import { chartProfile, dayField } from "./rowsProfile.ts";

/**
 * A saved chart of any of the user's collections (D-178): the ones on Inicio, in a page and in the widgets. It names its
 * collection and its columns by their ids, and counts with the engine of the pages' blocks (blockData.ts), so both give
 * the same numbers. The chart of the money, which knows what spending is, has no collection (money.ts).
 */
export interface CollectionChart extends ChartSpec {
  collection: string;
  /** The day its periods go by; none chosen, the collection's own. */
  date?: string;
}

/** How many rows there are. Not «count», the money's purchases: an app from before it would take one for the other. */
export const ROWS = "rows";

/** What a chart may do with a column, by its kind: put its values apart, filter by it and add it up. */
interface Use {
  group: boolean;
  ops: readonly FilterRule["op"][];
  adds: boolean;
}
const LIST: Use = { group: true, ops: ["in", "not_in", "empty", "not_empty"], adds: false };
const TEXT: Use = {
  group: true,
  ops: ["contains", "not_contains", "empty", "not_empty"],
  adds: false,
};
const NUMBER: Use = { group: false, ops: ["gte", "lte"], adds: true };
const USES: Partial<Record<FieldType, Use>> = {
  select: LIST,
  multiselect: LIST,
  relation: LIST,
  checkbox: { ...LIST, ops: ["in", "not_in"] },
  text: TEXT,
  url: TEXT,
  email: TEXT,
  phone: TEXT,
  longtext: { ...TEXT, group: false },
  number: NUMBER,
  money: NUMBER,
  duration: NUMBER,
};
export const chartUse = (type: string): Use | null => USES[type as FieldType] ?? null;
export const isChartDay = (type: string) => type === "date" || type === "datetime";

/** Why a chart cannot be made: its collection is gone, or a column or an option it names. */
export type ChartGone = "collection" | "column";

/** What a chart names that is no longer there: said, never another chart in its place. */
export function chartGone(
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
): ChartGone | null {
  const def = types[spec.collection];
  if (!def || def.system || def.archived) return "collection";
  const shown = new Map(
    def.fields.filter((f) => !f.archived && !f.hidden).map((f) => [f.id, f] as const),
  );
  if (spec.date && !isChartDay(shown.get(spec.date)?.type ?? "")) return "column";
  const day = dayField(def, types, spec.date);
  const use = (id: string) => chartUse(shown.get(id)?.type ?? "");
  const [fn, of = ""] = (spec.measure ?? ROWS).split(":");
  if (fn !== ROWS && !((fn === "sum" || fn === "avg") && use(of)?.adds)) return "column";
  for (const d of [spec.x, spec.split])
    if (d && !(d.field === "date" ? day : use(d.field)?.group)) return "column";
  if (!day && spec.period.kind !== "all") return "column";
  for (const f of spec.filters ?? []) {
    if (f.field === "date") {
      if (!day) return "column";
      continue;
    }
    if (!use(f.field)?.ops.includes(f.op)) return "column";
    // One of several gone, the rest still say something; with none left it would count nothing, as if that were so.
    const options = shown.get(f.field)?.options;
    if (f.op === "in" && options && !f.values?.some((v) => options.some((o) => o.id === v)))
      return "column";
  }
  return null;
}

type Read = DayClock & { titleOf?: (id: string) => string | null; lang?: ChartLang };

/** The engine's own words for it. */
const engine = (spec: CollectionChart): ChartSpec => ({
  ...spec,
  measure: !spec.measure || spec.measure === ROWS ? "count" : spec.measure,
  // Its points open the rows they count: a collection has no groups of its categories to go through.
  drilldown: false,
});

/** What is wrong with how it is put together (`SpecError`), its collection's columns aside (`chartGone`). */
export const checkCollectionChart = (spec: CollectionChart, def: TypeDef): void =>
  validate(entityProfile(def, { dateField: "", zone: "UTC" }), engine(spec));

const ready = (
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
  rows: readonly Entity[],
  o: Read,
) => {
  const def = types[spec.collection] as TypeDef;
  const dateField = dayField(def, types, spec.date);
  const s = engine(spec);
  const profile = chartProfile(def, types, s, rows, {
    dateField,
    zone: o.zone,
    ...(o.titleOf ? { titleOf: o.titleOf } : {}),
  });
  return { s, profile, dateField };
};

/** Its numbers, over the rows given (its collection's and those of the ones under it); `chartGone` asked first. */
export function computeCollectionChart(
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
  rows: Entity[],
  o: Read,
): ChartData {
  const { s, profile, dateField } = ready(spec, types, rows, o);
  const data = computeChart(profile, s, rows, {
    today: o.today,
    monthsWithData: dateField ? entityMonths(rows, dateField, o.zone) : new Set(),
    ...(o.lang ? { lang: o.lang } : {}),
  });
  // By its own name: «count», the engine's, is the money's purchases to an app.
  return { ...data, measure: spec.measure ?? ROWS };
}

/** The rows it counts, or one of its points', the last ones first: they add up to it. */
export function collectionChartRows(
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
  rows: Entity[],
  o: Read & { point?: string | null },
): Entity[] {
  const { s, profile } = ready(spec, types, rows, o);
  return chartRecords(profile, s, rows, {
    today: o.today,
    monthsWithData: new Set(),
    point: o.point ?? null,
  });
}

/** The column its days are of; "" with none. */
export const collectionChartDay = (
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
): string => dayField(types[spec.collection] as TypeDef, types, spec.date);

/** The columns it reads, by their ids. */
export function collectionChartFields(
  spec: CollectionChart,
  types: Readonly<Record<string, TypeDef>>,
): string[] {
  return [
    ...new Set(
      [
        collectionChartDay(spec, types),
        spec.measure?.split(":")[1],
        spec.x?.field,
        spec.split?.field,
        ...(spec.filters ?? []).map((f) => f.field),
      ].filter((f): f is string => !!f && f !== "date"),
    ),
  ];
}
