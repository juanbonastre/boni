/**
 * What «Propiedades del calendario» changes of a calendar's kept definition (task 210): its name, its properties (the
 * definition's columns) and the column that links a record to an external calendar's event. One edit is saved whole or
 * refused with a reason.
 *
 * What the collection has is changed in Boni; the calendar only changes what is its own (as its day, times and tasks,
 * D-64). A property with a field in the collection (one of its name: `withFields`) is only added or taken out here, and
 * its field and values stay as they are; one that has none yet is the calendar's, whole: its name, type and options.
 */
import { type Column, mappedColumns, NAME_MAX, parseCollectionDef } from "@boni/calendar";
import { branch } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  calendarDefs,
  fieldsRead,
  goneColumns,
  isChoice,
  KINDS,
  kindOf,
  type PropertyKind,
  saveCalendarDefs,
  shownFields,
  storedCalendarDefs,
} from "./calendarStore.ts";

/** A property added (an id the definition does not have) or changed (only what it brings). */
interface PropertyEdit {
  id: string;
  name?: string;
  type?: PropertyKind;
  options?: { label: string; color?: string }[];
}
export interface CalendarEdit {
  name?: string;
  set?: PropertyEdit[];
  remove?: string[];
  /** The column mapped as `external` (null: none). */
  external?: string | null;
}

/** Why an edit is refused. */
export type EditRefusal =
  | "bad-edit" // not an edit, or it would leave a definition that does not read back
  | "no-such-calendar"
  | "no-such-property"
  | "bad-name" // empty, or the name of a calendar a split made (its value's)
  | "name-taken" // another property has it, or a field the calendar cannot show
  | "in-use" // the calendar's title, day, times, tasks, reminders or link use the column
  | "of-collection"; // the property has a field in the collection: it is changed in Boni

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const nameOf = (v: string) => v.trim().slice(0, NAME_MAX);
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** An edit as a device sends it, checked in shape (null: not one, or one that changes nothing). */
export function readCalendarEdit(v: unknown): CalendarEdit | null {
  if (!isObj(v)) return null;
  const out: CalendarEdit = {};
  if (v.name !== undefined) {
    if (typeof v.name !== "string") return null;
    out.name = v.name;
  }
  if (v.set !== undefined) {
    if (!Array.isArray(v.set) || v.set.length > 100) return null;
    out.set = [];
    for (const p of v.set) {
      if (!isObj(p) || typeof p.id !== "string") return null;
      const edit: PropertyEdit = { id: p.id };
      if (p.name !== undefined) {
        if (typeof p.name !== "string") return null;
        edit.name = p.name;
      }
      if (p.type !== undefined) {
        if (!KINDS.includes(p.type as PropertyKind)) return null;
        edit.type = p.type as PropertyKind;
      }
      if (p.options !== undefined) {
        if (!Array.isArray(p.options) || p.options.length > 200) return null;
        edit.options = [];
        for (const o of p.options) {
          if (!isObj(o) || typeof o.label !== "string") return null;
          const color = typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color);
          edit.options.push({ label: o.label, ...(color ? { color: o.color as string } : {}) });
        }
      }
      out.set.push(edit);
    }
  }
  if (v.remove !== undefined) {
    if (!Array.isArray(v.remove) || !v.remove.every((x) => typeof x === "string")) return null;
    out.remove = v.remove as string[];
  }
  if (v.external !== undefined) {
    if (v.external !== null && typeof v.external !== "string") return null;
    out.external = v.external;
  }
  return Object.keys(out).length ? out : null;
}

/** The name of the definition `calendarId` belongs to, as kept (undefined: no such calendar). */
export function calendarName(store: UserStore, calendarId: string): string | undefined {
  const p = calendarDefs(store).find(
    (x) => x.def.id === calendarId || x.path?.some((n) => n.id === calendarId),
  );
  return p?.path?.[0]?.name ?? p?.def.name;
}

/**
 * Changes the definition `calendarId` belongs to (its own id, or a calendar or a node its split makes: there is one
 * definition, and its properties are every calendar's). "ok", or why nothing changed.
 */
