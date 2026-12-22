import { checkValue, type TypeDef } from "@boni/entities";
import { type AiLevel, BODY, blame, entityLabel, type Seen, type UserStore } from "@boni/store";
import { userTypes } from "./data.ts";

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
}

export function systemColumns(store: UserStore, ids: string[]): Record<string, SystemColumns> {
  const meta = store.audit.meta(ids);
  const out: Record<string, SystemColumns> = {};
  for (const id of ids) {
    const s = store.get(id);
    if (!s) continue;
    const m = meta.get(id);
    out[id] = {
      created: s.entity.created,
      updated: s.entity.updated,
      version: s.entity.version,
      createdBy: m?.createdBy ?? null,
      updatedBy: m?.updatedBy ?? null,
      editors: m?.editors ?? [],
      viewers: m?.viewers ?? [],
      seenAt: m?.seenAt ?? null,
      origin: entityLabel(s)?.integrity ?? null,
      size: JSON.stringify(s.entity.values).length + (s.entity.body?.length ?? 0),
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
const seenAs = (entity: string, type: string, fields: string[] = []): Seen => ({
  entity,
  type,
  version: 0,
  fields,
  shapes: [],
  body: null,
  files: [],
});

/** Names for the ids an answer mentions: collections, fields, and the titles of rows. */
function names(store: UserStore, seen: Seen[]) {
  const types = store.schema().types;
  const out = {
    types: {} as Record<string, string>,
    fields: {} as Record<string, string>,
    titles: {} as Record<string, string>,
  };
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

/**
 * The latest actions (newest first, before `before`), each with what it saw, in words; and among them, by when, the
 * changes to the user's records that no action tells of (before `beforeOp`): what a person edited, deleted or restored
 * (task 220; `changes=1`: an app from before pages by the actions alone). `next`: where the following page starts.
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
    limit: limit + 1,
  };
  const actions = store.audit.actions({
    ...q,
    ...(before ? { before } : {}),
    ...(type ? { type } : {}),
  });
  const mine =
    url.searchParams.get("changes") === "1"
      ? userTypes(store).filter((t) => !type || t.id === type)
      : [];
  const lone = mine.length
    ? store.audit.loneChanges({
        ...q,
        types: mine.map((t) => t.id),
        ...(beforeOp ? { before: beforeOp } : {}),
      })
    : [];
  // One page of both, by when: each keeps its own order, so each goes on after its own last one.
  let a = 0;
  let c = 0;
  while (a + c < limit && (a < actions.length || c < lone.length)) {
    const [x, y] = [actions[a], lone[c]];
    if (y && (!x || y.at > x.at)) c++;
    else a++;
  }
  const more = a < actions.length || c < lone.length;
  const next = {
    before: actions[a - 1]?.seq ?? before ?? null,
    beforeOp: lone[c - 1]?.seq ?? beforeOp ?? null,
  };
  actions.length = a;
  lone.length = c;
  const seen = store.audit.accessOf(actions.map((a) => a.seq));
  const all = [...seen.values()].flat();
  // What each action changed: its own operations, or, for an MCP call, those of its run.
  const wrote = (a: (typeof actions)[number]) =>
    (a.tool.startsWith("mcp.") && a.run ? store.log({ run: a.run }) : store.log({ action: a.seq }))
      .filter((o) => o.kind !== "schema")
      .map((o) => ({ kind: o.kind, target: o.target }));
  const changed = actions.map((a) => wrote(a));
  const titles = names(
    store,
    changed.flat().flatMap((w) => {
      const e = store.get(w.target);
      return e ? [seenAs(w.target, e.entity.type)] : [];
    }),
  );
  const n = names(store, [...all, ...lone.map((o) => seenAs(o.target, o.type, o.fields))]);
  const visible = new Set(mine.flatMap((t) => t.fields.filter((f) => !f.hidden).map((f) => f.id)));
  const entries = [
    ...actions.map((a, i) => ({
      ...a,
      seen: seen.get(a.seq) ?? [],
      wrote: changed[i] ?? [],
    })),
    ...lone.map(({ kind, target, type, fields, body, ...o }) => ({
      ...o,
      tool: `data.${kind}`,
      decision: "allow" as const,
      seen: [],
      wrote: [{ kind, target }],
      // A change of the history, not an action: its number is the operation's.
      change: { type, fields: fields.filter((f) => visible.has(f)), body },
    })),
  ];
  return {
    actions: entries.sort((x, y) => y.at - x.at),
    next: more ? next : null,
    names: {
      types: { ...titles.types, ...n.types },
      fields: n.fields,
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
  return {
    action: { ...a, seen },
    names: names(store, seen),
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
/**
 * What the fields of a change held before it, only those that could be put back: a column still there that takes that
 * value (its kind may have changed since). None: it was empty.
 */
function valuesBefore(def: TypeDef | undefined, before: unknown, whole = false) {
  const values = (before as { values?: Record<string, unknown> } | null)?.values ?? {};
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
  const o = store.log({ target: id }).find((x) => x.seq === seq && x.kind === "update");
  if (!s || !o) return null;
  const text = (o.before as { body?: string | null } | null)?.body;
  return {
    values: valuesBefore(store.schema().types[s.entity.type], o.before, true),
    ...(text !== undefined ? { body: text ?? "" } : {}),
  };
}

/** One row's history: its system columns, who saw it, every change, and who wrote each line of its text. */
export function auditRow(store: UserStore, id: string) {
  const s = store.get(id);
  if (!s) return null;
  const seenBy = store.audit.seenBy(id, 200);
  const def = store.schema().types[s.entity.type];
  const changes = store.log({ target: id }).map((o) => {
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
    return {
      seq: o.seq,
      at: o.at,
      kind: o.kind,
      by: o.by,
      run: o.run,
      fields,
      body,
      ...(o.kind === "update" ? { was: valuesBefore(def, o.before) } : {}),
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
    blame: blame(store.bodyVersions(id)),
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
