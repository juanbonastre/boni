/** A collection and a field by the words a plan names them with, and their names as values the code says. */

import {
  type FieldDef,
  plannerMaySee,
  relationIds,
  relationTargets,
  type TypeDef,
  theCalled,
} from "@boni/entities";
import { ToolError } from "./toolError.ts";
import type { ReadStore } from "./tools.ts";

/** A name the planner may not see (it came from outside) is known to it by its id only (view.ts). */
export const fieldName = (f: FieldDef) => (plannerMaySee(f.label) ? f.key : `field_${f.id}`);

export const typeName = (t: TypeDef) => (plannerMaySee(t.label) ? t.key : `type_${t.id}`);

/**
 * What the planner calls a field or a collection, for `called` (D-103): the key it is shown, and the name the owner
 * reads; one from outside, whose name it may not see, only by its id.
 */
export const asPlanned = (x: FieldDef | TypeDef, shown: string) =>
  plannerMaySee(x.label) ? { name: shown, also: [x.name], key: x.key } : { name: shown };

/** A field by its name; "title" is the type's title field when no field is called that (models write it). */
export const fieldByName = (def: TypeDef, name: string) =>
  theCalled(
    def.fields.filter((f) => !f.archived && !f.hidden),
    name,
    (f) => asPlanned(f, fieldName(f)),
  ) ??
  (name === "title" ? def.fields.find((f) => f.id === def.titleField && !f.archived) : undefined);

/**
 * A select's value by its option id, or by the option's name as a model writes it ("Leído", "leido"). One that is none of
 * them, or may be several, stays as it is: the store refuses it.
 */
export const optionFor = (f: FieldDef, v: unknown): unknown =>
  typeof v === "string" ? (theCalled(f.options ?? [], v, (o) => ({ name: o.name }))?.id ?? v) : v;

/**
 * A relation's value by the record's id, or by its title, among those the models read whole (D-103). One that is none
 * of them, or that several have, stays as it is: the store refuses it.
 */
const recordFor = (store: ReadStore, f: FieldDef, v: unknown): unknown => {
  if (typeof v !== "string" || !f.relation || store.get(v)) return v;
  const [id, ...more] = recordsNamed(store, f, v);
  return id && !more.length ? id : v;
};

/** The records a relation's value names, by id or title, among those the models read whole (`relationIds`). */
export function recordsNamed(store: ReadStore, f: FieldDef, v: string): readonly string[] {
  const targets = relationTargets(store.schema(), f.relation?.target ?? "", (t) =>
    store
      .list(t, { body: false })
      .filter((s) => !Object.values(s.labels).some((l) => l.noModel))
      .map((s) => s.entity),
  );
  return relationIds(targets, v);
}

/** A value the planner gives a field, as the store keeps it: options and records it names, by their ids. */
export function namedValue(store: ReadStore, f: FieldDef, v: unknown): unknown {
  const one = (x: unknown) => (f.type === "relation" ? recordFor(store, f, x) : optionFor(f, x));
  if (f.type !== "select" && f.type !== "multiselect" && f.type !== "relation") return v;
  return Array.isArray(v) ? v.map(one) : one(v);
}

/** A collection the models may see, by the name they know it by (its key, or `type_<id>`). */
export const typeByKey = (store: ReadStore, key: string): TypeDef => {
  const def = theCalled(
    Object.values(store.schema().types).filter((t) => !t.system && !t.archived),
    key,
    (t) => asPlanned(t, typeName(t)),
  );
  if (!def) throw new ToolError("unknown-type");
  return def;
};
