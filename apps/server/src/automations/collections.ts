/**
 * The engine's `Collections` over the user's store (docs/automatizaciones.md §5.2, §6; phase F14b). F14a ran against
 * a fake; this is the real one, and the only way an automation reaches the saved rows. The engine asks the policy
 * before every call of it (`guard`, effects.ts): this module decides nothing, it reads and writes what it is told.
 *
 * What a read gives:
 * - `shape(key)`: the collection by its key, with each field's key and type (a relation's target by its key); a
 *   collection in the trash (archived), or one of Boni's own (made on each read, outside the schema), is undefined.
 * - Each row with the label of its record (`entityLabel`) and, in `fields`, only the fields whose own label differs
 *   (what the store keeps per field): a value that came from outside stays from outside, field by field (AU-162,
 *   AU-164). Label objects are shared: the rows that have the same one hold one object, so 3,000 rows do not make
 *   3,000 labels.
 * - `origin`: the record's id and the version it was read at; `apply` goes by it (below).
 * - A fixed order: by the query's `sort` (the «Ordenar» step's own `compare`), then by id, so two runs over the same
 *   data give the same rows (AU-12); a turn's, then in the store's order (`storeOrder`), as the old engine's tools.
 * - `related`: a relation holds the related row one level deep (its fields by key), labelled as that row is.
 * - The conditions are the views' filter (`FilterItem`), run by the same code as a view's (`matchesFilters`), with
 *   its operators; `today` is the owner's day in his time zone.
 *
 * How a search reads (A-15): the store has no query by a view's filter, so a search or an aggregate reads the
 * collection once (`list`: one query for the records and one for their labels, each label parsed once), as a view
 * does, and filters, sorts and cuts here; a row is made only for what the limit keeps. Timed with 3,000 rows in its
 * test. A run that searches again reads only what changed since (listed.ts).
 *
 * A row that changed since it was read (docs/datos.md DT-15, DT-16): the change goes in beside what others wrote in other
 * fields. In a field a person wrote meanwhile his value stays and this one waits in the Bandeja (clashes.ts); one
 * another run or assistant wrote refuses the change (`row.changed`), and so does sending the row to the trash.
 *
 * What a write does: `apply` writes the change or nothing, as the actor and device it was made with and in the run it
 * is for, each field with its value's label (AU-170); «trash» sends to the trash (AU-122). A test never calls it
 * (AU-90): the gate answers `tested`.
 */
import {
  type Cell,
  type Change,
  type CollectionShape,
  type Collections,
  compare,
  Denied,
  type FieldLabel,
  type FieldShape,
  type FindQuery,
  type Labelled,
  measure,
  NOT_PERMITTED,
  StepFault,
  type StoredRow,
} from "@boni/automations";
import {
  type FieldDef,
  join,
  type Label,
  optionsCalled,
  plannerMaySee,
  relationIds,
  relationTargets,
  SYSTEM_TYPES,
  type TypeDef,
} from "@boni/entities";
import {
  BODY,
  entityLabel,
  type OpMeta,
  reaches,
  type StoredEntity,
  StoreError,
  type UserStore,
  type Writes,
  wholeOf,
} from "@boni/store";
import { type FilterItem, filterRulesOf, isFilterGroup, matchesFilters } from "@boni/views";
import { offerClashes } from "../clashes.ts";
import { closedLabel, closedRecords } from "./closed.ts";
import { listed } from "./listed.ts";
import type { ReachStore } from "./policy.ts";
import { automationOfLabel, entering, leaving } from "./words.ts";

