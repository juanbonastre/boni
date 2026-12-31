import type { Label } from "./label.ts";
import { sameName } from "./names.ts";
import {
  DONE_LOOKS,
  ROLE_TYPES,
  ROLES,
  type Role,
  type Roles,
  rolesOf,
  rolesProblem,
  type Ticks,
} from "./roles.ts";
import {
  branch,
  type FieldDef,
  type FieldId,
  type FieldType,
  ownFields,
  type Schema,
  type SelectOption,
  SYSTEM_TYPES,
  type TypeDef,
  type TypeId,
  typeErrors,
} from "./schema.ts";

/**
 * Schema operations (docs/nucleo.md, 4.3): the only way a schema changes, for the owner and for the agent
 * alike. Each one checks the result and returns its inverse, so every schema change can be undone by
 * applying the inverse as a new operation. Values are not touched here: the store converts or keeps
 * them (convertValue) in the same transaction and logs the before and after.
 *
 * Collections are classes (docs/clases.md): a daughter has her mother's fields as copies marked `from`, kept in step
 * here. A change to a collection reaches its whole branch; an inherited field is changed only in the collection that
 * defines it; moving a collection (`set_parent`) keeps what its new mother does not give as its own archived fields.
 */

export type SchemaOp =
  | { op: "create_type"; type: TypeDef }
  | { op: "remove_type"; type: TypeId } // the inverse of create_type; the store only allows it on an empty type
  | { op: "rename_type"; type: TypeId; key: string; name: string; label: Label }
  | { op: "archive_type"; type: TypeId; archived: boolean }
  /** What goes in the collection (`null` takes the description away). */
  | { op: "describe_type"; type: TypeId; description: { text: string; label: Label } | null }
  | {
      op: "add_field";
      type: TypeId;
      field: FieldDef /** Position (default last): undoing a removal puts it back. */;
      at?: number;
    }
  /**
   * The inverse of add_field. `restore`: the fields of the same id her daughters had of their own before her (they
   * took hers), given back to them (given only by the inverse).
   */
  | { op: "remove_field"; type: TypeId; field: string; restore?: Record<TypeId, FieldDef> }
  | { op: "rename_field"; type: TypeId; field: string; key: string; name: string; label: Label }
  | {
      op: "change_field_type";
      type: TypeId;
      field: string;
      to: FieldType;
      options?: SelectOption[];
      /** What a column that becomes a relation links to: given by the inverse, to put back one that was. */
      relation?: FieldDef["relation"];
    }
  | { op: "set_options"; type: TypeId; field: string; options: SelectOption[] }
  | { op: "archive_field"; type: TypeId; field: string; archived: boolean }
  /**
   * A deleted column (archived) kept under another id, its values with it: its own is that of another column of the
   * collection it is about to share its fields with (`joinClashes`).
   */
  | { op: "set_field_id"; type: TypeId; field: string; to: FieldId; key: string }
  /**
   * Moves a collection (and its branch) under another mother (`null`: the root). `own` (its own fields after the
   * move) and `restore` (those of the collections inside it that had become the mother's) are given only by the
   * inverse, to put back exactly what was there.
   */
  | {
      op: "set_parent";
      type: TypeId;
      parent: TypeId | null;
      own?: FieldDef[];
      restore?: Record<TypeId, OwnField[]>;
    }
  /**
   * The fields that play roles in the collection (roles.ts; `null` takes a role away). Its whole branch must still make
   * sense with them: a daughter plays her mother's roles.
   */
  | { op: "set_roles"; type: TypeId; roles: Partial<Record<Role, FieldId | null>> }
  /** What is chosen of the box of its tasks (`ticksOf`; only what is said changes, `null` takes a choice away). */
  | { op: "set_ticks"; type: TypeId; ticks: { [K in keyof Ticks]?: Ticks[K] | null } };

export type OpResult =
  | { ok: true; schema: Schema; inverse: SchemaOp }
  | { ok: false; error: string };

const fail = (error: string): OpResult => ({ ok: false, error });

export interface OpContext {
  /** Boni's own code (never the agent, never a plan): the only one that may change system types. */
  system?: boolean;
}

const isSystem = (id: string) => (SYSTEM_TYPES as readonly string[]).includes(id);

function withType(schema: Schema, def: TypeDef): Schema {
  return { types: { ...schema.types, [def.id]: def } };
}

