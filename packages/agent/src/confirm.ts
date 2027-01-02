import { createHash } from "node:crypto";
import { domainToASCII } from "node:url";
import type { NewColumn, TypeDef } from "@boni/entities";
import type { StoredEntity } from "@boni/store";
import type { ReplyCard } from "./reply.ts";
import type { ProposalWord, ReadStore, RunAsks, ToolDef } from "./tools.ts";
import { deepLabel, type From, type Json, leaf, originsOf, plain, type Val } from "./values.ts";

/**
 * Confirmations (docs/nucleo.md, 7.5): painted by the code from the real arguments (never a model's
 * summary), with where each value came from and marks against visual deception, and bound to a hash
 * of the resolved values and of the versions of the entities they were read from. If anything
 * changes before it runs, the hash differs and the owner is asked again (A7); a confirmation is used once.
 */
export interface ConfirmRow {
  arg: string;
  role: string;
  /** The whole value as text: never cut. */
  value: string;
  integrity: string;
  sources: string[];
  marks: string[];
  /** The field's name as the owner reads it ("Valoración (1-5)"), for a row of a record's field. */
  name?: string;
  /** What an entity id names, as the owner reads it (its title): the card says it in the id's place (D-193). */
  detail?: string;
  /** Of a record named by its title, the collection it is in, as the owner reads it. */
  of?: string;
  /** The value is a box's, «true» or «false»: the app says it as «Sí» or «No» in the owner's language. */
  box?: true;
  /** Asked for and given no value: the app says so. */
  empty?: true;
  /** A record's own day, or when a proposal of the Bandeja would be (its day, YYYY-MM-DD, and its time, HH:MM): the app words it. */
  when?: { day: string; start?: string };
  /** What the proposal of an automation's run would change: the app words it, as its card in the Bandeja does. */
  asks?: RunAsks;
  /** What it holds when it is several things in one text (`ToolDef.shows`: a new collection's columns): the app words it. */
  columns?: NewColumn[];
  /** What the card of a proposal says of it now («Hecho», «Pasado»): the app words it. */
  word?: ProposalWord;
}
export interface ConfirmView {
  tool: string;
  title: string;
  rows: ConfirmRow[];
  /** The answer to a mail, as its card shows it (`mail.reply`): what he says yes to. */
  reply?: ReplyCard;
}

/** Code points that do not show, or that turn the text around (written as numbers on purpose). */
const INVISIBLE: readonly [number, number][] = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180e],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  // Tags and more variation selectors: letters nobody sees, which a model reads.
  [0xe0000, 0xe0fff],
];
const BIDI: readonly [number, number][] = [
  [0x061c, 0x061c],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
];
const has = (text: string, ranges: readonly [number, number][]) =>
  [...text].some((ch) => {
    const c = ch.codePointAt(0) as number;
    return ranges.some(([a, b]) => c >= a && c <= b);
  });
const LATIN = /\p{Script=Latin}/u;
const CONFUSABLE = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u;
export const LONG_TEXT = 2000;

