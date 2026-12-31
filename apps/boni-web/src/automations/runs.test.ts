// «Ejecuciones» as data and as words (docs/automatizaciones.md AU-99, AU-100, AU-101, AU-18; F14d P2).
import { FAILURE_TYPE, FORMAT } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { wantsWords } from "../components/RunProposalCard.tsx";
import { parseRunProposal } from "../core/agent.ts";
import { translator } from "../i18n.ts";
import { type RunStep, type RunSummary, type RunView, runSummaryOf } from "./client.ts";
import { mergeRuns, runEditor, seenRun, testOfRun, treeLines, treeOrder } from "./runs.ts";
import {
  bad,
  didWords,
  failureWords,
  handTriggers,
  howWords,
  runRefusedWords,
  whenWords,
  whoWords,
} from "./runWords.ts";

const es = translator("es");
const en = translator("en");
const ZONE = "Europe/Madrid";

const doc = {
  format: FORMAT,
  id: "a_01jx8x0t2v4x6z8b0d2f4h6k9p",
  version: 3,
  name: "Avisar de facturas",
  steps: [
    { id: "s_01jguardar", name: "Guardar", type: "create", params: {} },
    { id: "s_01jinicio", name: "Disparado por el usuario", type: "manual", params: {} },
    { id: "s_01jbuscar", name: "Buscar facturas", type: "query", params: {} },
    { id: "s_01jsuelto", name: "Sin conectar", type: "filter", params: {} },
  ],
  arrows: [
    { from: { step: "s_01jinicio", output: "main" }, to: { step: "s_01jbuscar", input: "main" } },
    { from: { step: "s_01jbuscar", output: "main" }, to: { step: "s_01jguardar", input: "main" } },
  ],
  settings: {},
};

const step = (over: Partial<RunStep> = {}): RunStep => ({
  state: "done",
  in: { main: 1 },
  out: { main: 1 },
  ms: 40,
  retries: 0,
  failed: 0,
  asked: 0,
  ...over,
});

const summary = (over: Partial<RunSummary> = {}): RunSummary => ({
  ...runSummaryOf({ id: "r_01", automation: doc.id, at: 1_000, state: "done" }),
  ...over,
});

const view = (over: Partial<RunView> = {}): RunView => ({
  run: summary({ version: 3, started: 1_500 }),
  automation: doc,
  trigger: "s_01jinicio",
  fields: { importe: 12 },
  steps: {
    s_01jinicio: step({ in: {}, out: { main: 1 } }),
    s_01jbuscar: step({
      out: { main: 2_400 },
      reads: [{ collection: "c_facturas", rows: 2_400 }],
      ms: 1_200,
    }),
    s_01jguardar: step({
      in: { main: 2_400 },
      out: { main: 2_400 },
      writes: { saved: 2_400, asked: 0, would: 0 },
    }),
  },
  undoable: true,
  wrote: true,
  published: 3,
  proposal: null,
  canStop: false,
  opens: null,
  mayOpen: false,
  asks: [],
  reply: null,
  ...over,
});

describe("a run's canvas (AU-99)", () => {
  it("AU-99 · a run is the editor's state over the document it ran: each step with its counts, its trigger's fields, the boxes where the editor has them", () => {
    const places = { s_01jinicio: { x: 10, y: 20 }, s_01jotro: { x: 0, y: 0 } };
    const s = runEditor(view(), places);
    expect(s).not.toBeNull();
    if (!s) return;
    expect(s.id).toBe(doc.id);
    expect(s.draft).toBe(doc);
    expect(s.places).toEqual({ s_01jinicio: { x: 10, y: 20 } });
    expect(s.tests.s_01jbuscar).toMatchObject({
      state: "done",
      out: { main: 2_400 },
      at: 1_500,
      stale: false,
    });
    expect(s.tests.s_01jsuelto).toBeUndefined();
    expect(s.tested).toEqual({ s_01jinicio: { importe: 12 } });
    // Nothing of it is owed: the canvas of a run is never sent anywhere.
    expect(s.owed).toEqual({ draft: false, places: [] });
  });
  it("AU-99 · nothing is left of the document: no canvas, the bar alone", () => {
    expect(runEditor(view({ automation: null }), {})).toBeNull();
  });
});