/**
 * A daughter's fields: her mother's (as inherited copies) and then her own. The title is each record's own
 * (docs/clases.md §1): a daughter with a title field of her own keeps it and does not take her mother's. A field of
 * her own with the id of one her mother gives becomes that one (its values stay where they are: values go by id).
 */
function inherit(schema: Schema, def: TypeDef): TypeDef {
  const mother = def.parent ? schema.types[def.parent] : undefined;
  const ownTitle = ownFields(def).some((f) => f.id === def.titleField);
  const inherited = (mother?.fields ?? [])
    .filter((f) => !(ownTitle && f.id === mother?.titleField && f.id !== def.titleField))
    .map((f) => ({ ...f, from: f.from ?? mother?.id }));
  const given = new Set(inherited.map((f) => f.id));
  return {
    ...def,
    fields: [...inherited, ...ownFields(def).filter((f) => !given.has(f.id))],
  } as TypeDef;
}

/**
 * Every collection under `id` with its inherited fields made again from the new schema (a schema version up where
 * they changed), each checked.
 */
function resync(schema: Schema, id: TypeId, inverse: SchemaOp): OpResult {
  let out = schema;
  for (const t of branch(schema, id).slice(1)) {
    const def = out.types[t] as TypeDef;
    const next = inherit(out, def);
    if (JSON.stringify(next.fields) === JSON.stringify(def.fields)) continue;
    const bumped = { ...next, schemaVersion: def.schemaVersion + 1 };
    const errors = typeErrors(bumped, out);
    if (errors.length) return fail(`${t}: ${errors.join("; ")}`);
    out = withType(out, bumped);
  }
  return { ok: true, schema: out, inverse };
}

/** `def` changed by `change`, with its schemaVersion one up, checked against `schema`; its branch follows. */
function update(
  schema: Schema,
  def: TypeDef,
  change: (d: TypeDef) => TypeDef,
  inverse: SchemaOp,
): OpResult {
  const next = { ...change(def), schemaVersion: def.schemaVersion + 1 };
  const errors = typeErrors(next, schema);
  return errors.length ? fail(errors.join("; ")) : resync(withType(schema, next), def.id, inverse);
}

/** `archived: false` is written as no key at all, so archiving and restoring gives back the same data. */
function withArchived<T extends { archived?: boolean }>(x: T, archived: boolean): T {
  const { archived: _a, ...rest } = x;
  return (archived ? { ...rest, archived: true } : rest) as T;
}

const mapField = (def: TypeDef, id: string, f: (field: FieldDef) => FieldDef): TypeDef => ({
  ...def,
  fields: def.fields.map((x) => (x.id === id ? f(x) : x)),
});

/**
 * What keeps a collection's columns from being, inside another, that one's of the same id or name: ids come from the
 * names columns were made with, so two of one id may be two things, and two of one name are taken for one.
 */
export interface JoinClash {
  /** Where the column is: the collection that moves, or one inside it. */
  at: TypeId;
  field: FieldDef;
  /** The new mother's. */
  other: FieldDef;
  /**
   * `kind`, `name`: of one id, both in use, of different kinds or names. `taken`: of one name and different ids.
   * `aside`: the collection's is deleted, and can be kept under another id. `theirs`: the mother's is. `outside`: the
   * collection has it from the mother it leaves, so out of her it is a deleted one of its own.
   */
  why: "kind" | "name" | "taken" | "aside" | "theirs" | "outside";
}

/** A column of a collection's own, and its place among them (none: the last). */
export interface OwnField {
  field: FieldDef;
  at?: number;
}
/** Collections with columns of their own back, those whose id nothing there has. */
function withOwn(schema: Schema, own: Record<TypeId, OwnField[]>): Schema {
  let out = schema;
  for (const [t, fields] of Object.entries(own)) {
    const d = out.types[t];
    const back = d ? fields.filter((f) => !d.fields.some((x) => x.id === f.field.id)) : [];
    if (!d || !back.length) continue;
    const is = ownFields(d);
    for (const { field, at } of back) is.splice(at ?? is.length, 0, field);
    out = withType(out, {
      ...d,
      fields: [...d.fields.filter((f) => f.from), ...is],
      schemaVersion: d.schemaVersion + 1,
    });
  }
  return out;
}

/** Whether two columns hold the same kind of thing: two links, to the same records and as many. */
export const sameKind = (a: FieldDef, b: FieldDef) =>
  a.type === b.type &&
  (a.type !== "relation" ||
    (a.relation?.target === b.relation?.target && !!a.relation?.many === !!b.relation?.many));

