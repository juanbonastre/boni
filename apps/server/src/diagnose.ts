// Where an account's time goes (task 35; `cli.ts diagnose <name>`, run on the server by hand): how much there is of each thing, and how long the server's heavy reads take with it. Read only: it changes nothing and records no read.
import {
  type Plan,
  RUN_LIMITS,
  rowCollectionIn,
  type ToolRegistry,
  turnFieldIn,
  turnRoute,
} from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import type { UserStore } from "@boni/store";
import { computeBlock, type DataBlock, templatePage } from "@boni/views";
import { accuracy } from "./accuracy.ts";
import { serverRegistry } from "./actions.ts";
import { aloneRuns, measure } from "./autoAccept.ts";
import { calendarDefs, StoreCalendar } from "./calendarStore.ts";
import { MAIL_EXTENSION } from "./extensions.ts";
import { MEASURE_PER_DAY } from "./mail.ts";
import { proposalsByRun, runInfo } from "./runInfo.ts";
import { SYS_ACTIVITY, SYS_CALLS, SYS_RUNS, systemCollections } from "./systemCollections.ts";

const DAY = 24 * 60 * 60 * 1000;
/** How far back the engines' count reads the turns (AU-256). */
export const TURN_MEASURE_DAYS = 90;

/** «12 ms», measured once (the first call of a process is the cold one the server pays after a change). */
function time<T>(f: () => T): [T, string] {
  const t0 = performance.now();
  const out = f();
  return [out, `${Math.round(performance.now() - t0)} ms`];
}

const counted = (items: readonly string[]): string =>
  [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>()).entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(", ") || "ninguna";

/** What `turnEngines` counts: the conversation's turns of a period, by the engine `turnRoute` gives each today. */
export interface TurnEngines {
  /** Turns with a plan read. */
  turns: number;
  /** Those `turnRoute` sends to the new engine. */
  onNew: number;
  /** Those it keeps on the old one, by reason (`TURN_BEFORE`). */
  before: Record<string, number>;
  /** Within each reason that says one (`op`, `tool`, `translation`), by what it was: `<reason> <code>`. */
  detail: Record<string, number>;
  /**
   * A page's buttons with «Hace: Acción»: counted apart. A pressed one goes through `turnRoute` with what it binds
   * (AU-263), and its saved plan keeps no bound values to route again.
   */
  buttons: number;
  /** Plans that are not a plan any more (an older shape): counted, never guessed. */
  unreadable: number;
}

/**
 * AU-256: how many of the conversation's real turns would run on each engine today, without reading any of them: each
 * turn's saved plan (`runs.plan`) goes through `turnRoute` again with today's actions, one at a time, and only counts
 * and the codes of Boni's code come out (no text, no collection's or field's name: D-14). `invalid` is counted only
 * when routing says it (an action the list lacks); a plan the new engine refuses at its start is said only by running it. A page's button is told apart by its one call over what it binds (`$record`,
 * `$values`), as `buttons.ts` writes it; a page's chat and a flow by hand have a flow and are not read.
 */
export function turnEngines(
  store: UserStore,
  from: number,
  to: number,
  registry: ToolRegistry = serverRegistry(),
): TurnEngines {
  const out: TurnEngines = {
    turns: 0,
    onNew: 0,
    before: {},
    detail: {},
    buttons: 0,
    unreadable: 0,
  };
  const add = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  const rowCollection = rowCollectionIn(store);
  const turnField = turnFieldIn(store);
  for (const { id, plan } of store.journal.turnPlans(from, to)) {
    const steps = (plan as { steps?: unknown } | null)?.steps;
    if (!Array.isArray(steps) || !steps.length) continue;
    out.turns++;
    if (isButton(steps)) {
      out.buttons++;
      continue;
    }
    try {
      const r = turnRoute(
        plan as Plan,
        registry,
        RUN_LIMITS,
        `turno-${id}`,
        rowCollection,
        turnField,
      );
      if (r.engine === "new") out.onNew++;
      else {
        add(out.before, r.reason);
        for (const d of r.detail ?? []) add(out.detail, `${r.reason} ${d}`);
      }
    } catch {
      out.unreadable++;
    }
  }
  return out;
}

