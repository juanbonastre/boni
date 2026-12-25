import { systemCollections } from "../apps/server/src/systemCollections.ts";
import type { Entity, TypeDef } from "../packages/entities/src/index.ts";
import { blockRows, chartLang, computeBlock } from "../packages/views/src/index.ts";

/**
 * Boni's own records as the server makes them (apps/server/src/systemCollections.ts, the real code) from invented
 * calls to models and activity around `today`, and the blocks counted over them with the real engine (packages/views),
 * for the fake server of fixtures.ts: «Uso de la IA» and «Actividad» show what the server would. Invented data only.
 */

const DAY = 86_400_000;
const MODELS = [
  ["planner", "anthropic", "claude-opus-5-5", 0.04],
  ["reader", "openrouter", "deepseek/deepseek-v4.1-flash", 0.0006],
  ["decider", "typesafe", "jev-1.14.0", 0.0002],
  ["reviewer", "anthropic", "claude-haiku-4-5", 0.004],
] as const;
/** The automation one of the runs asked for (automation-data.ts, «Revisar pendientes»). */
const ASKING = "a_01jx8x0t2v4x6z8b0d2f4h6k8n";
const BOOK = [
  { arg: "type", role: "type", value: "libro", detail: "Libros" },
  { arg: "values.title", value: "Un libro de ejemplo" },
];
const WHO = [
  "user:portatil-ejemplo",
  "model:reader:openrouter/deepseek-v4.1-flash",
  "mcp:claude-ejemplo",
  "agent",
];

/** The same records for the same day, every run. */
function fakeStore(today: string, types: Record<string, TypeDef>, none = false) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const end = Date.parse(`${today}T12:00:00Z`);
  const calls = Array.from({ length: none ? 0 : 160 }, (_, n) => {
    const [role, provider, model, cost] = MODELS[Math.floor(rnd() * MODELS.length)]!;
    return {
      n: n + 1,
      run: `r${n}`,
      role,
      provider,
      model,
      input: 400 + Math.floor(rnd() * 4000),
      output: 50 + Math.floor(rnd() * 600),
      cost: cost * (0.5 + rnd()),
      at: end - Math.floor(rnd() * 60) * DAY,
    };
  }).sort((a, b) => a.at - b.at);
  const activity = Array.from({ length: none ? 0 : 40 }, (_, i) => ({
    day: new Date(end - (i % 30) * DAY).toISOString().slice(0, 10),
    by: WHO[i % WHO.length]!,
    type: i % 3 ? "t_libro" : "t_private_documentos",
    reads: Math.floor(rnd() * 20),
    writes: Math.floor(rnd() * 4),
  }));
  const runs = Array.from({ length: 40 }, (_, n) => {
    const started = end - Math.floor(rnd() * 30) * DAY - 4000;
    return {
      id: `r${n}`,
      turn: null,
      origin: n === 1 ? "accepted" : n === 2 ? "automation" : "other",
      ...(n === 1 ? { proposal: "p_1" } : {}),
      device: "portatil-ejemplo",
      status: n % 7 === 0 ? "stopped:plan-invalid" : "done",
      plan: null,
      started,
      finished: started + 4000,
    };
  }).sort((a, b) => a.started - b.started);
  return {
    journal: {
      lastModelCall: () => calls.length,
      modelCallsIn: (from: number, to: number) => calls.filter((c) => c.at >= from && c.at < to),
      // What systemCollections asks since task 173: the calls after one, by their number.
      modelCallsAfter: (n: number) => calls.filter((c) => c.n > n).sort((a, b) => a.n - b.n),
      modelCalls: () => [],
      proposals: () => [],
      // One run accepted a proposal, another asked for an automation's rows and a third was undone whole.
      proposal: (id: string) => ({ id, view: { rows: BOOK } }),
      proposalsOf: (run: string) =>
        run === "r2"
          ? [{ id: "p_2", view: { rows: BOOK, run: { automation: ASKING, run: "x_ejemplo" } } }]
          : [],
      proposalCounts: () => [],
      // Its activity has no automation's (`automated` below).
      automationNamesMark: () => 0,
      lastRun: () => runs.length + Math.max(...runs.map((r) => r.finished)),
      // What systemCollections asks since task 168: the runs after a mark, as gists (the rowid is the place + 1).
      runsSince: (mark: { rowid: number; finished: number }, ids: string[] = []) => {
        const got = runs
          .map(({ plan: _plan, ...r }, i) => ({ ...r, seq: i + 1, gist: null }))
          .filter((r) => r.seq > mark.rowid || r.finished >= mark.finished || ids.includes(r.id));
        return {
          runs: got,
          mark: {
            rowid: Math.max(mark.rowid, runs.length),
            finished: Math.max(mark.finished, ...runs.map((r) => r.finished)),
          },
        };
      },
    },
    runOps: (run: string) =>
      run === "r3" ? [{ kind: "create", target: "e_ejemplo", undone: true }] : [],
    runsTouched: () => ["r3"],
    audit: {
      lastAction: () => 0,
      failedCalls: () =>
        none ? [] : [{ seq: 1, at: end, by: "model:planner:anthropic", run: "r0", call: null }],
      activityByType: () => activity,
      // What systemCollections asks since task 43: the same activity per quarter of an hour, given once (the
      // caller keeps a running sum and asks again from the numbers it got back).
      activitySince: (action: number) => ({
        action: 1,
        op: 1,
        erased:
          action >= 1 || none
            ? []
            : [{ q: Math.floor(end / 900_000), by: "user:?", type: "t_libro", n: 2 }],
        accepted: [],
        automated: [],
        rows:
          action >= 1
            ? []
            : activity
                .map((a) => ({
                  q: Math.floor(Date.parse(`${a.day}T12:00:00Z`) / 900_000),
                  by: a.by,
                  type: a.type,
                  reads: a.reads,
                  writes: a.writes,
                }))
                .concat(
                  none
                    ? []
                    : {
                        q: Math.floor(end / 900_000),
                        by: "user:?",
                        type: "t_libro",
                        reads: 0,
                        writes: 2,
                      },
                ),
      }),
    },
    schema: () => ({ types }),
    version: () => 0,
  };
}