describe("the «Registro» tree (AU-101)", () => {
  it("AU-101 · its steps go in the order they ran, from the trigger, never in the document's", () => {
    expect(treeOrder(doc, view().steps)).toEqual(["s_01jinicio", "s_01jbuscar", "s_01jguardar"]);
    // A test's answer says the order itself.
    expect(treeOrder(doc, view().steps, ["s_01jbuscar", "s_01jinicio"])).toEqual([
      "s_01jbuscar",
      "s_01jinicio",
      "s_01jguardar",
    ]);
  });
  it("AU-101 · each line has the step's rows in and out, its seconds and what it touched; counts only", () => {
    const lines = treeLines(doc, view().steps, { pins: { s_01jinicio: {} } });
    expect(lines.map((l) => [l.name, l.rowsIn, l.rowsOut, l.pinned])).toEqual([
      ["Disparado por el usuario", 0, 1, true],
      ["Buscar facturas", 1, 2_400, false],
      ["Guardar", 2_400, 2_400, false],
    ]);
    expect(lines[1]?.reads).toEqual([{ collection: "c_facturas", rows: 2_400 }]);
    expect(lines[2]?.saved).toBe(2_400);
  });
  it("AU-101 · a step still queued has no line; the editor's tests give the same lines, «would» from what a test would write", () => {
    const steps = { ...view().steps, s_01jguardar: step({ state: "queued" }) };
    expect(treeLines(doc, steps).map((l) => l.step)).toEqual(["s_01jinicio", "s_01jbuscar"]);
    const tested = {
      s_01jinicio: { state: "done" as const, in: {}, out: { main: 1 }, ms: 3, wouldWrite: 7 },
    };
    expect(treeLines(doc, tested)[0]?.would).toBe(7);
  });
  it("AU-101 · a «Código»'s line carries what it read and its «Consola» whole, from a test as from a run; a console line not of its shape is left out", () => {
    const wrote = {
      lines: [
        { level: "log" as const, text: "fila <b>uno</b>", line: 3 },
        { level: "warn" as const, text: "fila dos", line: 3, row: 1 },
      ],
      dropped: 40,
    };
    const tested = {
      s_01jinicio: { state: "done" as const, in: {}, out: { main: 1 }, ms: 3 },
      s_01jbuscar: {
        state: "done" as const,
        in: { main: 1 },
        out: { main: 2 },
        ms: 30,
        reads: [{ collection: "c_facturas", rows: 12 }],
        console: { lines: [...wrote.lines, { text: 7 }], dropped: 40 },
      },
    };
    const [, code] = treeLines(doc, tested);
    expect(code?.reads).toEqual([{ collection: "c_facturas", rows: 12 }]);
    expect(code?.console).toEqual(wrote);
    const ran = treeLines(doc, { ...view().steps, s_01jbuscar: step({ console: wrote }) });
    expect(ran.find((l) => l.step === "s_01jbuscar")?.console).toEqual(wrote);
    expect(ran[0]?.console).toEqual({ lines: [], dropped: 0 });
  });
});

describe("the list as its first page is asked again", () => {
  const runs = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => summary({ id: `r_${from - i}`, at: from - i }));
  it("AU-99 · the newest page replaces the runs it brings again, and the older pages loaded stay", () => {
    const loaded = runs(100, 100);
    const first = [summary({ id: "r_101", at: 101 }), ...runs(100, 49)];
    const merged = mergeRuns(first, loaded);
    expect(merged.length).toBe(101);
    expect(merged[0]?.id).toBe("r_101");
    expect(new Set(merged.map((r) => r.id)).size).toBe(merged.length);
    expect(mergeRuns([], loaded)).toEqual([]);
  });
});

