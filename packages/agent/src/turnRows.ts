/**
 * A turn's rows as the planner saw them (docs/automatizaciones.md AU-257, F16): the collections port of a turn on the
 * new engine, over the server's, giving and taking each row as the old engine's record (`entityVal`).
 *
 * A turn's plan names collections and fields as the planner knows them (`typeName`, `fieldName`: a key, or `type_<id>`
 * and `field_<id>` for one it may not see), an option by its name, and the note's text as `body`; the old engine's
 * tools read and wrote that shape. So this port gives the engine that shape and takes it back: a row is its id, its
 * type, each field the planner sees with a value (a select by its option's name), and its text, each with its own label
 * and the note it is (`From`); a write by those names becomes the store's keys and option ids. The engine works in
 * those names throughout, so what it asks the policy and what it proposes is the old tool's call (`callOf` in
 * agent.ts). Only a turn's port does this: an automation's rows stay as AU-52 says (`storeCollections`).
 */
import type {
  AggregateQuery,
  Cell,
  Change,
  ChangeWith,
  CollectionShape,
  Collections,
  FieldShape,
  FindQuery,
  Labelled,
  StoredRow,
} from "@boni/automations";
import type { FieldDef, Label, TypeDef } from "@boni/entities";
import { BODY, type StoredEntity, type UserStore } from "@boni/store";
import type { FilterItem } from "@boni/views";
import { exposure } from "./exposure.ts";
import {
  entityVal,
  fieldByName,
  fieldName,
  optionFor,
  type ReadStore,
  readStore,
  typeByKey,
  typeName,
} from "./tools.ts";
import type { TurnRead } from "./turnEngine.ts";
import { deepLabel, type From, type Json, plain, sizeOf, type Val } from "./values.ts";

/** The key the note's text is written by in a turn: the old tools took `body` (or `$body`). */
const isBody = (name: string) => name === "body" || name === BODY;

/** The value a field the planner names takes in the store: a select's option by its name becomes its id. */
function stored(f: FieldDef, v: Cell): Cell {
  if (f.type === "select") return optionFor(f, v) as Cell;
  if (f.type === "multiselect" && Array.isArray(v)) return v.map((x) => optionFor(f, x) as Cell);
  return v;
}

/**
 * A saved record as a row of the turn: `entityVal`'s fields, each with its label where it is not the row's. The row's
 * own label is the record's (`entityVal`'s, its id and type), not every field's joined: code that reads one field
 * of it gets that field's label, as the old engine's `$q[0].estado` did (AU-257).
 */
export function turnRow(v: Val, origin: StoredRow["origin"]): StoredRow {
  const label = v.t === "rec" ? v.label : deepLabel(v);
  const json: Record<string, Cell> = {};
  const fields: NonNullable<StoredRow["fields"]> = {};
  if (v.t === "rec")
    for (const [k, f] of Object.entries(v.fields)) {
      json[k] = plain(f) as Cell;
      const l = deepLabel(f);
      if (JSON.stringify(l) !== JSON.stringify(label)) fields[k] = { label: l, derived: false };
    }
  return { json, label, ...(Object.keys(fields).length ? { fields } : {}), origin };
}

/**
 * The turn's collections in the planner's shape, over `inner` (the store's, by keys and option ids). `read` hears each
 * read with what the old engine audited of it (`exposure` of its records) and counted (`sizeOf`), before the engine
 * has it.
 */
