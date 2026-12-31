/**
 * What a device wrote without network, as it arrives (docs/datos.md §11.6, DT-47 and DT-48): a row made there with its
 * own id, once; a change that never writes over what another wrote since, field by field; a deletion of what nobody
 * changed meanwhile. What clashes with another person's, or another device's, waits in the Bandeja (clashes.ts), in the
 * same transaction. No clock decides anything, and sending the same twice (its answer was lost) does it once.
 */
import { isDeepStrictEqual } from "node:util";
import { MS_DAY } from "@boni/calendar";
import {
  checkValue,
  type FieldDef,
  type Label,
  label,
  MAX_LONGTEXT,
  rolesOf,
  type TypeDef,
  type Value,
} from "@boni/entities";
import {
  BODY,
  type Clash,
  reaches,
  type Settled,
  type UserStore,
  type Writer,
  type Writes,
} from "@boni/store";
import { textMark } from "@boni/views";
import { changeUnseen, dropUnseen, repeatsOf } from "./calendarStore.ts";
import { offerClashes, offerDrop } from "./clashes.ts";
import {
  changedSince,
  chosenIn,
  DataError,
  getRow,
  markOf,
  meta,
  optionNames,
  ROW_ID,
  removeRow,
  restoreRow,
  trashTypes,
  updateRow,
  userTypes,
  withPart,
  writesOf,
} from "./data.ts";

/** «Cuándo» is one: a day that clashed never goes in with the hour of another. */
const WHEN = ["date", "time", "endTime", "endDate", "start", "end"] as const;

/** What a request with `offer` is answered, beside the row as it is now. */
export interface Offered {
  row: {
    id: string;
    type: string;
    values: Record<string, Value>;
    created: number;
    updated: number;
    body?: string;
    bodyMark?: string;
  };
  /** The changes of the log that are this write (now, or when it came before): the device's own, for its deletions. */
  own: number[];
  /** The fields that clashed: what is there stays, and the device's waits in the Bandeja. */
  clashed?: string[];
  /** What did not go in, still the device's to keep: columns the row has not, or values they do not take. */
  not?: {
    fields: string[];
    name: string;
    /**
     * How each is called, in which collection; `gone`: it was deleted there, and «Restaurar» brings it back;
     * `said`: the names of the options chosen, which the column has no more.
     */
    columns: Record<string, { type: string; name: string; gone?: true; said?: string }>;
  };
  /** The text did not go in: the one there is, for the app to join it by blocks. `base`: what the row was made with. */
  text?: { now: string; base?: string; bodyMark?: string };
}

export interface OfferedWrite {
  values?: unknown;
  was?: unknown;
  body?: unknown;
  bodyPart?: unknown;
  bodyWas?: unknown;
  /** Which write waiting on the device it is: sent twice, it asks once. */
  entry?: unknown;
  /**
   * Of each field (`body`, the text), the names of the device's writes: this one's, then those it takes the place of
   * (`named` in the app's core/unsent.ts, D-119).
   */
  ids?: unknown;
  /** Of each field, the collection it was shown in and the change of the log its columns were of («t_x~4210»). */
  seen?: unknown;
}

/** More versions of one row than this are not looked at. */
const MOST_VERSIONS = 8;

const isMap = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const entryOf = (x: unknown) => (typeof x === "string" && x.length <= 100 ? x : "");

// ------------------------------------------------------------------ what comes late (D-119)

/** More names than these of one field are not looked at. */
const MOST_NAMES = 100;
const TEXT = "body";
/** A name is forgotten after this: a device may be out of reach for weeks with a write whose answer was lost. */
const NAMES_KEPT_MS = 90 * MS_DAY;
const sayOver = (store: UserStore, name: string, as: Settled, now: number) =>
  store.journal.settleWrite(name, as, now, NAMES_KEPT_MS);
