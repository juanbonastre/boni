/**
 * One automation calls another, waits, and hears a failure, on the server (docs/automatizaciones.md §5.9, phase F18:
 * AU-112, AU-118, AU-119): over a real store, with the runs it keeps, a restart, and «Deshacer lo que hizo». The engine's
 * part is in packages/automations/src/calls.test.ts.
 */
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { BONI_TRIGGERS } from "@boni/automations";
import { label, labeled } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import { openUserStore, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { automationsCollection } from "../automationsCollection.ts";
import { boniMap } from "../boniMap.ts";
import { createPage } from "../pages.ts";
import { typeId } from "../seed.test-util.ts";
import { wireBoni } from "./boni.ts";
import { callables, calledShape } from "./calls.ts";
import { pagesAndAutomations } from "./pages.ts";
import { publishView, setEnabled } from "./publish.ts";
import {
  answering,
  CODE,
  CREATE,
  cite,
  folder,
  HOUR,
  held,
  MINUTE,
  made,
  NOW,
  notes,
  OWNER,
  ok,
  PEDIDO,
  ran,
  SCHEDULE,
  SHARED,
  type StepSpec,
  scheduler,
  seeded,
  TRASH,
} from "./run.test-util.ts";
import {
  answerRun,
  FAILURE_STARTS,
  interruptRuns,
  missRun,
  retryRun,
  runChat,
  runsOf,
  runView,
  settled,
  startRun,
  undoAutomationRun,
} from "./runs.ts";
import { setDeleted, testAutomation } from "./service.ts";

const files = folder("calls");
afterAll(() => files.done());
// The store and the runs go by this clock: a wait of an hour is an hour of it.
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());
const store = () => files.store(() => Date.now());

const SEED = label("imported", "public", [{ kind: "vault", id: "seed" }]);
const BY_HAND = { actor: "user" as const, device: "d_portatil" };
const field = (s: UserStore, type: string, key: string) =>
  s.schema().types[type]?.fields.find((x) => x.key === key)?.id as string;

/** «Disparado por el usuario» that other automations may start, asking for a text and a number. */
const OPEN: StepSpec = [
  "Inicio",
  "manual",
  {
    startFrom: ["automation"],
    fields: [
      { key: "texto", name: "Texto", type: "text" },
      { key: "n", name: "Número", type: "number" },
    ],
  },
];
const BEGIN: StepSpec = ["Empieza", "manual", { fields: [] }];
const CALL = (id: string, fields: Record<string, unknown> = {}, name = "Llamar"): StepSpec => [
  name,
  "call",
  { automation: id, fields: Object.entries(fields).map(([key, value]) => ({ key, value })) },
];
const BACK: StepSpec = ["Devolver", "return", {}];
const ASK: StepSpec = ["Pregunta", "ask", { question: "¿Sigo?", answer: "yesNo" }];
const WAIT = (minutes: number): StepSpec => [
  "Esperar",
  "wait",
  { how: "for", amount: minutes, unit: "minutes" },
];
/** A step that fails with these words of his. */
const FAIL: StepSpec = ["Falla", "stop", { message: "texto que nadie más dice" }];
const HEARS = (automations?: string[]): StepSpec => [
  "Oye",
  "failure",
  automations
    ? { which: "some", automations: automations.map((automation) => ({ automation })) }
    : { which: "all" },
];

/** What the other one does: saves its text with «Sí» and gives its rows back. */
function called(s: UserStore, ...steps: StepSpec[]) {
  const b = made(s, [OPEN, ...(steps.length ? steps : [CREATE(cite("$json.texto")), BACK])]);
  ok(b.publish());
  return b;
}
const runs = (s: UserStore, id: string) =>
  ok(runsOf(s, id, {})).runs.map((r) => ({ id: r.id, state: r.state, startedBy: r.startedBy }));
const states = (s: UserStore, id: string) => runs(s, id).map((r) => r.state);

