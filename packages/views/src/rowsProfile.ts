import { type Entity, rolesOf, type TypeDef } from "@boni/entities";
import { type ChartSpec, matches } from "./chart.ts";
import { currencyOf, mainCurrency } from "./currency.ts";
import { entityProfile, moneyMeasured } from "./entities.ts";

/** How a chart reads the rows of a collection, a page's (blockData.ts) and a saved one's (collectionChart.ts) alike. */

/**
 * The date field a chart places rows by: the one it names, else the collection's day (its `date` or `start` role,
 * her mother's when inherited: D-20), else its first date field ("" when it has none).
 */
export function dayField(
  def: TypeDef,
  types: Readonly<Record<string, TypeDef>> = { [def.id]: def },
  chosen?: string,
): string {
  if (chosen) return chosen;
  const roles = rolesOf({ types }, def.id);
  const day = roles.date ?? roles.start;
  // Only among the shown, as the panel lists them (`catalogueData`): what it says is what is used.
  const dates = def.fields.filter(
    (f) => (f.type === "date" || f.type === "datetime") && !f.archived && !f.hidden,
  );
  return (dates.find((f) => f.id === day) ?? dates[0])?.id ?? "";
}

/**
 * How a chart reads its rows. Its amounts are in the currency most of the rows it filters are in, whatever its period, so
 * that it does not change from one month to the next: the rest are left out and it says how many (D-86, task 277).
 */
export function chartProfile(
  def: TypeDef,
  types: Readonly<Record<string, TypeDef>>,
  spec: ChartSpec,
  rows: readonly Entity[],
  o: { dateField: string; zone: string; titleOf?: (id: string) => string | null },
) {
  const amount = rolesOf({ types }, def.id).amount;
  const read = { ...o, ...(amount ? { amount } : {}) };
  const plain = entityProfile(def, read);
  const f = moneyMeasured(def, spec.measure ?? "count", amount);
  if (!f) return plain;
  const currency = mainCurrency(
    rows
      .filter(
        (e) =>
          e.deleted === undefined &&
          plain.number(e, f.id) !== null &&
          (spec.filters ?? []).every((rule) => matches(plain, e, rule)),
      )
      .map((e) => currencyOf(def.fields, e.values, e.values[f.id])),
  );
  return entityProfile(def, { ...read, currency });
}
