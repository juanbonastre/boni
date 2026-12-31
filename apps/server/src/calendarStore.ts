import { createHash, randomUUID } from "node:crypto";
import {
  type CalEvent,
  type CalendarTicks,
  type CollectionDef,
  type CollectionSnapshot,
  type Column,
  changeRecords,
  columnToAdd,
  defsToModel,
  diffRows,
  EVENT_ZONE_COLUMN,
  eventToRow,
  extendSeries,
  formatInstant,
  formatRule,
  fromLocal,
  inColumns,
  isoToDay,
  isProposalId,
  makeModel,
  ownReminders,
  PALETTE,
  type PropValue,
  parseCollectionDef,
  parseReminderDefaults,
  parseRule,
  REMINDER_KINDS,
  type ReminderTexts,
  type Repeats,
  type Row,
  type RowChange,
  RULES_READ,
  reconcileRows,
  recordDay,
  rowToEvent,
  type SeriesMade,
  type SeriesRecord,
  seriesMade,
  todayIn,
  type WhenMapping,
  withMovedRowProperties,
  withNewRowProperties,
} from "@boni/calendar";
import {
  allTasks,
  ancestors,
  applySchemaOp,
  branch,
  checkValue,
  type Entity,
  type FieldDef,
  type FieldType,
  isDay,
  join,
  type Label,
  label,
  MAX_TEXT,
  newId,
  plainTitle,
  rolesOf,
  type Schema,
  type SchemaOp,
  sameName,
  type TypeDef,
  theCalled,
  ticksOf,
  type Value,
} from "@boni/entities";
import { BODY, SERVER_DEVICE, StoreError, type UserStore, type Writes } from "@boni/store";
import { textMark } from "@boni/views";
import { keyOf, optionIn } from "./byName.ts";
import { offerClashes } from "./clashes.ts";
import { ghostRows, writesOf } from "./data.ts";
import type { Decides } from "./hands.ts";
import { type KeptRules, keepRules } from "./olderApps.ts";
import { timed } from "./perf.ts";

/**
 * Boni Calendar over Boni's own collections (decided 2026-10-22: no vault, one truth): the API the apps use (a
 * snapshot, changes since a version, a live stream, writes with a conflict check, reminders in a definition,
 * series kept going), with the account's store as the truth. Each calendar is a collection (a type) and its
 * definition (columns, mapping, colour, reminders) lives in the store's settings (`calendar/defs`).
 *
 * A row is an entity seen as the apps know it: its id the entity's own (docs/clases.md §4 and D-17: no paths); its
 * values by property name (the name of the column, or the field's own name), options by their names, relations by
 * the titles they point to. A write changes only the properties that differ from what the store has, with the owner's label from
 * that device.
 */

/** What a client needs to show the calendar: definitions and rows (`ignored` and `problems` stay empty here). */
export interface Snapshot extends CollectionSnapshot {
  version: number;
  ignored: { path: string; reason: string }[];
  problems: string[];
}

/**
 * What changed between two versions: rows added or changed, rows gone. `full` when the definitions changed (or
 * the version is too old to know): the client takes a new snapshot instead.
 */
export interface Changes {
  version: number;
  full?: boolean;
  upserts: Row[];
  removes: string[];
}

/**
 * What a device sent and was left out of a write that was taken: the value of a property of a row (its id as the device
 * sent it) or, with no property, the whole change of a row whose calendar is gone. The device says so (task 215).
 */
export interface LeftOut {
  id: string;
  prop?: string;
}

/** What a write through the server came to. */
export type ApplyResult =
  | { ok: true; version: number; aliases: Record<string, string>; left?: LeftOut[] }
  | { ok: false; conflict: string[] }
  /** A value the store refuses (over a limit, of the wrong kind): nothing of the request was written. */
  | { ok: false; invalid: string };

/** The calendars of an account in Boni: each type and the definition the apps read. */
export const CALENDAR_DEFS = "calendar/defs";
/** The definitions taken away, one per collection: added again, its calendar is as it was (task 218). */
export const REMOVED_DEFS = "calendar/removed";
const KEEP = 500;
/** The column added the first time an event gets reminders of its own (as the apps' writer did). */
const EVENT_REMINDERS_COLUMN = { id: "avisos", name: "Avisos", type: "text" as const };
/**
 * The column a calendar keeps a record's link to an external calendar's event in (task 50): added to the definition
 * the first time the user links in that calendar, mapped `external`; the collection gets the field on the first
 * write, as every column of a definition.
 */
export const EVENT_LINK_COLUMN = {
  id: "evento-externo",
  name: "Evento externo",
  type: "text" as const,
};

/**
 * Which records of a calendar's branch it shows (D-14: a calendar is any collection with a date, split by a field the
 * user chooses): those whose `field` holds `value` (for a relation, the id of the record it points to) and, with
 * `orEmpty`, those where it holds nothing.
 */
export interface Where {
  field: string;
  value: string;
  orEmpty?: boolean;
  /** More conditions a value split again adds below it (every one must hold). */
  also?: Where[];
}
/** A node above a calendar a split made: the definition, or a value split again; with the field it splits by. */
export interface PathNode {
  id: string;
  name: string;
  field: string;
  fieldName: string;
}
/** How a definition is split (D-24): by a field; and any of its values, by its key, split again (`by`). */
export interface SplitNode {
  field: string;
  by?: Record<string, SplitNode>;
}
/** Where a calendar over a branch makes its records: tasks (a value in its task column) and events. */
export interface Make {
  event: string;
  task?: string;
}

/**
 * A calendar kept in Boni: its type, and its definition as written (the `collection:` map) and as read. With
 * `where`, the calendar is the type's whole branch (her daughters' records too) filtered by a field; with `make`,
 * its new records go to one of her daughters, and a record marked as a task (or no longer one) moves between them.
 */
export interface Placed {
  type: string;
  raw: Record<string, unknown>;
  def: CollectionDef;
  where?: Where;
  make?: Make;
  /** For a calendar a split made: the node right above it, and every node above it (the definition first). */
  group?: PathNode;
  path?: PathNode[];
}

/**
 * A calendar's definition as kept (`calendar/defs`): its type, the definition as written, and how its records are
 * picked (`where`), made (`make`) or split (`split`, D-24: one calendar per value of a field, expanded when read).
 */
export interface Stored {
  type: string;
  raw: Record<string, unknown>;
  where?: Where;
  make?: Make;
  split?: SplitNode;
}

/** A split as kept, checked (a field name per node; values split again under `by`; at most six levels). */
function parseSplit(v: unknown, depth = 0): SplitNode | undefined {
  if (!isObj(v) || typeof v.field !== "string" || depth > 6) return undefined;
  const by = isObj(v.by)
    ? Object.fromEntries(
        Object.entries(v.by).flatMap(([k, n]) => {
          const c = parseSplit(n, depth + 1);
          return c ? [[k, c]] : [];
        }),
      )
    : {};
  return { field: v.field, ...(Object.keys(by).length ? { by } : {}) };
}

/**
 * The field each column of a definition shows, by the definition's id and the column's (a default of its new records,
 * by `new:` and its name): what `followed` goes by when Boni renames the field. Kept beside the definitions and not in
 * them: an action's Undo gives a definition back only while its text is as the action left it (runUndo.ts).
 */
const BOUND_FIELDS = "calendar/fields";
type Bound = Record<string, Record<string, string>>;
function boundFields(store: UserStore): Bound {
  try {
    const v: unknown = JSON.parse(store.setting(BOUND_FIELDS) ?? "{}");
    return isObj(v) ? (v as Bound) : {};
  } catch {
    return {};
  }
}
/** The ids devices gave to rows they made, with the record each became (`madeFrom`). */
const MADE_FROM = "calendar/made";
/**
 * What tells a conflict from before the server's last start (task 245): which operation of the store each start's
 * versions count from (`[version, operation]`, the last hundred), and which window wrote each row last
 * (`[row, operation, windows]`, the last 200). A device may have a change waiting from a version of an earlier run.
 */