export interface CollectionsFor {
  /** Who writes: the owner's hand on a test never does; a run for real is F14d's. */
  actor: "user" | "agent";
  device: string | null;
  /** The owner's IANA time zone: the day a condition's «today» is. */
  zone: string;
  /** The label of a field written with no label of its own (never in practice: the gate gives every value's). */
  own: Label;
  /**
   * The run this is for, when it is one for real: every operation it writes carries it in the log, so `undoRun` takes
   * back everything the run saved, each step's change whole (AU-174, AU-185). A test writes nothing and has none.
   */
  run?: string;
  /**
   * The audit action the write being made belongs to, asked at each write: its operations name it, as the agent's
   * old engine names the action of a call that changes something (a turn on the new engine, AU-143).
   */
  action?: () => number | undefined;
  /**
   * A field another wrote since the row was read refuses the change whole, whoever it was: what the owner accepts in
   * the Bandeja is the change he saw, never a part of it.
   */
  strict?: true;
  /**
   * The store whose collections `shape` says, when it is not the one it reads: with the fields the owner keeps from the
   * automation (docs/datos.md §6.6), so a step that names one is refused as he let it, and not as a field that is gone.
   */
  known?: UserStore;
  /**
   * The actors it reads as (DT-21): the automation and those that called it. The policy refuses what they may not do; here,
   * what comes with a row and is not asked of it («Incluir relacionadas», a relation by its name) stays as its id.
   */
  actors?: readonly string[];
  /**
   * Rows the query's `sort` leaves tied stay in the order the store keeps them (created, then as written) instead of
   * by id: a turn on the new engine (AU-143), so «the first row» of a query is the one the old engine's tools gave.
   * Ids follow creation only to the millisecond: rows made in the same one differ (the differential test of AU-230
   * found it).
   */
  storeOrder?: true;
  /**
   * A write may set the note's text by `$body` (the store's `BODY`), as the old engine's tools did: a turn on the new
   * engine, whose rows are the planner's (AU-257), and the note «Crear en la elegida» saves with what a mail asks
   * (`CHOSEN.note`). Any other automation's rows have no text to write (AU-52).
   */
  body?: true;
}

const SYSTEM: ReadonlySet<string> = new Set(SYSTEM_TYPES);
/** Whose description of a collection a planner reads (packages/agent's `schemaView`). */
const OWNER_S: ReadonlySet<string> = new Set(["user", "own", "imported"]);

/**
 * What P29 reads of the store for an AI step's call (AU-166, AU-205; `reachIn`): whether no model may read a
 * collection (its level for models is not `visible`: opaque, restricted or private, `docs/nucleo.md` §7.3), its
 * fields' types by key, and the run's day in `zone`. Each read once per run and collection: one policy is one run.
 * A key that is no collection an automation reaches has no types and is private (nothing reads it).
 */
export function reachStore(store: UserStore, zone: string): ReachStore {
  const levels = new Map<string, boolean>();
  const types = new Map<string, Record<string, string>>();
  const typeOf = (key: string): TypeDef | undefined => {
    const t = Object.values(store.schema().types).find((x) => x.key === key);
    return t && !t.archived && !t.system && !SYSTEM.has(t.id) ? t : undefined;
  };
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return {
    privateTo(key) {
      let closed = levels.get(key);
      if (closed === undefined) {
        const t = typeOf(key);
        closed = !t || (store.aiAccess()[t.id] ?? "visible") !== "visible";
        levels.set(key, closed);
      }
      return closed;
    },
    types(key) {
      let out = types.get(key);
      if (!out) {
        const t = typeOf(key);
        out = Object.fromEntries(
          (t?.fields ?? []).filter((f) => !f.archived).map((f) => [f.key, f.type as string]),
        );
        types.set(key, out);
      }
      return out;
    },
    today: () => day.format(Date.now()),
    zone,
  };
}

/** Whether `id` is a row of the collection with that key, out of the trash. */
export function isRowOf(store: UserStore, id: string, collection: string | undefined): boolean {
  const e = store.get(id)?.entity;
  return !!e && e.deleted === undefined && store.schema().types[e.type]?.key === collection;
}

/**
 * A collection's key by its name as the owner sees it now: what `$col('…')` cites (javascript.ts). Only a collection an
 * automation may reach (`shape` gives it); none when the name is not one, or when two have it.
 */
export function collectionNamed(store: UserStore): (name: string) => string | undefined {
  return (name) => {
    const found = Object.values(store.schema().types).filter(
      (t) => t.name === name && !t.archived && !t.system && !SYSTEM.has(t.id),
    );
    return found.length === 1 ? found[0]?.key : undefined;
  };
}

/** Whether a cell says nothing, for an order. */
const blank = (v: Cell) => v === null || v === "" || (Array.isArray(v) && !v.length);

/** The operators that compare an option or a relation with one of its values. */
const NAMES_ONE: ReadonlySet<string> = new Set(["is", "is_not", "contains", "not_contains"]);

/**
 * A condition on an option or a relation whose value is its name, as a page's button passes it or a person types it in
 * «Ejecutar», read as the id the rows hold (AU-131), as a name is understood everywhere (D-103). An id is left as it is,
 * and so is a name nothing has or that may be several, which then finds nothing.
 */
