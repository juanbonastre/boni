/**
 * What points to a record: the records whose relations name it, grouped by collection and field, and the titles of what
 * the record itself points to. Computed from the relations alone, for any collection (D-14): a person's projects,
 * movements and debts; a project's tasks and events. It takes the place of the lists Obsidian's views drew
 * (`![[person.base]]`).
 */
import type { UserStore } from "@boni/store";
import {
  type FoundRow,
  firstLine,
  foundRow,
  MAX_FOUND,
  ownTypes,
  pointsTo,
  type RelatedGroup,
  type RelatedShow,
  relatedGroups,
  sameSaid,
  sayer,
  startOfText,
  type TitledRow,
} from "@boni/views";
import { asShown, DataError, userTypes } from "./data.ts";

export function relatedTo(
  store: UserStore,
  id: string,
  show: RelatedShow = {},
): { groups: RelatedGroup[]; titles: Record<string, string> } {
  const e = store.get(id)?.entity;
  const own = e && userTypes(store).find((t) => t.id === e.type);
  if (!e || e.deleted !== undefined || !own) throw new DataError("not-found");
  // Only the collections with a record that points here are read, and without their texts: opening a row never costs
  // what every collection that could point to it holds (A-15, A-49).
  const from = new Set(store.linksTo(id).map((l) => l.type));
  const groups = relatedGroups(
    store.schema(),
    e,
    (type) => (from.has(type) ? store.entities(type, { body: false }) : []),
    show,
  );
  const { rows: _, ...named } = asShown(store, own, [e]);
  return { groups, ...named };
}

/**
 * The collections whose changes may change that answer (A-63): the record's own, those that point to it or may be made
 * to, and those of what it points to, whose titles it says.
 */
export function relatedReads(store: UserStore, id: string): string[] {
  const schema = store.schema();
  const e = store.get(id, { body: false })?.entity;
  const own = e && schema.types[e.type];
  if (!own) return [];
  const relations = own.fields.filter((f) => f.type === "relation" && !f.archived);
  const named = relations
    .flatMap((f) => [e.values[f.id]].flat())
    .filter((x) => typeof x === "string");
  return [
    ...new Set([
      own.id,
      ...store.linksTo(id).map((l) => l.type),
      ...ownTypes(schema)
        .filter((t) => pointsTo(schema, t, own.id).length > 0)
        .map((t) => t.id),
      ...relations.flatMap((f) => f.relation?.target ?? []),
      ...store.typesOf(named).values(),
    ]),
  ];
}

/** One of several of a title: how its text starts too, as it is written (problem 383). */
export interface NamedRow extends TitledRow {
  start?: string;
  /** It had that title and has another now, `title` (task 341). */
  was?: true;
}

const MAX_TITLED = 20;
const MAX_TITLE = 300;

/** What tells a record from another of its name, reading by its id alone each one it points to (A-15). */
const sayerOf = (store: UserStore) =>
  sayer(store.schema(), (id) => store.get(id, { body: false })?.entity ?? null);

/**
 * The records a mention `[[Título]]` names (task 110, D-71): those of the user's collections and pages whose title is
 * that one, case and outer spaces aside, as the MCP's `read` and a relation by title find them (byName.ts), the
 * oldest first. Found through the search index (A-15), never by reading every record; at most twenty, with how many
 * there are; several say each what it is told by (problem 383).
 *
 * After them, those that had that title and were renamed (task 341). With one that has it now, the mention may be of
 * either and the person chooses.
 * `unsure`: one in the trash had it too, so the only one here may not be the one it named; `perhaps`: nor while the
 * history is still being read.
 */
