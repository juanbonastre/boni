import type { Entity, FieldDef, TypeDef } from "@boni/entities";
import { type Profile, timeKey } from "./chart.ts";
import { chartWords } from "./chartWords.ts";
import { currencyOf, EURO } from "./currency.ts";
import { type Day, wallClock } from "./dates.ts";
import { pySum } from "./pyround.ts";

/**
 * The chart engine over any entity type (docs/nucleo.md, 8): a profile built from the type's schema.
 * The X axis or a split can be any field (a select by its options, a relation by the titles it points
 * to, multi-valued fields count once per value); the date field chosen is the time axis. Measures:
 * `count`, `sum:<field>` and `avg:<field>` over a number field (a money field by its amount).
 * Money movements keep their own profile (money.ts): "spending" is more than a sum.
 */

export interface EntityProfileOptions {
  /** The date (or datetime) field that places an entity in time; "" for a type without one (every entity
   * counts, only the period "all" means anything). */
  dateField: string;
  /** The person's IANA zone: the day (and so the week, the month) a date-time counts in. */
  zone: string;
  /** Titles of related entities, for labels ("" when unknown). */
  titleOf?: (id: string) => string | null;
  /** The field that plays the amount's part, when it is not the collection's own that says it (her mother's: D-20). */
  amount?: string;
  /** The currency its amounts are added up in, euros when not said: one in another is left out, and said (D-86). */
  currency?: string;
}

/** The field of money a measure adds up or averages, if it is one: a money field, or the number that is the amount. */
export function moneyMeasured(def: TypeDef, measure: string, amount?: string): FieldDef | null {
  const [fn, id] = measure.split(":");
  const f = fn === "count" ? undefined : def.fields.find((x) => x.id === id);
  return f && (f.type === "money" || f.id === (amount ?? def.roles?.amount)) ? f : null;
}

const asDay = (v: unknown, zone: string): Day | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? wallClock(v, zone).day : null;

function numberOf(f: FieldDef | undefined, v: unknown): number | null {
  if (!f) return null;
  if (f.type === "number" || f.type === "duration") return typeof v === "number" ? v : null;
  if (f.type === "money" && v && typeof v === "object" && "amount" in v)
    return (v as { amount: number }).amount;
  return null;
}

export function entityProfile(def: TypeDef, o: EntityProfileOptions): Profile<Entity> {
  const field = (id: string) => def.fields.find((f) => f.id === id);
  const isNumber = (id: string) => ["number", "money", "duration"].includes(field(id)?.type ?? "");
  const parseMeasure = (m: string): [string, FieldDef | undefined] => {
    const [fn = "count", id = ""] = m.split(":");
    return [fn, field(id)];
  };
  const currency = o.currency ?? EURO;
  /** Whether a record takes part in a measure, whatever its currency; and whether that is another than the measure's. */
  const takesPart = (e: Entity, m: string) => {
    if (e.deleted !== undefined) return false;
    const [fn, f] = parseMeasure(m);
    return fn === "count" || !f || numberOf(f, e.values[f.id]) !== null;
  };
  const foreign = (e: Entity, m: string) => {
    const f = moneyMeasured(def, m, o.amount);
    return !!f && currencyOf(def.fields, e.values, e.values[f.id]) !== currency;
  };
  return {
    day: (e) =>
      o.dateField ? (asDay(e.values[o.dateField], o.zone) ?? "0000-01-01") : "2000-01-01",
    dated: (e) => !o.dateField || asDay(e.values[o.dateField], o.zone) !== null,
    values(e, id) {
      if (id === "date") return [asDay(e.values[o.dateField], o.zone) ?? ""];
      const v = e.values[id];
      // A box nobody ticked yet is not ticked, as its cell shows it.
      if (field(id)?.type === "checkbox") return [String(v === true)];
      if (v === null || v === undefined || v === "") return [""];
      if (Array.isArray(v)) return v.length ? v.map(String) : [""];
      if (typeof v === "object") return [String((v as { amount?: number }).amount ?? "")];
      return [String(v)];
    },
    folded: new Set(def.fields.filter((f) => f.type === "text").map((f) => f.id)),
    pathLike: new Set(),
    number: (e, id) => numberOf(field(id), e.values[id]),
    isNumber,
    labeler(id, _keys, words = chartWords("es")) {
      const f = field(id);
      return (k) => {
        if (!k) return "(vacío)";
        if (f?.type === "checkbox") return k === "true" ? words.yes : words.no;
        if (f?.options) return f.options.find((x) => x.id === k)?.name ?? k;
        if (f?.type === "relation") {
          const title = o.titleOf?.(k);
          return title === null ? words.purged : title || k;
        }
        return k;
      };
    },
    measure(m, recs) {
      const [fn, f] = parseMeasure(m);
      if (fn === "count" || !f) return recs.length;
      const nums = recs
        .map((e) => numberOf(f, e.values[f.id]))
        .filter((n): n is number => n !== null);
      const total = pySum(nums);
      return fn === "avg" ? (nums.length ? total / nums.length : 0) : total;
    },
    relevant: (e, m) => takesPart(e, m) && !foreign(e, m),
    leftOut: (e, m) => takesPart(e, m) && foreign(e, m),
    unit: (m) => {
      const [fn, f] = parseMeasure(m);
      if (fn === "count") return "";
      // A collection of money keeps its amount as a number too: it is money all the same.
      return moneyMeasured(def, m, o.amount) ? currency : f?.type === "duration" ? "min" : "";
    },
    allStart: "2000-01-01",
    isAverage: (m) => m.startsWith("avg:"),
  };
}

/** Months ("YYYY-MM") that have any entity, for the engine's gaps. */
export const entityMonths = (entities: Entity[], dateField: string, zone: string) =>
  new Set(
    entities
      .map((e) => asDay(e.values[dateField], zone))
      .filter((d): d is Day => d !== null)
      .map((d) => timeKey(d, "month")),
  );
