/**
 * «Papelera»: everything the user deleted that can come back (task 211, problems 9 and 15): his collections' rows (a
 * note, a row, a file), his pages, the views he built and his conversations with Boni, the latest first and a page at a time. A deleted
 * record keeps its row in the store with its trash mark, so listing them is a query by collection over the index that
 * holds that mark (`entities_type`), each cut at the page's size: never a read of every record. His deleted automations
 * and collections are in it too (D-145). Each kind comes back by its own route (a row's, a page's, a conversation's,
 * an automation's, a collection's). From here too each of the first three goes for good, or all of them («Vaciar»;
 * task 238, D-73); an automation's versions and a collection's columns are kept, so those two only come back. And in
 * how many pages a file is used, asked before it goes.
 */

import { CONVERSATION, trashedTurns } from "@boni/agent";
import type { TrashKind } from "@boni/entities/shared";
import type { UserStore } from "@boni/store";
import { DataError, trashedCollections, trashTypes, userTypes } from "./data.ts";
import { VIEW_TYPE } from "./ownViews.ts";

export interface TrashItem {
  kind: TrashKind;
  id: string;
  title: string;
  /** Its own icon (a page's) or its collection's. */
  icon?: string;
  /** A row's collection: its id and its name. */
  type?: string;
  collection?: string;
  /** When it was deleted (epoch ms); 0 for an automation deleted before that was kept (D-145). */
  deleted: number;
  /** A file whose contents are no longer kept (files.ts `sweep`): its row comes back without them. */
  lost?: true;
}

export const TRASH_PAGE = 50;
/** How many go for good in one step of «Vaciar»: the server answers the rest of the requests between two. */
const PURGE_AT_ONCE = 100;
/** How many files one question about their uses takes (a table's selection). */
const MAX_USES = 2000;
const USES_AT_ONCE = 100;

/** Where a page of the trash ends: the last one's instant and id (several go in one instant). */
function cursorOf(before: string | null): { deleted: number; id: string } | null {
  if (before === null) return null;
  const m = /^(\d{1,16})\.([A-Za-z0-9_-]{1,80})$/.exec(before);
  if (!m) throw new DataError("bad-request");
  return { deleted: Number(m[1]), id: m[2] as string };
}

/**
 * The trash from `before` (a page's `next`; null: the start). `rows`: the collections' rows too, the collections and
 * the automations, which only a personal device reads (as `/api/data/`); any device of the account sees its pages and
 * its conversations.
 */
export function trashOf(
  store: UserStore,
  o: { rows: boolean; before?: string | null; limit?: number },
): { items: TrashItem[]; next: string | null } {
  const at = cursorOf(o.before ?? null);
  const limit = o.limit ?? TRASH_PAGE;
  const types = store.schema().types;
  const mine = o.rows ? trashTypes(store) : [];
  // The views he built (docs/vistas.md) come back on the devices that make them: his own.
  const kinds = [
    types.page,
    types[CONVERSATION],
    ...(o.rows ? [types[VIEW_TYPE]] : []),
    ...mine,
  ].flatMap((t) => (t ? [t] : []));
  const found = kinds.flatMap((t) => {
    // A page's own icon, or the file a row holds; a collection that holds none has neither.
    const mark =
      t.id === "page" ? "f_icon" : t.fields.find((f) => f.type === "file" && !f.archived)?.id;
    return store
      .readQuery(
        `SELECT id, deleted, json_extract(vals, ?) AS title, json_extract(vals, ?) AS mark
         FROM entities WHERE type = ? AND deleted ${at ? "<= ? AND (deleted < ? OR id < ?)" : "IS NOT NULL"}
         ORDER BY deleted DESC, id DESC LIMIT ?`,
        [
          `$."${t.titleField}"`,
          `$."${mark ?? ""}"`,
          t.id,
          ...(at ? [at.deleted, at.deleted, at.id] : []),
          limit + 1,
        ],
      )
      .map((r) => ({ t, r }));
  });
  const kept = found.map(({ t, r }): TrashItem => {
    const row = t.id !== "page" && t.id !== CONVERSATION && t.id !== VIEW_TYPE;
    const mark = typeof r.mark === "string" ? r.mark : "";
    const icon = t.id === "page" ? mark : row ? t.icon : "";
    return {
      kind: row ? "row" : t.id === "page" || t.id === VIEW_TYPE ? t.id : "conversation",
      id: String(r.id),
      title: typeof r.title === "string" ? r.title : "",
      ...(icon ? { icon } : {}),
      ...(row ? { type: t.id, collection: t.name } : {}),
      deleted: Number(r.deleted),
      ...(row && mark && !store.fileInfo(mark) ? { lost: true as const } : {}),
    };
  });
  const all = [
    ...kept,
    ...(o.rows ? shapesIn(store) : []).filter(
      (x) => !at || x.deleted < at.deleted || (x.deleted === at.deleted && x.id < at.id),
    ),
  ].sort((a, b) => b.deleted - a.deleted || (a.id < b.id ? 1 : -1));
  const items = all.slice(0, limit);
  const last = items.at(-1);
  return { items, next: all.length > limit && last ? `${last.deleted}.${last.id}` : null };
}