/** The names of what the request writes of `f`, its own first; one that says something else than what came has none. */
function namesOf(b: OfferedWrite, f: string): { own?: string; before: string[] } {
  const said = isMap(b.ids) && Object.hasOwn(b.ids, f) ? b.ids[f] : undefined;
  const all = (Array.isArray(said) ? said : [])
    .slice(0, MOST_NAMES)
    .filter((x): x is string => typeof x === "string" && x !== "" && x.length <= 100);
  const [own, ...before] = all;
  if (own === undefined) return { before };
  const mark = /\.([^.]*)$/.exec(own)?.[1];
  // A part of a text says nothing of the whole: the app names it as it sends it.
  const what =
    f !== TEXT
      ? JSON.stringify((isMap(b.values) ? b.values[f] : null) ?? null)
      : typeof b.body === "string"
        ? b.body
        : null;
  return mark === undefined || what === null || mark === textMark(what)
    ? { own, before }
    : { before: all };
}
const nameOf = (f: string, name: string) => `${f} ${name}`;
const settledAs = (store: UserStore, b: OfferedWrite, f: string): Settled | null => {
  const { own } = namesOf(b, f);
  return own === undefined ? null : store.journal.settledWrite(nameOf(f, own));
};
/** What the request wrote of `fields` is over, and nothing it takes the place of is done when it comes. */
function settle(store: UserStore, b: OfferedWrite, fields: Iterable<string>, now = Date.now()) {
  for (const f of fields) {
    const { own, before } = namesOf(b, f);
    if (own !== undefined) sayOver(store, nameOf(f, own), "in", now);
    for (const n of before) if (n !== own) sayOver(store, nameOf(f, n), "over", now);
  }
}
/** What `b` writes, by its names: its fields, and its text. */
const writtenBy = (b: OfferedWrite): string[] => [
  ...(isMap(b.values) ? Object.keys(b.values) : []),
  ...(b.body !== undefined || b.bodyPart !== undefined ? [TEXT] : []),
];
/** `b` without what `gone` says is over. */
function leftOf(b: OfferedWrite, gone: (f: string) => boolean): OfferedWrite {
  const out = writtenBy(b).filter(gone);
  if (!out.length) return b;
  const left = { ...b };
  if (isMap(b.values))
    left.values = Object.fromEntries(Object.entries(b.values).filter(([f]) => !out.includes(f)));
  if (out.includes(TEXT)) for (const k of ["body", "bodyPart", "bodyWas"] as const) delete left[k];
  return left;
}

/**
 * A change of a row, as `updateRow`, but for what of it is over: it came before, or the device wrote it again since and
 * that came first. A slow network brings the older request last, and what it was changed from may be there again.
 */
export function putRow(
  store: UserStore,
  id: string,
  b: OfferedWrite,
  device: string,
  now?: number,
): ReturnType<typeof updateRow> & { body?: string } {
  return store.batch(() => {
    const left = leftOf(b, (f) => settledAs(store, b, f) !== null);
    // Its text did not go in: the one there is, for the app to show it.
    const textOver = writtenBy(b).includes(TEXT) && !writtenBy(left).includes(TEXT);
    if (left !== b && !writtenBy(left).length) {
      const { values, updated, body } = getRow(store, id);
      return { id, values, updated, ...(textOver ? { body: body ?? "" } : {}) };
    }
    const { values, body, was, bodyPart, bodyWas } = left;
    const row = updateRow(store, id, values, device, body, was, bodyPart, bodyWas);
    settle(store, b, writtenBy(left), now);
    return textOver ? { ...row, body: store.get(id)?.entity.body ?? "" } : row;
  });
}

/**
 * How a device ends the name of what it wrote in, or of the deletion of, the last event it knew of a series, when that
 * was for the ones that follow too (`dropUnseen`; apps/boni-web/src/core/series.ts).
 */
