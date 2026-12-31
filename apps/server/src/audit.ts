import { checkValue, type TypeDef, type Value } from "@boni/entities";
import { type AiLevel, BODY, blame, entityLabel, type Seen, type UserStore } from "@boni/store";
import { aloneRuns } from "./autoAccept.ts";
import { cellWords, LEARN_TOOL } from "./automations/learning.ts";
import { userTypes } from "./data.ts";
import { automationIn } from "./systemCollections.ts";

/**
 * The audit as the app shows it (decided 2026-10-24; the store's audit.ts keeps it): who did and saw what, each
 * row's system columns, who wrote each line of a note, how much the store takes and what could go. Only from a
 * personal device (the data block of http.ts). Names are resolved here (types, fields, titles) so the app paints
 * words; the audit itself keeps ids only.
 */

/** Which of the owner's own reads are recorded: by default only of collections closed to the AI (configurable, for a
 * Boni shared with other people). */
const USER_READS = "audit/userReads";
const DEFAULT_USER_READS: AiLevel[] = ["restricted", "private"];
const LEVELS: AiLevel[] = ["visible", "opaque", "restricted", "private"];

export function auditSettings(store: UserStore): { userReads: AiLevel[] } {
  try {
    const v = JSON.parse(store.setting(USER_READS) ?? "null") as unknown;
    if (Array.isArray(v) && v.every((x) => LEVELS.includes(x as AiLevel)))
      return { userReads: v as AiLevel[] };
  } catch {}
  return { userReads: DEFAULT_USER_READS };
}

export function setAuditSettings(store: UserStore, body: unknown): { userReads: AiLevel[] } | null {
  const v = (body as { userReads?: unknown } | null)?.userReads;
  if (!Array.isArray(v) || !v.every((x) => LEVELS.includes(x as AiLevel))) return null;
  store.setSetting(USER_READS, JSON.stringify([...new Set(v)]));
  return auditSettings(store);
}

/**
 * Records a read of the owner's own (a row opened, a table listed, a page's numbers and charts computed from rows)
 * when its collection's level asks for it; `only` narrows it to the fields that were used.
 */
export function recordUserRead(
  store: UserStore,
  device: string,
  tool: "data.row" | "data.rows" | "data.blocks" | "data.blocks.rows",
  type: string,
  ids: string[],
  withBody: boolean,
  now: number,
  only?: readonly string[],
): void {
  const level = store.aiAccess()[type] ?? "visible";
  if (!auditSettings(store).userReads.includes(level)) return;
  const def = store.schema().types[type];
  const seen: Seen[] = ids.flatMap((id) => {
    const e = store.get(id);
    if (!e || !def) return [];
    return [
      {
        entity: id,
        type,
        version: e.entity.version,
        fields: Object.keys(e.entity.values).filter(
          (f) => def.fields.some((x) => x.id === f) && (!only || only.includes(f)),
        ),
        shapes: [],
        body: withBody && e.entity.body ? "text" : null,
        files: [],
      },
    ];
  });
  store.audit.record({
    at: now,
    by: `user:${device}`,
    tool,
    target: { collection: type },
    decision: "allow",
    result: { rows: ids.length },
    seen,
  });
}

/** When it was last said of each device's copy that it was brought up to date, and of each collection of it, by store. */
const copies = new WeakMap<UserStore, Map<string, number>>();
const HOUR = 3_600_000;

/**
 * Records that a device brought records to its copy (docs/datos.md §11.4): one line for a collection brought whole and
 * at most one an hour for what changed since, without naming the records: nobody looked at them. Asked every few
 * seconds while he writes on another device, a line each time would be most of the audit. One brought from halfway is
 * said too when its beginning was not: which record it goes on from is what the device says.
 */
export function recordCopy(
  store: UserStore,
  device: string,
  asked: { whole: string | null; after: string | null },
  records: number,
  now: number,
): void {
  if (!records) return;
  const last = copies.get(store) ?? new Map<string, number>();
  copies.set(store, last);
  const what = JSON.stringify([device, asked.whole]);
  const begins = asked.whole !== null && asked.after === null;
  if (!begins && now - (last.get(what) ?? Number.NEGATIVE_INFINITY) < HOUR) return;
  last.set(what, now);
  store.audit.record({
    at: now,
    by: `user:${device}`,
    tool: "data.copy",
    target: asked.whole === null ? {} : { collection: asked.whole },
    decision: "allow",
    result: null,
    seen: [],
  });
}

