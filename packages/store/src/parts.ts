/**
 * What an actor is let do in a part of a collection (docs/datos.md §4.5 and §6.6, DT-20): one field, or the records a
 * filter matches, at a level below the collection's own. And the store as somebody with such parts has it (`seenBy`):
 * a field or a record that is not theirs is not in it, so nothing made from it (a list, a search, a count, a sum, an
 * error) can tell that it is there (DT-22). Every way of the store is told apart in `WAYS`: a new one has to say which
 * it is before this compiles.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  ancestors,
  branch,
  type Entity,
  type FieldId,
  newId,
  type Schema,
  searchText,
  type TypeDef,
  type TypeId,
  type Value,
  withTitle,
} from "@boni/entities";
import {
  type DatabaseFilter,
  type FilterItem,
  filterErrors,
  matchesFilters,
  ruleFits,
  wallClock,
} from "@boni/views";
import type { Change } from "./changes.ts";
import { StoreError } from "./errors.ts";
import { type Level, least, PART_LEVELS, type PartLevel, reaches } from "./levels.ts";
import { saysIt } from "./searchText.ts";
import type { LogRow, OpMeta, StoredEntity, UserStore, Writes } from "./store.ts";

/** A record's text, as the store names it among its fields (store.ts `BODY`). */
export const TEXT = "$body";

/**
 * The kind each column of a filter had when it was set. A change of the column that changed values of its records since
 * leaves its mark, «select#12» (`markKinds`): the kind may be the same again and an option be back, not what they held.
 */
export type Kinds = Record<FieldId, string>;

/** One part the owner limited: of its two, `field` (`$body`: its text) or `filter`, the other is null. */
export interface Part {
  id: string;
  actor: string;
  type: TypeId;
  field: FieldId | null;
  /** The views' filter: the records it matches. */
  filter: unknown[] | null;
  /** The kind each column of the filter had when it was set: of another now, it no longer says what it said. */
  kinds: Kinds | null;
  level: PartLevel;
  at: number;
  /** Of that collection alone, not of those inside it: what a guest was not shown of one (access.ts, `Share`). */
  own?: true;
}

/** The day a filter's «hoy» is, and the zone of its date-times. */
export interface Clock {
  today: string;
  zone: string;
}
export const clockAt = (now: number, zone: string): Clock => ({
  today: wallClock(new Date(now).toISOString(), zone).day,
  zone,
});

/** What some actors together are let do in the parts of one collection: the least of theirs. */
export interface Limits {
  /** Whether a field, the text or some records are not theirs to know of. */
  hides: boolean;
  /** Whether some records may not be theirs to know of (which ones, only the records say). */
  hidesRows: boolean;
  field(id: FieldId): Level;
  /** What they may do with a record, by the filters it matches as it is. */
  record(e: Pick<Entity, "values">): Level;
  /** What they may do with a change: the least of the record before it, as it leaves it and each field it writes. */
  change(c: {
    before?: Pick<Entity, "values"> | null;
    after?: Pick<Entity, "values"> | null;
    fields?: readonly FieldId[];
  }): Level;
}

/** What some actors have in each collection, looked up at one moment; null: no part of it is limited for them. */
export type Moment = (type: TypeId) => Limits | null;

/** The parts that hold in a collection: its own and those of every collection it is inside (A-06). */
export const partsIn = (parts: readonly Part[], schema: Schema, type: TypeId): Part[] => {
  if (!parts.length) return [];
  const line = [type, ...ancestors(schema, type)];
  return parts.filter((p) => (p.own ? p.type === type : line.includes(p.type)));
};

/** The conditions of a filter, those of its groups among them. */
const conditionsOf = (
  filter: readonly unknown[],
): { field: string; op: string; value?: unknown }[] =>
  filter.flatMap((r) =>
    typeof r === "object" && r !== null && "rules" in r
      ? conditionsOf(r.rules as unknown[])
      : [r as { field: string; op: string }],
  );

/** The kind each column a filter asks for has: what `filterReads` looks at later. */
export const kindsOf = (filter: readonly unknown[], def: TypeDef | undefined): Kinds =>
  Object.fromEntries(
    conditionsOf(filter).map((r) => [r.field, def?.fields.find((f) => f.id === r.field)?.type]),
  ) as Kinds;

/**
 * The kinds of a filter set over another, `was`: a column asked for in the same words keeps what it had, its marks too,
 * so what is changed in the rest of the filter does not say that this one reads again.
 */
export function kindsOver(
  filter: readonly unknown[],
  def: TypeDef | undefined,
  was: { filter: readonly unknown[]; kinds: Kinds | null } | undefined,
): Kinds {
  const kinds = kindsOf(filter, def);
  if (!was?.kinds) return kinds;
  const before = new Set(conditionsOf(was.filter).map((r) => JSON.stringify(r)));
  for (const r of conditionsOf(filter)) {
    const had = was.kinds[r.field];
    if (had !== undefined && before.has(JSON.stringify(r))) kinds[r.field] = had;
  }
  return kinds;
}

/**
 * What a change of a column does to the filters that ask for it, the models' rules' and the parts' (`filterReads`): one
 * that changed values, or took the column out, marks them with its operation, and its undo takes that mark away.
 */
