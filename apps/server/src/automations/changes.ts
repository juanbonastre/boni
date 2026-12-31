/**
 * What starts an automation when his own data changes (docs/automatizaciones.md §5.9, AU-113, AU-117; phase F18):
 * «Cuando cambia una colección» and «Al subir un archivo». A look every second at the changes of the store since the last
 * one (`UserStore.changes`), never a hook on the write: a write does not wait, and one the server made just before it
 * stopped is found when it starts again.
 *
 * - **What counts** (`counts`): what his hand, the assistant and an automation change. Never an undo (nor its undo, nor
 *   «Deshacer lo que hizo…»), an import, what a connector brings, the next days of a series that the server makes, a move
 *   to another collection or a return from the trash.
 * - **One row, one start.** The changes of a row are joined until it has been still for some seconds, and it is judged as it
 *   is then against what it was before the first: marked and unmarked, nothing happened. A new row waits longer, while it
 *   is filled in; one still empty, or outside «Solo estas filas», goes on being new for an hour, so an expense whose amount
 *   comes later starts once.
 * - **No loop** (D-04): a change made by a run carries the automations it comes through (`chainOfRun`). None of them starts
 *   by it, and three is the most a chain has.
 * - **No flood**: one run of an automation at a time and ten starts a minute; up to a hundred rows wait their turn, and past
 *   them the rest are left out and one line of «Ejecuciones» says how many. A start is written only as its run
 *   begins, the one that waited longest first: with others of the account running it asks for a place behind them
 *   (`atTurn`), and the row is judged when that comes.
 * - **All read, then judged**: with more changes than one look reads, no row is judged until the last is read, or the same
 *   row would start once for each half of its changes.
 * - **A restart** neither loses one nor repeats it: what was read, what waits and the run a start keeps are written in one
 *   transaction, and a run that was only queued is put in its turn again (`queueKept`).
 */
import { type Box, CHANGE_LIMITS, mayFollow, UPLOAD_TYPE, type Watch } from "@boni/automations";
import type { TypeDef } from "@boni/entities";
import {
  type Change,
  reaches,
  SERVER_DEVICE,
  type StoredEntity,
  type UserStore,
} from "@boni/store";
import { byHisHand } from "../hands.ts";
import { isUndoBy } from "../undoBy.ts";
import { actorOfAutomation, type ChangeStart, chainOfRun, watchesOf } from "./calls.ts";
import { fileIn, filterFields, heldBefore, liveFields, passesOf, typeOfKey } from "./changedRow.ts";
import { atTurn, isBusy, keepMissed, queueKept, startByChange } from "./runs.ts";
import { fromOutside, stillGoing } from "./situationPort.ts";

/** Changes read, and rows judged, in one look: the next look, a second later, goes on. */
export const LOOK = 500;
/** Empty or left out rows that go on being new, at most: past them, the oldest stop. */
const FRESH = 500;
const SETTING = "automations.changes";
/** How long after the last row left out its line is written: once per flood, not once per row. */
const TOLD_MS = 10_000;

/** A row that changed and has not been judged for good. */
interface Waiting {
  /** Its last change that counted, and when; and when the first one was. */
  at: number;
  from: number;
  /** The first change of each field, by the field's id. */
  was: Record<string, number>;
  /** It is new: since the hour it was made. */
  born?: number;
  trashed?: true;
  chain: string[];
  afterFailure?: true;
  /** Whose runs made its changes, and whether somebody else made one (`ChangeStart`, D-180). */
  runs?: string[];
  others?: true;
  /** It starts, when its turn comes. */
  ready?: true;
}
interface Heard {
  /** The change it starts to hear after. */
  from: number;
  rows: Record<string, Waiting>;
  /** New rows that did not start it yet, and since when they are new. */
  fresh: Record<string, number>;
  /** Whose changes those have had so far, of the ones that had any but his own (`Waiting`). */
  whose?: Record<string, Pick<Waiting, "runs" | "others">>;
  /** Rows left out and not told yet, the last one when, and what their changes come through. */
  left?: { n: number; at: number } & Pick<ChangeStart, "chain" | "afterFailure">;
}
/** What is kept between looks, in the store's settings. */
interface Kept {
  seq: number;
  /** By automation and trigger. */
  heard: Record<string, Heard>;
  /** When each automation was started in the last minute. */
  starts: Record<string, number[]>;
}

const keyOf = (w: { automation: string; watch: Watch }) => `${w.automation} ${w.watch.step}`;