describe("what «Ejecuciones» says of a run", () => {
  const now = Date.UTC(2026, 10, 17, 11, 0);
  it("AU-99 · when: today, yesterday, a date this year and one of another, at the device's zone", () => {
    expect(whenWords(es, "es", ZONE, Date.UTC(2026, 10, 17, 8, 12), now)).toBe("hoy, 09:12");
    expect(whenWords(es, "es", ZONE, Date.UTC(2026, 10, 16, 18, 44), now)).toBe("ayer, 19:44");
    expect(whenWords(es, "es", ZONE, Date.UTC(2026, 10, 9, 9, 5), now)).toMatch(/^9 nov,? 10:05$/);
    expect(whenWords(es, "es", ZONE, Date.UTC(2025, 10, 9, 9, 5), now)).toMatch(/2025/);
    expect(whenWords(en, "en", ZONE, Date.UTC(2026, 10, 17, 8, 12), now)).toBe("today, 09:12");
  });
  it("AU-99 · when: «ayer» is the day before, just past midnight and after a day of 23 or 25 hours", () => {
    const said = (at: string, now: string) =>
      whenWords(es, "es", ZONE, Date.parse(at), Date.parse(now));
    // 0:05 of a winter day.
    expect(said("2026-12-21T22:50:00Z", "2026-12-21T23:05:00Z")).toBe("ayer, 23:50");
    expect(said("2026-12-21T23:01:00Z", "2026-12-21T23:05:00Z")).toBe("hoy, 00:01");
    // Monday 0:30, after the Sunday of 23 hours: Sunday is «ayer», Saturday its date.
    expect(said("2026-03-29T10:00:00Z", "2026-03-29T22:30:00Z")).toBe("ayer, 12:00");
    expect(said("2026-03-28T22:45:00Z", "2026-03-29T22:30:00Z")).toMatch(/^28 mar,? 23:45$/);
    // The Sunday of 25 hours, at 23:30: Saturday is «ayer».
    expect(said("2026-10-24T10:00:00Z", "2026-10-25T22:30:00Z")).toBe("ayer, 12:00");
    expect(
      whenWords(
        en,
        "en",
        ZONE,
        Date.parse("2026-10-24T10:00:00Z"),
        Date.parse("2026-10-25T22:30:00Z"),
      ),
    ).toBe("yesterday, 12:00");
  });
  it("AU-253 · a mail's that waits for room to ask did not fail: it waits, or was read again, in both languages; its step is not painted as failed (task 242)", () => {
    const error = { step: "p-ask", people: { code: "ask.waiting", detail: { max: 20 } } } as never;
    const waits = summary({ state: "failed", ms: 900, error, held: "waiting" });
    const past = { ...waits, held: "past" as const };
    const names = () => "Preguntar";
    expect([waits, past].map((r) => howWords(es, "es", r, names))).toEqual([
      "En espera",
      "Esperó y se volvió a leer",
    ]);
    expect([waits, past].map((r) => howWords(en, "en", r, names))).toEqual([
      "On hold",
      "Waited, then read again",
    ]);
    expect([bad(waits), bad(past), didWords(es, "es", waits, names)]).toEqual([false, false, null]);
    expect(failureWords(es, "es", waits)).toContain("20 preguntas sin contestar");
    // One of his own, or of a server that does not say it: a failure, as before.
    const his = { ...waits, held: null };
    expect(bad(his)).toBe(true);
    expect(howWords(es, "es", his, names)).toBe("Falló en «Preguntar» · 0,9 s");
    const steps = { "p-ask": { state: "failed", in: {}, out: {}, ms: 1, error } } as never;
    const view = { run: waits, steps } as never;
    expect(seenRun(view).steps["p-ask"]).toEqual({ state: "waiting", in: {}, out: {}, ms: 1 });
    expect(seenRun({ run: his, steps } as never).steps["p-ask"]?.state).toBe("failed");
  });
  it("AU-112, AU-118 · who started it: the automation that called it, or the one that failed, by its name; one gone is said so", () => {
    const from = { automation: "a_01jx8otra", name: "Cerrar el mes", run: "r_02" };
    const by = (over: Partial<RunSummary>) => whoWords(es, summary({ version: 3, ...over }));
    expect(by({ startedBy: "automation", from })).toBe("La llamó «Cerrar el mes» · versión 3");
    expect(by({ startedBy: "failure", from })).toBe("Falló «Cerrar el mes» · versión 3");
    expect(by({ startedBy: "automation", from: { ...from, name: "" } })).toBe(
      `La llamó «${es("auto.call.gone")}» · versión 3`,
    );
    // As the server gives it, and what is no run of another is left out.
    const read = (f: unknown) => runSummaryOf({ id: "r", automation: "a", at: 1, from: f }).from;
    expect([read(from), read({ automation: "a" }), read(undefined)]).toEqual([from, null, null]);
  });
  it("AU-142 · AU-99 · one he asked the assistant for says so; from a server that does not say it, it is his hand's", () => {
    const by = (over: Record<string, unknown>) =>
      whoWords(es, runSummaryOf({ id: "r", automation: "a", at: 1, version: 3, ...over }));
    expect(by({ startedBy: "user", assistant: true })).toBe("La ejecutó el asistente · versión 3");
    expect(by({ startedBy: "user" })).toBe("Manual · versión 3");
    expect(by({ startedBy: "user", assistant: "yes" })).toBe("Manual · versión 3");
    expect(en("auto.run.by.assistant")).toBe("Run by the assistant");
  });
  it("AU-112, AU-119 · a run that waits says for what: an hour, the one it called, or his answer", () => {
    const now = Date.parse("2026-12-24T09:00:00Z");
    const said = (waits: "time" | "automation" | undefined) => {
      const line = { writes: [], asked: [], outside: false, ...(waits ? { waits } : {}) };
      const r = runSummaryOf({
        id: "r",
        automation: "a",
        at: now,
        state: "waiting",
        line,
        until: now,
      });
      return howWords(es, "es", r, () => undefined, ZONE);
    };
    expect(said("time")).toMatch(/^Esperando · hasta .*10:00/);
    expect(said("automation")).toBe("Esperando a otra automatización");
    expect(said(undefined)).toMatch(/^Esperando respuesta/);
  });
  it("AU-113 AU-117 · a run a change started says what happened and where; the rows left out are one line; nobody starts one by hand", () => {
    const said = (startedBy: string, more: object = {}) =>
      whoWords(
        es,
        runSummaryOf({ id: "r", automation: "a", at: 1, version: 2, startedBy, ...more }),
      );
    const change = (what: string) => ({
      change: { what, collection: "gastos", name: "Gastos", row: "o_1" },
    });
    expect(said("change", change("created"))).toBe("Fila nueva en Gastos · versión 2");
    expect(said("change", change("updated"))).toBe("Fila modificada en Gastos · versión 2");
    expect(said("change", change("trashed"))).toBe("Fila eliminada en Gastos · versión 2");
    expect(said("upload", change("file"))).toBe("Archivo nuevo en Gastos · versión 2");
    // What a newer server may say of it, or nothing.
    expect(said("change", change("otra"))).toBe("Cambió una colección · versión 2");
    expect(said("upload")).toBe("Se subió un archivo · versión 2");
    // One that no longer says what started it (D-127): nor why it did not run.
    expect(said("forgotten")).toBe("Ya no se guarda qué la inició · versión 2");
    const missed = (startedBy: string) =>
      runSummaryOf({ id: "r", automation: "a", at: 1, state: "missed", startedBy });
    expect(howWords(es, "es", missed("situation"), () => undefined)).toMatch(/demasiado tarde$/);
    expect(howWords(es, "es", missed("forgotten"), () => undefined)).toBe("Omitida");
    const left = (n: number) =>
      runSummaryOf({
        id: "r",
        automation: "a",
        at: 1,
        state: "missed",
        startedBy: "change",
        error: { message: "changes.many", step: null, left: n },
      });
    expect(howWords(es, "es", left(40), () => undefined)).toBe(
      "No corrió con 40 filas: cambiaron demasiadas a la vez",
    );
    expect(howWords(es, "es", left(1), () => undefined)).toContain("con 1 fila:");
    expect(failureWords(es, "es", left(40))).toBeNull();
    const at = (type: string) => ({ id: `s_${type}`, name: type, type, params: {} });
    expect(handTriggers({ ...doc, steps: [at("change"), at("upload")] })).toEqual([]);
  });
  it("AU-118 · nothing starts «Falla una automatización» by hand", () => {
    const at = { id: "s_f", name: "Falla", type: FAILURE_TYPE, params: {} };
    expect(handTriggers({ ...doc, steps: [at, ...doc.steps] }).map((s) => s.id)).toEqual([
      "s_01jinicio",
    ]);
  });
  it("AU-112, AU-119 · SALIDA of a run carries what a step called, until when it waited and its groups", () => {
    const called = { automation: "a_01jx8otra", times: 2, runs: ["r_02", "r_03"] };
    const wait = { until: 5_000 };
    const batch = { size: 10, groups: 3 };
    expect(testOfRun(step({ called }), 1).called).toEqual(called);
    expect(testOfRun(step({ wait, batch }), 1)).toMatchObject({ wait, batch });
  });
  it("AU-99 · how it ended, by the step's name; a step the document no longer has is left unsaid, never said by its id", () => {
    const names = (s: string) => (s === "s_01jbuscar" ? "Buscar facturas" : undefined);
    expect(howWords(es, "es", summary({ ms: 4_100 }), names)).toBe("Completada · 4,1 s");
    const failed = summary({ state: "failed", error: { step: "s_01jbuscar" } as never });
    expect(howWords(es, "es", failed, names)).toBe("Falló en «Buscar facturas»");
    const gone = summary({ state: "failed", error: { step: "s_01jborrado" } as never });
    expect(howWords(es, "es", gone, names)).toBe("Falló");
    // How long it took is said of every run that ended, not only of a good one.
    expect(howWords(es, "es", { ...failed, ms: 2_000 }, names)).toBe(
      "Falló en «Buscar facturas» · 2,0 s",
    );
    expect(howWords(es, "es", summary({ state: "interrupted", step: "s_01jbuscar" }), names)).toBe(
      "Interrumpida en «Buscar facturas»",
    );
    expect(howWords(es, "es", summary({ state: "queued" }), names)).toBe("En cola");
    // An hour a «Programada» missed with the server off (AU-114).
    expect(howWords(es, "es", summary({ state: "missed", ms: null }), names)).toBe(
      "Omitida: Boni estaba apagado",
    );
    // A state a newer server gives is said as a failure, never as nothing.
    expect(howWords(es, "es", summary({ state: "nueva" as never }), names)).toBe("Falló");
  });
  it("AU-203 · a run that waits for an answer says until when, at the device's zone; without its moment, only that it waits", () => {
    const names = () => undefined;
    const until = Date.UTC(2026, 10, 18, 8, 12);
    expect(howWords(es, "es", summary({ state: "waiting", until }), names, ZONE)).toMatch(
      /^Esperando respuesta · hasta 18 nov,? 2026,? 09:12$/,
    );
    expect(howWords(es, "es", summary({ state: "waiting", until: null }), names, ZONE)).toBe(
      "Esperando respuesta",
    );
    expect(howWords(en, "en", summary({ state: "waiting", until }), names, ZONE)).toMatch(
      /^Awaiting answer · until /,
    );
  });
  it("AU-99 · AU-100 · AU-114 · who started it and which version ran, one started by its schedule «Programada», and a retry says so", () => {
    expect(whoWords(es, summary({ version: 3 }))).toBe("Manual · versión 3");
    expect(whoWords(es, summary({ version: 3, startedBy: "schedule", retryOf: "r_00" }))).toBe(
      "Programada · versión 3 · reintento",
    );
    expect(whoWords(es, summary({ test: true }))).toBe("Prueba del borrador");
  });
  it("AU-102 · what a run told and whether only its summary is left come from the server's answer; anything else is no notice", () => {
    const told = { kind: "wrote", text: "«Repaso» creó 1 fila en Tareas." };
    expect(runSummaryOf({ id: "r_1", notice: told, pruned: 5 })).toMatchObject({
      notice: told,
      pruned: 5,
    });
    expect(runSummaryOf({ id: "r_1", notice: { kind: "otro", text: "x" } }).notice).toBeNull();
    expect(runSummaryOf({ id: "r_1", notice: "texto" }).notice).toBeNull();
    expect(runSummaryOf({ id: "r_1" })).toMatchObject({ notice: null, pruned: null });
  });
  it("AU-99 · what it did in one line, with «con datos de fuera»; a proposal is counted and nothing more is promised", () => {
    const names = (k: string) => (k === "c_tareas" ? "Tareas" : undefined);
    const r = summary({
      line: {
        writes: [{ collection: "c_tareas", name: "Tareas", action: "create", n: 1 }],
        asked: [{ collection: "c_viejas", name: null, action: "update", n: 12 }],
        outside: true,
      },
    });
    expect(didWords(es, "es", r, names)).toBe(
      "Creó 1 fila en Tareas · Propuso modificar 12 filas en una colección eliminada · con datos de fuera",
    );
    expect(
      didWords(es, "es", summary({ line: { writes: [], asked: [], outside: false } }), names),
    ).toBe("Sin cambios");
    // IN-25: an answer that waits in the Bandeja is something it did.
    const prepared = { writes: [], asked: [], outside: false, prepared: true as const };
    expect(didWords(es, "es", summary({ line: prepared }), names)).toBe(
      "Dejó una respuesta en la Bandeja",
    );
    expect(didWords(es, "es", summary({ test: true }), names)).toBeNull();
    expect(didWords(es, "es", summary({ state: "running" }), names)).toBeNull();
    // AU-203: while it waits for an answer, its proposal is not made yet; what it saved so far is said.
    expect(didWords(es, "es", { ...r, state: "waiting" }, names)).toBe(
      "Creó 1 fila en Tareas · con datos de fuera",
    );
    const asksOnly = summary({
      state: "waiting",
      line: {
        writes: [],
        asked: [{ collection: "c_tareas", name: "Tareas", action: "create", n: 1 }],
        outside: false,
      },
    });
    expect(didWords(es, "es", asksOnly, names)).toBeNull();
  });
  it("AU-255 · what of a model's answer could not be used is said by how many and why, in the code's words only (task 345)", () => {
    const names = (k: string) => (k === "c_tareas" ? "Tareas" : undefined);
    const of = (left: unknown, asked = 1) =>
      runSummaryOf({
        id: "r_1",
        state: "done",
        line: {
          writes: [],
          asked: asked
            ? [{ collection: "c_tareas", name: "Tareas", action: "create", n: asked }]
            : [],
          outside: false,
          left,
        },
      });
    expect(didWords(es, "es", of({ link: 1, time: 1 }), names)).toBe(
      "Propuso crear 1 fila en Tareas · dejó fuera 2 cosas que no valían: un título llevaba un enlace, una hora que no existe",
    );
    expect(didWords(en, "en", of({ box: 1 }, 0), names)).toBe(
      "No changes · left out 1 thing of no use: a checkbox with neither yes nor no",
    );
    // A code this app does not know is counted and never painted; a server of before says nothing.
    expect(didWords(es, "es", of({ "<b>": 1 }), names)).toBe(
      "Propuso crear 1 fila en Tareas · dejó fuera 1 cosa que no valía",
    );
    for (const left of [undefined, {}, { link: 0 }, "link"])
      expect(didWords(es, "es", of(left), names)).toBe("Propuso crear 1 fila en Tareas");
    const failed = (why?: string) =>
      summary({
        state: "failed",
        error: {
          message: "boni: model-bad-answer",
          failure: { code: "other", ...(why ? { detail: { why } } : {}) },
        } as never,
      });
    expect(failureWords(es, "es", failed("link,due"))).toBe(
      "La respuesta del modelo no valía: un título llevaba un enlace, una fecha que no existe",
    );
    for (const why of [undefined, "<b>"])
      expect(failureWords(es, "es", failed(why))).toBe("La respuesta del modelo no valía");
  });
  it("AU-204 · AU-200 · what an «Agente» saved without asking says «decidido por un modelo» in the run's line, before «con datos de fuera»; what it only proposed does not", () => {
    const names = (k: string) => (k === "c_tareas" ? "Tareas" : undefined);
    const saved = summary({
      line: {
        writes: [{ collection: "c_tareas", name: "Tareas", action: "trash", n: 20 }],
        asked: [],
        outside: true,
        byAgent: true,
      },
    });
    expect(didWords(es, "es", saved, names)).toBe(
      "Mandó a la papelera 20 filas de Tareas · decidido por un modelo · con datos de fuera",
    );
    const asked = summary({
      line: {
        writes: [],
        asked: [{ collection: "c_tareas", name: "Tareas", action: "create", n: 1 }],
        outside: false,
        byAgent: true,
      },
    });
    expect(didWords(es, "es", asked, names)).toBe("Propuso crear 1 fila en Tareas");
    // From the wire: only `true` marks it, and a server before it gives nothing.
    expect(
      runSummaryOf({ id: "r_1", line: { writes: [], asked: [], byAgent: "sí" } }).line?.byAgent,
    ).toBe(false);
  });
  it("AU-125 · AU-203 · AU-202 · a run whose «Preguntar» ended by «sin respuesta» says «Sin respuesta», and its reply comes as plain text cut to 200 characters", () => {
    const r = runSummaryOf({
      id: "r_1",
      state: "done",
      ms: 2_000,
      line: {
        writes: [],
        asked: [],
        outside: false,
        noAnswer: true,
        reply: "<b>" + "x".repeat(300),
      },
    });
    expect(howWords(es, "es", r, () => undefined)).toBe("Sin respuesta · 2,0 s");
    expect(r.line?.reply).toHaveLength(200);
    expect(r.line?.reply?.startsWith("<b>")).toBe(true);
    const answered = { ...r, line: { writes: [], asked: [], outside: false, noAnswer: false } };
    expect(howWords(es, "es", answered, () => undefined)).toBe("Completada · 2,0 s");
    // An «Avisar» with no text told nothing (AU-201, task 356).
    const silent = runSummaryOf({ id: "r_1", state: "done", ms: 2_000, line: { noText: true } });
    expect(howWords(es, "es", silent, () => undefined)).toBe("Aviso vacío · 2,0 s");
    expect(
      runSummaryOf({ id: "r_1", line: { writes: [], asked: [], reply: 7 } }).line?.reply,
    ).toBeNull();
  });
  it("AU-202 · a run looked at keeps its reply whole for its bar and its «Responder»'s SALIDA; a server of before gives none", () => {
    const reply = { step: "s_01jbuscar", text: "<b>".concat("é".repeat(300)) };
    expect(runEditor(view({ reply }), {})?.reply).toEqual(reply);
    expect(runEditor(view(), {})?.reply).toBeUndefined();
  });
  it("AU-18 · S2's refusals in words: a shared device in the app's own, and a later run that stands by the row's title", () => {
    expect(runRefusedWords(es, { refused: "not-personal" })).toBe(
      es("mail.error.personal-device-only"),
    );
    expect(runRefusedWords(es, { refused: "changed", title: "Comprar pan" })).toBe(
      "No se pudo deshacer: «Comprar pan» cambió después",
    );
    expect(runRefusedWords(es, { refused: "no-row" })).toBe("La fila ya no existe");
    expect(runRefusedWords(es, { refused: "algo-nuevo" })).toBe(es("error.generic"));
  });
});