export function markKinds(
  db: DatabaseSync,
  types: readonly TypeId[],
  field: FieldId,
  { seq, undoes, changed }: { seq: number; undoes?: number; changed: boolean },
): void {
  for (const table of ["ai_rules", "grant_parts"]) {
    const rows = db.prepare(`SELECT id, type, kinds FROM ${table} WHERE kinds IS NOT NULL`).all();
    for (const r of rows as { id: string; type: TypeId; kinds: string }[]) {
      const kinds = JSON.parse(r.kinds) as Kinds;
      const had = kinds[field];
      if (had === undefined) continue;
      const [kind, ...marks] = had.split("#");
      if (marks.includes(String(undoes))) marks.splice(marks.indexOf(String(undoes)), 1);
      else if (changed && types.includes(r.type)) marks.push(String(seq));
      const now = [kind, ...marks].join("#");
      if (now === had) continue;
      db.prepare(`UPDATE ${table} SET kinds = ? WHERE id = ?`).run(
        JSON.stringify({ ...kinds, [field]: now }),
        r.id,
      );
    }
  }
}

/**
 * Whether a filter still says what the owner chose: every column it asks for is there and of the kind it was (its values
 * are others otherwise: an option's name, not its id), no change of it changed what its records hold, and every option it asks for is still in its list.
 */
export function filterReads(
  filter: readonly unknown[],
  kinds: Kinds | null | undefined,
  def: TypeDef | undefined,
): boolean {
  if (!filter.length || filterErrors(filter).length) return false;
  return conditionsOf(filter).every((rule) => {
    const { field, value } = rule;
    const f = def?.fields.find((x) => x.id === field);
    // One in the trash is not there either: a record made since has no way to say what the filter asks for.
    if (!f || f.archived || (kinds && kinds[field] !== f.type)) return false;
    // Set while its column was another kind, by a server that did not keep which: only what the rule says is left to tell.
    if (!ruleFits(rule as DatabaseFilter, f.type)) return false;
    const list = f.type === "select" || f.type === "multiselect";
    // One still without its value asks for no option.
    if (!list || typeof value !== "string" || !value) return true;
    return !!f.options?.some((o) => o.id === value);
  });
}

/**
 * The models' rules with no kinds, set by a server from before they were kept: those their columns have now. A value that
 * is an option's id, or a record's, in a column that holds none says that it was made another kind since.
 */
export function fillKinds(db: DatabaseSync, schema: Schema): void {
  const rows = db.prepare("SELECT id, type, filter FROM ai_rules WHERE kinds IS NULL").all();
  for (const r of rows as { id: string; type: TypeId; filter: string }[]) {
    const filter = JSON.parse(r.filter) as unknown[];
    const kinds = kindsOf(filter, schema.types[r.type]);
    for (const { field, value } of conditionsOf(filter)) {
      if (typeof value !== "string") continue;
      if (/^o_/.test(value) && !/select$/.test(kinds[field] ?? "")) kinds[field] = "select";
      if (/^e_/.test(value) && kinds[field] !== "relation") kinds[field] = "relation";
    }
    db.prepare("UPDATE ai_rules SET kinds = ? WHERE id = ?").run(JSON.stringify(kinds), r.id);
  }
}

/**
 * Which records a part's filter holds for: `match`, those it matches; or every one. `unread`, for its filter no longer
 * says what the owner chose: a column of it went or was made another kind (its values are others: an option's name, not
 * its id), or an option it asks for was taken out of its list. `unseen`, for it asks for a field hidden (`hidden`) from
 * the same one, or for a link to records that are, and hides nothing itself: which records refuse a change would say
 * what they hold in it. So a part only takes away, whatever becomes of its columns, until he sets it again.
 */
export function partHolds(
  p: Pick<Part, "filter" | "kinds" | "level">,
  def: TypeDef | undefined,
  hidden: ReadonlySet<string>,
): "match" | "unread" | "unseen" {
  if (!p.filter || !filterReads(p.filter, p.kinds, def)) return "unread";
  const asked = conditionsOf(p.filter);
  return p.level !== "none" && asked.some((r) => hidden.has(r.field)) ? "unseen" : "match";
}

/**
 * The fields of a collection that some parts, all those of the same ones, hide, for `partHolds`: those at «nada», and
 * the relations that may name a record that is hidden, which are read without it.
 */
export function hiddenBy(all: readonly Part[], schema: Schema, type: TypeId): Set<string> {
  const none = all.filter((p) => p.level === "none");
  const rows = none.filter((p) => p.filter !== null);
  const links = (schema.types[type]?.fields ?? []).filter(
    ({ relation }) =>
      relation && branch(schema, relation.target).some((t) => partsIn(rows, schema, t).length > 0),
  );
  return new Set([
    ...partsIn(none, schema, type).flatMap((p) => p.field ?? []),
    ...(rows.length ? links.map((f) => f.id) : []),
  ]);
}

/** What the parts that hold in a collection (`partsIn`) let do in it; `hidden`: `hiddenBy`. */
export function limitsOf(
  parts: readonly Part[],
  def: TypeDef | undefined,
  clock: Clock,
  hidden: ReadonlySet<string>,
): Limits {
  const fields = new Map<FieldId, Level>();
  const rules: { filter: FilterItem[]; level: Level }[] = [];
  for (const p of parts)
    if (p.field !== null) fields.set(p.field, least(fields.get(p.field) ?? "admin", p.level));
    else {
      const some = partHolds(p, def, hidden) === "match";
      rules.push({ filter: some ? (p.filter as FilterItem[]) : [], level: p.level });
    }
  const types = new Map(def?.fields.map((f) => [f.id, f.type]));
  const typeOf = (id: string) => types.get(id);
  const field = (id: FieldId): Level => fields.get(id) ?? "admin";
  const record = (e: Pick<Entity, "values">): Level =>
    least(
      ...rules.flatMap((r) =>
        matchesFilters(e.values, typeOf, r.filter, clock, "match") ? r.level : [],
      ),
    );
  const hidesRows = rules.some((r) => r.level === "none");
  return {
    hides: hidesRows || [...fields.values()].includes("none"),
    hidesRows,
    field,
    record,
    change: ({ before, after, fields: written = [] }) =>
      least(
        ...(before ? [record(before)] : []),
        ...(after ? [record(after)] : []),
        ...written.map(field),
      ),
  };
}