/** The clashes of a collection (and its branch) with the fields it would have from a new mother. */
export function joinClashes(schema: Schema, type: TypeId, parent: TypeId): JoinClash[] {
  const mother = schema.types[parent];
  const out: JoinClash[] = [];
  if (!mother) return out;
  const inside = branch(schema, type);
  for (const at of inside) {
    const def = schema.types[at] as TypeDef;
    for (const field of def.fields) {
      // One from inside the branch is looked at where it is.
      if (field.from && (at !== type || inside.includes(field.from))) continue;
      const title = field.id === def.titleField;
      for (const other of mother.fields) {
        if ((field.from ?? at) === (other.from ?? parent) && field.id === other.id) continue;
        const theirTitle = other.id === mother.titleField;
        // A collection with a title of its own does not take its mother's.
        if (theirTitle && field.id !== other.id && !field.from) {
          const own = ownFields(def).some((f) => f.id === def.titleField);
          if (own && def.titleField !== other.id) continue;
        }
        const clash = (why: JoinClash["why"]) => out.push({ at, field, other, why });
        const named = (title && theirTitle) || sameName(field.name, other.name);
        if (field.id !== other.id) {
          if (field.from) {
            if (field.key === other.key && !mother.fields.some((f) => f.id === field.id))
              clash("outside");
          } else if (!field.archived && !other.archived) {
            if (named) clash("taken");
          } else if (field.key === other.key) clash(field.archived ? "aside" : "theirs");
          continue;
        }
        if (named && sameKind(field, other) && !!field.archived === !!other.archived) continue;
        if (field.from) {
          if (!named || !sameKind(field, other)) clash("outside");
        } else if (field.archived) {
          if (!named || !sameKind(field, other)) clash("aside");
        } else if (other.archived) clash("theirs");
        else clash(sameKind(field, other) ? "name" : "kind");
      }
    }
  }
  return out;
}