describe("a page chat's proposal in words (AU-137, F16 S2c, the switch)", () => {
  it("AU-137 · a change of the chat's page is read with its page and counted by its title, never as rows of a collection", () => {
    const r = parseRunProposal({
      run: {
        automation: "a_01jx8x0t2v4x6z8b0d2f4h6k9q",
        name: "Chat de Ventas",
        version: 2,
        run: "r_01jx8x0t2v4x6z8b0d2f4h6k9r",
        startedBy: "user",
        row: null,
        count: 1,
        counts: [{ collection: "", name: "Ventas", action: "update", n: 1 }],
        first: [
          {
            step: "s_01jagente",
            byAgent: true,
            action: "update",
            collection: "",
            name: null,
            row: null,
            values: {
              control: { value: "Mes", outside: false },
              value: { value: "2026-10", outside: false },
            },
            page: { id: "e_01jpagina", title: "Ventas", change: "value", control: "Mes" },
          },
          {
            step: "s_01jagente",
            action: "update",
            page: { id: "e_01jpagina", change: "<b>x</b>" },
          },
        ],
      },
    });
    expect(r?.first[0]?.page).toEqual({
      id: "e_01jpagina",
      title: "Ventas",
      change: "value",
      control: "Mes",
    });
    // A change the app does not know is no page change: painted as a row's, never by its words.
    expect(r?.first[1]?.page).toBeUndefined();
    const names = () => undefined;
    expect(r && wantsWords(es, "es", r, names)).toBe("Chat de Ventas: cambiar «Ventas»");
    expect(
      r &&
        wantsWords(
          en,
          "en",
          { ...r, counts: [{ collection: "", name: "Ventas", action: "update", n: 3 }] },
          names,
        ),
    ).toBe("Chat de Ventas: make 3 changes in “Ventas”");
    expect(es("inbox.run.row.page.value", { control: "Mes", page: "Ventas" })).toBe(
      "Mes en «Ventas»",
    );
  });
});