/** By store: what it keeps, as last written, and when there is something to look at if nothing changes. */
interface Memory {
  kept: Kept | null;
  version: number;
  due: number;
  /** When it looked: a clock put back since makes `due` say nothing. */
  at: number;
}
const memory = new WeakMap<UserStore, Memory>();

const read = (store: UserStore): Kept | null => {
  try {
    return JSON.parse(store.setting(SETTING) || "null") as Kept | null;
  } catch {
    return null;
  }
};

/** Whether a change of a record is one an automation may hear. */
const counts = (c: Change): boolean =>
  (c.actor === "user" || c.actor === "agent") &&
  c.device !== SERVER_DEVICE &&
  c.undoes === null &&
  !isUndoBy(c.run) &&
  !c.moved &&
  c.kind !== "restore";

/** `type`, and `seen`: the collection and the store without what the owner keeps from this automation (§6.6). */
type Watching = ReturnType<typeof watchesOf>[number] & { type: TypeDef; seen: UserStore };

const nothingIn = (v: unknown) =>
  v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && !v.length);
const same = (a: unknown, b: unknown) =>
  (nothingIn(a) && nothingIn(b)) || JSON.stringify(a) === JSON.stringify(b);

/** When a row has been still enough: a new one is given longer, while it is filled in. */
function stillAt(w: Watch, r: Waiting): number {
  const { quietMs, newMs, longestMs } = CHANGE_LIMITS;
  const filling = w.type !== UPLOAD_TYPE && r.at < (r.born ?? 0) + longestMs;
  return Math.min(r.at + (filling ? newMs : quietMs), r.from + longestMs);
}

/** The rows that wait, none of them at an hour still to come: a clock put back would leave them waiting until it. */
const notAhead = (rows: Heard["rows"], now: number): Heard["rows"] =>
  Object.fromEntries(
    Object.entries(rows).map(([row, r]) => [
      row,
      r.at > now
        ? {
            ...r,
            at: now,
            from: Math.min(r.from, now),
            ...(r.born === undefined ? {} : { born: Math.min(r.born, now) }),
          }
        : r,
    ]),
  );

type Passes = (e: StoredEntity) => boolean;
/** What is left of a row's changes once the file `done` starts a run: its other fields of files. */
const otherFiles = (t: TypeDef, was: Record<string, number>, done: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(was).filter(
      ([f]) => done[f] === undefined && liveFields(t).some((x) => x.id === f && x.type === "file"),
    ),
  );

type Judged = Pick<ChangeStart, "what" | "was"> | "fresh" | null;
/** What a row that has been still makes of its changes: a start, nothing, or that it goes on being new. */
function judge(
  store: UserStore,
  w: Watch,
  t: TypeDef,
  passes: Passes,
  row: string,
  r: Waiting,
): Judged {
  const e = store.get(row);
  if (e?.entity.type !== t.id) return null;
  const gone = e.entity.deleted !== undefined;
  const now = e.entity.values;
  const live = new Set(liveFields(t).map((f) => f.id));
  const changed = () =>
    Object.fromEntries(
      Object.entries(r.was).filter(
        ([f, seq]) => live.has(f) && !same(heldBefore(store, seq, f).value, now[f]),
      ),
    );
  if (w.type === UPLOAD_TYPE) {
    if (gone) return null;
    const was = changed();
    const file = fileIn(store, t, e, w.kind, new Set(Object.keys(was)));
    return file ? { what: "file", was: { [file.field]: was[file.field] as number } } : null;
  }
  if (r.born !== undefined) {
    // Deleted while its start waited for its turn: that is what there is left to tell.
    if (gone)
      return r.ready && r.trashed && w.on.includes("trashed") && passes(e)
        ? { what: "trashed", was: {} }
        : null;
    if (!w.on.includes("created")) return null;
    const empty = [...live].every((f) => nothingIn(now[f]));
    return empty || !passes(e) ? "fresh" : { what: "created", was: {} };
  }
  if (gone)
    return r.trashed && w.on.includes("trashed") && passes(e) ? { what: "trashed", was: {} } : null;
  if (!w.on.includes("updated")) return null;
  const was = changed();
  const watched = new Set(liveFields(t).flatMap((f) => (w.fields.includes(f.key) ? [f.id] : [])));
  const mine = Object.entries(was).filter(([f]) => !w.fields.length || watched.has(f));
  return mine.length && passes(e) ? { what: "updated", was: Object.fromEntries(mine) } : null;
}