/** A page's button with «Hace: Acción»: one call whose arguments are what it binds (`actionTurn`, buttons.ts). */
function isButton(steps: unknown[]): boolean {
  if (steps.length !== 1) return false;
  const s = steps[0] as { op?: unknown; args?: Record<string, unknown> } | null;
  if (s?.op !== "call" || !s.args) return false;
  return Object.values(s.args).some((e) => {
    const r = (e as { ref?: unknown } | null)?.ref;
    return r === "$record" || r === "$values";
  });
}

const tally = (m: Record<string, number>): string =>
  Object.entries(m)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${k} ${n}`)
    .join(", ") || "ninguno";

/** One line per thing measured, in Spanish (the owner reads them in his terminal and pastes them). */
export async function diagnose(
  store: UserStore,
  o: { now: number; tz: string; usdToEur: number },
): Promise<string[]> {
  const out: string[] = [];
  const schema = store.schema().types;
  // ---- how much there is
  const storage = store.audit.storage();
  const biggest = [...storage.types]
    .sort((a, b) => b.rows - a.rows)
    .slice(0, 8)
    .map((t) => `${schema[t.type]?.name ?? t.type} ${t.rows}`);
  const rows = storage.types.reduce((n, t) => n + t.rows, 0);
  out.push(
    `datos: ${rows} registros, ${Math.round(storage.total / 1e6)} MB; las colecciones con más: ${biggest.join(", ")}`,
  );
  // Where the bytes are (task 168: his store weighed 819 MB with 5,746 records): each collection's records and history,
  // the files, the models' calls, the audit, the runs' plans and the rest of the database; they add up to the whole
  // store (DT-06), its database and the files on disk.
  const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;
  const plans = store.journal.planBytes();
  const weights = [
    ...storage.types.map((t) => ({
      name: schema[t.type]?.name ?? t.type,
      bytes: t.bytes + t.history,
      detail: `registros ${mb(t.bytes)}, historial ${mb(t.history)}`,
    })),
    { name: "ficheros", bytes: storage.files.bytes, detail: `${storage.files.count} ficheros` },
    {
      name: "llamadas a modelos",
      bytes: storage.modelCalls.bytes,
      detail: `${storage.modelCalls.rows} llamadas`,
    },
    { name: "auditoría", bytes: storage.audit.bytes, detail: `${storage.audit.actions} acciones` },
    {
      name: "planes de las ejecuciones",
      bytes: plans.bytes,
      detail: `${plans.runs} ejecuciones`,
    },
  ].sort((a, b) => b.bytes - a.bytes);
  out.push(
    `lo que más ocupa: ${weights
      .slice(0, 8)
      .map((w) => `${w.name} ${mb(w.bytes)} (${w.detail})`)
      .join("; ")}`,
  );
  const records = storage.types.reduce((n, t) => n + t.bytes, 0);
  const history = storage.types.reduce((n, t) => n + t.history, 0);
  out.push(
    `almacén ${mb(storage.total)} = registros ${mb(records)} + historial ${mb(history)} + ficheros ${mb(storage.files.bytes)} + llamadas ${mb(storage.modelCalls.bytes)} + auditoría ${mb(storage.audit.bytes)} + planes ${mb(plans.bytes)} + resto ${mb(storage.other - plans.bytes)} (índices, búsqueda, páginas libres); la base ${mb(storage.database)}`,
  );
  // Their gists, never their plans (task 173, A-49): every run of the account is counted here.
  const runs = store.journal.gistsIn(0, o.now + 1);
  const day = runs.filter((r) => r.started >= o.now - DAY);
  const firstReader = (r: (typeof runs)[number]) =>
    r.gist?.reader ?? (r.origin === "turn" ? "turno" : "otra");
  out.push(`ejecuciones: ${runs.length} en total; en las últimas 24 h ${day.length}`);
  out.push(`  24 h por origen: ${counted(day.map((r) => r.origin))}`);
  out.push(`  24 h por estado: ${counted(day.map((r) => r.status))}`);
  out.push(
    `  24 h en segundo plano, por lector: ${counted(day.filter((r) => r.origin === "background").map(firstReader))}`,
  );
  const calls = store.journal.modelCallsIn(o.now - DAY, o.now + 1);
  const cost = calls.reduce((s, c) => s + (c.cost ?? 0), 0);
  out.push(
    `llamadas a modelos en 24 h: ${calls.length} (${counted(calls.map((c) => c.role))}); ${(cost * o.usdToEur).toFixed(2)} €`,
  );
  out.push(
    `auditoría: ${storage.audit.actions} acciones, ${storage.audit.access} accesos; llamadas guardadas ${storage.modelCalls.rows}`,
  );
  out.push(`propuestas: ${counted(store.journal.proposals().map((p) => p.status))}`);
  // What work without a turn may spend per day (P13): when spent, new mail is not read until tomorrow.
  const civil = new Intl.DateTimeFormat("en-CA", {
    timeZone: o.tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(o.now);
  out.push(
    `lecturas en segundo plano hoy (${civil}): todas ${store.journal.spent(civil, "reader")} de ${RUN_LIMITS.readersPerDay}; correo ${store.journal.spent(civil, `reader:ext:${MAIL_EXTENSION.id}`)} de ${MAIL_EXTENSION.needs.budget?.readersPerDay ?? "—"}; medir guías ${store.journal.spent(civil, `reader:ext:${MAIL_EXTENSION.id}:measure`)} de ${MEASURE_PER_DAY}`,
  );
  // Which engine each turn of the last 90 days would take today (AU-256): counts and codes only.
  const [engines, enginesMs] = time(() =>
    turnEngines(store, o.now - TURN_MEASURE_DAYS * DAY, o.now + 1),
  );
  const onBefore = Object.values(engines.before).reduce((n, k) => n + k, 0);
  out.push(
    `turnos de ${TURN_MEASURE_DAYS} días: ${engines.turns} con plan; motor nuevo ${engines.onNew}; motor de antes ${onBefore} (${tally(engines.before)}); botones ${engines.buttons} (aparte); ilegibles ${engines.unreadable}; en ${enginesMs}`,
  );
  out.push(`  motor de antes, por cosa: ${tally(engines.detail)}`);
  // ---- how long the heavy reads take
  const [cals, cold] = time(() => calendarDefs(store));
  const [, warm] = time(() => calendarDefs(store));
  out.push(`calendarios: ${cals.length}; leerlos ${cold} (la primera vez), ${warm} (de memoria)`);
  const cal = new StoreCalendar(store, { write: false, pollMs: 3_600_000 });
  try {
    const [snap, snapMs] = time(() => cal.snapshot());
    const s = await snap;
    const [json, jsonMs] = time(() => JSON.stringify(s));
    out.push(
      `calendario: ${s.rows.length} filas; la instantánea ${snapMs}, ${Math.round(json.length / 1024)} KB en ${jsonMs}`,
    );
  } finally {
    cal.close();
  }
  const [sys, sysMs] = time(() =>
    systemCollections(store, { now: o.now, usdToEur: o.usdToEur, tz: o.tz }),
  );
  const part = (id: string) => {
    const [r, ms] = time(() => sys.rows(id));
    return `${r.length} filas en ${ms}`;
  };
  out.push(
    `registros de Boni: ${sysMs}; actividad ${part(SYS_ACTIVITY)}; llamadas ${part(SYS_CALLS)}; ejecuciones ${part(SYS_RUNS)}`,
  );
  const types = { ...schema, ...sys.types };
  const rowsOf = (t: string) => (sys.types[t] ? sys.rows(t) : store.entities(t, { deep: true }));
  const on = { today: dayToIso(todayIn(o.tz, o.now)), zone: o.tz };
  for (const name of ["actividad", "uso-ia"] as const) {
    const blocks = templatePage(name).spec.blocks.filter(
      (b): b is DataBlock => "collection" in b && typeof b.collection === "string",
    );
    const [, ms] = time(() => {
      for (const b of blocks) computeBlock(b, types, rowsOf, on);
    });
    out.push(`página «${templatePage(name).title}»: ${blocks.length} bloques en ${ms}`);
  }
  const [, regMs] = time(() => {
    const proposals = proposalsByRun(store);
    measure(store);
    const alone = aloneRuns(store);
    for (const r of store.journal.runs(50)) runInfo(store, r, { proposals, alone });
  });
  out.push(`Registro (las 50 últimas ejecuciones): ${regMs}`);
  const [, decMs] = time(() => {
    accuracy(store);
    measure(store);
  });
  out.push(`Decisiones: ${decMs}`);
  return out;
}
