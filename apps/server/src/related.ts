/**
 * What points to a record: for every collection with a relation whose target's branch holds the record's collection
 * (D-18), the records whose value names it, grouped by collection and field, and the titles of what the record itself
 * points to. Computed from the relations alone, for any collection (D-14): a person's projects, movements and debts; a
 * project's tasks and events. It takes the place of the lists Obsidian's views drew (`![[person.base]]`).
 */
import { branch, rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { type RecordSays, recordSays, type SaysType } from "@boni/views";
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
  for (const t of types) {
    const fields = t.fields.filter(
      (f) =>
        f.type === "relation" &&
        !f.archived &&
        !f.hidden &&
        branch(schema, f.relation?.target ?? "").includes(own.id),
    );
    if (!fields.length) continue;
    const date = t.fields.find((f) => f.type === "date" && !f.archived && !f.hidden);
    const entities = store.entities(t.id);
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
  return { groups, titles: asShown(store, own, [e.entity]).titles };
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
}

const MAX_TITLED = 20;
const MAX_TITLE = 300;

/**
 * The records a mention `[[Título]]` names (task 110, D-71): those of the user's collections and pages whose title is
 * that one, case and outer spaces aside, as the MCP's `read` and a relation by title find them (byName.ts), the
 * oldest first. Found through the search index (A-15), never by reading every record; at most twenty, with how many
 * there are.
 */
export function titledRows(store: UserStore, title: string): { rows: TitledRow[]; count: number } {
  if (!title.trim() || title.length > MAX_TITLE) throw new DataError("bad-request");
  const schema = store.schema();
  const shown = new Set(userTypes(store).map((t) => t.id));
  if (schema.types.page) shown.add("page");
  const hits = store.findByTitle(title).filter((h) => shown.has(h.type));
  const rows: TitledRow[] = [];
  for (const h of hits.slice(0, MAX_TITLED)) {
    const t = schema.types[h.type];
    const e = store.get(h.id);
    if (!t || !e) continue;
    rows.push({
      id: h.id,
      type: h.type,
      collection: t.name,
      ...(t.icon ? { icon: t.icon } : {}),
      title: h.title,
      updated: e.entity.updated,
    });
  }
  return { rows, count: hits.length };
}

export interface FoundRow extends TitledRow {
  /** Every word is in its title (not only in its text): it comes first. */
  inTitle: boolean;
  /** What tells it from another of the same name, or of none (task 221). */
  says?: RecordSays;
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
  // Asked for more than are shown: what is left out (Boni's own records) does not leave the list short.
  const limit = MAX_FOUND * 2;
  const inTitle = new Set(store.search(q, { in: "title", limit }));
  const rows: FoundRow[] = [];
  // Read by its id alone, one for each record shown at most (A-15).
  const titleOf = (id: string) => {
    const e = store.get(id, { body: false })?.entity;
    const v = e && e.deleted === undefined && e.values[schema.types[e.type]?.titleField ?? ""];
    return typeof v === "string" ? v : undefined;
  };
  const defs = new Map<string, SaysType>();
  const defOf = (t: { id: string; titleField: string; fields: SaysType["fields"] }) => {
    const known = defs.get(t.id);
    if (known) return known;
    const def = { titleField: t.titleField, fields: t.fields, roles: rolesOf(schema, t.id) };
    defs.set(t.id, def);
    return def;
  };
  for (const id of store.search(q, { limit })) {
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
      ...(t.id === "page" ? {} : { says: recordSays(defOf(t), e.entity.values, titleOf) }),
    });
  }
  return { rows };
}