/** Whether a change is one this trigger may start by, before looking at any value. */
function hears({ watch: w, type }: Watching, c: Change, fresh: boolean): boolean {
  if (w.type === UPLOAD_TYPE)
    return type.fields.some((f) => f.type === "file" && c.fields.includes(f.id));
  // A row's first changes are its making, whatever it hears: none of them is a change of it.
  if (c.kind === "create") return true;
  if (c.kind === "delete") return w.on.includes("trashed");
  return c.fields.length > 0 && (fresh || w.on.includes("updated"));
}

/** Whether a new row says nothing to a trigger: only what is done to it later does. */
const madeOnly = (w: Watch) => w.type !== UPLOAD_TYPE && !w.on.includes("created");

export interface Look {
  now: number;
  zone: string;
  box?: Box;
  /** Its place behind the runs of the account has come: what starts now begins now. */
  inTurn?: true;
}
/** The accounts whose next start has a place asked for: one at a time. */
const asked = new WeakSet<UserStore>();
function askTurn(store: UserStore, o: Look): void {
  if (asked.has(store)) return;
  asked.add(store);
  const since = Date.now();
  atTurn(store, async () => {
    asked.delete(store);
    const now = o.now + (Date.now() - since);
    await Promise.all(lookAtChanges(store, { ...o, now, inTurn: true }));
  });
}

/**
 * One look at an account: reads what changed, judges the rows that are still, and starts what is due. Gives what it
 * started, each resolving as its run begins. With nothing new and nothing due it asks the store one number.
 */
export function lookAtChanges(store: UserStore, o: Look): Promise<unknown>[] {
  const mem = memory.get(store);
  // The first look of a server: what an earlier one had only queued takes its turn again.
  const again = mem ? [] : queueKept(store, o);
  const version = store.version();
  if (mem && mem.version === version && o.now < mem.due && o.now >= mem.at) return again;
  const all = watchesOf(store);
  const watches = all.flatMap((w) => {
    const seen = store.access.as([actorOfAutomation(w.automation)]);
    const type = typeOfKey(seen, w.watch.collection);
    // One that may not read it does not hear it (DT-21); allowed again, it goes on from then.
    const hears =
      type && reaches(store.access.granted([actorOfAutomation(w.automation)], type.id), "read");
    return hears ? [{ ...w, type, seen }] : [];
  });
  const before = mem ? mem.kept : read(store);
  if (!all.length) {
    if (before) store.setSetting(SETTING, "");
    memory.set(store, { kept: null, version, due: Number.POSITIVE_INFINITY, at: o.now });
    return again;
  }
  // Its collection deleted: what it had read stays read, or bringing the collection back would start it all again.
  const asleep = all.filter((w) => !watches.some((x) => keyOf(x) === keyOf(w))).map(keyOf);
  const { started, due, kept, upto } = look(
    store,
    watches,
    asleep,
    before,
    mem?.version ?? before?.seq ?? 0,
    o,
  );
  memory.set(store, { kept, version: upto, due, at: o.now });
  return [...again, ...started];
}

