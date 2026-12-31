import type {
  CalendarMapping,
  CalendarView,
  Collection,
  Column,
  ColumnType,
} from "./collections.ts";
import type { Account, PropValue } from "./model.ts";
import { parseReminderDefaults, type ReminderDefaults } from "./reminders.ts";
import { validateModel } from "./validate.ts";

/**
 * A collection as the user writes it in the vault: where its notes are, which properties they
 * have, and how a calendar reads them. Plain data, so it can sit in the frontmatter of a note.
 */
export interface CollectionDef {
  id: string;
  name: string;
  /** Folder of the vault holding one note per row, e.g. "agenda/docencia". */
  folder: string;
  /** Calendars with the same account are listed together in the sidebar. */
  account: string;
  color: string;
  readOnly?: boolean;
  /** Timezone of rows that do not carry their own. */
  tz?: string;
  columns: Column[];
  mapping: CalendarMapping;
  /** How a note created by the app is named and what it starts with. */
  /**
   * How a new note starts: its file name, its text and the properties every new row of the collection gets
   * (`properties`, e.g. `area: "[[docencia]]"`; moving a row to another collection swaps them).
   */
  newNote?: { name: string; body: string; properties?: Record<string, PropValue> };
  /** Its own reminders: `reminders: { timed: "10m", allDay: "0d@09:00" }`; what is missing follows those for all calendars. */
  reminders?: ReminderDefaults;
  /** A calendar made by splitting a collection by a field (D-24): the node right above it (the definition, or a value split again). */
  group?: CalendarGroup;
  /** Every node above it, the definition first: each with the field its values are split by. */
  path?: CalendarGroup[];
  /** How the collection is split, and the fields it could be split by (set by the server, never written by hand). */
  split?: CalendarSplit;
  /** What marks an entry done, as its collection says it (D-173; set by the server, never written by hand). */
  ticks?: CalendarTicks;
}

/** The definition a split calendar belongs to: its id and name, and the field (its id) whose values split it. */
export interface CalendarGroup {
  id: string;
  name: string;
  field: string;
  fieldName: string;
}
/** The field a definition is split by (null: not split) and the fields that could split it, by id and name. */
export interface CalendarSplit {
  field: string | null;
  choices: { id: string; name: string }[];
}

/**
 * How a calendar's entries are marked done, all of it kept in the collection (rule D-173): the box, whether every entry
 * has it, and how a done one looks.
 */
export interface CalendarTicks {
  /** The box's field; null while they are not marked. */
  field: string | null;
  /** The checkboxes it could be. */
  choices: { id: string; name: string }[];
  /** Every entry has the box; false, only those made tasks (an entry whose box nobody touched is an event). */
  all: boolean;
  /** How a done one looks when it is not struck through. */
  look?: "dim" | "plain";
  /** The collection above it that gives the box: it is chosen there. */
  from?: string;
  /** The collection its tasks are kept in, when it is not the calendar's own: what is chosen is that one's. */
  of?: string;
}

export type DefResult = { ok: true; def: CollectionDef } | { ok: false; errors: string[] };

