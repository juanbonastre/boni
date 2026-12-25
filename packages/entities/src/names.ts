import { branch, type Entity, type Schema, type SelectOption, type TypeId } from "./schema.ts";

/**
 * How a name is understood, in one place (D-103): whether two are the same one, which option, column, collection or
 * record a word means, and the key a name gives. Whoever takes a name (the assistant's tools, the MCP, Boni's own
 * code, the apps) asks here, so none understands it in a way of its own; and what fits several is never guessed.
 */

/** The longest name of a collection, a column or an option: over it, it is refused, never cut (task 217). */
export const MAX_NAME = 80;
/** The most options a list keeps. */
export const MAX_OPTIONS = 200;

/** A name as `sameName` compares it: without case, accents or spare spaces. */
export const plainName = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/(n\u0303)|\p{M}/gu, "$1");

/**
 * Whether two names are the same one for a person: capitals and accents aside («Categorias», «categorías»). An «ñ» is
 * a letter of its own.
 */
export const sameName = (a: string, b: string) => plainName(a) === plainName(b);

/** A record's title as titles are compared (D-71): case and outer spaces aside, its accents kept, composed or not. */
export const plainTitle = (s: string) => s.normalize("NFC").trim().toLowerCase();

/**
 * A name as ASCII words, for ids and keys: "Valoración" is "valoracion", "Fecha de fin", "fecha_de_fin" ("" when
 * nothing is left of it).
 */
export const nameKey = (name: string, sep: "_" | "-" = "_") =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, () => sep)
    .replace(/^[_-]|[_-]$/g, "");

/** A word as a key is compared with it: its signs and its «ñ» stay, so «c++» is not the key `c`. */
const asKeyed = (s: string) => plainName(s).replace(/[\s_-]+/g, "_");

/** What a thing answers to: the name whoever asks is shown, others it has, and its key (one renamed keeps its first). */
export interface Called {
  name: string;
  also?: readonly string[];
  key?: string;
}

/**
 * Which of `all` a word means: the one with that id or exactly that name; else those that are the same name for a person,
 * or whose key it is; else, a word written as a key («en_curso»), those whose name gives it. One is that one, none is
 * none, and several are several: whoever asks says so, and takes none of them.
 */
export function called<T extends { id: string }>(
  all: readonly T[],
  said: string,
  of: (x: T) => Called,
): T[] {
  const byId = all.find((x) => x.id === said);
  if (byId) return [byId];
  const word = said.trim();
  const exact = all.filter((x) => of(x).name === word);
  if (exact.length) return exact;
  const key = nameKey(word);
  const same = all.filter((x) => {
    const c = of(x);
    return (
      [c.name, ...(c.also ?? [])].some((n) => sameName(n, word)) ||
      (!!key && c.key !== undefined && asKeyed(c.key) === asKeyed(word))
    );
  });
  if (same.length || !word.includes("_") || key !== word) return same;
  return all.filter((x) => [of(x).name, ...(of(x).also ?? [])].some((n) => nameKey(n) === key));
}

/** The one of `called`; undefined when there is none, or several. */
export function theCalled<T extends { id: string }>(
  all: readonly T[],
  said: string,
  of: (x: T) => Called,
): T | undefined {
  const [one, ...more] = called(all, said, of);
  return more.length ? undefined : one;
}

/** The options of a list a word means (`called`). */
export const optionsCalled = <O extends { id: string; name: string }>(
  options: readonly O[] | undefined,
  said: string,
): O[] => called(options ?? [], said, (o) => ({ name: o.name }));

/** Whether a name is another's already: a collection's, a column's or an option's is used once. */
export const nameTaken = (
  all: readonly { id: string; name: string }[],
  name: string,
  but?: string,
): boolean => all.some((x) => x.id !== but && sameName(x.name, name));

/** `base`, or with the first number after it that is not taken («f_total», «f_total_2»). */
export function freeId(base: string, taken: (id: string) => boolean, cut = base): string {
  let id = base;
  for (let n = 2; taken(id); n++) id = `${cut}_${n}`;
  return id;
}

/** A new option of a list, with an id of its own; null when it has `most` already. */
export function newOption(
  options: readonly SelectOption[],
  name: string,
  label: SelectOption["label"],
  most = MAX_OPTIONS,
): SelectOption | null {
  if (options.length >= most) return null;
  const base = `o_${nameKey(name).slice(0, 40) || "x"}`;
  return { id: freeId(base, (id) => options.some((o) => o.id === id)), name: name.trim(), label };
}

/** What a relation may point to: its records by id, and each title (`plainTitle`) with the ids of those that have it. */
export interface Targets {
  ids: ReadonlySet<string>;
  titled: ReadonlyMap<string, readonly string[]>;
}

/**
 * The records a relation to `target` may point to (her whole branch, D-18), as `list` gives those of each collection:
 * whoever may not see one leaves it out there, so it neither answers to its title nor makes another ambiguous.
 */
export function relationTargets(
  schema: Schema,
  target: TypeId,
  list: (type: TypeId) => Iterable<Entity>,
): Targets {
  const ids = new Set<string>();
  const titled = new Map<string, string[]>();
  for (const type of branch(schema, target)) {
    const def = schema.types[type];
    if (!def) continue;
    for (const e of list(type)) {
      ids.add(e.id);
      const v = e.values[def.titleField];
      const title = typeof v === "string" ? plainTitle(v) : "";
      if (title) titled.set(title, [...(titled.get(title) ?? []), e.id]);
    }
  }
  return { ids, titled };
}

const LINK = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;

/** The records a relation's value names: the one of that id, or every one of that title (`[[Title]]` too). */
export function relationIds(targets: Targets, v: unknown): readonly string[] {
  const s = String(v ?? "").trim();
  if (targets.ids.has(s)) return [s];
  return targets.titled.get(plainTitle(LINK.exec(s)?.[1] ?? s)) ?? [];
}