function look(
  store: UserStore,
  watches: Watching[],
  asleep: string[],
  before: Kept | null,
  /** The last change read, by whoever heard: what one heard for the first time hears comes after it, whatever its hour. */
  read: number,
  o: Look,
) {
  const { now } = o;
  const kept: Kept = { seq: 0, heard: {}, starts: {} };
  for (const w of watches) {
    const key = keyOf(w);
    const had = before?.heard[key];
    // One heard for the first time hears what came after it was published or turned on.
    kept.heard[key] = had
      ? {
          ...had,
          rows: notAhead(had.rows, now),
          fresh: Object.fromEntries(
            Object.entries(had.fresh).map(([row, at]) => [row, Math.min(at, now)]),
          ),
          ...(had.left ? { left: { ...had.left, at: Math.min(had.left.at, now) } } : {}),
        }
      : { from: Math.max(store.versionAt(w.since), read), rows: {}, fresh: {} };
    // One of an hour still to come was kept by a clock put back since: it counts as of now, not until that hour.
    const starts = (before?.starts[w.automation] ?? [])
      .map((at) => Math.min(at, now))
      .filter((at) => at > now - 60_000);
    if (starts.length) kept.starts[w.automation] = starts;
  }
  for (const key of asleep) {
    const had = before?.heard[key];
    if (had) kept.heard[key] = { from: had.from, rows: {}, fresh: {} };
  }
  // With every collection it hears deleted there is no first one: nothing is read, and it goes on from now.
  const first = Math.min(...watches.map((w) => (kept.heard[keyOf(w)] as Heard).from));
  const { changes, upto, version } = store.changes({
    after: Math.max(before?.seq ?? 0, first),
    limit: LOOK,
    types: [...new Set(watches.map((w) => w.type.id))],
  });
  kept.seq = upto;
  hear(store, watches, kept, changes, now);

  const starts: { w: Watching; start: ChangeStart }[] = [];
  const missed: { w: Watching; left: NonNullable<Heard["left"]> }[] = [];
  const all = upto >= version;
  let judged = 0;
  let due = all ? Number.POSITIVE_INFINITY : now;
  const rowsOf = (w: Watching) => Object.entries((kept.heard[keyOf(w)] as Heard).rows);
  const passes = new Map(
    watches.map((w) => {
      return [w, passesOf(w.seen, w.watch, o.zone)] as const;
    }),
  );
  // Who starts is decided once, and again as its turn comes: the row may be another by then.
  const judgeNow = (w: Watching, row: string, r: Waiting): Judged => {
    const h = kept.heard[keyOf(w)] as Heard;
    judged++;
    const j = judge(w.seen, w.watch, w.type, passes.get(w) as Passes, row, r);
    if (j === "fresh") {
      h.fresh[row] = r.born as number;
      const { runs, others } = r;
      if (runs || others)
        h.whose = {
          ...h.whose,
          [row]: { ...(runs ? { runs } : {}), ...(others ? { others } : {}) },
        };
    }
    if (j === null || j === "fresh") delete h.rows[row];
    return j;
  };
  for (const w of all ? watches : []) {
    const h = kept.heard[keyOf(w)] as Heard;
    // The rows of an automation that wait, whichever of its triggers heard them.
    let ready = watches
      .filter((x) => x.automation === w.automation)
      .flatMap(rowsOf)
      .filter(([, r]) => r.ready).length;
    for (const [row, r] of rowsOf(w)) {
      if (r.ready || stillAt(w.watch, r) > now || judged >= LOOK) continue;
      const j = judgeNow(w, row, r);
      if (j === null || j === "fresh") continue;
      delete h.fresh[row];
      if (ready < CHANGE_LIMITS.waiting) {
        r.ready = true;
        ready++;
        continue;
      }
      delete h.rows[row];
      const chain = [...new Set([...(h.left?.chain ?? []), ...r.chain])];
      const after = h.left?.afterFailure || r.afterFailure;
      h.left = {
        n: (h.left?.n ?? 0) + 1,
        at: now,
        chain,
        ...(after ? { afterFailure: true as const } : {}),
      };
    }
  }

  const free = (w: Watching) =>
    (kept.starts[w.automation]?.length ?? 0) < CHANGE_LIMITS.perMinute &&
    store.journal.openAutomationRun(w.automation) === null;
  const next = all
    ? watches
        .filter(free)
        .flatMap((w) => rowsOf(w).map(([row, r]) => ({ w, row, r })))
        .filter(({ w, r }) => r.ready && stillAt(w.watch, r) <= now)
        .sort((x, y) => x.r.from - y.r.from)
    : [];
  const later = next.length > 0 && !o.inTurn && isBusy(store);
  if (later) askTurn(store, o);
  for (const { w, row, r } of later ? [] : next) {
    const j = judgeNow(w, row, r);
    if (j === null || j === "fresh") continue;
    const { rows } = kept.heard[keyOf(w)] as Heard;
    // Another file of the same row waits for its own turn.
    const rest = j.what === "file" ? otherFiles(w.type, r.was, j.was) : {};
    if (Object.keys(rest).length) rows[row] = { ...r, was: rest };
    else delete rows[row];
    const { chain, afterFailure } = r;
    starts.push({
      w,
      start: {
        collection: w.type.key,
        name: w.type.name,
        row,
        ...j,
        decided: [...new Set([...filterFields(w.type, w.watch.where), ...Object.keys(j.was)])],
        chain,
        ...(afterFailure ? { afterFailure } : {}),
        ...sayOf(store, r),
      },
    });
    kept.starts[w.automation] = [...(kept.starts[w.automation] ?? []), now];
    break;
  }

  for (const w of watches) {
    const h = kept.heard[keyOf(w)] as Heard;
    if (h.left && h.left.at + TOLD_MS <= now) {
      missed.push({ w, left: h.left });
      delete h.left;
    }
    const old = Object.entries(h.fresh).filter(([, at]) => at <= now - CHANGE_LIMITS.freshMs);
    for (const [row] of old) delete h.fresh[row];
    for (const row of Object.keys(h.fresh).slice(0, -FRESH)) delete h.fresh[row];
    // While it waits to be judged again too: it may go back to being new.
    const known = Object.entries(h.whose ?? {}).filter(([row]) => row in h.fresh);
    if (known.length) h.whose = Object.fromEntries(known);
    else delete h.whose;
    for (const [, r] of rowsOf(w)) due = Math.min(due, r.ready ? now : stillAt(w.watch, r));
    if (h.left) due = Math.min(due, h.left.at + TOLD_MS);
  }

  // A start and that it is no longer waiting are written together, or neither; its turn comes once they are.
  const going = store.batch(() => {
    const runs = starts.map(({ w, start }) =>
      startByChange(store, w.automation, w.watch, start, o),
    );
    const told = missed.map(({ w, left }) => keepMissed(store, w.automation, w.watch, left, now));
    if (JSON.stringify(kept) !== JSON.stringify(before))
      store.setSetting(SETTING, JSON.stringify(kept));
    return [...runs, ...told];
  });
  return { started: going.flatMap((go) => go() ?? []), due, kept, upto };
}

