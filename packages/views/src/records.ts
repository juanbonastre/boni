/**
 * Records as the apps list them: a collection's rows with the titles of what they point to, what points to a record,
 * and what tells apart the ones a search finds. Pure, over whoever reads them: the server's store, or a device's copy
 * without network (docs/datos.md §11.5), so the two never say it differently.
 */
import {
  branch,
  type Entity,
  type Role,
  rolesOf,
  type Schema,
  type TypeDef,
  type Value,
} from "@boni/entities";
import { markdownToBlocks } from "./markdown.ts";
import { type RecordSays, recordSays, type SaysType } from "./recordSays.ts";

/** A record read by its id, in the trash or not: null when there is none (deleted for good). */
export type FindRecord = (id: string) => Pick<Entity, "type" | "values" | "deleted"> | null;

/** The user's collections: Boni's own and the deleted ones are not. */
export const ownTypes = (schema: Schema): TypeDef[] =>
  Object.values(schema.types).filter((t) => !t.system && !t.archived);

export interface ShownRow {
  id: string;
  /** The row's own collection when it is a daughter's (a mother's table has her daughters' rows: D-11). */
  type?: string;
  values: Record<string, Value>;
  updated: number;
}

/**
 * Rows of a type as a table shows them, with the titles of what their relations point to; `purged`, those of them that
 * were deleted for good, which have no title and are not one left untitled (task 245).
 */
export function shownRows(
  types: Schema["types"],
  def: TypeDef,
  entities: readonly Pick<Entity, "id" | "type" | "values" | "updated">[],
  find: FindRecord,
): { rows: ShownRow[]; titles: Record<string, string>; purged?: string[] } {
  const rows = entities.map((e) => {
    // A daughter with a title field of her own (moved in with it) shows it in her mother's title column.
    const own = types[e.type]?.titleField;
    const values =
      e.type !== def.id && own && own !== def.titleField && e.values[own] !== undefined
        ? { ...e.values, [def.titleField]: e.values[own] }
        : e.values;
    return {
      id: e.id,
      ...(e.type !== def.id ? { type: e.type } : {}),
      values,
      updated: e.updated,
    };
  });
  const titles: Record<string, string> = {};
  const purged: string[] = [];
  for (const f of def.fields.filter((x) => x.type === "relation")) {
    for (const r of rows) {
      const v = r.values[f.id];
      for (const id of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) {
        if (titles[id] !== undefined) continue;
        const e = find(id);
        if (!e) purged.push(id);
        const tf = e ? types[e.type]?.titleField : undefined;
        titles[id] = e && tf ? String(e.values[tf] ?? "") : "";
      }
    }
  }
  return { rows, titles, ...(purged.length ? { purged } : {}) };
}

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

const MAX_RELATED = 50;
/** So many of a group at most, asked for more. */
const MOST_RELATED = 20_000;

/** How many of some groups are asked for, by `type:field`; of the rest, the first fifty. */
export type RelatedShow = Readonly<Record<string, number>>;
/** As a request says it: `type:field:200,type:field:50`. What is not that is passed over. */
export const showSaid = (show: RelatedShow): string =>
  Object.entries(show)
    .map(([group, n]) => `${group}:${n}`)
    .join(",");
export function readShow(said: string | null): RelatedShow {
  const show: Record<string, number> = {};
  for (const x of (said ?? "").split(",")) {
    const [, group, n] = /^([^:]+:[^:]+):(\d{1,6})$/.exec(x) ?? [];
    if (group) show[group] = Math.min(Number(n), MOST_RELATED);
  }
  return show;
}

/** A collection's relations that are on the screen. */
const relationsOf = (t: TypeDef) =>
  t.fields.filter((f) => f.type === "relation" && !f.archived && !f.hidden);

/** The fields of a collection that may be made to point to a record of `type`: their target's branch has it (D-18). */
export const pointsTo = (schema: Schema, t: TypeDef, type: string) =>
  relationsOf(t).filter((f) => branch(schema, f.relation?.target ?? "").includes(type));

/** Whether a collection has any relation: one of its records may point to any record (`relatedGroups`). */
export const hasRelations = (t: TypeDef) => relationsOf(t).length > 0;