export function editCalendar(
  store: UserStore,
  calendarId: string,
  edit: CalendarEdit,
): "ok" | EditRefusal {
  const read = calendarDefs(store).find(
    (p) => p.def.id === calendarId || p.path?.some((n) => n.id === calendarId),
  );
  const root = read?.path?.[0]?.id ?? read?.def.id;
  const kept = storedCalendarDefs(store);
  const stored = kept.find((s) => s.raw.id === root);
  if (!read || !stored) return "no-such-calendar";
  const raw: Record<string, unknown> = { ...stored.raw };
  const was = parseCollectionDef(raw);
  if (!was.ok) return "bad-edit";

  if (edit.name !== undefined) {
    raw.name = nameOf(edit.name);
    if (!raw.name || calendarId !== root) return "bad-name";
  }

  let columns = raw.columns as Column[];
  let gone = goneColumns(raw);
  // The columns the calendar reads for itself: as the definition says, and as the collection's roles do.
  const used = new Set([...mappedColumns(was.def.mapping), ...mappedColumns(read.def.mapping)]);
  /** The columns the collection's roles add when the definition is read: their names are taken too. */
  const byRole = read.def.columns.filter((c) => !columns.some((x) => x.id === c.id));
  const schema = store.schema();
  const fields = fieldsRead(schema, read);

  for (const id of edit.remove ?? []) {
    const c = columns.find((x) => x.id === id);
    if (used.has(id)) return "in-use";
    if (!c) return "no-such-property";
    columns = columns.filter((x) => x !== c);
    gone = [...gone.filter((x) => x.id !== id), c].slice(-50);
  }

  for (const p of edit.set ?? []) {
    if (used.has(p.id)) return "in-use";
    const before = columns.find((c) => c.id === p.id);
    if (!before && (p.name === undefined || !p.type)) return "no-such-property";
    // An id of the app's own, so no field the rows carry by its name is ever taken for it.
    if (!before && !/^p-[a-z0-9]{1,40}$/.test(p.id)) return "bad-edit";
    if (before && shownFields(columns, fields).has(before.id)) return "of-collection";
    const name = p.name === undefined ? (before?.name ?? "") : nameOf(p.name);
    if (!name) return "bad-name";
    if ([...columns, ...byRole].some((c) => c.id !== p.id && sameName(c.name, name)))
      return "name-taken";
    // A field of that name, if the collection has one, is what the property shows from now on.
    const field = fields.find((f) => sameName(f.name, name));
    const type = field ? kindOf(field.type) : (p.type ?? (before?.type as PropertyKind));
    // A name the collection could not give a field of its own: a hidden one's, her mother's, a daughter's.
    const blocked = branch(schema, stored.type).some((t) =>
      schema.types[t]?.fields.some(
        (f) => sameName(f.name, name) && (f.hidden || f.from || t !== stored.type),
      ),
    );
    if (!type || (!field && blocked)) return "name-taken";
    const col: Column = { id: p.id, name: field?.name ?? name, type };
    if (isChoice(type) && !field) {
      // Its own words are its options' ids: what a record keeps of a choice, and the name Boni will show.
      col.options = (p.options ?? before?.options ?? []).map((o) => {
        const label = nameOf(o.label);
        return { id: label, label, color: o.color ?? "#94a3b8" };
      });
      if (col.options.some((o) => !o.label)) return "bad-name";
      if (new Set(col.options.map((o) => o.label.toLowerCase())).size < col.options.length)
        return "name-taken";
    }
    gone = gone.filter((x) => x.id !== p.id);
    columns = before ? columns.map((c) => (c === before ? col : c)) : [...columns, col];
  }

  if (edit.external !== undefined) {
    const { external: now, ...mapping } = raw.mapping as Record<string, unknown>;
    if (edit.external !== null) {
      if (!columns.some((c) => c.id === edit.external)) return "no-such-property";
      if (used.has(edit.external) && edit.external !== now) return "in-use";
      mapping.external = edit.external;
    }
    raw.mapping = mapping;
  }

  raw.columns = columns;
  if (gone.length) raw.gone = gone;
  else delete raw.gone;
  if (!parseCollectionDef(raw).ok) return "bad-edit";
  saveCalendarDefs(
    store,
    kept.map((s) => (s === stored ? { ...stored, raw } : s)),
  );
  return "ok";
}