/** Records the owner opening an attachment, on the rows that hold it, when their collection's level asks for it. */
export function recordFileRead(
  store: UserStore,
  device: string,
  sha: string,
  now: number,
): boolean {
  const types = store.schema().types;
  const levels = store.aiAccess();
  const wanted = auditSettings(store).userReads;
  const seen: Seen[] = [];
  for (const def of Object.values(types))
    for (const f of def.fields.filter((x) => x.type === "file"))
      for (const hit of store.findByValue(f.id, sha)) {
        if (!wanted.includes(levels[hit.type] ?? "visible")) continue;
        const e = store.get(hit.id);
        if (e)
          seen.push({
            entity: hit.id,
            type: hit.type,
            version: e.entity.version,
            fields: [],
            shapes: [],
            body: null,
            files: [sha],
          });
      }
  if (!seen.length) return false;
  store.audit.record({
    at: now,
    by: `user:${device}`,
    tool: "data.file",
    target: { file: sha.slice(0, 12) },
    decision: "allow",
    seen,
  });
  return true;
}

/** Each row's system columns (decided 2026-10-24): no one may change them; the app may show or hide them. */
export interface SystemColumns {
  created: number;
  updated: number;
  version: number;
  createdBy: string | null;
  updatedBy: string | null;
  editors: string[];
  viewers: string[];
  seenAt: number | null;
  /** Where its data came from, its lowest integrity (user, own, imported, model, external…). */
  origin: string | null;
  /** Bytes of its values and text. */
  size: number;
  /** The names of the automations among them, by how they are written here (`automation:<id>`); none, left out. */
  automations?: Record<string, string>;
}

/** An automation's name by how who did something is written (`automation:<id>`), asked once each. */
function automationNamer(store: UserStore): (by: string | null) => string | null {
  const known = new Map<string, string | null>();
  return (by) => {
    const id = by === null ? null : automationIn(by);
    if (id === null) return null;
    let name = known.get(id);
    if (name === undefined) {
      name = store.journal.automationName(id);
      known.set(id, name);
    }
    return name;
  };
}
/** The names of the automations among those who did something; one with no name is left out. */
const automationNames = (bys: Iterable<string>, nameOf: (by: string) => string | null) =>
  Object.fromEntries(
    [...new Set(bys)].flatMap((by) => {
      const name = nameOf(by);
      return name ? [[by, name] as const] : [];
    }),
  );

/**
 * Who made, changed and edited each record: what an automation's run wrote is the automation's (DT-19, task 313),
 * whatever name is kept with it.
 */
export function systemColumns(store: UserStore, ids: string[]): Record<string, SystemColumns> {
  const meta = store.audit.meta(ids);
  const runs = store.audit.metaByRuns(ids);
  const nameOf = automationNamer(store);
  const out: Record<string, SystemColumns> = {};
  for (const id of ids) {
    const s = store.get(id);
    if (!s) continue;
    const m = meta.get(id);
    const who = runs.get(id) ?? m;
    const automations = runs.has(id) ? automationNames(who?.editors ?? [], nameOf) : {};
    out[id] = {
      created: s.entity.created,
      updated: s.entity.updated,
      version: s.entity.version,
      createdBy: who?.createdBy ?? null,
      updatedBy: who?.updatedBy ?? null,
      editors: who?.editors ?? [],
      viewers: m?.viewers ?? [],
      seenAt: m?.seenAt ?? null,
      origin: entityLabel(s)?.integrity ?? null,
      size: JSON.stringify(s.entity.values).length + (s.entity.body?.length ?? 0),
      ...(Object.keys(automations).length ? { automations } : {}),
    };
  }
  return out;
}

const DAY = 86_400_000;
/** A quarter of an hour: the step the activity is kept in (the store's `activityIn`). */
const QUARTER = 15 * 60_000;
const range = (url: URL, now: number) => {
  const to = Number(url.searchParams.get("to")) || now;
  const from = Number(url.searchParams.get("from")) || to - 30 * DAY;
  return { from, to };
};

/** A record and its fields as `names` reads them. */
export const seenAs = (entity: string, type: string, fields: string[] = []): Seen => ({
  entity,
  type,
  version: 0,
  fields,
  shapes: [],
  body: null,
  files: [],
});

