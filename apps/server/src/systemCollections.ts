import { createHash } from "node:crypto";
import { civilFromDays, pad2, toLocal } from "@boni/calendar";
import type { Entity, FieldDef, FieldType, SelectOption, TypeDef } from "@boni/entities";
import { label } from "@boni/entities";
import type { ModelCallUse, RunMark, RunRow, UserStore } from "@boni/store";
import { SYS } from "@boni/views";
import { timed } from "./perf.ts";
import { leanRun, type MailSeen, type RunWhat, whatOf } from "./runInfo.ts";

/**
 * Boni's own records as collections (decided 2026-10-25, design audit: everything shown comes from collections):
 * «Llamadas a modelos» (each call of the journal), «Actividad de Boni» (per day, actor and collection, what was
 * read and what changed, from the audit) and «Ejecuciones» (each run of the journal). They are made here on each
 * read, never stored: read only, outside the store's schema, so the agent's view and the MCP never see them, and
 * no write can reach them. Pages count them with the same blocks as any collection.
 *
 * Option ids are stable (a use's or a «Qué»'s by name, the rest by a hash of what they stand for), so a page's
 * filter on one keeps working as rows come and go. Days are UTC, as the audit groups them.
 */

// Ids, fields and the «Qué» options are packages/views SYS (the template pages name them).
export const SYS_CALLS = SYS.calls.id;
export const SYS_ACTIVITY = SYS.activity.id;
export const SYS_RUNS = SYS.runs.id;
/** «Mis datos» (myData.ts): made apart, on each read, over these (it lists them too). */
export const SYS_DATA = SYS.data.id;
/** «Flujos» (flowsCollection.ts): made apart, on each read, from the account's flows. */
export const SYS_FLOWS_ID = SYS.flows.id;
export const SYSTEM_COLLECTIONS = [
  SYS_CALLS,
  SYS_ACTIVITY,
  SYS_RUNS,
  SYS_DATA,
  SYS_FLOWS_ID,
] as const;
export const isSystemCollection = (id: string) =>
  (SYSTEM_COLLECTIONS as readonly string[]).includes(id);

/** «Qué» of an activity row: stable ids a page's filter names. */
export const READ = SYS.activity.read;
export const WROTE = SYS.activity.wrote;
/** «Uso» of a call, by the journal's role (an evaluation's role is `eval-<role>`). */
const USES: Record<string, string> = {
  planner: "Agente",
  reader: "Lector",
  decider: "Decisor",
  reviewer: "Revisor",
  eval: "Evaluación",
};
const useOf = (role: string) => (role.startsWith("eval-") ? "eval" : USES[role] ? role : "planner");

/** How far back the rows go: a year and a bit, enough for a block's longest period. */
export const SYSTEM_DAYS = 400;
const DAY = 86_400_000;

const L = label("own", "personal", []);
const hashId = (prefix: string, s: string) =>
  `o_${prefix}_${createHash("sha256").update(s).digest("hex").slice(0, 10)}`;
const field = (id: string, name: string, type: FieldType, options?: SelectOption[]): FieldDef => ({
  id,
  key: id.slice(2),
  name,
  type,
  ...(options ? { options } : {}),
  label: L,
});
const typeDef = (
  id: string,
  key: string,
  name: string,
  icon: string,
  fields: FieldDef[],
): TypeDef => ({
  id,
  key,
  name,
  icon,
  fields,
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: L,
});
/** An instant's day where the account lives: a call at 00:30 in Madrid on the 1st is the 1st's (UTC says the 31st). */
const dayIn = (tz: string) => (ms: number) => {
  const { y, m, d } = civilFromDays(toLocal(ms, tz).day);
  return `${y}-${pad2(m)}-${pad2(d)}`;
};
const shortModel = (id: string) => id.split("/").pop() || id;

/** Who did something, in words, as the app's audit says it (apps/boni-web Dash.tsx `whoName`). */
export function whoName(by: string): string {
  if (by.startsWith("user:")) return `Tú · ${by.slice(5)}`;
  if (by.startsWith("mcp:")) return `MCP · ${by.slice(4)}`;
  if (by.startsWith("model:")) {
    const [, role = "", ...rest] = by.split(":");
    const name = USES[useOf(role)] ?? role;
    return rest.length ? `${name} · ${shortModel(rest.join(":"))}` : name;
  }
  if (by === "import") return "Importación";
  if (by.startsWith("connector")) return "Correo";
  if (by === "system") return "Sistema";
  return "Boni";
}