const LAST_KNOWN = "+";
/** Not when that one alone was changed again after: what the others were to have is not said any more. */
const wasLastKnown = (b: OfferedWrite, f: string): boolean =>
  !!namesOf(b, f).own?.includes(`${LAST_KNOWN}.`);

const dropName = (entry: string) => `drop ${entry}`;
/** That deletion was not done, and the Bandeja asked: sent again it is told so, and as it went first it does nothing. */
const askedName = (entry: string) => `asked ${entry}`;
/** A row to the trash; `entry`, the name of that deletion: one that is over does nothing more. */
export function putInTrash(
  store: UserStore,
  id: string,
  device: string,
  entry: string | null,
  now = Date.now(),
): void {
  const name = entryOf(entry);
  if (name && [dropName, askedName].some((of) => store.journal.settledWrite(of(name)))) return;
  store.batch(() => {
    removeRow(store, id, device);
    if (name) sayOver(store, dropName(name), "in", now);
  });
}
/**
 * A row back from the trash, taking back the deletion called `entry`: if that is still on its way, it does nothing when
 * it comes. Once for each deletion: this one, coming late too, does not bring back what was deleted again since.
 */
export function takeDropBack(
  store: UserStore,
  id: string,
  entry: unknown,
  device: string,
  now = Date.now(),
): ReturnType<typeof restoreRow> {
  const name = entryOf(entry);
  if (!name) return restoreRow(store, id, device);
  if (store.journal.settledWrite(dropName(name)) === "over") throw new DataError("not-found");
  return (
    store.batch(() => {
      const e = store.get(id, { body: false });
      const there = !!e && e.entity.deleted === undefined;
      const back = there ? null : restoreRow(store, id, device);
      sayOver(store, dropName(name), "over", now);
      return back;
    }) ?? notThere()
  );
}
/** Not in the trash, as any that is asked for and is not: said once what had to be kept of it is. */
const notThere = (): never => {
  throw new DataError("not-found");
};

/** The fields of `values` the row's collection takes, and those it does not. */
function fitting(store: UserStore, def: TypeDef, values: unknown, id?: string) {
  if (values !== undefined && !isMap(values)) throw new DataError("bad-values");
  const fits: Record<string, unknown> = {};
  const not: string[] = [];
  for (const [f, said] of Object.entries(values ?? {})) {
    const field = def.fields.find((x) => x.id === f && !x.archived);
    const v = field ? chosenIn(store, def.id, field, said) : said;
    if (store.misfit(def.id, f, v, id) === null) fits[f] = v;
    else not.push(f);
  }
  return { fits, not };
}

/** «t_x~4210»: a collection, and the change of the log its columns were of. */
const SEEN = /^([^~]{1,80})~(\d{1,15})$/;
/** The columns a field's `seen` speaks of; null when they say the same now, or it says nothing. */
function columnsSeen(store: UserStore, type: string, said: unknown, device: string) {
  const [, of, at] = (typeof said === "string" && SEEN.exec(said)) || [];
  if (!of || !at) return null;
  // Of one this device may not read, it had no columns in sight.
  if (!reaches(store.access.granted([`user:${device}`], of), "read")) return null;
  const fields = store.columnsThen(of, Number(at), type);
  return fields && { of, seq: Number(at), fields };
}

/**
 * What a device wrote in a row as its columns are now, from how it saw them when it wrote it: `seen` says of each field
 * the collection it was shown in and the change of the log its columns were of (an app of before does not say it). A
 * list's option is what it was called, a column is the one it was, also where the row, or its collection, is another's
 * now. `lost`: what has no place there, with the column it was.
 */