/**
 * How each way of the store is for somebody with hidden parts: `seen`, answered here without them; `same`, it says
 * nothing of a record's contents, or it writes, and every write goes by `guard`; `shut`, it gives contents whole and
 * nothing that reads for somebody needs it.
 */
const WAYS: Record<keyof UserStore, "seen" | "same" | "shut"> = {
  zone: "same",
  schema: "seen",
  applySchema: "same",
  asNow: "same",
  columnsThen: "same",
  optionsWere: "same",
  moveType: "same",
  create: "seen",
  misfit: "seen",
  update: "seen",
  remove: "seen",
  restore: "seen",
  purge: "same",
  get: "seen",
  list: "seen",
  entities: "seen",
  retype: "seen",
  still: "same",
  batch: "same",
  rehearse: "same",
  lastChange: "same",
  count: "seen",
  stamp: "seen",
  findByValue: "seen",
  findByTitle: "seen",
  // The owner's own devices ask it, for what a mention named (task 341): it says titles of before.
  titledBefore: "shut",
  learnTitles: "same",
  linksTo: "seen",
  search: "seen",
  // For the owner's own devices alone: no assistant nor automation finds a conversation by it (task 333).
  searchTalk: "shut",
  toIndexAgain: "same",
  version: "same",
  versionAt: "same",
  changesSince: "shut",
  touchedSince: "shut",
  changes: "seen",
  undo: "same",
  changedSince: "same",
  undoRun: "same",
  runUndoable: "same",
  runOps: "same",
  runsTouched: "same",
  bodyVersions: "shut",
  readQuery: "shut",
  log: "seen",
  handOpsOnRun: "shut",
  handOps: "shut",
  typesOf: "seen",
  logPage: "seen",
  recentOps: "seen",
  aiAccess: "same",
  aiFloor: "same",
  access: "same",
  aiClosedAt: "same",
  setAiAccess: "same",
  aiDefault: "same",
  aiOwn: "same",
  aiOpens: "same",
  setAiDefault: "same",
  aiRules: "same",
  setAiRule: "same",
  removeAiRule: "same",
  zones: "same",
  setZone: "same",
  putFile: "same",
  getFile: "same",
  fileInfo: "same",
  fileWriter: "same",
  fileChunks: "same",
  setting: "same",
  setSetting: "same",
  backupTo: "shut",
  copyTo: "shut",
  files: "same",
  history: "same",
  journal: "same",
  audit: "same",
  onClose: "same",
  close: "shut",
  merge: "seen",
  unseen: "seen",
  writersSince: "shut",
  putSince: "shut",
  changedAfter: "shut",
  madeWith: "shut",
  heldAt: "shut",
  actorsSince: "shut",
  undoBy: "shut",
  // What a device's copy is made from: only the owner's own devices have one, and nobody limits those (§11).
  changeMark: "shut",
  touched: "shut",
  wholeOf: "shut",
  sizeOf: "shut",
  recast: "shut",
  // What Boni records by itself has a level of its own for each assistant, and the server asks it (§6.5).
  observations: "shut",
};

const without = <T>(o: Readonly<Record<string, T>>, gone: (k: string) => boolean) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !gone(k)));

/**
 * The store as whoever has these limits has it, over `under`: read at each call, so a change of a level applies at once.
 * `at`: the limits now. What they write goes by them too, whoever the store's own floor takes as its author
 * (`Access.guard`): a function an assistant calls writes with the assistant's levels as well (DT-21).
 */