const NAMES: Record<string, TypeDef> = {
  t_libro: { id: "t_libro", name: "Libros" } as TypeDef,
  t_private_documentos: { id: "t_private_documentos", name: "Documentos" } as TypeDef,
};

export function boniRecords(today: string, none = false) {
  const sys = systemCollections(fakeStore(today, NAMES, none) as never, {
    now: Date.parse(`${today}T12:00:00Z`),
    usdToEur: 0.9,
  });
  return sys;
}

/** What the fake server answers for Boni's collections: their types as the app lists them, and their rows. */
export function boniTypes(today: string) {
  const sys = boniRecords(today);
  return Object.values(sys.types).map((t) => ({
    id: t.id,
    name: t.name,
    icon: t.icon ?? "",
    titleField: t.titleField,
    fields: t.fields.map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      ...(f.options ? { options: f.options.map((o) => ({ id: o.id, name: o.name })) } : {}),
    })),
    count: sys.rows(t.id).length,
    level: "private",
    rules: [],
    rowUi: { open: false, hidden: [] },
    system: true,
  }));
}

const rowOf = (e: Entity) => ({ id: e.id, values: e.values, updated: e.updated });

/** `POST api/data/blocks` and `POST api/data/blocks/rows` for blocks over Boni's collections. */
export function boniEngine(
  kind: "blocks" | "rows" | "list",
  body: unknown,
  today: string,
  /** An account with no call to a model and no activity yet. */
  none = false,
): unknown {
  const sys = boniRecords(today, none);
  if (kind === "list")
    return {
      rows: sys.rows(String(body)).map(rowOf),
      titles: {},
      truncated: false,
      ghosts: [],
      columns: {},
    };
  if (kind === "blocks") {
    const blocks = ((body ?? {}) as { blocks?: Record<string, unknown>[] }).blocks ?? [];
    return {
      results: Object.fromEntries(
        blocks.map((b) => {
          const out = computeBlock(b as never, sys.types, sys.rows, {
            // The words of the chart, in the app's language as it asks (problem 298).
            lang: chartLang((body as { lang?: unknown } | null)?.lang),
            today,
            zone: "Europe/Madrid",
          });
          return [
            b.id,
            "data" in out ? { data: { ...out.data, computed_at: `${today}T10:00:00.000Z` } } : out,
          ];
        }),
      ),
    };
  }
  const b = (body ?? {}) as { block?: Record<string, unknown>; drill?: string };
  const out = blockRows(b.block as never, sys.types, sys.rows, {
    today,
    zone: "Europe/Madrid",
    drill: b.drill ?? null,
  });
  if ("problems" in out) return out;
  const rows = [...out.rows].sort((x, y) => y.updated - x.updated);
  return {
    type: b.block?.collection,
    rows: rows.slice(0, 2000).map(rowOf),
    total: rows.length,
    titles: {},
    columns: {},
  };
}
