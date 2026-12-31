/**
 * A filter as a model writes it (`where`), by field names and option names, turned into the rules of a view, by ids: what
 * `screen.filter` opens a collection with and what `entities.query` and `entities.aggregate` read by, so both keep the
 * same rows (docs/sistema.md §4.7).
 */
import { branch, type FieldDef, isDay } from "@boni/entities";
import {
  boxSaid,
  type DatabaseFilter,
  FILTER_OPS,
  type FilterItem,
  filterRulesOf,
  isDayRange,
  spanOf,
} from "@boni/views";
import type { Plan } from "./plan.ts";
import { fieldByName, namedValue, typeByKey } from "./schemaNames.ts";
import { ToolError } from "./toolError.ts";
import type { ReadStore } from "./tools.ts";

/** Rules one filter may have. */
const MAX_RULES = 10;

/** How `where` is written, for the planner: the same words in every tool that takes one. */
export const WHERE_DESCRIBE =
  'by field names and option names, all holding ("or": one of its rules holds); ops: is, is_not, contains, not_contains, before, after, on_or_before, on_or_after (is and these take a date "YYYY-MM-DD", "YYYY-MM-DD/YYYY-MM-DD", "today", "this_week", "this_month", "next_7_days" or "last_7_days"), gt, lt; and with true for a value: empty, not_empty and, of a checkbox, checked or unchecked ({"field": {"unchecked": true}})';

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
const DAYS = new Set(["date", "datetime"]);
const NUMBERS = new Set(["number", "money", "duration"]);
const ORDER = new Set(["before", "after", "on_or_before", "on_or_after"]);
/** One day, or a moment of it. */
const isMoment = (v: unknown): boolean =>
  typeof v === "string" && isDay(v.slice(0, 10)) && /^([T ]\d{2}:\d{2}.*)?$/.test(v.slice(10));
/** A day, some days, or a range of them by name. */
const isDays = (v: unknown): boolean =>
  isMoment(v) || v === "today" || isDayRange(v) || spanOf(v) !== null;
const isNumber = (v: unknown): boolean =>
  (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) &&
  Number.isFinite(Number(v));
/** The op that says the contrary, for one that takes no value and was given false. */
const CONTRARY: Readonly<Record<string, string>> = {
  empty: "not_empty",
  not_empty: "empty",
  checked: "unchecked",
  unchecked: "checked",
};
/** Whether a field has an option called as an op is: then the word alone is that option. */
const isOption = (f: FieldDef, word: unknown): boolean =>
  (f.options ?? []).some((o) => o.name.toLowerCase() === word);

/** The op a value means where «is» was written: of a box, how it is; of any other, that it holds nothing. */
function wordOf(f: FieldDef, value: unknown): string | null {
  if (value === null) return "empty";
  if (f.type === "checkbox") {
    const box = boxSaid(value);
    if (box !== undefined) return box ? "checked" : "unchecked";
    return value === "empty" || value === "not_empty" ? value : null;
  }
  // An option called «empty» is that option, and a text may be that very word.
  if (isOption(f, value)) return null;
  return value === "not_empty" || (value === "empty" && !TEXT.has(f.type)) ? value : null;
}

/** Whether what came with an op that takes no value agrees with it, or says the contrary; null when it is neither. */
function agrees(op: string, value: unknown): boolean | null {
  if (value === undefined || value === null || value === "" || value === op) return true;
  if (value === true || value === "true" || value === 1) return true;
  return value === false || value === "false" ? false : null;
}

/**
 * One rule as models write it, as the op and the value it means (D-156): an op that takes no value may come as the value
 * of «is» or as `{"op": "unchecked"}`; a box may be said by its value; null is empty. What it cannot tell is refused.
 */
function asRule(f: FieldDef, op: string, value: unknown): [string, unknown] {
  if (op === "is" || op === "is_not") {
    const word = wordOf(f, value);
    return word === null ? [op, value] : asRule(f, word, op === "is");
  }
  // «{"fecha": {"next_7_days": true}}»: the days are what it is.
  if (DAYS.has(f.type) && value === true && isDays(op)) return ["is", op];
  if (!NO_VALUE.has(op)) return [op, value];
  const yes = agrees(op, value);
  if (yes === null) throw new ToolError("bad-value");
  const said = yes ? op : (CONTRARY[op] as string);
  if (f.type !== "checkbox") return [said, null];
  // A box nobody ever ticked is empty, and one unticked says nothing more.
  return [said === "empty" ? "unchecked" : said === "not_empty" ? "checked" : said, null];
}