export function plannerCollections(
  store: UserStore,
  inner: Collections & {
    applyAll(changes: readonly ChangeWith[]): Promise<StoredRow[]>;
  },
  read: (r: TurnRead) => void,
): Collections {
  const ro: ReadStore = readStore(store);
  // By the name the planner knows it by, or by its key (a row's collection the translator traced, `rowCollectionIn`).
  const typeOf = (name: string): TypeDef | undefined => {
    try {
      return typeByKey(ro, name);
    } catch {
      return Object.values(store.schema().types).find(
        (t) => t.key === name && !t.system && !t.archived,
      );
    }
  };
  /** The store's key of a field the planner names (`body` stays the note's text); a name it lacks stays as it is. */
  const keyOf = (t: TypeDef, name: string): string =>
    isBody(name) ? BODY : (fieldByName(t, name)?.key ?? name);
  const where = (t: TypeDef, items: readonly FilterItem[]): FilterItem[] => {
    const rule = <R extends { field: string; value?: string | number }>(r: R): R => {
      const f = fieldByName(t, r.field);
      if (!f) return r;
      const value =
        r.value === undefined || (f.type !== "select" && f.type !== "multiselect")
          ? r.value
          : (optionFor(f, r.value) as string | number);
      return { ...r, field: f.key, ...(value === undefined ? {} : { value }) };
    };
    return items.map((x) => ("rules" in x ? { ...x, rules: x.rules.map(rule) } : rule(x)));
  };
  /**
   * A stored row as the old engine's record; undefined for one the models may not see (`ReadStore`). `seen` is the
   * record as the models see it, when the caller read several at once (`getMany`).
   */
  const asRead = (
    t: TypeDef,
    r: StoredRow,
    seen: StoredEntity | null = ro.get(r.origin.id),
  ): { val: Val; row: StoredRow } | undefined => {
    const s = seen;
    if (!s || s.entity.deleted !== undefined) return undefined;
    const val = entityVal(s, t);
    return {
      val,
      row: turnRow(val, { collection: typeName(t), id: s.entity.id, version: s.entity.version }),
    };
  };
  // Sized as the old tool's answer: a query's list of records, or the one record of a get.
  const told = (tool: string, t: TypeDef, vals: readonly Val[]) => {
    read({
      tool,
      // Every record of one read is of the collection it read.
      seen: exposure(vals, "clear", () => t.id),
      bytes:
        tool === "entities.get" && vals[0]
          ? sizeOf(vals[0])
          : JSON.stringify(vals.map(plain)).length,
      sensitive: vals.some((v) => deepLabel(v).sensitivity === "sensitive"),
    });
  };
  /** A change by the planner's names as the store's: its collection's key, its fields' keys and options' ids. */
  const toStore = (
    c: Change,
    values: Labelled,
  ): { change: Change; values: Labelled; t?: TypeDef } => {
    const name = c.kind === "create" ? c.collection : c.row.collection;
    const t = typeOf(name);
    if (!t) return { change: c, values };
    const fields = (given: Record<string, Cell>) =>
      Object.fromEntries(
        Object.entries(given).map(([k, v]) => {
          const f = isBody(k) ? undefined : fieldByName(t, k);
          return [keyOf(t, k), f ? stored(f, v) : v];
        }),
      );
    const labelled = Object.fromEntries(
      Object.entries(values).map(([k, v]) => {
        const f = isBody(k) ? undefined : fieldByName(t, k);
        return [keyOf(t, k), f ? { ...v, value: stored(f, v.value) } : v];
      }),
    );
    const change: Change =
      c.kind === "create"
        ? { kind: "create", collection: t.key, fields: fields(c.fields) }
        : c.kind === "update"
          ? { kind: "update", row: { ...c.row, collection: t.key }, fields: fields(c.fields) }
          : { kind: "trash", row: { ...c.row, collection: t.key } };
    return { change, values: labelled, t };
  };
  /** A row the store saved, as the turn gives it back: for one in the trash, as it was. */
  const back = (t: TypeDef | undefined, r: StoredRow): StoredRow => {
    if (!t) return r;
    const s = ro.get(r.origin.id);
    if (!s) return { ...r, origin: { ...r.origin, collection: typeName(t) } };
    return turnRow(entityVal(s, t), {
      collection: typeName(t),
      id: r.origin.id,
      version: r.origin.version,
    });
  };

  return {
    shape(name) {
      const t = typeOf(name);
      const inside = t ? inner.shape(t.key) : undefined;
      if (!t || !inside) return undefined;
      const types = store.schema().types;
      const fields: FieldShape[] = t.fields
        .filter((f) => !f.archived && !f.hidden)
        .map((f) => {
          const target = f.relation ? types[f.relation.target] : undefined;
          return {
            key: fieldName(f),
            type: f.type,
            ...(target ? { target: typeName(target) } : {}),
            // An option by its name, as the planner writes it and the old record gave it.
            ...(f.options ? { options: f.options.map((o) => o.name) } : {}),
          };
        });
      const title = t.fields.find((f) => f.id === t.titleField && !f.archived && !f.hidden);
      return {
        ...inside,
        key: typeName(t),
        // The note's text, which the old tools read and wrote as `body`.
        fields: [...fields, { key: "body", type: "longtext" }],
        ...(title ? { title: fieldName(title) } : {}),
      } satisfies CollectionShape;
    },
    async find(q: FindQuery) {
      const t = typeOf(q.collection);
      if (!t) return [];
      const query: FindQuery = {
        ...q,
        collection: t.key,
        where: where(t, q.where),
        sort: q.sort.map((s) => ({ ...s, field: keyOf(t, s.field) })),
      };
      // A record the models may not see is not one the old engine found: ask again for as many more as were left out.
      let got: { val: Val; row: StoredRow }[] = [];
      for (let limit = q.limit; ; ) {
        const rows = await inner.find({ ...query, limit });
        const seen = ro.getMany(rows.map((r) => r.origin.id));
        got = rows.flatMap((r, i) => asRead(t, r, seen[i] ?? null) ?? []);
        if (got.length >= q.limit || rows.length < limit) break;
        limit += q.limit - got.length;
      }
      got = got.slice(0, Math.max(0, q.limit));
      told(
        "entities.query",
        t,
        got.map((g) => g.val),
      );
      return got.map((g) => g.row);
    },
    async get(name, id) {
      const t = typeOf(name);
      const r = t ? await inner.get(t.key, id) : undefined;
      if (!t || !r) return undefined;
      const one = asRead(t, r);
      if (!one) return undefined;
      told("entities.get", t, [one.val]);
      return one.row;
    },
    async aggregate(q: AggregateQuery) {
      const t = typeOf(q.collection);
      if (!t) return [];
      const out = await inner.aggregate({
        ...q,
        collection: t.key,
        where: where(t, q.where),
        ...(q.field === undefined ? {} : { field: keyOf(t, q.field) }),
        ...(q.groupBy === undefined ? {} : { groupBy: keyOf(t, q.groupBy) }),
      });
      read({
        tool: "entities.aggregate",
        seen: [],
        bytes: JSON.stringify(out.map((a) => [a.group ?? null, a.value])).length,
        sensitive: out.some((a) => a.label.sensitivity === "sensitive"),
      });
      return out;
    },
    async apply(change, values) {
      const s = toStore(change, values);
      return back(s.t, await inner.apply(s.change, s.values));
    },
    async applyAll(changes) {
      const all = changes.map((c) => ({ ...c, ...toStore(c.change, c.values) }));
      const saved = await inner.applyAll(all.map(({ t: _t, ...c }) => c));
      return saved.map((r, i) => back(all[i]?.t, r));
    },
  };
}