/** What a run was, in the owner's words (as the app's Registro says it, Chat.tsx `runTitle`). */
function runTitle(w: RunWhat): string {
  switch (w.kind) {
    case "request":
      return w.text ? `Petición: ${w.text}` : "Conversación";
    case "mail":
      return `Correo: ${w.subject}`;
    case "measure":
      return w.subject ? `Guía medida: ${w.subject}` : "Guía medida";
    case "review":
      return "Revisión de la guía";
    case "accepted":
      return "Propuesta aceptada";
    case "flow":
      return w.flow;
    default:
      return "Ejecución";
  }
}

/** Options of a select from the values met, in order of their names; each keeps the id `idOf` gives it. */
function optionsFrom(
  values: Iterable<string>,
  idOf: (v: string) => string,
  nameOf: (v: string) => string,
) {
  const out = new Map<string, SelectOption>();
  for (const v of values) if (!out.has(v)) out.set(v, { id: idOf(v), name: nameOf(v), label: L });
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export interface SystemCollections {
  types: Record<string, TypeDef>;
  rows: (type: string) => Entity[];
  /** How many rows one has, without making them (the list of collections only counts them; task 43). */
  count: (type: string) => number;
}

/**
 * How long one account's are reused while nothing new was recorded (the app lists collections and computes blocks
 * in a row). Their rows are dated by day, so a few minutes change nothing in them (task 43: made again every 10 s,
 * listing the collections cost the NAS up to a second).
 */
const FRESH_MS = 5 * 60_000;
const recent = new WeakMap<UserStore, { at: number; key: string; sys: SystemCollections }>();

/** A quarter of an hour, as the store counts the activity (every zone's offset is a whole number of them). */
const QUARTER = 15 * 60_000;
type DayCount = { day: string; by: string; type: string; reads: number; writes: number };

/**
 * Boni's activity over the window as a running sum per account (task 43): counted once, then only the actions and
 * operations recorded since are added, each quarter of an hour to its day once; the days before the window go.
 * Counting the thirty days again whenever a read was recorded held the NAS up to eight seconds.
 */
const running = new WeakMap<
  UserStore,
  {
    tz: string;
    from: number;
    action: number;
    op: number;
    days: Map<string, DayCount>;
    dayOfQ: Map<number, string>;
  }
>();
function activityOf(
  store: UserStore,
  from: number,
  now: number,
  tz: string,
  day: (ms: number) => string,
): DayCount[] {
  let r = running.get(store);
  if (!r || r.tz !== tz || from < r.from) {
    r = { tz, from, action: 0, op: 0, days: new Map(), dayOfQ: new Map() };
    running.set(store, r);
  }
  const got = store.audit.activitySince(r.action, r.op, r.from);
  for (const x of got.rows) {
    if (x.q * QUARTER > now) continue;
    let d = r.dayOfQ.get(x.q);
    if (d === undefined) {
      d = day(x.q * QUARTER);
      r.dayOfQ.set(x.q, d);
    }
    const key = `${d}|${x.by}|${x.type}`;
    const c = r.days.get(key) ?? { day: d, by: x.by, type: x.type, reads: 0, writes: 0 };
    c.reads += x.reads;
    c.writes += x.writes;
    r.days.set(key, c);
  }
  r.action = got.action;
  r.op = got.op;
  const first = day(from);
  for (const [k, c] of r.days) if (c.day < first) r.days.delete(k);
  for (const q of r.dayOfQ.keys()) if ((q + 1) * QUARTER < from - DAY) r.dayOfQ.delete(q);
  return [...r.days.values()]
    .map((c) => ({ ...c }))
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) || a.by.localeCompare(b.by) || a.type.localeCompare(b.type),
    );
}

/**
 * The runs of the window as kept per account (task 168): read once, then only the runs started or finished since
 * (`runsSince`, by index) and those still going; each kept lean (`leanRun`). Reading a year of runs, plans included,
 * whenever one was recorded held the owner's server whole seconds on its disk.
 */
const keptRuns = new WeakMap<
  UserStore,
  { from: number; mark: RunMark; runs: Map<string, RunRow> }
