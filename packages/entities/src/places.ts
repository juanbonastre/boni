// Where a value goes when its record, or its collection, is moved: the same column there, or none.
import { optionsCalled, sameName } from "./names.ts";
import { sameKind } from "./ops.ts";
import { branch, type FieldDef, type Schema, type TypeDef, type Value } from "./schema.ts";
import { checkValue, convertValue } from "./values.ts";

/** The collection whose column it is. */
const homeOf = (def: TypeDef, f: FieldDef) => f.from ?? def.id;

/**
 * The column of `to` that a column of `from` is: the one both have from the same collection, the title for the title,
 * and otherwise the one in use of its name, also under another id (a deleted one of its id, only when there is none). Two
 * of one id and different names are two columns: an id only says the name a column was made with (docs/clases.md §2.5).
 */
export function placeOf(from: TypeDef, to: TypeDef, field: FieldDef): FieldDef | undefined {
  if (field.id === from.titleField) return to.fields.find((f) => f.id === to.titleField);
  const others = to.fields.filter((f) => f.id !== to.titleField);
  const same = others.find((f) => f.id === field.id);
  const one =
    same && (homeOf(from, field) === homeOf(to, same) || sameName(field.name, same.name))
      ? same
      : undefined;
  if (field.archived || (one && !one.archived)) return one;
  return others.find((f) => !f.archived && !f.hidden && sameName(field.name, f.name)) ?? one;
}

/** The option of `to` that one of `from` is, by its name; undefined when there is none, or several. */
export function optionAs(from: FieldDef, to: FieldDef, id: string): string | undefined {
  const name = from.options?.find((o) => o.id === id)?.name;
  if (name === undefined) return undefined;
  const same = to.options?.find((o) => o.id === id);
  if (same?.name === name) return id;
  const [one, ...more] = optionsCalled(to.options, name);
  return more.length ? undefined : one?.id;
}

const isList = (f: FieldDef) => f.type === "select" || f.type === "multiselect";
const isText = (f: FieldDef) => f.type === "text" || f.type === "longtext";

/**
 * A value of one column as another keeps it, by what it says: an option by its name, never by its id. `value` is null
 * when nothing of it fits, `whole` says whether all of it did.
 */
export function valueAs(
  schema: Schema,
  from: FieldDef,
  to: FieldDef,
  value: Value,
): { value: Value; whole: boolean } {
  const none = { value: null, whole: value === null };
  if (value === null) return none;
  if (isList(from) && isList(to)) {
    const ids = [value].flat().map((x) => optionAs(from, to, String(x)));
    const fits = ids.filter((x) => x !== undefined);
    if (to.type === "select")
      return ids.length === 1 && fits.length ? { value: fits[0] as string, whole: true } : none;
    const r = checkValue(to, fits);
    return r.ok && fits.length ? { value: r.value, whole: fits.length === ids.length } : none;
  }
  if (from.type === "relation" || to.type === "relation") {
    const [a, b] = [from.relation, to.relation];
    if (!a || !b || !branch(schema, b.target).includes(a.target)) return none;
    const ids = [value].flat() as string[];
    if (!b.many && ids.length !== 1) return none;
    const r = checkValue(to, b.many ? ids : ids[0]);
    return r.ok ? { value: r.value, whole: true } : none;
  }
  if (!sameKind(from, to) && !isText(from) && !isText(to)) return none;
  const r = convertValue(from, to, value);
  return r.ok ? { value: r.value, whole: true } : none;
}
