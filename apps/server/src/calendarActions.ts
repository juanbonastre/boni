import {
  codeLabel,
  deepLabel,
  fieldByName,
  fieldName,
  leaf,
  neutralize,
  plain,
  type ReadStore,
  readWhole,
  ToolError,
  type ToolRegistry,
  typeByKey,
  typeName,
  type Val,
} from "@boni/agent";
import { hasReminders, ownReminders, parseReminder, parseReminderDefaults } from "@boni/calendar";
import type { Schema } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { editCalendar, readCalendarEdit } from "./calendarEdit.ts";
import {
  addCalendar,
  BY_ROLES,
  CALENDAR_DEFS,
  calendarCandidates,
  calendarDefs,
  removeCalendar,
  setCalendarColor,
  setCalendarReminders,
  setSplit,
  showsCalendar,
  splitChoices,
  storedCalendarDefs,
  undatedCollections,
} from "./calendarStore.ts";
import type { DataService } from "./dataActions.ts";
import { goByRoles } from "./roles.ts";

/**
 * The actions of the area «Calendarios» (docs/sistema.md §4.1, F10): which of the owner's collections show as calendars in
 * Boni Calendar, each one's colour, name and properties, its split by a field (D-24) and its reminders. The planner, a flow and an
 * assistant run the same code as Boni Calendar's routes (calendarStore.ts), on the store's calendar definitions; the
 * run keeps what each changed (runUndo.ts), so Undo of the run takes it back. A calendar of a collection closed to the
 * models is not there for them. Taking a calendar away is the owner's card (P5); its records stay.
 */

const code = codeLabel("calendars");
const serviceOf = (s: unknown): DataService => {
  if (!s || typeof s !== "object" || !("store" in s)) throw new ToolError("not-available");
  return s as DataService;
};
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: Val | undefined): string => {
  const x = v ? plain(v) : null;
  if (typeof x !== "string" || !x.trim()) throw new ToolError("bad-argument");
  return x.trim();
};
const calendar = {
  role: "option",
  required: true,
  describe: "the calendar's id (calendars.list)",
} as const;

/**
 * The store as who asks has it: a split calendar has one for each record of a collection, by its title. For a model, only
 * the records it reads whole (D-100): the title of one closed to it is no calendar's name, nor is there a «Sin …» for
 * one it may not read, or for a proposal waiting. His own hand, on a route, has them all.
 */
const told = (s: DataService): UserStore => {
  if (s.meta.actor === "user") return s.store;
  const whole = readWhole(s.seen ?? s.store);
  const none: Partial<UserStore["journal"]> = { proposals: () => [], pendingKey: () => "" };
  const journal = Object.assign(Object.create(whole.journal), none);
  return Object.assign(Object.create(whole), { journal });
};

/**
 * The collection of a calendar split by a field who asks knows of, by its definition's own id: it is there with none of
 * the calendars it makes told, so he can still ask for it to be joined or taken away.
 */
export function splitRoot(store: UserStore, seen: Schema, id: unknown): string | undefined {
  const d = storedCalendarDefs(store).find((x) => x.raw.id === id && x.split);
  if (d && !showsCalendar(store, d.type)) return undefined;
  return d && seen.types[d.type]?.fields.some((f) => f.id === d.split?.field) ? d.type : undefined;
}
/** The collection of the calendar an id names, of those who asks is told of. */
const typeOfCalendar = (s: DataService, store: ReadStore, id: string): string | undefined => {
  const schema = store.schema();
  const p = calendarDefs(told(s)).find(
    (x) => (x.def.id === id || x.path?.some((n) => n.id === id)) && !!schema.types[x.type],
  );
  return p?.type ?? splitRoot(s.store, schema, id);
};

/**
 * The calendars the models may see: each one's collection open to them, and not one made of a field that whoever asks
 * does not know of (docs/datos.md §6.6): its name is one of that field's values.
 */
const rings = (kept: unknown): boolean =>
  hasReminders(parseReminderDefaults(isObj(kept) ? kept : {}));
function seen(s: DataService, store: ReadStore) {
  const schema = store.schema();
  const known = (type: string, field: string) =>
    !!schema.types[type]?.fields.some((f) => f.id === field);
  const shown = calendarDefs(told(s)).filter(
    (p) => schema.types[p.type] && (!p.where || known(p.type, p.where.field)),
  );
  const roots = new Set(shown.map((p) => p.path?.[0]?.id ?? p.def.id));
  const list = shown.map((p) => {
    const t = schema.types[p.type];
    const stored = storedCalendarDefs(s.store).find(
      (x) => x.raw.id === (p.path?.[0]?.id ?? p.def.id),
    );
    const splitBy =
      !p.where && stored?.split ? t?.fields.find((f) => f.id === stored.split?.field) : undefined;
    return {
      id: p.def.id,
      name: p.def.name,
      collection: t ? typeName(t) : p.type,
      color: p.def.color,
      ...(splitBy ? { split: fieldName(splitBy) } : {}),
      ...(p.group ? { under: p.group.id } : {}),
      ...(rings(p.raw.reminders) ? { reminds: true } : {}),
    };
  });
  // A split one with none of its calendars told is there by itself.
  for (const { type, raw, split } of storedCalendarDefs(s.store)) {
    const t = schema.types[type];
    const field = t?.fields.find((f) => f.id === split?.field);
    const id = String(raw.id);
    if (!t || !field || roots.has(id) || !splitRoot(s.store, schema, id)) continue;
    const [name, color] = [String(raw.name), String(raw.color)];
    list.push({ id, name, collection: typeName(t), color, split: fieldName(field) });
  }
  return list;
}