export function seenBy(under: UserStore, at: () => Moment): Partial<UserStore> {
  /** The limits at one moment, and which records are not theirs: each looked at once in a reading of many. */
  const look = () => {
    const moment = at();
    const known = new Map<TypeId, Limits | null>();
    const limits: Moment = (type) => {
      if (!known.has(type)) known.set(type, moment(type));
      return known.get(type) ?? null;
    };
    const types = under.schema().types;
    /** The relations of a collection that may name a record that is hidden. */
    const links = new Map<TypeId, FieldId[]>();
    const relationsOf = (type: TypeId): FieldId[] => {
      let own = links.get(type);
      if (!own) {
        own = (types[type]?.fields ?? []).flatMap((f) =>
          f.relation && branch({ types }, f.relation.target).some((t) => limits(t)?.hidesRows)
            ? [f.id]
            : [],
        );
        links.set(type, own);
      }
      return own;
    };
    const rows = new Map<string, boolean>();
    const shut = ({ entity }: StoredEntity): boolean => {
      let is = rows.get(entity.id);
      if (is === undefined) {
        const l = limits(entity.type);
        is = !!l?.hidesRows && l.record(entity) === "none";
        rows.set(entity.id, is);
      }
      return is;
    };
    /** Whether a record is not theirs to know of. */
    const hidden = (id: string): boolean => {
      const is = rows.get(id);
      if (is !== undefined) return is;
      const s = under.get(id, { body: false });
      return !!s && shut(s);
    };
    /** A relation's value without the records that are hidden. */
    const linked = (v: Value): Value => {
      if (Array.isArray(v)) {
        const left = (v as string[]).filter((id) => !hidden(id));
        return left.length ? left : null;
      }
      return typeof v === "string" && hidden(v) ? null : v;
    };
    const gone = (type: TypeId, field: string) => limits(type)?.field(field) === "none";
    /** Values by field, or labels, without what is hidden of them. */
    const values = <T>(type: TypeId, o: Readonly<Record<string, T>>): Record<string, T> => {
      const out = without(o, (f) => gone(type, f));
      for (const f of relationsOf(type))
        if (f in out) {
          const v = linked(out[f] as Value);
          if (v === null) delete out[f];
          else out[f] = v as T;
        }
      return out;
    };
    /**
     * The labels of what is left of a record's values: nor that of a link that may name a hidden record and says none,
     * which would tell it from one never written.
     */
    const labelled = <T>(
      type: TypeId,
      labels: Readonly<Record<string, T>>,
      left: Readonly<Record<string, unknown>>,
    ) => {
      const links = relationsOf(type);
      return without(labels, (f) => gone(type, f) || (!(f in left) && links.includes(f)));
    };
    /** A record without what is hidden of it; null when it is hidden itself. */
    const seen = (s: StoredEntity | null): StoredEntity | null => {
      if (!s) return null;
      const { type } = s.entity;
      const l = limits(type);
      if (!l?.hides && !relationsOf(type).length) return s;
      if (shut(s)) return null;
      const { body, ...entity } = s.entity;
      const own = values(type, entity.values);
      return {
        entity: {
          ...entity,
          values: own,
          ...(body === undefined || gone(type, TEXT) ? {} : { body }),
        },
        labels: labelled(type, s.labels, own),
      };
    };
    /** Those of a list that are theirs, whole: all looked at first, so a relation among them asks for none again. */
    const open = (all: readonly StoredEntity[]) => all.filter((s) => !shut(s));
    const many = (all: readonly StoredEntity[]) => open(all).flatMap((s) => seen(s) ?? []);
    /** Whether some of a collection's records, or of those inside it, may be hidden. */
    const rowsHidden = (type: TypeId) => !!limits(type)?.hidesRows;
    let hides: boolean | undefined;
    /** Whether anything of any collection is hidden. */
    const someHides = () => {
      hides ??= Object.keys(types).some((t) => limits(t)?.hides);
      return hides;
    };
    return {
      limits,
      hidden,
      linked,
      gone,
      values,
      labelled,
      seen,
      open,
      many,
      rowsHidden,
      someHides,
      types,
    };
  };
  type Look = ReturnType<typeof look>;

  /**
   * What a search finds by what is not hidden alone. The index holds a record's texts together, so one with a hidden
   * text is looked at again in what is left of it; and with something hidden their order is not the index's rank, which
   * counts every word there is: those with the words in the title first, each part by the last changed.
   */
  const search: UserStore["search"] = (text, o = {}) => {
    const l = look();
    const line = o.type ? [o.type] : (o.types ?? Object.keys(l.types));
    if (!line.some((t) => l.limits(t)?.hides)) return under.search(text, o);
    const all = (where: "title" | undefined) =>
      under.search(text, {
        ...(o.type ? { type: o.type } : o.types ? { types: o.types } : {}),
        ...(where ? { in: where } : {}),
        limit: Number.MAX_SAFE_INTEGER,
      });
    const kept = (s: StoredEntity, inTitle: boolean): boolean => {
      const own = l.seen(s);
      const { id, type } = s.entity;
      if (!own || !l.limits(type)?.hides) return !!own;
      const def = l.types[type];
      if (inTitle) return !l.gone(type, def?.titleField ?? "");
      if (!def || ![TEXT, ...def.fields.map((f) => f.id)].some((f) => l.gone(type, f))) return true;
      // In what is left of it, as the index would hold it (searchText.ts).
      const body = l.gone(type, TEXT) ? "" : under.get(id)?.entity.body;
      const fields = def.fields.filter((f) => !l.gone(type, f.id));
      const title = l.gone(type, def.titleField) ? "" : own.entity.values[def.titleField];
      const left = searchText({ ...def, fields }, own.entity.values, body);
      return saysIt(text, withTitle(String(title ?? ""), left));
    };
    /** The first `most` of those found that are theirs, by the last changed: no more are looked at. */
    const last = (ids: readonly string[], inTitle: boolean, most: number) => {
      const found = ids
        .flatMap((id) => under.get(id, { body: false }) ?? [])
        .sort(
          (a, b) => b.entity.updated - a.entity.updated || (a.entity.id < b.entity.id ? -1 : 1),
        );
      const out: string[] = [];
      for (const s of found) {
        if (out.length >= most) break;
        if (kept(s, inTitle)) out.push(s.entity.id);
      }
      return out;
    };
    const limit = o.limit ?? 50;
    const titled = last(all("title"), true, limit);
    if (o.in === "title" || titled.length >= limit) return titled;
    const had = new Set(titled);
    const rest = all(undefined).filter((id) => !had.has(id));
    return [...titled, ...last(rest, false, limit - titled.length)];
  };

  /** Whether a record was hidden before and after each of its operations: what it held then is not told either. */
  const once = (l: Look, s: StoredEntity) => {
    const limits = l.limits(s.entity.type);
    const out = new Map<number, { before: boolean; after: boolean }>();
    let values: Record<string, Value> = { ...s.entity.values };
    for (const r of limits?.hidesRows ? under.log({ target: s.entity.id }).reverse() : []) {
      const after = limits?.record({ values }) === "none";
      const was = (r.before as { values?: Record<string, Value> } | null)?.values;
      values = { ...values, ...was };
      out.set(r.seq, { before: limits?.record({ values }) === "none", after });
    }
    return out;
  };
  /** The collection a record was in before and after each of its operations, from the one it is in. */
  const typesWere = (id: string, type: TypeId) => {
    const out = new Map<number, { before: TypeId; after: TypeId }>();
    let now = type;
    for (const r of under.log({ target: id }).reverse()) {
      const before = (r.before as { type?: TypeId } | null)?.type ?? now;
      out.set(r.seq, { before, after: now });
      now = before;
    }
    return out;
  };
  /** The operations given, without what is hidden: none of a record that is hidden now, nor of when it was. */
  const told = (l: Look, rows: readonly LogRow[]): LogRow[] => {
    const known = new Map<string, ReturnType<typeof once>>();
    const were = new Map<string, ReturnType<typeof typesWere>>();
    return rows.flatMap((row) => toldOne(l, row, known, were) ?? []);
  };
  const toldOne = (
    l: Look,
    row: LogRow,
    known: Map<string, ReturnType<typeof once>>,
    were: Map<string, ReturnType<typeof typesWere>>,
  ): LogRow | null => {
    if (row.kind === "schema") return null;
    const s = under.get(row.target, { body: false });
    if (!s) return row;
    const { type } = s.entity;
    const own = l.seen(s);
    // The collections it was in: what one of them had hidden stays so once it is moved out.
    let of = were.get(row.target);
    if (!of) {
      of = l.someHides() ? typesWere(row.target, type) : new Map();
      were.set(row.target, of);
    }
    const at = of.get(row.seq) ?? { before: type, after: type };
    const same = [at.before, at.after].every((t) => t === type || !l.limits(t)?.hides);
    if (own === s && !l.rowsHidden(type) && same) return row;
    if (!own) return null;
    let then = known.get(row.target);
    if (!then) {
      then = once(l, s);
      known.set(row.target, then);
    }
    const was = then.get(row.seq);
    if (was?.after) return null;
    const side = (x: unknown, type: TypeId): unknown => {
      if (!x || typeof x !== "object") return x;
      const { values, labels, body, entity, ...rest } = x as Record<string, unknown>;
      const held = values ?? (entity as { values?: unknown } | undefined)?.values ?? {};
      const left = l.values(type, held as Record<string, Value>);
      return {
        ...rest,
        ...(values ? { values: left } : {}),
        ...(labels ? { labels: l.labelled(type, labels as Record<string, unknown>, left) } : {}),
        ...(body === undefined || l.gone(type, TEXT) ? {} : { body }),
        ...(entity ? { entity: side(entity, type) } : {}),
      };
    };
    // Its label is every field's together: it would say of the hidden ones where they came from.
    return {
      ...row,
      before: was?.before ? null : side(row.before, at.before),
      after: side(row.after, at.after),
      label: null,
    };
  };

  let made: { of: Schema; key: string; schema: Schema } | null = null;
  const schema = (): Schema => {
    const of = under.schema();
    const limits = at();
    const gone = new Set<string>();
    for (const t of Object.values(of.types)) {
      const l = limits(t.id);
      if (!l?.hides) continue;
      for (const f of t.fields) if (l.field(f.id) === "none") gone.add(`${t.id} ${f.id}`);
    }
    if (!gone.size) return of;
    const key = [...gone].join();
    if (made?.of === of && made.key === key) return made.schema;
    const types = Object.fromEntries(
      Object.entries(of.types).map(([id, t]) => {
        const has = (f: string) => !gone.has(`${id} ${f}`);
        const fields = t.fields
          .filter((f) => has(f.id))
          .map((f) => {
            const { relation } = f;
            if (!relation?.inverse || !gone.has(`${relation.target} ${relation.inverse}`)) return f;
            return { ...f, relation: { target: relation.target, many: relation.many } };
          });
        const roles = t.roles && {
          roles: Object.fromEntries(Object.entries(t.roles).filter(([, f]) => has(String(f)))),
        };
        return [id, { ...t, fields, ...roles }];
      }),
    );
    made = { of, key, schema: { types } };
    return made.schema;
  };

  const refuse = (type: TypeId): never => {
    throw new StoreError("forbidden", `not with this part of "${type}"`);
  };
  /** A record's writer has it before it: one that is hidden is not there. */
  const mine = (l: Look, id: string): StoredEntity | null => {
    const s = under.get(id, { body: false });
    if (s && !l.seen(s)) throw new StoreError("not-found", `no entity "${id}"`);
    return s;
  };
  /**
   * What is written, as the store takes it, when their levels let it: a field that is hidden is none, a record that is
   * hidden cannot be named, and the hidden ones a list had stay in it.
   */
  const write = (l: Look, type: TypeId, writes: Writes, before: StoredEntity | null): Writes => {
    const def = l.types[type];
    const limits = l.limits(type);
    const out: Writes = {};
    for (const [field, w] of Object.entries(writes)) {
      if (l.gone(type, field)) throw new StoreError("invalid", `no field "${field}" in "${type}"`);
      const relation = def?.fields.find((f) => f.id === field)?.relation;
      if (!relation) {
        out[field] = w;
        continue;
      }
      const had = before?.entity.values[field];
      const ids = (Array.isArray(w.value) ? w.value : [w.value]).filter(
        (x): x is string => typeof x === "string",
      );
      const unknown = ids.find((id) => l.hidden(id));
      if (unknown !== undefined)
        throw new StoreError(
          "invalid",
          `${def?.fields.find((f) => f.id === field)?.key}: no ${relation.target} "${unknown}"`,
        );
      const kept = Array.isArray(had) ? (had as string[]).filter((id) => l.hidden(id)) : [];
      out[field] = kept.length ? { ...w, value: [...ids, ...kept] } : w;
    }
    if (limits) {
      const values = { ...before?.entity.values };
      for (const [f, w] of Object.entries(out)) if (f !== TEXT) values[f] = w.value as Value;
      const level = limits.change({
        before: before?.entity,
        after: { values },
        fields: Object.keys(out),
      });
      if (!reaches(level, "write")) refuse(type);
    }
    return out;
  };
  /** A record just written, as its writer has it. */
  const back = (s: StoredEntity): StoredEntity =>
    look().seen(s) ?? { entity: { ...s.entity, values: {}, body: undefined }, labels: {} };
  const whole = (l: Look, id: string, meta: OpMeta) => {
    const s = mine(l, id);
    const level = s && l.limits(s.entity.type)?.change({ before: s.entity });
    if (s && level && !meta.accepted && !reaches(level, "write")) refuse(s.entity.type);
  };

  const own: Partial<UserStore> = {
    schema,
    get: (id, o) => look().seen(under.get(id, o)),
    list: (type, o) => look().many(under.list(type, o)),
    entities(type, o) {
      const l = look();
      return under
        .entities(type, o)
        .flatMap((entity) => l.seen({ entity, labels: {} })?.entity ?? []);
    },
    count: (type) => {
      const l = look();
      return l.rowsHidden(type)
        ? l.open(under.list(type, { body: false })).length
        : under.count(type);
    },
    stamp(type) {
      const l = look();
      if (!l.rowsHidden(type)) return under.stamp(type);
      const all = l.open(under.list(type, { body: false, includeDeleted: true }));
      return {
        count: all.filter((s) => s.entity.deleted === undefined).length,
        updated: Math.max(0, ...all.map((s) => Math.max(s.entity.updated, s.entity.deleted ?? 0))),
      };
    },
    findByValue(field, value) {
      const l = look();
      return under
        .findByValue(field, value)
        .filter((x) => !l.gone(x.type, field) && !l.hidden(x.id));
    },
    findByTitle(title) {
      const l = look();
      return under
        .findByTitle(title)
        .filter((x) => !l.gone(x.type, l.types[x.type]?.titleField ?? "") && !l.hidden(x.id));
    },
    linksTo(id) {
      const l = look();
      if (l.hidden(id)) return [];
      return under.linksTo(id).filter(({ src, field }) => {
        const s = l.seen(under.get(src, { body: false }));
        return s !== null && !l.gone(s.entity.type, field);
      });
    },
    typesOf(ids) {
      const l = look();
      return new Map(
        [...under.typesOf(ids)].filter(([id, t]) => !l.rowsHidden(t) || !l.hidden(id)),
      );
    },
    search,
    misfit(type, field, value, id) {
      const l = look();
      if (l.gone(type, field)) return `no field "${field}" in "${type}"`;
      const ids = Array.isArray(value) ? value : [value];
      const relation = l.types[type]?.fields.find((f) => f.id === field)?.relation;
      const unknown = relation && ids.find((x) => typeof x === "string" && l.hidden(x));
      return unknown ? `no ${relation.target} "${unknown}"` : under.misfit(type, field, value, id);
    },
    create(type, writes, meta, id) {
      return back(
        under.create(type, meta.accepted ? writes : write(look(), type, writes, null), meta, id),
      );
    },
    update(id, writes, meta, expected) {
      const l = look();
      const s = mine(l, id);
      const own = s && !meta.accepted ? write(l, s.entity.type, writes, s) : writes;
      return back(under.update(id, own, meta, expected));
    },
    remove(id, meta) {
      whole(look(), id, meta);
      under.remove(id, meta);
    },
    restore(id, meta) {
      whole(look(), id, meta);
      under.restore(id, meta);
    },
    retype(id, type, meta, writes) {
      const l = look();
      whole(l, id, meta);
      const own = writes && !meta.accepted ? write(l, type, writes, null) : writes;
      return back(under.retype(id, type, meta, own));
    },
    merge(id, writes, meta, read, o) {
      const l = look();
      const s = mine(l, id);
      const own = s && !meta.accepted ? write(l, s.entity.type, writes, s) : writes;
      const done = under.merge(id, own, meta, read, o);
      const { type } = done.stored.entity;
      const open = (f: string) => !l.gone(type, f);
      return {
        stored: back(done.stored),
        // For the owner's inbox, whole: their writer is told the fields alone.
        clashes: done.clashes,
        joined: done.joined.filter(open),
        asRead: done.asRead.filter(open),
        unseen: done.unseen.filter(open),
      };
    },
    unseen(id, read, mine) {
      const l = look();
      const type = under.typesOf([id]).get(id);
      return under.unseen(id, read, mine).filter((f) => !type || !l.gone(type, f));
    },
    changes(q) {
      const got = under.changes(q);
      const l = look();
      const changes = got.changes.flatMap((c): Change[] => {
        if (!l.limits(c.type)?.hides) return [c];
        if (l.hidden(c.target)) return [];
        const fields = c.fields.filter((f) => !l.gone(c.type, f));
        const body = c.body && !l.gone(c.type, TEXT);
        const nothing = c.kind === "update" && !fields.length && !body && !c.moved;
        return nothing ? [] : [{ ...c, fields, body }];
      });
      return { ...got, changes };
    },
    recentOps(limit, after) {
      const l = look();
      return under.recentOps(limit, after).filter((op) => {
        const type = under.typesOf([op.target]).get(op.target);
        if (!type || !l.limits(type)?.hides) return true;
        if (l.hidden(op.target)) return false;
        if (op.kind !== "update") return true;
        // A change of hidden fields alone is none.
        const c = under.changes({ after: op.seq - 1, limit: 1 }).changes[0];
        const own = c?.fields.some((f) => !l.gone(type, f)) || c?.moved;
        return !!own || (!!c?.body && !l.gone(type, TEXT));
      });
    },
    log(q = {}) {
      const l = look();
      return told(l, under.log(q));
    },
    logPage(after, limit) {
      const l = look();
      return told(l, under.logPage(after, limit));
    },
  };
  for (const [name, way] of Object.entries(WAYS))
    if (way === "shut")
      Object.assign(own, {
        [name]: () => {
          throw new StoreError("forbidden", `${name} is not for who has something hidden`);
        },
      });
    else if ((way === "seen") !== name in own) throw new Error(`${name} is not said as it is`);
  return own;
}

