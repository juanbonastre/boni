import type { Label } from "./label.ts";
import { freeId, MAX_NAME, MAX_OPTIONS, nameKey, nameTaken, newOption, sameName } from "./names.ts";
import type { FieldDef, FieldType, SelectOption, TypeDef } from "./schema.ts";

/**
 * A collection made whole, in one place (D-128): its name, what goes in it and its columns, as the owner makes one in the
 * app, an assistant by the MCP or Boni in a conversation. Whoever makes one asks here, so its ids, its title and what
 * is refused are the same; each says the refusal in its own words (`NewCollectionError`).
 */

/** The kinds of column a model may give a new collection (relations and files are made in Boni itself). */
export const NEW_COLUMN_TYPES: readonly FieldType[] = [
  "text",
  "longtext",
  "number",
  "select",
  "multiselect",
  "checkbox",
  "date",
  "datetime",
  "time",
  "url",
  "email",
  "phone",
];
/** The most columns a model may give one at once. */
export const MAX_NEW_COLUMNS = 60;

/** A column a new collection comes with. */
export interface NewColumn {
  name: string;
  type: FieldType;
  /** A list's options, by their names. */
  options?: readonly string[];
}

/** Why a collection is not made: a fixed code, and the column it is about. */
export class NewCollectionError extends Error {
  code: string;
  detail: { name: string } | undefined;
  constructor(code: string, name?: string) {
    super(code);
    this.code = code;
    this.detail = name === undefined ? undefined : { name };
  }
}

/** A name as it is kept, trimmed; one over its limit is refused, never cut (task 217). */
const nameIn = (v: string | undefined, of?: string): string => {
  const name = (v ?? "").trim();
  if (name.length > MAX_NAME) throw new NewCollectionError("too-long", of);
  return name;
};

/**
 * A column as a model gives it, checked: a kind it may give, options only for a list, which needs them, and the same
 * one said twice is one.
 */
export function newColumn(c: {
  name: string;
  type: string;
  options?: readonly string[] | null;
}): NewColumn {
  const name = nameIn(c.name, c.name.trim().slice(0, MAX_NAME));
  if (!name) throw new NewCollectionError("bad-body");
  const type = c.type as FieldType;
  if (!NEW_COLUMN_TYPES.includes(type)) throw new NewCollectionError("column-type", name);
  if (type !== "select" && type !== "multiselect") {
    if (c.options) throw new NewCollectionError("column-not-a-list", name);
    return { name, type };
  }
  const options: string[] = [];
  for (const o of c.options ?? []) {
    const word = nameIn(o, name);
    if (word && !options.some((x) => sameName(x, word))) options.push(word);
  }
  if (!options.length) throw new NewCollectionError("column-needs-options", name);
  if (options.length > MAX_OPTIONS) throw new NewCollectionError("column-many-options", name);
  return { name, type, options };
}

/**
 * A name as a key (ASCII, for ids and exports); "" when nothing of it is left. A key starts with a letter: one that would
 * not («2026») has one before it.
 */
export const keyFrom = (name: string) =>
  nameKey(name)
    .replace(/^(?=\d)/, "n_")
    .slice(0, 30);

/** What a new collection is made from. */
export interface NewCollection {
  name: string;
  /** What goes in it. */
  description?: string;
  /** The collection it goes inside, whose columns and title it has. */
  mother?: TypeDef;
  /** Its title's name, when it is not inside another («Título» in his language when empty). */
  title: string;
  columns?: readonly NewColumn[];
}

/**
 * The definition of a new collection: at the root, with a title of its own; inside another, with her columns and her
 * title. Its name is used once among those whoever makes it knows of (`knows`), and so is each of its columns'.
 * `letters` ends a key that must say nothing of the ones that are there.
 */
export function newCollection(
  types: Readonly<Record<string, TypeDef>>,
  c: NewCollection,
  l: Label,
  o: {
    knows?: (type: string) => boolean;
    letters: () => string;
    /** The description's label, when it is not the collection's. */
    described?: Label;
  },
): TypeDef {
  const name = nameIn(c.name);
  if (!name) throw new NewCollectionError("bad-body");
  const knows = o.knows ?? (() => true);
  const all = Object.values(types);
  if (
    nameTaken(
      all.filter((t) => !t.system && !t.archived && knows(t.id)),
      name,
    )
  )
    throw new NewCollectionError("taken", name);
  const key = keyFrom(name) || "coleccion";
  // Its key is said later: with a collection whoever asks does not know of, a number after the name would tell that
  // there is one of that name, so then every key gets letters of its own (DT-22).
  const id = all.some((t) => !knows(t.id))
    ? `t_${key.slice(0, 28)}_${o.letters()}`
    : freeId(`t_${key}`, (x) => !!types[x], `t_${key.slice(0, 26)}`);
  const own: FieldDef[] = c.mother
    ? []
    : [{ id: "f_titulo", key: "titulo", name: nameIn(c.title), type: "text", label: l }];
  for (const x of c.columns ?? []) {
    const column = nameIn(x.name);
    if (!column) throw new NewCollectionError("bad-body");
    const mothers = c.mother?.fields ?? [];
    if (nameTaken([...mothers.filter((f) => !f.archived), ...own], column))
      throw new NewCollectionError("column-taken", column);
    const used = [...mothers, ...own];
    const fid = freeId(`f_${keyFrom(column) || "col"}`, (y) => used.some((f) => f.id === y));
    const options: SelectOption[] = [];
    for (const word of x.options ?? []) {
      const made = newOption(options, word, l);
      if (!made) throw new NewCollectionError("column-many-options", column);
      options.push(made);
    }
    own.push({
      id: fid,
      key: fid.slice(2),
      name: column,
      type: x.type,
      ...(x.options ? { options } : {}),
      label: l,
    });
  }
  return {
    id,
    key: id.slice(2).replace(/_/g, "-"),
    name,
    ...(c.mother ? { parent: c.mother.id } : {}),
    fields: own,
    titleField: c.mother ? c.mother.titleField : "f_titulo",
    sensitivity: c.mother?.sensitivity ?? "personal",
    schemaVersion: 1,
    label: l,
    ...(c.description ? { description: { text: c.description, label: o.described ?? l } } : {}),
  };
}
