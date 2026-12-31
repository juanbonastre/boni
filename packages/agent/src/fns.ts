import { join, type Label } from "@boni/entities";
import { addDays, isDay } from "@boni/views";
import {
  asKey,
  codeLabel,
  deepLabel,
  type Json,
  leaf,
  list,
  plain,
  rec,
  truthy,
  type Val,
} from "./values.ts";

/**
 * The plan's pure functions (FNS in plan.ts). Each result carries the joined label of everything it
 * read and is `derived`, so it is never a destination; nothing here can reach the store or the network.
 */
export class FnError extends Error {}

const num = (v: Val): number => {
  const x = plain(v);
  if (typeof x === "number" && Number.isFinite(x)) return x;
  if (x && typeof x === "object" && !Array.isArray(x) && typeof x.amount === "number")
    return x.amount;
  throw new FnError("not-a-number");
};
const items = (v: Val): Val[] => {
  if (v.t !== "list") throw new FnError("not-a-list");
  return v.items;
};
const text = (v: Val): string => {
  const x = plain(v);
  if (typeof x === "string") return x;
  if (typeof x === "number" || typeof x === "boolean") return String(x);
  if (x === null) return "";
  throw new FnError("not-text");
};
const key = (v: Val): string => {
  const x = plain(v);
  if (typeof x !== "string") throw new FnError("not-a-key");
  return x;
};
const fieldOf = (v: Val, k: string): Val | null => (v.t === "rec" ? (v.fields[k] ?? null) : null);
/** A value that says something: not null, not an empty text, not an empty list (false and 0 do). */
const present = (v: Val): boolean =>
  !(v.t === "v" && (v.value === null || v.value === "")) && !(v.t === "list" && !v.items.length);
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);

/** `today` is the turn's civil day in the owner's zone (the code gives it, the model cannot choose it). */
export function callFn(name: string, args: Val[], today: string): Val {
  const lab = args.length
    ? join(deepLabel(args[0] as Val), ...args.slice(1).map(deepLabel))
    : codeLabel("today");
  const out = (value: Json) => leaf(value, lab, true);
  const [a, b, c] = args as [Val, Val, Val];
  switch (name) {
    case "count":
      return out(items(a).length);
    case "sum":
    case "min":
    case "max": {
      const xs = items(a).map((i) => num(b ? (fieldOf(i, key(b)) ?? leaf(null, i.label)) : i));
      if (name === "sum") return out(Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100);
      if (!xs.length) return out(null);
      return out(name === "min" ? Math.min(...xs) : Math.max(...xs));
    }
    case "pick": {
      const f = fieldOf(a, key(b));
      return f ? { ...f, label: join(deepLabel(f), lab), derived: true } : out(null);
    }
    case "item": {
      const i = num(b);
      const it = items(a)[i];
      return it ? { ...it, label: join(deepLabel(it), lab), derived: true } : out(null);
    }
    case "field": {
      const k = key(b);
      return list(
        items(a).map((i) => {
          const f = fieldOf(i, k);
          return f ? { ...f, derived: true } : leaf(null, i.label, true);
        }),
        join(a.label, b.label),
        true,
      );
    }
    case "filter_eq": {
      const k = key(b);
      const want = plain(c);
      // Which items stay depends on each item's value: the kept ones carry the filter's labels too.
      const kept = items(a).filter((i) => {
        const f = fieldOf(i, k);
        return f !== null && same(plain(f), want);
      });
      return list(
        kept.map((i) => ({ ...i, derived: true })),
        join(a.label, b.label, c.label, ...items(a).map((i) => deepLabel(fieldOf(i, k) ?? i))),
        true,
      );
    }
    case "obj": {
      // obj(key1, value1, key2, value2...): the values keep their own labels (each field is
      // written with its label); the record itself is the planner's. A key that is null leaves its pair out: a
      // field the chosen collection does not have (case(…) gives no key for it).
      if (args.length % 2) throw new FnError("wrong-arguments");
      const fields: Record<string, Val> = {};
      for (let i = 0; i < args.length; i += 2) {
        if (plain(args[i] as Val) === null) continue;
        const given = key(args[i] as Val);
        const k = /^[a-z_$][a-z0-9_]{0,40}$/.test(given) ? given : asKey(given);
        if (!/^[a-z_$][a-z0-9_]{0,40}$/.test(k) || Object.hasOwn(fields, k))
          throw new FnError("bad-key");
        fields[k] = args[i + 1] as Val;
      }
      return rec(
        fields,
        join(...(args.filter((_, i) => i % 2 === 0).map(deepLabel) as [Label, ...Label[]])),
        true,
      );
    }
    case "merge": {
      // merge(a, b...): one record with the fields of all, a later one's field that has a value winning (docs/flujos.md:
      // the values of a record made from several parts, the code's relations, what a reader filled, the item's own).
      // Each field keeps its label; the record's is theirs. An empty part (a step skipped) adds nothing.
      const fields: Record<string, Val> = {};
      for (const x of args) {
        if (x.t === "v" && (x.value === null || x.value === "")) continue;
        if (x.t !== "rec") throw new FnError("not-a-record");
        for (const [k, v] of Object.entries(x.fields)) if (present(v)) fields[k] = v;
      }
      return rec(fields, join(...(args.map((x) => x.label) as [Label, ...Label[]])), true);
    }
    case "concat":
      return out(args.map(text).join(""));
    case "list":
      // The items keep their own labels; the list's is all of them (who chose what is in it).
      return list(args, lab, true);
    case "length":
      return out(a.t === "list" ? a.items.length : [...text(a)].length);
    case "eq":
      return out(same(plain(a), plain(b)));
    case "ne":
      return out(!same(plain(a), plain(b)));
    case "gt":
      return out(num(a) > num(b));
    case "lt":
      return out(num(a) < num(b));
    case "and":
      return out(args.every(truthy));
    case "or":
      return out(args.some(truthy));
    case "first": {
      // first(a, b...): the first value that is not empty, as it is (its own label): what a reader chose, else
      // what the code found (task 51: a relation the mail plainly names).
      const hit = args.find(truthy);
      return hit ? { ...hit, label: join(deepLabel(hit), lab), derived: true } : out(null);
    }
    case "case": {
      // case(value, option1, result1, option2, result2…): the result whose option is the value, else null. What a
      // plan does with one of a few answers it knows (docs/sistema.md §4.2, «Crear en la elegida»: the collection a
      // choice names), every option and result written in the plan (D-48). The result carries what chose it.
      if (args.length % 2 === 0) throw new FnError("wrong-arguments");
      const want = plain(a);
      for (let i = 1; i < args.length; i += 2)
        if (same(plain(args[i] as Val), want)) {
          const hit = args[i + 1] as Val;
          return { ...hit, label: join(deepLabel(hit), lab), derived: true };
        }
      return out(null);
    }
    case "not":
      return out(!truthy(a));
    case "today":
      return out(today);
    case "add_days": {
      // A model writes the word where today() goes, as the tools take it for a day (D-156).
      const said = text(a);
      const day = said === "today" ? today : said;
      // One that does not exist (31 February) is not counted from as the day it would roll over to.
      if (!isDay(day)) throw new FnError("not-a-date");
      const n = num(b);
      if (!Number.isInteger(n) || Math.abs(n) > 3660) throw new FnError("bad-days");
      return out(addDays(day, n));
    }
    default:
      throw new FnError("unknown-function");
  }
}