>();
export function runsOf(store: UserStore, from: number, to: number): RunRow[] {
  let k = keptRuns.get(store);
  // A window that starts earlier than the kept one is read again whole (the kept one let older runs go).
  if (!k || from < k.from) {
    k = { from, mark: { rowid: 0, finished: 0 }, runs: new Map() };
    keptRuns.set(store, k);
  }
  // The runs kept going are asked again by their ids: one may have finished at an instant before the mark (a clock
  // set back), or be gone.
  const open = [...k.runs.values()].filter((r) => r.finished === null).map((r) => r.id);
  const got = store.journal.runsSince(k.mark, open);
  for (const r of got.runs) k.runs.set(r.id, leanRun(r));
  const back = new Set(got.runs.map((r) => r.id));
  for (const id of open) if (!back.has(id)) k.runs.delete(id);
  k.mark = got.mark;
  k.from = from;
  const out: RunRow[] = [];
  for (const [id, r] of k.runs) {
    // Before the window: gone for good (it only moves forward).
    if (r.started < from) k.runs.delete(id);
    else if (r.started < to) out.push(r);
  }
  return out.sort((a, b) => a.started - b.started);
}

/**
 * The model calls of the window as kept per account (task 173, A-49): read once, then only the calls recorded since
 * (`modelCallsAfter`, by their number); a call never changes once recorded. Reading the window's calls on every
 * rebuild read a year of them whenever anything was recorded.
 */
const keptCalls = new WeakMap<UserStore, { from: number; last: number; calls: ModelCallUse[] }>();
export function callsOf(store: UserStore, from: number, to: number): ModelCallUse[] {
  let k = keptCalls.get(store);
  // A window that starts earlier than the kept one is read again whole (the kept one let older calls go).
  if (!k || from < k.from) {
    const last = store.journal.lastModelCall();
    const calls = store.journal.modelCallsIn(from, Number.MAX_SAFE_INTEGER);
    k = { from, last: calls.reduce((n, c) => Math.max(n, c.n), last), calls };
    keptCalls.set(store, k);
  } else {
    const got = store.journal.modelCallsAfter(k.last);
    for (const c of got) {
      k.last = Math.max(k.last, c.n);
      if (c.at >= from) k.calls.push(c);
    }
    if (got.length) k.calls.sort((a, b) => a.at - b.at || a.n - b.n);
    // Before the window: gone for good (it only moves forward).
    if (from > k.from) k.calls = k.calls.filter((c) => c.at >= from);
    k.from = from;
  }
  return k.calls.filter((c) => c.at < to);
}

/** What a finished run of «Ejecuciones» was and how many changes it made (its title and «Cambios»). */
type RunFacts = { title: string; changed: number };
/**
 * Each finished run's facts as last made, per account (task 168): made again for thousands of runs whenever one was
 * recorded, each with its operations and, for a request, its planner's call read. A finished run's title is what it was
 * when first made: a mail edited or deleted, or a flow renamed, afterwards keeps the old title until the server
 * starts again, as a record of what the run saw.
 */
const runFacts = new WeakMap<UserStore, Map<string, RunFacts>>();

/**
 * What each actor read and changed of each collection over the last `days` days (docs/flujos.md §4.7, F6): the same
 * running sum Boni's records keep (its window is `SYSTEM_DAYS`; only the days asked for are summed here).
 */
export function recentActivity(
  store: UserStore,
  o: { now: number; tz: string; days: number },
): { by: string; type: string; reads: number; writes: number }[] {
  const day = dayIn(o.tz);
  const first = day(o.now - o.days * DAY);
  const sum = new Map<string, { by: string; type: string; reads: number; writes: number }>();
  for (const c of activityOf(store, o.now - SYSTEM_DAYS * DAY, o.now, o.tz, day)) {
    if (c.day < first) continue;
    const k = `${c.by}|${c.type}`;
    const s = sum.get(k) ?? { by: c.by, type: c.type, reads: 0, writes: 0 };
    s.reads += c.reads;
    s.writes += c.writes;
    sum.set(k, s);
  }
  return [...sum.values()];
}

/** An actor of the audit as «Mis datos» names it (F6): the user, an assistant, a model's use, or Boni's own work. */
export function actorOf(by: string): {
  id: string;
  name: string;
  kind: "user" | "assistant" | "model" | "boni";
} {
  if (by.startsWith("user:")) return { id: "user", name: "Tú", kind: "user" };
  if (by.startsWith("mcp:"))
    return { id: by, name: `Asistente · ${by.slice(4, 44)}`, kind: "assistant" };
  if (by.startsWith("model:")) {
    const role = by.split(":")[1] ?? "";
    const use = useOf(role);
    return { id: `model:${use}`, name: USES[use] ?? role, kind: "model" };
  }
  if (by === "import") return { id: "import", name: "Importación", kind: "boni" };
  if (by.startsWith("connector")) return { id: "mail", name: "Correo", kind: "boni" };
  return { id: "boni", name: "Boni", kind: "boni" };
}

