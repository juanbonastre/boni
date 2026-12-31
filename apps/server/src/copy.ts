/**
 * A device's copy of the collections, to open and search them without network (docs/datos.md §11.4, DT-43 and DT-44):
 * what `GET /api/data/copy` answers. The device says the number it has got to and the print of that change; each
 * answer says the number it brings it to, and everything the device may hold, so what it may no longer read leaves its
 * copy without being told (DT-35). Read by the thread that reads for the server (reads.ts, DT-36).
 */
import { createHash } from "node:crypto";
import type { Schema, TypeDef } from "@boni/entities";
import { type CopyRecord, reaches, type UserStore } from "@boni/store";
import { type CopyAnswer, type CopyTitle, ownTypes } from "@boni/views";
import { notesInTree } from "./data.ts";
import { typesShown } from "./typeList.ts";

/** At most so many records, or so many characters, in one answer (§11.4). */
export const COPY_PART = { records: 500, chars: 1_000_000 };

/**
 * What this server does with what was written without network (§11.6): makes a row with the device's id, joins field by
 * field, and deletes only what nobody changed.
 */
export const COPY_CAN = ["id", "offer", "seen"];

export interface CopyAsked {
  /** Until which change the device has everything; null with no copy yet. */
  since: number | null;
  /** The print of that change, as an answer gave it. */
  mark: string;
  /** The print of the names, columns, views and tree it has. */
  look: string;
  /** The collections the device keeps. */
  types: string[];
  /** One it wants whole, and the last record of it that it has (null: from the first). */
  whole: string | null;
  after: string | null;
}

/** Whose device asks, and what the store does not know of the account. */
export interface CopyFor {
  device: string;
  mailType: string | null;
  zone: string;
  /** The names of the account's external calendars. */
  external?: readonly string[];
}

const print = (what: unknown) =>
  createHash("sha256").update(JSON.stringify(what)).digest("base64url").slice(0, 22);

/** What the device may have a copy of: the user's collections and his pages, those this device may read. */
function copied(store: UserStore, device: string): TypeDef[] {
  const schema = store.schema();
  const page = schema.types.page;
  return [...ownTypes(schema), ...(page ? [page] : [])].filter((t) =>
    // The device's own level, never the models' (`access.as`, `access.level`): one closed to them is his to read.
    reaches(store.access.granted([`user:${device}`], t.id), "read"),
  );
}

/** For each schema, the last change of columns that changed what each collection's records hold (`recast`). */
const recasts = new WeakMap<Schema, Record<string, number>>();
function recastOf(store: UserStore): Record<string, number> {
  const schema = store.schema();
  const known = recasts.get(schema);
  if (known) return known;
  const above = (t: TypeDef): string[] => {
    const mother = t.parent ? schema.types[t.parent] : undefined;
    return mother ? [mother.id, ...above(mother)] : [];
  };
  const made = store.recast(
    Object.values(schema.types).map((t) => ({ id: t.id, above: above(t) })),
  );
  recasts.set(schema, made);
  return made;
}

/**
 * A collection's mark: when it changes, what the device has of it is not what it would be given now, and it asks for
 * it whole. Its level and what its columns hold; a column made or taken out changes no record, and comes with `look`.
 */
const markOf = (store: UserStore, t: TypeDef, device: string, recast: number) =>
  print([store.access.granted([`user:${device}`], t.id), recast]);

/** The names, columns, views and tree, which change without the number of the last change moving (§11.4). */
function looks(store: UserStore, types: readonly TypeDef[], o: CopyFor) {
  const readable = new Set(types.map((t) => t.id));
  return {
    // A count is of the records the device has, never one it was told: it would change the print at each record.
    types: typesShown(store, o.mailType)
      .filter((t) => readable.has(t.id))
      .map(({ count: _, ...t }) => t),
    defs: types,
    notes: types.filter((t) => !t.system && notesInTree(store, t)).map((t) => t.id),
    zone: o.zone,
    ...(o.external?.length ? { external: o.external } : {}),
  };
}

/** A collection as the copy has it: as the app gets it, without its count. */
export type NamedType = ReturnType<typeof looks>["types"][number];

/** What a record of a collection the device does not keep is called, for what points to it. */
const titleIn = (
  store: UserStore,
  e: { type: string; values: Record<string, unknown> },
  trashed: boolean,
): CopyTitle => ({
  type: e.type,
  title: String(e.values[store.schema().types[e.type]?.titleField ?? ""] ?? ""),
  ...(trashed ? { trashed } : {}),
});