/**
 * Whose a change is (D-180): his hand's, which a «Sí» of his in the Bandeja is too; an automation's, by its run; or
 * somebody else's, an assistant, the chat's model, a shared device or who he shares the collection with (hands.ts).
 */
function madeBy(store: UserStore, c: Change): { run?: string; others?: true } {
  if (c.run && store.journal.automationRun(c.run)) return { run: c.run };
  return byHisHand(store, c) ? {} : { others: true };
}
/**
 * What is kept of the runs that made a row's changes as it starts another: that something from outside had a say, once for
 * all, since those runs may be let go (AU-103) before this one ends; and those still going, whose say is yet to come.
 */
function sayOf(store: UserStore, r: Waiting): Pick<ChangeStart, "runs" | "others"> {
  if (r.others || r.runs?.some((x) => fromOutside(store, x, { way: true })))
    return { others: true };
  const runs = r.runs?.filter((x) => stillGoing(store, x)) ?? [];
  return runs.length ? { runs } : {};
}

/** The changes read, each with the rows that wait: none is judged here. */
function hear(
  store: UserStore,
  watches: Watching[],
  kept: Kept,
  changes: readonly Change[],
  now: number,
): void {
  const chains = new Map<string, ReturnType<typeof chainOfRun>>();
  for (const change of changes) {
    // Made by a clock put back since, it was made now at the latest: its row would wait until that hour comes.
    const at = change.at > now ? { ...change, at: now } : change;
    const run = change.run ?? "";
    const by = chains.get(run) ?? chainOfRun(store, change.run);
    chains.set(run, by);
    for (const w of watches) {
      if (w.type.id !== at.type) continue;
      // The fields it does not know of do not change for it.
      const own = w.seen !== store;
      const c = own
        ? { ...at, fields: at.fields.filter((f) => w.type.fields.some((x) => x.id === f)) }
        : at;
      if (own && at.kind === "update" && at.fields.length && !c.fields.length && !at.moved)
        continue;
      const h = kept.heard[keyOf(w)] as Heard;
      if (c.seq <= h.from) continue;
      if (c.moved) {
        delete h.rows[c.target];
        delete h.fresh[c.target];
      }
      if (!counts(c) || !mayFollow(by.chain, w.automation)) continue;
      let had = h.rows[c.target];
      // Read late (the server was stopped), its making was over by then: this is a change of it, not one more of its first.
      if (had?.born !== undefined && c.at > stillAt(w.watch, had) && madeOnly(w.watch))
        had = undefined;
      const fresh = h.fresh[c.target] ?? Number.NEGATIVE_INFINITY;
      const born =
        c.kind === "create"
          ? c.at
          : (had?.born ?? (fresh > c.at - CHANGE_LIMITS.freshMs ? fresh : undefined));
      if (!had && !hears(w, c, born !== undefined)) continue;
      const chain = [...new Set([...(had?.chain ?? []), ...by.chain])];
      const whose = madeBy(store, c);
      const so = had ?? (born === undefined ? undefined : h.whose?.[c.target]);
      const runs = [...new Set([...(so?.runs ?? []), ...(whose.run ? [whose.run] : [])])];
      h.rows[c.target] = {
        at: c.at,
        from: had?.from ?? c.at,
        was: { ...Object.fromEntries(c.fields.map((f) => [f, c.seq])), ...had?.was },
        ...(born !== undefined ? { born } : {}),
        ...(c.kind === "delete" ? { trashed: true as const } : {}),
        chain,
        ...(had?.afterFailure || by.afterFailure ? { afterFailure: true as const } : {}),
        ...(runs.length ? { runs } : {}),
        ...(so?.others || whose.others ? { others: true as const } : {}),
        ...(had?.ready ? { ready: true as const } : {}),
      };
    }
  }
}
