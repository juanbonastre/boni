import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  ancestors,
  branch,
  checkValue,
  convertValue,
  type Entity,
  type FieldDef,
  type FieldType,
  freeId,
  join,
  joinClashes,
  keyFrom,
  type Label,
  label,
  MAX_LONGTEXT,
  MAX_NAME,
  MAX_NEW_COLUMNS,
  MAX_OPTIONS,
  MAX_TEXT,
  NewCollectionError,
  type NewColumn,
  nameTaken,
  nameWith,
  newCollection,
  newColumn,
  optionAs,
  placeOf,
  ROLE_TYPES,
  ROLES,
  rolesOf,
  type SchemaOp,
  type SelectOption,
  sameName,
  type TypeDef,
  type Value,
  valueAs,
} from "@boni/entities";
import { OPTION_COLORS } from "@boni/entities/shared";
import {
  AI_LEVELS,
  type AiLevel,
  BODY,
  type Clash,
  closedToAi,
  filterReads,
  kindOf,
  languageOf,
  levelRank,
  type OpMeta,
  reaches,
  StoreError,
  titleColumn,
  type UserStore,
  wholeOf,
  type Zone,
} from "@boni/store";
import {
  dataRowFixed,
  filterErrors,
  hasNote,
  MAX_VIEWS,
  mergeViews,
  ownTypes,
  type SavedView,
  SYS,
  savedViewsOf,
  shownRows,
  textMark,
} from "@boni/views";
import { startsByBoni } from "./automationTriggers.ts";
import { offerClashes } from "./clashes.ts";
import { FOLDER_FIELD, mimeOf } from "./paths.ts";
import type { SystemCollections } from "./systemCollections.ts";
import { isSystemCollection } from "./systemIds.ts";

/**
 * The user's collections as Notion's databases (docs/nucleo.md plan PR 19): their types and fields, their
 * rows, and changes the user makes in a view (a cell edited in place, a row added, moved between a board's
 * columns or deleted). Only the user's own types (Boni's system types are not data to edit); every value
 * written here is the user's (integrity `user`, from this device), checked by the store against its field.
 */

export interface DataField {
  id: string;
  /** Its key (what a proposal's values are named by). */
  key: string;
  name: string;
  type: FieldDef["type"];
  options?: { id: string; name: string; color?: string }[];
  relation?: { target: string; many: boolean };
  /** A mother's field her daughter has (D-10): changed at the mother, never here. */
  inherited?: boolean;
}
export interface DataType {
  id: string;
  /** Its key, how the planner names it in plans and replies ("correo"); the id is its table's (`t_01…`). */
  key: string;
  /** Its mother collection (docs/clases.md): the tree of collections. */
  parent?: string;
  name: string;
  icon: string;
  titleField: string;
  fields: DataField[];
  /** The keys of the fields it has and no screen shows: an automation may still name one. */
  hiddenKeys?: string[];
  count: number;
  /** How much the models may see of it (the owner's choice). */
  level: AiLevel;
  /** Its own level, null when it has none, and the one it has then: its mother's (`under`) or the one for all. */
  own?: AiLevel | null;
  rest?: AiLevel;
  under?: string;
  /** The vault zone it came from, if any. */
  zone?: Zone;
  /** Parts of it with their own level (Notion's filters). */
  /** `holds`: its filter no longer says what he chose, so it holds for every record or for none (`listTypes`). */
  rules: { id: string; filter: unknown[]; level: AiLevel; holds?: "all" | "none" }[];
  /** A collection a connector fills (the mail's): the apps show it, never edit it (D-22). */
  readOnly?: boolean;
  /** How its rows open: as a mail (who, to whom, when, the text), instead of as a page. */
  view?: "mail";
  /** How its rows open as pages: properties unfolded or not, and the ones hidden one by one (decided 2026-10-22). */
  rowUi: RowUi;
  /** Boni's own records (systemCollections.ts): read only, never seen by a model. */
  system?: true;
  /**
   * The fields a person changes in one of Boni's collections («Mis datos», myData.ts: a row's name, mother, level and
   * eye are its collection's or its page's); the rest is computed. None in any other of Boni's.
   */
  editable?: string[];
}
export interface RowUi {
  open: boolean;
  hidden: string[];
  /** Its «Relacionado» unfolded, and the groups in it folded (`<collection>:<field>`, decided 2026-10-30). */
  related: boolean;
  folded: string[];
  /** Its table's columns' widths in px, by field (or a column of the table's own), as the user left them. */
  widths: Record<string, number>;
  /** Its views as tabs (task 69, Notion's): each its layout and settings, its id and name; none until one is made. */
  views: SavedView[];
}
const COLUMN = /^[A-Za-z0-9_.:-]{1,64}$/;
const widthsOf = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) return out;
  for (const [k, w] of Object.entries(v as Record<string, unknown>))
    if (COLUMN.test(k) && typeof w === "number" && Number.isInteger(w) && w >= 40 && w <= 1600)
      out[k] = w;
  return out;
};
const GROUP = /^[A-Za-z0-9_-]{1,64}:[A-Za-z0-9_-]{1,64}$/;
/** Where a collection's `RowUi` is kept (the store's settings: the account's, on every device). */
export const ROW_UI = "ui/row/";
/** How many times some saved view of his changed since the server started, by store: they leave nothing in its log (task 336). */
const viewChanges = new WeakMap<UserStore, number>();
export const viewsMoved = (store: UserStore) => viewChanges.get(store) ?? 0;
/** The same of how his collections look, views and all: another window of his asks for it on coming back (D-150). */
const lookChanges = new WeakMap<UserStore, number>();
export const moveLooks = (store: UserStore) =>
  lookChanges.set(store, (lookChanges.get(store) ?? 0) + 1);
const STARTED = Date.now().toString(36);
/** Another one after any of those changes, and after the server starts again. */
export const looksMark = (store: UserStore) => `${STARTED}.${lookChanges.get(store) ?? 0}`;
/** Every writer of `ROW_UI` that may change a view says it here: `setRowUi`, and the Undo of a run (runUndo.ts). */
export const moveViews = (store: UserStore) => {
  viewChanges.set(store, viewsMoved(store) + 1);
  moveLooks(store);
};
export function rowUiOf(store: UserStore, typeId: string): RowUi {
  try {
    const v = JSON.parse(store.setting(`${ROW_UI}${typeId}`) ?? "{}") as Partial<RowUi>;
    return {
      open: v.open !== false,
      hidden: Array.isArray(v.hidden) ? v.hidden.filter((x) => typeof x === "string") : [],
      related: v.related === true,
      folded: Array.isArray(v.folded)
        ? v.folded.filter((x) => typeof x === "string" && GROUP.test(x))
        : [],
      widths: widthsOf(v.widths),
      views: savedViewsOf(v.views),
    };
  } catch {
    return { open: true, hidden: [], related: false, folded: [], widths: {}, views: [] };
  }
}
/**
 * Folds or unfolds a collection's properties, or hides or shows some of them (fields it has); its rows'
 * «Relacionado», whole or group by group; its table's columns' widths; its views (task 69), all of them, with the ones
 * they were made from in `was`. Boni's own tables keep
 * only their widths and their views (their rows neither open nor fold).
 */
/** A collection's tabs as the app shows them: with none kept, its table, which a new one goes beside. */
export function tabsOf(store: UserStore, typeId: string): SavedView[] {
  const { views } = rowUiOf(store, typeId);
  if (views.length) return views;
  // The app's own id for it (store.ts, `FIRST_VIEW`).
  const name = languageOf(store) === "en" ? "Table" : "Tabla";
  return [{ id: "v_inicio", name, layout: "table" }];
}

export function setRowUi(
  store: UserStore,
  typeId: string,
  body: Record<string, unknown>,
): RowUi | { status: number; error: string } {
  const own = isSystemCollection(typeId);
  const t = own ? undefined : userTypes(store).find((x) => x.id === typeId);
  if (!own && !t) return { status: 404, error: "not-found" };
  if (own && Object.keys(body).some((k) => k !== "widths" && k !== "views" && k !== "was"))
    return { status: 400, error: "bad-body" };
  const next = rowUiOf(store, typeId);
  if (body.open !== undefined) {
    if (typeof body.open !== "boolean") return { status: 400, error: "bad-open" };
    next.open = body.open;
  }
  if (body.hidden !== undefined) {
    const ids = new Set(t?.fields.map((f) => f.id));
    if (
      !Array.isArray(body.hidden) ||
      body.hidden.some((x) => typeof x !== "string" || !ids.has(x))
    )
      return { status: 400, error: "bad-hidden" };
    next.hidden = [...new Set(body.hidden as string[])];
  }
  if (body.related !== undefined) {
    if (typeof body.related !== "boolean") return { status: 400, error: "bad-related" };
    next.related = body.related;
  }
  if (body.folded !== undefined) {
    if (
      !Array.isArray(body.folded) ||
      body.folded.length > 200 ||
      body.folded.some((x) => typeof x !== "string" || !GROUP.test(x))
    )
      return { status: 400, error: "bad-folded" };
    next.folded = [...new Set(body.folded as string[])];
  }
  if (body.views !== undefined) {
    // Every view as it came, or none: a view that is not one is refused, never dropped in silence.
    const views = savedViewsOf(body.views);
    if (!Array.isArray(body.views) || views.length !== body.views.length)
      return { status: 400, error: "bad-views" };
    // `was`, the views they were made from: what another tab or device changed since stays (problem 89).
    next.views = Array.isArray(body.was)
      ? mergeViews(savedViewsOf(body.was), views, next.views)
      : views;
    if (next.views.length > MAX_VIEWS) return { status: 409, error: "too-many-views" };
  }
  if (body.widths !== undefined) {
    const w = widthsOf(body.widths);
    if (
      typeof body.widths !== "object" ||
      body.widths === null ||
      Object.keys(w).length !== Object.keys(body.widths).length ||
      Object.keys(w).length > 200
    )
      return { status: 400, error: "bad-widths" };
    next.widths = w;
  }
  store.setSetting(`${ROW_UI}${typeId}`, JSON.stringify(next));
  if (body.views !== undefined) moveViews(store);
  else moveLooks(store);
  return next;
}
/** A pending proposal drawn as a row (`ghostRows`): its proposal's id, never an entity. */
export interface GhostRow {
  id: string;
  proposal: string;
  values: Record<string, Value>;
  updated: number;
}
export interface DataRow {
  id: string;
  /** The row's own collection when it is a daughter's (a mother's table has her daughters' rows: D-11). */
  type?: string;
  values: Record<string, Value>;
  updated: number;
  /** The row's free text (a note's body, Markdown), only when one row is asked for. */
  body?: string;
  /** What of it a person does not change, though its collection lets him change it elsewhere («Mis datos»). */
  fixed?: string[];
  /** An automation only Boni's code starts (`startsByBoni`): the app offers no «Ejecutar» in its row. */
  byBoni?: true;
  /** An automation whose draft is not the version that runs (AU-95): its row says «Con cambios». */
  changes?: true;
}