/** Every change of a calendar rewrites Boni Calendar's definitions: its run keeps them for Undo. */
const keeps = () => [CALENDAR_DEFS];

/**
 * A card names the calendar by its name, as Boni Calendar shows it (its id is its collection's key), from the calendars
 * the models may see: one they may not see keeps its id alone (docs/sistema.md §4.1).
 */
function names(
  c: { store: ReadStore; service?: unknown },
  a: Readonly<Record<string, Val>>,
): Record<string, string> {
  const id = a.calendar ? plain(a.calendar) : null;
  if (typeof id !== "string" || !c.service) return {};
  const found = seen(serviceOf(c.service), c.store).find((x) => x.id === id);
  return found?.name ? { calendar: found.name } : {};
}

export function withCalendarActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "calendars.list",
    icon: "Calendar",
    effect: "read",
    area: "calendars",
    service: "data",
    title: "Ver calendarios",
    describe:
      "The owner's calendars in Boni Calendar: each one's id, name, collection, colour, the field it is split by and the calendar a split one is under, and reminds: true when its events ring on his phone (one without it rings only if he set reminders for all his calendars, which is not told here); and the collections that could be one",
    args: {},
    run(c) {
      const s = serviceOf(c.service);
      return leaf(
        {
          calendars: seen(s, c.store),
          could: calendarCandidates(told(s))
            .filter((x) => c.store.schema().types[x.type])
            .map((x) => typeName(c.store.schema().types[x.type] as never)),
        } as never,
        code,
      );
    },
  });
  r.register({
    name: "calendars.add",
    // A day chosen here is a role of its collection: the account goes by roles from then on (D-64).
    keeps: () => [CALENDAR_DEFS, BY_ROLES],
    icon: "CalendarPlus",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    title: "Añadir calendario",
    describe:
      "Show one of the owner's collections with a date as a calendar in Boni Calendar (type: its key), with the first colour free. day: for one with no day chosen yet, which of its dates its records go by",
    args: {
      type: { role: "type", required: true, describe: "the collection" },
      day: { role: "field", describe: "its date, when none is chosen as its day" },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const t = typeByKey(c.store, str(a.type));
      const day = a.day ? plain(a.day) : null;
      const made = s.store.batch(() => {
        if (day !== null) {
          const f = typeof day === "string" ? fieldByName(t, day) : undefined;
          const undated = (store: typeof s.store) =>
            undatedCollections(store).find((x) => x.type === t.id);
          if (!f || !undated(told(s))?.days.some((x) => x.id === f.id))
            throw new ToolError("bad-field");
          // One that has its day keeps it, also when that column is hidden from who asks: it is changed on its page.
          if (!undated(s.store)) throw new ToolError("not-a-candidate");
          goByRoles(s.store, s.meta);
          s.store.applySchema(
            {
              op: "set_roles",
              type: t.id,
              roles: f.type === "date" ? { date: f.id } : { start: f.id },
            },
            s.meta,
          );
        }
        // By what it knows of: a day hidden from it does not make it one (it would tell of it).
        const added =
          calendarCandidates(told(s)).some((x) => x.type === t.id) &&
          addCalendar(s.store, t.id, told(s));
        if (!added) throw new ToolError("not-a-candidate");
        return added;
      });
      return leaf({ id: made.id, collection: typeName(t) }, code);
    },
  });
  r.register({
    name: "calendars.remove",
    keeps,
    names,
    icon: "CalendarX",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    // Taking a calendar away is the owner's card (P5): the collection and its records stay, and Undo brings it back.
    alwaysConfirm: true,
    title: "Quitar calendario",
    describe:
      "Stop showing a calendar in Boni Calendar (a split one goes whole); its collection and its records stay; he confirms it",
    args: { calendar },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = str(a.calendar);
      // A split one by any calendar it makes or by the definition itself (Boni Calendar sends the definition's id).
      if (!typeOfCalendar(s, c.store, id) || !removeCalendar(s.store, id))
        throw new ToolError("no-such-calendar");
      return leaf({ removed: id }, code);
    },
  });
  r.register({
    name: "calendars.split",
    keeps,
    names,
    icon: "Split",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    title: "Separar por",
    describe:
      "Split a calendar into one per value of a field of its collection (field: its key), or make it whole again (field null); a calendar a split made can be split again",
    args: {
      calendar,
      field: { role: "field", describe: "the field it is split by; null: whole again" },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = str(a.calendar);
      const type = typeOfCalendar(s, c.store, id);
      if (!type) throw new ToolError("no-such-calendar");
      const name = a.field ? plain(a.field) : null;
      let field: string | null = null;
      if (name !== null) {
        const t = c.store.schema().types[type];
        const f = t && typeof name === "string" ? fieldByName(t, name) : undefined;
        if (!f || !splitChoices(s.store.schema(), type).some((x) => x.id === f.id))
          throw new ToolError("bad-field");
        field = f.id;
      }
      const r = setSplit(s.store, id, field);
      if (r !== "ok") throw new ToolError(r);
      return leaf({ calendar: id, split: name === null ? null : String(name) }, code);
    },
  });
  r.register({
    name: "calendars.color",
    keeps,
    names,
    icon: "Palette",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    title: "Color del calendario",
    describe: "Change a calendar's colour (#rrggbb)",
    args: { calendar, color: { role: "value", required: true, describe: "#rrggbb" } },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = str(a.calendar);
      const color = str(a.color);
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new ToolError("bad-color");
      if (!seen(s, c.store).some((x) => x.id === id)) throw new ToolError("no-such-calendar");
      const ok = setCalendarColor(s.store, id, color);
      if (!ok) throw new ToolError("no-such-calendar");
      return leaf({ calendar: id, color }, code);
    },
  });
  r.register({
    name: "calendars.edit",
    keeps,
    names,
    icon: "Settings2",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    title: "Propiedades del calendario",
    describe:
      'Change a calendar\'s name and the properties its events show: changes {"name", "set": [{"id": a property\'s id, or a new one ("p-" and letters or digits), "name", "type": text | number | select | multiselect | checkbox | date | url, "options": [{"label", "color"}]}], "remove": [ids], "external": id of the property that links to an external event, or null}, only what changes. One the collection has (by its name) is only added or taken out here, its values kept: its name, type and options are changed in the collection',
    args: {
      calendar,
      changes: { role: "definition", required: true, describe: "what changes" },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = str(a.calendar);
      const edit = readCalendarEdit(a.changes ? plain(a.changes) : null);
      if (!edit || !a.changes) throw new ToolError("bad-edit");
      if (!typeOfCalendar(s, c.store, id)) throw new ToolError("no-such-calendar");
      const l = deepLabel(a.changes);
      // A name a model or someone outside wrote is painted as text, never as markup.
      if (l.integrity === "model" || l.integrity === "external") {
        if (edit.name) edit.name = neutralize(edit.name);
        for (const p of edit.set ?? []) {
          if (p.name) p.name = neutralize(p.name);
          for (const o of p.options ?? []) o.label = neutralize(o.label);
        }
      }
      const done = editCalendar(s.store, id, edit);
      if (done !== "ok") throw new ToolError(done);
      return leaf({ calendar: id }, code);
    },
  });
  r.register({
    name: "calendars.reminders",
    keeps,
    names,
    icon: "BellRing",
    undo: ["run"],
    effect: "write",
    area: "calendars",
    service: "data",
    title: "Avisos del calendario",
    describe:
      'A calendar\'s own reminders: timed events "10m, 1h, 2d" (before they start), all-day ones "0d@09:00, 1d@18:00"; "none" for none',
    args: {
      calendar,
      timed: { role: "value", describe: 'for timed events: "10m, 1h"; "none"' },
      all_day: { role: "value", describe: 'for all-day events: "0d@09:00"; "none"' },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const id = str(a.calendar);
      if (!a.timed && !a.all_day) throw new ToolError("bad-argument");
      const placed = seen(s, c.store).find((x) => x.id === id);
      if (!placed) throw new ToolError("no-such-calendar");
      // A part that is no reminder was left out, and with it the ones the calendar had (task 307).
      for (const [v, kind] of [
        [a.timed, "before"],
        [a.all_day, "day"],
      ] as const) {
        const said = v ? String(plain(v)).trim().toLowerCase() : "none";
        if (said !== "none" && said.split(",").some((x) => parseReminder(x)?.kind !== kind))
          throw new ToolError("bad-reminders");
      }
      const kept = calendarDefs(s.store).find((p) => p.def.id === id)?.raw.reminders;
      // Only what parses as reminders is written (never free text into a definition), as the route does. The kind that
      // is not said stays as it was: its own, or the one for all calendars.
      const reminders = ownReminders(
        parseReminderDefaults({
          ...(isObj(kept) ? kept : {}),
          ...(a.timed ? { timed: String(plain(a.timed)) } : {}),
          ...(a.all_day ? { allDay: String(plain(a.all_day)) } : {}),
        }),
      );
      const r = setCalendarReminders(s.store, id, { reminders });
      if (r !== "ok") throw new ToolError("no-such-calendar");
      return leaf({ calendar: id, ...reminders }, code);
    },
  });
  return r;
}
