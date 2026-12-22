/**
 * What a row added to a filtered view starts with (task 219): the values its filter asks for, so the view shows it. A
 * rule that says no single value («mayor que 10», «no es Hecha») gives none; a group joined by «o» needs one rule only.
 */
import { checkValue, type FieldDef } from "@boni/entities";
import { type DatabaseFilter, type FilterItem, isFilterGroup, spanOf } from "@boni/views";
import { type DataField, type DataType, type DataValue, fieldEditable } from "./agent.ts";
import { deviceZone, fromLocalInput } from "./clock.ts";

/** The value a rule asks of its field; undefined when it names none. */
function asked(f: DataField, r: DatabaseFilter, today: string): DataValue | undefined {
  if (r.op === "checked") return f.type === "checkbox" ? true : undefined;
  if (r.value === undefined || r.value === "") return undefined;
  const text = String(r.value);
  if (r.op === "contains")
    return f.type === "multiselect"
      ? [text]
      : f.type === "text" || f.type === "longtext"
        ? text
        : undefined;
  if (r.op !== "is") return undefined;
  switch (f.type) {
    case "number":
    case "duration": {
      const n = Number(r.value);
      return Number.isFinite(n) ? n : undefined;
    }
    case "date":
    case "datetime": {
      // A month or a period (a page's control): today when it is in it, else its first day.
      const span = spanOf(text);
      const day =
        text === "today"
          ? today
          : span
            ? today >= span.start && today <= span.end
              ? today
              : span.start
            : text;
      // Its day at noon: the same day in the zones around.
      return f.type === "date" ? day : (fromLocalInput(`${day}T12:00`, deviceZone()) ?? undefined);
    }
    case "relation":
      return f.relation?.many ? [text] : text;
    case "select":
      return f.options?.some((o) => o.id === text) ? text : undefined;
    case "text":
    case "longtext":
    case "email":
    case "url":
    case "phone":
    case "time":
      return text;
    default:
      return undefined;
  }
}

/** The values for a new row of `type` under `rules` (the page's values already in them). */
export function newRowValues(
  type: DataType,
  rules: readonly FilterItem[] | undefined,
  today: string,
): Record<string, DataValue> {
  const out: Record<string, DataValue> = {};
  // Boni's own collections make their rows from what they stand for, not from values.
  if (type.system) return out;
  const take = (r: DatabaseFilter): boolean => {
    const f = type.fields.find((x) => x.id === r.field);
    if (!f || !fieldEditable(type, f.id)) return false;
    const v = asked(f, r, today);
    // One the field would refuse (a value taken out of the list, half an address) leaves the row without it.
    if (v === undefined || !checkValue(f as FieldDef, v).ok) return false;
    const had = out[f.id];
    // Two «contiene» on the same list of values: both.
    if (Array.isArray(had) && Array.isArray(v)) out[f.id] = [...new Set([...had, ...v])];
    else if (had === undefined) out[f.id] = v;
    return true;
  };
  for (const x of rules ?? [])
    if (!isFilterGroup(x)) take(x);
    else if (x.join === "and") for (const r of x.rules) take(r);
    else x.rules.some(take);
  return out;
}