/** What a value deserves a warning for. */
export function marksOf(text: string): string[] {
  const out: string[] = [];
  if (has(text, BIDI)) out.push("bidi");
  if (has(text, INVISIBLE)) out.push("invisible");
  if (text.split(/[\s@./:]+/).some((w) => LATIN.test(w) && CONFUSABLE.test(w)))
    out.push("mixed-script");
  for (const m of text.matchAll(/@([^\s>]+)|:\/\/([^/\s:?#]+)/g)) {
    const host = (m[1] ?? m[2] ?? "").toLowerCase();
    if ([...host].some((c) => (c.codePointAt(0) as number) > 0x7f))
      out.push(`punycode:${domainToASCII(host) || "?"}`);
  }
  if ([...text].length > LONG_TEXT) out.push("long");
  return [...new Set(out)];
}

const show = (v: Json): string => (typeof v === "string" ? v : JSON.stringify(v));

/** Names and titles from the owner's schema and data are shown, unless they came from outside (as the planner sees). */
export const trusted = (l: { integrity: string }) =>
  l.integrity !== "external" && l.integrity !== "ambient";

/** What tells two records of one title apart: where each is and its day. */
function whichOne(s: StoredEntity, t: TypeDef): Partial<ConfirmRow> {
  const day = t.fields.find((f) => {
    const l = s.labels[f.id];
    return f.type === "date" && typeof s.entity.values[f.id] === "string" && l && trusted(l);
  });
  return {
    ...(trusted(t.label) ? { of: t.name } : {}),
    ...(day ? { when: { day: String(s.entity.values[day.id]).slice(0, 10) } } : {}),
  };
}

/**
 * With `store` (what the models may see of it), rows read better: a record of field values (an entity's
 * `values`) becomes one row per field with the field's name, and an entity id carries its title. Both come
 * from the owner's schema and data by code; each row keeps its own value's provenance and marks.
 */
export function confirmView(
  tool: ToolDef,
  args: Readonly<Record<string, Val>>,
  store?: ReadStore,
  /** The server's service the action runs on (`ToolDef.service`): what its own `names` reads. */
  service?: unknown,
): ConfirmView {
  const types = store ? Object.values(store.schema().types) : [];
  const typeArg = args.type ? plain(args.type) : null;
  const idArg = args.id ? plain(args.id) : null;
  const def =
    types.find((t) => t.key === typeArg) ??
    (typeof idArg === "string"
      ? types.find((t) => t.id === store?.get(idArg)?.entity.type)
      : undefined);
  const row = (arg: string, role: string, v: Val, extra: Partial<ConfirmRow> = {}): ConfirmRow => {
    const l = deepLabel(v);
    const value = show(plain(v));
    return {
      arg,
      role,
      value,
      integrity: l.integrity,
      sources: l.sources.map((s) => s.kind),
      marks: marksOf(value),
      ...extra,
    };
  };
  const rows: ConfirmRow[] = [];
  // In the order the tool declares them, whatever order the plan or the engine gave: the card reads the same each time.
  const order = Object.keys(tool.args);
  const place = ([name]: [string, Val]) => (order.indexOf(name) + 1 || order.length + 1) as number;
  for (const [name, v] of Object.entries(args).sort((a, b) => place(a) - place(b))) {
    const role = tool.args[name]?.role ?? "?";
    // What the tool's own code keeps only to make the call (a function's data and the fingerprint of its set, task
    // 93): never a row; the rows say what the call does.
    if (tool.hide?.includes(name)) continue;
    if (v.t === "rec" && store) {
      for (const [key, fv] of Object.entries(v.fields)) {
        // A field with no value (a task without a due day) is simply not set: no row saying "null".
        if (plain(fv) === null || tool.hide?.includes(`${name}.${key}`)) continue;
        const f = def?.fields.find((x) => x.key === key);
        const extra: Partial<ConfirmRow> = f && trusted(f.label) ? { name: f.name } : {};
        // An option by its name, an entry it points to by its title (the owner's own, else the id alone).
        const raw = plain(fv);
        if (f?.type === "select" && typeof raw === "string") {
          const o = f.options?.find((x) => x.id === raw);
          if (o && trusted(o.label)) extra.detail = o.name;
        } else if (f?.type === "multiselect" && Array.isArray(raw) && raw.length) {
          const named = raw.map((id) => f.options?.find((x) => x.id === id));
          if (named.every((o) => o && trusted(o.label)))
            extra.detail = named.map((o) => o?.name).join(", ");
        } else if (f?.type === "money" && raw && typeof raw === "object" && !Array.isArray(raw)) {
          if (typeof raw.amount === "number" && typeof raw.currency === "string")
            extra.detail = `${raw.amount} ${raw.currency}`;
        } else if (f?.type === "checkbox" && typeof raw === "boolean") {
          extra.box = true;
        } else if (f?.type === "relation" && store) {
          // Several by their titles, only when every one has one the card may say.
          const titles = (Array.isArray(raw) ? raw : [raw]).map((id) => {
            const s = typeof id === "string" ? store.get(id) : undefined;
            const t = s ? types.find((x) => x.id === s.entity.type) : undefined;
            const title = t && s ? s.entity.values[t.titleField] : undefined;
            const tl = t && s ? s.labels[t.titleField] : undefined;
            return typeof title === "string" && tl && trusted(tl) ? title : undefined;
          });
          if (titles.length && titles.every((x) => x !== undefined))
            extra.detail = titles.join(", ");
        }
        rows.push(row(`${name}.${key}`, role, fv, extra));
      }
      continue;
    }
    // A block to add to a page (pages.add_block), or what changes of one (pages.change_block): one row per setting, its collection and fields by their names, so
    // the card says what will be on the page, not a text of code (docs/sistema.md §4.6 point 7).
    const dv = plain(v);
    if (
      role === "definition" &&
      v.t === "v" &&
      dv &&
      typeof dv === "object" &&
      !Array.isArray(dv) &&
      (typeof (dv as { type?: unknown }).type === "string" || tool.name === "pages.change_block")
    ) {
      const d = dv as Record<string, Json>;
      const col = types.find((t) => t.key === d.collection);
      const l = deepLabel(v);
      for (const [key, x] of Object.entries(d)) {
        // A setting left out of a new block says nothing; one a change takes out is said, as empty.
        const out = name !== "block" && x === null;
        if (!out && (x === null || x === undefined || x === "")) continue;
        const extra: Partial<ConfirmRow> = out ? { empty: true } : {};
        if (key === "collection" && col && trusted(col.label)) extra.detail = col.name;
        const f =
          typeof x === "string" && key !== "collection" && key !== "type"
            ? col?.fields.find((y) => y.key === x || y.name === x)
            : undefined;
        if (f && trusted(f.label) && f.name !== x) extra.detail = f.name;
        rows.push(row(`block.${key}`, role, leaf(x, l), extra));
      }
      continue;
    }
    // A collection by its name, the owner's own (a name that came from outside keeps the key alone).
    const col = role === "type" ? types.find((t) => t.key === dv) : undefined;
    if (col && trusted(col.label)) {
      rows.push(row(name, role, v, { detail: col.name }));
      continue;
    }
    const id = plain(v);
    // A record, or a page, by its title.
    const s =
      (role === "entity" || role === "page") && typeof id === "string" && store
        ? store.get(id)
        : null;
    const t = s ? types.find((x) => x.id === s.entity.type) : undefined;
    const title = t && s ? s.entity.values[t.titleField] : undefined;
    const titleLabel = t && s ? s.labels[t.titleField] : undefined;
    rows.push(
      row(
        name,
        role,
        v,
        typeof title === "string" && titleLabel && trusted(titleLabel)
          ? { detail: title, ...(s && t ? whichOne(s, t) : {}) }
          : {},
      ),
    );
  }
  // An argument its own code reads as several things; one it cannot read keeps its text, and the call refuses it.
  let shown: ReturnType<NonNullable<ToolDef["shows"]>> = {};
  if (tool.shows)
    try {
      shown = tool.shows(args);
    } catch {
      // Its text alone.
    }
  // What the action's own code names (a calendar by its name): beside the value, as a title is beside an id.
  let named: Readonly<Record<string, string>> = {};
  if (store && tool.names)
    try {
      named = tool.names({ store, ...(service !== undefined ? { service } : {}) }, args);
    } catch {
      // What it cannot name keeps its value alone.
    }
  return {
    tool: tool.name,
    title: tool.title,
    rows: rows.map((r) =>
      !r.detail && typeof named[r.arg] === "string" && named[r.arg]
        ? { ...r, detail: named[r.arg] as string }
        : shown[r.arg]
          ? { ...r, ...shown[r.arg] }
          : r,
    ),
  };
}

/** The versions the arguments depend on: where they were read from, and the entities they name. */
export function originsFor(
  tool: ToolDef,
  args: Readonly<Record<string, Val>>,
  store: ReadStore,
): From[] {
  const out: From[] = [];
  for (const [name, v] of Object.entries(args)) {
    originsOf(v, out);
    if (tool.args[name]?.role === "entity") {
      const id = plain(v);
      if (typeof id === "string") out.push({ e: id, v: store.get(id)?.entity.version ?? -1 });
    }
  }
  const seen = new Map(out.map((o) => [`${o.e}@${o.v}`, o]));
  return [...seen.values()].sort((a, b) => (a.e < b.e ? -1 : a.e > b.e ? 1 : a.v - b.v));
}

/** Whether every version is still the current one. */
export const stillCurrent = (origins: readonly From[], store: Pick<ReadStore, "get">) =>
  origins.every((o) => (store.get(o.e)?.entity.version ?? -1) === o.v);

const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
};

export function confirmHash(
  tool: ToolDef,
  args: Readonly<Record<string, Val>>,
  origins: readonly From[],
  /** What else the card showed that the values do not say (the version of the automation it runs, AU-142). */
  shown?: string,
): string {
  const values = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, plain(v)]));
  return createHash("sha256")
    .update(canonical({ tool: tool.name, values, origins, ...(shown ? { shown } : {}) }))
    .digest("hex");
}