function asSeen(store: UserStore, type: string, b: OfferedWrite, device: string) {
  const none = {
    values: b.values,
    was: b.was,
    lost: new Map<string, FieldDef & { of: string }>(),
    /** The field each was written in, by the one it is now. */
    from: new Map<string, string>(),
  };
  const { seen } = b;
  if (!isMap(b.values) || !isMap(seen)) return none;
  const told = new Map<unknown, ReturnType<typeof columnsSeen>>();
  const values: Record<string, unknown> = {};
  const was: Record<string, unknown> = {};
  const { lost, from } = none;
  for (const [f, v] of Object.entries(b.values)) {
    if (!told.has(seen[f])) told.set(seen[f], columnsSeen(store, type, seen[f], device));
    const then = told.get(seen[f]);
    const known = isMap(b.was) && Object.hasOwn(b.was, f) ? b.was[f] : undefined;
    const column = then?.fields.get(f);
    /** As the column has it now; none when it is no value of the column it was, so it was written later than that. */
    const now = (x: unknown) => {
      const r = column && checkValue(column, x);
      const ids = new Set(column?.options?.map((o) => o.id));
      if (!then || !r?.ok) return null;
      if (column?.options && [r.value ?? []].flat().some((o) => !ids.has(String(o)))) return null;
      return {
        had: r.value,
        is: Object.entries(store.asNow(then.seq, then.of, type, { [f]: r.value })),
      };
    };
    const to = now(v);
    const [place, value] = to?.is[0] ?? [];
    const size = (x: unknown) => [x ?? []].flat().length;
    if (!column || !to) values[f] = v;
    else if (place === undefined || size(value) < size(to.had))
      lost.set(f, { ...column, of: then?.of ?? type });
    else {
      values[place] = value;
      from.set(place, f);
    }
    if (Array.isArray(known) && !lost.has(f))
      was[to && place !== undefined ? place : f] = known.map(
        (k) => now(k)?.is[0]?.[1] ?? (to ? null : k),
      );
  }
  return { values, was: b.was === undefined ? undefined : was, lost, from };
}

/** Whether what was written in a row with its columns in sight says something else by them as they are now. */
export function columnsMoved(
  store: UserStore,
  id: string,
  b: OfferedWrite,
  device: string,
): boolean {
  const type = store.typesOf([id]).get(id);
  if (type === undefined || !isMap(b.seen) || !isMap(b.values)) return false;
  const { values, lost } = asSeen(store, type, b, device);
  return lost.size > 0 || !isDeepStrictEqual(values, b.values);
}

const textLabel = (def: TypeDef, device: string): Label =>
  label("user", def.sensitivity, [{ kind: "user-edit", id: device }], Boolean(def.thirdParty));
const textOf = (body: unknown): string | undefined => {
  if (body === undefined) return undefined;
  if (typeof body !== "string") throw new DataError("bad-body");
  if (body.length > MAX_LONGTEXT) throw new DataError("too-long", { max: MAX_LONGTEXT });
  return body;
};

/** A collection that is not there: in the trash it says its name, for the app to offer it back. */
function collection(store: UserStore, type: string): TypeDef {
  const def = userTypes(store).find((t) => t.id === type);
  if (def) return def;
  const gone = trashTypes(store).find((t) => t.id === type);
  if (gone) throw new DataError("collection-deleted", { type, collection: gone.name });
  throw new DataError("not-found");
}

/**
 * A row a device made without network, with the id it gave it (DT-47). Made once: what decides is whether that id was
 * ever made here, not whether the row is there. One that was is answered as it is, wherever it is now, with what the
 * device changed in it since: `sent`, as it was the other times it sent it, any of which may be what is here, and none
 * of them somebody else's change; in the trash, null when there is nothing of the device's the trash has not.
 */