export function titledRows(
  store: UserStore,
  title: string,
): { rows: NamedRow[]; count: number; unsure?: true; perhaps?: true } {
  if (!title.trim() || title.length > MAX_TITLE) throw new DataError("bad-request");
  const schema = store.schema();
  const shown = mentioned(store);
  const now = store.findByTitle(title).filter((h) => shown.has(h.type));
  const before = store.titledBefore(title);
  const renamed = before.renamed.filter((r) => shown.has(r.type));
  const hits = [...now, ...renamed];
  const rows: NamedRow[] = [];
  const says = sayerOf(store);
  for (const h of hits.slice(0, MAX_TITLED)) {
    const t = schema.types[h.type];
    const e = store.get(h.id);
    if (!t || !e) continue;
    const start = hits.length > 1 && h.type !== "page" ? startOfText(e.entity.body, h.title) : "";
    rows.push({
      id: h.id,
      type: h.type,
      collection: t.name,
      ...(t.icon ? { icon: t.icon } : {}),
      title: h.title,
      updated: e.entity.updated,
      ...(hits.length > 1 ? says(h.type, e.entity.values) : {}),
      ...(start ? { start } : {}),
      ...("until" in h ? { was: true as const } : {}),
    });
  }
  const alone = !now.length && renamed.length === 1;
  return {
    rows,
    count: hits.length,
    ...(alone && before.unsure ? { unsure: true } : {}),
    ...(alone && before.partial ? { perhaps: true } : {}),
  };
}

/** The collections whose records a mention may name: the user's, and the pages. */
function mentioned(store: UserStore): Set<string> {
  const shown = new Set(userTypes(store).map((t) => t.id));
  if (store.schema().types.page) shown.add("page");
  return shown;
}

/** The titles one note may ask for at once. */
const MAX_NAMED = 2000;

/**
 * Of the titles a note mentions, those nobody has now and one record had: what it is called today, for the note to show
 * it (task 341). A title that may be of two (`either`) says nothing, as opening it does. The note is not written: undone the
 * renaming, or with another record of that title, its mention is what it says again.
 */
export function namedNow(store: UserStore, body: unknown) {
  const asked = (body as { titles?: unknown } | null)?.titles;
  if (!Array.isArray(asked)) throw new DataError("bad-request");
  const shown = mentioned(store);
  const now = new Map<string, { id: string; type: string; title: string }>();
  const either: string[] = [];
  for (const title of new Set(asked.slice(0, MAX_NAMED))) {
    if (typeof title !== "string" || !title.trim() || title.length > MAX_TITLE) continue;
    const before = store.titledBefore(title);
    const [one, ...others] = before.renamed.filter((r) => shown.has(r.type));
    if (!one) continue;
    if (
      others.length ||
      before.unsure ||
      before.partial ||
      store.findByTitle(title).some((h) => shown.has(h.type))
    ) {
      either.push(title);
      continue;
    }
    if (!one.title.trim()) continue;
    now.set(title, { id: one.id, type: one.type, title: one.title });
  }
  return { now: Object.fromEntries(now), either, version: store.version(), reads: [...shown] };
}

/** The titles of before brought up to date, between other requests: all of the history the first time (A-47). */
export async function titlesLearnt(store: UserStore): Promise<void> {
  while (store.learnTitles()) await new Promise((go) => setImmediate(go));
}

export const MAX_QUERY = 200;

/**
 * What «Buscar» (Ctrl+K) finds among the user's records and pages (task 169; decided 2026-11-30: it did not find the
 * pages and rows sought): every word typed as the start of a word anywhere in the title or the text, accents and
 * case aside, through the search index (A-15), those with them all in the title first; at most thirty, each with its
 * collection.
 */
export function foundRows(
  store: UserStore,
  q: string,
  /** Records found some other way: by the event of an external calendar that they are (D-36). */
  also: readonly string[] = [],
): { rows: FoundRow[] } {
  if (q.length > MAX_QUERY) throw new DataError("bad-request");
  const schema = store.schema();
  const shown = mentioned(store);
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
  for (const id of also) if (!ids.includes(id)) ids.push(id);
  const inTitle = new Set(signs ? ids : store.search(q, { in: "title", types, limit }));
  const rows: FoundRow[] = [];
  const says = sayerOf(store);
  for (const id of ids) {
    if (rows.length >= MAX_FOUND) break;
    // Its values alone: a title and an instant need no text (task 173, A-49).
    const e = store.get(id, { body: false });
    const row = e && shown.has(e.entity.type) && foundRow(schema, e.entity, inTitle.has(id), says);
    if (row) rows.push(row);
  }
  for (const r of sameSaid(rows)) {
    const words = firstLine(store.get(r.id)?.entity.body ?? "");
    if (words) r.says = { ...r.says, words };
  }
  return { rows };
}
