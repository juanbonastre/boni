/**
 * What is said in a turn of a conversation, line by line, as the conversation shows it: his message, what he pointed at
 * with it, and Boni's answers with their values in their place (docs/conversacion.md §3.1). «Buscar» finds a
 * conversation by this and shows the line (D-93), so nothing here is of how a turn is kept: no label, no id, no field.
 */
import type { Value } from "./schema.ts";

/** A piece of a line: words as they are, or a value (a day, a number, an amount), which who shows it writes its way. */
export type SaidPart = string | { value: unknown };
export interface SaidLine {
  /** He wrote it; otherwise, Boni did. */
  mine: boolean;
  /** It is of his message, which is the turn's title. */
  request?: true;
  parts: SaidPart[];
}

/** A labelled value as it is kept in an answer (`Val` of packages/agent). */
interface Kept {
  t?: unknown;
  value?: unknown;
  items?: unknown;
  fields?: unknown;
}
const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const itemsOf = (v: Kept | undefined): Kept[] => (Array.isArray(v?.items) ? v.items : []);
const fieldsOf = (v: Kept | undefined): Record<string, Kept> =>
  isObj(v?.fields) ? (v.fields as Record<string, Kept>) : {};

const joined = (all: SaidPart[][], by: string): SaidPart[] =>
  all.filter((p) => p.length).flatMap((p, i) => (i ? [by, ...p] : p));

/** The names a record's own name goes by: with one, it is said by it alone (as `textOf` of Boni's web app). */
const NAMES = ["titulo", "title", "nombre", "name", "text", "asunto"];
function partsOf(v: Kept | undefined): SaidPart[] {
  if (!isObj(v)) return [];
  if (v.t === "list")
    return joined(
      itemsOf(v).map((x) => partsOf(x)),
      ", ",
    );
  if (v.t === "rec") {
    const f = fieldsOf(v);
    const name = NAMES.find((k) => f[k]);
    return joined(name ? [partsOf(f[name])] : Object.values(f).map(partsOf), " · ");
  }
  const x = v.value;
  // A step that went to the inbox left a mark, which says nothing.
  if (x === null || x === undefined || x === "" || (isObj(x) && !("amount" in x))) return [];
  if (Array.isArray(x))
    return joined(
      x.map((value) => partsOf({ t: "v", value })),
      ", ",
    );
  return [{ value: x }];
}
/** The text of a value that is one, "" for any other. */
const wordsOf = (v: Kept | undefined): string => (typeof v?.value === "string" ? v.value : "");

/** A template with its slots {a}..{d} filled, a line of it to each. */
function filled(template: string, slots: Record<string, Kept>): SaidPart[][] {
  const lines: SaidPart[][] = [[]];
  const put = (text: string) => {
    for (const [i, line] of text.split("\n").entries()) {
      if (i) lines.push([]);
      if (line) lines.at(-1)?.push(line);
    }
  };
  for (const piece of template.split(/(\{[abcd]\})/)) {
    const slot = /^\{[abcd]\}$/.test(piece) ? slots[piece[1] as string] : undefined;
    if (!slot) put(piece);
    else
      for (const p of partsOf(slot)) {
        // A text of several lines in its place (what a reader wrote) is as many.
        if (typeof p !== "string" && typeof p.value === "string" && p.value.includes("\n"))
          put(p.value);
        else lines.at(-1)?.push(p);
      }
  }
  return lines;
}

/** A record of a list or a table: the fields it shows, or all but its id and type. */
function rowParts(item: Kept, spec: string): SaidPart[] {
  if (item.t !== "rec") return partsOf(item);
  const f = fieldsOf(item);
  const keys = spec
    ? spec.split(",").map((k) => k.trim())
    : Object.keys(f).filter((k) => k !== "id" && k !== "type");
  return joined(
    keys.map((k) => partsOf(f[k])),
    " · ",
  );
}

/** The lines of one answer, by its component; of one this does not know, its caption. */
function replyLines(component: unknown, d: Record<string, Kept>): SaidPart[][] {
  const caption = partsOf(d.caption);
  switch (component) {
    case "text":
      return filled(wordsOf(d.template), d);
    case "number":
      return [caption, joined([partsOf(d.value), partsOf(d.unit)], " ")];
    case "list":
    case "table": {
      const all = component === "list" ? d.items : d.rows;
      const items = all?.t === "list" ? itemsOf(all) : all ? [all] : [];
      const spec = wordsOf(d.fields);
      const group = component === "list" ? wordsOf(d.group) : "";
      return [
        caption,
        ...items.map((x) => {
          const row = rowParts(x, spec);
          const of = group ? partsOf(fieldsOf(x)[group]) : [];
          // What they are grouped by is their heading, which the fields shown may leave out.
          return !of.length || !spec || spec.split(",").some((k) => k.trim() === group)
            ? row
            : joined([of, row], " · ");
        }),
      ];
    }
    case "chart":
      return [caption, partsOf(d.labels), partsOf(d.values)];
    default:
      return [caption];
  }
}

const parsed = (v: Value | undefined): unknown => {
  try {
    return typeof v === "string" && v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};

/** Everything said in a turn, by its values as the store keeps them, in the order it is read. */
export function turnLines(values: Readonly<Record<string, Value>>): SaidLine[] {
  const out: SaidLine[] = [];
  const add = (mine: boolean, parts: SaidPart[], request?: true) => {
    if (parts.length) out.push({ mine, parts, ...(request ? { request } : {}) });
  };
  const request = values.f_request;
  if (typeof request === "string")
    for (const line of request.split("\n")) add(true, line.trim() ? [line] : [], true);
  const pointed = parsed(values.f_pointed);
  for (const p of Array.isArray(pointed) ? pointed : [])
    if (isObj(p) && typeof p.title === "string" && p.title) add(true, [p.title]);
  const replies = parsed(values.f_replies);
  for (const r of Array.isArray(replies) ? replies : []) {
    if (!isObj(r) || !isObj(r.data)) continue;
    const d = r.data as Record<string, Kept>;
    if (r.component === "asked") {
      // A question of the turn and what he answered to it (§3.4).
      add(false, partsOf(d.prompt));
      add(true, typeof d.answer?.value === "boolean" ? [] : partsOf(d.answer));
    } else for (const line of replyLines(r.component, d)) add(false, line);
  }
  // The question it waits on.
  const pending = parsed(values.f_pending);
  if (isObj(pending) && pending.kind === "ask") add(false, partsOf(pending.prompt as Kept));
  return out;
}

/** The conversation a turn is of, by its values; null for a turn that names none. */
export const conversationOf = (values: Readonly<Record<string, Value>>): string | null =>
  typeof values.f_conversation === "string" && values.f_conversation ? values.f_conversation : null;
