/**
 * What points to a record: for every collection with a relation whose target's branch holds the record's collection
 * (D-18), the records whose value names it, grouped by collection and field, and the titles of what the record itself
 * points to. Computed from the relations alone, for any collection (D-14): a person's projects, movements and debts; a
 * project's tasks and events. It takes the place of the lists Obsidian's views drew (`![[person.base]]`).
 */
import { branch, rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { markdownToBlocks, type RecordSays, recordSays, type SaysType } from "@boni/views";
import { asShown, DataError, userTypes } from "./data.ts";

export interface RelatedRow {
  id: string;
  title: string;
  /** Its first date, when its collection has one (the newest first). */
  date?: string;
}
export interface RelatedGroup {
  type: string;
  collection: string;
  icon?: string;
  field: string;
  fieldName: string;
  count: number;
  rows: RelatedRow[];
}

const MAX_ROWS = 50;

export function relatedTo(
  store: UserStore,
  id: string,
): { groups: RelatedGroup[]; titles: Record<string, string> } {
  const e = store.get(id);
  const types = userTypes(store);
  const own = e && types.find((t) => t.id === e.entity.type);
  if (!e || e.entity.deleted !== undefined || !own) throw new DataError("not-found");
  const schema = store.schema();
  const groups: RelatedGroup[] = [];
  // Only the collections with a record that points here are read, and without their texts: opening a row never costs
  // what every collection that could point to it holds (A-15, A-49).
  const from = new Set(store.linksTo(id).map((l) => `${l.type} ${l.field}`));
  for (const t of types) {
    const fields = t.fields.filter(
      (f) =>
        f.type === "relation" &&
        !f.archived &&
        !f.hidden &&
        from.has(`${t.id} ${f.id}`) &&
        branch(schema, f.relation?.target ?? "").includes(own.id),
    );
    if (!fields.length) continue;
    const date = t.fields.find((f) => f.type === "date" && !f.archived && !f.hidden);
    const entities = store.entities(t.id, { body: false });
    for (const f of fields) {
      const rows: RelatedRow[] = [];
      for (const x of entities) {
        const v = x.values[f.id];
        if (v !== id && !(Array.isArray(v) && v.includes(id))) continue;
        const d = date ? x.values[date.id] : undefined;
        rows.push({
          id: x.id,
          title: String(x.values[t.titleField] ?? ""),
          ...(typeof d === "string" && d ? { date: d } : {}),
        });
      }
      if (!rows.length) continue;
      rows.sort(
        (a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.title.localeCompare(b.title),
      );
      groups.push({
        type: t.id,
        collection: t.name,
        ...(t.icon ? { icon: t.icon } : {}),
        field: f.id,
        fieldName: f.name,
        count: rows.length,
        rows: rows.slice(0, MAX_ROWS),
      });
    }
  }
  groups.sort(
    (a, b) => a.collection.localeCompare(b.collection) || a.fieldName.localeCompare(b.fieldName),
  );
  const { rows: _, ...named } = asShown(store, own, [e.entity]);
  return { groups, ...named };
}

export interface TitledRow {
  id: string;
  /** Its collection (its id), or `page` for one of the user's pages. */
  type: string;
  collection: string;
  icon?: string;
  title: string;
  /** When it last changed (epoch ms): two of one collection told apart. */
  updated: number;
  /** What tells it from another of the same name, or of none (task 221). */
  says?: RecordSays;
}
/** One of several of a title: how its text starts too, as it is written (problem 383). */
export interface NamedRow extends TitledRow {
  start?: string;
}

const MAX_TITLED = 20;
const MAX_TITLE = 300;
const MAX_START = 160;
/** How much of a text is read to find how it starts. */
const START_IN = 2000;

/** The first words of a text that are not its own title; none when it has none. */
function startOf(body: string | undefined, title: string): string {
  const same = title.trim().toLowerCase();
  for (const b of markdownToBlocks((body ?? "").slice(0, START_IN))) {
    const said =
      "text" in b && typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
    if (said && said.toLowerCase() !== same) return said.slice(0, MAX_START);
  }
  return "";
}

/** What tells a record from another of its name (`recordSays`), each collection's fields worked out once. */
function sayer(store: UserStore) {
  const schema = store.schema();
  // Read by its id alone, one for each record shown at most (A-15).
  const titleOf = (id: string) => {
    const e = store.get(id, { body: false })?.entity;
    const v = e && e.deleted === undefined && e.values[schema.types[e.type]?.titleField ?? ""];
    return typeof v === "string" ? v : undefined;
  };
  const defs = new Map<string, SaysType>();
  return (type: string, values: Readonly<Record<string, unknown>>): { says?: RecordSays } => {
    const t = schema.types[type];
    if (!t || type === "page") return {};
    const def = defs.get(type) ?? {
      titleField: t.titleField,
      fields: t.fields,
      roles: rolesOf(schema, type),
    };
    defs.set(type, def);
    return { says: recordSays(def, values, titleOf) };
  };
}

/**
 * The records a mention `[[Título]]` names (task 110, D-71): those of the user's collections and pages whose title is
 * that one, case and outer spaces aside, as the MCP's `read` and a relation by title find them (byName.ts), the
 * oldest first. Found through the search index (A-15), never by reading every record; at most twenty, with how many
 * there are; several say each what it is told by (problem 383).
 */
export function titledRows(store: UserStore, title: string): { rows: NamedRow[]; count: number } {
  if (!title.trim() || title.length > MAX_TITLE) throw new DataError("bad-request");
  const schema = store.schema();
  const shown = new Set(userTypes(store).map((t) => t.id));
  if (schema.types.page) shown.add("page");
  const hits = store.findByTitle(title).filter((h) => shown.has(h.type));
  const rows: NamedRow[] = [];
  const says = sayer(store);
  for (const h of hits.slice(0, MAX_TITLED)) {
    const t = schema.types[h.type];
    const e = store.get(h.id);
    if (!t || !e) continue;
    const start = hits.length > 1 && h.type !== "page" ? startOf(e.entity.body, h.title) : "";
    rows.push({
      id: h.id,
      type: h.type,
      collection: t.name,
      ...(t.icon ? { icon: t.icon } : {}),
      title: h.title,
      updated: e.entity.updated,
      ...(hits.length > 1 ? says(h.type, e.entity.values) : {}),
      ...(start ? { start } : {}),
    });
  }
  return { rows, count: hits.length };
}

export interface FoundRow extends TitledRow {
  /** Every word is in its title (not only in its text): it comes first. */
  inTitle: boolean;
}

const MAX_FOUND = 30;
const MAX_QUERY = 200;

/**
 * What «Buscar» (Ctrl+K) finds among the user's records and pages (task 169; decided 2026-11-30: it did not find the
 * pages and rows sought): every word typed as the start of a word anywhere in the title or the text, accents and
 * case aside, through the search index (A-15), those with them all in the title first; at most thirty, each with its
 * collection.
 */
export function foundRows(store: UserStore, q: string): { rows: FoundRow[] } {
  if (q.length > MAX_QUERY) throw new DataError("bad-request");
  const schema = store.schema();
  const shown = new Set(userTypes(store).map((t) => t.id));
  if (schema.types.page) shown.add("page");
  // Only among those: Boni's own records (each turn of a conversation) never take the place of his (D-93, task 274).
  const types = [...shown];
  const limit = MAX_FOUND;
  // Signs alone are no word of the index: the record titled so, whole (task 225, 540).
  const signs = !/[\p{L}\p{N}]/u.test(q);
  const ids = signs
    ? store
        .findByTitle(q)
        .filter((h) => shown.has(h.type))
        .slice(0, limit)
        .map((h) => h.id)
    : store.search(q, { types, limit });
  const inTitle = new Set(signs ? ids : store.search(q, { in: "title", types, limit }));
  const rows: FoundRow[] = [];
  const says = sayer(store);
  for (const id of ids) {
    if (rows.length >= MAX_FOUND) break;
    // Its values alone: a title and an instant need no text (task 173, A-49).
    const e = store.get(id, { body: false });
    const t = e ? schema.types[e.entity.type] : undefined;
    if (!e || !t || !shown.has(t.id)) continue;
    const title = e.entity.values[t.titleField];
    rows.push({
      id,
      type: t.id,
      collection: t.name,
      ...(t.icon ? { icon: t.icon } : {}),
      title: typeof title === "string" ? title : "",
      updated: e.entity.updated,
      inTitle: inTitle.has(id),
      ...says(t.id, e.entity.values),
    });
  }
  // Several of one name that say nothing else (notes): the start of the text of each (379).
  const alike = (r: FoundRow) => `${r.type}\n${r.title}\n${JSON.stringify(r.says ?? {})}`;
  const times = new Map<string, number>();
  for (const r of rows) times.set(alike(r), (times.get(alike(r)) ?? 0) + 1);
  for (const r of rows) {
    if (r.type === "page" || (times.get(alike(r)) ?? 0) < 2) continue;
    const words = r.says?.words ? "" : firstLine(store.get(r.id)?.entity.body ?? "");
    if (words) r.says = { ...r.says, words };
  }
  return { rows };
}

const MAX_LINE = 80;
/** The first line of a note's text that says something, without its marks. */
function firstLine(body: string): string {
  for (const line of body.slice(0, 2000).split("\n")) {
    const said = line.replace(/^[\s#>*+-]+|[*_`]+/g, "").trim();
    if (/[\p{L}\p{N}]/u.test(said))
      return said.length > MAX_LINE ? `${said.slice(0, MAX_LINE - 1)}…` : said;
  }
  return "";
}