export class DataError extends Error {
  code: string;
  /** What the answer says besides its code (how many values a change would empty). */
  detail: Record<string, unknown> | undefined;
  constructor(code: string, detail?: Record<string, unknown>) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

/**
 * A row's fields changed since the app read them (task 211, problem 22): nothing of the write is made, and the answer
 * (409 «changed») says which fields and the row as it is now, for the app to show it and keep what was typed.
 */
export class RowChanged extends DataError {
  fields: string[];
  row: DataRow;
  constructor(fields: string[], row: DataRow) {
    super("changed");
    this.fields = fields;
    this.row = row;
  }
}

/** Whether something is in the trash: a write to it is answered apart (410 «deleted»), so an app offers «Restaurar». */
export const inTrash = (store: UserStore, id: string) =>
  store.get(id, { body: false })?.entity.deleted !== undefined;

/** The collection a row in the trash was in, by its name, when it is deleted too: what is written waits for both. */
export function collectionGone(store: UserStore, id: string): { collection?: string } {
  const def = store.schema().types[store.get(id, { body: false })?.entity.type ?? ""];
  return def?.archived ? { collection: def.name } : {};
}

/**
 * What the store refused of what it was asked, as `code`. Anything else (a full disk, a store that does not read, a
 * fault of Boni's) goes on as the failure it is: the answer is the server's 500 with its line in the log, never "that
 * value is not valid" (task 294).
 */
const refusedAs = <T>(code: string | (() => DataError), f: () => T): T => {
  try {
    return f();
  } catch (e) {
    if (!(e instanceof StoreError) || e.code === "broken") throw e;
    throw typeof code === "string" ? new DataError(code) : code();
  }
};

export const userTypes = (store: UserStore) => ownTypes(store.schema());

/** The records of a collection and of those under it, by their titles and in their order. */
export function recordsNamed(store: UserStore, type: string): { id: string; label: string }[] {
  const schema = store.schema();
  if (!schema.types[type]) return [];
  return branch(schema, type)
    .flatMap((id) => {
      const title = schema.types[id]?.titleField ?? "";
      return store
        .entities(id)
        .map((e) => ({ id: e.id, label: String(e.values[title] ?? "").trim() }));
    })
    .filter((x) => x.label)
    .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
}

/** The collections whose rows «Papelera» has: the user's, and those he deleted, whose rows in it stay there. */
export const trashTypes = (store: UserStore) =>
  Object.values(store.schema().types).filter((t) => !t.system);

const fieldsOf = (t: TypeDef): DataField[] =>
  t.fields
    .filter((f) => !f.hidden && !f.archived)
    .map((f) => ({
      id: f.id,
      key: f.key,
      name: f.name,
      type: f.type,
      ...(f.options
        ? { options: f.options.map((o) => ({ id: o.id, name: o.name, color: o.color })) }
        : {}),
      ...(f.relation ? { relation: { target: f.relation.target, many: f.relation.many } } : {}),
      ...(f.from ? { inherited: true } : {}),
    }));

const hiddenOf = (t: TypeDef) => {
  const keys = t.fields.flatMap((f) => (f.hidden && !f.archived ? [f.key] : []));
  return keys.length ? { hiddenKeys: keys } : {};
};

/**
 * Each collection's level for the models with where it comes from: its `own` (null: none), and the one it has without
 * it, its mother's (`under`, the one that closes it) or the one for all the collections (D-134).
 */
export function levelsOf(store: UserStore): (type: string) => {
  level: AiLevel;
  own: AiLevel | null;
  rest: AiLevel;
  under?: string;
} {
  const now = store.aiAccess();
  const own = store.aiOwn();
  const schema = store.schema();
  const all = store.aiDefault();
  return (type) => {
    const above = ancestors(schema, type).filter((a) => schema.types[a] && !schema.types[a].system);
    const mother = above[0];
    return {
      level: now[type] ?? "visible",
      own: own[type] ?? null,
      rest: mother ? (now[mother] ?? "visible") : all,
      ...(mother ? { under: mother } : {}),
    };
  };
}

/** The user's collections, and Boni's own records after them when given (read only, `private`: no model sees them). */
export function listTypes(store: UserStore, sys?: SystemCollections): DataType[] {
  const zones = store.zones();
  const levels = store.aiAccess();
  const levelOf = levelsOf(store);
  const rules = store.aiRules();
  const own = Object.values(sys?.types ?? {}).map(
    (t): DataType => ({
      id: t.id,
      key: t.key,
      name: t.name,
      icon: t.icon ?? "",
      titleField: t.titleField,
      fields: fieldsOf(t),
      // Counted without making them (task 43: making them to count cost the NAS up to a second).
      count: sys?.count(t.id) ?? 0,
      level: "private",
      rules: [],
      rowUi: rowUiOf(store, t.id),
      system: true,
      // «Automatizaciones» has nothing to change in a cell, and is not only to be read: «Nueva», its rows deleted.
      ...(t.id === SYS.data.id
        ? { editable: [...SYS.data.editable] }
        : t.id === SYS.automations.id
          ? { editable: [] }
          : {}),
    }),
  );
  const types = store.schema();
  const mine = userTypes(store)
    .map((t) => ({
      id: t.id,
      key: t.key,
      ...(t.parent ? { parent: t.parent } : {}),
      name: t.name,
      icon: t.icon ?? "",
      titleField: t.titleField,
      fields: fieldsOf(t),
      ...hiddenOf(t),
      // Her table's rows: hers and her daughters'.
      count: branch(types, t.id).reduce((n, id) => n + store.count(id), 0),
      ...levelOf(t.id),
      ...(zones[t.id] ? { zone: zones[t.id] } : {}),
      rules: rules
        .filter((r) => r.type === t.id)
        .map((r) => {
          const closes = levelRank(r.level) > levelRank(levels[t.id]);
          return {
            id: r.id,
            filter: r.filter,
            level: r.level,
            // It no longer says what he chose (`filterReads`): it holds for every record when it closes, or for none.
            ...(filterReads(r.filter, r.kinds, t)
              ? {}
              : { holds: closes ? ("all" as const) : ("none" as const) }),
          };
        }),
      rowUi: rowUiOf(store, t.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  return [...mine, ...own];
}

/**
 * The owner changes how much the models may see of a collection (from a personal device; the agent never can).
 * Lowering a private one needs `unlock`, which the app sends only from the collection's own page after he
 * confirms, so it is not undone by a slip.
 */
export function setProtection(
  store: UserStore,
  typeId: string,
  body: Record<string, unknown>,
  device: string,
): { id: string; level: AiLevel } | { status: number; error: string } {
  // Null: none of its own, as its mother or the rest.
  const level = body.level as AiLevel | null;
  if (level !== null && !AI_LEVELS.includes(level)) return { status: 400, error: "bad-level" };
  const type = store.schema().types[typeId];
  if (!type || type.system) return { status: 404, error: "not-found" };
  try {
    store.setAiAccess(type.id, level, device, { unlock: body.unlock === true });
  } catch (e) {
    if (e instanceof StoreError && e.code === "locked") return { status: 409, error: "locked" };
    throw e;
  }
  return { id: type.id, level: store.aiAccess()[type.id] ?? "visible" };
}

/** A word for these collections: another set of them has another, also one of as many. */
const those = (ids: readonly string[]) =>
  createHash("sha256")
    .update([...ids].sort().join(" "))
    .digest("hex")
    .slice(0, 16);

/**
 * The level of all the collections with none of their own (D-134), the owner's, from a personal device. One that opens
 * some says first how many and gives a word for exactly those (`which`), and is only done when the app sends that word
 * back, once he has read the number. What it closes can be opened again at once with `back`: those same ones, no others.
 */
export function setProtectionForAll(
  store: UserStore,
  body: Record<string, unknown>,
  device: string,
):
  | { all: AiLevel; was: AiLevel; back?: string }
  | { status: number; error: string; opens?: number; which?: string } {
  const level = body.level as AiLevel;
  if (!AI_LEVELS.includes(level) || level === "private") return { status: 400, error: "bad-level" };
  const opens = store.aiOpens(level);
  if (opens.length && body.opens !== those(opens))
    return { status: 409, error: "opens", opens: opens.length, which: those(opens) };
  const was = store.aiDefault();
  store.setAiDefault(level);
  const back = store.aiOpens(was);
  return { all: store.aiDefault(), was, ...(back.length ? { back: those(back) } : {}) };
}

/**
 * A part of a collection with its own level: adds (no `ruleId`), changes or (`remove`) deletes a rule. The filter
 * is Notion's, on the collection's own fields. Whatever would lower something private needs `unlock`, which the
 * app sends only from the collection's own page.
 */
export function setRule(
  store: UserStore,
  at: { type?: string; ruleId?: string },
  body: Record<string, unknown>,
  device: string,
  remove = false,
): { id: string } | { status: number; error: string } {
  const unlock = body.unlock === true;
  const was = at.ruleId ? store.aiRules().find((r) => r.id === at.ruleId) : undefined;
  if (at.ruleId && !was) return { status: 404, error: "not-found" };
  const typeId = was?.type ?? at.type ?? "";
  const type = store.schema().types[typeId];
  if (!type || type.system) return { status: 404, error: "not-found" };
  try {
    if (remove && was) {
      store.removeAiRule(was.id, device, { unlock });
      return { id: was.id };
    }
    const level = body.level as AiLevel;
    if (!AI_LEVELS.includes(level)) return { status: 400, error: "bad-level" };
    const filter = body.filter;
    if (!Array.isArray(filter) || !filter.length || filterErrors(filter).length)
      return { status: 400, error: "bad-filter" };
    const fields = new Set(type.fields.map((f) => f.id));
    // As it was, only its level changes: also when a column of it is gone.
    const same = was && JSON.stringify(was.filter) === JSON.stringify(filter);
    if (!same && !filter.every((r) => fields.has((r as { field: string }).field)))
      return { status: 400, error: "bad-filter" };
    const id = store.setAiRule(
      { ...(was ? { id: was.id } : {}), type: type.id, filter, level },
      device,
      { unlock },
    );
    return { id };
  } catch (e) {
    if (e instanceof StoreError && e.code === "locked") return { status: 409, error: "locked" };
    throw e;
  }
}

/** At most so many rows in one answer: each one's system columns are read apart (A-15); the rest are asked for next. */
const ROW_LIMIT = 2000;

/**
 * Where an answer goes on from: the last row it gave, «updated,id». A row changed or deleted since is no longer there:
 * then from the rows changed at its instant on, some of them given again, never one left out.
 */
function rowsAfter(all: readonly Entity[], after: string): readonly Entity[] {
  const at = Number(after.slice(0, after.indexOf(",")));
  const id = after.slice(after.indexOf(",") + 1);
  const i = all.findIndex((e) => e.updated === at && e.id === id);
  return i >= 0 ? all.slice(i + 1) : all.filter((e) => e.updated <= at);
}

/** One answer's rows out of all of them: how many there are, and where the next answer goes on from (none: the last). */
function rowPage(all: readonly Entity[], after: string | null | undefined) {
  const left = after ? rowsAfter(all, after) : all;
  const page = left.slice(0, ROW_LIMIT);
  const last = page.at(-1);
  return {
    page,
    total: all.length,
    next: last && left.length > page.length ? `${last.updated},${last.id}` : null,
  };
}

/**
 * The collection's pending proposals to create an entry, as rows drawn apart (decided 2026-10-22: ghost rows): not
 * entities, so nothing counts them (the AI, totals, charts); the app shows them dashed, accepted or rejected there.
 * Values come from the proposal's painted rows by field key: what a field cannot take is left out.
 */
export function ghostRows(store: UserStore, typeId: string): GhostRow[] {
  const def = userTypes(store).find((t) => t.id === typeId);
  if (!def) return [];
  const out: GhostRow[] = [];
  for (const p of store.journal.proposals("pending")) {
    if (p.tool !== "entities.create") continue;
    const rows = (p.view as { rows?: { arg: string; value?: unknown }[] } | null)?.rows ?? [];
    const key = String(rows.find((r) => r.arg === "type")?.value ?? "");
    if (key !== def.key && key !== def.id) continue;
    const values: Record<string, Value> = {};
    for (const r of rows) {
      if (!r.arg.startsWith("values.")) continue;
      const k = r.arg.slice("values.".length);
      const f =
        def.fields.find((x) => x.key === k || x.id === k) ??
        (k === "title" ? def.fields.find((x) => x.id === def.titleField) : undefined);
      if (!f || f.hidden) continue;
      const raw = typeof r.value === "string" ? r.value : r.value == null ? "" : String(r.value);
      if (!raw) continue;
      if (f.type === "select") {
        const o = f.options?.find((x) => x.name === raw || x.id === raw);
        if (o) values[f.id] = o.id;
      } else if (f.type === "number") {
        const n = Number(raw.replace(",", "."));
        if (Number.isFinite(n)) values[f.id] = n;
      } else if (f.type === "checkbox") values[f.id] = raw === "true";
      else if (["text", "longtext", "date", "time", "url"].includes(f.type)) values[f.id] = raw;
    }
    out.push({ id: `ghost:${p.id}`, proposal: p.id, values, updated: p.created });
  }
  return out;
}

/**
 * The rows of a type (the latest changed first), with the titles of what their relations point to: at most
 * `ROW_LIMIT`, of `total`; `next`, when there are more, is the `after` that gives those that follow (task 213).
 */
export function listRows(
  store: UserStore,
  type: string,
  sys?: SystemCollections,
  after?: string | null,
): {
  rows: DataRow[];
  titles: Record<string, string>;
  purged?: string[];
  total: number;
  next: string | null;
  ghosts: GhostRow[];
} {
  const mine = sys?.types[type];
  if (mine && type === SYS.data.id) {
    // «Mis datos» (myData.ts): in the tree's order, a row's mother by its name.
    const all = sys?.rows(type) ?? [];
    const titles = Object.fromEntries(all.map((e) => [e.id, String(e.values.f_titulo ?? "")]));
    return {
      rows: all.map(myDataRow),
      titles,
      total: all.length,
      next: null,
      ghosts: [],
    };
  }
  if (mine && type === SYS.automations.id) {
    // «Automatizaciones» (automationsCollection.ts).
    const rows = (sys?.rows(type) ?? []).map(automationRow);
    return { rows, titles: {}, total: rows.length, next: null, ghosts: [] };
  }
  if (mine) {
    // Boni's own records: the latest first, no relations, no proposals.
    const all = [...(sys?.rows(type) ?? [])].sort((a, b) => b.updated - a.updated);
    const { page, total, next } = rowPage(all, after);
    const rows = page.map((e) => ({ id: e.id, values: e.values, updated: e.updated }));
    return { rows, titles: {}, total, next, ghosts: [] };
  }
  const def = userTypes(store).find((t) => t.id === type);
  if (!def) throw new DataError("not-found");
  // A mother's table has her daughters' rows too, each with its own collection (docs/clases.md §2.3; D-11).
  // Their values alone, as a table shows them (A-49).
  const all = store
    .entities(type, { deep: true, body: false })
    .sort((a, b) => b.updated - a.updated);
  const { page, total, next } = rowPage(all, after);
  return {
    ...asShown(store, def, page),
    total,
    next,
    ghosts: after ? [] : ghostRows(store, type),
  };
}

/** More operations than this since the app last asked: it reads the collection again instead (`changedRows`). */
const CHANGES_LIMIT = 2000;

/**
 * What changed in some collections since the app last read them (task 211, problem 22): the rows made or changed, as
 * `listRows` gives them, and the ids of those that left (to the trash, to another collection). Only the operations
 * after `since` are read, never a collection. `full`: too many, or a collection itself changed: read them again.
 * `touched`: every collection of the user's with a record changed since, and its last change, for what on the screen is
 * made of several of them (a figure, a chart, a fed block; task 279), which is not sent here.
 */
export function changedRows(
  store: UserStore,
  types: readonly string[],
  since: number,
): {
  version: number;
  full?: true;
  types: Record<
    string,
    { rows: DataRow[]; titles: Record<string, string>; purged?: string[]; gone: string[] }
  >;
  touched?: Record<string, number>;
} {
  const version = store.version();
  if (since === version) return { version, types: {} };
  if (since > version || version - since > CHANGES_LIMIT) return { version, full: true, types: {} };
  const ch = store.changesSince(since);
  if (ch.schemaChanged) return { version, full: true, types: {} };
  const out: ReturnType<typeof changedRows>["types"] = {};
  const all = store.schema().types;
  const entities = ch.entities.map((e) => e.entity);
  const purged = entities
    .filter((e) => e.deleted !== undefined && !store.get(e.id, { body: false }))
    .map((e) => e.id);
  /** The collections with a record that points to each one that changed. */
  const pointing = new Map<string, string[]>();
  const named = (id: string) => {
    const types = pointing.get(id) ?? [...new Set(store.linksTo(id).map((l) => l.type))];
    pointing.set(id, types);
    return types;
  };
  for (const def of userTypes(store).filter((t) => types.includes(t.id))) {
    // A mother's table has her daughters' rows (D-11).
    const kinds = branch(store.schema(), def.id);
    const here = entities.filter((e) => e.deleted === undefined && kinds.includes(e.type));
    // Only of the user's records: what else changed (a page, Boni's own) says nothing here.
    const gone = entities.filter((e) => !here.includes(e) && !all[e.type]?.system);
    const shown = asShown(store, def, here);
    // What its rows point to may have another title now, though none of them changed (task 334).
    if (def.fields.some((f) => f.type === "relation"))
      for (const e of entities) {
        const title = e.values[all[e.type]?.titleField ?? ""];
        if (shown.titles[e.id] !== undefined || typeof title !== "string") continue;
        if (named(e.id).some((type) => kinds.includes(type))) shown.titles[e.id] = title;
      }
    // Of one deleted for good its links are gone with it: whoever has its name still puts that in its place.
    if (purged.length && def.fields.some((f) => f.type === "relation"))
      shown.purged = [...new Set([...(shown.purged ?? []), ...purged])];
    if (here.length || gone.length || Object.keys(shown.titles).length)
      out[def.id] = { ...shown, gone: gone.map((e) => e.id) };
  }
  const touched = Object.entries(store.touchedSince(since)).filter(([type]) => !all[type]?.system);
  return { version, types: out, touched: Object.fromEntries(touched) };
}

/**
 * What an answer was made of, for the app to ask it again only when one of them changes (task 279): the store's
 * version it was read at, and the user's collections it read, with those inside each.
 */
export const madeOf = (
  store: UserStore,
  read: Iterable<string>,
  version = store.version(),
): { version: number; reads: string[] } => {
  const schema = store.schema();
  const known = [...read].filter((t) => schema.types[t] && !schema.types[t]?.system);
  return { version, reads: [...new Set(known.flatMap((t) => branch(schema, t)))].sort() };
};

/** A row of «Mis datos» as the app takes it: its values, and what of it stays as it is (`dataRowFixed`). */
export function myDataRow(e: Entity): DataRow {
  const fixed = dataRowFixed(e.values);
  return {
    id: e.id,
    values: e.values,
    updated: e.updated,
    ...(fixed.length ? { fixed: [...fixed] } : {}),
  };
}
/** One row of «Mis datos» as the app takes it, made again (after a change to it); null when it is gone. */
export function myDataRowOf(sys: SystemCollections, id: string): DataRow | null {
  const e = sys.rows(SYS.data.id).find((r) => r.id === id);
  return e ? myDataRow(e) : null;
}

/** A row of «Automatizaciones» as the app takes it: it is renamed in its editor and switched there (AU-62). */
function automationRow(e: Entity): DataRow {
  const { [SYS.automations.changes]: changes, ...values } = e.values;
  return {
    id: e.id,
    values,
    updated: e.updated,
    fixed: [SYS.automations.title, SYS.automations.state],
    ...(startsByBoni(e.values[SYS.automations.trigger]) ? { byBoni: true as const } : {}),
    ...(changes ? { changes: true as const } : {}),
  };
}

/**
 * Rows of a type as a table shows them, with the titles of what their relations point to; `purged`, those of them that
 * were deleted for good, which have no title and are not one left untitled (task 245).
 */
export function asShown(
  store: UserStore,
  def: TypeDef,
  entities: readonly Entity[],
): { rows: DataRow[]; titles: Record<string, string>; purged?: string[] } {
  // Of what they point to only the title is said: never read with its text (A-49).
  const find = (id: string) => store.get(id, { body: false })?.entity ?? null;
  return shownRows(store.schema().types, def, entities, find);
}

/**
 * An option chosen, by its id, where the column's list had it and is a text now, or takes several: what it says there.
 * Whoever wrote it had not seen the change yet (without network, or in that same moment).
 */
export function chosenIn(store: UserStore, type: string, f: FieldDef, value: unknown): unknown {
  if (f.type === "multiselect" && typeof value === "string")
    return f.options?.some((o) => o.id === value) ? [value] : value;
  if (f.type !== "text" && f.type !== "longtext") return value;
  return optionNames(store, type, f.id, value) ?? value;
}
/** What the options of these ids were called in that column; undefined when they are not all options it had. */
export function optionNames(store: UserStore, type: string, field: string, value: unknown) {
  const ids = [value].flat();
  if (!ids.length || !ids.every((x) => typeof x === "string" && /^o_\w+$/.test(x)))
    return undefined;
  const were = store.optionsWere(type, field);
  const names = ids.map((x) => were.get(x as string));
  return names.every((n) => n !== undefined) ? names.join(", ") : undefined;
}

export const writesOf = (
  store: UserStore,
  type: string,
  values: unknown,
  who: Who,
): Record<string, { value: unknown; label: ReturnType<typeof label> }> => {
  const def = userTypes(store).find((t) => t.id === type);
  if (!def) throw new DataError("not-found");
  if (typeof values !== "object" || values === null || Array.isArray(values))
    throw new DataError("bad-values");
  const out: Record<string, { value: unknown; label: ReturnType<typeof label> }> = {};
  for (const [fid, value] of Object.entries(values as Record<string, unknown>)) {
    const f = def.fields.find((x) => x.id === fid && !x.archived);
    if (!f) throw new DataError("bad-field");
    out[fid] = {
      // What an option that is there no more was called is not a guest's to be told (D-139): a text is what they sent.
      value: isGuest(who) ? value : chosenIn(store, type, f, value),
      label: valueLabel(who, f.sensitivity ?? def.sensitivity, Boolean(def.thirdParty)),
    };
  }
  return out;
};
const isGuest = (who: Who): boolean =>
  typeof who === "object" && kindOf(who.meta.by ?? "") === "guest";
/** What a value written in a row is labelled with: the owner's own, or what whoever writes it was given. */
const valueLabel = (who: Who, sensitivity: TypeDef["sensitivity"], thirdParty: boolean): Label =>
  typeof who === "object"
    ? join(who.label, label("user", sensitivity, [], thirdParty))
    : label("user", sensitivity, [{ kind: "user-edit", id: who ?? "device" }], thirdParty);

/** What was wrong with some values a write was refused for: a text over its limit, or the kind that did not fit. */
export function refusedValues(def: TypeDef | undefined, writes: unknown): DataError {
  const values = (writes && typeof writes === "object" ? writes : {}) as Record<string, unknown>;
  const f = def?.fields.find((x) => x.id in values && !checkValue(x, values[x.id]).ok);
  const v = f && values[f.id];
  const max = f?.type === "text" ? MAX_TEXT : f?.type === "longtext" ? MAX_LONGTEXT : null;
  if (max !== null && typeof v === "string" && v.length > max)
    return new DataError("too-long", { max });
  return new DataError("bad-values", f ? { kind: f.type } : undefined);
}

/**
 * Who changes the collections: the owner from a device (its id, from a route), or an action's run (docs/sistema.md §4.1:
 * the planner, a flow, an assistant), with its meta (Undo of the run takes it back) and the label of what it was
 * given. The routes and the actions run this same code.
 */
export interface DataWho {
  meta: OpMeta;
  label: Label;
  /** The collections it knows of, by id: a name one of the others has is not refused to it, which would tell of it (DT-22). */
  knows?: (type: string) => boolean;
}
type Who = string | DataWho | undefined;
/** Which collections whoever asks knows of: all of them, the owner. */
const knownTo = (who: Who): ((type: string) => boolean) =>
  (typeof who === "object" && who.knows) || (() => true);
export const meta = (who?: Who): OpMeta =>
  typeof who === "object" ? who.meta : { actor: "user" as const, ...(who ? { device: who } : {}) };
/** What a change to a collection is labelled with: the owner's edit, or what the run was given (at least as sensitive). */
const editLabel = (who: Who, sensitivity: TypeDef["sensitivity"]): Label =>
  typeof who === "object"
    ? join(who.label, label("user", sensitivity, []))
    : label("user", sensitivity, [{ kind: "user-edit", id: who ?? "?" }]);

export function createRow(store: UserStore, type: string, values: unknown, who?: Who, id?: string) {
  return refusedAs(
    () => refusedValues(store.schema().types[type], values),
    () => {
      const e = store.create(type, writesOf(store, type, values, who), meta(who), id);
      return { id: e.entity.id, values: e.entity.values, updated: e.entity.updated };
    },
  );
}

/**
 * «Duplicar» of a row (task 223): another of its collection with `title`, its values and its text, each with where it
 * came from. What no screen shows (where a record was read from) stays the original's alone.
 */
export function copyRow(
  store: UserStore,
  type: string,
  id: unknown,
  title: unknown,
  device?: string,
  /** Its id, and the values it has instead of the copied ones (a day of a series set apart: seriesEdit.ts). */
  own?: { id: string; values: Record<string, unknown> },
) {
  const e = typeof id === "string" ? store.get(id) : null;
  const def = userTypes(store).find((t) => t.id === type);
  if (!e || !def || e.entity.type !== type || e.entity.deleted !== undefined)
    throw new DataError("not-found");
  const mine = label("user", def.sensitivity, [{ kind: "user-edit", id: device ?? "device" }]);
  const from = (field: string) => {
    const was = e.labels[field];
    return was ? join(was, mine) : mine;
  };
  const writes: Record<string, { value: unknown; label: Label }> = {};
  for (const f of def.fields) {
    let value = e.entity.values[f.id];
    // A record it points to and that is gone (in the trash), or in a collection the relation is not to since it was
    // moved, is not pointed to anew: no write takes it.
    if (f.relation) {
      const { many } = f.relation;
      const there = (x: unknown) => !!x && !store.misfit(type, f.id, many ? [x] : x);
      value = Array.isArray(value) ? value.filter(there) : there(value) ? value : null;
    }
    if (f.archived || f.hidden || isEmptyValue(value)) continue;
    writes[f.id] = { value, label: from(f.id) };
  }
  if (typeof title === "string" && title.length <= MAX_TEXT && writes[def.titleField])
    writes[def.titleField] = { value: title, label: from(def.titleField) };
  if (e.entity.body) writes[BODY] = { value: e.entity.body, label: from(BODY) };
  for (const [f, w] of Object.entries(own ? writesOf(store, type, own.values, device) : {}))
    if (isEmptyValue(w.value as Value)) delete writes[f];
    else writes[f] = w;
  const { entity } = store.create(type, writes, meta(device), own?.id);
  // With its text, which this device has not: a duplicate opened without network would show none (DT-45).
  return {
    id: entity.id,
    values: entity.values,
    updated: entity.updated,
    ...(entity.body ? { body: entity.body } : {}),
  };
}

/** The images a page can paint in a note's text (an SVG in an image cannot run anything), and how big at most. */
const INLINE = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/svg+xml",
]);
export const MAX_INLINE_BYTES = 8 * 1024 * 1024;

/**
 * An image of the user's as data for a note's text (base64, which every host's transport carries as text, decided
 * 2026-10-30); null when there is none, it is not an image a page paints, or it is too big (the note shows a card
 * that opens it instead).
 */
export function fileInline(store: UserStore, sha: string): { mime: string; data: string } | null {
  if (!/^[0-9a-f]{64}$/.test(sha)) return null;
  const info = store.fileInfo(sha);
  if (!info || info.size > MAX_INLINE_BYTES) return null;
  const mime = INLINE.has(info.mime) ? info.mime : imageOf(store, sha);
  const f = mime ? store.getFile(sha) : null;
  return f && mime ? { mime, data: Buffer.from(f.data).toString("base64") } : null;
}

/**
 * Which image a file is by how its bytes start, when what it came as does not say it: its kind is the one of the first
 * name its bytes came under, which may have had no extension, or what a mail called it (task 274).
 */
function imageOf(store: UserStore, sha: string): string | null {
  let head = "";
  for (const part of store.fileChunks(sha)) {
    head = Buffer.from(part.subarray(0, 12)).toString("latin1");
    break;
  }
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(head)) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  if (/^ftypavi[fs]$/.test(head.slice(4))) return "image/avif";
  return null;
}

/** The id a device gives a row it makes: as the store's own (`newId("e")`). */
export const ROW_ID = /^e_[0-9a-hjkmnp-tv-z]{26}$/;
/**
 * The row a file already made under the id its device sent it with (task 315): sent again because its answer was lost,
 * it is that one, as it is now. null when the id never made a row. "taken" when what it made is not this file, is in the
 * trash or gone, or is of a collection the device may not read: the device sends it with another id. So the bytes and
 * the id say it together: neither the same photo added twice nor two files of one name are ever joined.
 */
export function fileMade(
  store: UserStore,
  id: string,
  sha: string,
  device?: string,
): Entity | "taken" | null {
  const type = store.typesOf([id]).get(id);
  if (type === undefined) return null;
  const e = store.get(id, { body: false })?.entity;
  const there =
    e?.deleted === undefined &&
    userTypes(store).some((t) => t.id === type) &&
    reaches(store.access.granted([`user:${device ?? "device"}`], type), "read") &&
    Object.values(store.madeWith(id)?.values ?? {}).includes(sha);
  return e && there ? e : "taken";
}

/** Where a file pasted or dropped into a page goes when the account has chosen (decided 2026-10-30). */
export const FILES_INTO = "files/into";
/** The biggest file a page takes pasted or dropped (it travels as base64 in one request). */
export const MAX_PASTED_BYTES = 5 * 1024 * 1024;

/**
 * A file pasted or dropped into a page, kept as a row of a collection that holds files: the one the account chose,
 * or the only one the models may see; with several and no choice yet, the app asks (`choose`, with the options) and
 * may keep the answer (`remember`). Its title is its name; the page shows it by the row's id. `id`: the one its device
 * gave it, so that sent again it is kept once (`fileMade`).
 */
export function addFile(
  store: UserStore,
  body: Record<string, unknown>,
  device?: string,
):
  | { id: string; name: string; type: string }
  | { status: number; error: string; options?: { type: string; name: string }[] } {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 200 || /[/\\]/.test(name) || name.startsWith("."))
    return { status: 400, error: "bad-name" };
  const data = typeof body.data === "string" ? body.data : "";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { status: 400, error: "bad-data" };
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.length > MAX_PASTED_BYTES) return { status: 413, error: "too-big" };
  const id = body.id;
  if (id !== undefined && (typeof id !== "string" || !ROW_ID.test(id)))
    return { status: 400, error: "bad-id" };
  const holders = userTypes(store).filter((t) =>
    t.fields.some((f) => f.type === "file" && !f.archived),
  );
  const levels = store.aiAccess();
  const kept = store.setting(FILES_INTO);
  let into = typeof body.into === "string" ? body.into : null;
  if (into !== null && !holders.some((t) => t.id === into))
    return { status: 400, error: "bad-into" };
  if (into && body.remember === true) store.setSetting(FILES_INTO, into);
  const made = id && fileMade(store, id, createHash("sha256").update(bytes).digest("hex"), device);
  if (made === "taken") return { status: 409, error: "taken" };
  if (made) {
    const title = userTypes(store).find((t) => t.id === made.type)?.titleField ?? "";
    return { id: made.id, name: String(made.values[title] ?? name), type: made.type };
  }
  if (!into && kept && holders.some((t) => t.id === kept)) into = kept;
  if (!into) {
    const seen = holders.filter((t) => !closedToAi(levels[t.id]));
    if (seen.length === 1) into = (seen[0] as TypeDef).id;
  }
  const def = holders.find((t) => t.id === into);
  if (!def)
    return {
      status: 409,
      error: "choose",
      options: holders.map((t) => ({ type: t.id, name: t.name })),
    };
  const field = def.fields.find(
    (f) => f.type === "file" && !f.archived,
  ) as TypeDef["fields"][number];
  const sha = store.putFile(bytes, mimeOf(name));
  const free = freeFileName(store, def, name);
  const row = createRow(store, def.id, { [def.titleField]: free, [field.id]: sha }, device, id);
  return { id: row.id, name: free, type: def.id };
}

