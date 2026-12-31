// What a collection can do, by the roles its fields play (docs/clases.md §6): the interfaces Calendario, Tareas, Dinero, Lugar and Personas.
import { ancestors, type FieldId, type FieldType, type Schema, type TypeId } from "./schema.ts";

/**
 * A role a field plays for the apps (docs/clases.md §6, decided 2026-11-01): the apps use a collection by what it can do,
 * never by its name. An interface is a set of roles:
 * - «Calendario» (`dated`): `date` (a day) or `start` (an instant); with `date`, maybe `time`, `endTime` and `endDate`;
 *   with `start`, maybe `end`.
 * - «Tareas» (`doable`): `done`, the box that marks a record done.
 * - «Dinero» (`money`): `amount` and a `date` or `start`; maybe `category`.
 * - «Lugar» (`place`): `lat` and `lon`, in degrees; maybe `accuracy`, in metres (docs/datos.md DT-27).
 * - «Personas» (`people`): `who`.
 */
export type Role =
  | "date"
  | "start"
  | "time"
  | "endTime"
  | "endDate"
  | "end"
  | "done"
  | "amount"
  | "category"
  | "lat"
  | "lon"
  | "accuracy"
  | "who";

/** The field types each role takes. */
export const ROLE_TYPES: Readonly<Record<Role, readonly FieldType[]>> = {
  date: ["date"],
  start: ["datetime"],
  time: ["time"],
  endTime: ["time"],
  endDate: ["date"],
  end: ["datetime"],
  done: ["checkbox"],
  amount: ["number", "money"],
  category: ["select", "relation"],
  lat: ["number"],
  lon: ["number"],
  accuracy: ["number"],
  who: ["relation", "text", "email", "phone"],
};
export const ROLES = Object.keys(ROLE_TYPES) as Role[];

const DAY: readonly Role[] = ["date", "time", "endTime", "endDate"];
const INSTANT: readonly Role[] = ["start", "end"];

/** The fields that play roles in a collection, by role. */
export type Roles = Partial<Record<Role, FieldId>>;

export type Interface = "dated" | "doable" | "money" | "place" | "people";

/** What a set of roles makes: a collection with a day is a calendar, with a box it keeps tasks, with an amount money. */
export function interfacesOf(roles: Roles): Interface[] {
  const dated = !!(roles.date || roles.start);
  return [
    ...(dated ? (["dated"] as const) : []),
    ...(roles.done ? (["doable"] as const) : []),
    ...(roles.amount && dated ? (["money"] as const) : []),
    ...(roles.lat && roles.lon ? (["place"] as const) : []),
    ...(roles.who ? (["people"] as const) : []),
  ];
}

/**
 * Why these roles cannot go together (null when they can): a day or an instant, not both; the time and the end day
 * only with a day, the end instant only with an instant; a latitude with its longitude; and each field plays one role.
 */
export function rolesProblem(roles: Roles): string | null {
  if (roles.date && roles.start)
    return 'a collection has a day ("date") or an instant ("start"), not both';
  for (const r of ["time", "endTime", "endDate"] as const)
    if (roles[r] && !roles.date) return `"${r}" goes with a day ("date")`;
  if (roles.end && !roles.start) return '"end" goes with an instant ("start")';
  if (!roles.lat !== !roles.lon) return 'a latitude ("lat") goes with a longitude ("lon")';
  if (roles.accuracy && !roles.lat) return '"accuracy" goes with a place ("lat" and "lon")';
  const fields = Object.values(roles);
  if (new Set(fields).size !== fields.length) return "a field plays one role";
  return null;
}

/**
 * The roles a collection plays: its own and, for each role it does not name, its mother's (her fields are its fields,
 * with the same ids), up to the root; one with a day of its own does not go by its mother's instant, nor the other way
 * round (it may have been moved there). Only roles whose field it has, not archived, and of a type the role takes: a
 * role whose field was removed plays nothing.
 */
export function rolesOf(schema: Schema, type: TypeId): Roles {
  const def = schema.types[type];
  if (!def) return {};
  const plays = (r: Role, id: FieldId | undefined) => {
    const f = id ? def.fields.find((x) => x.id === id && !x.archived) : undefined;
    return !!f && ROLE_TYPES[r].includes(f.type);
  };
  const merged: Roles = {};
  for (const t of [...ancestors(schema, type)].reverse().concat(type)) {
    const own = (Object.entries(schema.types[t]?.roles ?? {}) as [Role, FieldId][]).filter(
      ([r, id]) => plays(r, id),
    );
    for (const [r] of own) {
      // Its own goes over her mother's: by a day, she is not by her mother's instant, nor the other way round.
      const other = DAY.includes(r) ? INSTANT : INSTANT.includes(r) ? DAY : [];
      for (const x of other) delete merged[x];
    }
    Object.assign(merged, Object.fromEntries(own));
  }
  const out: Roles = {};
  for (const r of ROLES) {
    const id = merged[r];
    if (id && plays(r, id)) out[r] = id;
  }
  return out;
}

/** How a record already done looks: with a line through its name (and dimmed), only dimmed, or as any other. */
export const DONE_LOOKS = ["strike", "dim", "plain"] as const;
export type DoneLook = (typeof DONE_LOOKS)[number];
/**
 * What the owner chooses of the box that marks a collection's records done (rule D-173). `all`: every record has it, and
 * one never touched is not done yet; false, only those he makes tasks. Not chosen, `allTasks` decides it.
 */
export interface Ticks {
  all?: boolean;
  look?: DoneLook;
}

/**
 * What was chosen for a collection's box, its own first and then that of each mother up to the one that names the box: a
 * daughter with a box of her own is not told by her mother's.
 */
export function ticksOf(schema: Schema, type: TypeId): Ticks {
  const out: Ticks = {};
  if (!rolesOf(schema, type).done) return out;
  for (const t of [type, ...ancestors(schema, type)]) {
    const { all, look } = schema.types[t]?.ticks ?? {};
    if (out.all === undefined && all !== undefined) out.all = all;
    if (out.look === undefined && look !== undefined) out.look = look;
    if (schema.types[t]?.roles?.done) break;
  }
  return out;
}

/**
 * What a box never touched says in a collection, as the owner chose it (rule D-173) and, while he has not, by what it
 * keeps (rule D-140): `true`, that it is not done yet, since all that is kept
 * there is something to do; `false`, that the record is no task, since the collection keeps events too and only a box
 * that holds a value makes one of them a task. An event has an end and a task has not, so a collection keeps events when
 * it has one; not when the end is its mother's and the box its own: it is the daughter made for the tasks among them.
 */
export function allTasks(schema: Schema, type: TypeId): boolean {
  const roles = rolesOf(schema, type);
  if (!roles.done) return false;
  const { all } = ticksOf(schema, type);
  if (all !== undefined) return all;
  const ends = ["end", "endTime", "endDate"] as const;
  if (!ends.some((r) => roles[r])) return true;
  // The nearest that names the box: what it has above it is what it was given.
  const at = [type, ...ancestors(schema, type)].find((t) => schema.types[t]?.roles?.done);
  const mother = at && schema.types[at]?.parent;
  if (!mother) return false;
  const given = rolesOf(schema, mother);
  return !given.done && ends.every((r) => !roles[r] || given[r] === roles[r]);
}