/** By id: the names of collections and fields, and the titles of records. */
export interface AuditNames {
  types: Record<string, string>;
  fields: Record<string, string>;
  titles: Record<string, string>;
}
/** Names for the ids an answer mentions: collections, fields, and the titles of rows. */
export function names(store: UserStore, seen: Seen[]): AuditNames {
  const types = store.schema().types;
  const out: AuditNames = { types: {}, fields: {}, titles: {} };
  for (const s of seen) {
    const t = types[s.type];
    if (!t) continue;
    out.types[t.id] = t.name;
    for (const f of [...s.fields, ...s.shapes]) {
      const d = t.fields.find((x) => x.id === f);
      if (d) out.fields[f] = d.name;
    }
    if (out.titles[s.entity] === undefined) {
      const e = store.get(s.entity);
      out.titles[s.entity] = e ? String(e.entity.values[t.titleField] ?? "") : "";
    }
  }
  return out;
}

/**
 * The «Actividad» numbers: per day and actor, per collection and actor, and the totals of the period. Every figure
 * is counted, never read row by row: the reads and changes from the kept activity per quarter, the runs, proposals
 * and readings with a count (task 108: thirty days of the audit and a year of runs read on every open of «Todas las
 * páginas» held the server a quarter to half a second with the owner's volume).
 */
export function auditSummary(store: UserStore, url: URL, now: number) {
  const { from, to } = range(url, now);
  const types = store.schema().types;
  const days = new Map<string, { day: string; by: string; reads: number; writes: number }>();
  const perType = new Map<string, { type: string; by: string; reads: number; writes: number }>();
  for (const r of store.audit.activityIn(from, to)) {
    const day = new Date(r.q * QUARTER).toISOString().slice(0, 10);
    const d = days.get(`${day}|${r.by}`) ?? { day, by: r.by, reads: 0, writes: 0 };
    d.reads += r.reads;
    d.writes += r.writes;
    days.set(`${day}|${r.by}`, d);
    const t = perType.get(`${r.type}|${r.by}`) ?? { type: r.type, by: r.by, reads: 0, writes: 0 };
    t.reads += r.reads;
    t.writes += r.writes;
    perType.set(`${r.type}|${r.by}`, t);
  }
  // Only who did something: a quarter kept with nothing in it is not a row of the chart.
  const activity = [...days.values()]
    .filter((r) => r.reads || r.writes)
    .sort((a, b) => a.day.localeCompare(b.day) || a.by.localeCompare(b.by));
  const byType = [...perType.values()].filter((r) => r.reads || r.writes);
  const proposals = store.journal.countProposalsIn(from, to);
  return {
    from,
    to,
    activity,
    byType: byType.map((r) => ({ ...r, name: types[r.type]?.name ?? r.type })),
    totals: {
      reads: activity.reduce((n, r) => n + r.reads, 0),
      writes: activity.reduce((n, r) => n + r.writes, 0),
      ...store.audit.changes(from, to),
      proposals: proposals.made,
      accepted: proposals.accepted,
      requests: store.journal.countRunsIn(from, to, "background"),
      readings: store.audit.countActions({
        from,
        to,
        byPrefix: "model:reader:",
        tool: "model.reader",
      }),
    },
  };
}

/** What a person changed by hand, or an automation by its run, as one line: the saves of one sitting in a record are one change. */
interface HandChange {
  /** Its operations, newest first: what undoing it takes back. */
  seqs: number[];
  at: number;
  by: string;
  /** An automation's (`by` is `automation:<id>`): how it is named. */
  name?: string;
  kind: string;
  target: string;
  type: string;
  fields: string[];
  body: boolean;
  /** It took back an earlier change («Deshacer»). */
  undoing: boolean;
  undone: boolean;
  undoable: boolean;
}
/** Two saves of a record's fields this near, with nothing else between them, are the same change (a note being written). */
const SITTING_MS = 10 * 60_000;

/**
 * The changes no action tells of, a person's by hand, an import's and an automation's, newest first, before operation `before`: at most `limit` lines. `upTo`: the time of the
 * last operation read, when there may be more before it (null: all were read).
 */
