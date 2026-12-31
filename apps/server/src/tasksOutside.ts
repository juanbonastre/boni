/**
 * The tasks that are in no calendar (D-167), for «Hoy» and what was left undone: those of any collection of the user's with
 * a day and a done box, by the roles of its fields and never by its name, that nobody added to Boni Calendar. They are read
 * as the calendar would read them, and the calendar itself knows nothing of them: its week does not fill up.
 */
import {
  type CollectionDef,
  type CollectionSnapshot,
  defsToModel,
  type PropValue,
  parseCollectionDef,
  type Row,
} from "@boni/calendar";
import { ancestors, type Entity, type FieldDef, newId, rolesOf } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  CALENDAR_DEFS,
  calendarDefs,
  fieldsRead,
  onlyTasks,
  plainDefinition,
  REMOVED_DEFS,
  shownFields,
  storedCalendarDefs,
  withRoles,
} from "./calendarStore.ts";
import { copyRow, updateRow } from "./data.ts";

/** A collection with tasks that no calendar shows whole: how its records are read, and those read so far. */
interface Outside {
  def: CollectionDef;
  /** The field each column is, of the ones a calendar goes by. */
  fields: Map<string, FieldDef>;
  /** The box, where one never touched is «not done» (D-140). */
  box: string | null;
  rows: Map<string, Row>;
}
interface Read {
  version: number;
  defs: string;
  types: Map<string, Outside>;
}
/** As last read, per store: «Hoy» asks at every change, and only what changed is read again (A-15). */
const read = new WeakMap<UserStore, Read>();

/** The collections with tasks that no calendar shows whole: the ones split or picked by a field may leave some out. */
function outsideTypes(store: UserStore): string[] {
  const schema = store.schema();
  const whole = new Set(calendarDefs(store).flatMap((p) => (p.where ? [] : [p.type])));
  return Object.values(schema.types)
    .filter((t) => {
      const { done, date, start } = rolesOf(schema, t.id);
      return !t.system && !t.archived && !whole.has(t.id) && !!done && !!(date || start);
    })
    .map((t) => t.id);
}

/** How a calendar reads this collection: the one that has or had it, which knows how its tasks repeat, or by its roles. */
function definitionOf(store: UserStore, type: string): CollectionDef | null {
  const schema = store.schema();
  const kept = [...storedCalendarDefs(store), ...storedCalendarDefs(store, REMOVED_DEFS)];
  // Its own, or its nearest mother's, whose fields it has: a daughter's tasks repeat as hers do.
  const [had] = [type, ...ancestors(schema, type)].flatMap(
    (t) => kept.find((s) => s.type === t) ?? [],
  );
  const plain = plainDefinition(schema, type);
  const raws = [
    had?.raw,
    plain && {
      id: "outside",
      name: type,
      folder: type,
      account: "Boni",
      color: "#60a5fa",
      ...plain,
    },
  ];
  for (const raw of raws) {
    const r = raw && parseCollectionDef(raw);
    if (r?.ok) return { ...withRoles(schema, type, r.def), id: `outside:${type}` };
  }
  return null;
}

function outsideOf(store: UserStore, type: string): Outside | null {
  const def = definitionOf(store, type);
  if (!def) return null;
  const { when, title, task, series, recurrence, exdates, external } = def.mapping;
  const used = new Set([
    ...Object.values(when),
    ...[title, task?.column, series?.id, series?.rule, recurrence, exdates, external],
  ]);
  const shown = shownFields(def.columns, fieldsRead(store.schema(), { type }));
  const done = rolesOf(store.schema(), type).done;
  const o: Outside = {
    def,
    fields: new Map([...shown].filter(([column]) => used.has(column))),
    box: (onlyTasks(store, type) && done) || null,
    rows: new Map(),
  };
  for (const e of store.entities(type, { body: false })) o.rows.set(e.id, rowOf(o, e));
  return o;
}

function rowOf({ def, fields, box }: Outside, e: Entity): Row {
  const values: Record<string, PropValue> = {};
  for (const [column, f] of fields) {
    const v = e.values[f.id] ?? (f.id === box ? false : null);
    // An option goes by its name, as in the calendar's rows.
    if (v !== null) values[column] = (f.options?.find((o) => o.id === v)?.name ?? v) as PropValue;
  }
  return { id: e.id, collectionId: def.id, values, created: e.created, updated: e.updated };
}

function readNow(store: UserStore): Read {
  const version = store.version();
  const defs = `${store.setting(CALENDAR_DEFS)}\n${store.setting(REMOVED_DEFS)}`;
  const was = read.get(store);
  if (was?.defs === defs) {
    if (was.version === version) return was;
    const ch = store.changesSince(was.version);
    if (!ch.schemaChanged) {
      for (const { entity: e } of ch.entities)
        for (const [type, o] of was.types)
          if (e.type === type && e.deleted === undefined) o.rows.set(e.id, rowOf(o, e));
          else o.rows.delete(e.id);
      was.version = version;
      return was;
    }
  }
  const types = new Map(
    outsideTypes(store).flatMap((type) => {
      const o = outsideOf(store, type);
      return o ? [[type, o] as const] : [];
    }),
  );
  const now = { version, defs, types };
  read.set(store, now);
  return now;
}

/** The collections with tasks and their records that are in none of the calendars, which have `inCalendars`. */
export function tasksOutside(
  store: UserStore,
  inCalendars: readonly Pick<Row, "id">[] = [],
): Pick<CollectionSnapshot, "collections" | "views" | "rows"> {
  const all = [...readNow(store).types.values()];
  const { collections, views } = defsToModel(
    all.map((o) => o.def),
    { readOnly: false, tz: store.zone },
  );
  const there = new Set(inCalendars.map((r) => r.id));
  const rows = all.flatMap((o) => [...o.rows.values()].filter((r) => !there.has(r.id)));
  return { collections, views, rows };
}

/**
 * Writes what changed of one of them, in its record as its table does; a day of a series kept in one record is set apart
 * as a copy of it, first, as the record it is copied from is about to change.
 */
export function writeOutside(
  store: UserStore,
  was: Row,
  now: readonly Row[],
  device: string,
): void {
  const type = store.get(was.id)?.entity.type ?? "";
  const fields = readNow(store).types.get(type)?.fields;
  const changed = (row: Row) =>
    Object.fromEntries(
      Object.entries(row.values).flatMap(([column, v]) => {
        const f = fields?.get(column);
        const same = JSON.stringify(v ?? null) === JSON.stringify(was.values[column] ?? null);
        return f && !same ? [[f.id, v ?? null]] : [];
      }),
    );
  store.batch(() => {
    for (const row of now)
      if (row.id !== was.id)
        copyRow(store, type, was.id, null, device, { id: newId("e"), values: changed(row) });
    for (const row of now) if (row.id === was.id) updateRow(store, was.id, changed(row), device);
  });
}