/**
 * The value a reader or a question gets from the engine, with the notes it was read from (AU-257): each row of the turn
 * in it (an object with the `id` and `type` of a record the turn read) is that record again, each field with the note
 * and field it is (`From`), so the audit says which notes and fields reached it as the old engine's did (`exposure`).
 * Anything else is one value with the label the engine gave it.
 */
export function withOrigins(
  store: UserStore,
  read: ReadonlyMap<string, number>,
  value: Json,
  label: Label,
  derived: boolean,
): Val {
  const types = store.schema().types;
  const walk = (v: Json): Val => {
    if (Array.isArray(v)) return { t: "list", items: v.map(walk), label, derived };
    if (v === null || typeof v !== "object") return { t: "v", value: v, label, derived };
    const id = v.id;
    const version = typeof id === "string" ? read.get(id) : undefined;
    const s = typeof id === "string" && version !== undefined ? store.get(id) : null;
    const t = s ? types[s.entity.type] : undefined;
    if (!s || !t || v.type !== typeName(t))
      return {
        t: "rec",
        fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])),
        label,
        derived,
      };
    const at: From = { e: s.entity.id, v: version as number, t: t.id };
    const fieldOf = (k: string): From => {
      if (k === "id" || k === "type") return at;
      if (k === "body") return { ...at, f: BODY };
      const f = fieldByName(t, k);
      return f ? { ...at, f: f.id } : at;
    };
    return {
      t: "rec",
      fields: Object.fromEntries(
        Object.entries(v).map(([k, x]) => [
          k,
          { t: "v", value: x, label, derived, from: fieldOf(k) } satisfies Val,
        ]),
      ),
      label,
      derived,
    };
  };
  return walk(value);
}