function handChanges(
  store: UserStore,
  q: {
    before?: number;
    type?: string;
    by?: string;
    byPrefix?: string;
    run?: string;
    limit: number;
  },
): { lines: HandChange[]; upTo: number | null } {
  // A note being written is saved many times: read some more than the lines asked for.
  const read = q.limit * 5;
  // With what an import wrote, which no action tells of either.
  const records = userTypes(store).map((t) => t.id);
  const ops = store.handOps({ ...q, limit: read, records });
  const upTo = ops.length === read ? (ops.at(-1)?.at ?? null) : null;
  const types = store.typesOf([...new Set(ops.map((o) => o.target))]);
  const schema = store.schema().types;
  const out: HandChange[] = [];
  const named = automationNamer(store);
  const nameOf = (by: string) => {
    const name = named(by);
    return name ? { name } : {};
  };
  for (const o of ops) {
    const type = o.kind === "schema" ? o.target : (types.get(o.target) ?? "");
    // A page is said whole: its fields are Boni's own (its blocks, its place), not the owner's.
    const shown =
      type === "page"
        ? []
        : o.fields.filter((f) => !schema[type]?.fields.find((x) => x.id === f)?.hidden);
    const prev = out.at(-1);
    if (
      prev?.kind === "update" &&
      o.kind === "update" &&
      prev.target === o.target &&
      prev.by === o.by &&
      prev.undone === o.undone &&
      !prev.undoing &&
      o.undoes === null &&
      // Nobody else's change between them: undoing the line would go over it.
      o.next === prev.seqs.at(-1) &&
      prev.at - o.at < SITTING_MS
    ) {
      prev.seqs.push(o.seq);
      prev.fields = [...new Set([...prev.fields, ...shown])];
      prev.body ||= o.body;
      continue;
    }
    if (out.length === q.limit) break;
    out.push({
      seqs: [o.seq],
      at: o.at,
      by: o.by,
      ...nameOf(o.by),
      kind: o.schema === "create_type" ? "schema-create" : o.kind,
      target: o.target,
      type,
      fields: shown,
      body: o.body,
      undoing: o.undoes !== null,
      undone: o.undone,
      undoable: !o.undone && !!schema[type] && o.hand && undoableHand(store, o, type),
    });
  }
  return { lines: out, upTo };
}

/**
 * Whether «Auditoría» can take a change back: a record's latest one, or the latest still in effect once those after it
 * were taken back. A collection's is undone from its own menus, and a page's from the page, which has its own Undo.
 */
const undoableHand = (
  store: UserStore,
  o: { seq: number; kind: string; next: number | null; undoes: number | null },
  type: string | undefined,
) =>
  o.kind !== "schema" &&
  o.kind !== "purge" &&
  type !== "page" &&
  (o.next === null || (o.undoes === null && !store.changedSince(o.seq)));

/** As many as one press may write: a series of years changed or deleted whole (seriesEdit.ts). */
const MOST_UNDONE = 10_000;
/**
 * A person's own change taken back from «Auditoría»: its operations, newest first, of one record or, where one press
 * wrote several («Hoy», leftUndone.ts), of each. Only by hand and only while nothing changed any of them since, all of it
 * or nothing; null when it cannot be (the app says so).
 */
export function undoHand(store: UserStore, device: string, body: unknown): number | null {
  const seqs = (body as { seqs?: unknown } | null)?.seqs;
  if (!Array.isArray(seqs) || !seqs.length || seqs.length > MOST_UNDONE) return null;
  if (!seqs.every((s): s is number => Number.isInteger(s))) return null;
  const order = [...new Set(seqs)].sort((a, b) => b - a);
  const mine = new Map<number, ReturnType<UserStore["handOps"]>[number]>();
  // The store gives at most a thousand at a time: a series of years is more.
  for (let before = (order[0] as number) + 1; before > (order.at(-1) as number); ) {
    const part = store.handOps({ before, limit: 1000 });
    for (const o of part) mine.set(o.seq, o);
    if (part.length < 1000) break;
    before = part.at(-1)?.seq ?? 0;
  }
  // Of each record one change after another, with nobody else's between them, the newest still there to take back.
  const later = new Map<string, number>();
  for (const s of order) {
    const o = mine.get(s);
    if (!o || o.undone) return null;
    const after = later.get(o.target);
    if (after !== undefined && o.next !== after) return null;
    if (after === undefined && !undoableHand(store, o, store.typesOf([o.target]).get(o.target)))
      return null;
    later.set(o.target, s);
  }
  try {
    store.batch(() => {
      for (const s of order) store.undo(s, { actor: "user", device });
    });
  } catch {
    return null;
  }
  return order.length;
}