/**
 * What points to a record, grouped by collection and field: the records of the user's collections whose relations name
 * it. Also through a relation to another collection than the one it is in now: a record moved out of it keeps its
 * links, and they are seen from both ends (task 334). The first fifty of each, or as many as `show` asks for (task 344).
 */
export function relatedGroups(
  schema: Schema,
  record: { id: string },
  recordsOf: (type: string) => readonly Pick<Entity, "id" | "values">[],
  show: RelatedShow = {},
): RelatedGroup[] {
  const groups: RelatedGroup[] = [];
  for (const t of ownTypes(schema)) {
    const fields = relationsOf(t);
    if (!fields.length) continue;
    const date = t.fields.find((f) => f.type === "date" && !f.archived && !f.hidden);
    const entities = recordsOf(t.id);
    for (const f of fields) {
      const rows: RelatedRow[] = [];
      for (const x of entities) {
        const v = x.values[f.id];
        if (v !== record.id && !(Array.isArray(v) && v.includes(record.id))) continue;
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
        rows: rows.slice(0, Math.max(MAX_RELATED, show[`${t.id}:${f.id}`] ?? 0)),
      });
    }
  }
  return groups.sort(
    (a, b) => a.collection.localeCompare(b.collection) || a.fieldName.localeCompare(b.fieldName),
  );
}

/** A note that is more than an empty template: headings and blank lines alone do not count. */
export const hasNote = (body: string | undefined): boolean =>
  !!body && /[^\s#]/.test(body.replace(/^#+.*$/gm, ""));

const MAX_START = 160;
/** How much of a text is read to find how it starts. */
const START_IN = 2000;

/** The first words of a text that are not its own title; none when it has none. */
export function startOfText(body: string | undefined, title: string): string {
  const same = title.trim().toLowerCase();
  for (const b of markdownToBlocks((body ?? "").slice(0, START_IN))) {
    const said =
      "text" in b && typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
    if (said && said.toLowerCase() !== same) return said.slice(0, MAX_START);
  }
  return "";
}

/** What tells a record from another of its name (`recordSays`), each collection's fields worked out once. */
export function sayer(schema: Schema, find: FindRecord) {
  const titleOf = (id: string) => {
    const e = find(id);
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
      roles: rolesOf(schema, type) as Partial<Record<Role, string>>,
    };
    defs.set(type, def);
    return { says: recordSays(def, values, titleOf) };
  };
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
export interface FoundRow extends TitledRow {
  /** Every word is in its title (not only in its text): it comes first. */
  inTitle: boolean;
}

/** How many «Buscar» shows at most. */
export const MAX_FOUND = 30;

/** What is found of one record: null when it is not one of the user's (`sayer` for `says`). */
export function foundRow(
  schema: Schema,
  e: Pick<Entity, "id" | "type" | "values" | "updated">,
  inTitle: boolean,
  says: ReturnType<typeof sayer>,
): FoundRow | null {
  const t = schema.types[e.type];
  if (!t || (e.type !== "page" && (t.system || t.archived))) return null;
  const title = e.values[t.titleField];
  return {
    id: e.id,
    type: t.id,
    collection: t.name,
    ...(t.icon ? { icon: t.icon } : {}),
    title: typeof title === "string" ? title : "",
    updated: e.updated,
    inTitle,
    ...says(t.id, e.values),
  };
}

const alike = (r: FoundRow) => `${r.type}\n${r.title}\n${JSON.stringify(r.says ?? {})}`;
/** Which of the found are of one name and say nothing else (notes): each is told by the start of its text (379). */
export function sameSaid(rows: readonly FoundRow[]): FoundRow[] {
  const times = new Map<string, number>();
  for (const r of rows) times.set(alike(r), (times.get(alike(r)) ?? 0) + 1);
  return rows.filter((r) => r.type !== "page" && (times.get(alike(r)) ?? 0) > 1 && !r.says?.words);
}

const MAX_LINE = 80;
/** The first line of a note's text that says something, without its marks. */
export function firstLine(body: string): string {
  for (const line of body.slice(0, 2000).split("\n")) {
    const said = line.replace(/^[\s#>*+-]+|[*_`]+/g, "").trim();
    if (/[\p{L}\p{N}]/u.test(said))
      return said.length > MAX_LINE ? `${said.slice(0, MAX_LINE - 1)}…` : said;
  }
  return "";
}
