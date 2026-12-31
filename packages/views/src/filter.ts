import { type DayClock, daysAsked, instantMs, isDayRange, spanOf, wallClock } from "./dates.ts";
import { type DatabaseFilter, FILTER_OPS, type FilterItem, isFilterGroup } from "./filterShape.ts";

/**
 * Notion's filter as the core reads it: a database view shows only the rows that match every item (a rule, or a
 * group of rules joined by «y» or «o», Notion's advanced filter), and a protection rule (what the AI sees of a part
 * of a collection) applies to the rows it matches. One function for both, so what the owner sees filtered is exactly
 * what a rule protects.
 */

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** At most this many rules in a filter, its groups' counted. */
const MAX_RULES = 20;

/** A rule; with `refs` (a page's table), its value may come `from` a control of the page instead. */
const ruleOk = (r: unknown, refs = false): boolean =>
  isObj(r) &&
  Object.keys(r).every(
    (k) => k === "field" || k === "op" || k === "value" || (refs && k === "from"),
  ) &&
  (r.from === undefined ||
    (typeof r.from === "string" && ID.test(r.from) && r.value === undefined)) &&
  typeof r.field === "string" &&
  ID.test(r.field) &&
  (FILTER_OPS as readonly unknown[]).includes(r.op) &&
  (r.value === undefined ||
    (typeof r.value === "string" && r.value.length <= 200) ||
    (typeof r.value === "number" && Number.isFinite(r.value)));

/** A group: «y» or «o» and one or more rules, one level deep (no group inside a group), closed shape. */
const groupOk = (g: unknown, refs = false): boolean =>
  isObj(g) &&
  Object.keys(g).every((k) => k === "join" || k === "rules") &&
  (g.join === "and" || g.join === "or") &&
  Array.isArray(g.rules) &&
  g.rules.length > 0 &&
  g.rules.every((r) => ruleOk(r, refs));

/**
 * Problems with a filter: a list of rules and groups (at most 20 rules in all, closed shape); empty when fine. Only a
 * page's table (`refs`) may take a rule's value `from` a control of its page; a saved view or a protection rule never.
 */
export function filterErrors(x: unknown, refs = false): string[] {
  if (!Array.isArray(x)) return ["not a list"];
  const n = x.reduce<number>(
    (sum, r) => sum + (isObj(r) && Array.isArray(r.rules) ? r.rules.length : 1),
    0,
  );
  if (n > MAX_RULES) return [`more than ${MAX_RULES} rules`];
  return x.flatMap((r, i) =>
    isObj(r) && "rules" in r
      ? groupOk(r, refs)
        ? []
        : [`group ${i}: bad shape`]
      : ruleOk(r, refs)
        ? []
        : [`rule ${i}: bad shape`],
  );
}

/** The operators that need no value: a rule with one of them never waits for its value. */
const NO_VALUE: ReadonlySet<string> = new Set(["empty", "not_empty", "checked", "unchecked"]);

/**
 * Whether what somebody writes for a done box says it is ticked, or that it is not; undefined when it says neither. A
 * model writes a value where the app only offers «checked» and «unchecked» (D-156).
 */
export function boxSaid(v: unknown): boolean | undefined {
  if (v === true || v === "true" || v === "checked") return true;
  if (v === false || v === "false" || v === "unchecked") return false;
  return undefined;
}

/** The operators that fit a column by its kind, as Notion offers them: the only ones the app lets anybody choose. */
export function opsOf(kind: string): DatabaseFilter["op"][] {
  switch (kind) {
    case "number":
    case "money":
    case "duration":
      return ["is", "gt", "lt", "empty", "not_empty"];
    case "select":
      return ["is", "is_not", "empty", "not_empty"];
    case "multiselect":
      return ["contains", "not_contains", "empty", "not_empty"];
    case "checkbox":
      return ["checked", "unchecked"];
    case "date":
    case "datetime":
      return ["is", "before", "on_or_before", "after", "on_or_after", "empty", "not_empty"];
    case "relation":
      // The record it points to (one of those, for a list): a fixed one, or what a page's control holds (task 102).
      return ["is", "is_not", "empty", "not_empty"];
    case "file":
    case "dates":
      return ["empty", "not_empty"];
    default:
      return ["contains", "not_contains", "is", "is_not", "empty", "not_empty"];
  }
}