const TYPES: ColumnType[] = [
  "text",
  "number",
  "select",
  "multiselect",
  "checkbox",
  "date",
  "time",
  "datetime",
  "dates",
  "url",
  "relation",
];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads and checks a definition (the `collection` property of a definition note). */
export function parseCollectionDef(data: unknown): DefResult {
  const errors: string[] = [];
  if (!isObj(data)) return { ok: false, errors: ["the definition must be a map"] };
  const str = (k: string, required = true): string | undefined => {
    const v = data[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (required || v !== undefined) errors.push(`${k}: expected text`);
    return undefined;
  };
  const id = str("id");
  if (id && !/^[a-z0-9][a-z0-9-]*$/.test(id))
    errors.push("id: use lowercase letters, digits and dashes");
  const name = str("name");
  const folder = str("folder")?.replace(/^\/+|(?<!\/)\/+$/g, "");
  if (folder?.split("/").some((p) => p === ".." || p.startsWith("."))) {
    errors.push("folder: not allowed");
  }
  const account = str("account");
  const color = str("color");
  if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) errors.push("color: expected #rrggbb");
  const tz = str("tz", false);
  if (data.readOnly !== undefined && typeof data.readOnly !== "boolean") {
    errors.push("readOnly: expected true or false");
  }

  const columns: Column[] = [];
  if (!Array.isArray(data.columns) || data.columns.length === 0)
    errors.push("columns: expected a list");
  else {
    for (const [i, c] of data.columns.entries()) {
      if (!isObj(c) || typeof c.id !== "string" || typeof c.name !== "string") {
        errors.push(`columns[${i}]: needs id and name`);
        continue;
      }
      if (!TYPES.includes(c.type as ColumnType)) {
        errors.push(`columns[${i}] "${c.id}": unknown type "${String(c.type)}"`);
        continue;
      }
      const col: Column = { id: c.id, name: c.name, type: c.type as ColumnType };
      if (Array.isArray(c.options)) {
        col.options = c.options.flatMap((o) =>
          isObj(o) && typeof o.id === "string" && typeof o.label === "string"
            ? [
                {
                  id: o.id,
                  label: o.label,
                  color: typeof o.color === "string" ? o.color : "#94a3b8",
                },
              ]
            : [],
        );
      }
      if (typeof c.target === "string") col.target = c.target;
      columns.push(col);
    }
  }

  const mapping = parseMapping(data.mapping, errors);
  let newNote: CollectionDef["newNote"];
  if (data.newNote !== undefined) {
    const n = data.newNote;
    if (isObj(n) && typeof n.name === "string") {
      newNote = { name: n.name, body: typeof n.body === "string" ? n.body : "" };
      if (isObj(n.properties)) {
        const props: Record<string, PropValue> = {};
        for (const [k, v] of Object.entries(n.properties))
          if (
            typeof v === "string" ||
            typeof v === "number" ||
            typeof v === "boolean" ||
            (Array.isArray(v) && v.every((x) => typeof x === "string"))
          )
            props[k] = v as PropValue;
          else
            errors.push(`newNote.properties.${k}: text, a number, true/false or a list of texts`);
        if (Object.keys(props).length) newNote.properties = props;
      }
    } else errors.push("newNote: needs a name");
  }
  if (errors.length > 0 || !id || !name || !folder || !account || !color || !mapping) {
    return { ok: false, errors: errors.length ? errors : ["incomplete definition"] };
  }
  const def: CollectionDef = {
    id,
    name,
    folder,
    account,
    color,
    ...(tz ? { tz } : {}),
    ...(data.readOnly === true ? { readOnly: true } : {}),
    columns,
    mapping,
    ...(newNote ? { newNote } : {}),
    ...(isObj(data.reminders) ? { reminders: parseReminderDefaults(data.reminders) } : {}),
  };
  const issues = validateModel([{ id, name, columns }], [viewOf(def, false)]).filter(
    (i) => i.severity === "error",
  );
  if (issues.length > 0)
    return { ok: false, errors: issues.map((i) => `${i.where}: ${i.message}`) };
  return { ok: true, def };
}

