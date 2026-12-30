/**
 * A filter as a model writes it (`where`), by field names and option names, turned into the rules of a view, by ids: what
 * `screen.filter` opens a collection with and what `entities.query` and `entities.aggregate` read by, so both keep the
 * same rows (docs/sistema.md §4.7).
 */
import { branch, type FieldDef, isDay } from "@boni/entities";
import {
  type DatabaseFilter,
  FILTER_OPS,
  type FilterItem,
  filterRulesOf,
  isDayRange,
} from "@boni/views";
import { fieldByName, namedValue, type ReadStore, ToolError, typeByKey } from "./tools.ts";

/** Rules one filter may have. */
const MAX_RULES = 10;

/** How `where` is written, for the planner: the same words in every tool that takes one. */
export const WHERE_DESCRIBE =
  'by field names and option names, all holding ("or": one of its rules holds); ops: is, is_not, contains, not_contains, before, after, on_or_before, on_or_after (is and these take a date "YYYY-MM-DD", "YYYY-MM-DD/YYYY-MM-DD", "today", "this_week", "this_month", "next_7_days" or "last_7_days"), gt, lt, empty, not_empty, checked, unchecked';

/** A value of a rule as the view keeps it: an option by its id, a related record by its id. */
function ruleValue(store: ReadStore, f: FieldDef, v: unknown): string | number {
  if (typeof v !== "string" && typeof v !== "number") throw new ToolError("unknown-value");
  if (f.type === "select" || f.type === "multiselect" || f.type === "relation") {
    // An option or a record named as everywhere else (D-103): one it is not, or may be several, is refused.
    const id = namedValue(store, f, v);
    const s = f.type === "relation" && typeof id === "string" ? store.get(id) : null;
    const there = f.relation
      ? !!s && branch(store.schema(), f.relation.target).includes(s.entity.type)
      : f.options?.some((o) => o.id === id);
    if (!there) throw new ToolError("unknown-value");
    return id as string;
  }
  if (typeof v === "string" && v.length > 200) throw new ToolError("bad-argument");
  return v;
}
const TEXT = new Set(["text", "longtext", "url", "email", "phone"]);
const LISTS = new Set(["multiselect", "relation", "dates"]);
const NO_VALUE = new Set(["empty", "not_empty", "checked", "unchecked"]);
const DAYS = new Set(["date", "datetime", "dates"]);
const NUMBERS = new Set(["number", "money", "duration"]);
/** Whether an operation fits a field's type and its value's form: a day for «before», a number for «gt»… */
function fits(f: FieldDef, op: string, value: unknown): boolean {
  if (op === "checked" || op === "unchecked") return f.type === "checkbox";
  if (op === "before" || op === "after" || op === "on_or_before" || op === "on_or_after")
    return (
      DAYS.has(f.type) &&
      typeof value === "string" &&
      (isDay(value.slice(0, 10)) || value === "today" || isDayRange(value))
    );
  if (op === "gt" || op === "lt")
    return (
      NUMBERS.has(f.type) && (typeof value === "number" || /^-?\d+(\.\d+)?$/.test(String(value)))
    );
  return true;
}

/**
 * A filter as the model writes it, by field names: `{"categoria": "Restaurantes", "fecha": {"after": "2026-09-30",
 * "before": "2026-11-01"}}` (a value alone is «is», «contains» for text and lists), into the view's rules, by ids.
 * `"or": [{"categoria": "Restaurantes"}, {"categoria": "Supermercado"}]` is a group (task 75): one of its rules, each
 * one field and one op, must hold.
 */
export function filterRules(store: ReadStore, collection: string, where: unknown): FilterItem[] {
  const def = typeByKey(store, collection);
  if (!where || typeof where !== "object" || Array.isArray(where))
    throw new ToolError("bad-argument");
  const items: FilterItem[] = [];
  for (const [name, spec] of Object.entries(where as Record<string, unknown>)) {
    if (name === "or" && Array.isArray(spec) && !fieldByName(def, name)) {
      const rules = spec.map((one) => {
        const got = filterRules(store, collection, one);
        const r = got[0];
        if (got.length !== 1 || !r || "rules" in r) throw new ToolError("bad-argument");
        return r;
      });
      if (rules.length < 2) throw new ToolError("bad-argument");
      items.push({ join: "or", rules });
      continue;
    }
    items.push(...fieldRules(store, def, name, spec));
  }
  const n = items.reduce((sum, x) => sum + ("rules" in x ? x.rules.length : 1), 0);
  if (!n || n > MAX_RULES) throw new ToolError("bad-argument");
  return items;
}

/** One field's rules, as the model wrote them: a value alone, or an object of op to value. */
function fieldRules(
  store: ReadStore,
  def: ReturnType<typeof typeByKey>,
  name: string,
  spec: unknown,
): DatabaseFilter[] {
  const f = fieldByName(def, name);
  if (!f) throw new ToolError("unknown-field");
  const ops: [string, unknown][] =
    spec && typeof spec === "object" && !Array.isArray(spec)
      ? Object.entries(spec as Record<string, unknown>)
      : [[TEXT.has(f.type) || LISTS.has(f.type) ? "contains" : "is", spec]];
  return ops.map(([op, value]): DatabaseFilter => {
    if (!(FILTER_OPS as readonly string[]).includes(op)) throw new ToolError("unknown-op");
    // «octubre» as a day, «before» on a text: refused, never a filter that quietly shows nothing.
    if (!fits(f, op, value)) throw new ToolError("bad-value");
    return NO_VALUE.has(op)
      ? { field: f.id, op: op as DatabaseFilter["op"] }
      : { field: f.id, op: op as DatabaseFilter["op"], value: ruleValue(store, f, value) };
  });
}

/** The fields a filter compares, each once. */
export const comparedFields = (items: readonly FilterItem[]): string[] => [
  ...new Set(filterRulesOf(items).map((r) => r.field)),
];