const NUMERIC: ReadonlySet<string> = new Set(["number", "money", "duration"]);

/**
 * Whether a rule asks what a column of this kind can answer: one that does not was set while the column was another. The
 * app keeps a figure as a number, so words in a column of figures, or a figure in one of words, tell it too. «Is empty»,
 * and a value that reads well in both kinds, tell nothing.
 */
export function ruleFits({ op, value }: DatabaseFilter, kind: string): boolean {
  // The app does not offer «contains» of a column that links, but it reads one: whether it links to that record.
  const links = kind === "relation" && (op === "contains" || op === "not_contains");
  if (!links && !opsOf(kind).includes(op)) return false;
  if (NO_VALUE.has(op) || value === undefined || value === "") return true;
  if (NUMERIC.has(kind)) {
    const figure = kind === "money" ? String(value).replace(/ [A-Z]{3}$/, "") : value;
    return Number.isFinite(Number(figure));
  }
  if (typeof value === "number") return false;
  if (kind !== "date" && kind !== "datetime") return true;
  return value === "today" || isDayRange(value) || /^\d{4}-\d{2}/.test(value);
}

const fold = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/**
 * Whether a row's values match every item: each rule, and each group (all its rules with «y», one with «o»).
 * `typeOf` gives a field's type; a rule on a field that is not there is left out (`ignore`, a view's way; a group
 * whose rules are all left out is left out), counts as a match (`match`) or as no match (`fail`): a protection rule
 * that closes must keep closing, one that opens must stop opening. `clock`: the person's day (the value "today") and
 * their zone, where a date-time falls on the day a rule asks for.
 */
export function matchesFilters(
  values: Record<string, unknown>,
  typeOf: (field: string) => string | undefined,
  items: readonly FilterItem[],
  clock: DayClock,
  unknownField: "ignore" | "match" | "fail" = "ignore",
): boolean {
  // true, false, or undefined when the rule is left out.
  const one = (r: DatabaseFilter): boolean | undefined => {
    // A rule whose value comes from a page's control is read with it (`rulesWithValues`); alone, it filters nothing.
    if (r.from !== undefined) return undefined;
    const type = typeOf(r.field);
    if (type === undefined)
      return unknownField === "fail" ? false : unknownField === "match" ? true : undefined;
    return matchesRule(values[r.field], type, r, clock);
  };
  for (const x of items) {
    if (!isFilterGroup(x)) {
      if (one(x) === false) return false;
      continue;
    }
    let any = false;
    let counted = false;
    for (const r of x.rules) {
      const m = one(r);
      if (m === undefined) continue;
      counted = true;
      if (x.join === "and" && !m) return false;
      if (m) any = true;
    }
    if (x.join === "or" && counted && !any) return false;
  }
  return true;
}

/**
 * The rules that filter now: a rule still waiting for its value filters nothing, as in Notion (one just added from
 * the bar), in a group too; a group left with none is left out. The app and the server read a table's rules with it.
 */
export function liveRules(items: readonly FilterItem[] | undefined): FilterItem[] {
  const waiting = (r: DatabaseFilter) =>
    !NO_VALUE.has(r.op) && r.from === undefined && (r.value === undefined || r.value === "");
  return (items ?? []).flatMap((r): FilterItem[] => {
    if (!isFilterGroup(r)) return waiting(r) ? [] : [r];
    const kept = r.rules.filter((x) => !waiting(x));
    return kept.length ? [{ ...r, rules: kept }] : [];
  });
}

/** The records a relation points to (one or many), by id. */
const pointed = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : v == null || v === "" ? [] : [String(v)];

/**
 * A date-time as a rule compares it with `other`: with another date-time, the instant (both written alike, whatever
 * offset each has); with a day, the day it falls on in the person's zone. Anything else, as it is.
 */