function parseMapping(m: unknown, errors: string[]): CalendarMapping | null {
  if (!isObj(m)) {
    errors.push("mapping: expected a map");
    return null;
  }
  const opt = (k: string): string | undefined => {
    const v = m[k];
    if (v === undefined) return undefined;
    if (typeof v !== "string") errors.push(`mapping.${k}: expected a column id`);
    return typeof v === "string" ? v : undefined;
  };
  if (typeof m.title !== "string") errors.push("mapping.title: expected a column id");
  const w = m.when;
  let when: CalendarMapping["when"] | null = null;
  if (!isObj(w)) errors.push("mapping.when: expected a map");
  else {
    const col = (k: string) => (typeof w[k] === "string" ? (w[k] as string) : undefined);
    if (w.kind === "split" && col("date")) {
      when = {
        kind: "split",
        date: col("date") as string,
        ...pick({
          startTime: col("startTime"),
          endTime: col("endTime"),
          endDate: col("endDate"),
          allDay: col("allDay"),
          timezone: col("timezone"),
        }),
      };
    } else if (w.kind === "range" && col("start")) {
      when = {
        kind: "range",
        start: col("start") as string,
        ...pick({ end: col("end"), timezone: col("timezone") }),
      };
    } else errors.push('mapping.when: expected kind "split" with date, or "range" with start');
  }
  let task: CalendarMapping["task"];
  if (m.task !== undefined) {
    const t = m.task;
    if (isObj(t) && typeof t.column === "string") {
      task = {
        column: t.column,
        ...(Array.isArray(t.doneValues)
          ? { doneValues: t.doneValues.filter((x): x is string => typeof x === "string") }
          : {}),
        ...(typeof t.openValue === "string" ? { openValue: t.openValue } : {}),
      };
    } else errors.push("mapping.task: needs a column");
  }
  let series: CalendarMapping["series"];
  if (m.series !== undefined) {
    const sr = m.series;
    if (isObj(sr) && typeof sr.id === "string" && typeof sr.rule === "string") {
      series = { id: sr.id, rule: sr.rule };
    } else errors.push("mapping.series: needs id and rule columns");
  }
  if (typeof m.title !== "string" || !when) return null;
  return {
    title: m.title,
    ...pick({
      location: opt("location"),
      description: opt("description"),
      recurrence: opt("recurrence"),
      exdates: opt("exdates"),
      reminders: opt("reminders"),
      external: opt("external"),
    }),
    when,
    ...(task ? { task } : {}),
    ...(series ? { series } : {}),
  };
}

const pick = <T extends Record<string, string | undefined>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: string;
  };

const viewOf = (def: CollectionDef, readOnly: boolean, tz = def.tz): CalendarView => ({
  id: def.id,
  collectionId: def.id,
  accountId: `acc-${def.account.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  color: def.color,
  visible: true,
  ...(readOnly || def.readOnly ? { readOnly: true } : {}),
  ...(tz ? { tz } : {}),
  mapping: def.mapping,
  ...(def.reminders ? { reminders: def.reminders } : {}),
  ...(def.group ? { group: def.group } : {}),
  ...(def.path ? { path: def.path } : {}),
  ...(def.split ? { split: def.split } : {}),
  ...(def.ticks ? { ticks: def.ticks } : {}),
});

/**
 * Collections, calendar views and sidebar accounts for a set of definitions. `tz`: the zone of the hours of a
 * definition that names none; without it they follow whoever reads them.
 */
export function defsToModel(
  defs: readonly CollectionDef[],
  opts: { readOnly: boolean; tz?: string },
): { collections: Collection[]; views: CalendarView[]; accounts: Account[] } {
  const accounts = new Map<string, Account>();
  const views = defs.map((d) => {
    const v = viewOf(d, opts.readOnly, d.tz ?? opts.tz);
    if (!accounts.has(v.accountId)) {
      accounts.set(v.accountId, { id: v.accountId, name: d.account, email: d.account });
    }
    return v;
  });
  return {
    collections: defs.map((d) => ({ id: d.id, name: d.name, columns: d.columns })),
    views,
    accounts: [...accounts.values()],
  };
}

const unset = (v: PropValue | undefined) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
const sameValue = (a: PropValue | undefined, b: PropValue | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A new row's values with its collection's `newNote.properties` where it has none of its own. */
export function withNewRowProperties(
  values: Record<string, PropValue>,
  def: CollectionDef,
): Record<string, PropValue> {
  const out = { ...values };
  for (const [k, v] of Object.entries(def.newNote?.properties ?? {})) if (unset(out[k])) out[k] = v;
  return out;
}

/**
 * A row moved from one collection to another: the properties it had from the first one's `newNote.properties`
 * (still the same value) become the second one's; what the row set itself stays.
 */
export function withMovedRowProperties(
  values: Record<string, PropValue>,
  from: CollectionDef | undefined,
  to: CollectionDef,
): Record<string, PropValue> {
  const out = { ...values };
  const was = from?.newNote?.properties ?? {};
  const now = to.newNote?.properties ?? {};
  for (const [k, v] of Object.entries(was)) if (!(k in now) && sameValue(out[k], v)) out[k] = null;
  for (const [k, v] of Object.entries(now))
    if (unset(out[k]) || (k in was && sameValue(out[k], was[k]))) out[k] = v;
  return out;
}