/** Who took a proposal: the runs that accepted one, each with whether Boni did it alone. */
function acceptedBy(store: UserStore, runs: (string | null)[]): Map<string, "person" | "alone"> {
  const out = new Map<string, "person" | "alone">();
  let alone: Set<string> | null = null;
  for (const id of new Set(runs)) {
    if (!id || store.journal.run(id)?.origin !== "accepted") continue;
    alone ??= aloneRuns(store);
    out.set(id, alone.has(id) ? "alone" : "person");
  }
  return out;
}

/** An answer to an automation's cell, or Boni's pause of it (AU-209, AU-210): the cell in words, `on`. */
const onCell = (store: UserStore, a: { tool: string; target: unknown }) =>
  a.tool.startsWith(LEARN_TOOL) ? { on: cellWords(store, a.target) } : {};

/** What `names` reads of a record: its collection and its title. */
const named = (store: UserStore, targets: readonly string[]): Seen[] =>
  [...new Set(targets)].flatMap((id) => {
    const e = store.get(id, { body: false });
    return e ? [seenAs(id, e.entity.type)] : [];
  });

/**
 * The latest actions (newest first, before `before`), each with what it saw, in words; and beside them the changes no
 * action tells of (before operation `beforeOp`): what a person created, edited, deleted or restored by hand (tasks 220
 * and 222; `changes=1`: an app from before pages by the actions alone). Together they are `limit` lines at most, the
 * newest of both: each list goes on from its own last one.
 */
export function auditActions(store: UserStore, url: URL) {
  const before = Number(url.searchParams.get("before")) || undefined;
  const beforeOp = Number(url.searchParams.get("beforeOp")) || undefined;
  const by = url.searchParams.get("by") ?? undefined;
  const run = url.searchParams.get("run") ?? undefined;
  const byPrefix = url.searchParams.get("who") ?? undefined;
  const type = url.searchParams.get("type") ?? undefined;
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);
  const q = {
    ...(by ? { by } : {}),
    ...(run ? { run } : {}),
    ...(byPrefix ? { byPrefix } : {}),
    ...(type ? { type } : {}),
    limit,
  };
  const actions = store.audit.actions({
    ...q,
    ...(before ? { before } : {}),
  });
  const { lines: hand, upTo } =
    url.searchParams.get("changes") === "1"
      ? handChanges(store, { ...q, ...(beforeOp ? { before: beforeOp } : {}) })
      : { lines: [], upTo: null };
  // The newest `limit` of both: what is left of each is asked from where it ended.
  const newest = [...actions.map((x) => x.at), ...hand.map((x) => x.at)]
    .sort((a, b) => b - a)
    .slice(0, limit);
  const more =
    actions.length + hand.length > limit ||
    actions.length === limit ||
    hand.length === limit ||
    upTo !== null;
  // Nothing older than what was read of the changes by hand either: it would be shown before what is still to read.
  const floor = Math.max(
    actions.length + hand.length > limit ? (newest.at(-1) ?? 0) : 0,
    hand.length === limit ? 0 : (upTo ?? 0),
  );
  const shown = actions.filter((x) => x.at >= floor);
  const changes = hand.filter((x) => x.at >= floor);
  const seen = store.audit.accessOf(shown.map((a) => a.seq));
  const all = [...seen.values()].flat();
  // What each action changed: its own operations, or, for an MCP call, those of its run.
  const wrote = (a: (typeof actions)[number]) =>
    (a.tool.startsWith("mcp.") && a.run ? store.log({ run: a.run }) : store.log({ action: a.seq }))
      .filter((o) => o.kind !== "schema")
      .map((o) => ({ kind: o.kind, target: o.target }));
  const changed = shown.map((a) => wrote(a));
  const titles = names(
    store,
    named(store, [...changed.flat().map((w) => w.target), ...changes.map((c) => c.target)]),
  );
  const types = store.schema().types;
  const fields: Record<string, string> = {};
  for (const c of changes)
    for (const f of c.fields) {
      const d = types[c.type]?.fields.find((x) => x.id === f);
      if (d) fields[f] = d.name;
    }
  const n = names(store, all);
  const accepted = acceptedBy(
    store,
    shown.map((a) => a.run),
  );
  return {
    actions: shown.map((a, i) => ({
      ...a,
      seen: seen.get(a.seq) ?? [],
      wrote: changed[i] ?? [],
      ...onCell(store, a),
      ...(a.run && accepted.has(a.run) ? { accepted: accepted.get(a.run) } : {}),
    })),
    changes,
    more,
    names: {
      types: { ...titles.types, ...n.types },
      fields: { ...fields, ...n.fields },
      titles: { ...titles.titles, ...n.titles },
    },
  };
}