const VERSIONS = "calendar/versions";
const WRITERS = "calendar/writers";
const VERSIONS_KEPT = 100;
const WRITERS_KEPT = 200;
type Anchor = readonly [version: number, seq: number];
type Writer = readonly [id: string, seq: number, by: readonly string[]];
/** A list this server keeps in the store's settings; none when it is not one. */
function keptList<T>(store: UserStore, key: string): T[] {
  try {
    const v: unknown = JSON.parse(store.setting(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
/**
 * What joining a window's change with another's goes by (docs/datos.md §6.3), of the last requests: a window may send
 * again, or go back on, what it wrote before the server started again.
 */
interface Joins {
  /** Everything a window wrote after this operation is in `wrote`. */
  from: number;
  /** Which operations each request wrote, and for which windows. */
  wrote: { from: number; to: number; by: readonly string[] }[];
  /** A window wrote what another had already put there: up to that operation, the field is as if it were its own. */
  agreed: { id: string; field: string; seq: number; by: readonly string[] }[];
  /** The mark of the note a window last sent, where another's words went in beside it: until it reads that, sent again it
   * says nothing new. */
  notes: { id: string; mark: string; seq: number; by: readonly string[] }[];
}
const JOINS = "calendar/joins";
function keptJoins(store: UserStore): Joins {
  try {
    const v = JSON.parse(store.setting(JOINS) ?? "null") as Joins | null;
    if (v && [v.wrote, v.agreed, v.notes].every(Array.isArray) && Number.isInteger(v.from))
      return v;
  } catch {
    // Not one of these: from now on.
  }
  return { from: store.version(), wrote: [], agreed: [], notes: [] };
}
/** The setting with what the server already made of each series (`SeriesMade`). */
const SERIES_MADE = "calendar/series";
/** Who gives a series its next events, in the log: this server. */
const TOPS_UP = SERVER_DEVICE;
/** A change made on an older copy that the store cannot join with what is there now: the device is told. */
class Unjoined extends Error {}
function madeRows(store: UserStore): Map<string, string> {
  try {
    const v: unknown = JSON.parse(store.setting(MADE_FROM) ?? "[]");
    return new Map(Array.isArray(v) ? (v as [string, string][]) : []);
  } catch {
    return new Map();
  }
}
const newDefaults = (raw: Record<string, unknown>): Record<string, unknown> => {
  const n = raw.newNote;
  return isObj(n) && isObj(n.properties) ? n.properties : {};
};
const fieldsOfStored = (schema: Schema, s: Stored): FieldDef[] =>
  fieldsRead(schema, { type: s.type, ...(s.where || s.split ? { where: s.where ?? ANY } : {}) });
/** A split definition reads its whole branch, as one with a condition does. */
const ANY: Where = { field: "", value: "" };
const asColumns = (v: unknown): Column[] =>
  (Array.isArray(v) ? v : []).filter(
    (c): c is Column => isObj(c) && typeof c.id === "string" && typeof c.name === "string",
  );

/** The field that had this name before Boni gave it the one it has (read in the schema's log), if it is still live. */
function renamedFrom(
  store: UserStore,
  schema: Schema,
  type: string,
  fields: readonly FieldDef[],
  name: string,
): FieldDef | undefined {
  for (const t of [type, ...ancestors(schema, type), ...branch(schema, type)])
    for (const row of store.log({ target: t }).reverse()) {
      const op = (row.before as { op?: SchemaOp } | null)?.op;
      if (op?.op !== "rename_field" || op.name !== name) continue;
      const f = fields.find((x) => x.id === op.field);
      if (f) return f;
    }
  return undefined;
}

/**
 * A definition with the names its fields have now (task 215): a column shows the field of its name, so a field renamed
 * in Boni left it empty, and the next value typed in it made another field. A definition whose fields were never kept
 * (`bindFields`) goes by the schema's log. A daughter's own field is followed only while no other field read has the
 * name it had (her sister's, which the column then goes on showing).
 */
function followed(store: UserStore, schema: Schema, s: Stored, bound: Bound): Stored {
  const known = bound[String(s.raw.id)];
  const fields = fieldsOfStored(schema, s);
  const own = new Set(fieldsRead(schema, { type: s.type }).map((f) => f.id));
  const nameNow = (key: string, name: string): string => {
    const f = known
      ? fields.find((x) => x.id === known[key])
      : fields.some((x) => sameName(x.name, name))
        ? undefined
        : renamedFrom(store, schema, s.type, fields, name);
    if (!f || (!own.has(f.id) && fields.some((x) => x !== f && x.name === name))) return name;
    return f.name;
  };
  const rename = (list: unknown): Column[] => {
    const was = asColumns(list);
    const out = was.map((c) => ({ ...c, name: nameNow(c.id, c.name) }));
    // Two columns are never left with one name: it is the one's that had it already, or the first's; another keeps the
    // name it had, which may be in turn the new one of a third.
    for (let again = true; again; ) {
      again = false;
      for (const [i, c] of out.entries()) {
        const before = was[i]?.name ?? c.name;
        const taken = out.some(
          (x, j) => j !== i && sameName(x.name, c.name) && (j < i || x.name === was[j]?.name),
        );
        if (c.name === before || !taken) continue;
        out[i] = { ...c, name: before };
        again = true;
      }
    }
    return out;
  };
  const columns = rename(s.raw.columns);
  const was = asColumns(s.raw.columns);
  const defaults = Object.entries(newDefaults(s.raw)).map(
    ([k, v]) => [nameNow(`new:${k}`, k), v] as const,
  );
  const raw: Record<string, unknown> = { ...s.raw };
  if (columns.some((c, i) => c.name !== was[i]?.name)) raw.columns = columns;
  if (Array.isArray(raw.gone)) raw.gone = rename(raw.gone);
  if (defaults.some(([k]) => !(k in newDefaults(s.raw))))
    raw.newNote = { ...(raw.newNote as object), properties: Object.fromEntries(defaults) };
  return { ...s, raw };
}

/** Keeps which field each column shows now, for when it is renamed; one that shows none keeps the one it had. */
function bindFields(store: UserStore): void {
  const schema = store.schema();
  const was = boundFields(store);
  const next: Bound = { ...was };
  for (const s of storedCalendarDefs(store)) {
    const fields = fieldsOfStored(schema, s);
    const columns = [...asColumns(s.raw.columns), ...goneColumns(s.raw)];
    const mine = Object.fromEntries([...shownFields(columns, fields)].map(([id, f]) => [id, f.id]));
    for (const k of Object.keys(newDefaults(s.raw))) {
      const f = fields.find((x) => x.name === k);
      if (f) mine[`new:${k}`] = f.id;
    }
    next[String(s.raw.id)] = { ...was[String(s.raw.id)], ...mine };
  }
  const text = JSON.stringify(next);
  if (text !== store.setting(BOUND_FIELDS)) store.setSetting(BOUND_FIELDS, text);
}

/**
 * The definitions as kept, checked against the schema (a type gone, gone with it) and with the names their fields have
 * now (`followed`); never expanded.
 */
export function storedCalendarDefs(store: UserStore, key = CALENDAR_DEFS): Stored[] {
  const text = store.setting(key);
  if (!text) return [];
  try {
    const list = JSON.parse(text) as {
      type?: unknown;
      raw?: unknown;
      where?: unknown;
      make?: unknown;
      split?: unknown;
    }[];
    const schema = store.schema();
    const types = schema.types;
    const bound = boundFields(store);
    return list.flatMap((x) => {
      if (typeof x.type !== "string" || !types[x.type] || !x.raw || typeof x.raw !== "object")
        return [];
      const s: Stored = { type: x.type, raw: x.raw as Record<string, unknown> };
      const w = x.where as Partial<Where> | undefined;
      if (w && typeof w.field === "string" && typeof w.value === "string")
        s.where = { field: w.field, value: w.value, ...(w.orEmpty ? { orEmpty: true } : {}) };
      // Only daughters of the calendar's own branch, never archived.
      const inBranch = (t: unknown): t is string =>
        typeof t === "string" &&
        !!types[t] &&
        !types[t]?.archived &&
        branch(schema, x.type as string).includes(t);
      const m = x.make as Partial<Make> | undefined;
      if (m && inBranch(m.event))
        s.make = { event: m.event, ...(inBranch(m.task) ? { task: m.task } : {}) };
      const sp = parseSplit(x.split);
      if (sp) s.split = sp;
      return [followed(store, schema, s, bound)];
    });
  } catch {
    return [];
  }
}

/** The fields a collection could be split by: its options and its single relations, by id and name. */
export function splitChoices(schema: Schema, type: string): { id: string; name: string }[] {
  return (schema.types[type]?.fields ?? [])
    .filter(
      (f) =>
        !f.archived &&
        !f.hidden &&
        (f.type === "select" || (f.type === "relation" && !f.relation?.many)),
    )
    .map((f) => ({ id: f.id, name: f.name }));
}

/** A text that only links: `[[name]]`. */
const LINK = /^\s*\[\[([^\]]+)\]\]\s*$/;
export const isEmptyValue = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A split definition read as calendars (D-24; decided 2026-11-02): at the top, one per value of the field (every
 * option of a list, or every record the relation may point to, so a new value shows up by itself); a value split
 * again (`by`) gives, under it, one per value found among its records; and «Sin …» for the records that hold
 * nothing, only while there are some. Each calendar gets its id (`<definition>--<value>--…`), the colour kept for
 * its values in the definition (`colors`, the values joined with "/") or the palette's by its place, and the
 * definition's reminders and tasks; `path` says the nodes above it, the definition first.
 */
function expandNode(
  store: UserStore,
  schema: Schema,
  s: Stored,
  def: CollectionDef,
  node: SplitNode,
  at: { id: string; name: string },
  conds: Where[],
  path: PathNode[],
  depth: number,
  pool: Pool,
  watch: Set<string>,
): Placed[] {
  const t = schema.types[s.type];
  const choices = splitChoices(schema, s.type);
  const usable = (id: string) =>
    choices.some((c) => c.id === id) && !conds.some((w) => w.field === id);
  const field = t?.fields.find((f) => f.id === node.field && usable(f.id));
  if (!field) return [];
  const titleOf = (e: Entity) => String(e.values[schema.types[e.type]?.titleField ?? ""] ?? e.id);
  const records = pool.filter((e) => conds.every((w) => matches(e.entity, w)));
  if (field.type === "relation" && field.relation?.target) watch.add(field.relation.target);
  const all: { key: string; name: string }[] =
    field.type === "select"
      ? (field.options ?? []).map((o) => ({ key: o.id, name: o.name }))
      : store
          .list(field.relation?.target as string)
          .map((e) => ({ key: e.entity.id, name: titleOf(e.entity) }));
  // At the top every value; a value split again shows the values found among its own records.
  const present = new Set(
    records.flatMap((e) => {
      const v = e.entity.values[field.id];
      return Array.isArray(v) ? v.map(String) : isEmptyValue(v) ? [] : [String(v)];
    }),
  );
  // A link kept as an option's name (`[[area]]`, what new rows once wrote; task 218) is nothing to name a calendar by.
  const values = all
    .filter((v) => present.has(v.key) || (depth === 0 && !LINK.test(v.name)))
    .map((v) => ({ ...v, name: LINK.exec(v.name)?.[1] ?? v.name }));
  const empty = records.some((e) => isEmptyValue(e.entity.values[field.id]));
  const colors = isObj(s.raw.colors) ? (s.raw.colors as Record<string, string>) : {};
  const palette = Object.values(PALETTE);
  const taskType = s.make?.task ?? s.type;
  const here: PathNode = { id: at.id, name: at.name, field: field.id, fieldName: field.name };
  const below = [...path, here];
  const member = (v: { key: string; name: string }, i: number, orEmpty: boolean): Placed[] => {
    const id = `${at.id}--${orEmpty ? "sin" : keyOf(v.key)}`;
    const w: Where = { field: field.id, value: v.key, ...(orEmpty ? { orEmpty: true } : {}) };
    const next = [...conds, w];
    const child = orEmpty ? undefined : node.by?.[v.key];
    if (child && t?.fields.some((f) => f.id === child.field && usable(f.id) && f.id !== field.id))
      return expandNode(
        store,
        schema,
        s,
        def,
        child,
        { id, name: v.name },
        next,
        below,
        depth + 1,
        pool,
        watch,
      );
    const key = next.map((c) => c.value).join("/");
    const { colors: _c, ...rest } = s.raw;
    const raw: Record<string, unknown> = {
      ...rest,
      id,
      name: v.name,
      color: colors[key] ?? palette[i % palette.length] ?? def.color,
    };
    const r = parseCollectionDef(raw);
    if (!r.ok) return [];
    const [first, ...also] = next;
    const where: Where = { ...(first as Where), ...(also.length ? { also } : {}) };
    const p: Placed = {
      type: s.type,
      raw,
      def: r.def,
      where,
      ...(s.make ? { make: s.make } : {}),
      group: here,
      path: below,
    };
    p.def = {
      ...withRoles(schema, s.type, r.def, taskType, byRoles(store)),
      group: here,
      path: below,
      split: { field: null, choices: choices.filter((c) => !next.some((x) => x.field === c.id)) },
    };
    return [p];
  };
  return [
    ...values.flatMap((v, i) => member(v, i, false)),
    ...(empty
      ? member({ key: "", name: `Sin ${field.name.toLowerCase()}` }, values.length, true)
      : []),
  ];
}

/**
 * The calendars as last read, per store: the same answer while neither the store (its records and its schema: its
 * version) nor the kept definitions changed. Reading them lists every record of a split collection (the values
 * present, «Sin …»), and the calendar asks every second and on every request (2026-11-03: about 70 ms a time with
 * the owner's Agenda split by area, a quarter of the NAS's thread; task 35). Callers never change what they get.
 */
const readDefs = new WeakMap<UserStore, DefsMemo>();
interface DefsMemo {
  version: number;
  kept: string | null;
  placed: Placed[];
  watch: Set<string>;
  split: SplitWatch;
  /** The proposals waiting when it was read, by what the split definitions read of them. */
  ghosts: { key: string; read: string };
}
/**
 * What the split definitions read of their records (task 43): per type of a split branch, the definitions it counts
 * in (their root and the fields they split by); each record's signature (those fields' values) and how many records
 * share each one. A change that keeps every signature found among the records leaves the definitions as they were.
 */
interface SplitWatch {
  of: Map<string, { root: string; fields: string[] }[]>;
  sig: Map<string, string>;
  count: Map<string, number>;
}
const splitFields = (node: SplitNode): string[] => [
  node.field,
  ...Object.values(node.by ?? {}).flatMap(splitFields),
];
const signature = (
  defs: { root: string; fields: string[] }[],
  e: { values: Record<string, unknown> },
) => JSON.stringify(defs.map((d) => [d.root, d.fields.map((f) => e.values[f] ?? null)]));

/**
 * Whether what changed leaves the definitions as they were: records of no calendar's concern, or a split branch's
 * records whose split values are still among the others' (a title, a time or a place changed: the usual edit; task
 * 43: every edit of the Agenda read its 2,805 records again, half a second on the NAS). A value new to the branch,
 * the last record of one gone, or a change in a collection a split names (an area renamed) read them again. The
 * signatures are kept up to date as it goes.
 */
function splitUnchanged(
  was: DefsMemo,
  changed: {
    entity: { id: string; type: string; values: Record<string, unknown>; deleted?: number };
  }[],
): boolean {
  const { of, sig, count } = was.split;
  for (const { entity: e } of changed) {
    const known = sig.get(e.id);
    const watched = was.watch.has(e.type);
    if (!watched && known === undefined) continue;
    const defs = of.get(e.type);
    if (watched && !defs) return false;
    const next = e.deleted === undefined && defs ? signature(defs, e) : undefined;
    if (next === known) continue;
    if (known !== undefined && (count.get(known) ?? 0) <= 1) return false;
    if (next !== undefined && !count.get(next)) return false;
    if (known !== undefined) count.set(known, (count.get(known) ?? 0) - 1);
    if (next === undefined) sig.delete(e.id);
    else {
      count.set(next, (count.get(next) ?? 0) + 1);
      sig.set(e.id, next);
    }
  }
  return true;
}

/** The calendars of a store as the apps read them: each definition, a split one expanded (none: no calendar). */
export function calendarDefs(store: UserStore): Placed[] {
  const version = store.version();
  const kept = store.setting(CALENDAR_DEFS);
  const was = readDefs.get(store);
  if (was && was.kept === kept) {
    if (was.version === version && ghostsUnchanged(store, was)) return was.placed;
    // Only a change of the schema, or of a record the definitions read (a split collection's, its values'), reads
    // them again: the rest of Boni's writes (mail, pages, money) leave them as they were (2026-11-03: every write
    // cost the NAS half a second; task 35).
    const ch = store.changesSince(was.version);
    if (!ch.schemaChanged && ghostsUnchanged(store, was) && splitUnchanged(was, ch.entities)) {
      was.version = version;
      return was.placed;
    }
  }
  const watch = new Set<string>();
  const split: SplitWatch = { of: new Map(), sig: new Map(), count: new Map() };
  const placed = readCalendarDefs(store, watch, split);
  // With no split nothing is read of the proposals (`ghostsUnchanged`).
  const ghosts =
    split.of.size === 0
      ? { key: "", read: "" }
      : { key: store.journal.pendingKey(), read: ghostsRead(store, split) };
  readDefs.set(store, { version, kept, placed, watch, split, ghosts });
  return placed;
}

/** What the split definitions read of the proposals waiting to be records of theirs: their split values. */
const ghostsRead = (store: UserStore, split: SplitWatch): string =>
  JSON.stringify(
    [...split.of].map(([type, defs]) =>
      ghostRows(store, type)
        .map((g) => signature(defs, g))
        .sort(),
    ),
  );

/**
 * Whether the proposals waiting leave the definitions as they were (task 218: one with no value needs its «Sin …»).
 * Nothing is asked with no split; otherwise their list, one cheap query, and they are read only when it changed.
 */
function ghostsUnchanged(store: UserStore, was: DefsMemo): boolean {
  if (was.split.of.size === 0) return true;
  const key = store.journal.pendingKey();
  if (key === was.ghosts.key) return true;
  if (ghostsRead(store, was.split) !== was.ghosts.read) return false;
  was.ghosts.key = key;
  return true;
}

/** The records a split reads, and the proposals drawn among them. */
type Pool = readonly {
  entity: { id: string; type: string; values: Readonly<Record<string, unknown>> };
}[];

/**
 * Reads the definitions; `watch` gets the types whose records the reading depended on, and `split` what the split
 * ones read of their records (their signatures).
 */
function readCalendarDefs(
  store: UserStore,
  watch: Set<string>,
  split: SplitWatch = { of: new Map(), sig: new Map(), count: new Map() },
): Placed[] {
  const schema = store.schema();
  const pools: Pool[] = [];
  const roles = byRoles(store);
  const placed = storedCalendarDefs(store).flatMap((s) => {
    const r = parseCollectionDef(s.raw);
    if (!r.ok) return [];
    // Its collection's day taken away (Calendario, on its page): the calendar does not show, its definition stays, and
    // the day given back brings it back as it was (D-64).
    if (roles && !dated(schema, s.type)) return [];
    const choices = splitChoices(schema, s.type);
    if (s.split && choices.some((c) => c.id === s.split?.field)) {
      // The branch's records, listed once for every node of the split.
      const fields = splitFields(s.split);
      for (const t of branch(schema, s.type)) {
        watch.add(t);
        split.of.set(t, [...(split.of.get(t) ?? []), { root: s.type, fields }]);
      }
      const pool: Pool = store.list(s.type, { deep: true });
      pools.push(pool);
      const ghosts = branch(schema, s.type).flatMap((type) =>
        ghostRows(store, type).map((g) => ({ entity: { id: g.id, type, values: g.values } })),
      );
      return expandNode(
        store,
        schema,
        s,
        r.def,
        s.split,
        { id: r.def.id, name: r.def.name },
        [],
        [],
        0,
        [...pool, ...ghosts],
        watch,
      );
    }
    const one: Placed = {
      type: s.type,
      raw: s.raw,
      def: r.def,
      ...(s.where ? { where: s.where } : {}),
      ...(s.make ? { make: s.make } : {}),
    };
    one.def = {
      ...withRoles(schema, s.type, r.def, s.make?.task ?? s.type, roles),
      // A calendar picked by a field (the first restructurings) is not split again.
      ...(s.where ? {} : { split: { field: null, choices } }),
    };
    return [one];
  });
  // Each split record's signature, once all the definitions it counts in are known.
  const seen = new Set<string>();
  for (const pool of pools)
    for (const { entity: e } of pool) {
      const defs = split.of.get(e.type);
      if (!defs || seen.has(e.id)) continue;
      seen.add(e.id);
      const sig = signature(defs, e);
      split.sig.set(e.id, sig);
      split.count.set(sig, (split.count.get(sig) ?? 0) + 1);
    }
  return placed.map((p) => withTicks(schema, withFields(schema, p)));
}

/** The types the properties screen offers and a definition can keep (never a relation: it needs its target's rows). */
export const KINDS = [
  "text",
  "number",
  "select",
  "multiselect",
  "checkbox",
  "date",
  "url",
] as const;
export type PropertyKind = (typeof KINDS)[number];
/** The property type a field of the collection is shown with (undefined: the screen has none for it). */
export const kindOf = (t: FieldType): PropertyKind | undefined =>
  KINDS.find((k) => k === t) ??
  (t === "longtext" || t === "email" || t === "phone" ? "text" : undefined);
export const isChoice = (type: string | undefined) => type === "select" || type === "multiselect";

/** The live fields of what a calendar reads: its collection's and, when it reads the branch, every daughter's. */
export function fieldsRead(schema: Schema, p: Pick<Placed, "type" | "where">): FieldDef[] {
  const types = p.where
    ? branch(schema, p.type).filter((t) => !schema.types[t]?.archived)
    : [p.type];
  return types
    .flatMap((t) => schema.types[t]?.fields ?? [])
    .filter((f) => !f.archived && !f.hidden);
}

/** An id the app made for a property («Propiedades del calendario»): the name of nothing. */
const PROPERTY = /^p-[a-z0-9]+$/;
/** Whether a column and a field hold the same kind of value (a property of the app's takes its field's). */
const sameKind = (c: Column, f: FieldDef) =>
  PROPERTY.test(c.id) || c.type === f.type || c.type === kindOf(f.type);

/**
 * The field each column shows (by the column's id): the one of its name; if none is, one whose name differs only in
 * case (renamed so in Boni), when it holds the same kind of value and no other column has it.
 */
export function shownFields(columns: readonly Column[], fields: readonly FieldDef[]) {
  const out = new Map<string, FieldDef>();
  for (const c of columns) {
    const f = fields.find((x) => x.name === c.name);
    if (f) out.set(c.id, f);
  }
  const taken = new Set(out.values());
  for (const c of columns) {
    if (out.has(c.id)) continue;
    const f = fields.find((x) => !taken.has(x) && sameName(x.name, c.name) && sameKind(c, x));
    if (!f) continue;
    out.set(c.id, f);
    taken.add(f);
  }
  return out;
}

/**
 * What a row calls a field no column shows: its name, or its id where that name is the id of another field's column (a
 * calendar's own columns are called as their fields were when it was added; renamed since, the old name may be another's).
 */
const propOf = (columns: readonly Column[], f: FieldDef): string =>
  columns.some((c) => c.id === f.name && !sameName(c.name, f.name)) ? f.id : f.name;

/** The colours an option of Boni's may have by name (data.ts, OPTION_COLORS), as the calendar paints them. */
const OPTION_HEX: Readonly<Record<string, string>> = {
  gray: "#9b9a97",
  brown: "#a27763",
  orange: "#d9730d",
  yellow: "#cb912f",
  green: "#448361",
  blue: "#337ea9",
  purple: "#9065b0",
  pink: "#c14c8a",
  red: "#d44c47",
};
/**
 * Which columns have a field of their name in the collection (`field`): those are changed in Boni, never in the
 * calendar (task 210). A property the calendar added (its id is `p-…`) shows its field's type and options as Boni has
 * them; an older definition's column stays as it was written.
 */
function withFields(schema: Schema, p: Placed): Placed {
  const fields = shownFields(p.def.columns, fieldsRead(schema, p));
  const columns = p.def.columns.map((c): Column => {
    const f = fields.get(c.id);
    if (!f) return c;
    const type = kindOf(f.type);
    if (!type || !c.id.startsWith("p-")) return { ...c, field: true };
    const options = (f.options ?? []).map((o) => ({
      id: o.name,
      label: o.name,
      color: OPTION_HEX[o.color ?? ""] ?? o.color ?? "#94a3b8",
    }));
    return { id: c.id, name: c.name, type, ...(isChoice(type) ? { options } : {}), field: true };
  });
  return { ...p, def: { ...p.def, columns } };
}

/**
 * Whether the account goes by its collections' roles alone (D-64; docs/clases.md §6): once any collection has roles
 * (the restructuring ran, or the owner gave one on a collection's page), a calendar shows only while its collection has a
 * day or an instant, and a task's box is only the `done` role (and so once roles were changed by hand: `BY_ROLES`). Before, each calendar's definition says them (the
 * transition of step 3a), so an account never restructured keeps its calendars.
 */
export function byRoles(store: UserStore): boolean {
  if (store.setting(BY_ROLES) === "1") return true;
  return Object.values(store.schema().types).some(
    (t) => !!t.roles && Object.keys(t.roles).length > 0,
  );
}
/**
 * Kept once a collection's roles are given or taken away by hand (`schema.set_roles`): the account goes by roles even
 * when the last one is taken away, so a collection without them never falls back to its calendar's definition.
 */
export const BY_ROLES = "calendar/byRoles";
/** Whether a collection has a day or an instant: its Calendario. */
const dated = (schema: Schema, type: string): boolean => {
  const r = rolesOf(schema, type);
  return !!(r.date || r.start);
};

/** Whether a calendar of this collection shows: always, until the account goes by roles, and then with its day. */
export const showsCalendar = (store: UserStore, type: string): boolean =>
  !byRoles(store) || dated(store.schema(), type);

/** A calendar column of the type a role's field has (the calendar roles take dates, times, instants and boxes). */
const columnTypeOf = (t: FieldType): "date" | "time" | "datetime" | "checkbox" | "text" =>
  t === "date" || t === "time" || t === "datetime" || t === "checkbox" ? t : "text";

/**
 * The calendar's day, times, end and task box as the collection's roles say (docs/clases.md §6, D-20; decided
 * 2026-11-01: the roles go from each calendar's definition to the collection). The definition keeps the rest: the
 * title, the place, the colour, the reminders, how the branch is split. A collection whose roles are not set yet
 * keeps its definition's mapping, as before, role by role; the task box is the role of the collection its tasks are
 * made in (`make.task`). A role's field is read by the column named like it or, without one, by the field's own
 * name, which is how the rows carry it (`fieldsOf`).
 */
export function withRoles(
  schema: Schema,
  type: string,
  def: CollectionDef,
  taskType = type,
  strict = false,
): CollectionDef {
  const roles = rolesOf(schema, type);
  const done = rolesOf(schema, taskType).done;
  if (!roles.date && !roles.start && !done) return def;
  const columns = [...def.columns];
  const col = (t: string, id: string | undefined): string | undefined => {
    const f = id ? schema.types[t]?.fields.find((x) => x.id === id) : undefined;
    if (!f) return undefined;
    const c = columns.find((x) => x.name === f.name);
    if (c) return c.id;
    const made = propOf(columns, f);
    columns.push({ id: made, name: f.name, type: columnTypeOf(f.type) });
    return made;
  };
  const was = def.mapping.when;
  const timezone = was.timezone ? { timezone: was.timezone } : {};
  let when = was;
  if (roles.date) {
    const startTime = col(type, roles.time);
    const endTime = col(type, roles.endTime);
    const endDate = col(type, roles.endDate);
    when = {
      kind: "split",
      date: col(type, roles.date) as string,
      ...(startTime ? { startTime } : {}),
      ...(endTime ? { endTime } : {}),
      ...(endDate ? { endDate } : {}),
      ...(was.kind === "split" && was.allDay ? { allDay: was.allDay } : {}),
      ...timezone,
    };
  } else if (roles.start) {
    const end = col(type, roles.end);
    when = {
      kind: "range",
      start: col(type, roles.start) as string,
      ...(end ? { end } : {}),
      ...timezone,
    };
  }
  // By roles alone, a branch with no `done` keeps no tasks, whatever its definition said (D-64).
  const named = done
    ? { column: col(taskType, done) as string }
    : strict
      ? undefined
      : def.mapping.task;
  // Its tasks made in a daughter: which row is one goes by its own collection (`onlyTasks`), never by the calendar.
  const all = done && taskType === type && allTasks(schema, type);
  const task = named && all ? { ...named, all: true as const } : named;
  const { task: _t, ...mapping } = def.mapping;
  return { ...def, columns, mapping: { ...mapping, when, ...(task ? { task } : {}) } };
}

/** Whether a record's field holds what a condition asks: the value (a relation may hold several), or nothing. */
export function matches(e: { values: Record<string, unknown> }, w: Where): boolean {
  const v = e.values[w.field];
  if (isEmptyValue(v)) return !!w.orEmpty;
  return Array.isArray(v) ? v.includes(w.value) : v === w.value;
}

function inCalendar(
  schema: Schema,
  p: Placed,
  e: { type: string; values: Record<string, unknown> },
) {
  if (e.type !== p.type && !(p.where && branch(schema, p.type).includes(e.type))) return false;
  if (!p.where) return true;
  return matches(e, p.where) && (p.where.also ?? []).every((w) => matches(e, w));
}

/** The checkboxes of a collection: those that could mark its records done. */
export const boxesOf = (def: TypeDef | undefined) =>
  (def?.fields ?? []).filter((f) => f.type === "checkbox" && !f.archived && !f.hidden);

/** How a done one of that collection looks, for who paints it, when it is not struck through (D-173). */
export function doneLookOf(schema: Schema, type: string): "dim" | "plain" | undefined {
  const { look } = ticksOf(schema, type);
  return look === "strike" ? undefined : look;
}

/** The nearest collection above that names its box, when it is not its own; undefined with its own or none. */
export function boxGiver(schema: Schema, type: string): TypeDef | undefined {
  if (!rolesOf(schema, type).done || schema.types[type]?.roles?.done) return undefined;
  const by = ancestors(schema, type).find((t) => schema.types[t]?.roles?.done);
  return by ? schema.types[by] : undefined;
}

/**
 * A calendar with what marks its entries done, for its properties (D-173). Not said for one still marked by a list (a
 * status of an account from before the roles): that is no box, and its screen shows it as it was.
 */
function withTicks(schema: Schema, p: Placed): Placed {
  const type = p.make?.task ?? p.type;
  const def = schema.types[type];
  // From the definition read here: `taskDoneField` asks for the calendars, which are being read.
  const col = p.def.mapping.task?.column;
  const byRole = rolesOf(schema, type).done;
  const name = p.def.columns.find((c) => c.id === col)?.name ?? col;
  // The one that says «all day» is no box of a task.
  const when = p.def.mapping.when;
  const allDay = when.kind === "split" ? when.allDay : undefined;
  const allDayName = p.def.columns.find((c) => c.id === allDay)?.name ?? allDay;
  const boxes = boxesOf(def).filter((f) => f.name !== allDayName);
  const field = byRole ?? boxes.find((f) => f.name === name || f.key === col)?.id ?? null;
  if (!def || (col && !field)) return p;
  const look = doneLookOf(schema, type);
  const from = boxGiver(schema, type);
  const ticks: CalendarTicks = {
    field,
    choices: boxes.map((f) => ({ id: f.id, name: f.name })),
    all: byRole ? allTasks(schema, type) : !!p.def.mapping.task?.all,
    ...(look ? { look } : {}),
    ...(from ? { from: from.name } : {}),
    ...(type !== p.type ? { of: def.name } : {}),
  };
  return { ...p, def: { ...p.def, ticks } };
}

/**
 * The checkbox that marks an entry of `type` done: the field playing its `done` role (docs/clases.md §6) or, for a
 * collection whose roles are not set yet, its calendar's task column (`mapping.task`), the field with that column's
 * name. Null when it keeps no tasks ("Ya lo hice" needs one).
 */
export function taskDoneField(store: UserStore, type: string): FieldDef | null {
  const schema = store.schema();
  const byRole = rolesOf(schema, type).done;
  if (byRole) return schema.types[type]?.fields.find((f) => f.id === byRole) ?? null;
  if (byRoles(store)) return null;
  const p = calendarDefs(store).find(
    (x) => x.type === type || (x.where && branch(schema, x.type).includes(type)),
  );
  const col = p?.def.mapping.task?.column;
  if (!p || !col) return null;
  const name = p.def.columns.find((c) => c.id === col)?.name ?? col;
  const f = store
    .schema()
    .types[type]?.fields.find((x) => (x.name === name || x.key === col) && !x.archived);
  return f?.type === "checkbox" ? f : null;
}

/**
 * Whether all that a collection keeps is something to do, so that a box never touched is «not done» (rule D-140): the one
 * place that says it, for «Hoy», the phone's lists, Boni Calendar and what was left undone. False, a record is a task only
 * once its box holds a value, done or not. A collection whose roles are not set yet goes by its calendar's definition.
 */
export function onlyTasks(store: UserStore, type: string): boolean {
  const schema = store.schema();
  if (rolesOf(schema, type).done) return allTasks(schema, type);
  if (!taskDoneField(store, type)) return false;
  const p = calendarDefs(store).find(
    (x) => x.type === type || (x.where && branch(schema, x.type).includes(type)),
  );
  if (p?.make) return p.make.task === type && p.make.event !== type;
  const w = p?.def.mapping.when;
  return !!w && !(w.kind === "split" ? w.endTime || w.endDate : w.end);
}

/** The field of `type` that each column of its calendar is, by the column's id; null when it has no calendar. */
function calendarColumns(store: UserStore, type: string) {
  const schema = store.schema();
  const p = calendarDefs(store).find(
    (x) => x.type === type || (x.where && branch(schema, x.type).includes(type)),
  );
  if (!p) return null;
  const of = (col: string | undefined, types: readonly FieldType[]): FieldDef | null => {
    if (!col) return null;
    const name = p.def.columns.find((c) => c.id === col)?.name ?? col;
    const f = schema.types[type]?.fields.find(
      (x) => (x.name === name || x.key === col) && !x.archived && types.includes(x.type),
    );
    return f ?? null;
  };
  return { mapping: p.def.mapping, of };
}

/**
 * The columns where the calendar of a collection keeps a series, one record per event: the name they share and their
 * rule (docs/agents/calendar.md). Null when it keeps none.
 */
export function seriesFields(
  store: UserStore,
  type: string,
): { id: FieldDef; rule: FieldDef } | null {
  const c = calendarColumns(store, type);
  const [id, rule] = [
    c?.of(c.mapping.series?.id, ["text"]),
    c?.of(c.mapping.series?.rule, ["text"]),
  ];
  return id && rule ? { id, rule } : null;
}

/** The columns where the calendar of a collection keeps a series in one record: its rule and the days taken out. */
export function ruleFields(
  store: UserStore,
  type: string,
): { rule: string; out: string | null } | null {
  const c = calendarColumns(store, type);
  const rule = c?.of(c.mapping.recurrence, ["text"]);
  return rule ? { rule: rule.id, out: c?.of(c.mapping.exdates, ["dates"])?.id ?? null } : null;
}

/** The field its events say their zone in, by its name: with a number after it where another kind of field had it. */
function zoneFieldNamed(fields: readonly FieldDef[]): FieldDef | undefined {
  const { name } = EVENT_ZONE_COLUMN;
  const texts = fields.filter((f) => f.type === "text" && !f.archived);
  const plain = texts.find((f) => f.name === name);
  const other = fields.some((f) => f.name === name && f.type !== "text");
  const numbered = (f: FieldDef) =>
    f.name.startsWith(`${name} `) && /^\d+$/.test(f.name.slice(name.length + 1));
  return plain ?? (other ? texts.find(numbered) : undefined);
}

/** The field where the calendar of a collection keeps the zone chosen for one of its events (D-141). */
export function zoneField(store: UserStore, type: string): string | null {
  const c = calendarColumns(store, type);
  return c?.of(c.mapping.when.timezone, ["text"])?.id ?? null;
}

type SplitWhen = Extract<WhenMapping, { kind: "split" }>;
/**
 * The fields a calendar's events say their day and hours in, each on its own, by their ids; null when the day and the hour
 * are in one field, or it is no calendar.
 */
export function ownHourFields(store: UserStore, type: string): SplitWhen | null {
  const c = calendarColumns(store, type);
  const w = c?.mapping.when;
  if (!c || w?.kind !== "split") return null;
  const id = (col: string | undefined, kind: FieldType) => c.of(col, [kind])?.id;
  const date = id(w.date, "date");
  if (!date) return null;
  const [startTime, endTime] = [id(w.startTime, "time"), id(w.endTime, "time")];
  const [endDate, allDay] = [id(w.endDate, "date"), id(w.allDay, "checkbox")];
  const timezone = id(w.timezone, "text");
  return {
    kind: "split",
    date,
    ...(startTime ? { startTime } : {}),
    ...(endTime ? { endTime } : {}),
    ...(endDate ? { endDate } : {}),
    ...(allDay ? { allDay } : {}),
    ...(timezone ? { timezone } : {}),
  };
}

/**
 * How the events of a collection repeat, by the ids of its columns (`changeRecords`; D-143); null when they do not, or
 * when no day could be taken out of a rule kept in one record.
 */
export function repeatsOf(store: UserStore, type: string): Repeats | null {
  const c = calendarColumns(store, type);
  if (!c) return null;
  const { when: w, task, external } = c.mapping;
  const id = (col: string | undefined, ...types: FieldType[]) => c.of(col, types)?.id;
  const some = <T extends Record<string, string | undefined>>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Record<string, string>;
  const day = w.kind === "split" ? id(w.date, "date") : id(w.start, "date", "datetime");
  const series = seriesFields(store, type);
  const one = series ? null : ruleFields(store, type);
  if (!day || !(series || one?.out)) return null;
  const timezone = id(w.timezone, "text", "select");
  const when: WhenMapping =
    w.kind === "split"
      ? {
          kind: "split",
          date: day,
          ...some({
            startTime: id(w.startTime, "time"),
            endTime: id(w.endTime, "time"),
            endDate: id(w.endDate, "date"),
            allDay: id(w.allDay, "checkbox"),
            timezone,
          }),
        }
      : { kind: "range", start: day, ...some({ end: id(w.end, "date", "datetime"), timezone }) };
  const alone = [taskDoneField(store, type)?.id, id(task?.column, "select"), id(external, "text")];
  return {
    when,
    tz: store.zone,
    ...(series ? { series: { id: series.id.id, rule: series.rule.id } } : {}),
    ...(one?.out ? { master: { rule: one.rule, out: one.out } } : {}),
    alone: [...new Set(alone.filter((x) => x !== undefined))],
  };
}

/** The other records of the series called `sid`, of any calendar: one of its events may have been moved to another. */
export function seriesRecords(
  store: UserStore,
  kinds: Readonly<Record<string, Repeats>>,
  sid: string,
): SeriesRecord[] {
  const fields = new Set(Object.values(kinds).flatMap((k) => k.series?.id ?? []));
  return [...fields].flatMap((f) =>
    store.findByValue(f, sid).flatMap(({ id, type }) => {
      const e = kinds[type]?.series?.id === f ? store.get(id, { body: false })?.entity : undefined;
      return e ? [{ id, type, values: e.values }] : [];
    }),
  );
}
/** How every collection that repeats does it. */
export const allRepeats = (store: UserStore): Record<string, Repeats> =>
  Object.fromEntries(
    Object.values(store.schema().types).flatMap((t) => {
      const r = t.archived ? null : repeatsOf(store, t.id);
      return r ? [[t.id, r]] : [];
    }),
  );

/** The events of `was`'s series after it, which was the last one that a device without network knew of (D-143). */
function unseenAfter(store: UserStore, kinds: Record<string, Repeats>, was: SeriesRecord) {
  const kind = kinds[was.type];
  const sid = kind?.series && String(was.values[kind.series.id] ?? "").trim();
  const dayOf = ({ type, values }: SeriesRecord) => {
    const w = kinds[type]?.when;
    return w && isoToDay(String(values[w.kind === "split" ? w.date : w.start] ?? "").slice(0, 10));
  };
  const last = dayOf(was);
  if (!sid || last == null) return [];
  return seriesRecords(store, kinds, sid).filter((r) => r.id !== was.id && (dayOf(r) ?? 0) > last);
}
const untouched = (store: UserStore, id: string) => store.lastChange(id)?.device === TOPS_UP;

/**
 * `values` were written without network in `was` for the ones that follow it too: the later ones that the server had
 * made, and that the device never saw, are changed the same way (D-143).
 */
export function changeUnseen(
  store: UserStore,
  was: SeriesRecord,
  values: Record<string, unknown>,
  device: string,
  now: number,
) {
  const kinds = allRepeats(store);
  const more = unseenAfter(store, kinds, was);
  if (!more.length) return;
  const { types } = store.schema();
  const typeOf = new Map(more.map((r) => [r.id, r.type]));
  const { zone: tz } = store;
  const ask = { of: [{ id: was.id }], scope: "following", values } as const;
  const ctx = { newId: () => newId("e"), now, today: todayIn(tz, now), tz };
  for (const { id, values: its } of changeRecords(kinds, [was, ...more], ask, ctx).set) {
    if (id === was.id) continue;
    const type = typeOf.get(id) as string;
    // One that nobody else touched goes on being the server's own.
    const by = untouched(store, id) ? TOPS_UP : device;
    const v = writesOf(store, type, inColumns(types[was.type], types[type], its), by);
    if (Object.keys(v).length) store.update(id, v, { actor: "user", device: by });
  }
}

/**
 * `was`, and the ones that follow it, were deleted without network: the later ones that the device never saw go too.
 * What somebody wrote in stays, as anything does that is deleted without having seen it (DT-48), and with `stays` so
 * does `was`: the series ends in them, or it would go on from there.
 */
export function dropUnseen(store: UserStore, was: SeriesRecord, stays: boolean) {
  const kinds = allRepeats(store);
  const more = unseenAfter(store, kinds, was);
  const left = [...(stays ? [was] : []), ...more.filter((r) => !untouched(store, r.id))];
  for (const { id } of more)
    if (untouched(store, id)) store.remove(id, { actor: "user", device: TOPS_UP });
  const days = left.map((r) => recordDay(kinds[r.type] as Repeats, r.values) ?? 0);
  for (const { id, type, values } of left) {
    const field = kinds[type]?.series?.rule;
    const rule = field && parseRule(values[field] as string);
    if (!field || !rule) continue;
    const ended = formatRule({ ...rule, until: Math.max(...days), count: null });
    store.update(id, writesOf(store, type, { [field]: ended }, TOPS_UP), {
      actor: "user",
      device: TOPS_UP,
    });
  }
}

const WORDS: readonly FieldType[] = ["text", "longtext"];
/**
 * The columns where the calendar of a collection says where an event is, and its description (`BODY`: the record's text;
 * null: it shows none).
 */
export function placeColumns(
  store: UserStore,
  type: string,
): { place: string | null; note: string | null } {
  const c = calendarColumns(store, type);
  const { location, description } = c?.mapping ?? {};
  return {
    place: c?.of(location, WORDS)?.id ?? null,
    note: description === BODY ? BODY : (c?.of(description, WORDS)?.id ?? null),
  };
}

/** A collection Boni Calendar may add as a calendar. */
export interface CalendarCandidate {
  type: string;
  name: string;
  icon: string;
  count: number;
  /** Its records are tasks, and it has some: Boni Calendar offers it by itself (task 236, problem 61). */
  tasks: boolean;
}

/** Whether a collection has something to do in it: the box of its tasks chosen, and a record. */
const hasTasks = (store: UserStore, schema: Schema, type: string) =>
  !!rolesOf(schema, type).done && store.count(type) > 0;

/**
 * The collections that could be calendars (decided 2026-11-02, D-23: everything dated is a candidate, and he picks
 * which show from Boni Calendar): the user's, not archived, with a day or an instant (its `date` or `start` role),
 * and not a calendar yet (nor in the branch a calendar over a mother shows).
 */
export function calendarCandidates(store: UserStore): CalendarCandidate[] {
  const schema = store.schema();
  const taken = new Set(
    storedCalendarDefs(store).flatMap((s) =>
      s.where || s.split ? branch(schema, s.type) : [s.type],
    ),
  );
  return Object.values(schema.types)
    .filter((t) => !t.system && !t.archived && !taken.has(t.id))
    .filter((t) => {
      const r = rolesOf(schema, t.id);
      return !!(r.date || r.start);
    })
    .map((t) => ({
      type: t.id,
      name: t.name,
      icon: t.icon ?? "",
      count: store.count(t.id),
      tasks: hasTasks(store, schema, t.id),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A collection with a field for a day and none chosen as its day: `days`, the fields that could be. */
export interface UndatedCollection extends Omit<CalendarCandidate, "count"> {
  days: { id: string; name: string }[];
}
const daysOf = (t: TypeDef) =>
  t.fields.filter((f) => !f.archived && !f.hidden && (f.type === "date" || f.type === "datetime"));

/** The user's collections with no day chosen that have a field for one: they are calendars once it is (`dayRoles`). */
export function undatedCollections(store: UserStore): UndatedCollection[] {
  const schema = store.schema();
  const taken = new Set(storedCalendarDefs(store).map((s) => s.type));
  return Object.values(schema.types)
    .filter((t) => !t.system && !t.archived && !taken.has(t.id) && !dated(schema, t.id))
    .filter((t) => daysOf(t).length > 0)
    .map((t) => ({
      type: t.id,
      name: t.name,
      icon: t.icon ?? "",
      tasks: hasTasks(store, schema, t.id),
      days: daysOf(t).map((f) => ({ id: f.id, name: f.name })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What «+ Añadir calendario» offers of an account, with calendars already or none (task 338). */
export const candidatesIn = (store: UserStore) => ({
  candidates: calendarCandidates(store),
  undated: undatedCollections(store),
});

/** The calendar of a collection back as it was when it was taken away; null when none is kept. */
function restored(store: UserStore, type: string): { id: string } | null {
  const defs = storedCalendarDefs(store);
  const kept = storedCalendarDefs(store, REMOVED_DEFS);
  const was = kept.find((s) => s.type === type);
  const id = String(was?.raw.id ?? "");
  const schema = store.schema();
  if (!was || schema.types[type]?.archived || defs.some((s) => s.type === type || s.raw.id === id))
    return null;
  // By roles alone, one whose collection has no day any more would not show (D-64).
  if ((byRoles(store) && !dated(schema, type)) || !parseCollectionDef(was.raw).ok) return null;
  saveCalendarDefs(store, [...defs, was]);
  return { id };
}

/**
 * What a calendar's definition says of a collection that has none, from the roles of its fields: its title and its day
 * (its roles fill the times, the end and the task box: `withRoles`). Null when it has no day.
 */
export function plainDefinition(
  schema: Schema,
  type: string,
): { columns: Record<string, unknown>[]; mapping: Record<string, unknown> } | null {
  const t = schema.types[type];
  const roles = rolesOf(schema, type);
  const field = (id: string | undefined) => (id ? t?.fields.find((f) => f.id === id) : undefined);
  const title = field(t?.titleField);
  const day = field(roles.date ?? roles.start);
  if (!t || !title || !day) return null;
  // Its events may say their zone already, as those of an account that comes back from its copy do (D-141).
  const zone = zoneFieldNamed(t.fields);
  return {
    columns: [
      { id: title.name, name: title.name, type: "text" },
      ...(day.id === title.id
        ? []
        : [{ id: day.name, name: day.name, type: columnTypeOf(day.type) }]),
      ...(zone && zone.id !== title.id ? [{ ...EVENT_ZONE_COLUMN, name: zone.name }] : []),
    ],
    mapping: {
      title: title.name,
      when: {
        ...(roles.date ? { kind: "split", date: day.name } : { kind: "range", start: day.name }),
        ...(zone && zone.id !== title.id ? { timezone: EVENT_ZONE_COLUMN.id } : {}),
      },
    },
  };
}

/**
 * Adds a candidate as a calendar («+ Añadir calendario»): its definition (`plainDefinition`), the first colour of the
 * palette no calendar has, under the account the others have. One taken away before comes back as it was. Null when the
 * collection is no candidate.
 */
export function addCalendar(
  store: UserStore,
  type: string,
  /** The store as who asks has it: a colour skipped for a calendar it is not told of would say there is one (D-100). */
  seen: UserStore = store,
): { id: string } | null {
  const back = restored(store, type);
  if (back) return back;
  const schema = store.schema();
  const t = schema.types[type];
  if (!t || !calendarCandidates(store).some((c) => c.type === type)) return null;
  const plain = plainDefinition(schema, type);
  if (!plain) return null;
  const defs = storedCalendarDefs(store);
  const used = new Set(defs.map((p) => String(p.raw.id ?? "")));
  const base = keyOf(t.name);
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  const colours = Object.values(PALETTE);
  const inUse = new Set(calendarDefs(seen).map((p) => p.def.color));
  const color =
    colours.find((c) => !inUse.has(c)) ?? colours[defs.length % colours.length] ?? "#60a5fa";
  const raw: Record<string, unknown> = {
    id,
    name: t.name,
    folder: t.key,
    account: typeof defs[0]?.raw.account === "string" ? defs[0].raw.account : "Boni",
    color,
    ...plain,
  };
  if (!parseCollectionDef(raw).ok) return null;
  saveCalendarDefs(store, [...defs, { type, raw }]);
  return { id };
}

/**
 * Takes a calendar away (its definition only: the collection and its records stay; a split one goes whole, with
 * every calendar it made), kept aside to be added again as it was. False when there is none.
 */
export function removeCalendar(store: UserStore, calendarId: string): boolean {
  const defs = storedCalendarDefs(store);
  const rest = defs.filter((s) => s.raw.id !== calendarId || s.where);
  if (rest.length === defs.length) return false;
  const gone = defs.filter((s) => !rest.includes(s));
  const kept = storedCalendarDefs(store, REMOVED_DEFS);
  saveCalendarDefs(
    store,
    [...kept.filter((k) => !gone.some((g) => g.type === k.type)), ...gone],
    REMOVED_DEFS,
  );
  saveCalendarDefs(store, rest);
  return true;
}

/**
 * Splits a node by a field, or makes it whole again (`field` null): the definition itself (its id), or any of the
 * calendars it makes (a value, by the calendar's or the group row's id: split again below it, D-24). The kept
 * definition changes; what the apps read comes from `calendarDefs`. "bad-field": not one the collection can be
 * split by, or one a node above already uses.
 */
export function setSplit(
  store: UserStore,
  id: string,
  field: string | null,
): "ok" | "no-such-calendar" | "bad-field" {
  const defs = storedCalendarDefs(store);
  const schema = store.schema();
  let i = defs.findIndex((s) => s.raw.id === id && !s.where);
  let keys: string[] = [];
  if (i < 0) {
    const read = calendarDefs(store);
    const leaf = read.find((p) => p.def.id === id);
    const under = leaf ?? read.find((p) => p.path?.some((n) => n.id === id));
    if (!under?.where || !under.path) return "no-such-calendar";
    const conds = [under.where, ...(under.where.also ?? [])];
    // path[j] is the node above conds[j]: the definition first, then one node per value.
    const j = leaf ? conds.length : under.path.findIndex((n) => n.id === id);
    keys = conds.slice(0, j).map((c) => c.value);
    i = defs.findIndex((s) => s.raw.id === under.path?.[0]?.id && s.split);
    if (i < 0 || !keys.length) return "no-such-calendar";
  }
  const at = defs[i] as Stored;
  if (field !== null && !splitChoices(schema, at.type).some((c) => c.id === field))
    return "bad-field";
  let split: SplitNode | undefined;
  if (!keys.length) {
    split = field
      ? { field, ...(at.split?.field === field && at.split.by ? { by: at.split.by } : {}) }
      : undefined;
  } else {
    if (!at.split) return "no-such-calendar";
    const root: SplitNode = structuredClone(at.split);
    let node = root;
    const above = [root.field];
    for (const k of keys.slice(0, -1)) {
      const n = node.by?.[k];
      if (!n) return "no-such-calendar";
      node = n;
      above.push(n.field);
    }
    if (field !== null && above.includes(field)) return "bad-field";
    const last = keys[keys.length - 1] as string;
    const below = { ...(node.by ?? {}) };
    const was = below[last];
    if (field) below[last] = { field, ...(was?.field === field && was.by ? { by: was.by } : {}) };
    else delete below[last];
    if (Object.keys(below).length) node.by = below;
    else delete node.by;
    split = root;
  }
  const { split: _old, ...rest } = at;
  const next: Stored = split ? { ...rest, split } : rest;
  saveCalendarDefs(
    store,
    defs.map((s, k) => (k === i ? next : s)),
  );
  return "ok";
}

/**
 * A calendar's colour, kept in its definition: one a split made, by its values (`colors`, joined with "/"); a whole
 * one, as its own.
 */
export function setCalendarColor(store: UserStore, calendarId: string, color: string): boolean {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return false;
  const placed = calendarDefs(store).find((p) => p.def.id === calendarId);
  if (!placed) return false;
  const groupId = placed.path?.[0]?.id ?? placed.def.id;
  const defs = storedCalendarDefs(store);
  const i = defs.findIndex((s) => s.raw.id === groupId);
  const at = defs[i];
  if (!at) return false;
  const raw = { ...at.raw };
  if (placed.path?.length && placed.where) {
    const key = [placed.where, ...(placed.where.also ?? [])].map((w) => w.value).join("/");
    raw.colors = { ...(isObj(raw.colors) ? raw.colors : {}), [key]: color };
  } else raw.color = color;
  saveCalendarDefs(
    store,
    defs.map((s, k) => (k === i ? { ...at, raw } : s)),
  );
  return true;
}

/** The kept definition a calendar comes from: its own, or the one split into it, at whatever depth. */
const definitionOf = (
  store: UserStore,
  kept: readonly Stored[],
  id: string,
): Stored | undefined => {
  const path = calendarDefs(store).find((x) => x.def.id === id)?.path;
  return kept.find((x) => x.raw.id === (path?.[0]?.id ?? id));
};

/**
 * A change of a calendar's reminders. `given`: those for all that an app from before task 380 was given, and sends back
 * as they were with the list it changes: they stay followed.
 */
interface ReminderEdit {
  reminders?: ReminderTexts;
  given?: ReminderTexts;
  eventColumn?: boolean;
}

/**
 * A calendar's own reminders, by kind of event (one left out follows those for all calendars, task 380), and the column
 * of each event's own, in its definition (a split one's, for every calendar it makes). "conflict": no such calendar, or
 * a definition that would not read back.
 */
export function setCalendarReminders(
  store: UserStore,
  collectionId: string,
  edit: ReminderEdit,
): "ok" | "conflict" {
  const kept = storedCalendarDefs(store);
  const p = definitionOf(store, kept, collectionId);
  if (!p) return "conflict";
  const raw: Record<string, unknown> = { ...p.raw };
  if (edit.reminders) {
    const own = { ...edit.reminders };
    const had = ownReminders(parseReminderDefaults(raw.reminders));
    for (const k of REMINDER_KINDS)
      if (edit.given && had[k] === undefined && own[k] === edit.given[k]) delete own[k];
    if (Object.keys(own).length) raw.reminders = own;
    else delete raw.reminders;
  }
  const mapping = { ...((raw.mapping as Record<string, unknown>) ?? {}) };
  if (edit.eventColumn && !mapping.reminders) {
    const columns = Array.isArray(raw.columns) ? [...raw.columns] : [];
    if (!columns.some((c) => (c as { id?: unknown }).id === EVENT_REMINDERS_COLUMN.id))
      columns.push(EVENT_REMINDERS_COLUMN);
    raw.columns = columns;
    raw.mapping = { ...mapping, reminders: EVENT_REMINDERS_COLUMN.id };
  }
  if (!parseCollectionDef(raw).ok) return "conflict";
  saveCalendarDefs(
    store,
    kept.map((x) => (x === p ? { ...x, raw } : x)),
  );
  return "ok";
}

/**
 * The columns taken out of a definition («Quitar propiedad», calendarEdit.ts), kept beside it: a value another device
 * wrote before hearing of it goes to the field of that name, never to a new one named by the id.
 */
export const goneColumns = (raw: Record<string, unknown>): Column[] =>
  (Array.isArray(raw.gone) ? raw.gone : []).filter(
    (c): c is Column =>
      isObj(c) &&
      typeof c.id === "string" &&
      typeof c.name === "string" &&
      typeof c.type === "string",
  );

/** An option's id as the properties screen makes one: it says nothing to anyone, so no record ever keeps it. */
const NEW_OPTION = /^o-[a-z0-9]+$/;

/** Keeps the calendars' definitions (as written: `parseCollectionDef` reads them back). */
export function saveCalendarDefs(
  store: UserStore,
  list: readonly Stored[],
  key = CALENDAR_DEFS,
): void {
  store.setSetting(
    key,
    JSON.stringify(
      list.map((p) => ({
        type: p.type,
        raw: p.raw,
        ...(p.where ? { where: p.where } : {}),
        ...(p.make ? { make: p.make } : {}),
        ...(p.split ? { split: p.split } : {}),
      })),
    ),
  );
}

/**
 * Who a request's changes are of (`apply`): each window that made some, within its session, which goes by a digest (it
 * is kept in the account's store); one that does not say (an app from before task 245), its session.
 */
export function windowsOf(token: string, by: unknown): string[] {
  const session = createHash("sha256").update(token).digest("base64url").slice(0, 16);
  const said = Array.isArray(by) && by.length > 0 && by.length <= 1000 ? by : [""];
  const names = said.map((w) => (typeof w === "string" && /^[\w-]{1,40}$/.test(w) ? w : ""));
  return [...new Set(names)].map((w) => (w ? `${session}:${w}` : session));
}

/** What the server serves as an account's calendar (its store: `StoreCalendar`). */
/** What an event takes with it of the stretch it is made from: it is worth the same when the rows are gone. */
export interface Promoted {
  title: string;
  start: number;
  end: number;
  location: string;
}

export interface CalendarSource {
  readonly writable: boolean;
  snapshot(): Promise<Snapshot>;
  changes(since: number): Changes;
  subscribe(fn: (c: Changes) => void): () => void;
  apply(
    base: number,
    changes: readonly RowChange[],
    who: string | readonly string[],
    device?: string,
    over?: readonly string[],
    reads?: number,
  ): Promise<ApplyResult>;
  setReminders(collectionId: string, edit: ReminderEdit): Promise<"ok" | "conflict">;
  topUpSeries(): Promise<number>;
  /** The collections that could be calendars, and adding or taking away one (docs/clases.md §6, step 4). */
  candidates(): Promise<{
    candidates: CalendarCandidate[];
    undated: Omit<CalendarCandidate, "count">[];
  }>;
  addCalendar(type: string): Promise<{ id: string } | null>;
  removeCalendar(calendarId: string): Promise<boolean>;
  /** A definition split by a field or made whole (D-24), and a calendar's colour kept in its definition. */
  setSplit(
    calendarId: string,
    field: string | null,
  ): Promise<"ok" | "no-such-calendar" | "bad-field">;
  setColor(calendarId: string, color: string): Promise<boolean>;
  /** The column that links a record to an external calendar's event, made and mapped if missing (task 50). */
  ensureLinkColumn(collectionId: string): Promise<string | null>;
  /** The column a record says its own time zone in, made and mapped if missing (D-141). */
  ensureZoneColumn(collectionId: string): Promise<string | null>;
  /** The field a record of `typeId` keeps that link in, made if missing (task 51: a card accepted with «Enlazar»). */
  ensureLinkField(typeId: string, device: string): Promise<{ key: string } | null>;
  /**
   * An event of a stretch of what Boni records (docs/datos.md DT-28), made as the calendar makes its own, every value
   * saying where it comes from (`from`). Its record's id; null for a calendar that is not there or takes none.
   */
  promote(calendarId: string, e: Promoted, from: Label, device: string): Promise<string | null>;
  /**
   * What decides that an event is in its calendar and what these columns say of it: the fields they show, with those that
   * pick the calendar's records (`Where`), and its series. No field, of one that is in no calendar.
   */
  decides(event: string, columns: readonly string[]): Decides;
  /** Reads the store now, after a route ran a calendar's action on it: its devices hear at once. The version it is at. */
  changed(): number;
  /**
   * What the devices are given of its calendars changed outside the store (the reminders for all of them): they take
   * a new snapshot, and no record counts as changed.
   */
  retell(): void;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** The options of a list Boni has are not the calendar's: a choice is written by its word (`chosen`). */
const sameColumn = (a: Column, b: Column) =>
  a.id === b.id &&
  // A field of Boni's under another name: what a device has waiting goes by the column's id all the same.
  (a.name === b.name || (!!a.field && !!b.field)) &&
  a.type === b.type &&
  (!!b.field || same(a.options, b.options));
const isSet = (v: PropValue | undefined) =>
  v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
const sorted = (v: PropValue | undefined) => [v ?? []].flat().map(String).sort();

export class StoreCalendar implements CalendarSource {
  readonly writable: boolean;
  private store: UserStore;
  private version = 0;
  private seenStore = -1;
  private defsKey = "";
  private placed: Placed[] = [];
  private rows = new Map<string, Row>();
  /** Row id -> entity id. */
  private entityOf = new Map<string, string>();
  private rowIdOf = new Map<string, string>();
  private changedAt = new Map<string, { version: number; by: readonly string[] }>();
  /** Each change told to the devices, `from` the version before it. */
  private log: {
    from: number;
    version: number;
    upserts: Row[];
    removes: string[];
    full: boolean;
  }[] = [];
  /** The first version of this run, and what versions count from, this run's last (`VERSIONS`). */
  private started = 0;
  private anchors: Anchor[] = [];
  private listeners = new Set<(c: Changes) => void>();
  private ghostKey = "";
  /**
   * A device's temporary id of a row it made -> the record (a resend before it heard back makes no second one). Kept
   * with the record (`MADE_FROM`): the answer may be lost in the very restart that ends this server (task 215).
   */
  private madeFrom: Map<string, string>;
  private ghostIds = new Set<string>();
  /** The rows being made from what Boni records, by their temporary id: what their values come from (`promote`). */
  private comesFrom = new Map<string, Label>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private daily: ReturnType<typeof setInterval> | null = null;
  private topUpTimer: ReturnType<typeof setTimeout> | null = null;
  /** Takes back the store's call to close this calendar (`onClose`). */
  private offStoreClose: () => void;

  constructor(store: UserStore, opts: { write?: boolean; pollMs?: number } = {}) {
    this.store = store;
    this.writable = !!opts.write;
    this.madeFrom = madeRows(store);
    this.joins = keptJoins(store);
    // From when it is known who wrote what: kept at once, or each start would know less.
    if (this.writable && !store.setting(JOINS)) store.setSetting(JOINS, JSON.stringify(this.joins));
    // The calendar never outlives its store (task 123): closing the store stops the poll first, whoever owns them
    // and in whatever order they are closed; a poll that found the database closed threw from its timer.
    this.offStoreClose = store.onClose(() => this.close());
    this.poll();
    // Other writers of the same store (Boni's pages, the agent, the import) reach the devices within a second.
    this.timer = setInterval(() => this.poll(), opts.pollMs ?? 1000);
    this.timer.unref?.();
    if (this.writable) {
      this.daily = setInterval(() => this.scheduleTopUp(), 6 * 3_600_000);
      this.daily.unref?.();
    }
  }

  // ------------------------------------------------------------ rows

  /** `fieldsOf` as worked out (it is asked for every row): a collection and a calendar read are never changed in place. */
  private shown = new WeakMap<TypeDef, WeakMap<Placed, { prop: string; field: FieldDef }[]>>();
  /** The fields a calendar shows of a record of `type` (her own collection's: a branch's daughters differ). */
  private fieldsOf(p: Placed, type = p.type): { prop: string; field: FieldDef }[] {
    const schema = this.store.schema();
    const def = schema.types[type];
    if (!def) return [];
    const known = this.shown.get(def)?.get(p);
    if (known) return known;
    const fields = fieldsRead(schema, { type });
    const shown = shownFields(p.def.columns, fields);
    const out = fields.map((f) => ({
      prop: p.def.columns.find((c) => shown.get(c.id) === f)?.id ?? propOf(p.def.columns, f),
      field: f,
    }));
    this.shown.set(def, (this.shown.get(def) ?? new WeakMap()).set(p, out));
    return out;
  }

  /** The entity of `type` that `[[name]]` (or a plain name) names: by its title (any case). */
  private linked(type: string, link: string): string | null {
    const name = (/^\[\[([^\]|#]+)/.exec(link.trim())?.[1] ?? link).trim().split("/").pop();
    if (!name) return null;
    const tf = this.store.schema().types[type]?.titleField;
    const want = plainTitle(name);
    const [one, ...more] = this.store
      .list(type, { body: false })
      .filter((s) => tf && plainTitle(String(s.entity.values[tf] ?? "")) === want);
    return one && !more.length ? one.entity.id : null;
  }

  /** Titles of the records relations point to, once per poll (3,000 rows asked for the same areas again and again). */
  private titles = new Map<string, string>();
  private titleOf(id: string): string {
    const hit = this.titles.get(id);
    if (hit !== undefined) return hit;
    const e = this.store.get(id);
    const tf = e ? this.store.schema().types[e.entity.type]?.titleField : undefined;
    const title = e && tf ? String(e.entity.values[tf] ?? "") : "";
    this.titles.set(id, title);
    return title;
  }

  private toProp(f: FieldDef, v: unknown): PropValue {
    if (v === null || v === undefined) return null;
    switch (f.type) {
      case "select":
        return f.options?.find((o) => o.id === v)?.name ?? String(v);
      case "multiselect":
        return (Array.isArray(v) ? v : [v]).map(
          (x) => f.options?.find((o) => o.id === x)?.name ?? String(x),
        );
      case "relation": {
        // By the title it points to, as Boni shows it (decided 2026-11-02: the same datum looked different in the
        // two apps); the apps write a title back, with or without the vault's brackets (`linked`).
        const ids = Array.isArray(v) ? v : [v];
        const titles = ids.map((id) => this.titleOf(String(id)) || String(id));
        return f.relation?.many ? titles : (titles[0] ?? null);
      }
      case "money":
        return typeof v === "object" && v && "amount" in v
          ? Number((v as { amount: number }).amount)
          : null;
      default:
        return v as PropValue;
    }
  }

  /** The box of each collection whose records are all tasks (`onlyTasks`); null, of any other. For one reading of them. */
  private boxes = new WeakMap<readonly Placed[], Map<string, string | null>>();
  private boxOf(type: string): string | null {
    const known = this.boxes.get(this.placed) ?? new Map<string, string | null>();
    this.boxes.set(this.placed, known);
    let box = known.get(type);
    if (box === undefined) {
      box = (onlyTasks(this.store, type) && taskDoneField(this.store, type)?.id) || null;
      known.set(type, box);
    }
    return box;
  }

  /**
   * A row as a device sent it, that says nothing of a box nobody has touched: the copy it was made on is from before that
   * box was read as not done (`rowOf`). It is no word on it, so the record stays a task; one made an event says `null`.
   */
  private untouched(p: Placed, eid: string, row: Row): Row {
    const e = this.store.get(eid, { body: false })?.entity;
    const box = e && this.boxOf(e.type);
    const prop = box && this.fieldsOf(p, e.type).find((x) => x.field.id === box)?.prop;
    if (!prop || prop in row.values || (e.values[box] ?? null) !== null) return row;
    return { ...row, values: { ...row.values, [prop]: false } };
  }

  private rowOf(e: Entity, p: Placed): Row {
    const values: Record<string, PropValue> = {};
    const box = this.boxOf(e.type);
    for (const { prop, field } of this.fieldsOf(p, e.type)) {
      // One never touched, where all is something to do, is read as not done (D-140); nothing is written for it.
      const v = this.toProp(field, e.values[field.id]) ?? (field.id === box ? false : null);
      if (v !== null) values[prop] = v;
    }
    return {
      id: e.id,
      collectionId: p.def.id,
      values,
      ...(e.body ? { body: e.body } : {}),
      created: e.created,
      updated: e.updated,
    };
  }

  /**
   * Whether a row is the one there was, but for the words of options Boni renamed or removed. An old word that names
   * another option now is a change: what a device means by it is not what it says.
   */
  private unchanged(p: Placed, type: string, was: Row | undefined, now: Row): boolean {
    if (!was || same(was, now)) return !!was;
    const values = { ...was.values };
    for (const { prop, field } of this.fieldsOf(p, type)) {
      if (!isChoice(field.type) || same(values[prop], now.values[prop])) continue;
      const kept = sorted(now.values[prop]);
      const old = sorted(values[prop]).filter((w) => !kept.includes(w));
      if (old.length === 0 || field.options?.some((o) => old.includes(o.name))) return false;
      if (now.values[prop] === undefined) delete values[prop];
      else values[prop] = now.values[prop];
    }
    // Its `updated` too: a value changed in the record itself is a change.
    return same({ ...was, values }, now);
  }

  /** The calendar a record is in (the first that takes it), or none. */
  private placedOf(e: { type: string; values: Record<string, unknown> }) {
    const schema = this.store.schema();
    return this.placed.find((p) => inCalendar(schema, p, e));
  }

  decides(event: string, columns: readonly string[]): Decides {
    const e = this.store.get(event, { body: false })?.entity;
    const p = e && this.placedOf(e);
    if (!p) return { fields: [], like: () => [] };
    const all = this.fieldsOf(p, e.type);
    const shown = all.flatMap((x) => (columns.includes(x.prop) ? x.field.id : []));
    const picks = p.where ? [p.where, ...(p.where.also ?? [])].map((w) => w.field) : [];
    const by = p.def.mapping.series?.id ?? "";
    const mine = this.rows.get(event)?.values;
    const like = (field: string) => {
      const prop = all.find((x) => x.field.id === field)?.prop ?? "";
      if (!isSet(mine?.[by])) return [];
      return [...this.rows.values()]
        .filter(
          (r) =>
            r.id !== event &&
            r.collectionId === p.def.id &&
            r.values[by] === mine?.[by] &&
            same(r.values[prop], mine?.[prop]),
        )
        .sort((a, b) => a.created - b.created)
        .map((r) => r.id);
    };
    return { fields: [...new Set([...shown, ...picks])], like };
  }

  /** The records a calendar takes, each once (the first calendar that takes it wins). */
  private entitiesOf(p: Placed, taken: Set<string>): Entity[] {
    const schema = this.store.schema();
    const types = p.where
      ? branch(schema, p.type).filter((t) => !schema.types[t]?.archived)
      : [p.type];
    const out: Entity[] = [];
    for (const t of types)
      for (const e of this.store.entities(t))
        if (!taken.has(e.id) && inCalendar(schema, p, e)) {
          taken.add(e.id);
          out.push(e);
        }
    return out;
  }

  changed(): number {
    this.poll();
    return this.version;
  }

  retell(): void {
    this.poll();
    const from = this.version;
    this.version = this.nextVersion(false, this.seenStore);
    const c = { version: this.version, full: true, upserts: [], removes: [] };
    this.log.push({ from, ...c });
    if (this.log.length > KEEP) this.log.shift();
    for (const l of this.listeners) l(c);
  }

  /** Reads what changed in the store since the last look; a new version when anything did. */
  private poll(): void {
    timed("calendar poll", 250, () => this.pollNow());
  }

  private pollNow(): void {
    const storeVersion = this.store.version();
    const placed = calendarDefs(this.store);
    // The same definitions as last time (calendarDefs answers from memory): nothing to compare.
    const defsKey =
      placed === this.placed && this.seenStore >= 0 ? this.defsKey : JSON.stringify(placed);
    if (this.writable && placed !== this.placed) bindFields(this.store);
    this.titles.clear();
    const first = this.seenStore < 0;
    const redefined = !first && defsKey !== this.defsKey;
    const ghostKey = this.store.journal.pendingKey();
    const ghostsChanged = ghostKey !== this.ghostKey;
    if (!first && !redefined && storeVersion === this.seenStore && !ghostsChanged) return;
    const ch = first || redefined ? null : this.store.changesSince(this.seenStore);
    // A schema change (a field renamed, an option added, a column a new event brought) can change every row: read
    // them all again, and tell the devices the ones that did (task 209: it was read as a first look, which tells
    // nobody, and an event that added a column stayed out of the account's other tabs until the next change).
    const reread = !ch || ch.schemaChanged;
    const old = this.rows;
    const was = new Map(this.placed.map((p) => [p.def.id, p.def.columns]));
    this.placed = placed;
    let upserts: Row[] = [];
    let removes: string[] = [];
    const who = new Map<string, string | null>();
    /**
     * The rows a change of the definitions leaves as they were, in a calendar whose columns are all still there (a
     * property added, a name, a colour, a list's options), or a change of the schema that only renames their options
     * or takes them out: what a device has waiting for them is no conflict.
     */
    const asBefore = new Set<string>();
    if (reread) {
      const next = new Map<string, Row>();
      this.entityOf.clear();
      this.rowIdOf.clear();
      const taken = new Set<string>();
      for (const p of placed) {
        const calm =
          !redefined ||
          !!was.get(p.def.id)?.every((c) => p.def.columns.some((x) => sameColumn(c, x)));
        for (const e of this.entitiesOf(p, taken)) {
          const row = this.rowOf(e, p);
          if (calm && this.unchanged(p, e.type, this.rows.get(row.id), row)) asBefore.add(row.id);
          next.set(row.id, row);
          this.entityOf.set(row.id, e.id);
          this.rowIdOf.set(e.id, row.id);
        }
      }
      removes = [...this.rows.keys()].filter((id) => !next.has(id));
      upserts = [...next.values()];
      this.rows = next;
      for (const s of ch?.entities ?? [])
        who.set(s.entity.id, this.store.lastChange(s.entity.id)?.device ?? null);
    } else {
      for (const s of ch.entities) {
        const was = this.rowIdOf.get(s.entity.id);
        const p = s.entity.deleted === undefined ? this.placedOf(s.entity) : undefined;
        if (!p || s.entity.deleted !== undefined) {
          if (was) {
            this.rows.delete(was);
            this.entityOf.delete(was);
            this.rowIdOf.delete(s.entity.id);
            removes.push(was);
          }
          continue;
        }
        const row = this.rowOf(s.entity, p);
        if (was && was !== row.id) {
          this.rows.delete(was);
          this.entityOf.delete(was);
          removes.push(was);
        }
        this.rows.set(row.id, row);
        this.entityOf.set(row.id, s.entity.id);
        this.rowIdOf.set(s.entity.id, row.id);
        upserts.push(row);
        who.set(row.id, this.store.lastChange(s.entity.id)?.device ?? null);
      }
    }
    this.seenStore = storeVersion;
    this.defsKey = defsKey;
    if (reread || ghostsChanged) {
      // The pending proposals drawn as rows (only when they changed: the key is one cheap query a second).
      const next = new Map<string, Row>();
      const schema = this.store.schema();
      for (const p of placed) {
        const types = p.where ? branch(schema, p.type) : [p.type];
        for (const type of types)
          for (const g of ghostRows(this.store, type)) {
            const e = { id: g.id, type, values: g.values, created: g.updated, updated: g.updated };
            if (next.has(g.id) || !inCalendar(schema, p, e)) continue;
            next.set(g.id, this.rowOf(e as unknown as Entity, p));
          }
      }
      for (const id of this.ghostIds)
        if (!next.has(id)) {
          this.rows.delete(id);
          if (!removes.includes(id)) removes.push(id);
        }
      for (const [id, row] of next) {
        this.rows.set(id, row);
        upserts.push(row);
      }
      this.ghostIds = new Set(next.keys());
      this.ghostKey = ghostKey;
    }
    if (ch && reread) {
      // Only what came out different: any new field or option in Boni is a schema change, and the devices must not
      // take the whole calendar again for one that is not theirs (A-15).
      upserts = upserts.filter((r) => !same(old.get(r.id), r));
      removes = removes.filter((id) => !this.rows.has(id));
    }
    const changed = first || redefined || upserts.length > 0 || removes.length > 0;
    if (!changed) return;
    // Versions start from the clock: a device that had an earlier run's version takes a new snapshot, never
    // stuck "ahead".
    const from = this.version;
    this.version = this.nextVersion(first, storeVersion);
    if (first) return;
    // New definitions change every row but those; a schema change alone only the ones that came out different.
    for (const r of redefined ? this.rows.values() : upserts)
      if (!asBefore.has(r.id)) {
        this.changedAt.set(r.id, { version: this.version, by: [who.get(r.id) ?? []].flat() });
        if (redefined) this.recastAt.set(r.id, this.version);
      }
    for (const id of removes)
      if (!this.rows.has(id)) this.changedAt.set(id, { version: this.version, by: [] });
    this.log.push({ from, version: this.version, upserts, removes, full: redefined });
    if (this.log.length > KEEP) this.log.shift();
    const c: Changes = redefined
      ? { version: this.version, full: true, upserts: [], removes: [] }
      : { version: this.version, upserts, removes };
    for (const l of this.listeners) l(c);
    if (this.writable) this.scheduleTopUp();
  }

  /**
   * The version of what the store has at operation `seq`: it goes on with the operations, so that a version of an
   * earlier run says how far a device had read then (`seqAt`). A change with no operation (a proposal's row) takes the
   * next one, and versions count from there.
   */
  private nextVersion(first: boolean, seq: number): number {
    if (first) this.anchors = keptList<Anchor>(this.store, VERSIONS);
    const last = this.anchors.at(-1);
    const next = last ? last[0] + Math.max(0, seq - last[1]) : 0;
    if (!first && next > this.version) return next;
    const version = first ? Math.max(Date.now(), next + 1) : this.version + 1;
    if (first) this.started = version;
    this.anchors = [...this.anchors, [version, seq] as const].slice(-VERSIONS_KEPT);
    if (this.writable) this.store.setSetting(VERSIONS, JSON.stringify(this.anchors));
    return version;
  }

  /** The version at which a row's calendar changed what its properties are: an older copy of it means something else. */
  private recastAt = new Map<string, number>();
  private joins: Joins;
  /** A window's copy of a row it wrote beside another's change is still the one of `base`, until it reads `until`. */
  private behind: { id: string; base: number; until: number; by: readonly string[] }[] = [];

  /** The store's last operation in `version`, of an earlier run; null when it is not known. */
  private seqAt(version: number): number | null {
    const i = this.anchors.findLastIndex((a) => a[0] <= version);
    const at = this.anchors[i];
    if (!at) return null;
    return Math.min(at[1] + version - at[0], this.anchors[i + 1]?.[1] ?? Number.POSITIVE_INFINITY);
  }

  /**
   * Whether row `id` was changed after version `base`, and not by one of `who`. This run knows it row by row; of one
   * from before its start, the store's last operation on it says it (task 245: a server that started again took what
   * waited on a device over what another had written meanwhile).
   */
  private changedSince(id: string, base: number, who: readonly string[]): boolean {
    const c = this.changedAt.get(id);
    if (c) return c.version > base && !c.by.some((w) => who.includes(w));
    const seq = base < this.started ? this.seqAt(base) : null;
    const last = seq === null ? null : this.store.lastChange(this.entityOf.get(id) ?? id);
    if (seq === null || !last || last.seq <= seq) return false;
    const by = keptList<Writer>(this.store, WRITERS).find((w) => w[0] === id && w[1] === last.seq);
    return !by?.[2].some((w) => who.includes(w));
  }

  /** Keeps which windows wrote these rows, in the transaction that writes them (`WRITERS`). */
  private keepWriters(ids: readonly string[], who: readonly string[], since: number): void {
    const fresh = ids.flatMap((id): Writer[] => {
      const last = this.store.lastChange(id);
      return last && last.seq > since ? [[id, last.seq, who]] : [];
    });
    if (!fresh.length) return;
    const now = new Set(fresh.map((w) => w[0]));
    const kept = keptList<Writer>(this.store, WRITERS).filter((w) => !now.has(w[0]));
    this.store.setSetting(WRITERS, JSON.stringify([...kept, ...fresh].slice(-WRITERS_KEPT)));
  }

  async snapshot(): Promise<Snapshot> {
    this.poll();
    const model = defsToModel(
      this.placed.map((p) => p.def),
      // The hours a record keeps are told in the account's zone, wherever the device that shows them is (task 239).
      { readOnly: !this.writable, tz: this.store.zone },
    );
    return {
      ...model,
      rows: [...this.rows.values()],
      version: this.version,
      ignored: [],
      problems: [],
    };
  }

  changes(since: number): Changes {
    this.poll();
    if (since === this.version) return { version: this.version, upserts: [], removes: [] };
    const after = this.log.filter((c) => c.version > since);
    if (
      since > this.version ||
      after.length === 0 ||
      (after[0]?.from ?? 0) > since ||
      after.some((c) => c.full)
    )
      return { version: this.version, full: true, upserts: [], removes: [] };
    const up = new Map<string, Row>();
    const gone = new Set<string>();
    for (const c of after) {
      for (const r of c.upserts) {
        up.set(r.id, r);
        gone.delete(r.id);
      }
      for (const id of c.removes) {
        up.delete(id);
        gone.add(id);
      }
    }
    return { version: this.version, upserts: [...up.values()], removes: [...gone] };
  }

  subscribe(fn: (c: Changes) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ------------------------------------------------------------ writes

  /** A property's value as the field keeps it (options by id; a new option is added to the field). */
  private fromProp(type: string, f: FieldDef, v: PropValue, device: string): unknown {
    if (v === null || v === undefined || v === "") return null;
    const optionId = (name: string) =>
      optionIn(this.store, type, f, name, () => this.labelFor(type, f, device), {
        actor: "user",
        device,
      });
    switch (f.type) {
      case "select": {
        // A link (the area its collection gives new rows) is the option of its name, never a new one of its own.
        const link = LINK.exec(String(v))?.[1];
        if (link === undefined) return optionId(String(v));
        return theCalled(f.options ?? [], link, (o) => ({ name: o.name }))?.id;
      }
      case "multiselect":
        return (Array.isArray(v) ? v : [v]).map((x) => optionId(String(x)));
      case "checkbox":
        return v === true || v === "true";
      case "number":
      case "duration":
        return typeof v === "number" ? v : Number(v);
      case "relation": {
        // The calendar does not edit links, but a new row (its collection's `newNote.properties`, the area) and a
        // moved one carry them: `[[name]]` is the target's entity by its title or its note's name. A link to
        // nothing is left as it was.
        const target = f.relation?.target;
        if (!target) return undefined;
        const ids = (Array.isArray(v) ? v : [v]).map((x) => this.linked(target, String(x)));
        if (ids.some((x) => x === null)) return undefined;
        return f.relation?.many ? ids : ids[0];
      }
      case "money":
        return { amount: Number(v), currency: "EUR" };
      case "text":
      case "longtext":
      case "url":
      case "email":
        return Array.isArray(v) ? v.join(", ") : String(v);
      default:
        return v;
    }
  }

  private labelFor(type: string, f: FieldDef | null, device: string) {
    const def = this.store.schema().types[type] as TypeDef;
    return label(
      "user",
      f?.sensitivity ?? def.sensitivity,
      [{ kind: "user-edit", id: device }],
      Boolean(def.thirdParty),
    );
  }

  /** Whether a field can keep a device's value (a list keeps any: `chosen` and `fromProp`). */
  private takes(type: string, f: FieldDef, v: PropValue, device: string): boolean {
    if (isChoice(f.type)) return true;
    if (f.type === "checkbox" && isSet(v) && !/^(true|false)$/.test(String(v))) return false;
    const value = this.fromProp(type, f, v, device);
    return value === undefined || checkValue(f, value).ok;
  }

  /** The option of a list Boni renamed or took out since, by the name it had (read in the schema's log). */
  private formerly(type: string, f: FieldDef, name: string): string | undefined {
    for (const row of this.store.log({ target: f.from ?? type }).reverse()) {
      const op = (row.before as { op?: SchemaOp } | null)?.op;
      if (!op || !("options" in op) || op.field !== f.id) continue;
      const o = op.options?.find((x) => x.name === name);
      if (o) return o.id;
    }
    return undefined;
  }

  /**
   * What a device chose in a list, by the options' words (undefined: nothing to write). An option Boni renamed since
   * is the same option, never its old name again. One it took out leaves what the record had, in a property that
   * shows Boni's list; an older definition's own list still offers it. An option's id nobody can name is never written.
   * `lost`: something chosen is not written.
   */
  private chosen(
    type: string,
    f: FieldDef,
    col: Column | undefined,
    v: PropValue,
    was: PropValue | undefined,
    lost: () => void,
  ): PropValue | undefined {
    if (!isSet(v) || (!isChoice(col?.type) && !isChoice(f.type))) return v;
    const had = sorted(was);
    const out = new Set<string>();
    const word = (x: string): string | undefined => {
      if (f.options?.some((o) => o.name === x || o.id === x)) return x;
      const said = NEW_OPTION.test(x) ? col?.options?.find((o) => o.id === x)?.label : x;
      if (said === undefined || !isChoice(f.type)) return said;
      if (f.options?.some((o) => o.name === said)) return said;
      const id = this.formerly(type, f, said);
      const now = id && f.options?.find((o) => o.id === id)?.name;
      if (!id || now) return now || said;
      if (!PROPERTY.test(col?.id ?? "") && !had.includes(id)) return said;
      out.add(id);
      return id;
    };
    if (typeof v !== "string" && !Array.isArray(v)) return v;
    const words = [v].flat().map(word);
    if (words.includes(undefined)) {
      lost();
      return undefined;
    }
    const said = words as string[];
    // As the record is, once its options are called as now.
    if (isSet(was) && same(sorted(said), had)) return undefined;
    if (out.size) lost();
    if (typeof v === "string") return out.has(said[0] ?? "") ? undefined : said[0];
    const kept = said.filter((x) => !out.has(x));
    return kept.length || !out.size ? kept : undefined;
  }

  /**
   * What a device means by `prop` in a record of `of`: the field, or the name one would get (`name`), and the column.
   * Its own column's first. One the calendar does not have (`late`) is one taken out of it, which never makes a field;
   * or the name of a field of this collection, also once a property shows it; or another calendar's column (a record
   * moved from there). Null: nothing; an id the app made for a property (`p-…`) that is nobody's names no field.
   */
  private meant(
    p: Placed,
    of: string,
    prop: string,
    v: PropValue,
    device: string,
  ): { name: string; field?: FieldDef; col?: Column | undefined; late?: boolean } | null {
    const shown = this.fieldsOf(p, of);
    const own = p.def.columns.find((c) => c.id === prop);
    const known = shown.find((x) => x.prop === prop)?.field;
    if (known) return { name: known.name, field: known, col: own };
    const fields = shown.map((x) => x.field);
    const gone = own ? undefined : goneColumns(p.raw).find((c) => c.id === prop);
    const plain = !own && !gone && !PROPERTY.test(prop);
    if (plain) {
      const holds = (f: FieldDef) =>
        isChoice(f.type)
          ? [v].flat().every((x) => f.options?.some((o) => o.name === x))
          : this.takes(of, f, v, device);
      const field =
        fields.find((f) => f.name === prop) ??
        fields.find((f) => sameName(f.name, prop) && holds(f));
      if (field) return { name: field.name, field, late: true };
    }
    const col = own ?? gone ?? this.placed.flatMap((x) => x.def.columns).find((c) => c.id === prop);
    if (!col) return plain ? { name: prop } : null;
    const field =
      fields.find((f) => f.name === col.name) ??
      (own ? undefined : fields.find((f) => sameName(f.name, col.name) && sameKind(col, f)));
    if (field && this.takes(of, field, v, device))
      return { name: field.name, field, col, late: true };
    // The field of that name here holds something else: the value keeps the name it came with.
    if (field) return plain ? { name: prop } : null;
    return gone ? null : { name: col.name, col };
  }

  /**
   * Where a device's value of `prop` goes in a record of `of` (`meant`). A field is made (from its column, or the
   * value's shape) when there is none yet: in the calendar's own collection, so every daughter of a branch gets it
   * too. Null: nowhere, and only this value is left out of the write.
   */
  private fieldFor(
    p: Placed,
    of: string,
    prop: string,
    v: PropValue,
    device: string,
  ): { field: FieldDef; col?: Column | undefined; late?: boolean } | null {
    const to = this.meant(p, of, prop, v, device);
    if (!to) return null;
    const { name, col, field: known } = to;
    if (known) return { ...to, field: known };
    const words = (col?.options ?? []).map((o) => ({
      ...o,
      name: NEW_OPTION.test(o.id) ? o.label : o.id,
    }));
    const type: FieldType =
      col &&
      (["text", "number", "checkbox", "date", "time", "dates", "url"].includes(col.type) ||
        (isChoice(col.type) && words.length))
        ? (col.type as FieldType)
        : typeof v === "boolean"
          ? "checkbox"
          : typeof v === "number"
            ? "number"
            : isDay(v)
              ? "date"
              : typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
                ? "time"
                : "text";
    // `[[x]]` naming a note Boni has (an area): a link to that collection.
    const target =
      type === "text" && typeof v === "string" && /^\[\[[^\]]+\]\]$/.test(v.trim())
        ? Object.values(this.store.schema().types).find(
            (t) => !t.system && !t.archived && this.linked(t.id, v) !== null,
          )
        : undefined;
    const { types } = this.store.schema();
    // Never the id or the key of a field of its mothers or its daughters: hers would become this one.
    const taken = new Set(
      [...ancestors({ types }, p.type), ...branch({ types }, p.type)].flatMap((t) =>
        (types[t]?.fields ?? []).flatMap((f) => [f.id, f.key]),
      ),
    );
    const idOf = (k: string) => `f_${k.replace(/-/g, "_")}`.slice(0, 64);
    const base = keyOf(name);
    let key = base;
    for (let n = 2; taken.has(key) || taken.has(idOf(key)); n++) key = `${base}-${n}`;
    const field: FieldDef = {
      id: idOf(key),
      key,
      name,
      type: target ? "relation" : type,
      ...(target ? { relation: { target: target.id, many: false } } : {}),
      // A list starts with its options, each with its colour, as the property has them.
      ...(isChoice(type)
        ? {
            options: words.map((o, i) => ({
              id: `o_${keyOf(o.name).replace(/-/g, "_")}_${i}`,
              name: o.name,
              color: o.color,
              label: this.labelFor(p.type, null, device),
            })),
          }
        : {}),
      label: this.labelFor(p.type, null, device),
    };
    // Refused when a daughter has a field of that name, or the collection inherits one it does not show (archived ones
    // count): only this value is left out. A new field with the daughter's own id would not be refused: the store
    // makes hers this one, its type and options included (what happened before task 210).
    const op = { op: "add_field", type: p.type, field } as const;
    const schema = this.store.schema();
    const others = branch(schema, p.type).flatMap((t) =>
      (schema.types[t]?.fields ?? []).filter((f) => (f.from ?? t) !== p.type),
    );
    if (others.some((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase())) return null;
    if (!applySchemaOp(schema, op).ok) return null;
    this.store.applySchema(op, { actor: "user", device });
    return { field, col };
  }

  /**
   * A new or moved row's values with its calendar's defaults (`filled`), less each default whose field the row has a
   * value for by another name: a default is called by the field's name, and a property by its column's id.
   */
  private withDefaults(
    p: Placed,
    values: Record<string, PropValue>,
    filled: Record<string, PropValue>,
    device: string,
  ): Record<string, PropValue> {
    const type = this.homeOf(p, filled);
    const target = (prop: string) => {
      const to = this.meant(p, type, prop, filled[prop] ?? null, device);
      return to ? (to.field?.id ?? to.name.toLowerCase()) : undefined;
    };
    const props = Object.keys(filled).filter((k) => isSet(filled[k]));
    const added = props.filter((k) => !same(filled[k], values[k]));
    if (added.length === 0) return filled;
    const own = new Set(props.filter((k) => !added.includes(k)).map(target));
    const out = { ...filled };
    for (const k of added) {
      const to = target(k);
      if (to !== undefined && own.has(to)) delete out[k];
    }
    return out;
  }

  private writesFor(
    p: Placed,
    type: string,
    before: Row | null,
    after: Row,
    device: string,
    /** Told each property whose value is not written, none of its fields being able to keep it. */
    leave: (prop: string) => void,
  ): Writes {
    const writes: Writes = {};
    const props = new Set([...Object.keys(after.values), ...Object.keys(before?.values ?? {})]);
    for (const prop of props) {
      const next = after.values[prop] ?? null;
      if (before && same(before.values[prop], next)) continue;
      if (next === null && !this.fieldsOf(p, type).some((x) => x.prop === prop)) continue;
      // A device edits only the calendar's columns: a property it lacks that is none of them (the area its
      // collection gives new rows, a project set in Boni) is one it never got back yet (its draft, sent again before
      // the server's copy arrived), never one it cleared.
      if (before && next === null && !p.def.columns.some((c) => c.id === prop)) continue;
      const to = this.fieldFor(p, type, prop, next, device);
      if (!to) {
        leave(prop);
        continue;
      }
      const f = to.field;
      // The same field by its older name, in a row written before a property showed it: never emptied by the new one.
      if (next === null && writes[f.id]) continue;
      // The value that came by the column's own id is the one that counts.
      const shown = to.late && this.fieldsOf(p, type).find((x) => x.field.id === f.id)?.prop;
      if (shown && isSet(after.values[shown])) continue;
      const said = this.chosen(type, f, to.col, next, before?.values[shown || prop], () =>
        leave(prop),
      );
      if (said === undefined) continue;
      // What the field cannot keep (an address with no http) is left out alone: the rest of the write is kept. Not a
      // text over its limit: the store refuses it and the device says so, never a text gone without a word (task 209).
      const long = f.type === "text" && typeof said === "string" && said.length > MAX_TEXT;
      if (!long && !this.takes(type, f, said, device)) {
        leave(prop);
        continue;
      }
      const value = this.fromProp(type, f, said, device);
      if (value === undefined) continue;
      writes[f.id] = { value, label: this.labelFor(type, f, device) };
    }
    if (!before || (before.body ?? "") !== (after.body ?? ""))
      writes[BODY] = { value: after.body || null, label: this.labelFor(type, null, device) };
    return writes;
  }

  /**
   * A row whose whole days go in a «Fecha y hora» field, which keeps no day alone: from the first one's 0:00 to the
   * 0:00 after the last. The device sends days, and refused there the event would lose them and leave the calendar.
   */
  private wholeDays(p: Placed, row: Row): Row {
    const w = p.def.mapping.when;
    if (w.kind !== "range") return row;
    const values = { ...row.values };
    const fields = this.fieldsOf(p, p.type);
    for (const [prop, more] of [
      [w.start, 0],
      [w.end, 1],
    ] as const) {
      const v = prop ? values[prop] : null;
      const day = typeof v === "string" && v.trim().length === 10 ? isoToDay(v) : null;
      if (!prop || day === null) continue;
      if (fields.find((x) => x.prop === prop)?.field.type !== "datetime") continue;
      values[prop] = formatInstant(fromLocal(day + more, 0, this.store.zone));
    }
    return { ...row, values };
  }

  /** Whether a row is a task: its calendar's task column holds a value (done or not). */
  private isTask(p: Placed, values: Row["values"]): boolean {
    const col = p.def.mapping.task?.column;
    return !!col && values[col] !== undefined && values[col] !== null;
  }

  /** The collection a row of calendar `p` belongs in: with `make`, its tasks' or its events'; else the calendar's. */
  private homeOf(p: Placed, values: Row["values"]): string {
    if (!p.make) return p.type;
    return this.isTask(p, values) ? (p.make.task ?? p.make.event) : p.make.event;
  }

  /** The field value that puts a record in calendar `p` (its `where`), when it does not hold it yet. */
  private whereWrite(p: Placed, type: string, eid: string | null, writes: Writes, device: string) {
    if (!p.where) return;
    const cur = eid ? this.store.get(eid)?.entity : undefined;
    for (const w of [p.where, ...(p.where.also ?? [])]) {
      // A «Sin …» calendar (an empty value) writes nothing: the record just has no value there.
      if (!w.value || (cur && matches(cur, w))) continue;
      const f = this.store.schema().types[type]?.fields.find((x) => x.id === w.field);
      if (!f) continue;
      const value = f.type === "relation" && f.relation?.many ? [w.value] : w.value;
      writes[f.id] = { value, label: this.labelFor(type, f, device) };
    }
  }

  /**
   * A device's changes, made on version `base`. `who` made them, what tells it from the others: the window, or each of
   * those whose changes go together (two tabs are two, task 245). `device` is only its name in the log, and every
   * browser has the same one. `over`: the windows whose changes these were made on top of (task 246): what those wrote
   * is no conflict, and the record is not theirs from then on, so one of them that comes back does not write over it.
   * `reads`: the repetitions the device's app understands; one it does not is kept as it was (olderApps.ts, D-107).
   */
  async apply(
    base: number,
    changes: readonly RowChange[],
    who: string | readonly string[],
    device = [who].flat()[0] ?? "",
    over: readonly string[] = [],
    reads = RULES_READ,
  ): Promise<ApplyResult> {
    const makers = [who].flat();
    const seen = [...makers, ...over];
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    this.poll();
    const aliases: Record<string, string> = {};
    // A row the device knows by an older id is the same record: the temporary id of one it made and sent again
    // before it heard back.
    const known = (id: string): string => {
      if (this.rows.has(id) || isProposalId(id)) return id;
      const made = this.madeFrom.get(id);
      const hit = made && this.rows.has(made) ? made : undefined;
      if (!hit) return id;
      aliases[id] = hit;
      return hit;
    };
    const idOf = (c: RowChange) => known(c.op === "upsert" ? c.row.id : c.id);
    // One change per record, the last of the batch: a row made, titled and moved before the server answered comes
    // as several changes of one id, and out of one calendar and into another (the app sends the removal first) is
    // one move, never a removal (2026-11-04: an event made and moved to another calendar went to the trash, and
    // one moved before the server answered was made twice).
    const last = new Map<string, RowChange>();
    for (const c of changes) last.set(idOf(c), c);
    // A removal of what is already gone (another tab or device of the account sent it first, task 209) asks for what
    // is already true: it is taken and does nothing, never a conflict that would refuse the rest of the request.
    const gone = (c: RowChange): boolean => {
      if (c.op !== "remove") return false;
      const id = idOf(c);
      if (this.rows.has(id) || isProposalId(id)) return false;
      const e = this.store.get(id)?.entity;
      return !e || e.deleted !== undefined;
    };
    const sent = [...last.values()].filter((c) => !gone(c));
    const batch = reads < RULES_READ ? keepRules(sent, reads, this.rulesKept(idOf, base)) : sent;
    // The version its copy of a row is of: one it changed again before it read what its last change was joined with
    // still lacks that, whatever version it had by then.
    const baseOf = (id: string) =>
      Math.min(
        base,
        ...this.behind
          .filter((x) => x.id === id && base < x.until && x.by.some((w) => seen.includes(w)))
          .map((x) => x.base),
      );
    // A record another changed since: this device's own fields go in beside theirs (DT-15), or it is a conflict.
    const late = new Set(batch.map(idOf).filter((id) => this.changedSince(id, baseOf(id), seen)));
    const conflict = batch.filter(
      (c) =>
        late.has(idOf(c)) &&
        ((this.recastAt.get(idOf(c)) ?? 0) > baseOf(idOf(c)) ||
          !this.joinable(c, idOf(c), this.seqAt(baseOf(idOf(c))))),
    );
    if (conflict.length > 0) return { ok: false, conflict: conflict.map(idOf) };
    // All of the request or none of it: a value the store refuses (a title over its limit) takes back what was
    // written before it, and the device is told why (a client error, never a server failure).
    let touched: string[];
    const left: LeftOut[] = [];
    let made = this.madeFrom;
    let joins = this.joins;
    try {
      touched = this.store.batch(() => {
        const since = this.store.version();
        this.dropToppedUp(batch, idOf, base);
        const unjoined: string[] = [];
        const agreed: Joins["agreed"] = [];
        for (const c of batch) {
          const id = idOf(c);
          if (!late.has(id)) continue;
          const alike = this.join(c, id, this.seqAt(baseOf(id)) ?? 0, seen, device, left);
          if (alike) agreed.push(...alike.map((x) => ({ ...x, id, by: makers })));
          else unjoined.push(id);
        }
        if (unjoined.length) throw new Unjoined(JSON.stringify(unjoined));
        const rest = batch.filter((c) => !late.has(idOf(c)));
        const written = this.write(rest, idOf, aliases, device, left);
        made = this.keepMade(aliases);
        this.keepWriters(written, makers, since);
        const upto = this.store.version();
        const notes = batch.flatMap((c) => {
          const mark = c.op === "upsert" && late.has(idOf(c)) ? textMark(c.row.body ?? "") : "";
          return [{ id: idOf(c), mark, seq: upto, by: makers }];
        });
        const wrote = upto > since ? [{ from: since, to: upto, by: makers }] : [];
        joins = this.keepJoins(wrote, agreed, notes);
        return written;
      });
    } catch (e) {
      if (e instanceof Unjoined) return { ok: false, conflict: JSON.parse(e.message) as string[] };
      if (e instanceof StoreError && e.code === "invalid") return { ok: false, invalid: e.message };
      throw e;
    }
    this.madeFrom = made;
    this.joins = joins;
    const lacks = [...late].map((id) => ({ id, base: baseOf(id), by: makers }));
    const before = this.version;
    this.poll();
    const again = (x: { id: string; by: readonly string[] }) =>
      lacks.some((l) => l.id === x.id && l.by.join() === x.by.join());
    this.behind = [
      ...this.behind.filter((x) => !again(x)),
      ...lacks.map((x) => ({ ...x, until: this.version })),
    ].slice(-WRITERS_KEPT);
    // What this device just wrote is not a conflict for its next write: these rows, and any that its change changed.
    // One it wrote beside another's change stays that one's too: until the device has read it, its copy lacks it.
    for (const [id, c] of this.changedAt)
      if (late.has(id)) c.by = [];
      else if (c.version > before) c.by = makers;
      else if (touched.includes(id)) c.by = [...new Set([...c.by, ...makers])];
    return { ok: true, version: this.version, aliases, ...(left.length ? { left } : {}) };
  }

  /** Keeps what a request wrote and agreed with (`Joins`), in its transaction. */
  private keepJoins(wrote: Joins["wrote"], agreed: Joins["agreed"], sent: Joins["notes"]): Joins {
    const was = this.joins;
    if (!wrote.length && !agreed.length) return was;
    const before = was.notes.filter(
      (x) => !sent.some((n) => n.id === x.id && n.by.some((w) => x.by.includes(w))),
    );
    const all = [...was.wrote, ...wrote];
    const kept = all.slice(-WRITERS_KEPT);
    const joins = {
      from: all[all.length - kept.length - 1]?.to ?? was.from,
      wrote: kept,
      agreed: [...was.agreed, ...agreed].slice(-WRITERS_KEPT),
      notes: [...before, ...sent.filter((n) => n.mark)].slice(-WRITERS_KEPT),
    };
    this.store.setSetting(JOINS, JSON.stringify(joins));
    return joins;
  }

  /** Whether a change over a record that another changed since may be joined with theirs: it stays where it was. */
  private joinable(c: RowChange, id: string, seq: number | null): boolean {
    if (c.op !== "upsert" || seq === null) return false;
    const eid = this.entityOf.get(id);
    const now = this.rows.get(id);
    const p = this.placed.find((x) => x.def.id === c.row.collectionId);
    if (!eid || !p || now?.collectionId !== c.row.collectionId) return false;
    return !p.make || this.homeOf(p, c.row.values) === this.store.get(eid)?.entity.type;
  }

  /**
   * Writes what a device changed of a record as it was at operation `seq`, the one it had, beside what others wrote in
   * it since (docs/datos.md DT-15, DT-16). Over a field an automation or an assistant wrote, the device's stays and
   * the other waits in the Bandeja. False, a conflict: another of the person's windows wrote the same field, or two
   * wrote parts of when it is, which only make sense together. Else the fields it wrote as another had already.
   */
  private join(
    c: RowChange,
    id: string,
    seq: number,
    seen: readonly string[],
    device: string,
    left: LeftOut[],
  ): { field: string; seq: number }[] | null {
    const eid = this.entityOf.get(id);
    const e = eid ? this.store.get(eid)?.entity : undefined;
    const p = c.op === "upsert" && this.placed.find((x) => x.def.id === c.row.collectionId);
    if (c.op !== "upsert" || !eid || !e || !p) return null;
    const his = (by: readonly string[]) => by.some((x) => seen.includes(x));
    const { from: known, wrote, agreed, notes } = this.joins;
    const own = (w: { seq: number }, f: string) =>
      wrote.some((r) => w.seq > r.from && w.seq <= r.to && his(r.by)) ||
      agreed.some((a) => a.id === id && a.field === f && w.seq <= a.seq && his(a.by));
    const held = this.store.heldAt(eid, seq);
    // What others wrote over what this window had: what was read, or what it wrote there itself since.
    const over = (f: string) => {
      const l = held[f] ?? [];
      const at = l.findIndex((w) => own(w.by, f));
      return at < 0 ? l : l.slice(0, at);
    };
    const others = Object.keys(held).filter((f) => over(f).length);
    // Written by his devices, by which window is not known any more: it may be this one's own.
    if (others.some((f) => over(f).some((w) => w.by.person && w.by.seq <= known))) return null;
    // Another window of his wrote it, also under what an automation wrote after.
    const another = (f: string) => over(f).some((w) => w.by.person);
    const row = this.untouched(p, eid, this.wholeDays(p, c.row));
    const dropped = new Set<string>();
    // What the row changes of the record with these fields as they were.
    const from = (was: (f: string) => Value) => {
      const values = { ...e.values };
      let body = e.body;
      for (const f of others)
        if (f === BODY) body = (was(f) as string | null) ?? undefined;
        else values[f] = was(f);
      const { body: _, ...rest } = e;
      const had = this.rowOf({ ...rest, values, ...(body ? { body } : {}) }, p);
      return this.writesFor(p, e.type, had, { ...row, id }, device, (prop) => dropped.add(prop));
    };
    // Over what this window wrote last: who wrote there after had that before him, and it is not said again.
    const writes = from((f) => over(f).at(-1)?.was ?? null);
    const said = from((f) => held[f]?.at(-1)?.was ?? null);
    const note = notes.findLast((x) => x.id === id && seq < x.seq && his(x.by));
    if (note && note.mark === textMark(c.row.body ?? "")) {
      delete writes[BODY];
      delete said[BODY];
    }
    for (const prop of dropped) if (isSet(c.row.values[prop])) left.push({ id: c.row.id, prop });
    const now = (f: string) => (f === BODY ? e.body : e.values[f]) ?? null;
    const w = p.def.mapping.when;
    const parts = new Set(
      this.fieldsOf(p, e.type)
        .filter((x) => Object.values(w).includes(x.prop))
        .map((x) => x.field.id),
    );
    const mine = Object.keys(writes);
    if (mine.some((f) => parts.has(f)) && others.some((f) => parts.has(f) && !writes[f]))
      return null;
    if (others.some((f) => another(f) && said[f] && !same(said[f]?.value ?? null, now(f))))
      return null;
    if (others.some((f) => another(f) && writes[f] && !same(writes[f]?.value ?? null, now(f))))
      return null;
    if (!mine.length) return [];
    const alike = others.flatMap((field) => {
      const w = writes[field];
      const seq = held[field]?.[0]?.by.seq;
      return w && seq !== undefined && same(w.value ?? null, now(field)) ? [{ field, seq }] : [];
    });
    const meta = { actor: "user" as const, device };
    try {
      const done = this.store.merge(eid, writes, meta, { seq }, { own });
      offerClashes(this.store, eid, done.clashes, meta);
      return alike;
    } catch (err) {
      if (err instanceof StoreError && err.code === "conflict") return null;
      throw err;
    }
  }

  /**
   * The server gave a series its next events (`topUpSeries`) after the copy a device changed. A change that takes out the
   * last event the device knew, gives it another rule, or reaches it with others of its series, was meant for them too:
   * they go, to be made again from the series as the change leaves it, if it goes on. A series deleted without a
   * connection went on from the one the device never saw (task 254). One the user wrote in stays.
   */
  private dropToppedUp(
    batch: readonly RowChange[],
    idOf: (c: RowChange) => string,
    base: number,
  ): void {
    const mapped = (row: Row | undefined) =>
      this.placed.find((p) => p.def.id === row?.collectionId)?.def.mapping;
    const ruleOf = (row: Row | undefined) => row?.values[mapped(row)?.series?.rule ?? ""] ?? null;
    const place = (id: string): { sid: string; day: string } | null => {
      const row = this.rows.get(id);
      const m = mapped(row);
      const sid = m?.series && row?.values[m.series.id];
      const w = m?.when;
      const day = w && row?.values[w.kind === "split" ? w.date : w.start];
      return sid ? { sid: String(sid), day: String(day ?? "") } : null;
    };
    const changed = new Map(batch.map((c) => [idOf(c), c]));
    const touched = new Set([...changed.keys()].flatMap((id) => place(id)?.sid ?? []));
    if (!touched.size) return;
    type Entry = { id: string; day: string };
    const series = new Map<string, { known: Entry[]; more: Entry[] }>();
    for (const id of this.rows.keys()) {
      const at = place(id);
      if (!at || !touched.has(at.sid)) continue;
      const s = series.get(at.sid) ?? { known: [], more: [] };
      s[this.toppedUpSince(id, base) ? "more" : "known"].push({ id, day: at.day });
      series.set(at.sid, s);
    }
    const made = JSON.parse(this.store.setting(SERIES_MADE) ?? "{}") as Record<
      string,
      SeriesMade[string]
    >;
    const byDay = (a: Entry, b: Entry) => (a.day < b.day ? -1 : 1);
    let dropped = false;
    for (const [sid, { known, more }] of series) {
      const last = known.sort(byDay).at(-1);
      const reaches = last && changed.get(last.id);
      if (!more.length || !reaches) continue;
      const alone = known.filter((e) => changed.has(e.id)).length < 2;
      if (
        reaches.op !== "remove" &&
        alone &&
        ruleOf(reaches.row) === ruleOf(this.rows.get(last.id))
      )
        continue;
      for (const { id } of more) {
        const eid = this.entityOf.get(id);
        if (eid && !changed.has(id)) this.store.remove(eid, { actor: "user", device: TOPS_UP });
      }
      // Made up to the day before them, by where the ones that stay were: one deleted before them is not made again.
      const was = made[sid];
      const first = isoToDay((more.sort(byDay)[0] as Entry).day.slice(0, 10));
      if (was && first !== null) {
        const at = known.slice(-3).map((e) => [e.id, isoToDay(e.day.slice(0, 10)) ?? 0] as const);
        made[sid] = [first - 1, was[1], Object.fromEntries(at)];
      } else delete made[sid];
      dropped = true;
    }
    if (dropped) this.store.setSetting(SERIES_MADE, JSON.stringify(made));
  }

  /** What `keepRules` reads of the calendar for the changes a device made on version `base`. */
  private rulesKept(idOf: (c: RowChange) => string, base: number): KeptRules {
    return {
      idOf,
      was: (id) => {
        const row = this.rows.get(id);
        const e = row ? undefined : this.store.get(id)?.entity;
        const p = e?.deleted === undefined ? undefined : this.placedOf(e);
        return row ?? (e && p ? this.rowOf(e, p) : null);
      },
      rows: () => [...this.rows.values()].filter((r) => !this.toppedUpSince(r.id, base)),
      mapping: (id) => this.placed.find((p) => p.def.id === id)?.def.mapping,
    };
  }

  /** Whether row `id` is one that a series got from the server after `base`, and nobody has touched. */
  private toppedUpSince(id: string, base: number): boolean {
    const c = this.changedAt.get(id);
    if (c) return c.version > base && c.by.length === 1 && c.by[0] === TOPS_UP;
    const seq = base < this.started ? this.seqAt(base) : null;
    const last = seq === null ? null : this.store.lastChange(this.entityOf.get(id) ?? id);
    return seq !== null && !!last && last.seq > seq && last.device === TOPS_UP;
  }

  /** The devices' ids of the rows made, with the ones of this request, kept in its transaction: the last 1,000. */
  private keepMade(aliases: Readonly<Record<string, string>>): Map<string, string> {
    const fresh = Object.entries(aliases).filter(([id]) => !this.madeFrom.has(id));
    if (!fresh.length) return this.madeFrom;
    const made = new Map([...this.madeFrom, ...fresh].slice(-1000));
    this.store.setSetting(MADE_FROM, JSON.stringify([...made]));
    return made;
  }

  async promote(
    calendarId: string,
    e: Promoted,
    from: Label,
    device: string,
  ): Promise<string | null> {
    const snap = await this.snapshot();
    if (!snap.views.some((v) => v.id === calendarId && !v.readOnly)) return null;
    const model = makeModel(snap.collections, snap.views, { defaultTz: this.store.zone });
    const id = `obs-${randomUUID()}`;
    const row = eventToRow(model, null, {
      id,
      calendarId,
      title: e.title,
      when: { kind: "timed", start: e.start, end: e.end, tz: this.store.zone },
      location: e.location,
      description: "",
      props: {},
      isTask: false,
      done: false,
      created: e.start,
      updated: e.start,
    });
    this.comesFrom.set(id, from);
    try {
      const r = await this.apply(this.version, [{ op: "upsert", row }], `series:${device}`, device);
      return (r.ok && r.aliases[id]) || null;
    } finally {
      this.comesFrom.delete(id);
    }
  }

  /** Writes a request's changes (one per record) to the store; the ids of the rows it touched, and in `left` what not. */
  private write(
    batch: readonly RowChange[],
    idOf: (c: RowChange) => string,
    aliases: Record<string, string>,
    device: string,
    left: LeftOut[],
  ): string[] {
    const meta = { actor: "user" as const, device };
    const touched: string[] = [];
    for (const c of batch) {
      const id = idOf(c);
      // A proposal (`ghost:<id>`) is decided in Boni, never written from a device.
      if (isProposalId(id)) continue;
      if (c.op === "remove") {
        const eid = this.entityOf.get(id);
        if (eid) {
          this.store.remove(eid, meta);
          // The device's own too: its undo, sent after with the version it had, is no conflict with it (task 209).
          touched.push(id);
        }
        continue;
      }
      const p = this.placed.find((x) => x.def.id === c.row.collectionId);
      if (!p) {
        left.push({ id: c.row.id });
        continue;
      }
      // Of what the device sent: a default the calendar gives is nobody's to miss.
      const leave = (prop: string) => {
        if (isSet(c.row.values[prop])) left.push({ id: c.row.id, prop });
      };
      const sent = this.wholeDays(p, c.row);
      let row = id === c.row.id ? sent : { ...sent, id };
      let eid = this.entityOf.get(id);
      let before = eid ? (this.rows.get(id) ?? null) : null;
      const trashed = eid ? undefined : this.store.get(id)?.entity;
      const was = trashed?.deleted === undefined ? undefined : this.placedOf(trashed);
      if (trashed && was) {
        // A removal undone after it was sent: the record itself comes back (its text, its links, its history), never
        // a copy of what the calendar shows of it.
        this.store.restore(id, meta);
        eid = id;
        before = this.rowOf(trashed, was);
      }
      if (eid && before) row = this.untouched(p, eid, row);
      if (eid && before && before.collectionId !== row.collectionId) {
        // Moved to another calendar: the same record (docs/clases.md §2.5: its id and its history stay; what both
        // share stays), in the collection it belongs in there (within one branch it may stay: only its field
        // changes), with that calendar's properties.
        const from = this.placed.find((x) => x.def.id === before.collectionId)?.def;
        const moved = withMovedRowProperties(row.values, from, p.def);
        const values = this.withDefaults(p, row.values, moved, device);
        const home = this.homeOf(p, values);
        if (this.store.get(eid)?.entity.type !== home) this.store.retype(eid, home, meta);
        const writes = this.writesFor(p, home, null, { ...row, values }, device, leave);
        // The record's text goes with it: a move that brings none empties it only where it was the event's description
        // in both calendars.
        const texts = [from, p.def].every((d) => d?.mapping.description === "$body");
        if (!row.body && !texts) delete writes[BODY];
        this.whereWrite(p, home, eid, writes, device);
        if (Object.keys(writes).length) this.store.update(eid, writes, meta);
        touched.push(id);
      } else if (eid && before) {
        // Marked as a task, or no longer one: to the collection of tasks or of events (same record).
        const type = this.store.get(eid)?.entity.type ?? p.type;
        const home = this.homeOf(p, row.values);
        if (p.make && home !== type) this.store.retype(eid, home, meta);
        const writes = this.writesFor(p, p.make ? home : type, before, row, device, leave);
        if (Object.keys(writes).length) this.store.update(eid, writes, meta);
        touched.push(id);
      } else {
        const filled = withNewRowProperties(row.values, p.def);
        const fresh = { ...row, values: this.withDefaults(p, row.values, filled, device) };
        const home = this.homeOf(p, fresh.values);
        const writes = this.writesFor(p, home, null, fresh, device, leave);
        this.whereWrite(p, home, null, writes, device);
        const from = this.comesFrom.get(c.row.id);
        if (from) for (const w of Object.values(writes)) w.label = join(w.label, from);
        const made = this.store.create(home, writes, meta);
        aliases[c.row.id] = made.entity.id;
        touched.push(made.entity.id);
      }
    }
    return touched;
  }

  async setReminders(collectionId: string, edit: ReminderEdit): Promise<"ok" | "conflict"> {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const r = setCalendarReminders(this.store, collectionId, edit);
    if (r !== "ok") return r;
    this.poll();
    return "ok";
  }

  /**
   * The column that links a record of `collectionId`'s calendar to an external calendar's event (task 50): the one
   * its definition maps as `external`, or «Evento externo» added and mapped now. Null for a calendar this store has
   * no definition of.
   */
  async ensureLinkColumn(collectionId: string): Promise<string | null> {
    return this.ensureColumn(collectionId, EVENT_LINK_COLUMN, (mapping, id) =>
      id ? { ...mapping, external: id } : mapping.external,
    );
  }

  /**
   * The column a record of `collectionId`'s calendar says its own time zone in (D-141): the one its definition maps as
   * `when.timezone`, or «Zona horaria» added and mapped now. Null for a calendar this store has no definition of.
   */
  async ensureZoneColumn(collectionId: string): Promise<string | null> {
    return this.ensureColumn(collectionId, EVENT_ZONE_COLUMN, (mapping, id) => {
      const when = { ...((mapping.when as Record<string, unknown>) ?? {}) };
      return id ? { ...mapping, when: { ...when, timezone: id } } : when.timezone;
    });
  }

  /** The column of a calendar for one use: the one `mapped` finds in its mapping, or `column` added and mapped. */
  private ensureColumn(
    collectionId: string,
    column: Column,
    mapped: (mapping: Record<string, unknown>, id?: string) => unknown,
  ): string | null {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const kept = storedCalendarDefs(this.store);
    const p = definitionOf(this.store, kept, collectionId);
    if (!p) return null;
    const raw: Record<string, unknown> = { ...p.raw };
    const mapping = { ...((raw.mapping as Record<string, unknown>) ?? {}) };
    const has = mapped(mapping);
    if (typeof has === "string" && has) return has;
    const columns: Column[] = Array.isArray(raw.columns) ? [...raw.columns] : [];
    const others = this.store.schema().types[p.type]?.fields.filter((f) => f.type !== "text") ?? [];
    const added = columnToAdd(
      columns,
      column,
      others.map((f) => f.name),
    );
    if (!columns.includes(added)) columns.push(added);
    raw.columns = columns;
    raw.mapping = mapped(mapping, added.id);
    if (!parseCollectionDef(raw).ok) return null;
    saveCalendarDefs(
      this.store,
      kept.map((x) => (x === p ? { ...x, raw } : x)),
    );
    this.poll();
    return added.id;
  }

  /**
   * The field a record of `typeId` keeps its link to an external event in (task 51: a proposal accepted with
   * «Enlazar»): its calendar's link column (made if missing, as `ensureLinkColumn`) as a field of the calendar's own
   * collection, made now when the column had none yet. Null when no calendar takes that collection.
   */
  async ensureLinkField(typeId: string, device: string): Promise<FieldDef | null> {
    const schema = this.store.schema();
    const p = this.placed.find(
      (x) => x.type === typeId || (x.where && branch(schema, x.type).includes(typeId)),
    );
    if (!p) return null;
    const col = await this.ensureLinkColumn(p.def.id);
    if (!col) return null;
    this.pollNow();
    const now = this.placed.find((x) => x.def.id === p.def.id) ?? p;
    return this.fieldFor(now, now.type, col, "", device)?.field ?? null;
  }

  async candidates() {
    return candidatesIn(this.store);
  }

  async addCalendar(type: string): Promise<{ id: string } | null> {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const r = addCalendar(this.store, type);
    if (r) this.poll();
    return r;
  }

  async removeCalendar(calendarId: string): Promise<boolean> {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const r = removeCalendar(this.store, calendarId);
    if (r) this.poll();
    return r;
  }

  async setSplit(
    calendarId: string,
    field: string | null,
  ): Promise<"ok" | "no-such-calendar" | "bad-field"> {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const r = setSplit(this.store, calendarId, field);
    if (r === "ok") this.poll();
    return r;
  }

  async setColor(calendarId: string, color: string): Promise<boolean> {
    if (!this.writable) throw new Error("This server does not write (BONI_WRITE)");
    const r = setCalendarColor(this.store, calendarId, color);
    if (r) this.poll();
    return r;
  }

  /** Open-ended series get the events they are missing up to the apps' horizon (never refilling gaps). */
  async topUpSeries(): Promise<number> {
    if (!this.writable) return 0;
    const snap = await this.snapshot();
    const tz = this.store.zone;
    const model = makeModel(snap.collections, snap.views, { defaultTz: tz });
    const events: CalEvent[] = [];
    for (const row of snap.rows) {
      const ev = rowToEvent(model, row);
      if (ev) events.push(ev);
    }
    const now = Date.now();
    const ctx = {
      newId: () => `ev-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      now,
      today: todayIn(tz, now),
    };
    const kept = this.store.setting(SERIES_MADE);
    const more = extendSeries(events, ctx, JSON.parse(kept ?? "{}") as SeriesMade);
    const made = JSON.stringify(seriesMade(events, ctx));
    const keep = () => {
      if (made !== kept && (kept || made !== "{}")) this.store.setSetting(SERIES_MADE, made);
    };
    if (more.length === 0) {
      keep();
      return 0;
    }
    const rows = reconcileRows(model, snap.rows, events, [...events, ...more]);
    const r = await this.apply(this.version, diffRows(snap.rows, rows), TOPS_UP);
    // A value the store refuses is said (and logged by the caller), as when it surfaced as the store's own error.
    if (!r.ok && "invalid" in r) throw new StoreError("invalid", r.invalid);
    if (r.ok) keep();
    return more.length;
  }

  private scheduleTopUp(): void {
    if (!this.writable || this.topUpTimer) return;
    this.topUpTimer = setTimeout(() => {
      this.topUpTimer = null;
      this.topUpSeries().catch((e) => console.warn("series", e instanceof Error ? e.message : e));
    }, 2000);
    this.topUpTimer.unref?.();
  }

  close(): void {
    this.offStoreClose();
    if (this.timer) clearInterval(this.timer);
    if (this.daily) clearInterval(this.daily);
    if (this.topUpTimer) clearTimeout(this.topUpTimer);
    this.listeners.clear();
  }
}
