/**
 * What a row added to a filtered view starts with (task 219): the values its filter asks for, so the view shows it. A
 * rule that says no single value («mayor que 10», «no es Hecha») gives none; a group joined by «o» needs one rule only.
 */
import { checkValue, type FieldDef } from "@boni/entities";
import {
  type DatabaseFilter,
  daysAsked,
  type FilterItem,
  isFilterGroup,
  spanOf,
} from "@boni/views";
import { type DataField, type DataType, type DataValue, fieldEditable } from "./agent.ts";
import { deviceZone, fromLocalInput } from "./clock.ts";
import type { FormComponent, Json, Option } from "./contract.ts";
import { fold } from "./formLogic.ts";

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
      // Several days (a page's control, «esta semana», two dates): today when it is one of them, else the first.
      const days = daysAsked(text, today);
      const span = spanOf(days);
      const day = !span ? days : today >= span.start && today <= span.end ? today : span.start;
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

/**
 * What the form that makes the records of `type` (`DataType.form`) starts with for a row that would start with `row`:
 * each field of the form takes its column's, known by its id or its key. A choice takes only what it offers
 * (`options`, by source), by a record's or an option's name too (`nameOf`); an amount, nothing: its sign is asked apart.
 */
export function formStart(
  form: FormComponent,
  type: DataType,
  row: Readonly<Record<string, DataValue>>,
  options: Readonly<Record<string, readonly Option[]>>,
  nameOf: (id: string) => string | undefined,
): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const f of form.fields) {
    const column =
      type.fields.find((c) => c.id === f.id) ?? type.fields.find((c) => c.key === f.id);
    const v = column && row[column.id];
    if (!column || v === undefined || v === null || v === "") continue;
    const offered = "source" in f && f.source ? options[f.source] : "options" in f ? f.options : [];
    const chosen = (id: string) => {
      const name = column.options?.find((o) => o.id === id)?.name ?? nameOf(id);
      const one =
        offered?.find((o) => o.value === id) ??
        offered?.find((o) => name && fold(o.value) === fold(name));
      // Of a relation with a field of its own, what is chosen is the record: one past those a list gives at once too.
      return one?.value ?? (f.id === column.id ? id : undefined);
    };
    if (f.type === "date" && column.type === "date") out[f.id] = String(v);
    else if (f.type === "text") out[f.id] = String(v);
    else if (f.type === "choice") {
      const one = chosen(String(Array.isArray(v) ? v[0] : v));
      if (one !== undefined) out[f.id] = one;
    } else if (f.type === "multi_choice") {
      const some = (Array.isArray(v) ? v : [v]).flatMap((x) => chosen(String(x)) ?? []);
      if (some.length) out[f.id] = some;
    }
  }
  return out;
}