export function makeRow(
  store: UserStore,
  type: string,
  b: { id?: unknown; values?: unknown; body?: unknown; sent?: unknown; ids?: unknown },
  device: string,
  now?: number,
): Offered | null {
  const { id } = b;
  if (typeof id !== "string" || !ROW_ID.test(id)) throw new DataError("bad-id");
  const body = textOf(b.body);
  // The names are of the row whole: this version's, and those of the ones sent before.
  const names = Array.isArray(b.ids) ? b.ids : [];
  const all = [...Object.keys(isMap(b.values) ? b.values : {}), TEXT];
  const whole = {
    values: b.values,
    body: body ?? "",
    ids: Object.fromEntries(all.map((f) => [f, names])),
  };
  const over = (not: readonly string[]) =>
    settle(
      store,
      whole,
      all.filter((f) => !not.includes(f)),
      now,
    );
  return store.batch(() => {
    const had = store.typesOf([id]).get(id);
    if (had === undefined) {
      const def = collection(store, type);
      const { fits, not } = fitting(store, def, b.values);
      const writes: Writes = writesOf(store, type, fits, device);
      if (body) writes[BODY] = { value: body, label: textLabel(def, device) };
      store.create(type, writes, meta(device), id);
      over(not);
      const a = answer(store, id, { own: [store.version()], not }, device);
      return withNames(store, a, b.values);
    }
    const may =
      trashTypes(store).some((t) => t.id === had) &&
      reaches(store.access.granted([`user:${device}`], had), "read");
    // Of something else, or of what this device may not know of: no more than that is said.
    if (!may) throw new DataError("taken");
    const made = store.madeWith(id);
    if (!made) throw new DataError("not-found", { purged: true });
    const def = store.schema().types[had] as TypeDef;
    const sent = versions(b.sent);
    const first = { values: made.values, body: made.body ?? "" };
    const before = [first, ...sent];
    const since = Object.assign({}, ...before.map((v) => changedValues(def, v.values, b.values)));
    // What this request may be written over. What the row was made with is one of `sent`, unless they are so many that
    // it was left out; else this is an older request that a slow network brought after a newer one, which made it.
    const known = sent.length < MOST_VERSIONS - 1 ? sent : before;
    const text =
      body !== undefined && before.some((v) => v.body !== body)
        ? { body, bodyWas: known.map((v) => textMark(v.body)) }
        : undefined;
    const e = store.get(id, { body: false });
    if (e?.entity.deleted !== undefined) {
      if (Object.keys(since).length || text !== undefined) throw new DataError("deleted");
      return null;
    }
    const making = store.changedAfter(id, 0).findLast((w) => w.kind === "create");
    const done = offerRow(
      store,
      id,
      {
        values: since,
        was: Object.fromEntries(
          Object.keys(since).map((f) => [f, known.map((v) => v.values[f] ?? null)]),
        ),
        ...text,
        ids: whole.ids,
        entry: id,
      },
      device,
      now,
    );
    if (making) done.own.push(making.seq);
    over([...(done.not?.fields ?? []), ...(done.text ? [TEXT] : [])]);
    if (done.text) {
      const his = (v: Value) => known.some((x) => x.body === (typeof v === "string" ? v : ""));
      const last = store.putSince(id, BODY, his).at(-1)?.was;
      done.text.base = typeof last === "string" ? last : "";
    }
    return done;
  });
}

/** What the device says it sent before, each of them whole. */
function versions(sent: unknown): { values: Record<string, Value>; body: string }[] {
  if (!Array.isArray(sent)) return [];
  return sent.slice(-MOST_VERSIONS).flatMap((v) => {
    if (!isMap(v) || !isMap(v.values)) return [];
    return [{ values: v.values as Record<string, Value>, body: textOf(v.body) ?? "" }];
  });
}

/** What of `values` is not what the row was made with, by its columns' own way of keeping them. */
function changedValues(def: TypeDef, made: Record<string, Value>, values: unknown) {
  if (!isMap(values)) return {};
  const was = Object.fromEntries(Object.keys(values).map((f) => [f, [] as unknown[]]));
  const other = new Set(changedSince(def, made, values, was).map(([f]) => f));
  const known = new Set(def.fields.map((f) => f.id));
  // One of no column says nothing else: it is told again that it did not go in.
  return Object.fromEntries(Object.entries(values).filter(([f]) => other.has(f) || !known.has(f)));
}

