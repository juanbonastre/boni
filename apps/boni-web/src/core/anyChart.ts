/**
 * The chart of any of the user's collections in the editor (D-178, docs/clases.md §6, step 3e): what its columns let it
 * show, in the same shape as the server's catalogue of the money's, so that one editor builds both.
 */
import { chartUse, isChartDay, ROWS } from "@boni/views";
import type { T } from "../i18n.ts";
import type { DataField, DataType } from "./agent.ts";
import type { ChartCatalog, ChartSpec, FieldInfo } from "./contract.ts";

/** Of one of the user's collections (or of none yet, `""`), and not the money's. */
export const isOfCollection = (
  s: Pick<ChartSpec, "collection">,
): s is ChartSpec & { collection: string } => typeof s.collection === "string";

/** The collections a chart may be of: never Boni's own records. */
export const chartable = (types: readonly DataType[]) => types.filter((x) => !x.system);

export const dayColumns = (type: Pick<DataType, "fields">) =>
  type.fields.filter((f) => isChartDay(f.type));

/** The column its periods go by: the one it names, else its collection's day, else its first (`dayField`, the server's). */
export function dayColumn(type: DataType, chosen?: string | null): DataField | undefined {
  const days = dayColumns(type);
  const own = type.roles?.date ?? type.roles?.start;
  return days.find((f) => f.id === (chosen || own)) ?? (chosen ? undefined : days[0]);
}

/** What `rows`, `sum:<column>` and `avg:<column>` are called; null for one of the money's. */
export function measureName(t: T, id: string, fields: readonly DataField[]): string | null {
  const [fn = "", of] = id.split(":");
  if (fn === ROWS) return t("measure.rows");
  if (fn !== "sum" && fn !== "avg") return null;
  return t(`measure.${fn}`, { field: fields.find((f) => f.id === of)?.name ?? t("editor.gone") });
}

/** Whether its periods are to be offered; null while its columns are not known and it names none. */
export function hasPeriods(
  spec: Pick<ChartSpec, "collection" | "period">,
  cat: ChartCatalog | null,
) {
  if (!isOfCollection(spec) || (!cat && spec.period.kind !== "all")) return true;
  return cat ? cat.periods.length > 1 : null;
}

const KINDS: Record<string, string> = {
  select: "set",
  checkbox: "set",
  multiselect: "multi",
  relation: "multi",
};

function columnInfo(t: T, type: DataType, f: DataField): FieldInfo | null {
  const use = chartUse(f.type);
  if (!use) return null;
  const inline =
    f.type === "checkbox"
      ? [
          { value: "true", label: t("shown.yes") },
          { value: "false", label: t("shown.no") },
        ]
      : f.options?.map((o) => ({ value: o.id, label: o.name }));
  return {
    id: f.id,
    label: f.name,
    kind: use.adds ? "number" : (KINDS[f.type] ?? "text"),
    ops: [...use.ops],
    can_group: use.group,
    type: f.type,
    ...(inline ? { inline } : {}),
    // The records it may name are asked for by the column they are in.
    ...(f.type === "relation" ? { source: `of-${type.id}.${f.id}` } : {}),
  };
}

/**
 * What the editor offers for this chart. Of a collection not chosen yet, or gone, no column nor measure; null while the
 * collections are on their way.
 */
export function catalogOf(
  t: T,
  base: ChartCatalog | null,
  types: readonly DataType[] | null,
  spec: Pick<ChartSpec, "collection" | "date">,
): ChartCatalog | null {
  if (!base || !isOfCollection(spec)) return base;
  if (!types && spec.collection) return null;
  const type = chartable(types ?? []).find((x) => x.id === spec.collection);
  if (!type) return { ...base, fields: [], measures: [], periods: [] };
  // With the day it names gone and another there, there still are periods: which day counts is what is chosen anew.
  const day =
    dayColumn(type, spec.date) ??
    (dayColumns(type).length ? { name: t("editor.gone") } : undefined);
  const adding = type.fields.filter((f) => chartUse(f.type)?.adds);
  return {
    ...base,
    // The server's words for them are of the money's.
    kinds: base.kinds.map((k) => (k.id === "hbar" ? { ...k, help: t("editor.help.hbar") } : k)),
    fields: [
      ...(day ? [{ id: "date", label: day.name, kind: "time", ops: ["gte", "lte"] }] : []),
      ...type.fields.flatMap((f) => columnInfo(t, type, f) ?? []),
    ],
    measures: [ROWS, ...adding.map((f) => `sum:${f.id}`), ...adding.map((f) => `avg:${f.id}`)].map(
      (id) => ({ id, label: measureName(t, id, type.fields) ?? id }),
    ),
    // With no day there is no period to be in, nor another to compare it with.
    periods: day ? base.periods : base.periods.filter((p) => p.id === "all"),
    compares: day ? base.compares : base.compares.filter((c) => c.id === "none"),
  };
}
