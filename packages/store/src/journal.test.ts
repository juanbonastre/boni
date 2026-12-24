import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cpu, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { CALLS_BY_STEP } from "./journal.ts";
import { MIGRATIONS } from "./migrations.ts";
import { openUserStore } from "./store.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

const DAY = 86_400_000;

describe("the journal's model calls by when (task 43)", () => {
  it("reads the last days' calls and the spending from the index, never the rows with their texts", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-journal-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, "user.db");
    const store = openUserStore(path);
    cleanups.push(() => store.close());
    // Invented calls shaped like his: 400 of them over 40 days, each carrying a 40 KB prompt and answer.
    const big = "x".repeat(40_000);
    const start = Date.UTC(2026, 9, 1);
    store.batch(() => {
      for (let i = 0; i < 400; i++)
        store.journal.modelCall({
          run: `r${i % 50}`,
          role: i % 3 ? "reader" : "planner",
          provider: "fake",
          model: i % 2 ? "m-uno" : "m-dos",
          promptHash: "h",
          request: { text: big },
          response: { text: big },
          usage: { input: 1000, output: 100, cost: 0.01 },
          at: start + (i % 40) * DAY + i,
        });
    });
    const from = start + 10 * DAY;
    const to = start + 41 * DAY;
    const t0 = cpu();
    const calls = store.journal.modelCallsIn(from, to);
    const spend = store.journal.spending(from, to);
    const ms = cpu() - t0;
    console.log(`400 calls of 80 KB each: the last 30 days read and summed in ${ms.toFixed(1)} ms`);
    expect(calls).toHaveLength(300);
    expect(calls[0]).toMatchObject({
      role: "reader",
      model: "m-dos",
      input: 1000,
      output: 100,
      cost: 0.01,
    });
    expect(spend.reduce((n, r) => n + r.calls, 0)).toBe(300);
    under(ms, 200, "cpu", "it");
    store.close();
    cleanups.pop();
    // The plan: both queries served by the covering index (the rows, with their texts, are never read).
    const db = new DatabaseSync(path);
    try {
      expect(
        (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
      ).toBeGreaterThanOrEqual(13);
      const plan = (sql: string) =>
        (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[])
          .map((r) => r.detail)
          .join("; ");
      expect(
        plan(
          `SELECT rowid AS n, run, role, provider, model, at, coalesce(json_extract(usage, '$.input'), 0) AS input
           FROM model_calls WHERE at >= ? AND at < ? ORDER BY at, rowid`,
        ),
      ).toContain("COVERING INDEX model_calls_at");
      expect(
        plan(
          `SELECT role, provider, model, count(*) AS calls, coalesce(sum(json_extract(usage, '$.cost')), 0) AS cost
           FROM model_calls WHERE at >= ? AND at < ? GROUP BY role, provider, model`,
        ),
      ).toContain("COVERING INDEX model_calls_at");
    } finally {
      db.close();
    }
    // An existing store opens again and keeps its calls (the migration ran once).
    const again = openUserStore(path);
    cleanups.push(() => again.close());
    expect(again.journal.modelCallsIn(from, to)).toHaveLength(300);
  });
});

