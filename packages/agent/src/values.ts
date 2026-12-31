import { join, type Label, label, nameKey, type SourceRef } from "@boni/entities";

/**
 * The values a plan works with (docs/nucleo.md, 4.2): every one carries its label, and lists and
 * records carry one per item, so a list of tasks where one came from an e-mail hides only that one
 * from the planner. `derived` marks what a plan function made: never a destination (A1).
 */
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** The entity (and its version) a value was read from: a confirmation is bound to it (A7). */
export interface From {
  e: string;
  v: number;
  /** For the audit (store's audit.ts): the field it is (its id, or `$body` for the note's text) and the type. */
  f?: string;
  t?: string;
}

export type Val =
  | {
      t: "v";
      value: Json;
      label: Label;
      derived: boolean;
      from?: From;
      /** Entities whose fields code put into this value (an option naming some titles): only for the audit. */
      refs?: From[];
      /**
       * Of a write that was only proposed: the record as it was asked, each value with its own label, so that a step
       * after it that names one of its fields has it (D-158). Read by its field alone (`at`): the value itself says only
       * which proposal it is, and that is all that is painted or given to a model.
       */
      asked?: Record<string, Val>;
    }
  /** `more`: the tool that gave it had more than it could give (`cutRows`). */
  | { t: "list"; items: Val[]; label: Label; derived: boolean; more?: true }
  | { t: "rec"; fields: Record<string, Val>; label: Label; derived: boolean };

export const leaf = (value: Json, l: Label, derived = false): Val => ({
  t: "v",
  value,
  label: l,
  derived,
});
export const leafFrom = (value: Json, l: Label, from: From): Val => ({
  t: "v",
  value,
  label: l,
  derived: false,
  from,
});
export const list = (items: Val[], l: Label, derived = false): Val => ({
  t: "list",
  items,
  label: l,
  derived,
});
export const rec = (fields: Record<string, Val>, l: Label, derived = false): Val => ({
  t: "rec",
  fields,
  label: l,
  derived,
});

/** The label of everything in `v`: its own and all of its items'; and of what was asked for with it (`asked`). */
export function deepLabel(v: Val): Label {
  if (v.t === "v" && !v.asked) return v.label;
  const parts =
    v.t === "list" ? v.items : Object.values((v.t === "rec" ? v.fields : v.asked) ?? {});
  return parts.length ? join(v.label, ...parts.map(deepLabel)) : v.label;
}

/** `fields` with `f` done to each value. */
export const eachField = (fields: Record<string, Val>, f: (v: Val) => Val): Record<string, Val> =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, f(v)]));

/**
 * `v` without what only the steps of its own plan may name of it (`asked`): as a conversation keeps it, and as another
 * call is given it, whose card would not show it.
 */
export function unasked(v: Val): Val {
  if (v.t === "list") return { ...v, items: v.items.map(unasked) };
  if (v.t === "rec") return { ...v, fields: eachField(v.fields, unasked) };
  const { asked: _, ...said } = v;
  return said;
}

/** Every value `v` was read from, by record and field, for the audit of what is made of it (`refs`). */
export const readFrom = (v: Val): From[] =>
  v.t === "v"
    ? [...(v.from ? [v.from] : []), ...(v.refs ?? [])]
    : (v.t === "list" ? v.items : Object.values(v.fields)).flatMap(readFrom);

/** A record's field, or that of a record that was only asked for (`asked`). */
export const partOf = (v: Val, key: string): Val | undefined =>
  v.t === "rec" ? v.fields[key] : v.t === "v" && v.asked ? v.asked[key] : undefined;

/** `v` with `extra` joined into every label in it (a control label, the label of the call's inputs). */
export function taint(v: Val, extra: Label): Val {
  if (v.t === "v")
    return {
      ...v,
      label: join(v.label, extra),
      ...(v.asked ? { asked: eachField(v.asked, (f) => taint(f, extra)) } : {}),
    };
  if (v.t === "list")
    return { ...v, label: join(v.label, extra), items: v.items.map((i) => taint(i, extra)) };
  return {
    ...v,
    label: join(v.label, extra),
    fields: Object.fromEntries(Object.entries(v.fields).map(([k, f]) => [k, taint(f, extra)])),
  };
}

/** The plain JSON of `v` (labels dropped: only for code that already decided it may use it). */
export function plain(v: Val): Json {
  if (v.t === "v") return v.value;
  if (v.t === "list") return v.items.map(plain);
  return Object.fromEntries(Object.entries(v.fields).map(([k, f]) => [k, plain(f)]));
}

/** The code's own label for what it computes from trusted inputs. */
export const codeLabel = (id: string): Label => label("own", "public", [{ kind: "code", id }]);
export const modelLabel = (run: string): Label =>
  label("model", "public", [{ kind: "model", id: run }]);
/** What the user wrote in a flow he saved (docs/flujos.md, D-41): its literals are his, as a turn's quotes are. */
export const flowLabel = (flow: string): Label =>
  label("user", "public", [{ kind: "flow", id: flow }]);
export const sourcesOf = (v: Val): readonly SourceRef[] => deepLabel(v).sources;

