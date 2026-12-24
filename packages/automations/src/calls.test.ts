// The steps that join automations and decide when what follows runs, in the engine and in validation
// (docs/automatizaciones.md §5.9, phase F18: AU-112, AU-118, AU-119). A port that answers from a script stands for the
// server's; every sample is invented.
import { describe, expect, it } from "vitest";
import { cite, sketch } from "./automation.test-util.ts";
import {
  asAsked as asAskedIn,
  BATCH_TYPE,
  CALL_LIMITS,
  CALL_TYPE,
  type Call,
  type CallAnswer,
  type CalledShape,
  type CallPort,
  callFault,
  chainOf,
  FAILURE_ROW,
  FAILURE_TYPE,
  mayWait,
  RETURN_TYPE,
  returnedRows,
  WAIT_TYPE,
} from "./calls.ts";
import { type Execution, type RunDeps, resume, run } from "./engine.ts";
import type { Automation, StepSettings } from "./format.ts";
import { executionOrder } from "./graph.ts";
import { runTest, stepPrints } from "./partial.ts";
import type { Notice, PeoplePort } from "./people.ts";
import type { Cell, Row } from "./rows.ts";
import { clock, deps, type FakeClock, OUTSIDE, OWN } from "./run.test-util.ts";
import { type Problem, validate } from "./validate.ts";
import { stopsRun } from "./versions.ts";

const OTHER = "e_otra";
const SHAPE: CalledShape = {
  published: true,
  open: true,
  fields: [
    { key: "texto", type: "text" },
    { key: "n", type: "number" },
  ],
  waits: false,
  chain: null,
};
/** The other automations: every call is kept, and answered by `answer`; one that waited, by `then`. */
function others(
  answer: (c: Call, i: number) => CallAnswer,
  then: (run: string) => CallAnswer = () => ({ kind: "done", run: "r_1", rows: null }),
  shape: CalledShape | undefined = SHAPE,
) {
  const calls: Call[] = [];
  const asked: string[] = [];
  const port: CallPort = {
    shape: (id) => (id === OTHER ? shape : undefined),
    call: async (c) => {
      calls.push(structuredClone(c));
      return answer(c, calls.length);
    },
    answer: async (r) => {
      asked.push(r);
      return then(r);
    },
  };
  return { port, calls, asked };
}
const gives = (rows: { json: Row["json"]; label?: Row["label"]; path?: Row["path"] }[]) =>
  ({
    kind: "done",
    run: "r_1",
    rows: rows.map((r) => ({ label: OWN, path: null, ...r })),
  }) as CallAnswer;

const people = (notices: Notice[] = [], waiting = 0): PeoplePort => ({
  notify: async (n) => void notices.push(n),
  waiting: () => waiting,
});

type Step = [name: string, type: string, params: Record<string, unknown>, settings?: StepSettings];
/** The rows a trigger cannot give: a pinned step gives them. */
const listed = (n: number, over: Partial<Row> = {}): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    json: { i: i + 1 },
    label: OWN,
    path: null,
    parent: null,
    ...over,
  }));
function rowsThen(...steps: Step[]) {
  const s = sketch(301)
    .step("Inicio", "manual", {} as never)
    .step("Filas", "limit", { count: 5000 } as never)
    .arrow("Inicio", "Filas");
  let before = "Filas";
  for (const [name, type, params, settings] of steps) {
    s.step(name, type, params as never, settings).arrow(before, name);
    before = name;
  }
  return { automation: s.build(), id: (name: string) => s.id(name) };
}
/** A real run whose «Filas» gave these rows: gone on with from a wait kept as if it had just been decided. */
async function runRows(
  a: { automation: Automation; id(name: string): string },
  rows: Row[],
  over: Partial<RunDeps>,
  test = false,
): Promise<Execution> {
  const order = executionOrder(a.automation, a.id("Inicio"));
  const blank = { in: {}, out: {}, ms: 0, retries: 0, failed: 0, asked: 0 };
  const first: Row = { json: {}, label: OWN, path: null, parent: null };
  const kept: Execution = {
    automation: { id: a.automation.id, version: a.automation.version },
    trigger: a.id("Inicio"),
    test,
    state: "waiting",
    started: Date.UTC(2026, 10, 2, 9, 30),
    ms: 0,
    order,
    steps: Object.fromEntries(
      order.map((id) => [
        id,
        id === a.id("Inicio")
          ? { ...blank, state: "done", out: { main: [first] } }
          : id === a.id("Filas")
            ? { ...blank, state: "done", out: { main: rows } }
            : { ...blank, state: "queued" },
      ]),
    ),
    asked: [],
  };
  return again(a, kept, over);
}
const again = (
  a: { automation: Automation; id(name: string): string },
  kept: Execution,
  over: Partial<RunDeps>,
) =>
  resume(
    {
      automation: a.automation,
      trigger: a.id("Inicio"),
      fields: { json: {}, label: OWN },
      test: kept.test,
      startedBy: "user",
    },
    deps(over),
    // As the server keeps it: through JSON, so nothing depends on the same objects.
    structuredClone(kept),
    {},
  );
