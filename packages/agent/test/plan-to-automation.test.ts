// The translator from the plan language to an automation (docs/automatizaciones.md §5.12 and §5.13, phase F16):
// one function with three uses (the conversion of the saved flows, a turn's plan, «Guardar como automatización»),
// its table with a row for everything the language can say, and the proof that what it makes does the same
// (AU-143, AU-223, AU-224).
//
// The tests walk the language itself (the operations, `READERS`, the ask controls, `REPLY_COMPONENTS`, `FNS`, the
// triggers and every action of the list), so a new piece of it cannot arrive without its row; they check each
// function's expression against the function of before on the same values, the shape of `when`, `each` and `zip`, and
// run converted flows on the new engine with collections shaped like a user's (generated keys and ids) and no model.
// Still pending: the differential test against the old engine's dry run (S1 builds it with the server's ports).

import {
  ASK_TYPE,
  type Automation,
  BONI_ACTION_TYPE,
  BONI_PIECES,
  BONI_READER_TYPE,
  BONI_TRIGGERS,
  type CodeContext,
  lowerYes,
  NOTIFY_TYPE,
  parseAutomation,
  REPLY_TYPE,
  run,
  validate,
} from "@boni/automations";
import { label } from "@boni/entities";
import { describe, expect, it } from "vitest";
import {
  clock,
  dates,
  type FakeStore,
  OWN,
  policy,
  store,
} from "../../automations/src/run.test-util.ts";
import { RUN_LIMITS } from "../src/agent.ts";
import {
  CHANGES,
  FN_JS,
  LANGUAGE,
  listReference,
  planToAutomation,
  TRANSLATION,
  TRIGGER_NAMES,
  UNTRANSLATED_REASONS,
} from "../src/convert.ts";
import { callFn } from "../src/fns.ts";
import { MAX_EACH, MAX_STEPS, type Plan, validatePlan } from "../src/plan.ts";
import { coreTools } from "../src/tools.ts";
import { atOrNull, type Json, leaf, list, parseRef, plain, rec, type Val } from "../src/values.ts";
import {
  boniPort,
  jsBox,
  NOTE_TEXT,
  NOTE_TITLE,
  NOTES,
  next,
  TASK_HOURS,
  TASK_STATE,
  TASK_TITLE,
  TASKS,
} from "./convert.test-util.ts";

const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const plan = (...steps: unknown[]) => ({ version: 1, steps }) as Plan;
const convert = (p: Plan, trigger: unknown = { manual: true }, extra: object = {}) =>
  planToAutomation({
    id: "e_flujo_ejemplo",
    name: "Revisar pendientes",
    plan: p,
    trigger,
    from: "flow",
    ...extra,
  });

/** What validation knows when the run has the box, a model, people and Boni's code. */
const context = (automation?: (typeof BONI_PIECES)[number]["owner"]): CodeContext => ({
  collection: (k) => [TASKS, NOTES].find((c) => c.key === k),
  collectionNamed: () => undefined,
  ai: true,
  people: true,
  boni: automation ? { automation } : {},
});
const stepIds = (a: Automation) => a.steps.map((s) => s.id);
const arrowsTo = (a: Automation, step: string) =>
  a.arrows
    .filter((x) => x.to.step === step)
    .map((x) => `${x.from.step}:${x.from.output}>${x.to.input}`);
const params = (a: Automation, step: string) => a.steps.find((s) => s.id === step)?.params;

/** A converted document run once over `s`, by hand, with what Boni's code answers and the people steps: its writes all ask (AU-230). */
const runOn = (
  a: Automation,
  s: FakeStore,
  answer?: Parameters<typeof boniPort>[1],
  json: Record<string, unknown> = {},
) =>
  run(
    { automation: a, trigger: "trigger", fields: { json: json as never, label: OWN }, test: false },
    {
      policy: policy(),
      collections: s,
      clock: clock(),
      dates,
      own: OWN,
      locale: "es",
      box: jsBox(),
      // «Avisar», «Preguntar» and «Responder» are known: nothing is sent, nobody else waits.
      people: { notify: async () => {}, waiting: () => 0 },
      ...(answer ? { boni: boniPort(undefined, answer) } : {}),
    },
  );

/** Four tasks shaped like the owner's: three pending, one done. */
const tasks = () => [
  ...[1, 2, 3].map((i) => ({
    [TASK_TITLE]: `Tarea de ejemplo ${i}`,
    [TASK_STATE]: "pendiente",
    [TASK_HOURS]: i,
  })),
  { [TASK_TITLE]: "Tarea hecha", [TASK_STATE]: "hecha", [TASK_HOURS]: 5 },
];
const pending = {
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit(TASKS.key), field: lit(TASK_STATE), equals: lit("pendiente") },
};