describe("a flow's steps: their model calls (task 90)", () => {
  it("counts each step's calls and cost in a period, its tries and other flows apart, from an index (A-15)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-journal-"));
    const path = join(dir, "user.db");
    const store = openUserStore(path);
    cleanups.push(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const j = store.journal;
    const start = Date.UTC(2026, 9, 1);
    // A model's texts as big as a mail's reading: the rows that hold them must not be read to count.
    const big = "x".repeat(20_000);
    const run = (id: string, flow: string, origin: string, at: number) =>
      j.startRun({ id, turn: null, origin, device: null, started: at, flow, flowVersion: 1 });
    const call = (r: string, step: string | null, cost: number, at: number) =>
      j.modelCall({
        run: r,
        role: step ? "reader" : "planner",
        provider: "anthropic",
        model: "claude-haiku-4-5",
        promptHash: "h",
        request: { text: big },
        response: { text: big },
        usage: { input: 1000, output: 100, cost },
        at,
        step,
      });
    store.batch(() => {
      for (let i = 0; i < 30; i++) {
        const at = start + i * DAY;
        run(`m${i}`, "leer-correo", "background", at);
        call(`m${i}`, "r", 0.002, at + 10);
        if (i % 3 === 0) call(`m${i}`, "n0_tasks_f", 0.001, at + 20);
      }
      // A try of the editor, another flow, a planner's call and one before the period: none counts.
      run("t1", "leer-correo", "test", start + DAY);
      call("t1", "r", 0.5, start + DAY + 10);
      run("o1", "otro", "background", start + DAY);
      call("o1", "r", 0.5, start + DAY + 10);
      run("p1", "leer-correo", "background", start + 2 * DAY);
      call("p1", null, 0.5, start + 2 * DAY + 10);
      run("old", "leer-correo", "background", start - DAY);
      call("old", "r", 0.5, start - DAY + 10);
    });
    const got = j
      .callsByStep("leer-correo", start, start + 30 * DAY)
      .sort((a, b) => a.step.localeCompare(b.step));
    expect(got.map((x) => ({ ...x, cost: Math.round(x.cost * 1000) / 1000 }))).toEqual([
      { step: "n0_tasks_f", calls: 10, cost: 0.01 },
      { step: "r", calls: 30, cost: 0.06 },
    ]);
    // Served by the index that covers what it sums: the rows with the texts are never read.
    const db = new DatabaseSync(path);
    try {
      // The method's own statement, not a copy of it.
      const plan = (
        db.prepare(`EXPLAIN QUERY PLAN ${CALLS_BY_STEP}`).all("leer-correo", 0, 1) as {
          detail: string;
        }[]
      )
        .map((r) => r.detail)
        .join("; ");
      expect(plan).toContain("COVERING INDEX model_calls_step");
      expect(plan).toContain("runs_flow");
    } finally {
      db.close();
    }
  });
});

describe("a call another model answered (A-54, task 133)", () => {
  it("keeps the one chosen and why beside the call, none in an ordinary one, and a store of before gains the column with its calls as they were", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-journal-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, "user.db");
    const call = (store: ReturnType<typeof openUserStore>, instead?: { of: string; why: string }) =>
      store.journal.modelCall({
        run: "r1",
        role: "reader",
        provider: "fake",
        model: "m-dos",
        ...(instead ? { instead } : {}),
        promptHash: "h",
        request: {},
        response: {},
        usage: null,
        at: Date.UTC(2026, 11, 1),
      });
    const before = openUserStore(path);
    const old = call(before);
    before.close();
    // As it was before the column: without it, and behind its migration (the ones after it may run again).
    const db = new DatabaseSync(path);
    const before133 = MIGRATIONS.findIndex((m) => String(m).includes("model_calls_instead"));
    db.exec(
      `DROP INDEX model_calls_instead; ALTER TABLE model_calls DROP COLUMN instead; PRAGMA user_version = ${before133}`,
    );
    db.close();
    const store = openUserStore(path);
    cleanups.push(() => store.close());
    const other = { of: "m-uno", why: "no-credit" };
    const now = call(store, other);
    expect(store.journal.modelCallById(now)).toMatchObject({ model: "m-dos", instead: other });
    expect(store.journal.modelCallById(old)).not.toHaveProperty("instead");
    expect(store.journal.modelCalls("r1").map((c) => c.instead)).toEqual([undefined, other]);
    // Which ones stood in, each once, for whoever shows the run.
    call(store, other);
    expect(store.journal.standIns("r1")).toEqual([{ model: "m-dos", ...other }]);
    expect(store.journal.standIns("r2")).toEqual([]);
  });
});