const out = (e: Execution, id: string) => (e.steps[id]?.out.main ?? []).map((r) => r.json);
const call = (params: Record<string, unknown> = {}): Step => [
  "Llamar",
  CALL_TYPE,
  { automation: OTHER, ...params },
];

describe("«Llamar automatización» (AU-112)", () => {
  it("AU-112 · gives the other one its fields with their labels and gets the rows of its «Devolver»", async () => {
    const o = others(() => gives([{ json: { total: 7 }, label: OUTSIDE, path: OUTSIDE }]));
    const a = rowsThen(call({ fields: [{ key: "n", value: cite("$('Filas').first().i") }] }), [
      "Después",
      "limit",
      { count: 10 },
    ]);
    const path = OUTSIDE;
    const e = await runRows(a, listed(3, { path }), { calls: o.port });
    expect(e.state).toBe("done");
    // Once, with all the rows; and it knows what decided, here, that it is called.
    expect(o.calls).toHaveLength(1);
    expect(o.calls[0]?.fields.json).toEqual({ n: 1 });
    expect(o.calls[0]?.path?.integrity).toBe("external");
    expect(out(e, a.id("Después"))).toEqual([{ total: 7 }]);
    const row = e.steps[a.id("Después")]?.out.main?.[0];
    expect(row?.label).toEqual(OUTSIDE);
    expect(row?.path?.integrity).toBe("external");
    expect(e.steps[a.id("Llamar")]?.called).toEqual({ automation: OTHER, times: 1, runs: ["r_1"] });
  });

  it("AU-112 · a value goes in as its field takes it: an amount by its number, an instant kept as text by its moment; one that is not of the type goes as it is", () => {
    // A day and an hour with no zone are the owner's: read by who knows his zone, never by the machine's.
    const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+01:00`);
    const asAsked = (type: string, v: Cell) => asAskedIn(type, v, at);
    for (const said of ["2026-11-17T10:00", "2026-11-17 10:00", "2026-11-17T10:00:00"])
      expect(asAsked("datetime", said)).toBe(Date.UTC(2026, 10, 17, 9));
    expect(asAsked("datetime", "2026-11-17T10:00+03:00")).toBe(Date.UTC(2026, 10, 17, 7));
    expect(asAsked("datetime", "2026-11-17T10:00:30")).toBe(Date.UTC(2026, 10, 17, 9, 0, 30));
    for (const none of [
      "2026-02-30T10:00",
      "2026-02-30T10:00:30Z",
      "2026-11-17T24:00",
      "2026-11-17T25:00",
      "17/11/2026 10:00",
    ])
      expect(asAsked("datetime", none)).toBe(none);
    expect(asAsked("number", { amount: 12.5, currency: "EUR" })).toBe(12.5);
    expect(asAsked("number", "7")).toBe(7);
    expect(asAsked("text", 7)).toBe("7");
    expect(asAsked("text", true)).toBe("true");
    expect(asAsked("datetime", "2026-11-02T09:30:00.000Z")).toBe(Date.UTC(2026, 10, 2, 9, 30));
    // Nothing written is no value; a text left empty is an empty text.
    expect(asAsked("number", "")).toBeNull();
    expect(asAsked("text", "")).toBe("");
    // An instant is no day without a zone, and a word no number: the call says which field.
    expect(asAsked("date", "2026-11-02T23:30:00.000Z")).toBe("2026-11-02T23:30:00.000Z");
    expect(asAsked("number", "siete")).toBe("siete");
    expect(asAsked("checkbox", "sí")).toBe("sí");
  });

  it("AU-112 · with no «Devolver» in the other one, the rows that came in go on", async () => {
    const o = others(() => ({ kind: "done", run: "r_1", rows: null }));
    const e = await runRows(rowsThen(call()), listed(2), { calls: o.port });
    expect(out(e, rowsThen(call()).id("Llamar"))).toEqual([{ i: 1 }, { i: 2 }]);
  });

  it("AU-112 · «Una vez por fila» calls once per row, each result paired with its row, and 50 at most", async () => {
    const o = others((c) => gives([{ json: { doble: Number(c.fields.json.n) * 2 } }]));
    const a = rowsThen(call({ mode: "perRow", fields: [{ key: "n", value: cite("$json.i") }] }), [
      "Campos",
      "edit",
      { fields: [{ field: "de", value: cite("$('Filas').item.i") }] },
    ]);
    const e = await runRows(a, listed(3), { calls: o.port });
    expect(out(e, a.id("Campos"))).toEqual([
      { doble: 2, de: 1 },
      { doble: 4, de: 2 },
      { doble: 6, de: 3 },
    ]);
    const many = await runRows(a, listed(CALL_LIMITS.calls + 1), { calls: o.port });
    expect(many.error?.failure?.code).toBe("call.many");
    expect(o.calls).toHaveLength(3);
  });

  it("AU-112 AU-17 · what the other one takes is not of this one's «Tiempo», also after a wait; ten minutes in all stop it", async () => {
    const perRow = rowsThen(call({ mode: "perRow" }), ["Tras", "limit", { count: 50 }]);
    const taking = (ms: number, answer: (i: number) => CallAnswer = () => gives([])) => {
      const time = clock();
      const o = others((_c, i) => answer(i));
      const { call: ask } = o.port;
      o.port.call = async (c) => {
        await time.sleep(ms);
        return ask(c);
      };
      return { ...o, time };
    };
    // Its own limit is a minute, and each of the others takes fifty seconds.
    const slow = taking(50_000);
    const e = await runRows(perRow, listed(3), { calls: slow.port, clock: slow.time });
    expect(e.error).toBeUndefined();
    expect(e).toMatchObject({ state: "done", ms: 150_000 });
    // What it took before a wait is not its own after it either.
    const waits = taking(100_000, () => ({ kind: "waiting", run: "r_1", until: 1 }));
    const held = await runRows(perRow, listed(1), {
      calls: waits.port,
      clock: waits.time,
      people: people(),
    });
    expect(held.state).toBe("waiting");
    const after = await again(perRow, structuredClone(held), { calls: waits.port });
    expect(after.error).toBeUndefined();
    expect(after.state).toBe("done");
    // The lane is not held for ever: with the others' time too, the ceiling.
    const long = taking(200_000);
    const over = await runRows(perRow, listed(9), { calls: long.port, clock: long.time });
    expect(over.state).toBe("failed");
    expect(over.error?.failure).toMatchObject({ code: "run.limit", detail: { max: 600_000 } });
    expect(long.calls).toHaveLength(3);
    // So each is told what is left of it, and one that was called stops there, whatever its own «Tiempo».
    expect(long.calls.map((c) => c.left)).toEqual([600_000, 400_000, 200_000]);
    const inside = taking(20_000);
    const cut = await runRows(perRow, listed(9), {
      calls: inside.port,
      clock: inside.time,
      mostMs: 30_000,
    });
    expect(cut.error?.failure).toMatchObject({ code: "run.limit", detail: { limit: "ms" } });
    expect(inside.calls.map((c) => c.left)).toEqual([30_000, 10_000]);
  });

  it("AU-112 · a call that fails fails its step, and «Si falla» decides as for any other", async () => {
    const o = others((_c, i) => {
      if (i === 2) throw callFault("call.failed");
      return gives([{ json: { i } }]);
    });
    const a = rowsThen([
      "Llamar",
      CALL_TYPE,
      { automation: OTHER, mode: "perRow" },
      { onError: "continue" },
    ]);
    const e = await runRows(a, listed(3), { calls: o.port });
    expect(e.state).toBe("done");
    expect(out(e, a.id("Llamar"))).toEqual([{ i: 1 }, { i: 3 }]);
    expect(e.steps[a.id("Llamar")]?.error?.failure?.code).toBe("call.failed");
    const stop = await runRows(rowsThen(call({ mode: "perRow" })), listed(3), {
      calls: others(() => {
        throw callFault("call.off");
      }).port,
    });
    expect(stop.state).toBe("failed");
    expect(stop.error?.failure).toMatchObject({ code: "call.off", param: "automation" });
  });

  it("AU-112 AU-203 · one that waits leaves this run waiting, and it goes on from that row without calling again", async () => {
    const o = others(
      (_c, i) =>
        i === 2
          ? { kind: "waiting", run: "r_2", until: 9_999_999_999_999 }
          : { kind: "done", run: `r_${i}`, rows: [{ json: { i }, label: OWN, path: null }] },
      () => ({ kind: "done", run: "r_2", rows: [{ json: { i: 2 }, label: OWN, path: null }] }),
    );
    const a = rowsThen(call({ mode: "perRow" }), ["Después", "limit", { count: 10 }]);
    const over = { calls: o.port, people: people() };
    const e = await runRows(a, listed(3), over);
    expect(e.state).toBe("waiting");
    expect(e.waits?.until).toBe(9_999_999_999_999);
    expect(e.steps[a.id("Llamar")]?.called?.pending).toMatchObject({ run: "r_2", unit: 1 });
    expect(e.steps[a.id("Después")]?.state).toBe("queued");
    const after = await again(a, e, over);
    expect(after.state).toBe("done");
    expect(o.asked).toEqual(["r_2"]);
    expect(o.calls).toHaveLength(3);
    expect(out(after, a.id("Después"))).toEqual([{ i: 1 }, { i: 2 }, { i: 3 }]);
    expect(after.steps[a.id("Llamar")]?.called).toEqual({
      automation: OTHER,
      times: 3,
      runs: ["r_1", "r_2", "r_3"],
    });
  });

  it("AU-112 · what a run gives back is what reached its «Devolver» steps, and null when it has none", async () => {
    const a = rowsThen(["Devolver", RETURN_TYPE, {}]);
    const e = await runRows(a, listed(2, { path: OUTSIDE }), {});
    expect(returnedRows(a.automation, e)?.map((r) => [r.json, r.path?.integrity])).toEqual([
      [{ i: 1 }, "external"],
      [{ i: 2 }, "external"],
    ]);
    const b = rowsThen(["Orden", "limit", { count: 1 }]);
    expect(returnedRows(b.automation, await runRows(b, listed(2), {}))).toBeNull();
  });

  const codes = (a: Automation, shape: CalledShape | undefined) =>
    validate(a, {
      collection: () => undefined,
      calls: (id) => (id === OTHER ? shape : undefined),
    }) as Problem[];
  it("AU-112 · one that does not let others call it, that closes a circle or goes too deep cannot be published", () => {
    const a = rowsThen(call()).automation;
    const said = (over: Partial<CalledShape>) => codes(a, { ...SHAPE, ...over }).map((p) => p.code);
    expect(said({})).toEqual([]);
    expect(said({ published: false })).toEqual(["automation.unknown"]);
    expect(said({ open: false })).toEqual(["automation.closed"]);
    expect(said({ chain: "cycle" })).toEqual(["automation.cycle"]);
    expect(said({ chain: "deep" })).toEqual(["automation.deep"]);
    expect(codes(a, undefined).map((p) => p.code)).toEqual(["automation.unknown"]);
    const fields = [
      { key: "nada", value: "x" },
      { key: "n", value: "texto" },
      { key: "texto", value: "bien" },
    ];
    expect(codes(rowsThen(call({ fields })).automation, SHAPE)).toMatchObject([
      { code: "automation.field", param: "fields.0.value", detail: { field: "nada" } },
      { code: "automation.field", param: "fields.1.value", detail: { field: "n" } },
    ]);
    // What the other one became since does not stop the one that calls it before it reaches that step.
    for (const p of codes(a, { ...SHAPE, open: false })) expect(stopsRun(p)).toBe(false);
    // Which one is a literal, never an expression, so what calls what is known without running (AU-26).
    expect(
      codes(rowsThen(call({ automation: cite("$('Filas').first().i") })).automation, SHAPE),
    ).toMatchObject([{ code: "param.shape", param: "automation" }]);
    // Without a way to the others it is no step at all.
    expect(validate(a, { collection: () => undefined }).map((p) => p.code)).toEqual([
      "step.unknownType",
    ]);
  });

  it("AU-112 · D-84 · three deep at most, whoever is above and below, and never back to one of the chain", () => {
    const calls = new Map([
      ["a", ["b"]],
      ["b", ["c"]],
      ["d", ["a"]],
      ["x", []],
    ]);
    expect(chainOf("x", "b", calls)).toBeNull(); // x → b → c
    expect(chainOf("x", "a", calls)).toBe("deep"); // x → a → b → c
    expect(chainOf("c", "x", calls)).toBe("deep"); // d → a → b → c → x
    expect(chainOf("c", "a", calls)).toBe("cycle");
    expect(chainOf("a", "a", calls)).toBe("cycle");
    // What the one that changes had published does not count: it is what changes.
    expect(
      chainOf(
        "b",
        "x",
        new Map([
          ["b", ["a"]],
          ["a", []],
        ]),
      ),
    ).toBeNull();
  });
});

const H = 3_600_000;
describe("«Esperar» (AU-119)", () => {
  const start = Date.UTC(2026, 10, 2, 9, 30);
  const wait = (params: Record<string, unknown>) =>
    rowsThen(["Esperar", WAIT_TYPE, params], ["Después", "limit", { count: 10 }]);

  it("AU-119 · waits a time, keeps its rows, and goes on where it was", async () => {
    const a = wait({ how: "for", amount: 2, unit: "hours" });
    const c: FakeClock = clock(start);
    const over = { people: people(), clock: c };
    const e = await runRows(a, listed(2), over);
    expect(e.state).toBe("waiting");
    expect(e.waits?.until).toBe(start + 2 * H);
    // Looked at before its time, it goes on waiting for the same hour.
    await c.sleep(H);
    const early = await again(a, e, over);
    expect(early.waits?.until).toBe(start + 2 * H);
    await c.sleep(H);
    const after = await again(a, early, over);
    expect(after.state).toBe("done");
    expect(out(after, a.id("Después"))).toEqual([{ i: 1 }, { i: 2 }]);
    // It started once, however often it was looked at.
    expect(early.waits?.counts.ran).toBe(e.waits?.counts.ran);
  });

  it("AU-119 · until an hour is the next time it is, or that of its day; one past waits for nothing", async () => {
    const until = async (params: Record<string, unknown>) =>
      (
        await runRows(wait({ how: "until", ...params }), listed(1), {
          people: people(),
          clock: clock(start),
        })
      ).waits?.until;
    expect(await until({ at: "18:00" })).toBe(Date.UTC(2026, 10, 2, 18));
    expect(await until({ at: "08:00" })).toBe(Date.UTC(2026, 10, 3, 8));
    expect(await until({ at: "08:00", day: "2026-11-20" })).toBe(Date.UTC(2026, 10, 20, 8));
    expect(await until({ at: "08:00", day: "2026-11-01" })).toBeUndefined();
  });

  it("AU-119 · a day that does not exist fails its step: it is not the one some days later", async () => {
    const e = await runRows(wait({ how: "until", at: "08:00", day: "2026-11-31" }), listed(1), {
      people: people(),
      clock: clock(start),
    });
    expect(e.state).toBe("failed");
    expect(e.error?.failure).toMatchObject({ code: "wait.value", param: "day" });
  });

  it("AU-119 · thirty days at most: written, it is not published; calculated, its step fails", async () => {
    const said = (amount: number, unit: string) =>
      validate(wait({ amount, unit }).automation, { collection: () => undefined }).map(
        (p) => p.code,
      );
    expect(said(30, "days")).toEqual([]);
    expect(said(31, "days")).toEqual(["param.value"]);
    expect(said(0, "hours")).toEqual(["param.value"]);
    const far = await runRows(wait({ how: "until", at: "08:00", day: "2027-01-01" }), listed(1), {
      people: people(),
      clock: clock(start),
    });
    expect(far.error?.failure).toMatchObject({ code: "wait.long", detail: { max: 30 } });
  });

  it("AU-119 · in «Probar» it does not wait and says until when it would", async () => {
    const a = wait({ how: "for", amount: 1, unit: "days" });
    const e = await runRows(a, listed(1), { clock: clock(start) }, true);
    expect(e.state).toBe("done");
    expect(e.steps[a.id("Esperar")]?.wait).toEqual({ until: start + 24 * H });
  });

  it("AU-119 AU-203 · twenty runs of one wait at once, as for a question", async () => {
    const e = await runRows(wait({}), listed(1), { people: people([], 20), clock: clock(start) });
    expect(e.error?.people?.code).toBe("ask.waiting");
  });
});

describe("«Por tandas» (AU-119)", () => {
  const batch = (size: number, ...steps: Step[]) =>
    rowsThen(["Tandas", BATCH_TYPE, { size }], ...steps);

  it("AU-119 · what hangs from it runs once per group, one after another, each citing its own", async () => {
    const seen: { ids: Cell; first: Cell }[] = [];
    const o = others((c) => {
      seen.push({ ids: c.fields.json.texto ?? null, first: c.fields.json.n ?? null });
      return gives([{ json: { grupo: seen.length } }]);
    });
    const a = batch(
      2,
      ["Junta", "join", {}],
      call({
        fields: [
          { key: "texto", value: cite("$('Junta').first().i") },
          { key: "n", value: cite("$('Tandas').first().i") },
        ],
      }),
    );
    const ended: string[] = [];
    const e = await runRows(a, listed(5), {
      calls: o.port,
      onStep: (step, _r, phase) => phase === "ended" && void ended.push(step),
    });
    expect(e.error).toBeUndefined();
    expect(seen).toEqual([
      { ids: [1, 2], first: 1 },
      { ids: [3, 4], first: 3 },
      { ids: [5], first: 5 },
    ]);
    // Its record and those of the steps inside say all the groups together, and each is told once.
    expect(e.steps[a.id("Tandas")]?.batch).toEqual({ size: 2, groups: 3 });
    expect(e.steps[a.id("Tandas")]?.out.main).toHaveLength(5);
    expect(out(e, a.id("Llamar"))).toEqual([{ grupo: 1 }, { grupo: 2 }, { grupo: 3 }]);
    expect(e.steps[a.id("Llamar")]?.called?.times).toBe(3);
    expect(e.steps[a.id("Junta")]?.in.main).toBe(5);
    expect(ended.filter((s) => s === a.id("Junta"))).toHaveLength(1);
  });

  it("AU-119 · rows another arrow brings from outside go through once, with the first group; an input fed only from outside has them in each", async () => {
    const s = sketch(304)
      .step("Inicio", "manual", {} as never)
      .step("Filas", "limit", { count: 5000 } as never)
      .step("Tandas", BATCH_TYPE, { size: 1 } as never)
      .step("Junto", "limit", { count: 50 } as never)
      .step("Pares", "combine", { by: "position", keep: "both" } as never)
      .arrow("Inicio", "Filas")
      .arrow("Filas", "Tandas")
      .arrow("Tandas", "Junto")
      .arrow("Filas", "Junto")
      .arrow("Tandas", "Pares", undefined, "a")
      .arrow("Filas", "Pares", undefined, "b");
    const a = { automation: s.build(), id: (name: string) => s.id(name) };
    const e = await runRows(a, listed(3), {});
    expect(e.error).toBeUndefined();
    expect(e.steps[a.id("Tandas")]?.batch).toEqual({ size: 1, groups: 3 });
    expect(out(e, a.id("Junto")).map((r) => r.i)).toHaveLength(6);
    expect(e.steps[a.id("Pares")]?.in).toMatchObject({ a: 3, b: 9 });
  });

  it("AU-119 AU-14 · a step outside with «Seguir sin filas» does not start one inside again in a group that brings it nothing", async () => {
    const o = others(() => gives([]));
    const s = sketch(305)
      .step("Inicio", "manual", {} as never)
      .step("Filas", "limit", { count: 5000 } as never, { continueEmpty: true })
      .step("Tandas", BATCH_TYPE, { size: 1 } as never)
      .step("Primera", "filter", {
        where: [{ field: "i", op: "lt", value: 2 }],
      } as never)
      .step("Llamar", CALL_TYPE, { automation: OTHER } as never)
      .arrow("Inicio", "Filas")
      .arrow("Filas", "Tandas")
      .arrow("Tandas", "Primera")
      .arrow("Primera", "Llamar")
      .arrow("Filas", "Llamar");
    const a = { automation: s.build(), id: (name: string) => s.id(name) };
    const e = await runRows(a, listed(3), { calls: o.port });
    expect(e.error).toBeUndefined();
    expect(out(e, a.id("Primera"))).toEqual([{ i: 1 }]);
    expect(o.calls).toHaveLength(1);
  });

  it("AU-119 · a group that fails stops the ones after it, and the run says in which step", async () => {
    const o = others((_c, i) => {
      if (i === 2) throw callFault("call.failed");
      return gives([{ json: { i } }]);
    });
    const a = batch(1, call(), ["Después", "limit", { count: 5 }]);
    const e = await runRows(a, listed(4), { calls: o.port });
    expect(o.calls).toHaveLength(2);
    expect(e.error).toMatchObject({ step: a.id("Llamar"), failure: { code: "call.failed" } });
    expect(e.steps[a.id("Llamar")]?.state).toBe("failed");
    expect(out(e, a.id("Después"))).toEqual([{ i: 1 }]);
  });

  it("AU-119 AU-201 · «Avisar» inside tells five times and once more for the rest, over all its groups", async () => {
    const notices: Notice[] = [];
    const a = batch(1, ["Avisar", "notify", { text: "Hola", via: ["notification"] }]);
    const e = await runRows(a, listed(8), { people: people(notices) });
    expect(e.state).toBe("done");
    expect(notices.map((n) => n.more)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      3,
    ]);
    expect(e.steps[a.id("Avisar")]?.notices?.notices).toHaveLength(6);
  });

  it("AU-119 · one inside another makes groups of each group, and each start counts for the run's steps (AU-17)", async () => {
    const o = others(() => gives([{ json: {} }]));
    const a = batch(4, ["Menores", BATCH_TYPE, { size: 3 }], call());
    const e = await runRows(a, listed(8), { calls: o.port });
    expect(o.calls).toHaveLength(4); // 3 and 1, twice
    expect(e.steps[a.id("Menores")]?.batch).toEqual({ size: 3, groups: 4 });
    const long = batch(1, ["Uno", "limit", { count: 1 }]);
    const stopped = await runRows(long, listed(300), {});
    expect(stopped.error?.failure).toMatchObject({ code: "run.limit", detail: { limit: "steps" } });
  });

  it("AU-119 AU-07 · its steps run after everything that does not hang from it, whatever their ids", () => {
    const s = sketch(302)
      .step("Inicio", "manual", {} as never)
      .step("Tandas", BATCH_TYPE, { size: 2 } as never)
      .step("Dentro", "limit", { count: 1 } as never)
      .step("Fuera", "limit", { count: 1 } as never)
      .step("Otra", "limit", { count: 1 } as never)
      .arrow("Inicio", "Tandas")
      .arrow("Tandas", "Dentro")
      .arrow("Inicio", "Fuera")
      .arrow("Fuera", "Otra")
      .arrow("Otra", "Dentro");
    const order = executionOrder(s.build(), s.id("Inicio"));
    expect(order.slice(-2)).toEqual([s.id("Tandas"), s.id("Dentro")]);
    expect(new Set(order).size).toBe(5);
  });

  it("AU-119 · nothing that waits goes inside, nor a step of two that are not one in the other", () => {
    const said = (a: Automation, waits = false) =>
      validate(a, {
        collection: () => undefined,
        people: true,
        calls: () => ({ ...SHAPE, waits }),
      }).map((p) => p.code);
    expect(said(batch(2, ["Esperar", WAIT_TYPE, {}]).automation)).toEqual(["batch.waits"]);
    expect(said(batch(2, call()).automation)).toEqual([]);
    expect(said(batch(2, call()).automation, true)).toEqual(["batch.waits"]);
    expect(said(batch(0).automation)).toEqual(["param.value"]);
    const s = sketch(303).step("Inicio", "manual", {} as never);
    for (const n of ["Una", "Otra"]) s.step(n, BATCH_TYPE, { size: 2 } as never).arrow("Inicio", n);
    s.step("Junto", "limit", { count: 1 } as never)
      .arrow("Una", "Junto")
      .arrow("Otra", "Junto");
    expect(said(s.build())).toEqual(["batch.mixed"]);
  });

  it("AU-119 · one that comes to wait inside a group since it was published fails its step, and nothing waits", async () => {
    const o = others(() => ({ kind: "waiting", run: "r_1", until: 1 }));
    const a = batch(1, call());
    const e = await runRows(a, listed(2), { calls: o.port, people: people() });
    expect(e.state).toBe("failed");
    expect(e.error?.failure?.code).toBe("batch.waits");
    // The same with so few rows that there is one group.
    const one = await runRows(batch(5, call()), listed(2), { calls: o.port, people: people() });
    expect(one.state).toBe("failed");
    expect(one.error?.failure?.code).toBe("batch.waits");
  });

  it("AU-119 AU-112 · one that may wait now is not called inside a group: it would do its first part before failing", async () => {
    const o = others(() => gives([]), undefined, { ...SHAPE, waits: true });
    const e = await runRows(batch(1, call()), listed(2), { calls: o.port, people: people() });
    expect(e.state).toBe("failed");
    expect(e.error?.failure?.code).toBe("batch.waits");
    expect(o.calls).toEqual([]);
    // Outside a group it is called, as ever.
    const out = await runRows(rowsThen(call()), listed(2), { calls: o.port, people: people() });
    expect(out.state).toBe("done");
    expect(o.calls).toHaveLength(1);
  });

  it("AU-119 · a size it cannot work with fails saying the most there can be: past it, nothing and part of a row", async () => {
    for (const size of [1001, 0, 2.5]) {
      const a = batch(1);
      const step = a.automation.steps.find((s) => s.id === a.id("Tandas"));
      if (step) step.params = { size: cite("$('Filas').first().size") };
      const e = await runRows(a, listed(2, { json: { size } }), {});
      expect(e.error?.failure, String(size)).toMatchObject({
        code: "batch.size",
        detail: { max: 1000 },
      });
    }
  });

  it("AU-119 AU-91 · «Probar paso» of one inside runs the groups again, and never takes them as one", async () => {
    const o = others(() => gives([{ json: {} }]));
    const a = batch(2, ["Uno", "limit", { count: 5 }], call());
    const prints = stepPrints(a.automation, {}, (t) => t);
    const pinned = {
      [a.id("Filas")]: {
        state: "done" as const,
        in: {},
        out: { main: listed(5) },
        ms: 0,
        retries: 0,
        failed: 0,
        asked: 0,
      },
    };
    const input = {
      automation: a.automation,
      trigger: a.id("Inicio"),
      fields: { json: {}, label: OWN },
      prints,
      pinned,
    };
    const whole = await runTest(input, deps({ calls: o.port }));
    expect(o.calls).toHaveLength(3);
    const kept = Object.fromEntries(
      Object.entries(whole.steps).map(([id, record]) => [
        id,
        { print: prints[id] as string, record, at: 0 },
      ]),
    );
    const one = await runTest({ ...input, kept, step: a.id("Llamar") }, deps({ calls: o.port }));
    expect(o.calls).toHaveLength(6);
    expect(one.ran).toEqual(expect.arrayContaining([a.id("Tandas"), a.id("Uno")]));
  });
});

describe("«Falla una automatización» (AU-118)", () => {
  const a = () => {
    const s = sketch(304)
      .step("Fallo", FAILURE_TYPE, {} as never)
      .step("Campos", "edit", {
        fields: [{ field: "dice", value: cite("$json.reason") }],
      } as never)
      .arrow("Fallo", "Campos");
    return { automation: s.build(), id: (n: string) => s.id(n) };
  };
  it("AU-118 · gives which failed, in which step, why, when and its run, in one row", async () => {
    const x = a();
    const json = {
      [FAILURE_ROW.automation]: OTHER,
      [FAILURE_ROW.name]: "Compras",
      [FAILURE_ROW.step]: "Guardar",
      [FAILURE_ROW.reason]: "el paso falló",
      [FAILURE_ROW.date]: 5,
      [FAILURE_ROW.run]: "r_1",
    };
    const e = await run(
      {
        automation: x.automation,
        trigger: x.id("Fallo"),
        fields: { json, label: OWN },
        test: false,
        startedBy: "failure",
      },
      deps(),
    );
    expect(out(e, x.id("Campos"))).toEqual([{ ...json, dice: "el paso falló" }]);
  });
  it("AU-118 · «Unas» lists each once, never itself, and each is one of his", () => {
    const said = (list: string[]) => {
      const x = a().automation;
      (x.steps.find((s) => s.type === FAILURE_TYPE) as { params: object }).params = {
        which: "some",
        automations: list.map((automation) => ({ automation })),
      };
      return validate(x, {
        collection: () => undefined,
        calls: (id) => (id === OTHER || id === x.id ? { ...SHAPE, open: false } : undefined),
      }).map((p) => p.code);
    };
    const own = a().automation.id;
    expect(said([OTHER])).toEqual([]);
    expect(said([])).toEqual(["param.value"]);
    expect(said([OTHER, OTHER])).toEqual(["param.value"]);
    expect(said([own])).toEqual(["param.value"]);
    expect(said(["e_no"])).toEqual(["automation.unknown"]);
  });
});

it("AU-112 · something that may leave a run waiting is known from its document and from the ones it calls", () => {
  const no = () => false;
  expect(mayWait(rowsThen(call()).automation, no)).toBe(false);
  expect(mayWait(rowsThen(call()).automation, () => true)).toBe(true);
  expect(mayWait(rowsThen(["Esperar", WAIT_TYPE, {}]).automation, no)).toBe(true);
  expect(mayWait(rowsThen(["Esperar", WAIT_TYPE, {}, { off: true }]).automation, no)).toBe(false);
});