/** One action in full: for a model call, what was sent and what the model answered (its own text). */
export function auditAction(store: UserStore, seq: number) {
  const a = store.audit.actions({ before: seq + 1, limit: 1 })[0];
  if (!a || a.seq !== seq) return null;
  const seen = store.audit.accessOf([seq]).get(seq) ?? [];
  const call = a.call !== null ? store.journal.modelCallById(a.call) : null;
  const ops = a.run
    ? store
        .log({ run: a.run })
        .filter((o) => o.kind !== "schema")
        .map((o) => ({
          seq: o.seq,
          at: o.at,
          kind: o.kind,
          target: o.target,
          by: o.by,
          after: o.after,
        }))
    : [];
  const accepted = acceptedBy(store, [a.run]).get(a.run ?? "");
  // What it wrote is named too, also what it saw nothing of (a record it made).
  const wrote = names(
    store,
    named(
      store,
      ops.map((o) => o.target),
    ),
  );
  const saw = names(store, seen);
  return {
    action: { ...a, seen, ...onCell(store, a), ...(accepted ? { accepted } : {}) },
    names: {
      types: { ...wrote.types, ...saw.types },
      fields: saw.fields,
      titles: { ...wrote.titles, ...saw.titles },
    },
    ...(call
      ? {
          call: {
            role: call.role,
            model: call.model,
            request: call.request,
            response: call.response,
          },
        }
      : {}),
    ops,
  };
}

/** How much of a text a row's history carries: enough to know it by; whole, it is asked for alone (`auditRowWas`). */
const WAS_TEXT = 200;
/** A change of a row, and the collection the row was in before it. */
interface Was {
  seq: number;
  type: string;
  before: unknown;
}
/** The changes of a row's log (the oldest first) with the collection it was in before each: it may have moved since. */
function wasIn(log: readonly { seq: number; kind: string; before: unknown }[], now: string): Was[] {
  let type = now;
  return log.toReversed().flatMap((o) => {
    if (o.kind !== "update") return [];
    type = (o.before as { type?: string } | null)?.type ?? type;
    return [{ seq: o.seq, type, before: o.before }];
  });
}
/**
 * What the fields of a change held before it, only those that could be put back: a column still there, and the value
 * as it would keep it now (its kind or its list may have changed since, or the row be in another collection). None: it
 * was empty.
 */
function valuesBefore(store: UserStore, def: TypeDef | undefined, was: Was, whole = false) {
  const had = (was.before as { values?: Record<string, Value> } | null)?.values ?? {};
  const values = def ? store.asNow(was.seq, was.type, def.id, had) : had;
  return Object.fromEntries(
    Object.entries(values).flatMap(([id, v]) => {
      const f = def?.fields.find((x) => x.id === id);
      if (!f || f.hidden || f.archived || !checkValue(f, v ?? null).ok) return [];
      return [[id, typeof v === "string" && !whole ? v.slice(0, WAS_TEXT) : (v ?? null)]];
    }),
  );
}

/** What a row held before one change of its history, whole: its fields, and its text when that changed it (task 220). */
export function auditRowWas(store: UserStore, id: string, seq: number) {
  const s = store.get(id, { body: false });
  const o = s && wasIn(store.log({ target: id }), s.entity.type).find((x) => x.seq === seq);
  if (!s || !o) return null;
  const text = (o.before as { body?: string | null } | null)?.body;
  return {
    values: valuesBefore(store, store.schema().types[s.entity.type], o, true),
    ...(text !== undefined ? { body: text ?? "" } : {}),
  };
}

