import type { PropValue } from "@boni/calendar";
import {
  type FieldDef,
  type FieldType,
  type Label,
  label,
  MAX_OPTIONS,
  nameKey,
  newOption,
  optionsCalled,
  relationIds,
  relationTargets,
  type SelectOption,
  type SourceRef,
  type TypeDef,
  theCalled,
} from "@boni/entities";
import { BODY, type By, type OpMeta, StoreError, type UserStore, type Writes } from "@boni/store";

/**
 * Records Boni writes itself by property name (a captured movement, a statement's line): each property into the
 * field of its name (made when missing), options by name (made when missing), a relation by the id of a record of
 * its target's branch or by that record's exact title (`[[Title]]` too). Nothing is found by a path: records are
 * known by their id (D-17). The values are the user's (the capture came from one of his devices) unless `from`
 * says where they came from.
 */

/** A property's name as a key («Fecha de fin», «fecha-de-fin»). */
export const keyOf = (name: string) => {
  const k = nameKey(name, "-").slice(0, 36);
  return /^[a-z]/.test(k) ? k : `p-${k || "x"}`;
};

/**
 * The column a property's name means: its id first, then its own name, then its key, for one renamed keeps the key it
 * was made with, which another column may be called now. Whoever reads by name goes by this too, or a renamed column
 * would be written and never read again.
 */
export function fieldNamed(fields: readonly FieldDef[], prop: string): FieldDef | undefined {
  const live = fields.filter((f) => !f.archived);
  const k = keyOf(prop);
  return (
    live.find((f) => f.id === prop) ??
    live.find((f) => f.name === prop) ??
    live.find((f) => f.key === k) ??
    // Said another way («cuenta», «Cuenta»): that one, never a second beside it, unless it may be several.
    theCalled(live, prop, (f) => ({ name: f.name }))
  );
}

export interface ByName {
  title: string;
  values: Record<string, PropValue>;
  /** Its text (Markdown), when it has one. */
  body?: string;
}

/**
 * The kind mark every record of a collection made from notes carries (`type: movement`), for one written into it now:
 * without it, a filter by «type» would leave the new one out. Nothing when there is no such field, or its records
 * do not all say the same.
 */
export function sharedKind(store: UserStore, typeId: string): Record<string, PropValue> {
  const f = store.schema().types[typeId]?.fields.find((x) => x.key === "type" && !x.archived);
  if (!f || (f.type !== "text" && f.type !== "select")) return {};
  const said = new Set(store.entities(typeId).flatMap((e) => e.values[f.id] ?? []));
  const [only] = said;
  if (said.size !== 1 || typeof only !== "string") return {};
  return { [f.name]: f.options?.find((o) => o.id === only)?.name ?? only };
}

/** The title, among the properties of `from.words`. */
export const TITLE = "\0title";

/** A new record of a type from its title, its properties by name and its text; returns its id. */
export function createByName(
  store: UserStore,
  typeId: string,
  rec: ByName,
  device: string,
  o: {
    /**
     * Where the values came from when it is not the user typing them (a bank statement: `imported`, its file). `words`:
     * the properties (`TITLE`, the title) that are someone else's text as it came, so from outside.
     */
    from?: { integrity: "imported"; source: SourceRef; words?: readonly string[] };
    run?: string;
    by?: By;
    id?: string;
  } = {},
): string {
  const meta = {
    actor: o.from ? ("import" as const) : ("user" as const),
    device,
    ...(o.run ? { run: o.run } : {}),
    ...(o.by ? { by: o.by } : {}),
  };
  const def = () => store.schema().types[typeId] as TypeDef;
  if (!def()) throw new Error(`no type ${typeId}`);
  const words = o.from?.words ?? [];
  const theirs = (f: FieldDef | null) =>
    f ? words.some((w) => fieldNamed(def().fields, w)?.id === f.id) : words.includes(TITLE);
  const l = (f: FieldDef | null) =>
    label(
      theirs(f) ? "external" : (o.from?.integrity ?? "user"),
      f?.sensitivity ?? def().sensitivity,
      [o.from?.source ?? { kind: "user-edit", id: device }],
      Boolean(def().thirdParty),
    );
  const writes = propWrites(store, typeId, rec.values, l, meta);
  writes[def().titleField] = { value: rec.title, label: l(null) };
  if (rec.body) writes[BODY] = { value: rec.body, label: l(null) };
  return store.create(typeId, writes, meta, o.id).entity.id;
}