/** A path into a value: "$s2", "$s2.items[0].title", "$item.f_email". */
export function at(v: Val, path: (string | number)[]): Val | null {
  let cur: Val | null = v;
  for (const p of path) {
    if (!cur) return null;
    if (typeof p === "number") cur = cur.t === "list" ? (cur.items[p] ?? null) : null;
    else if (p === "items" && cur.t === "list") continue;
    else if (cur.t === "list") cur = through(cur, p);
    else cur = partOf(cur, p) ?? null;
  }
  return cur;
}

/**
 * A key through a list: the key of each item, joined in one list, one level flat. After a read with "each",
 * "$s2.tasks" is every task of every read (2026-11-01: a plan over two mails could only reach the tasks of each mail
 * one by one, and stopped on the mail that had none). The items stay as they are; the new list carries the labels of
 * all that decided its length (the list, each item, each inner list), as `field` does. Items without the key are left
 * out; when none has it the key is wrong, and there is nothing (null), as for a record.
 */
function through(l: Extract<Val, { t: "list" }>, key: string): Val | null {
  const out: Val[] = [];
  const labels: Label[] = [];
  let found = false;
  for (const i of l.items) {
    labels.push(i.label);
    const f = partOf(i, key);
    if (!f) continue;
    found = true;
    if (f.t === "list") {
      labels.push(f.label);
      out.push(...f.items);
    } else out.push(f);
  }
  return found || !l.items.length ? list(out, join(l.label, ...labels), true) : null;
}

/** "$s2.items[0].f_titulo" -> ["s2", "items", 0, "f_titulo"], or null when it is not a reference. */
export function parseRef(ref: string): (string | number)[] | null {
  const m = /^\$([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[\d{1,4}\])*)$/.exec(ref);
  if (!m) return null;
  const out: (string | number)[] = [m[1] as string];
  for (const part of (m[2] ?? "").matchAll(/\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(\d{1,4})\]/g))
    out.push(part[1] !== undefined ? part[1] : Number(part[2]));
  return out;
}

/** Every entity version `v` was read from (a confirmation becomes stale when one of them changes). */
export function originsOf(v: Val, out: From[] = []): From[] {
  if (v.t === "v") {
    if (v.from) out.push({ e: v.from.e, v: v.from.v });
  } else for (const c of v.t === "list" ? v.items : Object.values(v.fields)) originsOf(c, out);
  return out;
}

/** Whether `v` counts as true in a condition: anything but null, false, 0, "" and an empty list. */
export function truthy(v: Val): boolean {
  if (v.t === "list") return v.items.length > 0;
  if (v.t === "rec") return true;
  const x = v.value;
  return !(
    x === null ||
    x === false ||
    x === 0 ||
    x === "" ||
    (Array.isArray(x) && x.length === 0)
  );
}

/**
 * Like `at`, but a path that does not exist gives null with the label of the deepest part that does
 * (whether an item exists depends on its list): for conditions, where "is there a second one?" is a
 * fair question.
 */
export function atOrNull(v: Val, path: (string | number)[]): Val {
  let cur: Val = v;
  for (const p of path) {
    if (p === "items" && cur.t === "list") continue;
    const next: Val | undefined =
      typeof p === "number"
        ? cur.t === "list"
          ? cur.items[p]
          : undefined
        : cur.t === "list"
          ? (through(cur, p) ?? undefined)
          : partOf(cur, p);
    if (!next) return leaf(null, deepLabel(cur), true);
    cur = next;
  }
  return cur;
}

/** How far a path that is not there gets: the deepest value on its way, and what is left of it from there. */
export function reached(v: Val, path: (string | number)[]): { in: Val; left: (string | number)[] } {
  let cur = v;
  for (const [i, p] of path.entries()) {
    const next = at(cur, [p]);
    if (!next) return { in: cur, left: path.slice(i) };
    cur = next;
  }
  return { in: cur, left: [] };
}

/** Size of `v` as JSON, to keep runs inside their limits. */
export const sizeOf = (v: Val) => JSON.stringify(plain(v)).length;

/**
 * The ASCII key a model meant: "Valoración" or "fecha fin" is "valoracion", "fecha_fin" (a model writes
 * keys like names, and that slip is not worth failing a request over). Empty when nothing is left.
 */
export const asKey = (s: string): string => nameKey(s).slice(0, 41);

/** A value as the interface paints it: the data and how far to trust it (model or external text is
 * painted as plain text, never Markdown or HTML). */
export type Painted =
  | { t: "v"; value: Json; integrity: string; sensitivity: string }
  | { t: "list"; items: Painted[]; integrity: string }
  | { t: "rec"; fields: Record<string, Painted>; integrity: string };
export function paint(v: Val): Painted {
  if (v.t === "v")
    return {
      t: "v",
      value: v.value,
      integrity: v.label.integrity,
      sensitivity: v.label.sensitivity,
    };
  if (v.t === "list") return { t: "list", items: v.items.map(paint), integrity: v.label.integrity };
  return {
    t: "rec",
    fields: Object.fromEntries(Object.entries(v.fields).map(([k, f]) => [k, paint(f)])),
    integrity: v.label.integrity,
  };
}