/** A file's name in its collection and folder: «acta (2).pdf» when there is an «acta.pdf» (two files are told apart). */
export function freeFileName(
  store: UserStore,
  def: TypeDef,
  name: string,
  folder?: unknown,
): string {
  const taken = new Set(
    store
      .entities(def.id)
      .filter((e) => e.values[FOLDER_FIELD] === folder)
      .map((e) => String(e.values[def.titleField] ?? "")),
  );
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${base} (${n})${ext}`;
  return free;
}

/** From here a note's text has a mark, and the app sends what changes in it (task 225, problem 411). */
const LONG_BODY = 16_000;
/** What names a long text: a part of it (`bodyPart`) goes only into the very text it was made on. */
export const markOf = (body: string | undefined): { bodyMark?: string } =>
  body && body.length >= LONG_BODY
    ? { bodyMark: createHash("sha256").update(body, "utf16le").digest("base64url") }
    : {};

/** `now` with a part of the app's put in it: `cut` characters from `at` go and `put` comes in their place. */
export function withPart(now: string | undefined, part: unknown): string {
  const p = (part && typeof part === "object" ? part : {}) as Record<string, unknown>;
  const { of, at, cut, put } = p;
  if (typeof of !== "string" || typeof put !== "string") throw new DataError("bad-body");
  if (!Number.isInteger(at) || !Number.isInteger(cut)) throw new DataError("bad-body");
  const mark = markOf(now).bodyMark;
  // Another text than the app had: nothing is written, and it sends the whole of its own.
  if (!mark || mark !== of) throw new DataError("body-changed");
  const from = at as number;
  const to = from + (cut as number);
  const text = now as string;
  if (from < 0 || to < from || to > text.length) throw new DataError("bad-body");
  return text.slice(0, from) + put + text.slice(to);
}

/** One row with its body (a row opened as a page). */
export function getRow(
  store: UserStore,
  id: string,
): DataRow & { type: string; bodyMark?: string } {
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined || !userTypes(store).some((t) => t.id === e.entity.type))
    throw new DataError("not-found");
  return {
    id: e.entity.id,
    type: e.entity.type,
    values: e.entity.values,
    updated: e.entity.updated,
    body: e.entity.body ?? "",
    ...markOf(e.entity.body),
  };
}

/**
 * The fields of a write whose value is neither one the app says it had (`was`: by field, every value it knows of,
 * the one it started from and those it wrote itself since) nor already the one it writes. A field with no `was` is
 * written as before. Each with how to tell a value the app knows.
 */
export function changedSince(
  def: TypeDef | undefined,
  now: Record<string, Value>,
  values: unknown,
  was: unknown,
): [field: string, known: (v: Value) => boolean][] {
  const isMap = (x: unknown): x is Record<string, unknown> =>
    typeof x === "object" && x !== null && !Array.isArray(x);
  if (!isMap(was) || !isMap(values)) return [];
  return Object.entries(values).flatMap(([fid, value]) => {
    const known = Object.hasOwn(was, fid) ? was[fid] : undefined;
    const f = def?.fields.find((x) => x.id === fid);
    if (!Array.isArray(known) || !f) return [];
    const kept = (v: unknown) => {
      const c = checkValue(f, v ?? null);
      return c.ok ? (c.value ?? null) : v;
    };
    // A mother's table shows a daughter's own title in the mother's title column (`asShown`).
    const has = [
      now[fid] ?? null,
      ...(def && f.from && now[def.titleField] ? [now[def.titleField]] : []),
    ];
    const knows = known.map(kept);
    const same = [...knows, kept(value)].some((v) => has.some((h) => isDeepStrictEqual(v, h)));
    return same
      ? []
      : [[fid, (v: Value) => knows.some((k) => isDeepStrictEqual(k, kept(v)))] as const];
  });
}

export function updateRow(
  store: UserStore,
  id: string,
  values: unknown,
  who?: Who,
  body?: unknown,
  was?: unknown,
  bodyPart?: unknown,
  /** The marks (`textMark`) of the texts this one was written on: over any other, nothing is written (task 245). */
  bodyWas?: unknown,
) {
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined || !userTypes(store).some((t) => t.id === e.entity.type))
    throw new DataError("not-found");
  try {
    const writes = writesOf(store, e.entity.type, values ?? {}, who);
    // Who wrote what is the whole store's to say: a guest's (`access.as`) says nothing of the others.
    const all = wholeOf(store);
    const changed = changedSince(store.schema().types[e.entity.type], e.entity.values, values, was);
    // What an automation or an assistant wrote there meanwhile gives way and is offered in the Bandeja (DT-16); what
    // another of the person's devices wrote is asked about, as he may not know of it (task 211), also when one of those
    // wrote over it after.
    const others = changed.map(([f, known]) => [f, all.writersSince(id, f, known)] as const);
    // A guest is asked about any change: by which ones they are not, they would learn what a value was before.
    const his = others
      .filter(([, l]) => isGuest(who) || !l.length || l.some((w) => w.person))
      .map(([f]) => f);
    if (his.length)
      throw new RowChanged(his, {
        id,
        values: e.entity.values,
        updated: e.entity.updated,
      });
    const text = bodyPart !== undefined ? withPart(e.entity.body, bodyPart) : body;
    if (text !== undefined) {
      if (typeof text !== "string") throw new DataError("bad-body");
      if (text.length > MAX_LONGTEXT) throw new DataError("too-long", { max: MAX_LONGTEXT });
      const now = e.entity.body ?? "";
      if (Array.isArray(bodyWas) && now !== text && !bodyWas.includes(textMark(now)))
        throw new DataError("text-changed", { text: now, ...markOf(now) });
      const def = userTypes(store).find((t) => t.id === e.entity.type);
      writes[BODY] = {
        value: text || null,
        label: valueLabel(who, def?.sensitivity ?? "personal", Boolean(def?.thirdParty)),
      };
    }
    const u = store.batch(() => {
      const done = store.update(id, writes, meta(who));
      const clashes = others.flatMap(([field, [other]]): Clash[] => {
        const kept = done.entity.values[field] ?? null;
        const l = e.labels[field] ?? writes[field]?.label;
        if (!other || !l || !Object.hasOwn(writes, field)) return [];
        const left = e.entity.values[field] ?? null;
        return [{ field, was: null, kept, left, label: l, mine: false, other }];
      });
      offerClashes(all, id, clashes, meta(who));
      return done;
    });
    return {
      id: u.entity.id,
      values: u.entity.values,
      updated: u.entity.updated,
      // Only of the text as it was sent: a store that kept it another way gives none, and the next goes whole.
      ...(text !== undefined && u.entity.body === text ? markOf(text as string) : {}),
    };
  } catch (err) {
    if (!(err instanceof StoreError) || err.code === "broken") throw err;
    throw refusedValues(store.schema().types[e.entity.type], values);
  }
}

export function removeRow(store: UserStore, id: string, who?: Who) {
  const e = store.get(id);
  if (!e || e.entity.deleted !== undefined || !userTypes(store).some((t) => t.id === e.entity.type))
    throw new DataError("not-found");
  store.remove(id, meta(who));
}
/**
 * Refuses a change of a row that is not as whoever asks knew it (`was`, `bodyWas`: as `updateRow` takes them), for what
 * does not write it now: one that is deleted, or only proposed.
 */
export function mustBe(
  store: UserStore,
  e: Entity,
  { values, was, bodyWas }: { values: unknown; was?: unknown; bodyWas?: unknown },
): void {
  const changed = changedSince(store.schema().types[e.type], e.values, values, was);
  const row = { id: e.id, values: e.values, updated: e.updated };
  if (changed.length)
    throw new RowChanged(
      changed.map(([f]) => f),
      row,
    );
  const text = e.body ?? "";
  if (Array.isArray(bodyWas) && !bodyWas.includes(textMark(text)))
    throw new DataError("text-changed", { text, ...markOf(text) });
}

/**
 * A row back from the trash. Of a collection deleted since, the collection comes back with it (and those it was in),
 * as there is nowhere else to put it: answered by its name, which gets a number when another has taken it (task 244).
 */
export function restoreRow(store: UserStore, id: string, who?: Who): { collection?: string } {
  const e = store.get(id);
  const def = trashTypes(store).find((t) => t.id === e?.entity.type);
  if (e?.entity.deleted === undefined || !def) throw new DataError("not-found");
  return store.batch(() => {
    const back = def.archived === true;
    if (back) bringBack(store, def, who);
    store.restore(id, meta(who));
    const name = store.schema().types[def.id]?.name ?? def.name;
    return back ? { collection: name } : {};
  });
}

/** A deleted collection back with its mothers that were deleted after it. */
function bringBack(store: UserStore, def: TypeDef, who?: Who): void {
  for (let t: TypeDef | undefined = def; t; t = store.schema().types[t.parent ?? ""]) {
    if (!t.archived) continue;
    const { id, key, name } = t;
    const others = userTypes(store);
    const taken = (n: string) => others.some((x) => sameName(x.name, n));
    let free = name;
    for (let n = 2; taken(free); n++) free = nameWith(name, ` ${n}`);
    store.applySchema({ op: "archive_type", type: id, archived: false }, meta(who));
    if (free !== name)
      store.applySchema(
        { op: "rename_type", type: id, key, name: free, label: editLabel(who, t.sensitivity) },
        meta(who),
      );
  }
}

// ------------------------------------------------------------------ the tree (docs/clases.md §2.7)

/** Where a collection's choice of showing its notes in the tree is kept (the account's, on every device). */
export const TREE_UI = "ui/tree/";

/**
 * Whether a collection's records with a note show in the tree: the user's choice; by default only in a collection
 * with no properties of its own besides the title (a folder of notes), so the tree has no noise.
 */
export function notesInTree(store: UserStore, def: TypeDef): boolean {
  const v = store.setting(`${TREE_UI}${def.id}`);
  if (v === "1" || v === "0") return v === "1";
  return fieldsOf(def).every((f) => f.id === def.titleField);
}

export interface TreeCollection {
  id: string;
  parent?: string;
  name: string;
  icon: string;
  count: number;
  level: AiLevel;
  /** Whether its records with a note show in the tree. */
  notes: boolean;
}

/** The tree: every collection of the user with its mother, and the records with a note of those that show them. */
export function treeOf(store: UserStore): {
  collections: TreeCollection[];
  notes: { id: string; type: string; title: string }[];
} {
  const types = userTypes(store);
  const levels = store.aiAccess();
  const notes: { id: string; type: string; title: string }[] = [];
  const collections = types.map((t) => {
    const show = notesInTree(store, t);
    if (show)
      for (const e of store.entities(t.id))
        if (hasNote(e.body))
          notes.push({
            id: e.id,
            type: t.id,
            title: String(e.values[t.titleField] ?? ""),
          });
    return {
      id: t.id,
      ...(t.parent ? { parent: t.parent } : {}),
      name: t.name,
      icon: t.icon ?? "",
      // Her table's rows: hers and her daughters'.
      count: branch(store.schema(), t.id).reduce((k, id) => k + store.count(id), 0),
      level: levels[t.id] ?? "visible",
      notes: show,
    };
  });
  return { collections, notes };
}

export function setNotesInTree(store: UserStore, type: string, on: boolean): void {
  if (!userTypes(store).some((t) => t.id === type)) throw new DataError("not-found");
  store.setSetting(`${TREE_UI}${type}`, on ? "1" : "0");
  moveLooks(store);
}

/**
 * A new collection of the user's (docs/clases.md), as `newCollection` makes it: at the root, with a title of its own;
 * inside another (`parent`), with her fields and her title. `more`: what an assistant makes at once (D-103).
 */
export function createCollection(
  store: UserStore,
  body: unknown,
  who?: Who,
  more: { title?: string; description?: string; columns?: readonly NewColumn[] } = {},
): { id: string } {
  const b = (body && typeof body === "object" ? body : {}) as { name?: unknown; parent?: unknown };
  const mother =
    typeof b.parent === "string" ? userTypes(store).find((t) => t.id === b.parent) : undefined;
  if (b.parent !== undefined && b.parent !== null && !mother) throw new DataError("not-found");
  let def: TypeDef;
  try {
    def = newCollection(
      store.schema().types,
      {
        name: typeof b.name === "string" ? b.name : "",
        title: more.title?.trim() || titleColumn(store),
        ...(mother ? { mother } : {}),
        ...(more.description ? { description: more.description } : {}),
        ...(more.columns ? { columns: more.columns } : {}),
      },
      editLabel(who, "personal"),
      { knows: knownTo(who), letters: () => randomUUID().slice(0, 4) },
    );
  } catch (e) {
    if (e instanceof NewCollectionError) throw new DataError(e.code, e.detail);
    throw e;
  }
  refusedAs("bad-body", () => store.applySchema({ op: "create_type", type: def }, meta(who)));
  return { id: def.id };
}

/** The columns and the title's name a new collection is asked with by his hand («Conexión nueva», IN-38), checked. */
export function columnsAsked(body: unknown): { title?: string; columns?: readonly NewColumn[] } {
  const b = (body && typeof body === "object" ? body : {}) as {
    title?: unknown;
    columns?: unknown;
  };
  if (b.title !== undefined && typeof b.title !== "string") throw new DataError("bad-body");
  const title = b.title === undefined ? {} : { title: b.title };
  if (b.columns === undefined) return title;
  if (!Array.isArray(b.columns) || b.columns.length > MAX_NEW_COLUMNS)
    throw new DataError("bad-body");
  try {
    return {
      ...title,
      columns: b.columns.map((c: unknown) => {
        const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
        if (typeof o.name !== "string" || typeof o.type !== "string")
          throw new DataError("bad-body");
        const options = Array.isArray(o.options)
          ? o.options.filter((x): x is string => typeof x === "string")
          : null;
        return newColumn({ name: o.name, type: o.type, options });
      }),
    };
  } catch (e) {
    if (e instanceof NewCollectionError) throw new DataError(e.code, e.detail);
    throw e;
  }
}

// ------------------------------------------------------------------ columns (task 40: as Notion's properties)

/** The kinds of column a person makes from a table (Notion's basic ones). */
export const COLUMN_TYPES: readonly FieldType[] = [
  "text",
  "longtext",
  "number",
  "select",
  "multiselect",
  "date",
  "datetime",
  "checkbox",
  "url",
  "email",
  "phone",
];

const columnOwner = (store: UserStore, type: string): TypeDef => {
  const def = userTypes(store).find((t) => t.id === type);
  if (!def) throw new DataError("not-found");
  return def;
};
/** The name for a column to be made in that collection: the one asked for, with a number after it if there is one so called. */
export function freeColumn(store: UserStore, type: string, name: string): string {
  const def = columnOwner(store, type);
  let free = nameOf(name);
  for (let n = 2; free && taken(store, def, free); n++) free = nameWith(nameOf(name), ` ${n}`);
  return free;
}
const columnOf = (def: TypeDef, field: string) => {
  const f = def.fields.find((x) => x.id === field && !x.archived && !x.hidden);
  if (!f) throw new DataError("not-found");
  return f;
};
/** A name as it is kept, trimmed; one over its limit is refused, never cut (task 217). */
function nameOf(v: unknown): string {
  const name = typeof v === "string" ? v.trim() : "";
  if (name.length > MAX_NAME) throw new DataError("too-long");
  return name;
}
/** Whether a column in use has that name, in the collection or in one inside it, which has its columns too. */
const taken = (store: UserStore, def: TypeDef, name: string, but?: string) => {
  const schema = store.schema();
  return branch(schema, def.id).some((t) =>
    nameTaken(
      (schema.types[t]?.fields ?? []).filter((f) => !f.archived),
      name,
      but,
    ),
  );
};
const COLORS: ReadonlySet<unknown> = new Set(OPTION_COLORS);
/** A list's options as the user wrote them: names (and colours), each with its id; the same id when kept. */
function optionsFrom(raw: unknown, was: readonly SelectOption[], l: Label): SelectOption[] {
  if (!Array.isArray(raw)) throw new DataError("bad-body");
  if (raw.length > MAX_OPTIONS) throw new DataError("too-many", { max: MAX_OPTIONS });
  const out: SelectOption[] = [];
  for (const o of raw as { id?: unknown; name?: unknown; color?: unknown }[]) {
    const old = typeof o?.id === "string" ? was.find((x) => x.id === o.id) : undefined;
    // One that keeps its name keeps it, whatever the rules of names were when it was given.
    const kept = old !== undefined && old.name === o.name;
    const name = kept ? old.name : nameOf(o?.name);
    if (!name) throw new DataError("bad-body");
    const like = out.find((x) => sameName(x.name, name));
    if (like && !(kept && was.some((x) => x.id === like.id && x.name === like.name)))
      throw new DataError("option-taken");
    let id = old?.id ?? `o_${keyFrom(name) || "x"}`;
    for (let n = 2; !old && (was.some((x) => x.id === id) || out.some((x) => x.id === id)); n++)
      id = `o_${keyFrom(name) || "x"}_${n}`;
    out.push({
      id,
      name,
      ...(COLORS.has(o.color) || (typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color))
        ? { color: o.color as string }
        : o.color === undefined && old?.color
          ? { color: old.color }
          : {}),
      label: old && old.name === name ? old.label : l,
    });
  }
  return out;
}
/**
 * A list's options as he left them, `raw`, over those it has `now`: what another window or device changed in them since
 * he read them, `was`, stays (D-150). One added there is kept, as are a name, a colour and an order he did not touch;
 * one taken out there stays out, unless he changed it here; the same new name from both is one option.
 */
function joinOptions(raw: unknown, was: unknown, now: readonly SelectOption[]): unknown {
  type Said = { id?: unknown; name?: unknown; color?: unknown };
  // Not a list of options, or too long to be one: `optionsFrom` refuses it.
  const list = (x: unknown): x is Said[] =>
    Array.isArray(x) && x.length <= MAX_OPTIONS && x.every((o) => !!o && typeof o === "object");
  if (!list(raw) || !list(was)) return raw;
  const of = <T extends Said>(from: readonly T[], id: unknown) =>
    id === undefined ? undefined : from.find((o) => o.id === id);
  const taken = new Set(raw.map((o) => o.id));
  const mine = raw.flatMap((o): Said[] => {
    const base = of(was, o.id);
    const there = of(now, o.id);
    if (there && base) {
      const color = o.color === base.color ? (there.color ?? o.color) : o.color;
      const name = o.name === base.name ? there.name : o.name;
      return [{ id: there.id, name, ...(color === undefined ? {} : { color }) }];
    }
    if (there) return [o];
    if (base && base.name === o.name && base.color === o.color) return [];
    const same = now.find((x) => typeof o.name === "string" && sameName(x.name, o.name));
    if (!same || taken.has(same.id)) return [o];
    taken.add(same.id);
    return [same];
  });
  const added = now.filter((o) => !of(was, o.id) && !of(mine, o.id));
  const had = mine.filter((o) => of(now, o.id));
  // The order is his when he moved one, and the list's own when he did not.
  const ids = (from: readonly Said[], among: readonly Said[]) =>
    from.flatMap((o) => (of(among, o.id) ? [o.id] : [])).join("\n");
  const kept =
    ids(raw, was) === ids(was, raw)
      ? now.flatMap((o) => of(had, o.id) ?? of(added, o.id) ?? [])
      : [...had, ...added];
  return [...kept, ...mine.filter((o) => !of(now, o.id))];
}
/** Whether the column has a role, in its collection or one of her daughters, that its new kind could not have. */
function playsRole(store: UserStore, type: string, field: string, to: FieldType): boolean {
  const schema = store.schema();
  return branch(schema, type).some((t) => {
    const roles = rolesOf(schema, t);
    return ROLES.some((r) => roles[r] === field && !ROLE_TYPES[r].includes(to));
  });
}
/**
 * The options of a column that becomes a list: those it has, or one for each value it holds (a text's names, comma-
 * separated, when it becomes several), so its values stay. None when there are too many to be a list: they do not fit,
 * and the change is asked about.
 */
function optionsHeld(
  store: UserStore,
  type: string,
  f: FieldDef,
  to: FieldType,
  l: Label,
): SelectOption[] {
  if (f.options) return f.options;
  const names: string[] = [];
  /** The labels of the values each was taken from that say less for it than who makes the change (D-200). */
  const from: (Label | undefined)[] = [];
  const seen = new Set<string>();
  const asText = { ...f, type: "longtext" } as FieldDef;
  for (const e of usedAll(store, type, f.id)) {
    const r = convertValue(f, asText, e.values[f.id] ?? null);
    const text = r.ok && typeof r.value === "string" ? r.value : "";
    for (const part of to === "multiselect" ? text.split(/[,\n]/) : [text]) {
      const name = part.trim();
      if (!name || name.length > 80 || names.length > 100 || seen.has(name)) continue;
      seen.add(name);
      if (names.some((n) => sameName(n, name))) continue;
      names.push(name);
      const its =
        l.integrity === "user" ? undefined : store.get(e.id, { body: false })?.labels[f.id];
      from.push(its?.integrity === "external" ? its : undefined);
    }
  }
  if (names.length > 100) return [];
  const made = optionsFrom(
    names.map((name) => ({ name })),
    [],
    l,
  );
  return made.map((o, i) => {
    const its = from[i];
    return its ? { ...o, label: join(o.label, its) } : o;
  });
}

/**
 * Where a new column goes when it is put beside another (Notion's «Insertar a la izquierda / a la derecha», task 76):
 * its place among the collection's fields, as the table shows them (the title first, then the fields in order). A
 * daughter's own fields come after her mother's (`inherit` keeps them there), so one is never put among those.
 */
function besideAt(def: TypeDef, raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const near = columnOf(def, typeof b.field === "string" ? b.field : "");
  if (b.side !== "left" && b.side !== "right") throw new DataError("bad-body");
  const shown = def.fields.filter((f) => !f.archived && !f.hidden);
  const order = [
    ...shown.filter((f) => f.id === def.titleField),
    ...shown.filter((f) => f.id !== def.titleField),
  ];
  const next = b.side === "left" ? near : order[order.indexOf(near) + 1];
  const at = next ? def.fields.indexOf(next) : def.fields.length;
  return Math.max(at, def.fields.filter((f) => f.from).length);
}

/**
 * A new column of a collection (Notion's «+»): its name, its kind and, for a list, its options; `beside` puts it next
 * to another (task 76). `copy` duplicates a column (Notion's «Duplicar»): its kind, its values of a list and its
 * relation, beside it, and every record's value copied into it, all in one transaction; the name is the one given, or
 * that with a number when it is taken.
 */
export function addColumn(
  store: UserStore,
  type: string,
  body: unknown,
  who?: Who,
): { id: string } {
  const device = typeof who === "object" ? who.meta.device : who;
  const def = columnOwner(store, type);
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const from =
    b.copy === undefined ? undefined : columnOf(def, typeof b.copy === "string" ? b.copy : "");
  if (from && from.id === def.titleField) throw new DataError("bad-body");
  let name = nameOf(b.name);
  const given = name;
  if (from && name) for (let n = 2; taken(store, def, name); n++) name = nameWith(given, ` ${n}`);
  const kind = (from?.type ?? b.type) as FieldType;
  // A relation (drawn from «Mis datos», docs/flujos.md F6): to another of the user's collections, one or many.
  const target = from?.relation
    ? userTypes(store).find((t) => t.id === from.relation?.target)
    : kind === "relation" && typeof b.target === "string"
      ? userTypes(store).find((t) => t.id === b.target && !t.system)
      : undefined;
  if (!name || !(COLUMN_TYPES.includes(kind) || target)) throw new DataError("bad-body");
  if (taken(store, def, name)) throw new DataError("taken");
  const at = from ? besideAt(def, { field: from.id, side: "right" }) : besideAt(def, b.beside);
  const l = editLabel(who, def.sensitivity);
  // A field's id is unique in its branch and its mothers (a daughter has her mother's fields), and among the columns of
  // other names anywhere: one collection inside another, two of one id would be one column.
  const schema = store.schema();
  const line = new Set([...branch(schema, type), ...ancestors(schema, type)]);
  const all = new Set(
    Object.values(schema.types).flatMap((t) =>
      t.fields.flatMap((f) => (line.has(t.id) || !sameName(f.name, name) ? f.id : [])),
    ),
  );
  const id = freeId(`f_${keyFrom(name) || "col"}`, (x) => all.has(x));
  const field: FieldDef = {
    id,
    key: id.slice(2),
    name,
    type: kind,
    label: l,
    ...(kind === "select" || kind === "multiselect"
      ? {
          options: from
            ? (from.options ?? []).map((o) => ({ ...o, label: l }))
            : b.options === undefined
              ? []
              : optionsFrom(b.options, [], l),
        }
      : {}),
    ...(target
      ? { relation: { target: target.id, many: from ? !!from.relation?.many : b.many === true } }
      : {}),
  };
  refusedAs("bad-body", () =>
    store.batch(() => {
      store.applySchema(
        { op: "add_field", type, field, ...(at === undefined ? {} : { at }) },
        meta(who),
      );
      if (from) store.access.carryField(type, from.id, id, `user:${device ?? "app"}`);
      // A duplicate holds what the original holds, record by record, each value with where it came from (in the
      // log, one change per record).
      if (from)
        for (const { entity: e, labels } of store.list(type, { deep: true })) {
          const v = e.values[from.id];
          if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length))
            continue;
          const was = labels[from.id];
          store.update(e.id, { [id]: { value: v, label: was ? join(was, l) : l } }, meta(who));
        }
    }),
  );
  return { id };
}

/**
 * The records of a collection's branch with a value in `field`, those in the trash too: a change of kind converts
 * them all (the store's `change_field_type`), so a trashed record restored later comes back as it left them.
 */
const usedAll = (store: UserStore, type: string, field: string) =>
  store
    .list(type, { deep: true, includeDeleted: true, body: false })
    .map((e) => e.entity)
    .filter((e) => !isEmptyValue(e.values[field]));

export const isEmptyValue = (v: unknown) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

/** How many values of `f` a change to `to` would leave empty (not valid in the new kind), the trash's included. */
function emptiedBy(
  store: UserStore,
  type: string,
  f: FieldDef,
  to: FieldType,
  options?: SelectOption[],
): number {
  const next = { ...f, type: to, ...(options ? { options } : {}) } as FieldDef;
  return usedAll(store, type, f.id).filter((e) => !convertValue(f, next, e.values[f.id] ?? null).ok)
    .length;
}

/**
 * A column changed (Notion's column menu): its name, its kind or a list's options (`was`, those they were made from:
 * what another window changed in them since stays). Its values are converted to the new
 * kind (task 219: a text's numbers to numbers, its words to a list's options). A change that would leave values empty,
 * not valid in the new kind or of an option taken out, is refused with how many («would-empty», `count`) unless the
 * body says that same number, `empty: n`, whoever asks (the app, the assistant, the MCP, a flow): another number by
 * now, a value written meanwhile, is asked again with the new one. Undone like any change: `undo` is the operation of
 * the change of kind or of options, which `restoreColumn` takes back with every value it emptied; `emptied` says how
 * many it did (task 209).
 */
export function changeColumn(
  store: UserStore,
  type: string,
  field: string,
  body: unknown,
  device?: Who,
): { undo?: number; emptied?: number } {
  const def = columnOwner(store, type);
  const f = columnOf(def, field);
  // A mother's field is changed at the mother (her daughters follow).
  if (f.from) throw new DataError("bad-body");
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const l = editLabel(device, def.sensitivity);
  const ops: SchemaOp[] = [];
  let emptied: number | undefined;
  let said = false;
  if (b.name !== undefined) {
    const name = nameOf(b.name);
    if (!name) throw new DataError("bad-body");
    if (taken(store, def, name, f.id)) throw new DataError("taken");
    if (name !== f.name)
      ops.push({ op: "rename_field", type, field: f.id, key: f.key, name, label: l });
  }
  const to = b.type as FieldType | undefined;
  if (to !== undefined && to !== f.type) {
    if (!COLUMN_TYPES.includes(to) || f.id === def.titleField || f.from)
      throw new DataError("bad-body");
    // A kind the table does not make (a relation, a file) changes only while the column is empty.
    if (!COLUMN_TYPES.includes(f.type) && usedAll(store, type, f.id).length)
      throw new DataError("in-use");
    // One its collection works by (its day, its amount) would take it out of the calendar or the accounts unseen.
    if (playsRole(store, type, f.id, to) && usedAll(store, type, f.id).length)
      throw new DataError("plays-role");
    const list = to === "select" || to === "multiselect";
    // Options said for a column that had none are the list it becomes: a text that is none of them does not fit.
    said = list && !f.options && b.options !== undefined;
    const options = said
      ? optionsFrom(b.options, [], l)
      : list
        ? optionsHeld(store, type, f, to, l)
        : undefined;
    const count = emptiedBy(store, type, f, to, options);
    if (count && b.empty !== count) throw new DataError("would-empty", { count });
    emptied = count;
    ops.push({
      op: "change_field_type",
      type,
      field: f.id,
      to,
      ...(options ? { options } : {}),
    });
  }
  if (b.options !== undefined && !said) {
    const kind = to ?? f.type;
    if (kind !== "select" && kind !== "multiselect") throw new DataError("bad-body");
    const next = optionsFrom(joinOptions(b.options, b.was, f.options ?? []), f.options ?? [], l);
    const gone = (f.options ?? []).filter((o) => !next.some((x) => x.id === o.id)).map((o) => o.id);
    const count = gone.length
      ? usedAll(store, type, f.id).filter((e) => {
          const v = e.values[f.id];
          return (Array.isArray(v) ? v : [v]).some((x) => gone.includes(String(x)));
        }).length
      : 0;
    if (count && b.empty !== count) throw new DataError("would-empty", { count });
    emptied = (emptied ?? 0) + count;
    ops.push({ op: "set_options", type, field: f.id, options: next });
  }
  let undo: number | undefined;
  // All of it or nothing: its new name does not stay when its new kind is refused.
  refusedAs("bad-body", () =>
    store.batch(() => {
      for (const op of ops) {
        const seq = store.applySchema(op, meta(device));
        if (op.op === "change_field_type" || (op.op === "set_options" && undo === undefined))
          undo = seq;
      }
    }),
  );
  return undo === undefined ? {} : { undo, ...(emptied ? { emptied } : {}) };
}

/** A column out (Notion's «Eliminar»): archived, its values kept, back with `restoreColumn` (Undo). */
export function removeColumn(store: UserStore, type: string, field: string, device?: Who): void {
  const def = columnOwner(store, type);
  const f = columnOf(def, field);
  if (f.id === def.titleField || f.from) throw new DataError("bad-body");
  store.applySchema({ op: "archive_field", type, field: f.id, archived: true }, meta(device));
}

/**
 * A column taken out, back with its values. With `undo` (the operation `changeColumn` answered), its change of kind
 * or of options taken back instead: the kind and the options it had, and every value that change emptied (the store
 * keeps them in its log).
 */
export function restoreColumn(
  store: UserStore,
  type: string,
  field: string,
  device?: string,
  undo?: unknown,
): void {
  if (undo !== undefined) {
    if (typeof undo !== "number" || !Number.isInteger(undo)) throw new DataError("bad-body");
    columnOwner(store, type);
    // That operation alone (each change of kind holds every value it changed: the whole log is not read).
    const op = store.logPage(undo - 1, 1)[0];
    const after = (op?.after as { op?: SchemaOp } | null)?.op;
    if (
      op?.seq !== undo ||
      op.target !== type ||
      op.kind !== "schema" ||
      op.undoes !== null ||
      (after?.op !== "change_field_type" && after?.op !== "set_options") ||
      after.field !== field
    )
      throw new DataError("not-found");
    // Undone already, or the column changed since: its kind again, its name, or a value of it written, which taking
    // the change back would overwrite or empty (the store refuses it).
    refusedAs("changed", () => store.undo(undo, meta(device)));
    return;
  }
  const def = columnOwner(store, type);
  const f = def.fields.find((x) => x.id === field && x.archived);
  if (!f) throw new DataError("not-found");
  // Its name may have been given to another column since it was taken out.
  if (taken(store, def, f.name)) throw new DataError("taken");
  refusedAs("bad-body", () =>
    store.applySchema({ op: "archive_field", type, field: f.id, archived: false }, meta(device)),
  );
}

/** A deleted column as «Papelera» lists it: its collection, its name and kind, and when it was taken out. */
export interface TrashedColumn {
  type: string;
  collection: string;
  icon: string;
  id: string;
  name: string;
  kind: FieldType;
  /** 0 when the log does not say (a column kept aside when its collection changed mother). */
  deleted: number;
}
/** The user's deleted columns, the latest first: each once, in the collection it is of (not in her daughters'). */
export function trashedColumns(store: UserStore): TrashedColumn[] {
  return userTypes(store)
    .flatMap((t) => {
      const gone = t.fields.filter((f) => f.archived && !f.from && !f.hidden);
      if (!gone.length) return [];
      const when = new Map<string, { at: number; seq: number }>();
      for (const r of store.log({ target: t.id })) {
        const op = (r.after as { op?: SchemaOp } | null)?.op;
        if (op?.op === "archive_field" && op.archived) when.set(op.field, r);
      }
      return gone.map((f) => ({
        type: t.id,
        collection: t.name,
        icon: t.icon ?? "",
        id: f.id,
        name: f.name,
        kind: f.type,
        deleted: when.get(f.id)?.at ?? 0,
        seq: when.get(f.id)?.seq ?? 0,
      }));
    })
    .sort((a, b) => b.seq - a.seq || a.name.localeCompare(b.name, "es"))
    .map(({ seq: _, ...c }) => c);
}

/** A collection out of the tree (archived, undone like any change): only when nothing is left in its branch. */
export function deleteCollection(store: UserStore, type: string, device?: Who): void {
  if (!userTypes(store).some((t) => t.id === type)) throw new DataError("not-found");
  const schema = store.schema();
  const live = branch(schema, type).filter((id) => !schema.types[id]?.archived);
  // What it has inside is said by name (task 223): its own table may count none.
  const inside = live.filter((id) => schema.types[id]?.parent === type);
  if (inside.length)
    throw new DataError("not-empty", {
      inside: inside.slice(0, 3).map((id) => schema.types[id]?.name ?? ""),
    });
  if (live.length > 1 || live.some((id) => store.count(id) > 0)) throw new DataError("not-empty");
  store.applySchema({ op: "archive_type", type, archived: true }, meta(device));
}

/**
 * A deleted collection back where it was (the Undo of deleting it, and «Papelera»), with its mothers deleted after it,
 * and another name when its own was taken meanwhile: as a row's «Restaurar» brings it.
 */
export function restoreCollection(store: UserStore, type: string, device?: string): void {
  const def = store.schema().types[type];
  if (!def || def.system || !def.archived) throw new DataError("not-found");
  store.batch(() => bringBack(store, def, device));
}

/** A deleted collection as «Papelera» lists it (D-145), and when it was deleted (0 when the log does not say). */
export function trashedCollections(
  store: UserStore,
): { id: string; name: string; icon: string; deleted: number }[] {
  return trashTypes(store)
    .filter((t) => t.archived)
    .map((t) => {
      let deleted = 0;
      for (const r of store.log({ target: t.id })) {
        const op = (r.after as { op?: SchemaOp } | null)?.op;
        if (op?.op === "archive_type" && op.archived) deleted = Math.max(deleted, r.at);
      }
      return { id: t.id, name: t.name, icon: t.icon ?? "", deleted };
    });
}

/** Why a collection does not fit inside another as they are, for the app to say it (`columns-differ`). */
export interface CannotJoin {
  /** `options`: its records have some the other's list has not. The rest, as `JoinClash`. */
  why: "kind" | "name" | "taken" | "options";
  /** The column, the collection of the branch it is in, and the other's. */
  column: string;
  at: string;
  other: string;
  into: string;
  /** For `options`: the first of those that are missing, by name. */
  missing?: string[];
}
function cannotJoin(store: UserStore, type: string, parent: string): CannotJoin | null {
  const schema = store.schema();
  const into = schema.types[parent];
  if (!into || schema.types[type]?.parent === parent || branch(schema, type).includes(parent))
    return null;
  for (const { why, at, field, other } of joinClashes(schema, type, parent))
    if (why === "kind" || why === "name" || why === "taken")
      return {
        why,
        column: field.name,
        at: schema.types[at]?.name ?? "",
        other: other.name,
        into: into.name,
      };
  for (const at of branch(schema, type))
    for (const f of schema.types[at]?.fields ?? []) {
      const other = into.fields.find((x) => x.id === f.id);
      if (f.from || f.archived || !f.options || !other) continue;
      const missing = new Set<string>();
      for (const e of usedAll(store, at, f.id))
        for (const id of [e.values[f.id]].flat())
          if (optionAs(f, other, String(id)) === undefined)
            missing.add(f.options.find((o) => o.id === id)?.name ?? String(id));
      if (missing.size)
        return {
          why: "options",
          column: f.name,
          at: schema.types[at]?.name ?? "",
          other: other.name,
          into: into.name,
          missing: [...missing].slice(0, 5),
        };
    }
  return null;
}

/** A collection moved under another (`parent: null`: to the root), with its whole branch. */
export function moveCollection(store: UserStore, type: string, body: unknown, device?: Who): void {
  const parent = (body as { parent?: unknown } | null)?.parent;
  const mine = userTypes(store);
  if (!mine.some((t) => t.id === type)) throw new DataError("not-found");
  if (parent !== null && (typeof parent !== "string" || !mine.some((t) => t.id === parent)))
    throw new DataError("bad-body");
  if (typeof parent === "string") {
    const why = cannotJoin(store, type, parent);
    if (why) throw new DataError("columns-differ", { ...why });
  }
  refusedAs("bad-body", () => store.moveType(type, parent ?? null, meta(device)));
}

/**
 * A collection's new name (task 42, from the sidebar's menu): its key stays (ids and exports keep it), and the name
 * is used once, as when it was made.
 */
export function renameCollection(
  store: UserStore,
  type: string,
  body: unknown,
  device?: Who,
): void {
  const mine = userTypes(store);
  const def = mine.find((t) => t.id === type);
  if (!def) throw new DataError("not-found");
  const raw = (body as { name?: unknown } | null)?.name;
  const name = nameOf(raw);
  if (!name) throw new DataError("bad-body");
  if (name === def.name) return;
  const knows = knownTo(device);
  if (mine.some((t) => t.id !== type && knows(t.id) && sameName(t.name, name)))
    throw new DataError("taken");
  const l = editLabel(device, def.sensitivity);
  store.applySchema({ op: "rename_type", type, key: def.key, name, label: l }, meta(device));
}

/**
 * A record moved to another collection, keeping its id and its history (docs/clases.md §2.5). `left`: the names of the
 * columns whose value has no place there.
 */
export function moveRow(
  store: UserStore,
  id: string,
  body: unknown,
  device?: Who,
): { left?: string[] } {
  const type = (body as { type?: unknown } | null)?.type;
  const mine = userTypes(store);
  const e = store.get(id);
  const from = mine.find((t) => t.id === e?.entity.type);
  if (!e || e.entity.deleted !== undefined || !from) throw new DataError("not-found");
  const to = mine.find((t) => t.id === type);
  if (!to) throw new DataError("bad-body");
  const { entity: now } = store.retype(id, to.id, meta(device));
  // What had no place there: kept in its history, and back with it.
  const left = from.fields.flatMap((f) => {
    if (f.archived || f.hidden || isEmptyValue(e.entity.values[f.id])) return [];
    const place = placeOf(from, to, f);
    const v = e.entity.values[f.id] ?? null;
    if (!place || isEmptyValue(now.values[place.id])) return [f.name];
    const same = (f.from ?? from.id) === (place.from ?? to.id);
    // Of a list of several, some of them had no place.
    return same || valueAs(store.schema(), f, place, v).whole ? [] : [f.name];
  });
  return left.length ? { left } : {};
}

/** Every record with a note of one collection, for «Todas las páginas» (its own, at most 2,000). */
export function treeNotes(
  store: UserStore,
  type: string,
): { id: string; type: string; title: string; ai: string[]; aiAt: number | null }[] {
  const def = userTypes(store).find((t) => t.id === type);
  if (!def) throw new DataError("not-found");
  const notes = store
    .entities(type)
    .filter((e) => hasNote(e.body))
    .slice(0, 2000);
  const meta = store.audit.meta(notes.map((e) => e.id));
  return notes.map((e) => {
    // Which AIs read it (decided 2026-10-24: what the AIs read must be browsable): models and assistants (the
    // MCP), not Boni's own code nor the owner.
    const m = meta.get(e.id);
    const ai = (m?.viewers ?? []).filter((v) => v.startsWith("model:") || v.startsWith("mcp:"));
    return {
      id: e.id,
      type,
      title: String(e.values[def.titleField] ?? ""),
      ai,
      aiAt: ai.length ? (m?.seenAt ?? null) : null,
    };
  });
}