function answer(
  store: UserStore,
  id: string,
  o: Omit<Offered, "row" | "not"> & { not: string[] },
  device: string,
): Offered {
  const { entity: e } = store.get(id) ?? {};
  if (!e) throw new DataError("not-found");
  const { not, clashed, ...rest } = o;
  return {
    row: {
      id,
      type: e.type,
      values: e.values,
      created: e.created,
      updated: e.updated,
      body: e.body ?? "",
      ...markOf(e.body),
    },
    ...rest,
    ...(clashed?.length ? { clashed } : {}),
    ...(not.length
      ? {
          not: {
            fields: not,
            name: store.schema().types[e.type]?.name ?? "",
            columns: columnsOf(store, e.type, not, device),
          },
        }
      : {}),
  };
}

/** `a` with what the options that did not go in were called: nothing else says it once the column has them no more. */
function withNames(
  store: UserStore,
  a: Offered,
  values: unknown,
  lost: ReadonlyMap<string, FieldDef> = new Map(),
): Offered {
  for (const [f, column] of Object.entries(a.not?.columns ?? {})) {
    const v = isMap(values) ? values[f] : undefined;
    const list = lost.get(f)?.options;
    const names = [v].flat().map((x) => list?.find((o) => o.id === x)?.name);
    const said = list
      ? names.filter((n) => n !== undefined).join(", ")
      : optionNames(store, a.row.type, f, v);
    if (said) column.said = said;
  }
  return a;
}

/** How the columns of these are called, for the app to say them, and whether each was deleted (`gone`) and can come back. */
function columnsOf(store: UserStore, type: string, fields: readonly string[], device: string) {
  const out: NonNullable<Offered["not"]>["columns"] = {};
  // The row's own first: that id may be a column of another collection too.
  const all = userTypes(store);
  for (const def of [...all.filter((t) => t.id === type), ...all.filter((t) => t.id !== type)]) {
    if (!reaches(store.access.granted([`user:${device}`], def.id), "read")) continue;
    for (const f of def.fields)
      if (fields.includes(f.id) && !out[f.id])
        out[f.id] = { type: def.id, name: f.name, ...(f.archived ? { gone: true as const } : {}) };
  }
  return out;
}

/** Who wrote there, when nothing says it: a clash is told all the same. */
const NOBODY: Writer = {
  seq: 0,
  at: 0,
  actor: "user",
  device: null,
  run: null,
  by: "user:?",
  person: true,
};

/**
 * A change made without network to a row, joined with what it is now (DT-48): what does not clash goes in; what
 * another person, or another device, wrote since stays, and the device's waits in the Bandeja; what no person wrote
 * gives way and waits there itself (DT-16); what the row has no place for is told, and the rest goes in.
 */