/** A word that may be several options of a list: whoever takes it from an assistant says which, and writes none. */
export class Ambiguous extends Error {
  readonly options: readonly SelectOption[];
  constructor(options: readonly SelectOption[]) {
    super("ambiguous");
    this.options = options;
  }
}

/**
 * The option of a list a word means (names.ts), made when there is none, in the collection the column comes from. `may`
 * is asked before one is made. Asked by an assistant (`ambiguous`), a word that may be several is none of them
 * (`Ambiguous`) and a full list takes no more. Boni's own code and the owner's calendar lose nothing they were given:
 * there the word is an option of its own, however many there are.
 */
export function optionIn(
  store: UserStore,
  typeId: string,
  field: Pick<FieldDef, "id">,
  name: string,
  l: (f: FieldDef) => Label,
  meta: OpMeta,
  o: { may?: (f: FieldDef) => void; ambiguous?: "refuse" } = {},
): string {
  const f = store.schema().types[typeId]?.fields.find((x) => x.id === field.id) as FieldDef;
  const [known, ...more] = optionsCalled(f.options, name);
  if (known && !more.length) return known.id;
  if (known && o.ambiguous === "refuse") throw new Ambiguous([known, ...more]);
  o.may?.(f);
  const most = o.ambiguous === "refuse" ? MAX_OPTIONS : Number.POSITIVE_INFINITY;
  const made = newOption(f.options ?? [], name, l(f), most);
  if (!made) throw new StoreError("invalid", `${f.name}: at most ${MAX_OPTIONS} options`);
  store.applySchema(
    // An inherited field is changed in the collection it comes from.
    {
      op: "set_options",
      type: f.from ?? typeId,
      field: f.id,
      options: [...(f.options ?? []), made],
    },
    meta,
  );
  return made.id;
}

/**
 * Properties by name (or by the field's id) as a type's writes: each into the field of its name (made when missing), options by name
 * (made when missing), a relation by id or title.
 */
export function propWrites(
  store: UserStore,
  typeId: string,
  values: Record<string, PropValue>,
  l: (f: FieldDef | null) => Label,
  meta: { actor: "user" | "import" | "agent"; device?: string; run?: string },
): Writes {
  const def = () => store.schema().types[typeId] as TypeDef;
  const fieldFor = (prop: string, v: PropValue): FieldDef => {
    const known = fieldNamed(def().fields, prop);
    if (known) return known;
    const k = keyOf(prop);
    const type: FieldType =
      typeof v === "boolean" ? "checkbox" : typeof v === "number" ? "number" : "text";
    const field: FieldDef = {
      id: `f_${k.replace(/-/g, "_")}`.slice(0, 64),
      key: k,
      name: prop,
      type,
      label: l(null),
    };
    store.applySchema({ op: "add_field", type: typeId, field }, meta);
    return field;
  };
  const option = (f: FieldDef, name: string) => optionIn(store, typeId, f, name, l, meta);
  const writes: Writes = {};
  for (const [prop, raw] of Object.entries(values)) {
    if (raw === null || raw === "" || (Array.isArray(raw) && !raw.length)) continue;
    const f = fieldFor(prop, raw);
    const items = Array.isArray(raw) ? raw : [raw];
    let value: unknown;
    switch (f.type) {
      case "relation": {
        const targets = relationTargets(store.schema(), f.relation?.target ?? "", (t) =>
          store.entities(t),
        );
        // By title it is the money's categories, which are read by their name: with two of one name either is the same.
        const ids = items.flatMap((x) => relationIds(targets, x)[0] ?? []);
        value = f.relation?.many ? ids : (ids[0] ?? null);
        break;
      }
      case "multiselect":
        value = items.map((x) => option(f, String(x)));
        break;
      case "select":
        value = option(f, String(raw));
        break;
      case "number":
        value = Number(raw);
        break;
      case "checkbox":
        value = raw === true || raw === "true";
        break;
      case "text":
      case "longtext":
        value = Array.isArray(raw) ? raw.join(", ") : String(raw);
        break;
      default:
        value = raw;
    }
    writes[f.id] = { value, label: l(f) };
  }
  return writes;
}
