/**
 * What a turn of the chat may do by going too fast, and code sees (rule D-195): a thing to do written down a second time,
 * and an appointment moved with the tasks of its day.
 */
import {
  allTasks,
  ancestors,
  type Entity,
  foldedText,
  type Role,
  rolesOf,
  type Schema,
} from "@boni/entities";
import { dayIn } from "./reading.ts";

const ENDS = ["end", "endTime", "endDate"] as const;
const DAYS: readonly Role[] = ["date", "start", "time", "endTime", "endDate", "end"];

/** An appointment: its collection gives its records an end, and its box does not make a task of it (D-140). */
export function isAppointment(schema: Schema, e: Pick<Entity, "type" | "values">): boolean {
  const roles = rolesOf(schema, e.type);
  if (!(roles.date || roles.start) || !ENDS.some((r) => roles[r])) return false;
  const box = roles.done ? e.values[roles.done] : undefined;
  return typeof box !== "boolean" && !allTasks(schema, e.type);
}

/** The fields that say when a record of a collection is. */
export function timesOf(schema: Schema, type: string): string[] {
  const roles = rolesOf(schema, type);
  return DAYS.flatMap((r) => roles[r] ?? []);
}

/** Whether a change of these fields, by key, moves the record in time. */
export function movesIt(schema: Schema, type: string, keys: readonly string[]): boolean {
  const of = new Set(timesOf(schema, type));
  return !!schema.types[type]?.fields.some(
    (f) => of.has(f.id) && (keys.includes(f.key) || keys.includes(f.id)),
  );
}

/**
 * Whether what he wrote names it: a word of its title of four letters or more, by how it starts («reuniones»), or a short
 * one whole when it is an acronym («ITV») or there is no longer one.
 */
export function namesIt(said: string, title: string): boolean {
  const words = foldedText(said).trim().split(" ");
  const own = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const long = own.some((w) => w.length >= 4);
  return own.some((w) => {
    const x = foldedText(w).trim();
    if (x.length >= 4) return words.some((y) => y.length >= 4 && y.startsWith(x.slice(0, 5)));
    return (!long || /^\p{Lu}{2,}$/u.test(w)) && words.includes(x);
  });
}

/** What the model is told as it goes to answer: by the ids it used, and nothing of what they are called. */
export const sayLeft = (ids: readonly string[]): string =>
  `[Boni's code: of what you moved, ${ids.map((x) => `"${x}"`).join(", ")} ${ids.length > 1 ? "are appointments" : "is an appointment"} and not a task, and he did not name it: it is back on its day. He is told so under your answer, and that he can ask for it. Answer again, without saying that it was moved, and with no word of this.]`;

/** Of what a turn made, the titles of the things to do that were there already, not done and of the same day. */
export function writtenTwice(
  schema: Schema,
  made: readonly Entity[],
  /** All of a collection and of its daughters, without what was deleted. */
  all: (type: string) => readonly Entity[],
  /** His time zone: the day of an instant is his. */
  zone: string,
): string[] {
  const news = new Set(made.map((e) => e.id));
  const out = new Set<string>();
  const kept = new Map<string, readonly Entity[]>();
  const day = (x: Entity): string | null => {
    const roles = rolesOf(schema, x.type);
    const v = x.values[roles.date ?? roles.start ?? ""];
    const at = typeof v === "string" && v.includes("T") ? Date.parse(v) : v;
    return typeof at === "number" && Number.isFinite(at) ? dayIn(zone, at) : v ? String(v) : null;
  };
  const called = (x: Entity) =>
    foldedText(String(x.values[schema.types[x.type]?.titleField ?? ""] ?? ""));
  for (const e of made) {
    const title = e.values[schema.types[e.type]?.titleField ?? ""];
    const { done } = rolesOf(schema, e.type);
    // Two expenses or two appointments of one name are two: only what waits to be done is the same thing twice.
    if (!done || typeof title !== "string" || !title.trim()) continue;
    if (isAppointment(schema, e) || e.values[done] === true) continue;
    // From the highest of its mothers that has the same box: a list and the lists inside it are one.
    const top =
      ancestors(schema, e.type)
        .filter((t) => rolesOf(schema, t).done === done)
        .at(-1) ?? e.type;
    if (!kept.has(top)) kept.set(top, all(top));
    const same = kept
      .get(top)
      ?.some(
        (x) =>
          !news.has(x.id) &&
          x.values[done] !== true &&
          called(x) === called(e) &&
          !isAppointment(schema, x) &&
          day(x) === day(e),
      );
    if (same) out.add(title);
  }
  return [...out];
}