/** What a field's part of a filter says: each op with its value, `{"op": x, "value": y}` too. */
function opsSaid(f: FieldDef, spec: unknown): [string, unknown][] {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    // Of a text or a list, a value alone is part of it, but for the words that say it holds something or nothing.
    const part = TEXT.has(f.type) || LISTS.has(f.type);
    const word = spec === null || (!isOption(f, spec) && wordOf(f, spec) !== null);
    return [[part && !word ? "contains" : "is", spec]];
  }
  const { op, value, ...rest } = spec as Record<string, unknown>;
  if (typeof op !== "string" || Object.keys(rest).length) return Object.entries(spec);
  if (value !== undefined) return [[op, value]];
  return [[op, NO_VALUE.has(op) || isDays(op) ? true : value]];
}

/** Whether an operation fits a field's type and its value's form: a day for «before», a number for «gt»… */
function fits(f: FieldDef, op: string, value: unknown): boolean {
  // A box is one or the other (`asRule` says which); no other op reads it.
  if (f.type === "checkbox" || op === "checked" || op === "unchecked")
    return f.type === "checkbox" && (op === "checked" || op === "unchecked");
  if (NO_VALUE.has(op)) return true;
  if (ORDER.has(op)) return DAYS.has(f.type) && isDays(value);
  if (op === "gt" || op === "lt") return NUMBERS.has(f.type) && isNumber(value);
  const part = op === "contains" || op === "not_contains";
  if (DAYS.has(f.type)) return part ? /^\d{4}(-\d{2}){0,2}$/.test(String(value)) : isDays(value);
  // A list of days holds one or not: none of the ranges is read there.
  if (f.type === "dates") return isMoment(value);
  // An amount may say its currency («7 EUR»).
  if (f.type === "money" && !part && typeof value === "string")
    return isNumber(value.replace(/ [A-Z]{3}$/, ""));
  return !NUMBERS.has(f.type) || isNumber(value);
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
  return opsSaid(f, spec).map(([saidOp, saidValue]): DatabaseFilter => {
    const [op, value] = asRule(f, saidOp, saidValue);
    if (!(FILTER_OPS as readonly string[]).includes(op)) throw new ToolError("unknown-op");
    // «octubre» as a day, «before» on a text: refused, never a filter that quietly shows nothing.
    if (!fits(f, op, value)) throw new ToolError("bad-value");
    return NO_VALUE.has(op)
      ? { field: f.id, op: op as DatabaseFilter["op"] }
      : { field: f.id, op: op as DatabaseFilter["op"], value: ruleValue(store, f, value) };
  });
}

/** What is wrong in how a filter is written, not in what it asks for: a model told of it writes it well. */
const ILL_WRITTEN = new Set(["unknown-op", "bad-value", "bad-argument"]);

/**
 * The filters of a plan that would stop its run half way for how they are written (D-156): said before anything runs, so
 * the plan is made again with it, as with any other that is not valid. A value or a field there is none of is not one of
 * these (the same plan may add it), nor what a step that may not run asks.
 */
export function whereErrors(store: ReadStore, plan: Plan): string[] {
  return plan.steps.flatMap((s, i) => {
    if (s.op !== "call" || s.when || !s.args.where || !("lit" in s.args.where)) return [];
    const of = s.args.type ?? s.args.collection;
    if (!of || !("lit" in of) || typeof of.lit !== "string") return [];
    try {
      filterRules(store, of.lit, s.args.where.lit);
      return [];
    } catch (e) {
      if (!(e instanceof ToolError)) throw e;
      return ILL_WRITTEN.has(e.code) ? [`steps[${i}].where: ${e.code}`] : [];
    }
  });
}

/** The fields a filter compares, each once. */
export const comparedFields = (items: readonly FilterItem[]): string[] => [
  ...new Set(filterRulesOf(items).map((r) => r.field)),
];