function byWord(store: UserStore, t: TypeDef, mayRead: (type: string) => boolean) {
  const only = (ids: readonly string[]) => (ids.length === 1 ? ids[0] : undefined);
  return <R extends { field: string; op: string; value?: string | number }>(r: R): R => {
    if (typeof r.value !== "string" || !r.value || !NAMES_ONE.has(r.op)) return r;
    const f = t.fields.find((x) => x.id === r.field);
    if (f?.options?.length) {
      const id = only(optionsCalled(f.options, r.value).map((o) => o.id));
      return id === undefined ? r : { ...r, value: id };
    }
    const target = f?.type === "relation" && f.relation ? f.relation.target : undefined;
    if (!target || !mayRead(target) || store.get(r.value)) return r;
    const targets = relationTargets(store.schema(), target, (type) =>
      mayRead(type) ? store.entities(type, { body: false }) : [],
    );
    const id = only(relationIds(targets, r.value));
    return id === undefined ? r : { ...r, value: id };
  };
}

export function storeCollections(
  store: UserStore,
  who: CollectionsFor,
): Collections & {
  applyAll(
    changes: Parameters<Collections["applyAll"]>[0],
    then?: () => void,
  ): ReturnType<Collections["applyAll"]>;
  /** A record already read, as the row a search would give, in the trash or not; undefined out of an automation's reach. */
  rowOf(e: StoredEntity): StoredRow | undefined;
  /** Whether each record of a collection meets these conditions, as a search would say (AU-113). */
  meets(collection: string, where: readonly FilterItem[]): (e: StoredEntity) => boolean;
} {
  // One object per distinct label, for every row this gives (AU-162: shared, never changed in place).
  const interned = new Map<string, Label>();
  const intern = (l: Label): Label => {
    const k = JSON.stringify(l);
    const had = interned.get(k);
    if (had) return had;
    interned.set(k, l);
    return l;
  };
  const typeByKey = (key: string, from = store): TypeDef | undefined => {
    const t = Object.values(from.schema().types).find((x) => x.key === key);
    return t && !t.archived && !t.system && !SYSTEM.has(t.id) ? t : undefined;
  };
  const live = (t: TypeDef): FieldDef[] => t.fields.filter((f) => !f.archived);
  /**
   * The fields the owner keeps from who it is for (§6.6), which the store it reads is without: a step that names one is
   * told no. Left out in silence, a condition on it would let every row through.
   */
  const kept = wholeOf(store);
  const refused = (t: TypeDef, keys: readonly (string | undefined)[]): void => {
    if (kept === store) return;
    const all = kept.schema().types[t.id]?.fields ?? [];
    if (keys.some((k) => all.some((f) => f.key === k) && !t.fields.some((f) => f.key === k)))
      throw new Denied(NOT_PERMITTED, "the owner does not let it know of a field");
  };
  const mayRead = (type: string) => reaches(store.access.granted(who.actors ?? [], type), "read");
  const keyOfType = (id: string) => store.schema().types[id]?.key;

  // What a package's automation saved, as this one reads it (words.ts, task 302).
  const enters = entering(store, automationOfLabel(who.own));
  /** A record as a row: its fields by key; the record's label, and each field's own where it differs. */
  const rowOf = (t: TypeDef, e: StoredEntity, closed = closedRecords(store)): StoredRow => {
    // One the owner keeps from the models says so in all it gives (AU-166): code computes with it, no model gets it.
    const as = closed(e) ? (l: Label) => closedLabel(enters(l)) : enters;
    const record = intern(as(entityLabel(e) ?? who.own));
    const json: Record<string, Cell> = {};
    const fields: Record<string, FieldLabel> = {};
    for (const f of live(t)) {
      json[f.key] = (e.entity.values[f.id] ?? null) as Cell;
      const had = e.labels[f.id];
      const own = had && as(had);
      if (own && JSON.stringify(own) !== JSON.stringify(record))
        fields[f.key] = { label: intern(own), derived: false };
    }
    return {
      json,
      label: record,
      ...(Object.keys(fields).length ? { fields } : {}),
      origin: { collection: t.key, id: e.entity.id, version: e.entity.version },
    };
  };

  /** Whether a record matches the conditions (field keys turned into the store's ids). */
  const matches = (t: TypeDef, where: readonly FilterItem[]): ((e: StoredEntity) => boolean) => {
    refused(
      t,
      filterRulesOf(where).map((r) => r.field),
    );
    const idOf = new Map(live(t).map((f) => [f.key, f.id]));
    const typeOf = new Map(live(t).map((f) => [f.id, f.type as string]));
    // A condition on a key the collection lacks stays as it is: no id has it, so the views' code leaves it out.
    const rule = <R extends { field: string }>(r: R): R => ({
      ...r,
      field: idOf.get(r.field) ?? r.field,
    });
    const word = byWord(store, t, mayRead);
    const byIds = where.map((x) =>
      isFilterGroup(x) ? { ...x, rules: x.rules.map((r) => word(rule(r))) } : word(rule(x)),
    );
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: who.zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(Date.now());
    return (e) =>
      matchesFilters(e.entity.values, (f) => typeOf.get(f), byIds, { today, zone: who.zone });
  };
  const list = listed(store);
  /**
   * The records that match the conditions, not yet in rows. The values alone: a row is its fields, never its text, which
   * is not read (task 173, A-49: a search of the mail read every mail's text and held the owner's server 27.5 s).
   */
  const matching = (t: TypeDef, where: readonly FilterItem[]): StoredEntity[] =>
    list(t.id).filter(matches(t, where));

  /** «Incluir relacionadas»: each relation holds the row it points to (a list of rows, for one to many). */
  const withRelated = (
    t: TypeDef,
    row: StoredRow,
    closed: (e: StoredEntity) => boolean,
  ): StoredRow => {
    const json = { ...row.json };
    const fields = { ...(row.fields ?? {}) };
    for (const f of live(t)) {
      if (f.type !== "relation" || !f.relation) continue;
      const target = store.schema().types[f.relation.target];
      if (!target || !mayRead(target.id)) continue;
      const one = (id: Cell): StoredRow | null => {
        const e = typeof id === "string" ? store.get(id) : null;
        return e && e.entity.deleted === undefined ? rowOf(target, e, closed) : null;
      };
      const v = json[f.key] ?? null;
      const related = Array.isArray(v) ? v.map(one) : v === null ? null : one(v);
      json[f.key] = Array.isArray(related)
        ? related.map((r) => r?.json ?? null)
        : (related?.json ?? null);
      // The list is one value: one of them from outside or closed to the models, or one field of one, is all of it.
      const labels = new Set(
        [related]
          .flat()
          .filter((r) => r !== null)
          .flatMap((r) => [r.label, ...Object.values(r.fields ?? {}).map((x) => x.label)]),
      );
      const [first, ...others] = labels;
      if (first && (others.length || first !== row.label))
        fields[f.key] = {
          label: others.length ? intern(join(first, ...others)) : first,
          derived: false,
        };
    }
    return { ...row, json, ...(Object.keys(fields).length ? { fields } : {}) };
  };

  const meta = (): OpMeta => ({
    actor: who.actor,
    ...(who.device ? { device: who.device } : {}),
    ...(who.run ? { run: who.run } : {}),
    ...(who.action?.() !== undefined ? { action: who.action() } : {}),
    // «Sí» in the Bandeja: his, whatever he lets the automation do by itself since (DT-21).
    ...(who.strict ? { accepted: true as const } : {}),
  });
  /** What it saves is read by the models later: a package's words are saved as from outside (words.ts, task 302). */
  const leaves = leaving(store);
  const writesOf = (t: TypeDef, fields: Record<string, Cell>, values: Labelled): Writes => {
    const out: Writes = {};
    for (const [key, value] of Object.entries(fields)) {
      if (key === BODY && who.body) {
        out[BODY] = { value, label: leaves(values[key]?.label ?? who.own) };
        continue;
      }
      const f = live(t).find((x) => x.key === key);
      refused(t, [key]);
      if (!f) throw new StepFault(`the collection has no field ${key}`, { code: "other" });
      out[f.id] = { value, label: leaves(values[key]?.label ?? who.own) };
    }
    return out;
  };
  const changedRow = (id: string) =>
    new StepFault(`the row ${id} changed since it was read`, { code: "row.changed" });
  /** The saved record of a row, as it is now, if it is still the version read: `row.changed` otherwise. */
  const current = (row: { collection: string; id: string; version: number }) => {
    const e = store.get(row.id);
    if (!e || e.entity.deleted !== undefined || e.entity.version !== row.version)
      throw changedRow(row.id);
    return e;
  };

  /** One change, inside the caller's transaction: the row as saved (for `trash`, as it was). */
  const one = (change: Change, values: Labelled): StoredRow => {
    const key = change.kind === "create" ? change.collection : change.row.collection;
    const t = typeByKey(key);
    if (!t) throw new StepFault(`no collection ${key}`, { code: "other" });
    if (change.kind === "create")
      return rowOf(t, store.create(t.id, writesOf(t, change.fields, values), meta()));
    if (change.kind === "trash") {
      const before = current(change.row);
      store.remove(before.entity.id, meta());
      return rowOf(t, before);
    }
    const { id, version } = change.row;
    if (!store.get(id, { body: false })) throw changedRow(id);
    try {
      const by = meta();
      const done = store.merge(
        id,
        writesOf(t, change.fields, values),
        by,
        { version },
        who.strict ? { strict: true } : {},
      );
      offerClashes(store, id, done.clashes, by);
      // With something others wrote there, seen by no step, the row is still the one that was read: what the next one
      // does to it goes by that, never over them.
      const seen = done.unseen.length ? version : done.stored.entity.version;
      const row = rowOf(t, {
        ...done.stored,
        entity: { ...done.stored.entity, version: seen },
      });
      const held = [...done.clashes.map((x) => x.field), ...done.joined, ...done.asRead].flatMap(
        (f) => t.fields.find((x) => x.id === f)?.key ?? [],
      );
      return held.length ? { ...row, held } : row;
    } catch (e) {
      if (e instanceof StoreError && e.code === "conflict") throw changedRow(id);
      throw e;
    }
  };

  return {
    rowOf(e) {
      const t = store.schema().types[e.entity.type];
      return t && typeByKey(t.key) === t ? rowOf(t, e) : undefined;
    },
    meets(collection, where) {
      const t = typeByKey(collection);
      return t ? matches(t, where) : () => false;
    },
    shape(key) {
      const t = typeByKey(key, who.known);
      if (!t) return undefined;
      const fields: FieldShape[] = live(t).map((f) => {
        const target = f.relation ? keyOfType(f.relation.target) : undefined;
        // An option's value is its id (AU-52); its name only where a planner may read it (A-01, as `schemaView`).
        const names = (f.options ?? []).filter((o) => plannerMaySee(o.label));
        return {
          key: f.key,
          type: f.type,
          ...(target ? { target } : {}),
          ...(f.relation?.many ? { many: true as const } : {}),
          ...(f.options ? { options: f.options.map((o) => o.id) } : {}),
          ...(names.length
            ? { optionNames: Object.fromEntries(names.map((o) => [o.id, o.name])) }
            : {}),
        };
      });
      // What the collection is for, as the conversation's planner reads it: only what the owner (or Boni, or an import)
      // wrote, never a model's text waiting for him nor one from outside.
      const d = t.description;
      const title = live(t).find((f) => f.id === t.titleField)?.key;
      return {
        key: t.key,
        fields,
        ...(title ? { title } : {}),
        ...(plannerMaySee(t.label) ? { name: t.name } : {}),
        ...(d && OWNER_S.has(d.label.integrity) && plannerMaySee(d.label)
          ? { description: d.text }
          : {}),
      } satisfies CollectionShape;
    },
    async find(q: FindQuery) {
      const t = typeByKey(q.collection);
      if (!t) return [];
      const idOf = new Map(live(t).map((f) => [f.key, f.id]));
      refused(
        t,
        q.sort.map((s) => s.field),
      );
      const sorted = matching(t, q.where).sort((a, b) => {
        for (const s of q.sort) {
          const id = idOf.get(s.field);
          if (id === undefined) continue;
          const x = (a.entity.values[id] ?? null) as Cell;
          const y = (b.entity.values[id] ?? null) as Cell;
          // The rows with nothing there go last in either direction, as in a table (task 220, problem 315).
          const [none, nor] = [blank(x), blank(y)];
          if (none !== nor) return none ? 1 : -1;
          const c = none ? 0 : compare(x, y);
          if (c) return s.direction === "desc" ? -c : c;
        }
        // `sort` is stable: with `storeOrder`, a tie keeps the store's order (`matching` reads it in that order).
        if (who.storeOrder) return 0;
        return a.entity.id < b.entity.id ? -1 : a.entity.id > b.entity.id ? 1 : 0;
      });
      const closed = closedRecords(store);
      const rows = sorted.slice(0, Math.max(0, q.limit)).map((e) => rowOf(t, e, closed));
      return q.related ? rows.map((r) => withRelated(t, r, closed)) : rows;
    },
    async get(collection, id) {
      const t = typeByKey(collection);
      const e = t ? store.get(id) : null;
      if (!t || !e || e.entity.deleted !== undefined || e.entity.type !== t.id) return undefined;
      return rowOf(t, e);
    },
    async aggregate(q) {
      const t = typeByKey(q.collection);
      if (!t) return [];
      const idOf = new Map(live(t).map((f) => [f.key, f.id]));
      refused(t, [q.groupBy, q.field]);
      const rows = matching(t, q.where);
      const groups = new Map<string, StoredEntity[]>();
      const groupId = q.groupBy === undefined ? undefined : idOf.get(q.groupBy);
      for (const e of rows) {
        const g =
          q.groupBy === undefined
            ? ""
            : JSON.stringify(groupId === undefined ? null : (e.entity.values[groupId] ?? null));
        const members = groups.get(g);
        if (members) members.push(e);
        else groups.set(g, [e]);
      }
      if (q.groupBy === undefined && !groups.size) groups.set("", []);
      const fieldId = q.field === undefined ? undefined : idOf.get(q.field);
      const closed = closedRecords(store);
      // What it read: the labels of the fields it counted, summed or grouped by, of every row it read.
      const read = [fieldId, groupId].filter((x): x is string => x !== undefined);
      return [...groups.entries()].map(([g, members]) => {
        const v =
          q.measure === "count"
            ? members.length
            : measure(
                q.measure,
                members.map((e) =>
                  fieldId === undefined ? null : ((e.entity.values[fieldId] ?? null) as Cell),
                ),
              );
        // Of a closed collection, not even that nothing of it was there goes to a model.
        const none =
          (store.aiAccess()[t.id] ?? "visible") === "visible" ? who.own : closedLabel(who.own);
        const labels = members.flatMap((e) => {
          const record = entityLabel(e) ?? who.own;
          const labels = read.length ? read.map((f) => e.labels[f] ?? record) : [record];
          return labels.map((l) => (closed(e) ? closedLabel(enters(l)) : enters(l)));
        });
        return {
          ...(q.groupBy === undefined ? {} : { group: JSON.parse(g) as Cell }),
          value: v,
          label: intern(labels.length ? joinAll(labels) : none),
        };
      });
    },
    fits(change: Change) {
      if (change.kind === "trash") return;
      const t = typeByKey(change.kind === "create" ? change.collection : change.row.collection);
      if (!t) return;
      refused(t, Object.keys(change.fields));
      for (const f of live(t)) {
        if (!Object.hasOwn(change.fields, f.key)) continue;
        const id = change.kind === "update" ? change.row.id : undefined;
        const why = store.misfit(t.id, f.id, change.fields[f.key], id);
        // The store names the row a relation does not find, and what came there may be any text: never repeated.
        if (why !== null)
          throw new StepFault(`${f.key}: ${f.type === "relation" ? "no such row" : why}`, {
            code: "value.type",
            detail: { collection: t.key, field: f.key },
          });
      }
    },
    async apply(change: Change, values: Labelled = {}) {
      return store.batch(() => one(change, values));
    },
    async applyAll(changes, then?: () => void) {
      // One transaction: a change that throws takes back every one before it (AU-174). A row changed earlier in the
      // same call is checked against the version that change left, so two requests for one row apply in order.
      // `then`, in the same transaction after the rows: what else is saved with them (an accepted proposal's page
      // changes, AU-137); if it throws, the rows are taken back too.
      return store.batch(() => {
        const left = new Map<string, number>();
        const saved = changes.map(({ change, values }) => {
          const version = change.kind === "create" ? undefined : left.get(change.row.id);
          const row = one(
            version === undefined || change.kind === "create"
              ? change
              : { ...change, row: { ...change.row, version } },
            values,
          );
          left.set(row.origin.id, row.origin.version);
          return row;
        });
        then?.();
        return saved;
      });
    },
  };
}

function joinAll(labels: readonly Label[]): Label {
  return join(labels[0] as Label, ...labels.slice(1));
}