const dated = (v: unknown, other: unknown, type: string, zone: string): unknown => {
  if (type !== "date" && type !== "datetime") return v;
  const ms = instantMs(v);
  if (ms !== null)
    return instantMs(other) !== null ? new Date(ms).toISOString() : wallClock(String(v), zone).day;
  return typeof v === "string" && type === "datetime" && v[10] === "T" ? v.slice(0, 10) : v;
};

/** The operators that compare a date with some days. */
const IN_SPAN: ReadonlySet<string> = new Set([
  "is",
  "is_not",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
]);

/** Whether an amount of money is the one asked for: its figure alone, or with its currency («7 EUR»). */
function isAmount(v: unknown, want: unknown): boolean {
  if (!isObj(v) || typeof v.amount !== "number") return false;
  const text = String(want).trim();
  const [, figure, currency] = /^(\S+) ([A-Z]{3})$/.exec(text) ?? [null, text, v.currency];
  return figure !== "" && v.amount === Number(figure) && currency === v.currency;
}

function matchesRule(raw: unknown, type: string, r: DatabaseFilter, clock: DayClock): boolean {
  const day = type === "date" || type === "datetime";
  const asked = day || r.value === "today" ? daysAsked(r.value, clock.today) : r.value;
  const v = dated(raw, asked, type, clock.zone);
  const want = dated(asked, raw, type, clock.zone);
  const empty = v == null || v === "" || (Array.isArray(v) && v.length === 0);
  // A done box is or is not ticked, and one nobody has ever ticked holds no value (D-156).
  const box = type === "checkbox" ? boxSaid(r.value) : undefined;
  if (box !== undefined && (r.op === "is" || r.op === "is_not"))
    return ((v === true) === box) === (r.op === "is");
  // A relation is or is not a record (the value a page's control holds: docs/sistema.md §4.6): one of those it points
  // to, folded as any «is» (the MCP compares the titles it shows, an id folds to itself).
  if (type === "relation" && (r.op === "is" || r.op === "is_not"))
    return pointed(v).map(fold).includes(fold(want)) === (r.op === "is");
  // A date against some days (a page's month or period, a range from today, between two): in them or out of them,
  // before the first, after the last, up to the last, from the first.
  const span = day ? spanOf(want) : null;
  if (span && IN_SPAN.has(r.op)) {
    if (typeof v !== "string" || !v) return r.op === "is_not";
    const d = v.slice(0, 10);
    const inside = d >= span.start && d <= span.end;
    if (r.op === "is" || r.op === "is_not") return inside === (r.op === "is");
    if (r.op === "before") return d < span.start;
    if (r.op === "after") return d > span.end;
    return r.op === "on_or_before" ? d <= span.end : d >= span.start;
  }
  // Two instants are compared whole; a day, by its day (a step's text may go on after it).
  const moment = (x: string) => (instantMs(x) === null ? x.slice(0, 10) : x);
  const num =
    typeof v === "number" ? v : isObj(v) && typeof v.amount === "number" ? v.amount : Number.NaN;
  switch (r.op) {
    case "empty":
      return empty;
    case "not_empty":
      return !empty;
    case "checked":
      return v === true;
    case "unchecked":
      return v !== true;
    case "contains":
      return Array.isArray(v) ? v.includes(String(want)) : fold(v).includes(fold(want));
    case "not_contains":
      return Array.isArray(v) ? !v.includes(String(want)) : !fold(v).includes(fold(want));
    case "is":
      if (type === "money") return isAmount(v, want);
      return typeof v === "number" ? v === Number(want) : fold(v) === fold(want);
    case "is_not":
      if (type === "money") return !isAmount(v, want);
      return typeof v === "number" ? v !== Number(want) : fold(v) !== fold(want);
    case "before":
      return typeof v === "string" && moment(v) < String(want);
    case "after":
      return typeof v === "string" && moment(v) > String(want);
    case "on_or_before":
      return typeof v === "string" && !empty && moment(v) <= String(want);
    case "on_or_after":
      return typeof v === "string" && moment(v) >= String(want);
    case "gt":
      return num > Number(want);
    case "lt":
      return num < Number(want);
    default:
      return false;
  }
}