/** One row's history: its system columns, who saw it, every change, and who wrote each line of its text. */
export function auditRow(store: UserStore, id: string) {
  const s = store.get(id);
  if (!s) return null;
  const seenBy = store.audit.seenBy(id, 200);
  const def = store.schema().types[s.entity.type];
  const log = store.log({ target: id });
  const before = new Map(wasIn(log, s.entity.type).map((w) => [w.seq, w]));
  const actors = store.access.actorsOf(log.map((o) => o.seq));
  /** Who made a change: its run's automation, else who its row keeps. */
  const whoDid = (o: { seq: number; by: string }) => {
    const actor = actors.get(o.seq);
    return actor !== undefined && automationIn(actor) !== null ? actor : o.by;
  };
  const changes = log.map((o) => {
    const after = (o.after ?? {}) as {
      values?: Record<string, unknown>;
      entity?: { values?: Record<string, unknown> };
      body?: unknown;
    };
    // Boni's own hidden fields (the vault path, the note's hash) are not what anyone changed.
    const fields = Object.keys(after.values ?? after.entity?.values ?? {}).filter(
      (f) => !def?.fields.find((x) => x.id === f)?.hidden,
    );
    const body =
      "body" in after || (after.entity !== undefined && "body" in (after.entity as object));
    const was = before.get(o.seq);
    return {
      seq: o.seq,
      at: o.at,
      kind: o.kind,
      by: whoDid(o),
      run: o.run,
      fields,
      body,
      ...(was ? { was: valuesBefore(store, def, was) } : {}),
    };
  });
  const related = new Set(
    changes.flatMap((c) =>
      Object.entries(c.was ?? {}).flatMap(([f, v]) =>
        def?.fields.find((x) => x.id === f)?.type === "relation" ? [v].flat().map(String) : [],
      ),
    ),
  );
  return {
    columns: systemColumns(store, [id])[id],
    seenBy,
    changes,
    blame: blame(store.bodyVersions(id).map((v) => ({ ...v, by: whoDid(v) }))),
    automations: automationNames(
      changes.map((c) => c.by),
      automationNamer(store),
    ),
    names: names(store, [
      ...seenBy,
      seenAs(id, s.entity.type, def?.fields.map((f) => f.id) ?? []),
      // What its relations held before is said by its title.
      ...[...related].flatMap((r) => {
        const e = store.get(r, { body: false });
        return e ? [seenAs(r, e.entity.type)] : [];
      }),
    ]),
    body: BODY,
  };
}

/** How long one turn of the storage figures' catching up may hold the event loop, in ms (task 107, A-28). */
export const STORAGE_SLICE_MS = 25;
const catchingUp = new WeakMap<UserStore, Promise<void>>();

/**
 * The kept storage figures brought up to date a slice at a time, the event loop free between slices (task 107: the
 * first «Todas las páginas» after this deploy counts the whole history once, which summed at once held the NAS's
 * server 40 s). Requests at the same time wait for the same catching up.
 */
export function storageCaughtUp(store: UserStore, ms = STORAGE_SLICE_MS): Promise<void> {
  const going = catchingUp.get(store);
  if (going) return going;
  const turn = () => new Promise<void>((r) => setImmediate(r));
  const p = (async () => {
    // Each slice in a turn of its own: never in the request's turn, nor in the one that answers it (together they
    // held the loop twice a slice, 2026-11-13).
    do {
      await turn();
    } while (!store.audit.storageCatchUp(ms));
    await turn();
  })().finally(() => catchingUp.delete(store));
  catchingUp.set(store, p);
  return p;
}

/**
 * How much each part takes, and what could go when it grows (nothing is deleted by default: decided 2026-10-24).
 * Advice is codes and numbers; the app says it in words.
 */
export async function auditStorage(store: UserStore) {
  await storageCaughtUp(store);
  // Caught up: what is left is what arrived in the last turn, and the records' own sizes (thousands of rows).
  const st = store.audit.storage();
  const types = store.schema().types;
  const advice: { code: string; bytes: number; type?: string }[] = [];
  const MB = 1024 * 1024;
  if (st.modelCalls.bytes > 100 * MB || st.modelCalls.bytes > st.total * 0.3)
    advice.push({ code: "model-texts", bytes: st.modelCalls.bytes });
  for (const t of st.types)
    if (t.history > 50 * MB && t.history > t.bytes * 5)
      advice.push({ code: "history", bytes: t.history, type: t.type });
  return {
    ...st,
    types: st.types.map((t) => ({ ...t, name: types[t.type]?.name ?? t.type })),
    advice,
  };
}