export function offerRow(
  store: UserStore,
  id: string,
  b: OfferedWrite,
  device: string,
  now?: number,
): Offered {
  return store.batch(() => {
    const e = store.get(id);
    if (!e || e.entity.deleted !== undefined) throw new DataError("not-found");
    const def = collection(store, e.entity.type);
    const sent = b;
    b = leftOf(b, (f) => settledAs(store, sent, f) === "over");
    const { lost, from, ...said } = asSeen(store, def.id, b, device);
    const written = b.values;
    b = { ...b, ...said };
    const { fits, not } = fitting(store, def, b.values, id);
    not.push(...lost.keys());
    const own: number[] = [];
    const mine = `user:${device}`;
    const writes: Writes = writesOf(store, def.id, fits, device);
    const as = (f: string) => {
      // As the column keeps it, to compare it with what others put there.
      const [other] = changedSince(def, { [f]: null }, { [f]: fits[f] }, { [f]: [] });
      return (v: Value) =>
        other
          ? !changedSince(def, { [f]: v }, { [f]: fits[f] }, { [f]: [] }).length
          : (v ?? null) === null;
    };
    /** The change that already is this write: it came before, and its answer was lost. */
    const came = (field: string, is: (v: Value) => boolean, known: (v: Value) => boolean) => {
      const at = store.putSince(id, field, known).find((w) => w.by.by === mine && is(w.now));
      if (at) own.push(at.by.seq);
      return !!at;
    };
    const wasKnown = (f: string) => {
      const l = isMap(b.was) && Object.hasOwn(b.was, f) ? b.was[f] : undefined;
      return Array.isArray(l) ? l : null;
    };
    const his: string[] = [];
    const giveWay: [string, Writer][] = [];
    const over = new Map<string, Writer>();
    const changed = new Map(changedSince(def, e.entity.values, fits, b.was));
    for (const f of Object.keys(fits)) {
      const is = as(f);
      const known = changed.get(f);
      if (!known) {
        // What is there already is not written again, nor what came before and somebody changed back since; what this
        // device put there itself is its own.
        if (is(e.entity.values[f] ?? null) || settledAs(store, sent, from.get(f) ?? f) === "in") {
          if (wasKnown(f)) came(f, is, (v) => !is(v));
          delete writes[f];
        }
        continue;
      }
      const since = store.putSince(id, f, known);
      if (came(f, is, known)) {
        delete writes[f];
        continue;
      }
      const person = since.find((w) => w.by.person)?.by;
      const [last] = since;
      if (!last || person) {
        his.push(f);
        over.set(f, person ?? NOBODY);
      } else giveWay.push([f, last.by]);
    }
    const roles = rolesOf(store.schema(), def.id);
    const { series, master, when: days } = repeatsOf(store, def.id) ?? {};
    // How it repeats goes with its day: the rule of a series moved here says nothing of one that another moved.
    const rules = [series?.rule, master?.rule, master?.out];
    const when = new Set(
      [...WHEN.map((r) => roles[r]), ...Object.values(days ?? {}), ...rules].flatMap(
        (f) => f ?? [],
      ),
    );
    const [one] = his.filter((f) => when.has(f));
    if (one !== undefined)
      for (const f of Object.keys(writes))
        if (when.has(f) && !his.includes(f)) {
          his.push(f);
          over.set(f, over.get(one) ?? NOBODY);
        }
    const clash = (field: string, mineIs: boolean, other: Writer): Clash[] => {
      const there = e.entity.values[field] ?? null;
      const said = (writes[field]?.value ?? null) as Value;
      const l = mineIs ? writes[field]?.label : (e.labels[field] ?? writes[field]?.label);
      if (!l) return [];
      return [
        {
          field,
          was: null,
          kept: mineIs ? there : said,
          left: mineIs ? said : there,
          label: l,
          mine: mineIs,
          other,
        },
      ];
    };
    const left = his.flatMap((f) => clash(f, true, over.get(f) ?? NOBODY));
    const given = giveWay.flatMap(([f, w]) => clash(f, false, w));
    for (const f of his) delete writes[f];

    const there = e.entity.body ?? "";
    let text: Offered["text"];
    const body = b.bodyPart !== undefined ? withPart(e.entity.body, b.bodyPart) : textOf(b.body);
    if (body !== undefined && body !== there) {
      const { bodyWas } = b;
      const known = (v: Value) =>
        Array.isArray(bodyWas) && bodyWas.includes(textMark(typeof v === "string" ? v : ""));
      if (settledAs(store, sent, TEXT) === "in") came(BODY, (v) => (v ?? "") === body, known);
      else if (!Array.isArray(bodyWas) || known(there))
        writes[BODY] = { value: body || null, label: textLabel(def, device) };
      else if (!came(BODY, (v) => (v ?? "") === body, known))
        text = { now: there, ...markOf(there) };
    } else if (body !== undefined && Array.isArray(b.bodyWas) && body)
      came(
        BODY,
        (v) => v === body,
        (v) => v !== body,
      );

    if (Object.keys(writes).length) {
      const { entity } = store.update(id, writes, meta(device));
      own.push(store.version());
      const all = Object.keys(writes).filter((f) => wasLastKnown(sent, from.get(f) ?? f));
      const was = { id, type: def.id, values: e.entity.values };
      const values = Object.fromEntries(all.map((f) => [f, entity.values[f] ?? null]));
      if (all.length) changeUnseen(store, was, values, device, now ?? Date.now());
    }
    const entry = entryOf(b.entry);
    offerClashes(store, id, given, meta(device), now);
    offerClashes(store, id, left, meta(device), now, `${mine}/${entry}`);
    const out = new Set([...not, ...(text ? [TEXT] : [])]);
    settle(
      store,
      sent,
      writtenBy(b).flatMap((f) => (out.has(f) ? [] : (from.get(f) ?? f))),
      now,
    );
    const all = answer(store, id, { own, clashed: his, not, ...(text ? { text } : {}) }, device);
    // Its column is said as it was: that id may be another's where the row is now.
    for (const [f, column] of lost)
      if (all.not) all.not.columns[f] = { type: column.of, name: column.name };
    return withNames(store, all, written, lost);
  });
}