export function applySchemaOp(schema: Schema, op: SchemaOp, ctx: OpContext = {}): OpResult {
  const typeId = op.op === "create_type" ? op.type.id : op.type;
  if (isSystem(typeId) && !ctx.system) return fail(`"${typeId}" is one of Boni's own types`);

  if (op.op === "create_type") {
    if (schema.types[op.type.id]) return fail(`type "${op.type.id}" already exists`);
    if (op.type.system && !ctx.system) return fail("only Boni's code makes system types");
    if (op.type.fields.some((f) => f.from)) return fail("a new collection's fields are its own");
    const def = inherit(schema, { ...op.type, schemaVersion: 1 });
    const errors = typeErrors(def, schema);
    return errors.length
      ? fail(errors.join("; "))
      : { ok: true, schema: withType(schema, def), inverse: { op: "remove_type", type: def.id } };
  }

  const def = schema.types[op.type];
  if (!def) return fail(`unknown type "${op.type}"`);

  switch (op.op) {
    case "remove_type": {
      const daughters = Object.values(schema.types).filter((t) => t.parent === def.id);
      if (daughters.length)
        return fail(`"${def.id}" has collections inside: ${daughters.map((t) => t.id).join(", ")}`);
      const users = Object.values(schema.types).filter(
        (t) => t.id !== def.id && t.fields.some((f) => f.relation?.target === def.id),
      );
      if (users.length)
        return fail(
          `"${def.id}" is the target of relations in ${users.map((t) => t.id).join(", ")}`,
        );
      const { [def.id]: _gone, ...rest } = schema.types;
      return { ok: true, schema: { types: rest }, inverse: { op: "create_type", type: def } };
    }
    case "rename_type":
      return update(schema, def, (d) => ({ ...d, key: op.key, name: op.name, label: op.label }), {
        op: "rename_type",
        type: def.id,
        key: def.key,
        name: def.name,
        label: def.label,
      });
    case "archive_type":
      return update(schema, def, (d) => withArchived(d, op.archived), {
        op: "archive_type",
        type: def.id,
        archived: !!def.archived,
      });
    case "describe_type":
      return update(
        schema,
        def,
        (d) => {
          const { description: _d, ...rest } = d;
          return op.description ? { ...rest, description: op.description } : rest;
        },
        { op: "describe_type", type: def.id, description: def.description ?? null },
      );
    case "set_roles": {
      const own: Roles = { ...(def.roles ?? {}) };
      const back: Partial<Record<Role, FieldId | null>> = {};
      for (const [r, f] of Object.entries(op.roles) as [Role, FieldId | null][]) {
        if (!ROLES.includes(r)) return fail(`unknown role "${r}"`);
        back[r] = def.roles?.[r] ?? null;
        if (f === null) {
          delete own[r];
          continue;
        }
        const field = def.fields.find((x) => x.id === f && !x.archived);
        if (!field) return fail(`role "${r}": no field "${f}"`);
        if (!ROLE_TYPES[r].includes(field.type))
          return fail(`role "${r}" takes ${ROLE_TYPES[r].join(" or ")}, not ${field.type}`);
        own[r] = f;
      }
      const next = update(
        schema,
        def,
        (d) => {
          const { roles: _r, ...rest } = d;
          return Object.keys(own).length ? { ...rest, roles: own } : rest;
        },
        { op: "set_roles", type: def.id, roles: back },
      );
      if (!next.ok) return next;
      // Every collection of the branch, with what it plays now, still makes sense.
      for (const t of branch(next.schema, def.id)) {
        const problem = rolesProblem(rolesOf(next.schema, t));
        if (problem) return fail(t === def.id ? problem : `${t}: ${problem}`);
      }
      return next;
    }
    case "set_ticks": {
      const { all, look, ...unknown } = op.ticks;
      if (Object.keys(unknown).length) return fail(`unknown choice "${Object.keys(unknown)[0]}"`);
      if (all !== undefined && all !== null && typeof all !== "boolean")
        return fail('"all" is true or false');
      if (look !== undefined && look !== null && !DONE_LOOKS.includes(look))
        return fail(`"look" is one of ${DONE_LOOKS.join(", ")}`);
      const { ticks: was = {}, ...rest } = def;
      const said = {
        all: all === undefined ? was.all : (all ?? undefined),
        look: look === undefined ? was.look : (look ?? undefined),
      };
      const ticks: Ticks = {
        ...(said.all === undefined ? {} : { all: said.all }),
        ...(said.look === undefined ? {} : { look: said.look }),
      };
      return update(schema, def, () => (Object.keys(ticks).length ? { ...rest, ticks } : rest), {
        op: "set_ticks",
        type: def.id,
        ticks: {
          ...(all === undefined ? {} : { all: was.all ?? null }),
          ...(look === undefined ? {} : { look: was.look ?? null }),
        },
      });
    }
    case "set_parent": {
      const parent = op.parent ?? undefined;
      if (parent && !schema.types[parent]) return fail(`unknown mother "${parent}"`);
      if (parent && branch(schema, def.id).includes(parent))
        return fail("a collection cannot go inside its own branch");
      // A field she has with the id of one the new mother gives becomes that one: only when it is the same column. Taken
      // back (`own`), the store looks at whether its values are of the kind each had.
      const [clash] = parent && !op.own ? joinClashes(schema, def.id, parent) : [];
      if (clash) {
        const { field, other, why } = clash;
        return fail(
          why === "kind"
            ? `"${field.name}" is a ${field.type} here and a ${other.type} in "${parent}"`
            : `"${field.name}" and "${other.name}" of "${parent}" are not the same column (${why})`,
        );
      }
      // What the new mother does not give stays as the collection's own field, archived (its values are kept).
      const coming = new Set((parent ? schema.types[parent]?.fields : [])?.map((f) => f.id));
      const kept = def.fields
        .filter((f) => f.from && !coming.has(f.id))
        .map((f) => {
          const { from: _f, ...own } = f;
          return f.id === def.titleField ? own : withArchived(own, true);
        });
      const { parent: _p, ...rest } = def;
      const moved: TypeDef = {
        ...rest,
        ...(parent ? { parent } : {}),
        fields: op.own ?? [...kept, ...ownFields(def)],
      };
      // A collection inside with a column of its own that the new mother gives takes hers: undone, it gets it back.
      const restore: Record<TypeId, OwnField[]> = {};
      for (const t of branch(schema, def.id).slice(1)) {
        const own = ownFields(schema.types[t] as TypeDef);
        const taken = own.flatMap((field, at) => (coming.has(field.id) ? [{ field, at }] : []));
        if (taken.length) restore[t] = taken;
      }
      const r = update(schema, def, () => inherit(schema, moved), {
        op: "set_parent",
        type: def.id,
        parent: def.parent ?? null,
        own: ownFields(def),
        ...(Object.keys(restore).length ? { restore } : {}),
      });
      return r.ok ? { ...r, schema: withOwn(r.schema, op.restore ?? {}) } : r;
    }
    case "add_field": {
      if (op.field.from) return fail("a new field is the collection's own");
      if (def.fields.some((f) => f.id === op.field.id))
        return fail(`field "${op.field.id}" already exists`);
      // A daughter with a field of that id of her own takes the mother's: undone, she gets hers back.
      const restore: Record<TypeId, FieldDef> = {};
      for (const t of branch(schema, def.id).slice(1)) {
        const own = ownFields(schema.types[t] as TypeDef).find((f) => f.id === op.field.id);
        if (own) restore[t] = own;
      }
      return update(
        schema,
        def,
        (d) => {
          const fields = [...d.fields];
          fields.splice(op.at ?? fields.length, 0, op.field);
          return { ...d, fields };
        },
        {
          op: "remove_field",
          type: def.id,
          field: op.field.id,
          ...(Object.keys(restore).length ? { restore } : {}),
        },
      );
    }
  }

  const field = def.fields.find((f) => f.id === op.field);
  if (!field) return fail(`unknown field "${op.field}" in "${def.id}"`);
  if (field.from)
    return fail(`"${field.name}" is inherited from "${field.from}": it is changed there`);
  switch (op.op) {
    case "remove_field": {
      if (def.titleField === field.id) return fail("the title field cannot be removed");
      const r = update(
        schema,
        def,
        (d) => ({ ...d, fields: d.fields.filter((f) => f.id !== field.id) }),
        {
          op: "add_field",
          type: def.id,
          field,
          at: def.fields.indexOf(field),
        },
      );
      if (!r.ok || !op.restore) return r;
      const restore = Object.entries(op.restore).map(([t, field]) => [t, [{ field }]]);
      return { ...r, schema: withOwn(r.schema, Object.fromEntries(restore)) };
    }
    case "rename_field":
      return update(
        schema,
        def,
        (d) =>
          mapField(d, field.id, (f) => ({ ...f, key: op.key, name: op.name, label: op.label })),
        {
          op: "rename_field",
          type: def.id,
          field: field.id,
          key: field.key,
          name: field.name,
          label: field.label,
        },
      );
    case "change_field_type": {
      const options =
        op.to === "select" || op.to === "multiselect" ? (op.options ?? field.options) : undefined;
      return update(
        schema,
        def,
        (d) =>
          mapField(d, field.id, (f) => {
            const { options: _o, relation: was, ...rest } = f;
            const relation = op.to === "relation" ? (op.relation ?? was) : undefined;
            return {
              ...rest,
              type: op.to,
              ...(options ? { options } : {}),
              ...(relation ? { relation } : {}),
            };
          }),
        {
          op: "change_field_type",
          type: def.id,
          field: field.id,
          to: field.type,
          ...(field.options ? { options: field.options } : {}),
          ...(field.relation ? { relation: field.relation } : {}),
        },
      );
    }
    case "set_options":
      if (field.type !== "select" && field.type !== "multiselect")
        return fail("only select fields have options");
      return update(
        schema,
        def,
        (d) => mapField(d, field.id, (f) => ({ ...f, options: op.options })),
        {
          op: "set_options",
          type: def.id,
          field: field.id,
          options: field.options ?? [],
        },
      );
    case "set_field_id": {
      if (!field.archived) return fail(`"${field.name}" is in use: its id stays`);
      const inside = branch(schema, def.id);
      const has = (t: TypeId) => schema.types[t]?.fields.some((f) => f.id === op.to);
      if (inside.some(has)) return fail(`field "${op.to}" already exists`);
      const roles = (d: TypeDef): TypeDef =>
        d.roles && Object.values(d.roles).includes(field.id)
          ? {
              ...d,
              roles: Object.fromEntries(
                Object.entries(d.roles).map(([r, f]) => [r, f === field.id ? op.to : f]),
              ) as Roles,
            }
          : d;
      let from = schema;
      for (const t of inside.slice(1)) {
        const d = from.types[t] as TypeDef;
        if (roles(d) !== d) from = withType(from, roles(d));
      }
      return update(
        from,
        def,
        (d) => roles(mapField(d, field.id, (f) => ({ ...f, id: op.to, key: op.key }))),
        { op: "set_field_id", type: def.id, field: op.to, to: field.id, key: field.key },
      );
    }
    case "archive_field":
      return update(
        schema,
        def,
        (d) => mapField(d, field.id, (f) => withArchived(f, op.archived)),
        {
          op: "archive_field",
          type: def.id,
          field: field.id,
          archived: !!field.archived,
        },
      );
  }
}