/** The deleted automations and collections, which are no records: a few dozen at most, each read from its own list. */
const shapesIn = (store: UserStore): TrashItem[] => [
  ...store.journal.deletedAutomations().map((a) => ({
    kind: "automation" as const,
    id: a.id,
    title: a.name,
    deleted: a.deletedAt ?? 0,
  })),
  ...trashedCollections(store).map(({ id, name, icon, deleted }) => ({
    kind: "collection" as const,
    id,
    title: name,
    ...(icon ? { icon } : {}),
    deleted,
  })),
];

/**
 * The collections whose deleted records «Papelera» lists: the pages, the conversations and the user's own, a deleted
 * one too (task 244: its rows were nowhere, and «Vaciar» left them in the store).
 */
const listed = (store: UserStore): Set<string> =>
  new Set(["page", CONVERSATION, VIEW_TYPE, ...trashTypes(store).map((t) => t.id)]);

/**
 * Whether it was deleted for good: what a «Restaurar» or a «Deshacer» still on a screen is told, which is not that
 * another device restored it already.
 */
export const purged = (store: UserStore, id: string): boolean =>
  !store.get(id, { body: false }) && store.typesOf([id]).has(id);

/**
 * What the read of, or the write to, something that is not there is answered (404): `purged` when it was deleted for
 * good, so an app holding what was typed in it does not offer «Restaurar» (task 244). Its `error` stays the one the
 * apps of before know.
 */
export const missing = (store: UserStore, id: string) => ({
  error: "not-found",
  ...(purged(store, id) ? { purged: true } : {}),
});

/**
 * These records of the trash gone for good, each with what is only its own: a conversation's turns. Where a page's subpages went stays
 * said, by their ids alone (`whereLeft`, pages.ts): the page over it may still come back and take them.
 */
function purgeThese(store: UserStore, ids: readonly string[], device: string): number {
  return store.batch(() => {
    const kinds = store.typesOf(ids);
    const turns = ids.flatMap((id) =>
      kinds.get(id) === CONVERSATION ? trashedTurns(store, id) : [],
    );
    const gone = new Set(store.purge([...ids, ...turns], { actor: "user", device }));
    return ids.filter((id) => gone.has(id)).length;
  });
}

/**
 * «Borrar para siempre» (D-73): one thing of the trash, gone with its history, no Undo. Only by the user's hand on a
 * personal device (http.ts); no action of the list does it, so no assistant, automation or model can.
 */
export function purgeOne(store: UserStore, id: string, device: string): void {
  const e = store.get(id, { body: false })?.entity;
  if (!e || !listed(store).has(e.type)) throw new DataError("not-found");
  if (e.deleted === undefined) throw new DataError("conflict");
  purgeThese(store, [id], device);
}

/**
 * «Vaciar»: all that was in the trash up to `until` (when the latest thing the user saw there was deleted: what
 * another device deletes meanwhile stays), a step at a time. How many went.
 */
export async function emptyTrash(
  store: UserStore,
  until: string | null,
  device: string,
): Promise<number> {
  if (!until || !/^\d{1,16}$/.test(until)) throw new DataError("bad-request");
  const kinds = [...listed(store)];
  const each = kinds.map(() => "?").join(", ");
  let n = 0;
  for (;;) {
    const ids = store
      .readQuery(`SELECT id FROM entities WHERE type IN (${each}) AND deleted <= ? LIMIT ?`, [
        ...kinds,
        Number(until),
        PURGE_AT_ONCE,
      ])
      .map((r) => String(r.id));
    const went = ids.length ? purgeThese(store, ids, device) : 0;
    if (!went) return n;
    n += went;
    await new Promise((r) => setImmediate(r));
  }
}

/**
 * In how many of the user's pages (his own and his rows' texts) any of these rows is shown as a file, those rows aside:
 * what is said before they are deleted. Found through the search index, which holds every text (A-15): a page names the
 * file by its row's id.
 */
export function fileUses(store: UserStore, ids: unknown): { pages: number } {
  if (
    !Array.isArray(ids) ||
    ids.length > MAX_USES ||
    !ids.every((x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(x))
  )
    throw new DataError("bad-request");
  const going = [...new Set(ids as string[])];
  const gone = new Set(going);
  const shown = new Set(["page", ...userTypes(store).map((t) => t.id)]);
  const pages = new Set<string>();
  for (let i = 0; i < going.length; i += USES_AT_ONCE) {
    const some = going.slice(i, i + USES_AT_ONCE);
    // Each id by its longest run of letters and digits, which is one word of the index (`e_…`: its ULID).
    const words = some.map((id) => {
      const runs = id.match(/[A-Za-z0-9]+/g) ?? [];
      return `"${runs.reduce((a, b) => (b.length > a.length ? b : a), "")}"`;
    });
    for (const r of store.readQuery(
      `SELECT e.id, e.type, json_extract(e.vals, '$."f_spec"') AS spec, e.body
       FROM entities_fts f JOIN entities e ON e.id = f.entity
       WHERE entities_fts MATCH ? AND e.deleted IS NULL`,
      [`text : (${words.join(" OR ")})`],
    )) {
      const at = String(r.id);
      if (gone.has(at) || pages.has(at) || !shown.has(String(r.type))) continue;
      const text = String((r.type === "page" ? r.spec : r.body) ?? "");
      const named = (id: string) => (r.type === "page" ? `"file":"${id}"` : `](boni:${id})`);
      if (some.some((id) => text.includes(named(id)))) pages.add(at);
    }
  }
  return { pages: pages.size };
}