/** Its migration. It may run again on a database that has it: a test rewinds the version. */
export function partsMigration(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS grant_parts (
     id TEXT PRIMARY KEY, actor TEXT NOT NULL, type TEXT NOT NULL,
     field TEXT, filter TEXT, kinds TEXT,
     level TEXT NOT NULL CHECK (level IN ('none', 'read', 'propose')),
     at INTEGER NOT NULL, by TEXT NOT NULL,
     CHECK ((field IS NULL) <> (filter IS NULL))
   ) WITHOUT ROWID;
   CREATE INDEX IF NOT EXISTS grant_parts_actor ON grant_parts(actor);
   CREATE UNIQUE INDEX IF NOT EXISTS grant_parts_field ON grant_parts(actor, type, field)
     WHERE field IS NOT NULL;
   DROP VIEW IF EXISTS permissions;
   CREATE VIEW permissions AS
     SELECT 'models' AS actor, type, NULL AS field, NULL AS filter,
       CASE level WHEN 'visible' THEN 'admin' WHEN 'opaque' THEN 'know' ELSE 'none' END AS level,
       level = 'private' AS locked FROM ai_access
     UNION ALL SELECT 'models', type, NULL, filter,
       CASE level WHEN 'visible' THEN 'admin' WHEN 'opaque' THEN 'know' ELSE 'none' END,
       level = 'private' FROM ai_rules
     UNION ALL SELECT actor, type, NULL, NULL, level, 0 FROM grants
     UNION ALL SELECT actor, type, field, filter, level, 0 FROM grant_parts;`);
}

/** The parts of a store, kept beside its grants (access.ts, which says who may set them). */
export function openParts(
  db: DatabaseSync,
  o: {
    now: () => number;
    schema: () => Schema;
    zone: () => string;
    /** What an actor has hidden with no row of its own here: what a guest was not shown (access.ts, `Share`). */
    also: (actor: string) => Part[];
  },
) {
  const row = (r: unknown): Part => {
    const { filter, kinds, ...p } = r as Omit<Part, "filter" | "kinds"> & {
      filter: string | null;
      kinds: string | null;
    };
    return {
      ...p,
      filter: filter === null ? null : (JSON.parse(filter) as unknown[]),
      kinds: kinds === null ? null : (JSON.parse(kinds) as Kinds),
    };
  };
  const COLUMNS = "id, actor, type, field, filter, kinds, level, at";
  const some = db.prepare("SELECT 1 FROM grant_parts LIMIT 1");
  const ofActor = db.prepare(`SELECT ${COLUMNS} FROM grant_parts WHERE actor = ?`);
  const of = (actors: readonly string[]): Part[] => {
    const rows = some.get() !== undefined;
    return [...new Set(actors)].flatMap((a) => [
      ...(rows ? ofActor.all(a).map(row) : []),
      ...o.also(a),
    ]);
  };

  const parts = {
    list: (): Part[] =>
      db.prepare(`SELECT ${COLUMNS} FROM grant_parts ORDER BY type, actor, id`).all().map(row),
    of,
    /** What these actors are let do in the parts of each collection, now. */
    moment(actors: readonly string[]): Moment {
      const mine = of(actors);
      if (!mine.length) return () => null;
      const schema = o.schema();
      const clock = clockAt(o.now(), o.zone());
      return (type) => {
        const here = partsIn(mine, schema, type);
        if (!here.length) return null;
        return limitsOf(here, schema.types[type], clock, hiddenBy(mine, schema, type));
      };
    },
    /** Whether something of a collection, or of one inside it, is limited for an actor: its columns are not its to change. */
    touch(actor: string, type: TypeId): boolean {
      const mine = of([actor]);
      if (!mine.length) return false;
      const schema = o.schema();
      return branch(schema, type).some((t) => partsIn(mine, schema, t).length > 0);
    },
    /** Whether a record keeps, moved from one collection to another, every part it was held to. */
    kept(actor: string, from: TypeId, to: TypeId): boolean {
      const mine = of([actor]);
      if (!mine.length) return true;
      const schema = o.schema();
      const there = partsIn(mine, schema, to);
      return partsIn(mine, schema, from).every((p) => there.includes(p));
    },
    /** `kinds`: of one that stays as it was set (another level, or brought from an export); else, those of now. */
    set(
      p: Omit<Part, "id" | "at" | "kinds"> & { id?: string; kinds?: Part["kinds"] },
      by: string,
    ): string {
      const bad = (why: string) => new StoreError("invalid", why);
      const t = o.schema().types[p.type];
      if (!t) throw new StoreError("not-found", `no type ${p.type}`);
      if (t.system) throw bad(`"${p.type}" is one of Boni's own types`);
      if (!PART_LEVELS.includes(p.level)) throw bad(`bad level ${p.level}`);
      if ((p.field === null) === (p.filter === null)) throw bad("a part is a field or a filter");
      if (p.field !== null && p.field !== TEXT) {
        // One archived too: its values are still in the records.
        if (!t.fields.some((f) => f.id === p.field))
          throw new StoreError("not-found", `no field ${p.field}`);
        // Without its title a record is nothing to show: for that, a level of the whole collection.
        if (p.field === t.titleField && p.level === "none")
          throw bad("the title is not hidden alone");
      }
      if (p.filter !== null) {
        if (!Array.isArray(p.filter) || !p.filter.length || filterErrors(p.filter).length)
          throw bad("a part needs 1 to 20 conditions");
        const missing = conditionsOf(p.filter).some((r) => !t.fields.some((f) => f.id === r.field));
        // As it was, it keeps its filter and holds for every record (`partHolds`).
        if (missing && !p.kinds) throw new StoreError("not-found", "no such field in a filter");
      }
      const was = p.id
        ? (db
            .prepare("SELECT actor, type, filter, kinds FROM grant_parts WHERE id = ?")
            .get(p.id) as
            | { actor: string; type: string; filter: string | null; kinds: string | null }
            | undefined)
        : p.field !== null
          ? (db
              .prepare(
                "SELECT id, actor, type FROM grant_parts WHERE actor = ? AND type = ? AND field = ?",
              )
              .get(p.actor, p.type, p.field) as
              | { id: string; actor: string; type: string }
              | undefined)
          : undefined;
      if (p.id && (was?.actor !== p.actor || was.type !== p.type))
        throw new StoreError("not-found", `no part ${p.id}`);
      const over =
        was && "filter" in was && was.filter && was.kinds
          ? { filter: JSON.parse(was.filter) as unknown[], kinds: JSON.parse(was.kinds) as Kinds }
          : undefined;
      const id =
        p.id ?? (was as { id?: string } | undefined)?.id ?? `g${newId("o", o.now()).slice(1)}`;
      db.prepare(
        `INSERT INTO grant_parts (id, actor, type, field, filter, kinds, level, at, by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET field = excluded.field, filter = excluded.filter, kinds = excluded.kinds,
             level = excluded.level, at = excluded.at, by = excluded.by`,
      ).run(
        id,
        p.actor,
        p.type,
        p.field,
        p.filter && JSON.stringify(p.filter),
        p.filter && JSON.stringify(p.kinds ?? kindsOver(p.filter, t, over)),
        p.level,
        o.now(),
        by,
      );
      return id;
    },
    remove(id: string): void {
      if (!db.prepare("DELETE FROM grant_parts WHERE id = ?").run(id).changes)
        throw new StoreError("not-found", `no part ${id}`);
    },
    /**
     * What held in one collection held in another too, for every actor or for one: who takes a collection out of a
     * limited one, or copies its records, opens nothing. A field the other has not is left out; a filter stays, and one
     * it cannot read there closes all (`limitsOf`).
     */
    carry(from: TypeId, to: TypeId, by: string, actor?: { from: string; to: string }): void {
      const all = parts.list();
      const def = o.schema().types[to];
      const same = (a: Part, b: Omit<Part, "id" | "at">) =>
        a.type === b.type &&
        a.actor === b.actor &&
        a.field === b.field &&
        JSON.stringify(a.filter) === JSON.stringify(b.filter);
      for (const p of all) {
        if (p.type !== from || (actor && p.actor !== actor.from)) continue;
        if (p.field !== null && p.field !== TEXT && !def?.fields.some((f) => f.id === p.field))
          continue;
        const next = { ...p, type: to, actor: actor?.to ?? p.actor };
        const had = all.find((x) => same(x, next));
        const level = least(p.level, had?.level ?? "admin") as PartLevel;
        if (had?.level === level) continue;
        const id = had?.id ?? `g${newId("o", o.now()).slice(1)}`;
        db.prepare(
          `INSERT INTO grant_parts (id, actor, type, field, filter, kinds, level, at, by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by`,
        ).run(
          id,
          next.actor,
          to,
          p.field,
          p.filter && JSON.stringify(p.filter),
          p.kinds && JSON.stringify(p.kinds),
          level,
          o.now(),
          by,
        );
      }
    },
    /** A field that takes another's values is held as that one is, for whoever it was held. */
    carryField(type: TypeId, from: FieldId, to: FieldId, by: string): void {
      for (const p of partsIn(parts.list(), o.schema(), type))
        if (p.field === from) parts.set({ ...p, id: undefined, type, field: to } as never, by);
    },
  };
  return parts;
}