describe("one automation calls another (AU-112)", () => {
  it("AU-112 · the one called runs as itself, its fields filled, and gives back the rows of its «Devolver»; both runs say so", async () => {
    const s = store();
    const b = called(s);
    const a = made(s, [
      BEGIN,
      CALL(b.id, { texto: "de la llamada", n: 3 }),
      CREATE(cite("$json.nota"), "yes", "Apuntar"),
    ]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state, JSON.stringify(r.error)).toBe("done");
    expect(notes(s).filter((x) => x === "de la llamada")).toHaveLength(2);
    const [inner] = ok(runsOf(s, b.id, {})).runs;
    expect(inner).toMatchObject({
      id: `${r.id}.1`,
      state: "done",
      startedBy: "automation",
      from: { automation: a.id, run: r.id, name: "Revisar pedidos" },
    });
    expect(inner?.page).toBeUndefined();
    const v = ok(runView(s, a.id, r.id));
    expect(v.called).toEqual([
      { run: `${r.id}.1`, automation: b.id, name: "Revisar pedidos", state: "done" },
    ]);
    expect(v.steps[a.step("Llamar")]?.called).toMatchObject({ times: 1, runs: [`${r.id}.1`] });
    // Its line says all that was done, its own and the other one's.
    expect(r.line?.writes).toMatchObject([{ collection: "pedido", action: "create", n: 2 }]);
  });

  it("AU-134 AU-112 · the page that the one called opens is for the app that follows its caller, the last that ran; not one of a run that failed", async () => {
    const s = store();
    ensureSystemTypes(s);
    const own = createPage(s, { title: "Resumen" }).id;
    const others = createPage(s, { title: "Detalle" }).id;
    const OPENS = (page: string): StepSpec => ["Abrir", "pageOpen", { page }];
    const start = async (...steps: StepSpec[]) => {
      const a = made(s, [BEGIN, ...steps]);
      ok(a.publish());
      const r = await ran(s, a.id, a.step("Empieza"));
      return { view: () => ok(runView(s, a.id, r.id)) };
    };
    const b = called(s, OPENS(others), BACK);
    expect((await start(OPENS(own), CALL(b.id))).view().opens).toBe(others);
    expect((await start(CALL(b.id), OPENS(own))).view().opens).toBe(own);
    expect((await start(CREATE("nada"))).view().opens).toBeUndefined();
    const fails = await start(CALL(b.id), FAIL);
    expect(fails.view().run.state).toBe("failed");
    expect(fails.view().opens).toBeUndefined();
    // While it waits for the other, the app is told that a page may come.
    const slow = called(s, WAIT(60), OPENS(others), BACK);
    const waits = await start(CALL(slow.id));
    expect(waits.view()).toMatchObject({ run: { state: "waiting" }, mayOpen: true });
    expect((await start(WAIT(60))).view().mayOpen).toBeUndefined();
    vi.setSystemTime(NOW + HOUR);
    await scheduler(s).at(NOW + HOUR);
    expect(waits.view()).toMatchObject({ run: { state: "done" }, opens: others });
    expect(waits.view().mayOpen).toBeUndefined();
  });

  it("AU-112 · each asks by its own «Sí» and «Preguntar»: what the other one asks is its proposal, not the caller's", async () => {
    const s = store();
    const b = called(s, CREATE(cite("$json.texto"), "ask"), BACK);
    const a = made(s, [BEGIN, CALL(b.id, { texto: "por decidir" }), CREATE("tras", "yes", "Tras")]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r).toMatchObject({ state: "done", proposal: null });
    expect(notes(s)).not.toContain("por decidir");
    expect(ok(runsOf(s, b.id, {})).runs[0]?.proposal).toEqual(expect.any(String));
  });

  it("AU-112 · «Deshacer lo que hizo» of the caller takes back what the ones it called did, all or nothing", async () => {
    const s = store();
    const c = called(s, CREATE("la tercera"));
    const b = called(s, CREATE(cite("$json.texto")), CALL(c.id));
    const a = made(s, [BEGIN, CREATE("la primera"), CALL(b.id, { texto: "la segunda" })]);
    ok(a.publish());
    const before = notes(s);
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(notes(s)).toEqual(expect.arrayContaining(["la primera", "la segunda", "la tercera"]));
    expect(r.line?.writes).toMatchObject([{ n: 3 }]);
    ok(undoAutomationRun(s, a.id, r.id, OWNER));
    expect(notes(s).sort()).toEqual(before.sort());
    for (const id of [a.id, b.id, c.id])
      expect(ok(runsOf(s, id, {})).runs[0]?.undone, id).toEqual(expect.any(Number));
    expect(undoAutomationRun(s, b.id, `${r.id}.1`, OWNER)).toEqual({ refused: "nothing" });
  });

  it("AU-112 AU-138 · one that asks for a row is given one of its collection, and fails with another's, one in the trash or what is no row", async () => {
    const s = store();
    const fields = [{ key: "pedido", name: "Pedido", type: "row", collection: "pedido" }];
    const b = made(s, [
      ["Inicio", "manual", { startFrom: ["automation"], fields }],
      ["Leer", "collection", { collection: "pedido", action: "get", row: cite("$json.pedido") }],
      BACK,
    ]);
    ok(b.publish());
    expect(callables(s).find((c) => c.id === b.id)?.fields).toEqual(fields);
    const nota = field(s, PEDIDO, "nota");
    const [one, two] = s.list(PEDIDO).map((e) => e.entity);
    const client = s.list(typeId("cliente"))[0]?.entity;
    if (!one || !two || !client) throw new Error("no rows");
    const go = async (pedido: string) => {
      const a = made(s, [
        BEGIN,
        CALL(b.id, { pedido }),
        CREATE({ expr: "Leída: {{ $json.nota }}" }),
      ]);
      ok(a.publish());
      return ran(s, a.id, a.step("Empieza"));
    };
    const r = await go(one.id);
    expect(r.state, JSON.stringify(r.error)).toBe("done");
    expect(notes(s)).toContain(`Leída: ${one.values[nota]}`);
    s.remove(two.id, BY_HAND);
    for (const id of [client.id, two.id, "nada"])
      expect((await go(id)).error?.failure, id).toMatchObject({
        code: "call.fields",
        detail: { field: "pedido" },
      });
  });

  it("AU-112 · «Deshacer lo que hizo» undoes none of it when a row one of the called made changed since", async () => {
    const s = store();
    const b = called(s, CREATE(cite("$json.texto")));
    const a = made(s, [BEGIN, CREATE("la primera"), CALL(b.id, { texto: "la segunda" })]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    const nota = field(s, PEDIDO, "nota");
    const row = s.list(PEDIDO).find((e) => e.entity.values[nota] === "la segunda");
    if (!row) throw new Error("the called one made no row");
    s.update(row.entity.id, { [nota]: { value: "cambiada", label: SEED } }, BY_HAND);
    const after = notes(s);
    expect(undoAutomationRun(s, a.id, r.id, OWNER)).toMatchObject({ refused: "changed" });
    expect(notes(s)).toEqual(after);
    expect(ok(runsOf(s, a.id, {})).runs[0]?.undone).toBeNull();
  });

  it("AU-112 · D-84 · it is not published when the other one does not let it, is not there, closes a circle or is the fourth of a chain", () => {
    const s = store();
    const codes = (id: string) => ok(publishView(s, id)).blocks.map((p) => p.code);
    const shut = made(s, [["Inicio", "manual", { fields: [] }]]);
    ok(shut.publish());
    expect(codes(made(s, [BEGIN, CALL(shut.id)]).id)).toEqual(["automation.closed"]);
    expect(codes(made(s, [BEGIN, CALL("e_no_existe")]).id)).toEqual(["automation.unknown"]);
    const third = called(s);
    const second = called(s, CALL(third.id));
    const first = made(s, [OPEN, CALL(second.id)]);
    expect(codes(first.id)).toEqual([]);
    ok(first.publish());
    expect(codes(made(s, [BEGIN, CALL(first.id)]).id)).toEqual(["automation.deep"]);
    third.edit([OPEN, CALL(first.id)]);
    expect(codes(third.id)).toEqual(["automation.cycle"]);
    expect(calledShape(s, third.id, first.id)?.chain).toBe("cycle");
  });

  it("AU-112 · what changed since it was published is looked at again as it calls: off, deleted, closed to others or with other fields, it fails saying which", async () => {
    const s = store();
    const b = called(s);
    const a = made(s, [BEGIN, CALL(b.id, { texto: "x" })]);
    ok(a.publish());
    const why = async () => {
      const r = await ran(s, a.id, a.step("Empieza"));
      return r.error?.failure?.code;
    };
    ok(setEnabled(s, b.id, false, OWNER));
    expect(await why()).toBe("call.off");
    ok(setEnabled(s, b.id, true, OWNER));
    b.edit([["Inicio", "manual", { fields: [] }], CREATE("otra")]);
    ok(b.publish());
    expect(await why()).toBe("call.closed");
    b.edit([["Inicio", "manual", { startFrom: ["automation"], fields: [] }], CREATE("otra")]);
    ok(b.publish());
    expect(await why()).toBe("call.fields");
    ok(setDeleted(s, b.id, true));
    expect(await why()).toBe("call.gone");
    expect(runs(s, a.id)).toHaveLength(4);
  });

  it("AU-112 · a chain that a deleted one brought back is stopped as it runs, before the fourth", async () => {
    const s = store();
    const d = called(s, CREATE("la cuarta"));
    const c = called(s, CALL(d.id));
    const b = called(s, CREATE("sin llamar"));
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    // With the first one in the trash, the second may call the third: a chain of three.
    ok(setDeleted(s, a.id, true));
    b.edit([OPEN, CALL(c.id)]);
    ok(b.publish());
    ok(setDeleted(s, a.id, false));
    ok(setEnabled(s, a.id, true, OWNER));
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state).toBe("failed");
    expect(ok(runsOf(s, c.id, {})).runs[0]?.error?.failure?.code).toBe("call.chain");
    expect(notes(s)).not.toContain("la cuarta");
  });

  it("AU-112 · one that fails fails the step, whose record names its run, and with an error output the caller goes on", async () => {
    const s = store();
    const b = called(s, CREATE("antes de fallar"), FAIL);
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state).toBe("failed");
    expect(r.error?.failure).toMatchObject({ code: "call.failed", detail: { run: `${r.id}.1` } });
    expect(ok(runView(s, a.id, r.id)).steps[a.step("Llamar")]?.called?.runs).toEqual([`${r.id}.1`]);
    // What the other one saved before it failed is undone from here.
    expect(ok(runView(s, a.id, r.id)).undoable).toBe(true);
    const [name, type, params] = CALL(b.id);
    a.edit(
      [BEGIN, [name, type, params, { settings: { onError: "errorOutput" } }], CREATE("sigue")],
      [
        ["Empieza", "Llamar"],
        ["Llamar", "Crear", "error"],
      ],
    );
    ok(a.publish());
    expect((await ran(s, a.id, a.step("Empieza"))).state).toBe("done");
    expect(notes(s)).toContain("sigue");
  });

  it("AU-112 · while the other one waits for an answer its caller waits, and goes on with its rows once it is answered", async () => {
    const s = store();
    const b = called(s, ASK, CREATE(cite("$('Inicio').first().texto")), BACK);
    const a = made(s, [
      BEGIN,
      CALL(b.id, { texto: "respondida" }),
      CREATE(cite("$json.nota"), "yes", "Apuntar"),
    ]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state).toBe("waiting");
    expect(states(s, b.id)).toEqual(["waiting"]);
    // The caller waits for no answer of his: its line says for what.
    expect(ok(runView(s, a.id, r.id)).run.line?.waits).toBe("automation");
    expect(ok(runView(s, b.id, `${r.id}.1`)).run.line?.waits).toBeUndefined();
    expect(
      ok(answerRun(s, b.id, `${r.id}.1`, b.step("Pregunta"), 0, { yes: true }, OWNER)),
    ).toEqual({ run: `${r.id}.1` });
    await settled(s);
    expect(states(s, b.id)).toEqual(["done"]);
    const v = ok(runView(s, a.id, r.id));
    expect(v.run.state, JSON.stringify(v.run.error)).toBe("done");
    expect(notes(s).filter((x) => x === "respondida")).toHaveLength(2);
    // Only once: the call was not made again.
    expect(runs(s, b.id)).toHaveLength(1);
  });

  it("AU-112 · turned off while it waits, the one called is cancelled and its caller fails saying so; the caller cancelled, so is the other", async () => {
    const s = store();
    const b = called(s, ASK);
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    const first = await ran(s, a.id, a.step("Empieza"));
    ok(setEnabled(s, b.id, false, OWNER));
    await settled(s);
    expect(states(s, b.id)).toEqual(["cancelled"]);
    expect(ok(runView(s, a.id, first.id)).run).toMatchObject({
      state: "failed",
      error: { failure: { code: "call.cancelled" } },
    });
    ok(setEnabled(s, b.id, true, OWNER));
    const second = await ran(s, a.id, a.step("Empieza"));
    ok(undoAutomationRun(s, a.id, second.id, OWNER));
    await settled(s);
    expect(states(s, a.id)).toEqual(["cancelled", "failed"]);
    expect(states(s, b.id)).toEqual(["cancelled", "cancelled"]);
  });

  it("AU-112 · «Reintentar» one that was called runs it alone, with what it was given and its labels", async () => {
    const s = store();
    const b = called(s);
    const a = made(s, [BEGIN, CALL(b.id, { texto: "otra vez" })]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    const again = ok(await retryRun(s, b.id, `${r.id}.1`, {}, OWNER));
    await settled(s);
    expect(again.run).toMatchObject({ startedBy: "automation", retryOf: `${r.id}.1` });
    expect(again.run.id).not.toContain(".");
    expect(notes(s).filter((x) => x === "otra vez")).toHaveLength(2);
    expect(runs(s, a.id)).toHaveLength(1);
    const labels = [r.id, again.run.id].map(
      (x, i) =>
        (
          s.journal.automationRunRows(i ? x : `${x}.1`, b.step("Inicio"), "main", 0, 1) as {
            label: unknown;
          }[]
        )[0]?.label,
    );
    expect(labels[1]).toEqual(labels[0]);
  });

  it("AU-112 A-46 · called from a page's chat it writes nothing alone, nor does one that it calls or after a wait: all is his to accept", async () => {
    wireBoni({ reaches: () => true } as unknown as Parameters<typeof wireBoni>[0]);
    try {
      const s = store();
      const c = called(s, CREATE("la tercera"));
      const b = called(s, CALL(c.id), WAIT(5), CREATE("sin su sí"));
      const chat: StepSpec = [
        "Mensaje",
        BONI_TRIGGERS.chat,
        { page: "p_ejemplo", welcome: "Hola", buttons: [] },
      ];
      const a = made(s, [chat, CALL(b.id)]);
      ok(a.publish());
      const before = notes(s);
      const said = label("ambient", "personal", [{ kind: "user-edit", id: "chat:p" }]);
      const message = { text: labeled("hola", said), page: "p_ejemplo" };
      await runChat(s, a.id, message as Parameters<typeof runChat>[2], SHARED);
      await settled(s);
      expect(states(s, b.id)).toEqual(["waiting"]);
      vi.setSystemTime(NOW + HOUR);
      await scheduler(s).at(NOW + HOUR);
      expect(states(s, b.id)).toEqual(["done"]);
      expect(notes(s)).toEqual(before);
      for (const id of [b.id, c.id])
        expect(ok(runsOf(s, id, {})).runs[0]?.proposal, id).toEqual(expect.any(String));
      // Called by one he starts himself, it writes by its own «Sí» as always.
      const byHand = made(s, [BEGIN, CALL(c.id)]);
      ok(byHand.publish());
      await ran(s, byHand.id, byHand.step("Empieza"));
      expect(notes(s)).toContain("la tercera");
    } finally {
      wireBoni(null);
    }
  });

  it("AU-112 · while one it called goes on, its caller is neither undone nor run again: what is saved next would stay", async () => {
    const s = store();
    const h = held(answering([{ x: 1 }]));
    const b = called(s, WAIT(5), CREATE("antes"), CODE("ask"), CREATE("después", "yes", "Tras"));
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    const before = notes(s).sort();
    const start = { trigger: a.step("Empieza"), fields: {} };
    const { run } = ok(await startRun(s, a.id, start, OWNER, { box: h.box }));
    await settled(s);
    vi.setSystemTime(NOW + HOUR);
    const clock = scheduler(s, undefined, h.box);
    clock.now(NOW + HOUR);
    clock.sched.tick();
    await h.arrived;
    expect(states(s, a.id)).toEqual(["waiting"]);
    const running = { refused: "running", run: `${run.id}.1` };
    expect(undoAutomationRun(s, a.id, run.id, OWNER)).toEqual(running);
    expect(undoAutomationRun(s, a.id, run.id, OWNER, { wait: true })).toEqual(running);
    expect(await retryRun(s, a.id, run.id, { undo: true }, OWNER)).toEqual(running);
    h.open();
    await settled(s);
    expect(states(s, a.id)).toEqual(["done"]);
    ok(undoAutomationRun(s, a.id, run.id, OWNER));
    expect(notes(s).sort()).toEqual(before);
  });

  it("AU-112 AU-28 · «Reintentos» of a call makes it again only when the one that failed left nothing done, and never one he cancelled", async () => {
    const s = store();
    const retrying = (id: string) => {
      const [name, type, params] = CALL(id);
      const settings = { retry: { times: 2, waitMs: 0 } };
      const a = made(s, [BEGIN, [name, type, params, { settings }]]);
      ok(a.publish());
      return a;
    };
    const saves = called(s, CREATE("una vez"), FAIL);
    const one = retrying(saves.id);
    expect((await ran(s, one.id, one.step("Empieza"))).state).toBe("failed");
    expect(notes(s).filter((x) => x === "una vez")).toHaveLength(1);
    const proposes = made(s, [OPEN, CREATE("propuesta", "ask"), FAIL], {
      arrows: [
        ["Inicio", "Crear"],
        ["Inicio", "Falla"],
        ["Crear", "Falla"],
      ],
    });
    ok(proposes.publish());
    const two = retrying(proposes.id);
    await ran(s, two.id, two.step("Empieza"));
    expect(states(s, proposes.id)).toEqual(["failed"]);
    // Asked and answered, then failed: he is not asked again.
    const told = called(s, ASK, FAIL);
    const five = retrying(told.id);
    const t = await ran(s, five.id, five.step("Empieza"));
    ok(answerRun(s, told.id, `${t.id}.1`, told.step("Pregunta"), 0, { yes: true }, OWNER));
    await settled(s);
    expect(states(s, told.id)).toEqual(["failed"]);
    expect(states(s, five.id)).toEqual(["failed"]);
    const nothing = called(s, FAIL);
    const three = retrying(nothing.id);
    await ran(s, three.id, three.step("Empieza"));
    expect(states(s, nothing.id)).toEqual(["failed", "failed", "failed"]);
    const asks = called(s, ASK);
    const four = retrying(asks.id);
    const r = await ran(s, four.id, four.step("Empieza"));
    ok(undoAutomationRun(s, asks.id, `${r.id}.1`, OWNER));
    await settled(s);
    expect(states(s, asks.id)).toEqual(["cancelled"]);
    expect(states(s, four.id)).toEqual(["failed"]);
  });

  it("AU-112 · one cancelled while its caller still runs its other steps does not leave it waiting for the rest of the month", async () => {
    const s = store();
    const h = held(answering([{ x: 1 }]));
    const b = called(s, ASK);
    const arrows: [string, string][] = [
      ["Empieza", "Llamar"],
      ["Empieza", "Código"],
    ];
    const both = () => made(s, [BEGIN, CALL(b.id), CODE("ask")], { arrows });
    // Of two steps ready at once the one whose id sorts first goes first: here, the call.
    let a = both();
    while (a.step("Llamar") > a.step("Código")) a = both();
    ok(a.publish());
    const start = { trigger: a.step("Empieza"), fields: {} };
    const { run } = ok(await startRun(s, a.id, start, OWNER, { box: h.box }));
    await h.arrived;
    expect(states(s, b.id)).toEqual(["waiting"]);
    ok(setEnabled(s, b.id, false, OWNER));
    h.open();
    await settled(s);
    expect(ok(runView(s, a.id, run.id)).run).toMatchObject({
      state: "failed",
      error: { failure: { code: "call.cancelled" } },
    });
  });

  it("AU-112 · «Probar» tries the other one inside, saving nothing and keeping no run of it; one that would ask cannot be tried", async () => {
    const s = store();
    const b = called(s);
    const a = made(s, [BEGIN, CALL(b.id, { texto: "de prueba" })]);
    const t = ok(await testAutomation(s, a.id, { trigger: a.step("Empieza"), fields: {} }, OWNER));
    expect(t.state, JSON.stringify(t)).toBe("done");
    expect(t.tests[a.step("Llamar")]).toMatchObject({ state: "done", out: { main: 1 } });
    expect(notes(s)).not.toContain("de prueba");
    expect(runs(s, b.id)).toEqual([]);
    b.edit([OPEN, ASK]);
    ok(b.publish());
    const u = ok(await testAutomation(s, a.id, { trigger: a.step("Empieza"), fields: {} }, OWNER));
    expect(u.tests[a.step("Llamar")]?.error?.failure?.code).toBe("call.asks");
  });

  it("AU-112 AU-116 · the app is told which automations may be called, with what they ask for, and which calls which", () => {
    const s = store();
    const b = called(s, ASK);
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    expect(pagesAndAutomations(s).callable).toEqual(callables(s));
    expect(callables(s).find((x) => x.id === b.id)).toEqual({
      id: b.id,
      name: "Revisar pedidos",
      enabled: true,
      open: true,
      fields: [
        { key: "texto", name: "Texto", type: "text" },
        { key: "n", name: "Número", type: "number" },
      ],
      waits: true,
      calls: [],
    });
    expect(callables(s).find((x) => x.id === a.id)).toMatchObject({
      open: false,
      waits: true,
      calls: [b.id],
    });
  });

  it("AU-112 AU-116 · the list says which one calls it, and the map joins them, and a failure with the one that hears it", () => {
    const s = store();
    const b = called(s);
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    const c = made(s, [HEARS([b.id])]);
    ok(c.publish());
    const list = automationsCollection(s);
    const starts = list.type.fields.find((f) => f.name === "Se inicia");
    const said = (id: string) => {
      const row = list.rows.find((r) => r.id.endsWith(id));
      return starts?.options?.find((o) => o.id === row?.values[starts.id])?.name;
    };
    expect(said(b.id)).toBe("La llama «Revisar pedidos»");
    expect(said(c.id)).toBe("Falla una automatización");
    const starting = boniMap(s, {
      now: NOW,
      days: 7,
      tz: "Europe/Madrid",
      mailType: null,
      mailAccount: null,
    }).edges.filter((e) => e.kind === "starts");
    expect(new Set(starting.map((e) => `${e.from} ${e.to}`))).toEqual(
      new Set([`auto:${a.id} auto:${b.id}`, `auto:${b.id} auto:${c.id}`]),
    );
  });

  it("AU-112 A-15 · over 200 published automations, which may call which is read within a frame once they were read", {
    ...TIMED,
    timeout: 60_000,
  }, () => {
    const s = store();
    const b = called(s);
    for (let i = 0; i < 200; i++) ok(made(s, [BEGIN, CALL(b.id), CREATE(`n${i}`)]).publish());
    callables(s);
    under(
      measure(() => callables(s), { on: "cpu", runs: 5 }),
      50,
      "which automations may be called, of 200",
    );
  });
});