describe("flows (docs/flujos.md, F1)", () => {
  it("keeps a flow as versions, the latest being the flow; a run says which it executed", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-journal-"));
    const store = openUserStore(join(dir, "user.db"));
    cleanups.push(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const j = store.journal;
    const plan = { version: 1, steps: [{ id: "m", op: "call", tool: "entities.get", args: {} }] };
    const first = j.saveFlow({
      id: "leer-correo",
      name: "Leer correo",
      trigger: { created: "correo" },
      inputs: [{ id: "mail", what: "record" }],
      plan,
      layout: null,
      by: "preset",
      enabled: true,
      created: 1000,
    });
    expect(first).toMatchObject({ version: 1, hash: expect.any(String) });
    expect(j.flows().map((f) => [f.id, f.version])).toEqual([["leer-correo", 1]]);
    // The same plan again is still the same hash; a changed one is a new version, and the flow is the latest.
    const again = j.saveFlow({
      ...first,
      plan: { ...plan, steps: [...plan.steps, { id: "r", op: "read" }] },
    });
    expect(again.version).toBe(2);
    expect(again.hash).not.toBe(first.hash);
    expect(j.flow("leer-correo")?.version).toBe(2);
    expect(j.flow("leer-correo", 1)?.plan).toEqual(plan);
    expect(j.flowVersions("leer-correo").map((f) => f.version)).toEqual([2, 1]);
    expect(j.flow("nadie")).toBeNull();
    j.setFlowEnabled("leer-correo", false);
    expect(j.flow("leer-correo")?.enabled).toBe(false);
    expect(j.flow("leer-correo", 1)?.enabled).toBe(true);
    // Runs of the flow, and their steps counted per step.
    j.startRun({
      id: "run-1",
      turn: null,
      origin: "background",
      device: null,
      started: 2000,
      flow: "leer-correo",
      flowVersion: 2,
      input: "e_mail1",
    });
    j.startRun({
      id: "run-2",
      turn: null,
      origin: "background",
      device: null,
      started: 3000,
      flow: "leer-correo",
      flowVersion: 2,
      input: "e_mail2",
    });
    j.startRun({ id: "run-3", turn: null, origin: "background", device: null, started: 3500 });
    expect(j.run("run-1")).toMatchObject({ flow: "leer-correo", flowVersion: 2, input: "e_mail1" });
    expect(j.run("run-3")).toMatchObject({ flow: null, flowVersion: null, input: null });
    expect(j.flowRuns("leer-correo")).toEqual({ runs: 2, last: 3000 });
    expect(j.flowRuns("nadie")).toEqual({ runs: 0, last: null });
    expect(j.runsOfFlow("leer-correo", 10).map((r) => r.id)).toEqual(["run-2", "run-1"]);
    expect(j.runsOfFlow("leer-correo", 1).map((r) => r.id)).toEqual(["run-2"]);
    expect(j.runsOfFlow(null, 10).map((r) => r.id)).toEqual(["run-2", "run-1"]);
    for (const [run, step, decision] of [
      ["run-1", "m", "allow"],
      ["run-1", "r", "allow"],
      ["run-2", "m", "allow"],
      ["run-2", "r", "deny"],
      ["run-3", "m", "allow"],
    ] as const)
      j.step({ run, step, kind: "call", decision, rule: null, detail: null, at: 4000 });
    expect(j.stepCountsOf("leer-correo", 0, 10_000)).toEqual([
      { step: "m", decision: "allow", n: 2 },
      { step: "r", decision: "allow", n: 1 },
      { step: "r", decision: "deny", n: 1 },
    ]);
    expect(j.stepCountsOf("leer-correo", 2500, 10_000)).toEqual([
      { step: "m", decision: "allow", n: 1 },
      { step: "r", decision: "deny", n: 1 },
    ]);
  });

  it("counts the calls of an effect that went through, by run and step: allowed and not refused by its tool, whatever the step is called; none of a «Probar»", () => {
    const store = openUserStore(":memory:");
    cleanups.push(() => store.close());
    const j = store.journal;
    const run = (id: string, started: number, origin = "background") =>
      j.startRun({ id, turn: null, origin, device: null, started, flow: "avisos", flowVersion: 1 });
    // A line as the agent logs it: the tool's effect is in the line itself.
    const line = (r: string, step: string, decision: string, effect: string, more: object = {}) =>
      j.step({
        run: r,
        step,
        kind: "call",
        decision,
        rule: "P1",
        detail: { effect, ...more },
        at: 1,
      });
    const error = (r: string, step: string, code: string) =>
      j.step({
        run: r,
        step,
        kind: "error",
        decision: "stopped",
        rule: null,
        detail: { code },
        at: 1,
      });
    // A step named after nothing: a read, then a notice.
    run("a", 1000);
    line("a", "s1", "allow", "read");
    line("a", "s2", "allow", "notify");
    // The same name for the notice in another run, three times (a loop): the tool refused the last one.
    run("b", 2000);
    line("b", "s1", "allow", "notify");
    line("b", "s1", "allow", "notify");
    line("b", "s1", "allow", "notify");
    error("b", "s1", "tool-bad-argument");
    // Stopped after its notice left (too much read), or at another step: the notice went through.
    run("c", 3000);
    line("c", "x", "allow", "notify");
    error("c", "x", "P12-bytes");
    run("d", 4000);
    line("d", "x", "allow", "notify");
    error("d", "y", "tool-bad-argument");
    // Refused by the policy, skipped, and what a «Probar» would have told: nothing left.
    run("e", 5000);
    line("e", "x", "deny", "notify");
    j.step({
      run: "e",
      step: "z",
      kind: "skip",
      decision: "skip",
      rule: null,
      detail: null,
      at: 1,
    });
    // (Either says it alone: the run is a test, or the line says it was only tried.)
    run("f", 6000, "test");
    line("f", "x", "allow", "notify");
    run("g", 7000);
    line("g", "x", "allow", "notify", { dry: true });
    // A change the user confirmed went through too; one still waiting for him did not.
    run("h", 8000);
    line("h", "w", "confirmed", "write");
    line("h", "w2", "confirm", "write");
    expect(j.callsDone("notify", { from: 0, to: 10_000 })).toEqual([
      { run: "a", step: "s2", n: 1 },
      { run: "b", step: "s1", n: 2 },
      { run: "c", step: "x", n: 1 },
      { run: "d", step: "x", n: 1 },
    ]);
    // The period is when the run started; one run alone by its id.
    expect(j.callsDone("notify", { from: 2000, to: 3000 })).toEqual([
      { run: "b", step: "s1", n: 2 },
    ]);
    expect(j.callsDone("notify", { run: "b" })).toEqual([{ run: "b", step: "s1", n: 2 }]);
    expect(j.callsDone("notify", { run: "f" })).toEqual([]);
    expect(j.callsDone("write", { from: 0, to: 10_000 })).toEqual([{ run: "h", step: "w", n: 1 }]);
  });

  it("keeps one draft per flow beside its versions, read back as written, replaced and dropped (task 80)", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-journal-"));
    const store = openUserStore(join(dir, "user.db"));
    cleanups.push(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const j = store.journal;
    expect(j.flowDraft("resumen")).toBeNull();
    const plan = { version: 1, steps: [{ id: "a", op: "reply" }] };
    j.saveFlowDraft({
      id: "resumen",
      base: 1,
      trigger: { manual: true },
      plan,
      device: "d1",
      updated: 1000,
    });
    expect(j.flowDraft("resumen")).toEqual({
      id: "resumen",
      base: 1,
      trigger: { manual: true },
      plan,
      device: "d1",
      updated: 1000,
    });
    j.saveFlowDraft({
      id: "resumen",
      base: 2,
      trigger: {},
      plan: { steps: [] },
      device: null,
      updated: 2000,
    });
    expect(j.flowDraft("resumen")).toMatchObject({
      base: 2,
      plan: { steps: [] },
      device: null,
      updated: 2000,
    });
    // A draft is no version: the list of flows does not see it.
    expect(j.flows()).toEqual([]);
    j.deleteFlowDraft("resumen");
    expect(j.flowDraft("resumen")).toBeNull();
  });
});