describe("a plan translated to an automation (F16)", () => {
  it("AU-223 · every operation, reader, ask control, reply component, function, trigger and action of the plan language has its row: a step, or a name for what has none", () => {
    const rows: [string, readonly string[]][] = [
      ["op", LANGUAGE.ops],
      ["form", LANGUAGE.forms],
      ["atom", LANGUAGE.atoms],
      ["reader", LANGUAGE.readers],
      ["ask", LANGUAGE.asks],
      ["reply", LANGUAGE.replies],
      ["fn", LANGUAGE.fns],
      ["trigger", LANGUAGE.triggers],
    ];
    for (const [kind, names] of rows)
      for (const n of names) expect(TRANSLATION[`${kind}:${n}`], `${kind}:${n}`).toBeTruthy();
    // Every action of the list: its own row, or «Acción de Boni».
    for (const tool of coreTools().names())
      expect(TRANSLATION[`tool:${tool}`] ?? TRANSLATION["tool:*"], tool).toBeTruthy();
    expect(TRANSLATION["tool:*"]).toBe(BONI_ACTION_TYPE);
    for (const p of BONI_PIECES)
      expect(Object.values(TRANSLATION).join(" "), p.type).toContain(p.type);

    // And nothing is dropped: one step of each makes its step, or says why it has none, by its step.
    const said = (p: Plan, extra: object = {}) => {
      const c = convert(p, { manual: true }, extra);
      const made = stepIds(c.automation).includes("p-x");
      const why = c.untranslated.filter((u) => u.step === "x");
      expect(made || why.length > 0, JSON.stringify(p.steps[0])).toBe(true);
      for (const u of c.untranslated) expect(UNTRANSLATED_REASONS).toContain(u.reason);
      return c;
    };
    for (const tool of coreTools().names()) said(plan({ id: "x", op: "call", tool, args: {} }));
    for (const reader of LANGUAGE.readers)
      said(plan({ id: "x", op: "read", reader, input: lit("Un texto de ejemplo") }));
    for (const control of LANGUAGE.asks)
      said(plan({ id: "x", op: "ask", control, prompt: lit("¿Seguimos?") }));
    for (const component of LANGUAGE.replies)
      said(plan({ id: "x", op: "reply", component, data: { template: lit("Hecho") } }));
    said({ version: 1, steps: [{ id: "x", op: "agent", instructions: "", actions: [] }] } as never);
    // A piece is its step in its own automation, and says so in any other (a copy loses it, AU-127).
    for (const p of BONI_PIECES) {
      const step =
        p.old === "entities.create"
          ? {
              id: "x",
              op: "call",
              tool: p.old,
              args: p.params.length
                ? { type: lit(TASKS.key), values: fn("obj") }
                : { type: fn("case", lit("a"), lit("a"), lit(TASKS.key)), values: fn("obj") },
            }
          : (LANGUAGE.readers as readonly string[]).includes(p.old)
            ? { id: "x", op: "read", reader: p.old, input: lit("Un texto") }
            : { id: "x", op: "call", tool: p.old, args: {} };
      const own = said(plan(step), { boni: p.owner, decides: [TASKS.key, NOTES.key] });
      expect(own.automation.steps.find((s) => s.id === "p-x")?.type, p.type).toBe(p.type);
      if (p.old !== "entities.create" && p.old !== "classify" && p.old !== "fill") {
        const other = said(plan(step));
        expect(
          other.untranslated.map((u) => u.reason),
          p.type,
        ).toContain("pieceNotHere");
      }
    }
    for (const r of ["extract_tasks", "answer_about"]) {
      const c = said(plan({ id: "x", op: "read", reader: r, input: lit("Un texto") }));
      expect(c.automation.steps.find((s) => s.id === "p-x")?.type).toBe(BONI_READER_TYPE);
    }
  });

  it("AU-223 · each function of the plan language is one expression that gives what the function of before gave, on the same values", () => {
    const J = label("user", "personal", [{ kind: "flow", id: "e_ejemplo" }]);
    const val = (j: Json): Val =>
      Array.isArray(j)
        ? list(j.map(val), J)
        : j !== null && typeof j === "object"
          ? rec(Object.fromEntries(Object.entries(j).map(([k, v]) => [k, val(v)])), J)
          : leaf(j, J);
    const today = "2026-11-18";
    const evalJs = (src: string): unknown => {
      const dateOf = (d: string): object => ({
        toDay: () => d,
        plus: ({ days }: { days: number }) =>
          dateOf(
            new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10),
          ),
      });
      return new Function("$today", "$date", `"use strict"; return (${src});`)(
        dateOf(today),
        dateOf,
      );
    };
    const cases: Record<string, Json[][]> = {
      count: [[[1, 2, 3]], [[]]],
      sum: [[[1.1, 2.25]], [[{ h: 2 }, { h: 3.5 }], "h"], [[{ amount: 1.105 }, { amount: 2 }]]],
      min: [[[3, 1, 2]], [[{ h: 2 }, { h: 0.5 }], "h"]],
      max: [[[3, 1, 2]], [[{ h: 2 }, { h: 0.5 }], "h"]],
      pick: [
        [{ a: 1 }, "a"],
        [{ a: 1 }, "b"],
      ],
      item: [
        [[5, 6], 1],
        [[5], 3],
      ],
      field: [[[{ a: 1 }, { a: 2 }, {}], "a"]],
      filter_eq: [[[{ s: "x" }, { s: "y" }, { s: "x" }], "s", "x"]],
      first: [
        [null, "", "b"],
        [null, false],
      ],
      concat: [["a", 1, null, true]],
      list: [[1, "a", null]],
      obj: [["a", 1, "b", 2]],
      case: [
        ["b", "a", 1, "b", 2],
        ["z", "a", 1],
      ],
      merge: [[{ a: 1, b: "" }, { c: 2 }]],
      length: [["ábc"], [[1, 2]]],
      eq: [
        [{ a: 1 }, { a: 1 }],
        [1, "1"],
      ],
      ne: [[{ a: 1 }, { a: 2 }]],
      gt: [
        [3, 2],
        [1, { amount: 2 }],
      ],
      lt: [
        [3, 2],
        [1, 2],
      ],
      and: [
        [1, [1]],
        [1, []],
      ],
      or: [
        [0, ""],
        [0, "x"],
      ],
      not: [[[]], ["x"]],
      today: [[]],
      add_days: [
        ["2026-11-18", 3],
        ["2026-12-30", 5],
      ],
    };
    expect(Object.keys(cases).sort()).toEqual([...LANGUAGE.fns].sort());
    for (const [name, all] of Object.entries(cases))
      for (const args of all) {
        const before = plain(callFn(name, args.map(val), today));
        const now = evalJs(
          (FN_JS[name as keyof typeof FN_JS] as (a: string[]) => string)(
            args.map((a) => JSON.stringify(a)),
          ),
        );
        expect(now, `${name}(${JSON.stringify(args)})`).toEqual(before);
      }
    // What stopped a function of before stops the step now: a text where a number or a list was.
    for (const [name, args] of [
      ["gt", ["3", 2]],
      ["count", ["abc"]],
      ["sum", [[1, "x"]]],
    ] as const) {
      expect(() => callFn(name, (args as unknown as Json[]).map(val), today)).toThrow();
      expect(() =>
        evalJs((FN_JS[name] as (a: string[]) => string)(args.map((a) => JSON.stringify(a)))),
      ).toThrow();
    }
  });

  it("AU-223 · a step that ran once still runs once whatever rows reach it, a `when` hangs from a «Si», an `each` is the work per row and a `zip` a «Combinar» by position", async () => {
    const flow = plan(
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit(TASKS.key), field: lit(TASK_STATE), equals: lit("pendiente") },
      },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        each: ref("$q"),
        when: ref("$q"),
        args: {
          type: lit(NOTES.key),
          values: fn(
            "obj",
            lit(NOTE_TITLE),
            fn("concat", lit("Revisar: "), ref(`$item.${TASK_TITLE}`)),
            lit(NOTE_TEXT),
            ref("$tema"),
          ),
        },
      },
      {
        id: "n",
        op: "call",
        tool: "entities.aggregate",
        args: { type: lit(TASKS.key), op: lit("sum"), of: lit(TASK_HOURS) },
      },
    );
    const c = convert(flow, { manual: true, inputs: [{ name: "tema" }] });
    expect(c.untranslated).toEqual([]);
    expect(c.complete).toBe(true);
    const a = c.automation;
    expect(validate(a, context())).toEqual([]);
    // The trigger, with the input it asks; the find; the create guarded and walked; the sum.
    expect(a.steps[0]).toMatchObject({ id: "trigger", type: "manual", name: TRIGGER_NAMES.manual });
    expect(stepIds(a)).toEqual([
      "trigger",
      "p-q",
      "p-c-join",
      "p-c-cond",
      "p-c-if",
      "p-c-items",
      "p-c-split",
      "p-c",
      "p-n-join",
      "p-n",
    ]);
    // A find gives many rows: «Juntar en una» before what ran once.
    expect(arrowsTo(a, "p-c-join")).toEqual(["p-q:main>main"]);
    // «Solo si»: the step hangs from «sí»; what followed, from both ways, and from the list when it is empty.
    expect(arrowsTo(a, "p-c-items")).toEqual(["p-c-if:yes>main"]);
    expect(arrowsTo(a, "p-n-join").sort()).toEqual([
      "p-c-if:no>main",
      "p-c-items:main>main",
      "p-c:main>main",
    ]);
    expect(a.steps.find((s) => s.id === "p-c")?.settings).toEqual({ continueEmpty: true });
    expect(a.steps.find((s) => s.id === "p-n")?.settings).toEqual({
      continueEmpty: true,
      firstRowOnly: true,
    });
    expect(a.steps.find((s) => s.id === "p-c-split")?.settings).toEqual({ continueEmpty: false });

    // Run it: three pending tasks, one done.
    const rows = (n: number) => [
      ...Array.from({ length: n }, (_, i) => ({
        [TASK_TITLE]: `Tarea de ejemplo ${i + 1}`,
        [TASK_STATE]: "pendiente",
        [TASK_HOURS]: i + 1,
      })),
      { [TASK_TITLE]: "Tarea hecha", [TASK_STATE]: "hecha", [TASK_HOURS]: 5 },
    ];
    for (const n of [3, 0]) {
      const s = store([TASKS, NOTES], { [TASKS.key]: rows(n) }, next);
      const p = policy();
      const e = await run(
        {
          automation: a,
          trigger: "trigger",
          fields: { json: { tema: "Ejemplo" }, label: label("user", "personal", []) },
          test: false,
        },
        {
          policy: p,
          collections: s,
          clock: clock(),
          dates: (await import("../../automations/src/run.test-util.ts")).dates,
          own: label("user", "personal", []),
          locale: "es",
          box: jsBox(),
        },
      );
      expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
      // Each read once, whatever the rows; the sum after the writes, as before.
      expect(s.calls.map((x) => `${x.method}:${x.collection}`)).toEqual([
        `find:${TASKS.key}`,
        `aggregate:${TASKS.key}`,
      ]);
      // Every write proposed (AU-230): one per pending task, none saved.
      expect(s.applied).toEqual([]);
      expect(e.asked.map((x) => x.values[NOTE_TITLE]?.value)).toEqual(
        Array.from({ length: n }, (_, i) => `Revisar: Tarea de ejemplo ${i + 1}`),
      );
      expect(e.steps["p-n"]?.out.main?.[0]?.json).toEqual({
        [`sum_${TASK_HOURS}`]: (n * (n + 1)) / 2 + 5,
      });
    }

    // «Junto con»: a «Combinar» by position of the list and what the zipped step gave for each.
    const zipped = convert(
      plan(
        { id: "q", op: "call", tool: "entities.query", args: { type: lit(TASKS.key) } },
        {
          id: "r",
          op: "read",
          reader: "summarize",
          each: ref("$q"),
          input: ref(`$item.${TASK_TITLE}`),
        },
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          each: ref("$q"),
          zip: ref("$r"),
          args: {
            type: lit(NOTES.key),
            values: fn(
              "obj",
              lit(NOTE_TITLE),
              ref(`$item.${TASK_TITLE}`),
              lit(NOTE_TEXT),
              ref("$zip.text"),
            ),
          },
        },
      ),
    );
    expect(zipped.untranslated).toEqual([]);
    const z = zipped.automation;
    expect(z.steps.find((s) => s.id === "p-c-zip")).toMatchObject({
      type: "combine",
      params: { by: "position", keep: "a" },
    });
    expect(arrowsTo(z, "p-c-zip").sort()).toEqual(["p-c-split:main>a", "p-r:main>b"]);
    expect(JSON.stringify(z.steps.find((s) => s.id === "p-c")?.params)).toContain("$json.resumen");
    expect(validate(z, context())).toEqual([]);
  });

  it("AU-223 · what fitted in the plan language's limits fits converted: 40 steps, each with its condition, its loop of 50 rows and functions three deep", async () => {
    // Three functions deep, the most the language allows (`MAX_NESTING`), and one query of 50 rows, the most a loop
    // walks (`MAX_EACH`).
    const values = fn(
      "obj",
      lit(NOTE_TITLE),
      ref(`$item.${TASK_TITLE}`),
      lit(NOTE_TEXT),
      fn("concat", lit("Nota: "), fn("first", ref("$tema"), lit("Sin tema"))),
    );
    const steps = Array.from({ length: MAX_STEPS }, (_, i) =>
      i === 0
        ? {
            id: "q",
            op: "call",
            tool: "entities.query",
            args: { type: lit(TASKS.key), limit: lit(MAX_EACH) },
          }
        : {
            id: `c${i}`,
            op: "call",
            tool: "entities.create",
            when: fn("and", fn("gt", fn("count", ref("$q")), lit(0)), ref("$tema")),
            each: ref("$q"),
            args: {
              type: lit(NOTES.key),
              values,
            },
          },
    );
    const trigger = { manual: true, inputs: [{ name: "tema" }] };
    const whole = plan(...steps);
    const checked = validatePlan(whole, coreTools(), "", ["tema"]);
    expect(checked.ok).toBe(true);
    // One more step, or one more function, is past the language: nothing larger was ever saved.
    const more = plan(...steps, { ...steps[1], id: "otro" });
    expect(validatePlan(more, coreTools(), "", ["tema"]).ok).toBe(false);
    const big = convert(whole, trigger);
    expect(big.untranslated).toEqual([]);
    expect(parseAutomation(JSON.parse(JSON.stringify(big.automation)))).toEqual(big.automation);
    // Nothing that stops it: the last «Si» leads nowhere by «no», and that is a warning.
    const errors = (a: Automation) =>
      validate(a, context()).filter((p) => p.severity !== "warning");
    expect(errors(big.automation)).toEqual([]);
    // Run whole over 50 rows: every step's every row asked, each with its value worked out three functions deep.
    const s = store(
      [TASKS, NOTES],
      {
        [TASKS.key]: Array.from({ length: MAX_EACH }, (_, i) => ({
          [TASK_TITLE]: `Tarea de ejemplo ${i + 1}`,
        })),
      },
      next,
    );
    const e = await runOn(big.automation, s, undefined, { tema: "Ejemplo" });
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(e.asked).toHaveLength((MAX_STEPS - 1) * MAX_EACH);
    expect(e.asked.at(-1)?.values[NOTE_TITLE]?.value).toBe(`Tarea de ejemplo ${MAX_EACH}`);
    expect(e.asked.at(-1)?.values[NOTE_TEXT]?.value).toBe("Nota: Ejemplo");
    // Only the limits it would pass are said: none for a plan of an ordinary size, nor for a reader for each row of a
    // list, whose 50 calls fit in what a run is born with; three of those readers say theirs.
    expect(big.automation.settings.limits).toEqual({
      steps: big.automation.steps.length,
      rowsWritten: (MAX_STEPS - 1) * MAX_EACH,
    });
    expect(convert(plan(steps[0], steps[1]), trigger).automation.settings).toEqual({});
    const read = { id: "r", op: "read", reader: "summarize", each: ref("$q"), input: ref("$item") };
    expect(convert(plan(steps[0], read), trigger).automation.settings).toEqual({});
    const reads = ["r", "s", "t"].map((id) => ({ ...read, id }));
    expect(convert(plan(steps[0], ...reads), trigger).automation.settings).toEqual({
      limits: { modelCalls: 3 * MAX_EACH },
    });
  });

  it("AU-224 · where the new step is tighter or behaves differently, the conversion says it as «Lo que cambia», from a closed list of sentences", () => {
    const writes = plan({
      id: "c",
      op: "call",
      tool: "entities.create",
      args: { type: lit(NOTES.key), values: fn("obj", lit(NOTE_TITLE), lit("Nota de ejemplo")) },
    });
    const reads = plan({
      id: "s",
      op: "read",
      reader: "summarize",
      input: lit("Un texto de ejemplo"),
    });
    // By his hand, it wrote alone; now it asks. Every write of a run is undone whole; its limits are an automation's.
    expect(convert(writes).changes).toEqual(["asksNow", "undoWhole", "automationLimits"]);
    // Started by the clock, it already asked (P7): only what is undone and the limits change.
    expect(convert(writes, { schedule: { every: "day" } }).changes).toEqual([
      "undoWhole",
      "automationLimits",
    ]);
    expect(convert(reads).changes).toEqual(["textsCut", "automationLimits"]);
    // A flow's `classify` was the decider's, asked in both orders; «Clasificar» is the reader's (task 130 S1).
    const classifies = plan({
      id: "k",
      op: "read",
      reader: "classify",
      input: lit("Un texto de ejemplo"),
      params: { options: lit(["a", "b"]) },
    });
    expect(convert(classifies).changes).toEqual([
      "textsCut",
      "readerClassifies",
      "automationLimits",
    ]);
    // A turn keeps the turn's limits (AU-143), and its reader is the agent's own, which reads all of what it read
    // before (`TURN_READERS`): nothing is cut.
    expect(
      planToAutomation({
        id: "e_turno",
        name: "Turno",
        plan: reads,
        trigger: undefined,
        from: "turn",
      }).changes,
    ).toEqual([]);
    for (const p of [writes, reads, classifies])
      for (const ch of convert(p).changes) expect(CHANGES).toContain(ch);
  });

  it("AU-143 · a turn's plan is validated as today and translated by the same function, every «Sí» lowered and what the owner wrote kept as his", () => {
    const given = {
      version: 1,
      steps: [
        {
          id: "q",
          op: "call",
          tool: "entities.query",
          args: { type: lit(TASKS.key), field: lit(TASK_TITLE), contains: { quote: "ejemplo" } },
        },
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: lit(NOTES.key),
            values: fn(
              "obj",
              lit(NOTE_TITLE),
              fn("concat", lit("Encontradas: "), fn("count", ref("$q"))),
            ),
          },
        },
      ],
    };
    const checked = validatePlan(given, coreTools(), "busca las tareas de ejemplo");
    expect(checked.ok).toBe(true);
    const c = planToAutomation({
      id: "e_turno",
      name: "Turno",
      plan: given as unknown as Plan,
      trigger: undefined,
      from: "turn",
    });
    expect(c.untranslated).toEqual([]);
    expect(c.automation.steps[0]).toMatchObject({ type: "manual", params: { fields: [] } });
    expect(c.automation.steps.find((s) => s.id === "p-q")?.params.where).toEqual([
      { field: TASK_TITLE, op: "contains", value: "ejemplo" },
    ]);
    expect(c.automation.steps.find((s) => s.id === "p-c")?.params.permission).toBe("ask");
    expect(lowerYes(c.automation)).toEqual(c.automation);
    // In a flow, a quote is what only a turn says.
    expect(convert(given as unknown as Plan).untranslated).toEqual([
      { step: "q", what: "atom:quote", reason: "turnOnly" },
    ]);
  });

  it("AU-143 · a turn's condition on the first row a query found is worked out on a row of its own, each field it cites copied there with its own label, and empty when the query found none (task 183)", () => {
    const given = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit(TASKS.key) } },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        when: fn("and", fn("gt", ref("$q[0].puntos"), lit(20)), ref("$q[0].hecha")),
        args: { type: lit(NOTES.key), values: fn("obj", lit(NOTE_TITLE), lit("Nueva")) },
      },
    );
    const turn = (p: Plan) =>
      planToAutomation({ id: "e_turno", name: "Turno", plan: p, trigger: undefined, from: "turn" });
    const c = turn(given);
    expect(c.untranslated).toEqual([]);
    expect(c.cited).toEqual({
      c: [
        { collection: TASKS.key, field: "puntos" },
        { collection: TASKS.key, field: "hecha" },
      ],
    });
    const a = c.automation;
    // None of the rows found reach it: «Limitar» to none, then «Juntar en una».
    expect(params(a, "p-c-none")).toEqual({ count: 0, from: "first" });
    expect(arrowsTo(a, "p-c-own")).toEqual(["p-c-none:main>main"]);
    // Each field by its citation; a query that found none fails it, and «Si falla» leaves the field empty.
    expect(params(a, "p-c-cite-0")?.fields).toEqual([
      { field: "cumple_0", value: { expr: "{{ $('q').first().puntos }}" } },
    ]);
    expect(a.steps.find((s) => s.id === "p-c-cite-0")?.settings?.onError).toBe("errorOutput");
    expect(arrowsTo(a, "p-c-blank-0")).toEqual(["p-c-cite-0:error>main"]);
    expect(params(a, "p-c-blank-0")?.fields).toEqual([{ field: "cumple_0", value: null }]);
    expect(arrowsTo(a, "p-c-cite-1")).toEqual(["p-c-cite-0:main>main", "p-c-blank-0:main>main"]);
    expect(arrowsTo(a, "p-c-cond")).toEqual(["p-c-cite-1:main>main", "p-c-blank-1:main>main"]);
    // The condition reads those fields of its row, and no step's rows.
    const cond = JSON.stringify(params(a, "p-c-cond"));
    expect(cond).toContain("$json?.cumple_0");
    expect(cond).toContain("$json?.cumple_1");
    expect(cond).not.toContain("$('q')");
    // A row past the first, the whole row, or a count: worked out as before, with the rows it was given.
    for (const when of [
      fn("gt", ref("$q[1].puntos"), lit(20)),
      fn("eq", ref("$q[0]"), lit(null)),
      fn("gt", fn("count", ref("$q")), lit(0)),
    ]) {
      const other = turn(plan(given.steps[0], { ...given.steps[1], when }));
      expect(other.cited).toBeUndefined();
      expect(stepIds(other.automation)).not.toContain("p-c-own");
    }
    // A flow's is as before: a turn's own.
    expect(convert(given).cited).toBeUndefined();
    expect(stepIds(convert(given).automation)).not.toContain("p-c-own");
  });

  it.todo(
    "AU-143 · a turn's plan is validated as today, translated by the same function and saved as a draft by «Guardar como automatización», every «Sí» lowered",
  );

  it("AU-223 · a path into a list reads as before: `items` is the list itself, a number one of its items and a key that key of every item; what is not there is nothing (task 356)", () => {
    const J = label("user", "personal", []);
    const val = (j: Json): Val =>
      Array.isArray(j)
        ? list(j.map(val), J)
        : j !== null && typeof j === "object"
          ? rec(Object.fromEntries(Object.entries(j).map(([k, v]) => [k, val(v)])), J)
          : leaf(j, J);
    const answer: Json[] = [
      { titulo: "Uno", etiquetas: ["a", "b"], casa: { calle: "Mayor" } },
      { titulo: "Dos", etiquetas: [], nota: null },
    ];
    // Rows of a collection: a field with several options was one value, and one with no value was not there.
    const kept = [{ titulo: "Uno", etiquetas: ["a", "b"] }, { titulo: "Dos" }];
    const keptVal = list(
      kept.map((r) =>
        rec(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, leaf(v, J)])), J),
      ),
      J,
    );
    const rows: Json[] = [
      { titulo: "Uno", etiquetas: ["a", "b"], nota: null },
      { titulo: "Dos", etiquetas: null, nota: null },
    ];
    const paths = [
      "",
      ".items",
      ".items.items",
      ".items[1]",
      ".items[7]",
      ".items[0].titulo",
      ".items[1].titulo",
      "[1].titulo",
      ".items[0].etiquetas",
      ".items[0].etiquetas.items",
      ".items[0].etiquetas[1]",
      ".items[1].etiquetas[0]",
      ".items[0].casa.calle",
      ".items[1].casa.calle",
      ".items.titulo",
      ".titulo",
      ".items.etiquetas",
      ".items.etiquetas[2]",
      ".items.casa.calle",
      ".items.nada",
      ".items.nota",
    ];
    const given = (k: string, v: unknown) => (k && Number.isNaN(Number(k)) ? (v ?? undefined) : v);
    // Read through a query (its rows) and through what Boni's code answered (its value), as the box gives each.
    const read = (p: Plan, answered: Json[]) => {
      const c = convert(p);
      expect(c.untranslated).toEqual([]);
      const text = params(c.automation, "p-n")?.text as { expr: string };
      const src = /^\{\{ ([\s\S]*) \}\}$/.exec(text.expr)?.[1];
      const $ = () => ({ all: () => answered, first: () => answered[0] });
      return new Function("$", `"use strict"; return (${src}) ?? null;`)($);
    };
    const notify = (r: string) => ({ id: "n", op: "call", tool: "notify", args: { text: ref(r) } });
    const search = { id: "q", op: "call", tool: "entities.search", args: { query: lit("x") } };
    for (const path of paths) {
      const parts = (parseRef(`$q${path}`) ?? []).slice(1);
      expect(read(plan(search, notify(`$q${path}`)), [{ value: answer }]), `value ${path}`).toEqual(
        plain(atOrNull(val(answer), parts)),
      );
      // A row has no records inside. One option of a field of a row was never reached: it was nothing, and is there now.
      if (path.includes(".casa")) continue;
      if (/etiquetas(\.items|\[)/.test(path) && path !== ".items.etiquetas[2]") continue;
      const now = read(plan(pending, notify(`$q${path}`)), rows);
      expect(JSON.parse(JSON.stringify(now, given)), `rows ${path}`).toEqual(
        plain(atOrNull(keptVal, parts)),
      );
    }
  });

  it("AU-224 · an expression converted before is written as today: its path into a list, and nothing else of it (task 356)", () => {
    const all = "$('t1').all()";
    expect(listReference(`{{ ${all}?.items }}`)).toBe(`{{ ${all} }}`);
    expect(listReference(`{{ ${all}?.items[0]?.titulo }}`)).toBe(`{{ ${all}[0]?.titulo }}`);
    expect(listReference(`{{ $('l\\'a').all()?.items }}`)).toBe("{{ $('l\\'a').all() }}");
    const every = /^\{\{ (.*) \}\}$/.exec(listReference(`{{ ${all}?.items?.titulo }}`))?.[1];
    const $ = () => ({ all: () => [{ titulo: "Uno" }, { titulo: "Dos" }] });
    expect(new Function("$", `return ${every}`)($)).toEqual(["Uno", "Dos"]);
    // What Boni's code answered: `items` of a list is the list; of a record, that key of it, as before.
    for (const src of ["$('s').first().value.items", "($('s').first().value?.items ?? null)"]) {
      const now = new Function("$", `return ${listReference(src)}`);
      const gives = (value: unknown) => now(() => ({ first: () => ({ value }) }));
      expect(gives([{ title: "Uno" }])).toEqual([{ title: "Uno" }]);
      expect(gives({ items: ["Uno"] })).toEqual(["Uno"]);
    }
    for (const same of [
      `{{ ${all}[0]?.titulo }}`,
      `{{ ${all}[0]?.titulo?.toUpperCase() }}`,
      `{{ ${all}[0]?.importe?.amount }}`,
      `{{ ${all}[0]?.["Mi campo"] }}`,
      `{{ ${all}?.items?.join(", ") }}`,
      "{{ $('s').first().value }}",
      "{{ $('s').first().value.title }}",
      "{{ $('s').first().value?.items?.map((x) => x.title) }}",
      `{{ ${all}?.length }}`,
      `{{ ${all}?.map((r) => r?.items) }}`,
      "{{ $('t1').first().items }}",
      "Un texto con .all()?.items",
    ])
      expect(listReference(same)).toBe(same);
  });

  it("AU-201 · a converted summary of what a query found is given its rows, and its notice says the summary (task 356)", async () => {
    const c = convert(
      plan(
        pending,
        { id: "s", op: "read", reader: "summarize", input: ref("$q.items") },
        { id: "n", op: "call", tool: "notify", args: { text: ref("$s.text") } },
      ),
    );
    expect(c.untranslated).toEqual([]);
    const seen: string[] = [];
    const told: string[] = [];
    const e = await run(
      {
        automation: c.automation,
        trigger: "trigger",
        fields: { json: {}, label: OWN },
        test: false,
      },
      {
        policy: policy(),
        collections: store([TASKS], { [TASKS.key]: tasks() }, next),
        clock: clock(),
        dates,
        own: OWN,
        locale: "es",
        box: jsBox(),
        people: { notify: async (n) => void told.push(n.text), waiting: () => 0 },
        ai: {
          read: async (call: { texts: readonly string[] }) => {
            seen.push(...call.texts);
            return { answer: { items: [{ line: "Tres pendientes" }] }, model: "modelo-de-ejemplo" };
          },
        } as never,
      },
    );
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(seen).toHaveLength(1);
    for (const i of [1, 2, 3]) expect(seen[0]).toContain(`Tarea de ejemplo ${i}`);
    expect(told).toEqual(["Tres pendientes"]);
  });

  it("AU-137 · a page's chat: its «Agente» with its instructions, reading only the page's collections and writing none, then «Responder» with its text; the page's own actions are «Esta página» with those abilities only, a value of the page now proposed («pageValueAsks»), and without the page's collections the «Agente» is not translated", () => {
    const trigger = { chat: { page: "e_pagina_ejemplo", welcome: "Hola", buttons: [] } };
    const agentPlan = (actions: string[]) =>
      ({
        version: 1,
        steps: [{ id: "chat", op: "agent", instructions: "Responde con {{ cifras }}", actions }],
      }) as unknown as Plan;
    const reading = convert(agentPlan(["entities.query", "entities.aggregate"]), trigger, {
      chat: { collections: [TASKS.key, NOTES.key, TASKS.key] },
    });
    expect(reading.untranslated).toEqual([]);
    expect(reading.complete).toBe(true);
    const [start, agent, reply] = reading.automation.steps;
    expect(start?.type).toBe(BONI_TRIGGERS.chat);
    expect(agent).toMatchObject({
      type: "agent",
      // Text with `{{` is a literal, never an expression the instructions did not have.
      params: { instructions: '{{ "Responde con {{ cifras }}" }}' },
      connections: [
        { collection: TASKS.key, read: {}, create: false, update: false, remove: false },
        { collection: NOTES.key, read: {}, create: false, update: false, remove: false },
      ],
    });
    expect(reply).toMatchObject({
      type: REPLY_TYPE,
      // The «Agente»'s answer cited by its name: «Responder» works with all the rows, so `$json` has none (AU-223).
      params: { text: { expr: "{{ $('chat').first().texto }}" } },
    });
    expect(arrowsTo(reading.automation, reply?.id as string)).toEqual([`${agent?.id}:main>main`]);
    expect(lowerYes(reading.automation)).toBe(reading.automation);
    expect(validate(reading.automation, context())).toEqual([]);
    expect(reading.changes).not.toContain("pageValueAsks");
    expect(agent?.params).not.toHaveProperty("page");
    // The page's own actions are «Esta página» with those abilities, in its order, and no others: complete.
    const page = convert(
      agentPlan(["pages.add_block", "entities.query", "pages.set_value", "pages.figures"]),
      trigger,
      {
        chat: { collections: [TASKS.key] },
      },
    );
    expect(page.untranslated).toEqual([]);
    expect(page.complete).toBe(true);
    expect(page.automation.steps[1]?.params.page).toEqual(["figures", "value", "block"]);
    // It set a value alone before (P27); now that is proposed, and the conversion says so.
    expect(page.changes).toContain("pageValueAsks");
    expect(lowerYes(page.automation)).toBe(page.automation);
    expect(validate(page.automation, context())).toEqual([]);
    // Only what it had: a chat that read the figures only cannot set a value nor add a block.
    const none = convert(agentPlan(["pages.figures"]), trigger, {
      chat: { collections: [TASKS.key] },
    });
    expect(none.automation.steps[1]?.params.page).toEqual(["figures"]);
    expect(none.changes).not.toContain("pageValueAsks");
    // An «Agente» that read nothing gets no collection: no more reach than it had.
    expect(none.automation.steps[1]?.connections).toBeUndefined();
    // Any other action, a write among them, is said by its name and never dropped: that chat is not complete, so it
    // stays on the old engine; the «Agente» still gets no cell of writing.
    const writes = convert(
      agentPlan(["entities.query", "entities.create", "pages.figures", "entities.update"]),
      trigger,
      { chat: { collections: [TASKS.key] } },
    );
    expect(writes.untranslated).toEqual([
      { step: "chat", what: "chat:entities.create", reason: "notExpressible" },
      { step: "chat", what: "chat:entities.update", reason: "notExpressible" },
    ]);
    expect(writes.complete).toBe(false);
    expect(writes.automation.steps[1]?.connections).toEqual([
      { collection: TASKS.key, read: {}, create: false, update: false, remove: false },
    ]);
    const unknown = convert(agentPlan(["entities.query", "algo.nuevo"]), trigger, {
      chat: { collections: [TASKS.key] },
    });
    expect(unknown.untranslated).toEqual([
      { step: "chat", what: "chat:algo.nuevo", reason: "notExpressible" },
    ]);
    expect(unknown.complete).toBe(false);
    // Only reads: still complete.
    expect(
      convert(agentPlan(["entities.aggregate"]), trigger, { chat: { collections: [TASKS.key] } })
        .complete,
    ).toBe(true);
    // Without the page's collections, or under another trigger, it is the later phase, as before.
    for (const c of [
      convert(agentPlan(["entities.query"]), trigger),
      convert(
        agentPlan(["entities.query"]),
        { manual: true },
        { chat: { collections: [TASKS.key] } },
      ),
    ])
      expect(c.untranslated).toEqual([{ step: "chat", what: "op:agent", reason: "laterPhase" }]);
  });

  it("AU-220 · each trigger of before is its step: by hand with its inputs, the clock with its rule, the mail, the mailbox, the decisions, the spending and the chat", () => {
    const empty = plan();
    const t = (trigger: unknown, boni?: (typeof BONI_PIECES)[number]["owner"]) =>
      planToAutomation({
        id: "e_x",
        name: "x",
        plan: empty,
        trigger,
        from: "flow",
        ...(boni ? { boni } : {}),
      }).automation.steps[0];
    expect(t({ manual: true, inputs: [{ name: "mes" }] })).toMatchObject({
      type: "manual",
      params: { fields: [{ key: "mes", name: "mes", type: "text" }] },
    });
    expect(t({ schedule: { every: "week", at: "07:30", day: 0 } })).toMatchObject({
      type: "schedule",
      params: { rules: [{ every: "week", at: "07:30", day: "sunday" }] },
    });
    expect(t({ schedule: { every: "day" } })).toMatchObject({
      params: { rules: [{ every: "day", at: "08:00" }] },
    });
    expect(t({ created: "correo" })?.type).toBe(BONI_TRIGGERS.mail);
    expect(t({ connector: "mail" }, "fetchMail")?.type).toBe(BONI_TRIGGERS.mailbox);
    expect(t({ learning: "mail" }, "reviewGuide")?.type).toBe(BONI_TRIGGERS.decisions);
    expect(t({ spending: "warn" }, "budgetNotice")?.type).toBe(BONI_TRIGGERS.spending);
    expect(
      t({
        chat: {
          page: "e_pagina_ejemplo",
          welcome: "Hola",
          buttons: [{ label: "Resumen", text: "Resume la página" }],
        },
      }),
    ).toMatchObject({
      type: BONI_TRIGGERS.chat,
      params: {
        page: "e_pagina_ejemplo",
        welcome: "Hola",
        buttons: [{ label: "Resumen", text: "Resume la página" }],
      },
    });
    // «Cada cuántas decisiones»: kept within the step's limits; outside them it is said and the step keeps its own.
    const learning = (every: number) =>
      planToAutomation({
        id: "e_x",
        name: "x",
        plan: empty,
        trigger: { learning: "mail", every },
        from: "flow",
        boni: "reviewGuide",
      });
    expect(learning(80).automation.steps[0]?.params.every).toBe(80);
    for (const every of [3, 9999]) {
      const c = learning(every);
      expect(c.automation.steps[0]?.params.every).toBeUndefined();
      expect(c.untranslated).toEqual([
        { step: null, what: "trigger:decisions.every", reason: "notExpressible" },
      ]);
      expect(validate(c.automation, context("reviewGuide"))).toEqual([]);
    }
    for (const tr of LANGUAGE.triggers) expect(TRANSLATION[`trigger:${tr}`]).toBeTruthy();
  });

  it("AU-223 · an update or a delete by the id of a row of the query just before is «Modificar filas» or «Eliminar filas» of that query's collection on «Las filas que llegan», born «Preguntar»: its first row alone, or every row inside «Para cada»; after a create, the row it created", async () => {
    // The first row of the query: the row itself arrives, with where it is saved (AU-04); no «Juntar en una».
    const first = convert(
      plan(pending, {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$q[0].id"), values: fn("obj", lit(TASK_STATE), lit("hecha")) },
      }),
    );
    expect(first.untranslated).toEqual([]);
    expect(stepIds(first.automation)).toEqual(["trigger", "p-q", "p-u"]);
    expect(arrowsTo(first.automation, "p-u")).toEqual(["p-q:main>main"]);
    expect(params(first.automation, "p-u")).toEqual({
      collection: TASKS.key,
      action: "update",
      target: "incoming",
      fields: [{ field: TASK_STATE, value: "hecha" }],
      permission: "ask",
    });
    expect(first.automation.steps.find((s) => s.id === "p-u")?.settings).toEqual({
      continueEmpty: true,
      firstRowOnly: true,
    });
    expect(validate(first.automation, context())).toEqual([]);
    let s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    const saved = s.rows(TASKS.key);
    let e = await runOn(first.automation, s);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    // One read, no second one by id; the write asks, for the first pending task, and nothing is saved.
    expect(s.calls.map((x) => `${x.method}:${x.collection}`)).toEqual([`find:${TASKS.key}`]);
    expect(s.applied).toEqual([]);
    expect(e.asked.map((x) => x.change)).toEqual([
      { kind: "update", row: saved[0]?.origin, fields: { [TASK_STATE]: "hecha" } },
    ]);

    // Every row walked: `$item` is the row itself, and each one asks with its own values.
    const each = convert(
      plan(pending, {
        id: "u",
        op: "call",
        tool: "entities.update",
        each: ref("$q"),
        args: {
          id: ref("$item.id"),
          values: fn(
            "obj",
            lit(TASK_TITLE),
            fn("concat", ref(`$item.${TASK_TITLE}`), lit(" (revisada)")),
          ),
        },
      }),
    );
    expect(each.untranslated).toEqual([]);
    expect(stepIds(each.automation)).toEqual(["trigger", "p-q", "p-u"]);
    expect(each.automation.steps.find((s) => s.id === "p-u")?.settings).toEqual({
      continueEmpty: true,
    });
    expect(validate(each.automation, context())).toEqual([]);
    s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    e = await runOn(each.automation, s);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(s.applied).toEqual([]);
    expect(e.asked.map((x) => [x.change.kind, x.values[TASK_TITLE]?.value])).toEqual(
      [1, 2, 3].map((i) => ["update", `Tarea de ejemplo ${i} (revisada)`]),
    );
    expect(e.asked.map((x) => x.change.kind !== "create" && x.change.row.id)).toEqual(
      s
        .rows(TASKS.key)
        .slice(0, 3)
        .map((r) => r.origin?.id),
    );

    // A delete, under «Solo si»: «Eliminar filas» hangs from «sí», and its rows go only to the trash, asked.
    const del = convert(
      plan(pending, {
        id: "d",
        op: "call",
        tool: "entities.delete",
        when: fn("gt", ref(`$q[0].${TASK_HOURS}`), lit(0)),
        args: { id: ref("$q[0].id") },
      }),
    );
    expect(del.untranslated).toEqual([]);
    expect(params(del.automation, "p-d")).toEqual({
      collection: TASKS.key,
      action: "trash",
      target: "incoming",
      permission: "ask",
    });
    expect(arrowsTo(del.automation, "p-d")).toEqual(["p-d-if:yes>main"]);
    // Its «no» leads nowhere, as any condition that ends a plan: a warning, nothing that stops it.
    expect(validate(del.automation, context()).map((x) => [x.step, x.code])).toEqual([
      ["p-d-if", "output.unconnected"],
    ]);
    s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    e = await runOn(del.automation, s);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(s.trashed).toEqual([]);
    expect(e.asked.map((x) => x.change)).toEqual([
      { kind: "trash", row: s.rows(TASKS.key)[0]?.origin },
    ]);

    // After a create, the row it created, as it comes out of «Crear una fila».
    const made = convert(
      plan(
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: { type: lit(TASKS.key), values: fn("obj", lit(TASK_TITLE), lit("Nueva")) },
        },
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { id: ref("$c.id"), values: fn("obj", lit(TASK_STATE), lit("hecha")) },
        },
      ),
    );
    expect(made.untranslated).toEqual([]);
    expect(arrowsTo(made.automation, "p-u")).toEqual(["p-c:main>main"]);
    expect(params(made.automation, "p-u")).toMatchObject({
      collection: TASKS.key,
      action: "update",
      target: "incoming",
      permission: "ask",
    });
    expect(validate(made.automation, context())).toEqual([]);
    s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    e = await runOn(made.automation, s);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(s.applied).toEqual([]);
    // The create asks, so no row is saved yet and none reaches «Modificar filas»: it asks nothing more in this run.
    expect(e.asked.map((x) => [x.change.kind, x.values[TASK_TITLE]?.value])).toEqual([
      ["create", "Nueva"],
    ]);

    // A why, or an argument the step has no place for, is said, not dropped (as on every «Colección» step).
    const why = convert(
      plan(pending, {
        id: "u",
        op: "call",
        tool: "entities.update",
        why: "Porque ya está",
        args: {
          id: ref("$q[0].id"),
          values: fn("obj", lit(TASK_STATE), lit("hecha")),
          otro: lit(1),
        },
      }),
    );
    expect(why.untranslated.map((x) => [x.step, x.what, x.reason])).toEqual([
      ["u", "form:why", "laterPhase"],
      ["u", "tool:entities.update.otro", "notExpressible"],
    ]);
  });

  it("AU-223 · an id typed in the plan is read first, «Leer una fila» of the collection the server says it is in, and then modified or deleted; the mail that started it and a search with a written collection go the same way; a typed id no longer there stays without a step and says so", async () => {
    const s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    const second = s.rows(TASKS.key)[1]?.origin?.id as string;
    // What the server answers (`rowCollectionIn`): the collection of a row saved now, none for one that is not.
    const asked: string[] = [];
    const rowCollection = (id: string) => {
      asked.push(id);
      return id === second ? TASKS.key : null;
    };
    const typed = (id: string) =>
      convert(
        plan({
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { id: lit(id), values: fn("obj", lit(TASK_STATE), lit("hecha")) },
        }),
        { manual: true },
        { rowCollection },
      );
    const c = typed(second);
    expect(c.untranslated).toEqual([]);
    expect(asked).toEqual([second]);
    expect(stepIds(c.automation)).toEqual(["trigger", "p-u-get", "p-u"]);
    expect(c.automation.steps.find((x) => x.id === "p-u-get")).toMatchObject({
      name: "u · leer",
      type: "collection",
      params: { collection: TASKS.key, action: "get", row: second },
      settings: { continueEmpty: true, firstRowOnly: true },
    });
    expect(arrowsTo(c.automation, "p-u")).toEqual(["p-u-get:main>main"]);
    expect(params(c.automation, "p-u")).toMatchObject({ target: "incoming", permission: "ask" });
    expect(validate(c.automation, context())).toEqual([]);
    const e = await runOn(c.automation, s);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(s.calls.map((x) => `${x.method}:${x.collection}`)).toEqual([`get:${TASKS.key}`]);
    expect(e.asked.map((x) => x.change)).toEqual([
      { kind: "update", row: s.rows(TASKS.key)[1]?.origin, fields: { [TASK_STATE]: "hecha" } },
    ]);
    // Gone, or never there: no step, and why.
    const gone = typed("e_ya_no_esta");
    expect(gone.complete).toBe(false);
    expect(gone.untranslated).toEqual([
      { step: "u", what: "tool:entities.update", reason: "noCollection" },
    ]);
    // Without the server's answer, a typed id does not trace either.
    expect(
      convert(plan({ id: "d", op: "call", tool: "entities.delete", args: { id: lit(second) } }))
        .untranslated,
    ).toEqual([{ step: "d", what: "tool:entities.delete", reason: "noCollection" }]);

    // A get by a typed id is that «Leer una fila» alone, and an update of the row it read takes it as it arrives.
    const got = convert(
      plan(
        { id: "g", op: "call", tool: "entities.get", args: { id: lit(second) } },
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { id: ref("$g.id"), values: fn("obj", lit(TASK_STATE), lit("hecha")) },
        },
      ),
      { manual: true },
      { rowCollection },
    );
    expect(got.untranslated).toEqual([]);
    expect(stepIds(got.automation)).toEqual(["trigger", "p-g", "p-u"]);
    expect(params(got.automation, "p-g")).toEqual({
      collection: TASKS.key,
      action: "get",
      row: second,
    });
    expect(arrowsTo(got.automation, "p-u")).toEqual(["p-g:main>main"]);
    expect(validate(got.automation, context())).toEqual([]);
    const before = s.calls.length;
    const eg = await runOn(got.automation, s);
    expect(eg.state, JSON.stringify(eg.error ?? null)).toBe("done");
    expect(s.calls.slice(before).map((x) => `${x.method}:${x.collection}`)).toEqual([
      `get:${TASKS.key}`,
    ]);
    expect(eg.asked.map((x) => x.change)).toEqual([
      { kind: "update", row: s.rows(TASKS.key)[1]?.origin, fields: { [TASK_STATE]: "hecha" } },
    ]);

    // The mail that started it: read by its id from the collection the trigger names.
    const mail = convert(
      plan({ id: "d", op: "call", tool: "entities.delete", args: { id: ref("$mail") } }),
      { created: TASKS.key },
    );
    expect(mail.untranslated).toEqual([]);
    expect(params(mail.automation, "p-d-get")).toMatchObject({
      collection: TASKS.key,
      action: "get",
    });
    expect(params(mail.automation, "p-d")).toEqual({
      collection: TASKS.key,
      action: "trash",
      target: "incoming",
      permission: "ask",
    });

    // A search that names its collection: each id it gave is read there, and what is written cites the item walked.
    const found = convert(
      plan(
        {
          id: "b",
          op: "call",
          tool: "entities.search",
          args: { text: lit("ejemplo"), type: lit(TASKS.key) },
        },
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          each: ref("$b"),
          args: {
            id: ref("$item.id"),
            values: fn("obj", lit(TASK_TITLE), fn("concat", ref("$item.title"), lit(" ✓"))),
          },
        },
      ),
    );
    expect(found.untranslated).toEqual([]);
    expect(stepIds(found.automation)).toEqual([
      "trigger",
      "p-b",
      "p-u-items",
      "p-u-split",
      "p-u-get",
      "p-u",
    ]);
    expect(validate(found.automation, context())).toEqual([]);
    const t = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    const hits = t
      .rows(TASKS.key)
      .slice(0, 2)
      .map((r) => ({ id: r.origin?.id, title: r.json[TASK_TITLE] }));
    const ran = await runOn(found.automation, t, (call) =>
      call.name === "entities.search" ? hits : null,
    );
    expect(ran.state, JSON.stringify(ran.error ?? null)).toBe("done");
    expect(t.calls.map((x) => `${x.method}:${x.collection}`)).toEqual([
      `get:${TASKS.key}`,
      `get:${TASKS.key}`,
    ]);
    expect(t.applied).toEqual([]);
    expect(
      ran.asked.map((x) => [
        x.change.kind !== "create" && x.change.row.id,
        x.values[TASK_TITLE]?.value,
      ]),
    ).toEqual(hits.map((h) => [h.id, `${h.title} ✓`]));
  });

  it("AU-223 · AU-228 · an id that does not trace to one collection (a search with none, a reader's, one built with `case` or `concat`) stays with `noCollection`, and one of a query that is not the step just before is said as not expressible", () => {
    const write = (id: unknown, ...before: unknown[]) =>
      convert(
        plan(...before, {
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { id, values: fn("obj", lit(TASK_STATE), lit("hecha")) },
        }),
      ).untranslated.filter((u) => u.step === "u");
    const untraced = [{ step: "u", what: "tool:entities.update", reason: "noCollection" }];
    const apart = [{ step: "u", what: "tool:entities.update", reason: "notExpressible" }];
    // A search with no collection: its ids may be of any.
    expect(
      write(ref("$b[0].id"), {
        id: "b",
        op: "call",
        tool: "entities.search",
        args: { text: lit("ejemplo") },
      }),
    ).toEqual(untraced);
    // A reader's answer.
    expect(
      write(ref("$r"), { id: "r", op: "read", reader: "summarize", input: lit("Texto") }),
    ).toEqual(untraced);
    // Built by a function.
    expect(write(fn("concat", lit("e_"), lit("tarea")))).toEqual(untraced);
    expect(write(fn("case", lit(true), lit("e_uno"), lit("e_dos")), pending)).toEqual(untraced);
    // A query with another step between: its rows would not reach the write, and order would not hold.
    expect(
      write(ref("$q[0].id"), pending, {
        id: "n",
        op: "call",
        tool: "notify",
        args: { text: lit("Aviso") },
      }),
    ).toEqual(apart);
    // A row other than the first, or a field that is not its id.
    expect(write(ref("$q[1].id"), pending)).toEqual(apart);
    expect(write(ref(`$q[0].${TASK_TITLE}`), pending)).toEqual(apart);
  });

  it("AU-121 · a converted update that receives a row of another collection fails before `decide` is asked, and nothing is written", async () => {
    const c = convert(
      plan(pending, {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: ref("$q[0].id"), values: fn("obj", lit(TASK_STATE), lit("hecha")) },
      }),
    );
    expect(params(c.automation, "p-u")).toMatchObject({
      collection: TASKS.key,
      target: "incoming",
    });
    // Someone changes the find to the notes: what arrives at «Modificar filas» of the tasks is a note.
    const changed: Automation = {
      ...c.automation,
      steps: c.automation.steps.map((s) =>
        s.id === "p-q" ? { ...s, params: { ...s.params, collection: NOTES.key, where: [] } } : s,
      ),
    };
    const s = store(
      [TASKS, NOTES],
      {
        [TASKS.key]: tasks(),
        [NOTES.key]: [{ [NOTE_TITLE]: "Nota de ejemplo", [NOTE_TEXT]: "Un texto" }],
      },
      next,
    );
    const p = policy();
    const e = await run(
      { automation: changed, trigger: "trigger", fields: { json: {}, label: OWN }, test: false },
      { policy: p, collections: s, clock: clock(), dates, own: OWN, locale: "es", box: jsBox() },
    );
    expect(e.state).toBe("failed");
    expect(e.error).toMatchObject({
      step: "p-u",
      failure: { code: "row.notSaved", param: "target", detail: { collection: TASKS.key } },
    });
    // Only the read of the notes was decided; the write never reached `decide`.
    expect(p.calls.map((x) => `${x.effect}:${x.collection}`)).toEqual([`read:${NOTES.key}`]);
    expect(s.applied).toEqual([]);
    expect(s.calls.map((x) => `${x.method}:${x.collection}`)).toEqual([`find:${NOTES.key}`]);
  });

  it("AU-223 · the same plan gives the same document, byte for byte, and translating never throws on what it does not know", () => {
    const p = plan(
      { id: "q", op: "call", tool: "entities.query", args: { type: lit(TASKS.key) } },
      {
        id: "u",
        op: "call",
        tool: "entities.update",
        args: { id: fn("concat", lit("e_"), ref(`$q[0].${TASK_TITLE}`)), values: fn("obj") },
      },
      {
        id: "w",
        op: "call",
        tool: "otra.accion",
        args: { texto: ref("$q") },
        why: lit("Porque sí"),
      },
      { id: "k", op: "ask", control: "file", prompt: lit("¿Cuál?") },
    );
    const one = JSON.stringify(convert(p));
    expect(JSON.stringify(convert(p))).toBe(one);
    const c = convert(p);
    expect(c.complete).toBe(false);
    expect(c.untranslated).toEqual([
      { step: "u", what: "tool:entities.update", reason: "noCollection" },
      { step: "k", what: "ask:file", reason: "turnOnly" },
    ]);
    // «Acción de Boni» keeps its action, its arguments and its why; and it validates only where Boni's code is reached.
    expect(c.automation.steps.find((s) => s.id === "p-w")).toMatchObject({
      type: BONI_ACTION_TYPE,
      params: { action: "otra.accion", why: "Porque sí" },
    });
    expect(validate(c.automation, context())).toEqual([]);
    expect(validate(c.automation, { ...context(), boni: undefined }).map((x) => x.code)).toContain(
      "step.unknownType",
    );
    // Shapes no checked plan has: each is said as what it is, and the steps around it are kept.
    const odd = convert({
      version: 1,
      steps: [
        { id: "q", op: "call", tool: "entities.query", args: { type: lit(TASKS.key) } },
        { id: "a", op: "call", tool: "entities.create" },
        { id: "b", op: "read" },
        null,
        { id: "r", op: "reply", component: "text", data: { template: lit("Hecho") } },
      ],
    } as unknown as Plan);
    expect(odd.untranslated.map((x) => [x.step, x.what])).toEqual([
      ["a", "op:call"],
      ["b", "reader:undefined"],
      [null, "op:?"],
    ]);
    expect(odd.automation.steps.map((s) => s.id)).toEqual(["trigger", "p-q", "p-r-join", "p-r"]);
    expect(() => convert({} as unknown as Plan)).not.toThrow();
  });

  it("AU-230 · «Avisar» and «Responder», translated, have no recipient: only their text, and where on the owner's own devices", () => {
    const c = convert(
      plan(
        { id: "n", op: "call", tool: "notify", args: { text: lit("Aviso de ejemplo") } },
        {
          id: "r",
          op: "reply",
          component: "text",
          data: { template: lit("Respuesta de ejemplo") },
        },
      ),
    );
    const n = c.automation.steps.find((s) => s.id === "p-n");
    const r = c.automation.steps.find((s) => s.id === "p-r");
    expect(n?.type).toBe(NOTIFY_TYPE);
    expect(r?.type).toBe(REPLY_TYPE);
    expect(Object.keys(n?.params ?? {}).every((k) => ["text", "mode", "where"].includes(k))).toBe(
      true,
    );
    expect(Object.keys(r?.params ?? {})).toEqual(["text"]);
  });
  it("AU-222 · «Un archivo» is translated in a page's chat, as «Preguntar» answered by a file; in a turn or any other flow it stays the turn's", () => {
    const chat = { chat: { page: "e_pagina_ejemplo", welcome: "Hola", buttons: [] } };
    const asks = plan(
      { id: "k", op: "ask", control: "file", prompt: lit("¿Qué factura?") },
      { id: "r", op: "reply", component: "text", data: { template: lit("Recibida") } },
    );
    const c = convert(asks, chat);
    expect(c.untranslated).toEqual([]);
    expect(c.automation.steps.find((s) => s.id === "p-k")).toMatchObject({
      type: ASK_TYPE,
      params: { answer: "file" },
    });
    expect(validate(c.automation, context())).toEqual([]);
    for (const trigger of [{ manual: true }, undefined])
      expect(convert(asks, trigger).untranslated).toEqual([
        { step: "k", what: "ask:file", reason: "turnOnly" },
      ]);
  });

  it("AU-222 · a list, a table or a chart of the rows a query just found is «Responder» with its «Se ve como», an «Editar» keeping the fields shown in order, its caption the «Respuesta»; run in a chat it paints those rows, each field with its label", async () => {
    const chat = { chat: { page: "e_pagina_ejemplo", welcome: "Hola", buttons: [] } };
    const shown = `${TASK_TITLE}, ${TASK_HOURS}`;
    const with_ = (component: string, data: Record<string, unknown>) =>
      convert(plan(pending, { id: "r", op: "reply", component, data }), chat);
    const list = with_("list", {
      items: ref("$q"),
      fields: lit(shown),
      caption: lit("Pendientes"),
    });
    expect(list.untranslated).toEqual([]);
    expect(stepIds(list.automation)).toEqual(["trigger", "p-q", "p-r-shown", "p-r"]);
    expect(list.automation.steps.find((s) => s.id === "p-r-shown")).toMatchObject({
      name: "r · campos",
      type: "edit",
      params: {
        fields: [
          { field: TASK_TITLE, value: { expr: `{{ $json.${TASK_TITLE} }}` } },
          { field: TASK_HOURS, value: { expr: `{{ $json.${TASK_HOURS} }}` } },
        ],
        keep: "none",
      },
    });
    expect(arrowsTo(list.automation, "p-r-shown")).toEqual(["p-q:main>main"]);
    expect(arrowsTo(list.automation, "p-r")).toEqual(["p-r-shown:main>main"]);
    const reply = list.automation.steps.find((s) => s.id === "p-r");
    expect(reply).toMatchObject({ type: REPLY_TYPE, params: { as: "list" } });
    // Every row reaches it: no «Solo la primera fila».
    expect(reply?.settings).toEqual({ continueEmpty: true });
    expect(validate(list.automation, context())).toEqual([]);

    const s = store([TASKS, NOTES], { [TASKS.key]: tasks() }, next);
    const e = await runOn(list.automation, s, () => null);
    expect(e.state, JSON.stringify(e.error ?? null)).toBe("done");
    expect(e.reply).toMatchObject({ as: "list", text: "Pendientes" });
    expect(e.reply?.rows?.map((r) => Object.keys(r))).toEqual([
      [TASK_TITLE, TASK_HOURS],
      [TASK_TITLE, TASK_HOURS],
      [TASK_TITLE, TASK_HOURS],
    ]);
    expect(e.reply?.rows?.map((r) => [r[TASK_TITLE]?.value, r[TASK_HOURS]?.value])).toEqual([
      ["Tarea de ejemplo 1", 1],
      ["Tarea de ejemplo 2", 2],
      ["Tarea de ejemplo 3", 3],
    ]);
    expect(e.reply?.rows?.[0]?.[TASK_TITLE]?.label).toEqual(OWN);

    // A table without fields shows the rows as they come; no «Editar».
    const table = with_("table", { rows: ref("$q"), caption: lit("Todas") });
    expect(table.untranslated).toEqual([]);
    expect(stepIds(table.automation)).toEqual(["trigger", "p-q", "p-r"]);
    expect(params(table.automation, "p-r")).toEqual({ text: "Todas", as: "table" });
    expect(validate(table.automation, context())).toEqual([]);

    // A chart: its label field first, its value second, both of the same query, and «Responder» told which is which.
    const chart = with_("chart", {
      labels: ref(`$q.${TASK_TITLE}`),
      values: ref(`$q.${TASK_HOURS}`),
      kind: lit("bar"),
      caption: lit("Horas"),
    });
    expect(chart.untranslated).toEqual([]);
    expect(
      ((params(chart.automation, "p-r-shown")?.fields ?? []) as { field: string }[]).map(
        (f) => f.field,
      ),
    ).toEqual([TASK_TITLE, TASK_HOURS]);
    expect(params(chart.automation, "p-r")).toMatchObject({
      as: "chart",
      label: TASK_TITLE,
      value: TASK_HOURS,
    });
    expect(validate(chart.automation, context())).toEqual([]);
    const painted = await runOn(
      chart.automation,
      store([TASKS, NOTES], { [TASKS.key]: tasks() }, next),
      () => null,
    );
    expect(painted.state, JSON.stringify(painted.error ?? null)).toBe("done");
    expect(painted.reply).toMatchObject({
      as: "chart",
      text: "Horas",
      chart: { label: TASK_TITLE, value: TASK_HOURS },
    });
    expect(painted.reply?.rows).toHaveLength(3);
  });

  it("AU-222 · what «Responder» cannot paint stays untranslated, named: a list of anything but the rows a query just before found, one with no caption, a list's groups, a line or a unit of a chart, fields that are no field's key", () => {
    const chat = { chat: { page: "e_pagina_ejemplo", welcome: "Hola", buttons: [] } };
    const missed = (...steps: unknown[]) =>
      convert(plan(pending, ...steps), chat).untranslated.map((x) => x.what);
    const r = (component: string, data: Record<string, unknown>) => ({
      id: "r",
      op: "reply",
      component,
      data: { caption: lit("Pendientes"), ...data },
    });
    // Not a query's rows: a list the plan wrote, a field's list, a row.
    expect(missed(r("list", { items: fn("list", lit("a"), lit("b")) }))).toEqual(["reply:list"]);
    expect(missed(r("list", { items: ref(`$q.${TASK_TITLE}`) }))).toEqual(["reply:list"]);
    expect(missed(r("table", { rows: ref("$q[0]") }))).toEqual(["reply:table"]);
    // A query not just before: another step's rows reach «Responder» instead.
    expect(
      missed(
        { id: "n", op: "call", tool: "notify", args: { text: lit("Aviso de ejemplo") } },
        r("list", { items: ref("$q") }),
      ),
    ).toEqual(["reply:list"]);
    // A chart from two queries, or of a whole row.
    expect(
      missed(
        { ...pending, id: "q2" },
        r("chart", { labels: ref(`$q.${TASK_TITLE}`), values: ref(`$q2.${TASK_HOURS}`) }),
      ),
    ).toEqual(["reply:chart"]);
    expect(missed(r("chart", { labels: ref("$q"), values: ref("$q") }))).toEqual(["reply:chart"]);
    // «Respuesta» is required: no caption, no step.
    expect(missed(r("table", { rows: ref("$q"), caption: undefined }))).toEqual([
      "reply:table.caption",
    ]);
    // What «Responder» has no setting for.
    expect(missed(r("list", { items: ref("$q"), group: lit(TASK_STATE) }))).toEqual([
      "reply:list.group",
    ]);
    const chart = { labels: ref(`$q.${TASK_TITLE}`), values: ref(`$q.${TASK_HOURS}`) };
    expect(missed(r("chart", { ...chart, kind: lit("line") }))).toEqual(["reply:chart.kind"]);
    expect(missed(r("chart", { ...chart, unit: lit("h") }))).toEqual(["reply:chart.unit"]);
    expect(missed(r("table", { rows: ref("$q"), fields: lit("a b, c") }))).toEqual([
      "reply:table.fields",
    ]);
    expect(missed(r("table", { rows: ref("$q"), fields: ref(`$q.${TASK_TITLE}`) }))).toEqual([
      "reply:table.fields",
    ]);
  });

  it("problem 281 · «Avisar» made from a plan is named as the editor names it, never «notify»; a name of the plan's own stays", () => {
    const aviso = (id: string) =>
      ({ id, op: "call", tool: "notify", args: { text: lit("Aviso de ejemplo") } }) as const;
    const names = (...steps: unknown[]) =>
      convert(plan(...steps)).automation.steps.map((s) => s.name);
    expect(names(aviso("notify"))).toContain("Avisar");
    expect(names(aviso("notify"))).not.toContain("notify");
    expect(names(aviso("resumen"))).toContain("resumen");
    // Another step of the plan already goes by that name: two never share one.
    const both = names(aviso("notify"), aviso("Avisar"));
    expect(new Set(both).size).toBe(both.length);
  });
});