describe("«Esperar» (AU-119)", () => {
  it("AU-119 · «Por tandas» saves group by group; one that fails stops the next, what the earlier ones saved stays, and it is undone with the run", async () => {
    const s = store();
    const before = notes(s);
    const copies = () => notes(s).filter((x) => String(x).startsWith("Copia de"));
    const steps: StepSpec[] = [
      BEGIN,
      ["Buscar", "collection", { collection: "pedido", action: "find", limit: 3 }],
      ["Tandas", "batch", { size: 1 }],
      CREATE({ expr: "Copia de {{ $json.nota }}" }),
    ];
    const a = made(s, steps);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state, JSON.stringify(r.error)).toBe("done");
    const at = a.step("Tandas");
    expect(ok(runView(s, a.id, r.id)).steps[at]?.batch).toEqual({ size: 1, groups: 2 });
    expect(copies()).toHaveLength(2);
    ok(undoAutomationRun(s, a.id, r.id, OWNER));
    expect(notes(s).sort()).toEqual(before.sort());

    const b = made(s, [...steps, FAIL]);
    ok(b.publish());
    const failed = await ran(s, b.id, b.step("Empieza"));
    expect(failed.state).toBe("failed");
    expect(copies()).toHaveLength(1);
    ok(undoAutomationRun(s, b.id, failed.id, OWNER));
    expect(notes(s).sort()).toEqual(before.sort());
  });

  it("AU-119 · its run waits, the lane goes on with others, and at its hour it goes on where it was, though the server was restarted", async () => {
    const path = join(files.dir, "restart.db");
    const s = openUserStore(path, { now: () => Date.now() });
    seeded(s);
    const a = made(s, [BEGIN, CREATE("antes"), WAIT(60), CREATE("después", "yes", "Después")]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(r.state).toBe("waiting");
    expect(ok(runView(s, a.id, r.id)).run.line?.waits).toBe("time");
    expect(ok(runView(s, a.id, r.id)).steps[a.step("Esperar")]?.wait).toEqual({
      until: NOW + HOUR,
    });
    // Another of the same automation is not held by it.
    const other = await ran(s, a.id, a.step("Empieza"));
    expect(other.state).toBe("waiting");
    ok(undoAutomationRun(s, a.id, other.id, OWNER));
    s.close();
    const again = openUserStore(path, { now: () => Date.now() });
    expect(interruptRuns(again)).toEqual([]);
    const clock = scheduler(again);
    vi.setSystemTime(NOW + 59 * MINUTE);
    await clock.at(NOW + 59 * MINUTE);
    expect(ok(runView(again, a.id, r.id)).run.state).toBe("waiting");
    expect(notes(again)).not.toContain("después");
    vi.setSystemTime(NOW + 60 * MINUTE);
    await clock.at(NOW + 60 * MINUTE);
    expect(ok(runView(again, a.id, r.id)).run.state).toBe("done");
    expect(
      notes(again)
        .filter((x) => x === "antes" || x === "después")
        .sort(),
    ).toEqual(["antes", "después"]);
    again.close();
  });

  it("AU-203 AU-119 · «Cancelar la espera» stops one that had saved something: that stays, and is undone or not", async () => {
    const s = store();
    const b = called(s, CREATE("de la otra"), WAIT(60), CREATE("nunca", "yes", "Nunca"));
    const a = made(s, [BEGIN, CREATE("antes"), CALL(b.id), CREATE("tampoco", "yes", "Tampoco")]);
    ok(a.publish());
    const kept = () =>
      notes(s).filter((x) => ["antes", "de la otra", "nunca", "tampoco"].includes(String(x)));
    const r = await ran(s, a.id, a.step("Empieza"));
    expect(ok(runView(s, a.id, r.id))).toMatchObject({ canStop: true });
    expect(undoAutomationRun(s, a.id, r.id, SHARED, { wait: true })).toEqual({
      refused: "not-personal",
    });
    ok(undoAutomationRun(s, a.id, r.id, OWNER, { wait: true }));
    await settled(s);
    expect([...states(s, a.id), ...states(s, b.id)]).toEqual(["cancelled", "cancelled"]);
    expect(kept().sort()).toEqual(["antes", "de la otra"]);
    const view = ok(runView(s, a.id, r.id));
    expect(view).toMatchObject({ undoable: true, run: { undone: null } });
    expect(view.canStop).toBeUndefined();
    // Pressed again, or once it went on by itself, it undoes nothing.
    expect(undoAutomationRun(s, a.id, r.id, OWNER, { wait: true })).toEqual({
      refused: "not-waiting",
    });
    vi.setSystemTime(NOW + HOUR);
    await scheduler(s).at(NOW + HOUR);
    expect(kept().sort()).toEqual(["antes", "de la otra"]);
    ok(undoAutomationRun(s, a.id, r.id, OWNER));
    expect(kept()).toEqual([]);
  });

  it("AU-119 AU-100 · run again while it waits, the first is cancelled: what is left is done once", async () => {
    const s = store();
    const a = made(s, [BEGIN, WAIT(60), CREATE("tras la espera")]);
    ok(a.publish());
    for (const undo of [true, false]) {
      const r = await ran(s, a.id, a.step("Empieza"));
      ok(await retryRun(s, a.id, r.id, { undo }, OWNER));
      await settled(s);
      expect(states(s, a.id).slice(0, 2), `undo: ${undo}`).toEqual(["waiting", "cancelled"]);
      ok(undoAutomationRun(s, a.id, runs(s, a.id)[0]?.id as string, OWNER));
    }
  });

  it("AU-112 AU-100 · one called that waits is not run again apart from the one that waits for it, which goes on", async () => {
    const s = store();
    const b = called(s, WAIT(60), CREATE("una vez"), BACK);
    const a = made(s, [BEGIN, CALL(b.id), CREATE("al final", "yes", "Final")]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    const refused = { refused: "running", run: r.id };
    expect(await retryRun(s, b.id, `${r.id}.1`, {}, OWNER)).toEqual(refused);
    vi.setSystemTime(NOW + HOUR);
    await scheduler(s).at(NOW + HOUR);
    expect(states(s, a.id)).toEqual(["done"]);
    expect(
      notes(s)
        .filter((x) => x === "una vez" || x === "al final")
        .sort(),
    ).toEqual(["al final", "una vez"]);
  });

  it("AU-119 AU-112 · a call whose other one waits an hour ends with it, also when the server stopped between the two", async () => {
    const s = store();
    const b = called(s, WAIT(60), CREATE("tras la hora"), BACK);
    const a = made(s, [BEGIN, CALL(b.id), CREATE(cite("$json.nota"), "yes", "Apuntar")]);
    ok(a.publish());
    const clock = scheduler(s);
    const r = await ran(s, a.id, a.step("Empieza"));
    vi.setSystemTime(NOW + HOUR);
    await clock.at(NOW + HOUR);
    expect(states(s, b.id)).toEqual(["done"]);
    expect(ok(runView(s, a.id, r.id)).run.state).toBe("done");
    expect(notes(s).filter((x) => x === "tras la hora")).toHaveLength(2);
    // The other one was cut by a restart as it went on: its caller hears of it at the first tick, and fails.
    const again = await ran(s, a.id, a.step("Empieza"));
    s.journal.resumeAutomationRun(`${again.id}.1`);
    interruptRuns(s);
    await clock.at(NOW + HOUR + MINUTE);
    expect(ok(runView(s, a.id, again.id)).run).toMatchObject({
      state: "failed",
      error: { failure: { code: "call.failed" } },
    });
  });

  it("AU-119 AU-103 · what the other one gave back is kept while its caller still waits on it", async () => {
    const s = store();
    const b = called(s, WAIT(60), BACK);
    const a = made(s, [BEGIN, CALL(b.id)]);
    ok(a.publish());
    const r = await ran(s, a.id, a.step("Empieza"));
    s.journal.endAutomationRun(`${r.id}.1`, {
      state: "done",
      ended: NOW,
      ms: 1,
      step: null,
      error: null,
      line: null,
    });
    const rule = { keep: 0, since: NOW + HOUR, tests: 0, now: NOW, batch: 100 };
    s.journal.pruneAutomationRuns(b.id, rule);
    expect(s.journal.automationRun(`${r.id}.1`)?.pruned).toBeNull();
    s.journal.dropAutomationWait(r.id);
    s.journal.pruneAutomationRuns(b.id, rule);
    expect(s.journal.automationRun(`${r.id}.1`)?.pruned).toBe(NOW);
  });
});

describe("«Falla una automatización» (AU-118)", () => {
  const noted = CREATE({
    expr: "{{ $json.name }} · {{ $json.step }} · {{ $json.reason }}",
  });

  it("AU-118 · it starts with which one failed, in which step and why, in Boni's words and never the step's text", async () => {
    const s = store();
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    const h = made(s, [HEARS(), noted]);
    ok(h.publish());
    const r = await ran(s, bad.id, bad.step("Empieza"));
    expect(ok(runsOf(s, h.id, {})).runs[0]).toMatchObject({
      state: "done",
      startedBy: "failure",
      from: { automation: bad.id, run: r.id },
    });
    expect(notes(s)).toContain("Revisar pedidos · Falla · lo paró «Parar con error»");
    expect(JSON.stringify(notes(s))).not.toContain("texto que nadie más dice");
    // One that ends well starts nothing.
    const good = made(s, [BEGIN, CREATE("bien")]);
    ok(good.publish());
    await ran(s, good.id, good.step("Empieza"));
    expect(runs(s, h.id)).toHaveLength(1);
  });

  it("AU-118 · D-85 · a failure makes no chain: neither its own, nor another's this trigger started, nor one that one calls", async () => {
    const s = store();
    const inner = called(s, FAIL);
    const one = made(s, [HEARS(), CALL(inner.id)]);
    ok(one.publish());
    const two = made(s, [HEARS(), FAIL]);
    ok(two.publish());
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    await ran(s, bad.id, bad.step("Empieza"));
    // Both heard the first failure and failed too; nobody heard those.
    expect(states(s, one.id)).toEqual(["failed"]);
    expect(states(s, two.id)).toEqual(["failed"]);
    expect(states(s, inner.id)).toEqual(["failed"]);
    // They tell it as any that ran by itself.
    expect(ok(runsOf(s, two.id, {})).runs[0]?.notice?.kind).toBe("failed");
  });

  it("AU-118 · a list hears only its own, also when another one calls them; «Todas» hears that failure once, from the caller", async () => {
    const s = store();
    const inner = called(s, FAIL);
    const caller = made(s, [BEGIN, CALL(inner.id)]);
    ok(caller.publish());
    const listed = made(s, [HEARS([inner.id]), CREATE("de la lista")]);
    ok(listed.publish());
    const all = made(s, [HEARS(), noted]);
    ok(all.publish());
    const other = made(s, [BEGIN, FAIL]);
    ok(other.publish());
    await ran(s, caller.id, caller.step("Empieza"));
    expect(runs(s, listed.id)).toHaveLength(1);
    expect(ok(runsOf(s, all.id, {})).runs.map((r) => r.from?.automation)).toEqual([caller.id]);
    expect(notes(s)).toContain("Revisar pedidos · Llamar · la automatización que llama falló");
    await ran(s, other.id, other.step("Empieza"));
    expect(runs(s, listed.id)).toHaveLength(1);
    expect(runs(s, all.id)).toHaveLength(2);
  });

  it("AU-118 · an hour that did not run, and a run a restart cut, are heard too; the last once the server is up", async () => {
    const s = store();
    const bad = made(s, [SCHEDULE(), CREATE("a su hora")]);
    ok(bad.publish());
    const h = made(s, [HEARS([bad.id]), CREATE(cite("$json.reason"))]);
    ok(h.publish());
    const clock = scheduler(s);
    await clock.at(NOW);
    expect(missRun(s, bad.id, bad.step("A su hora"), NOW - HOUR)).toBe(true);
    await settled(s);
    expect(notes(s)).toContain("no corrió a su hora: Boni estaba apagado");
    const again = store();
    const cut = made(again, [BEGIN, CREATE("a medias")]);
    ok(cut.publish());
    const hears = made(again, [HEARS(), CREATE(cite("$json.reason"))]);
    ok(hears.publish());
    again.journal.createAutomationRun({
      id: "r_cortada",
      automation: cut.id,
      version: 1,
      test: false,
      state: "running",
      trigger: cut.step("Empieza"),
      fields: "{}",
      startedBy: "user",
      device: null,
      retryOf: null,
      at: NOW,
      started: NOW,
      doc: null,
    });
    interruptRuns(again);
    expect(runs(again, hears.id)).toEqual([]);
    await scheduler(again).at(NOW + 15_000);
    expect(notes(again)).toContain("se cortó: Boni se apagó mientras corría");
    // Once.
    await scheduler(again).at(NOW + MINUTE);
    expect(runs(again, hears.id)).toHaveLength(1);
  });

  it("AU-118 · it is not started by hand, «Reintentar» gives it the same failure, and «Probar» the last one", async () => {
    const s = store();
    const h = made(s, [HEARS(), CREATE({ expr: "{{ $json.name }} en {{ $json.step }}" })]);
    ok(h.publish());
    const trigger = h.step("Oye");
    expect(await startRun(s, h.id, { trigger, fields: { name: "Falsa" } }, OWNER)).toEqual({
      refused: "invalid",
      problems: [],
    });
    const sample = ok(await testAutomation(s, h.id, { trigger, fields: {} }, OWNER));
    expect(sample.state).toBe("done");
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    await ran(s, bad.id, bad.step("Empieza"));
    const [first] = runs(s, h.id);
    const again = ok(await retryRun(s, h.id, first?.id ?? "", {}, OWNER));
    await settled(s);
    expect(again.run.startedBy).toBe("failure");
    expect(notes(s).filter((x) => x === "Revisar pedidos en Falla")).toHaveLength(2);
    const t = ok(await testAutomation(s, h.id, { trigger, fields: {} }, OWNER));
    expect(t.state).toBe("done");
    const row = s.journal.automationTestRows(h.id, trigger, "main", 0, 1)[0];
    expect(row).toMatchObject({ json: { step: "Falla", automation: bad.id } });
  });

  it("AU-118 · it hears no test, nothing cancelled and nothing repeated by hand of what a failure started; «Probar» takes none of those", async () => {
    const s = store();
    const inner = called(s, FAIL);
    const first = made(s, [HEARS(), CALL(inner.id)]);
    ok(first.publish());
    const waits = made(s, [BEGIN, WAIT(60)]);
    ok(waits.publish());
    const h = made(s, [HEARS(), noted]);
    ok(h.publish());
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    ok(await testAutomation(s, bad.id, { trigger: bad.step("Empieza"), fields: {} }, OWNER));
    await ran(s, waits.id, waits.step("Empieza"));
    ok(setEnabled(s, waits.id, false, OWNER));
    await settled(s);
    expect(states(s, waits.id)).toEqual(["cancelled"]);
    expect(runs(s, h.id)).toEqual([]);
    const r = await ran(s, bad.id, bad.step("Empieza"));
    expect(runs(s, h.id)).toHaveLength(1);
    // Later than that one: the called one, started by a failure, repeated by his hand, and it fails again.
    vi.setSystemTime(NOW + MINUTE);
    const [was] = runs(s, inner.id);
    ok(await retryRun(s, inner.id, was?.id ?? "", {}, OWNER));
    await settled(s);
    expect(states(s, inner.id)).toEqual(["failed", "failed"]);
    expect(runs(s, h.id)).toHaveLength(1);
    const trigger = h.step("Oye");
    ok(await testAutomation(s, h.id, { trigger, fields: {} }, OWNER));
    const row = s.journal.automationTestRows(h.id, trigger, "main", 0, 1)[0];
    expect(row).toMatchObject({ json: { run: r.id } });
  });

  it("AU-118 · with its run under way when others fail, each failure waits its turn and none is lost", async () => {
    const s = store();
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    const h = made(s, [HEARS(), CREATE(cite("$json.run"))]);
    ok(h.publish());
    const trigger = bad.step("Empieza");
    const going = [];
    for (let i = 0; i < 3; i++) going.push(startRun(s, bad.id, { trigger, fields: {} }, OWNER));
    await Promise.all(going);
    await settled(s);
    const failed = runs(s, bad.id).map((r) => r.id);
    expect(notes(s)).toEqual(expect.arrayContaining(failed));
    expect(states(s, h.id)).toEqual(failed.map(() => "done"));
  });

  it("AU-118 · a flood of failures starts it so many times a minute and no more", async () => {
    const s = store();
    const bad = made(s, [BEGIN, FAIL]);
    ok(bad.publish());
    const h = made(s, [HEARS(), TRASH("nada", "yes")]);
    ok(h.publish());
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < FAILURE_STARTS + 5; i++) await ran(s, bad.id, bad.step("Empieza"));
    expect(quiet).toHaveBeenCalledTimes(5);
    quiet.mockRestore();
    expect(runs(s, h.id)).toHaveLength(FAILURE_STARTS);
  });
});