/**
 * A row a device deleted without network, having the store's changes until `seen` (`mark`: that change's print). It goes
 * to the trash when nobody has changed it since but the device itself (`own`: the changes of its that were answered);
 * otherwise, or when that number is of another history, it stays and the Bandeja asks (`asked`). One that is not there
 * is done. `back`: it was done, or taken back, before this came, and the row is there.
 */
export function dropRow(
  store: UserStore,
  id: string,
  b: { seen: number; mark: string; own: readonly number[]; entry: string },
  device: string,
  now?: number,
): { asked?: true; back?: true } {
  const name = entryOf(b.entry);
  const over = (as: (entry: string) => string) => {
    if (name) sayOver(store, as(name), "in", now ?? Date.now());
  };
  return store.batch(() => {
    const e = store.get(id, { body: false });
    if (!e || e.entity.deleted !== undefined) {
      over(dropName);
      return {};
    }
    if (name && store.journal.settledWrite(dropName(name))) return { back: true };
    if (!userTypes(store).some((t) => t.id === e.entity.type)) throw new DataError("not-found");
    const known = !!b.mark && store.changeMark(b.seen) === b.mark;
    const since = store.changedAfter(id, known ? b.seen : 0);
    const mine = `user:${device}`;
    // A deletion of the device's own before something it did later is not this one.
    // By its number and its name: after going back to a copy, that number may be of somebody else's change.
    const its = (w: Writer) => b.own.includes(w.seq) && w.by === mine;
    const past = (w: Writer) => its(w) || b.own.some((n) => n > w.seq);
    const deleted = since.filter((w) => w.kind === "delete" && w.by === mine);
    // Deleted already by this very request, whose answer was lost, and brought back by somebody since.
    if (known && deleted.some((w) => !past(w))) {
      over(dropName);
      return { back: true };
    }
    // Made by the device itself, and the answer that said its number was lost.
    const others = since.filter(
      (w) => !its(w) && !(w.kind === "create" && w.by === mine) && !deleted.includes(w),
    );
    const { type, values } = e.entity;
    const later = (stays: boolean) => {
      if (name.endsWith(LAST_KNOWN)) dropUnseen(store, { id, type, values }, stays);
    };
    if (known && !others.length) {
      putInTrash(store, id, device, name, now);
      later(false);
      return {};
    }
    if (!store.journal.settledWrite(askedName(name))) later(true);
    over(askedName);
    const by = others[0]?.by;
    offerDrop(
      store,
      id,
      { who: mine, ...(by ? { by } : {}), entry: `${mine}/${entryOf(b.entry) || id}` },
      now,
    );
    return { asked: true };
  });
}