describe("the rows of a kept test of an automation (AU-71, AU-91)", () => {
  // Rows shaped like his after a step that adds fields: an id like the app's and 40 fields of short text.
  const rowOf = (i: number) => ({
    json: Object.fromEntries(
      Array.from({ length: 40 }, (_, f) => [
        `campo_${f}`,
        `un valor de ejemplo ${f} de la fila ${i}`,
      ]),
    ),
    origin: { collection: "gasto", id: `o_01ejemplo${String(i).padStart(14, "0")}`, version: 1 },
  });
  const opened = () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-tests-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, "user.db");
    const store = openUserStore(path);
    cleanups.push(() => store.close());
    return { store, path };
  };
  const keep = (store: ReturnType<typeof openUserStore>, step: string, rows: readonly object[]) =>
    store.journal.keepAutomationTests("a_ejemplo", [
      { step, print: "p", at: 1, record: "{}", rows: { main: rows.map((r) => JSON.stringify(r)) } },
    ]);
  const parses = (read: () => unknown) => {
    let n = 0;
    const real = JSON.parse;
    JSON.parse = ((text: string, ...rest: []) => {
      n++;
      return real(text, ...rest);
    }) as typeof JSON.parse;
    try {
      read();
    } finally {
      JSON.parse = real;
    }
    return n;
  };

  it("each chunk is parsed once and gives the rows as values: a page in one chunk is one parse, not one per row", () => {
    const { store } = opened();
    const rows = Array.from({ length: 120 }, (_, i) => rowOf(i));
    keep(store, "s_1", rows);
    expect(store.journal.automationTestRows("a_ejemplo", "s_1", "main", 0, 1000)).toEqual(rows);
    expect(store.journal.automationTestRows("a_ejemplo", "s_1", "main", 45, 10)).toEqual(
      rows.slice(45, 55),
    );
    expect(parses(() => store.journal.automationTestRows("a_ejemplo", "s_1", "main", 60, 30))).toBe(
      1,
    );
  });

  it("a chunk kept before 2026-11-16, a list of rows each as JSON text, is read as before", () => {
    const { store, path } = opened();
    const rows = Array.from({ length: 3 }, (_, i) => rowOf(i));
    const db = new DatabaseSync(path);
    cleanups.push(() => db.close());
    db.prepare(
      "INSERT INTO automation_test_rows (id, step, output, chunk, rows) VALUES (?, ?, ?, ?, ?)",
    ).run("a_ejemplo", "s_viejo", "main", 0, JSON.stringify(rows.map((r) => JSON.stringify(r))));
    expect(store.journal.automationTestRows("a_ejemplo", "s_viejo", "main", 0, 10)).toEqual(rows);
  });

  it(
    "reading back 3,003 kept rows of 40 fields, as «Probar paso» does for each step it reuses, is timed (A-15)",
    TIMED,
    () => {
      const { store } = opened();
      keep(
        store,
        "s_1",
        Array.from({ length: 3003 }, (_, i) => rowOf(i)),
      );
      store.journal.automationTestRows("a_ejemplo", "s_1", "main", 0, 3003);
      const start = cpu();
      for (let i = 0; i < 5; i++)
        expect(store.journal.automationTestRows("a_ejemplo", "s_1", "main", 0, 3003)).toHaveLength(
          3003,
        );
      // About 15 ms of CPU on the laptop at load 8 (2026-11-16), from about 30 with a second parse of each row.
      under((cpu() - start) / 5, 200, "cpu", "reading back 3,003 kept rows of 40 fields");
    },
  );
});