/**
 * Both collections for one account, over the last `SYSTEM_DAYS` days up to `now` (reused for `FRESH_MS` while nothing
 * new is recorded; the activity a running sum, `activityOf`). Their schema depends on the rows (a select's options
 * are the models, actors and collections met), so both are made together; `usdToEur` is the account's rate
 * («Modelos»), a call of unknown cost has no «Coste».
 */
export function systemCollections(
  store: UserStore,
  o: { now: number; usdToEur: number; tz: string },
): SystemCollections {
  // Anything recorded since (a change, a read, a model call, a run), another rate or another zone makes them again.
  const key = `${store.version()}|${store.audit.lastAction()}|${store.journal.lastModelCall()}|${store.journal.lastRun()}|${o.usdToEur}|${o.tz}`;
  const was = recent.get(store);
  if (was && was.key === key && o.now >= was.at && o.now - was.at < FRESH_MS) return was.sys;
  const sys = timed("Boni's own records", 500, () => makeSystemCollections(store, o));
  recent.set(store, { at: o.now, key, sys });
  return sys;
}

function makeSystemCollections(
  store: UserStore,
  o: { now: number; usdToEur: number; tz: string },
): SystemCollections {
  const from = o.now - SYSTEM_DAYS * DAY;
  // Each record dated by the account's day, as the blocks take «today» (http.ts): «this month» counts them right.
  const day = dayIn(o.tz);
  const calls = callsOf(store, from, o.now + 1);
  const activity = activityOf(store, from, o.now, o.tz, day);
  const runs = runsOf(store, from, o.now + 1);
  const schema = store.schema().types;

  const uses = optionsFrom(
    calls.map((c) => useOf(c.role)),
    (u) => `o_uso_${u}`,
    (u) => USES[u] ?? u,
  );
  const models = optionsFrom(
    calls.map((c) => c.model),
    (m) => hashId("m", m),
    shortModel,
  );
  const providers = optionsFrom(
    calls.map((c) => c.provider),
    (p) => hashId("p", p),
    (p) => p,
  );
  const who = optionsFrom(
    activity.map((a) => a.by),
    (b) => hashId("q", b),
    whoName,
  );
  const colName = (t: string) => schema[t]?.name ?? t;
  const cols = optionsFrom(
    activity.map((a) => a.type),
    (t) => hashId("c", t),
    colName,
  );
  const what: SelectOption[] = [
    { id: READ, name: "Leyó", label: L },
    { id: WROTE, name: "Cambió", label: L },
  ];
  const statusName = (s: string) =>
    s === "done"
      ? "Hecha"
      : s.startsWith("stopped")
        ? "Parada"
        : s === "proposed"
          ? "Propuesta"
          : s === "waiting"
            ? "Esperando"
            : s === "running"
              ? "En marcha"
              : "Otra";
  // Every state there is, met or not: a run that comes after the app read them has its name there (problem 299).
  const states = optionsFrom(
    ["done", "stopped", "proposed", "waiting", "running", ...runs.map((r) => r.status)].map(
      statusName,
    ),
    (s) => hashId("e", s),
    (s) => s,
  );
  const runCost = new Map<string, number>();
  for (const c of calls)
    if (c.cost !== null) runCost.set(c.run, (runCost.get(c.run) ?? 0) + c.cost);

  const types: Record<string, TypeDef> = {
    [SYS_CALLS]: typeDef(SYS_CALLS, "llamadas", "Llamadas a modelos", "🤖", [
      field("f_titulo", "Llamada", "text"),
      field("f_fecha", "Fecha", "date"),
      field("f_uso", "Uso", "select", uses),
      field("f_modelo", "Modelo", "select", models),
      field("f_prov", "Proveedor", "select", providers),
      field("f_coste", "Coste", "money"),
      field("f_tokens", "Tokens", "number"),
    ]),
    [SYS_ACTIVITY]: typeDef(SYS_ACTIVITY, "actividad", "Actividad de Boni", "🧾", [
      field("f_titulo", "Acción", "text"),
      field("f_fecha", "Fecha", "date"),
      field("f_quien", "Quién", "select", who),
      field("f_que", "Qué", "select", what),
      field("f_col", "Colección", "select", cols),
      field("f_filas", "Filas", "number"),
    ]),
    [SYS_RUNS]: typeDef(SYS_RUNS, "runs", "Ejecuciones", "📜", [
      field("f_titulo", "Ejecución", "text"),
      field("f_fecha", "Fecha", "date"),
      field("f_estado", "Estado", "select", states),
      field("f_segundos", "Segundos", "number"),
      field("f_cambios", "Cambios", "number"),
      field("f_coste", "Coste", "money"),
    ]),
  };

  let callRows: Entity[] | null = null;
  let activityRows: Entity[] | null = null;
  let runRows: Entity[] | null = null;
  const count = (type: string): number =>
    type === SYS_CALLS
      ? calls.length
      : type === SYS_ACTIVITY
        ? activity.reduce((n, a) => n + (a.reads ? 1 : 0) + (a.writes ? 1 : 0), 0)
        : type === SYS_RUNS
          ? runs.length
          : 0;
  // Each made only when asked for, and said in the log when it takes long (task 43).
  const made = (type: string, f: () => Entity[]) =>
    timed(`Boni's own rows (${types[type]?.key ?? type})`, 300, f);
  const rows = (type: string): Entity[] => {
    if (type === SYS_CALLS) {
      callRows ??= made(type, () =>
        calls.map((c) => {
          const use = useOf(c.role);
          const values: Entity["values"] = {
            f_titulo: `${USES[use] ?? use} · ${shortModel(c.model)}`,
            f_fecha: day(c.at),
            f_uso: `o_uso_${use}`,
            f_modelo: hashId("m", c.model),
            f_prov: hashId("p", c.provider),
            f_tokens: c.input + c.output,
          };
          if (c.cost !== null)
            values.f_coste = {
              amount: Math.round(c.cost * o.usdToEur * 1e6) / 1e6,
              currency: "EUR",
            };
          return { id: `sys_call_${c.n}`, type, values, created: c.at, updated: c.at, version: 1 };
        }),
      );
      return callRows;
    }
    if (type === SYS_ACTIVITY) {
      activityRows ??= made(type, () =>
        activity.flatMap((a) => {
          const at = Date.parse(`${a.day}T12:00:00Z`);
          const one = (kind: string, verb: string, n: number): Entity => ({
            id: `sys_act_${createHash("sha256").update(`${a.day}|${a.by}|${a.type}|${kind}`).digest("hex").slice(0, 16)}`,
            type,
            values: {
              f_titulo: `${whoName(a.by)} · ${verb} ${colName(a.type)}`,
              f_fecha: a.day,
              f_quien: hashId("q", a.by),
              f_que: kind,
              f_col: hashId("c", a.type),
              f_filas: n,
            },
            created: at,
            updated: at,
            version: 1,
          });
          return [
            ...(a.reads ? [one(READ, "leyó", a.reads)] : []),
            ...(a.writes ? [one(WROTE, "cambió", a.writes)] : []),
          ];
        }),
      );
      return activityRows;
    }
    if (type === SYS_RUNS) {
      const mails = new Map<string, MailSeen | null>();
      runRows ??= made(type, () => {
        const was = runFacts.get(store) ?? new Map<string, RunFacts>();
        const kept = new Map<string, RunFacts>();
        runFacts.set(store, kept);
        return runs.map((r) => {
          let f = was.get(r.id);
          if (!f) {
            f = {
              title: runTitle(whatOf(store, r, null, mails)),
              changed: store.runOps(r.id).length,
            };
          }
          // Kept once it finished: what it was and what it changed no longer move.
          if (r.finished !== null) kept.set(r.id, f);
          const values: Entity["values"] = {
            f_titulo: f.title,
            f_fecha: day(r.started),
            f_estado: hashId("e", statusName(r.status)),
            f_cambios: f.changed,
          };
          if (r.finished !== null) values.f_segundos = Math.round((r.finished - r.started) / 1000);
          const cost = runCost.get(r.id);
          if (cost !== undefined)
            values.f_coste = {
              amount: Math.round(cost * o.usdToEur * 1e6) / 1e6,
              currency: "EUR",
            };
          return {
            id: `sys_run_${createHash("sha256").update(r.id).digest("hex").slice(0, 16)}`,
            type,
            values,
            created: r.started,
            updated: r.finished ?? r.started,
            version: 1,
          };
        });
      });
      return runRows;
    }
    return [];
  };
  return { types, rows, count };
}