/** One answer, and how many records it carries (what the audit says). */
export function copyRead(store: UserStore, q: CopyAsked, o: CopyFor): CopyAnswer<NamedType> {
  const types = copied(store, o.device);
  const readable = new Set(types.map((t) => t.id));
  // Deleted, its rows in the trash: what points to one still says how it is called.
  const deleted = Object.values(store.schema().types)
    .filter((t) => t.archived && !t.system)
    .map((t) => t.id)
    .filter((t) => reaches(store.access.granted([`user:${o.device}`], t), "read"));
  const recast = recastOf(store);
  const scope = Object.fromEntries(
    types.map((t) => [t.id, markOf(store, t, o.device, recast[t.id] ?? 0)]),
  );
  const names = looks(store, types, o);
  const look = print(names);
  const now = store.version();
  const at = (version: number) => ({ version, mark: store.changeMark(version) ?? "" });
  const said = {
    scope,
    ...(deleted.length ? { deleted } : {}),
    look,
    ...(look === q.look ? {} : { names }),
    can: COPY_CAN,
  };
  const nothing = { rows: [], titles: {}, gone: [], next: null };
  // A copy that is of another history: the server went back to a backup, and wrote on from there.
  const reset = q.since !== null && (q.since > now || (store.changeMark(q.since) ?? "") !== q.mark);
  if (q.since === null || reset)
    return { ...at(now), ...(reset ? { reset: true as const } : {}), ...said, ...nothing };

  const kept = new Set(q.types.filter((t) => readable.has(t)));
  const titles: Record<string, CopyTitle> = {};
  /** What the given records point to in a collection the device does not keep. */
  const name = (rows: readonly CopyRecord[]) => {
    for (const r of rows)
      for (const f of store.schema().types[r.type]?.fields ?? []) {
        if (f.type !== "relation") continue;
        const v = r.values[f.id];
        for (const id of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) {
          if (titles[id] !== undefined) continue;
          const e = store.get(id, { body: false })?.entity;
          if (!e || (kept.has(e.type) && e.deleted === undefined)) continue;
          if (reaches(store.access.granted([`user:${o.device}`], e.type), "read"))
            titles[id] = titleIn(store, e, e.deleted !== undefined);
        }
      }
  };

  if (q.whole !== null) {
    if (!readable.has(q.whole)) return { ...at(q.since), ...said, ...nothing };
    const { records, next } = store.wholeOf(q.whole, q.after, COPY_PART);
    kept.add(q.whole);
    name(records);
    return {
      // The device's number stays where it was: what changed meanwhile is asked for from it (§11.4).
      ...at(q.since),
      ...said,
      ...(q.after === null ? { size: store.sizeOf(q.whole) } : {}),
      rows: records,
      titles,
      gone: [],
      next,
    };
  }

  const { touched, upto } = store.touched(q.since, COPY_PART);
  const rows: CopyRecord[] = [];
  const gone: string[] = [];
  for (const t of touched) {
    if ("purged" in t) {
      gone.push(t.id);
      continue;
    }
    const { type } = t.record;
    if (!t.trashed && kept.has(type)) {
      rows.push(t.record);
      continue;
    }
    // Of Boni's own records (a proposal, a conversation) nothing is said; of the rest, that it is not in the copy, and
    // how it is called where the device may read it.
    if (store.schema().types[type]?.system && !readable.has(type)) continue;
    gone.push(t.id);
    if (readable.has(type) || deleted.includes(type))
      titles[t.id] = titleIn(store, t.record, !!t.trashed);
  }
  name(rows);
  return { ...at(upto), ...said, rows, titles, gone, next: upto < now ? "more" : null };
}

/** What a request asks (its query), or null when it makes no sense. */
export function copyAsked(p: URLSearchParams): CopyAsked | null {
  const since = p.get("since");
  if (since !== null && !/^\d{1,15}$/.test(since)) return null;
  const types = (p.get("types") ?? "").split(",").filter(Boolean);
  return {
    since: since === null ? null : Number(since),
    mark: p.get("mark") ?? "",
    look: p.get("look") ?? "",
    types,
    whole: p.get("whole"),
    after: p.get("after"),
  };
}
