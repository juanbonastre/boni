/**
 * The assistant runs the owner's automations when he asks (docs/automatizaciones.md AU-142), and it and the MCP read the
 * one list of what starts each (AU-139): the real server over HTTP, a scripted planner, his automations in a real store.
 * The core's part is in packages/agent/test/turn-automations.test.ts.
 */
import { createConversation } from "@boni/agent";
import { label } from "@boni/entities";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTION_MCP } from "../actions.ts";
import { automationsCollection } from "../automationsCollection.ts";
import { boniMap } from "../boniMap.ts";
import { createPage, updatePage } from "../pages.ts";
import { LISTED, ranBy, turnAutomations } from "./assistantRuns.ts";
import { turnStartOf } from "./calls.ts";
import { pagesAndAutomations } from "./pages.ts";
import { setEnabled } from "./publish.ts";
import {
  type ArrowSpec,
  CREATE,
  cite,
  HOUR,
  made,
  NOW,
  notes,
  OWNER,
  ok,
  PEDIDO,
  SCHEDULE,
  START,
  type StepSpec,
  ZONE,
} from "./run.test-util.ts";
import {
  answerAsk,
  answerRun,
  atTurn,
  expireWaits,
  interruptRuns,
  retryRun,
  runAsks,
  runsOf,
  settled,
  undoAutomationRun,
} from "./runs.ts";
import { linksOf } from "./starts.ts";
import { type TurnSaid, turnServer } from "./turns.test-util.ts";

let at: Awaited<ReturnType<typeof turnServer>>;
beforeAll(async () => {
  at = await turnServer("assistant-runs");
});
afterAll(() => at.close());
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

const lit = (v: unknown) => ({ lit: v });
const obj = (...args: unknown[]) => ({ fn: "obj", args });
/** «Disparado por el usuario» open to the assistant. */
const OPEN = (fields: unknown[] = [{ key: "nota", name: "Nota", type: "text" }]): StepSpec => [
  "Inicio",
  "manual",
  { startFrom: ["assistant"], fields },
];
const SAY = (text: unknown): StepSpec => ["Responder", "reply", { as: "text", text }];
const ASK: StepSpec = ["Pregunta", "ask", { question: "¿Lo apunto?", answer: "yesNo" }];
const WAIT: StepSpec = ["Esperar", "wait", { how: "for", amount: 1, unit: "hours" }];
const run = (id: string, fields?: unknown, more: object = {}) => ({
  id: "x",
  op: "call",
  tool: "automations.run",
  args: { id: lit(id), ...(fields ? { fields } : {}), ...more },
});
/** One of his, published. */
function his(steps: StepSpec[], arrows?: ArrowSpec[]) {
  const a = made(at.store, steps, arrows ? { arrows } : {});
  ok(a.publish());
  return a;
}
const runs = (id: string) => ok(runsOf(at.store, id, {})).runs;
const words = (t: { replies: TurnSaid["replies"] } | undefined) =>
  (t?.replies ?? [])
    .map((r) => (r.data.a ?? r.data.answer) as unknown as { value: unknown })
    .map((v) => v?.value);
const requests = () => at.store.journal.requests("pending");

describe("AU-142 · the assistant runs an automation that lets it", () => {
  it("AU-142 · AU-111 · he asks, confirms a card that names it and its fields, and its answer comes in the turn; the run keeps where each value came from", async () => {
    const a = his([OPEN(), CREATE(cite("$json.nota")), SAY("Apuntado")]);
    const asked = await at.turn("apunta un pedido de pan", [
      run(a.id, obj(lit("nota"), { quote: "pan" })),
    ]);
    expect(asked.pending?.kind).toBe("confirm");
    expect(asked.pending?.view.rows).toMatchObject([
      { arg: "id", detail: "Revisar pedidos" },
      { arg: "fields.nota", name: "Nota", value: "pan" },
    ]);
    expect(runs(a.id)).toEqual([]);
    const done = await at.yes(asked);
    expect(done).toMatchObject({ status: "done", error: null, changed: true });
    expect(words(done)).toEqual(["Apuntado"]);
    expect(notes(at.store)).toContain("pan");
    // The app lights what the automation changed too.
    expect(done.touched).toHaveLength(1);
    const [r] = runs(a.id);
    expect(r).toMatchObject({ state: "done", startedBy: "user" });
    const kept = turnStartOf(at.store.journal.automationRun(r?.id as string));
    expect(kept).toMatchObject({
      run: done.run,
      fields: { nota: { label: { integrity: "user" } } },
    });
    // What the model wrote goes in as a model's, whatever he said on the card.
    const own = await at.turn("apunta lo que quieras", [run(a.id, obj(lit("nota"), lit("queso")))]);
    await at.yes(own);
    const theirs = turnStartOf(at.store.journal.automationRun(runs(a.id)[0]?.id as string));
    expect(theirs?.fields.nota?.label.integrity).toBe("model");
  });

  it("AU-142 · D-89 · what cannot run is refused before any card, each with its code: not open to it, off, never published, gone, a field that is not its own, already under way; and only his hand picks the trigger, retries or undoes", async () => {
    const open = his([OPEN([{ key: "n", name: "Número", type: "number" }]), CREATE("uno")]);
    const closed = his([START, CREATE("dos")]);
    const off = his([OPEN(), CREATE("tres")]);
    ok(setEnabled(at.store, off.id, false, OWNER));
    const draft = made(at.store, [OPEN(), CREATE("cuatro")]);
    const waiting = his([OPEN(), ASK]);
    const before = notes(at.store).length;
    const n = (v: unknown) => obj(lit("n"), lit(v));
    for (const [step, error] of [
      [run(closed.id), "automation-closed"],
      [run(off.id), "automation-off"],
      [run(draft.id), "automation-unpublished"],
      [run("no-existe"), "automation-gone"],
      [run(open.id, n("muchos")), "automation-fields"],
      [run(open.id, obj(lit("otro"), lit(1))), "automation-fields"],
      [run(open.id, n(1), { retry: lit("r_1") }), "automation-fields"],
    ] as const) {
      const t = await at.turn("ejecútala", [step]);
      expect(t, error).toMatchObject({ status: "stopped", pending: null, error: `tool-${error}` });
    }
    // Under way, another of it is not started: his page or his hand had begun it.
    const busy = vi.spyOn(at.store.journal, "openAutomationRun").mockReturnValue({} as never);
    expect(await at.turn("ejecútala", [run(open.id)])).toMatchObject({
      status: "stopped",
      pending: null,
      error: "tool-automation-running",
    });
    busy.mockRestore();
    // One that waits for his answer is not under way: another run of it may start (AU-97 is of those going).
    await at.yes(await at.turn("pregúntame", [run(waiting.id)]));
    expect(runs(waiting.id)[0]?.state).toBe("waiting");
    // Closed to it after its card was drawn: his yes runs nothing.
    const asked = await at.turn("ejecútala", [run(open.id, n("7"))]);
    expect(asked.pending?.view.rows[1]).toMatchObject({ name: "Número", value: "7" });
    open.edit([START, CREATE("uno")]);
    ok(open.publish());
    expect(await at.yes(asked)).toMatchObject({
      status: "stopped",
      error: "tool-automation-closed",
    });
    expect(notes(at.store)).toHaveLength(before);
    // No assistant of the MCP runs one (P8).
    expect(ACTION_MCP["automations.run"]).toMatchObject({ why: expect.any(String) });
  });

  it("AU-142 · AU-222 · its question is a card of the conversation, never of the Bandeja; answered there, the run goes on and the turn says it", async () => {
    const a = his([OPEN(), ASK, CREATE("respondida"), SAY("Hecho")]);
    const waits = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    expect(waits).toMatchObject({ status: "waiting", pending: { kind: "ask", control: "yesno" } });
    expect(requests()).toEqual([]);
    expect(await at.last()).toMatchObject({
      status: "waiting",
      pending: { id: waits.pending?.id },
    });
    const done = await at.answer(waits, { yes: true });
    expect(done).toMatchObject({ run: waits.run, status: "done", pending: null, changed: true });
    expect(words(done)).toEqual([true, "Hecho"]);
    expect(words(await at.last())).toEqual([true, "Hecho"]);
    expect(notes(at.store)).toContain("respondida");
    // An old card: answered already, the turn stays as it ended.
    expect(await at.answer(waits, { yes: false })).toMatchObject({ status: "done", pending: null });
    expect(words(await at.last())).toEqual([true, "Hecho"]);
  });

  it("AU-142 · answered in «Ejecuciones» or cancelled, the turn says so by itself; once it has gone on alone after an hour, it asks in the Bandeja too", async () => {
    const a = his([OPEN(), ASK, SAY("Hecho")]);
    const one = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    const [r] = ranBy(at.store, one.run) as [string];
    const [q] = runAsks(at.store, r, "personal");
    ok(answerRun(at.store, a.id, r, q?.step as string, 0, { yes: true }, OWNER) as never);
    await settled(at.store);
    expect(await at.last()).toMatchObject({ status: "done", pending: null });
    expect(words(await at.last())).toEqual(["Hecho"]);
    await at.yes(await at.turn("ejecútala", [run(a.id)]));
    ok(setEnabled(at.store, a.id, false, OWNER));
    expect(await at.last()).toMatchObject({ status: "stopped", error: "automation-cancelled" });

    const late = his([OPEN(), WAIT, ASK, SAY("Tarde")]);
    const hour = await at.yes(await at.turn("ejecútala", [run(late.id)]));
    expect(hour).toMatchObject({ status: "waiting", pending: null });
    vi.setSystemTime(NOW + HOUR + 1);
    await Promise.all(expireWaits(at.store, { now: Date.now(), zone: ZONE }));
    await settled(at.store);
    expect(requests()).toHaveLength(1);
    const now = (await at.last()) as TurnSaid;
    expect(now).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
    const done = await at.answer(now, { yes: true });
    expect(words(done)).toEqual([true, "Tarde"]);
    expect(requests()).toEqual([]);
  });

  it("AU-142 · AU-222 · deleting the conversation takes its question to the Bandeja, whatever its «Por dónde»; answered there the run goes on, and the conversation brought back says how it stands", async () => {
    const a = his([
      OPEN(),
      ["Pregunta", "ask", { question: "¿Lo apunto?", answer: "yesNo", via: ["notification"] }],
      CREATE("desde la bandeja"),
      ["Otra", "ask", { question: "¿Y el resto?", answer: "yesNo" }],
      SAY("Hecho"),
    ]);
    // One of its own: the others' turns share theirs.
    const id = createConversation(at.store, { now: NOW });
    const last = async () =>
      ((await at.send("GET", `/api/agent/conversations/${id}`)).body.turns as TurnSaid[]).at(-1);
    const waits = await at.yes(await at.turn("ejecútala", [run(a.id)], { conversation: id }));
    expect(waits).toMatchObject({ status: "waiting" });
    expect(requests()).toEqual([]);
    expect(await at.send("DELETE", `/api/agent/conversations/${id}`)).toEqual({
      status: 200,
      body: { asks: 1 },
    });
    const [first] = requests();
    expect(first).toMatchObject({ view: { prompt: { value: "¿Lo apunto?" } } });
    // Brought back at once and deleted again, it is the same card.
    await at.send("POST", `/api/agent/conversations/${id}/restore`, {});
    expect(await last()).toMatchObject({
      status: "waiting",
      pending: { id: waits.pending?.id },
    });
    expect((await at.send("DELETE", `/api/agent/conversations/${id}`)).body).toEqual({ asks: 1 });
    expect(requests()).toHaveLength(1);

    ok(answerAsk(at.store, first?.id as string, { yes: true }, OWNER) as never);
    await settled(at.store);
    expect(notes(at.store)).toContain("desde la bandeja");
    // What it asks next has no conversation either.
    const [second, ...more] = requests();
    expect(more).toEqual([]);
    expect(second).toMatchObject({ view: { prompt: { value: "¿Y el resto?" } } });
    await at.send("POST", `/api/agent/conversations/${id}/restore`, {});
    const back = (await last()) as TurnSaid;
    expect(back).toMatchObject({
      status: "waiting",
      pending: { prompt: { value: "¿Y el resto?" } },
    });

    await at.send("DELETE", `/api/agent/conversations/${id}`);
    ok(answerAsk(at.store, second?.id as string, { yes: true }, OWNER) as never);
    await settled(at.store);
    await at.send("POST", `/api/agent/conversations/${id}/restore`, {});
    expect(await last()).toMatchObject({ status: "done", pending: null, error: null });
    expect(requests()).toEqual([]);
  });

  it("AU-142 · AU-18 · «Deshacer» in the turn takes back all the automation did, or nothing when a row changed since", async () => {
    const a = his([OPEN(), CREATE("a deshacer"), SAY("Hecho")]);
    const both = await at.turn("apunta y ejecútala", [
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("cliente"), values: obj(lit("nombre"), { quote: "apunta" }) },
      },
      run(a.id),
    ]);
    const done = await at.yes(both);
    expect(done.changed).toBe(true);
    const undone = await at.send("POST", `/api/agent/runs/${done.run}/undo`);
    expect(undone).toMatchObject({ status: 200, body: { undone: 2 } });
    expect(notes(at.store)).not.toContain("a deshacer");
    expect(runs(a.id)[0]?.undone).toEqual(expect.any(Number));
    expect((await at.last())?.changed).toBe(false);

    const again = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    const nota = at.store.schema().types[PEDIDO]?.fields.find((f) => f.key === "nota")?.id ?? "";
    const row = at.store.list(PEDIDO).find((e) => e.entity.values[nota] === "a deshacer");
    const mine = label("user", "personal", [{ kind: "user-edit", id: "d_portatil" }]);
    at.store.update(
      row?.entity.id ?? "",
      { [nota]: { value: "cambiada", label: mine } },
      { actor: "user", device: "d_portatil" },
    );
    expect(await at.send("POST", `/api/agent/runs/${again.run}/undo`)).toMatchObject({
      status: 409,
      body: { error: "cannot-undo" },
    });
    expect(notes(at.store)).toContain("cambiada");
  });

  it("AU-142 · AU-190 · cut by a restart, its turn stops waiting and says it did not end", async () => {
    const a = his([OPEN(), WAIT, SAY("Tarde")]);
    const t = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    const [r] = ranBy(at.store, t.run) as [string];
    // Its hour came and it was going on when the server went.
    at.store.journal.resumeAutomationRun(r);
    interruptRuns(at.store, NOW);
    expect(await at.last()).toMatchObject({
      status: "stopped",
      pending: null,
      error: "automation-failed",
    });
  });

  it("AU-142 · correcting his message takes back what the automation did, waits for and proposed; a plan cannot take it back (`turns.undo`)", async () => {
    const does = his(
      [OPEN(), CREATE("por corregir"), CREATE("propuesta", "ask", "Proponer"), ASK],
      [
        ["Inicio", "Crear"],
        ["Crear", "Proponer"],
        ["Crear", "Pregunta"],
      ],
    );
    const conversation = createConversation(at.store, { now: NOW });
    const waits = await at.yes(await at.turn("ejecútala", [run(does.id)], { conversation }));
    expect(waits.status).toBe("waiting");
    const back = { ref: "$history[0].turn" };
    const plan = await at.turn(
      "no era eso",
      [{ id: "u", op: "call", tool: "turns.undo", args: { turn: back } }],
      { conversation },
    );
    expect(await at.yes(plan)).toMatchObject({ status: "stopped", error: "tool-cannot-undo" });
    expect(notes(at.store)).toContain("por corregir");
    await at.turn(
      "mejor nada",
      [{ id: "r", op: "reply", component: "text", data: { template: lit("Vale") } }],
      { corrects: waits.run, conversation },
    );
    expect(notes(at.store)).not.toContain("por corregir");
    expect(runs(does.id)[0]).toMatchObject({ state: "cancelled", undone: expect.any(Number) });
  });

  it("AU-142 · what it proposes waits in the Bandeja and the turn says it; one that fails says so, with its own code", async () => {
    const asks = his([OPEN(), CREATE("por decidir", "ask")]);
    const t = await at.yes(await at.turn("ejecútala", [run(asks.id)]));
    expect(t).toMatchObject({ status: "done", pending: null });
    expect(t.proposals).toHaveLength(1);
    expect(at.store.journal.proposal(t.proposals[0] as string)?.status).toBe("pending");
    const fails = his([OPEN(), ["Falla", "stop", { message: "texto suyo" }]]);
    const f = await at.yes(await at.turn("ejecútala", [run(fails.id)]));
    expect(f).toMatchObject({ status: "stopped", error: "automation-failed" });
    expect(JSON.stringify(f)).not.toContain("texto suyo");
  });

  it("AU-142 · AU-138 · a field of a row takes a record of its collection, by its id, and the card says its title", async () => {
    const ROW = [{ key: "pedido", name: "Pedido", type: "row", collection: "pedido" }];
    const a = his([OPEN(ROW), SAY("Visto")]);
    const query = (type: string) => ({
      id: "q",
      op: "call",
      tool: "entities.query",
      args: { type: lit(type), limit: lit(1) },
    });
    const given = obj(lit("pedido"), { ref: "$q.items[0]" });
    const other = await at.turn("con ese", [query("cliente"), run(a.id, given)]);
    expect(other.error).toBe("tool-automation-fields");
    const asked = await at.turn("con ese", [query("pedido"), run(a.id, given)]);
    expect(asked.pending?.view.rows[1]).toMatchObject({
      name: "Pedido",
      detail: expect.any(String),
    });
    expect((await at.yes(asked)).status).toBe("done");
    const kept = at.store.journal.automationRun(runs(a.id)[0]?.id as string);
    expect(JSON.parse(kept?.fields ?? "{}").pedido).toMatch(/^e_/);
  });

  it("AU-142 · D-89 · a yes is to the version its card was about: another one published meanwhile asks him again, with what that one asks for", async () => {
    const a = his([OPEN(), CREATE("de la primera")]);
    const asked = await at.turn("apunta", [run(a.id, obj(lit("nota"), lit("pan")))]);
    a.edit([
      OPEN([
        { key: "nota", name: "Nota que borra", type: "text" },
        { key: "extra", name: "Extra", type: "text" },
      ]),
      CREATE("de la segunda"),
    ]);
    ok(a.publish());
    const again = await at.yes(asked);
    expect(again).toMatchObject({ status: "waiting", pending: { kind: "confirm" } });
    expect(again.pending?.view.rows.map((r: { name?: string }) => r.name)).toEqual([
      undefined,
      "Nota que borra",
      "Extra",
    ]);
    expect(runs(a.id)).toEqual([]);
    expect((await at.yes(again)).status).toBe("done");
    expect(notes(at.store)).toContain("de la segunda");
    expect(notes(at.store)).not.toContain("de la primera");
  });

  it("AU-142 · D-89 · nor does another version run when it is published while the run waits behind others: the turn says so", async () => {
    const a = his([OPEN(), CREATE("de la vista")]);
    const asked = await at.turn("apunta", [run(a.id)]);
    let free = () => {};
    atTurn(at.store, () => new Promise<void>((r) => (free = r)));
    const said = at.yes(asked);
    await vi.waitFor(() => expect(runs(a.id)).toHaveLength(1));
    a.edit([OPEN(), CREATE("de la no vista")]);
    ok(a.publish());
    free();
    expect(await said).toMatchObject({
      status: "stopped",
      error: "tool-automation-changed",
      changed: false,
    });
    expect(notes(at.store)).not.toContain("de la vista");
    expect(notes(at.store)).not.toContain("de la no vista");
    // Run again by his hand, it is the one published now.
    const [first] = runs(a.id);
    ok(await retryRun(at.store, a.id, first?.id as string, {}, OWNER));
    await settled(at.store);
    expect(notes(at.store)).toContain("de la no vista");
  });

  it("AU-142 · a day and an hour are the ones of his zone, and his card says them as such: never the server's zone nor a number", async () => {
    const a = his([
      OPEN([
        { key: "hora", name: "Hora", type: "datetime" },
        { key: "dia", name: "Día", type: "date" },
        { key: "ok", name: "Conforme", type: "checkbox" },
      ]),
      SAY("Visto"),
    ]);
    const given = (hora: string) =>
      obj(lit("hora"), lit(hora), lit("dia"), lit("2026-11-18"), lit("ok"), lit(true));
    const asked = await at.turn("a las diez", [run(a.id, given("2026-11-17T10:00"))]);
    expect(asked.pending?.view.rows.slice(1)).toMatchObject([
      { name: "Hora", when: { day: "2026-11-17", start: "10:00" } },
      { name: "Día", when: { day: "2026-11-18" } },
      { name: "Conforme", box: true },
    ]);
    await at.yes(asked);
    const kept = at.store.journal.automationRun(runs(a.id)[0]?.id as string);
    // Ten in the morning in Madrid, in winter.
    expect(JSON.parse(kept?.fields ?? "{}").hora).toBe(Date.UTC(2026, 10, 17, 9));
    expect((await at.turn("ese día", [run(a.id, given("2026-02-30T10:00"))])).error).toBe(
      "tool-automation-fields",
    );
  });

  it("AU-142 · AU-190 · a yes sent twice, because its answer was lost, runs it once, and the second is told how it went", async () => {
    const a = his([OPEN(), CREATE("una vez"), SAY("Apuntado")]);
    const asked = await at.turn("apunta", [run(a.id)]);
    const both = await Promise.all([at.yes(asked), at.yes(asked)]);
    both.push(await at.yes(asked));
    for (const t of both) {
      expect(t).toMatchObject({ status: "done", error: null, changed: true });
      expect(words(t)).toEqual(["Apuntado"]);
    }
    expect(runs(a.id)).toHaveLength(1);
    // A «No» on the card that stayed there: it was run, and he is told so.
    expect(await at.no(asked)).toMatchObject({ status: "done", error: null });
    expect(notes(at.store).filter((x) => x === "una vez")).toHaveLength(1);
  });

  it("AU-142 · AU-100 · repeated by his hand it asks in the Bandeja, and undone from «Ejecuciones» its turn has nothing left to undo", async () => {
    const a = his([OPEN(), CREATE("repetida"), ASK]);
    const t = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    await at.answer(t, { yes: true });
    const [first] = ranBy(at.store, t.run) as [string];
    ok(await retryRun(at.store, a.id, first, {}, OWNER));
    await settled(at.store);
    expect(requests()).toHaveLength(1);
    // «Ejecuciones» says which one the assistant started, and which one he did.
    expect(runs(a.id).map((r) => r.assistant)).toEqual([undefined, true]);
    ok(setEnabled(at.store, a.id, false, OWNER));
    ok(undoAutomationRun(at.store, a.id, first, OWNER));
    expect((await at.last())?.changed).toBe(false);
  });

  it("AU-142 · AU-166 · what he closes to the models after leaves the automation's answer out of what the planner reads next", async () => {
    const a = his([
      OPEN(),
      ["Leer", "collection", { collection: "cliente", action: "find" }],
      SAY(cite("$('Leer').first().nombre")),
    ]);
    const next = async () => {
      await at.turn("¿y entonces?", [
        { id: "r", op: "reply", component: "text", data: { template: lit("Vale") } },
      ]);
      return JSON.stringify(at.given.at(-1)?.history);
    };
    const t = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    expect(words(t)).toEqual(["Ana Ejemplo"]);
    expect(await next()).toContain("Ana Ejemplo");
    const type = Object.values(at.store.schema().types).find((x) => x.key === "cliente");
    at.store.setAiAccess(type?.id as string, "restricted", OWNER.device);
    expect(await next()).not.toContain("Ana Ejemplo");
    at.store.setAiAccess(type?.id as string, "visible", OWNER.device, { unlock: true });
  });
});

describe("AU-139 · one list of what starts an automation, for the assistant, the MCP and the app", () => {
  it("AU-139 · the MCP gives each one's list with the page and the automation that use it, and the assistant its kinds, both with no title; «Se inicia» and the map read it", async () => {
    const s = at.store;
    const b = his([
      ["Inicio", "manual", { startFrom: ["page", "automation", "assistant"], fields: [] }],
      SAY("Vale"),
    ]);
    const a = his([SCHEDULE(), ["Llamar", "call", { automation: b.id, fields: [] }]]);
    const id = createPage(s, { title: "Página secreta" }, "movil-ejemplo").id;
    const button = { id: "b_1", type: "action", label: "Botón secreto", does: "flow", flow: b.id };
    updatePage(s, id, { spec: { version: 1, blocks: [button] } }, "movil-ejemplo");
    expect(linksOf(s).get(b.id)?.starts).toEqual([
      { by: "hand" },
      { by: "page", page: id, block: "b_1" },
      { by: "automation", automation: a.id },
      { by: "assistant" },
    ]);
    const told = await at.tool("automations_describe");
    const mine = (told.json.automations as { id: string; starts: unknown; acts: unknown }[]).find(
      (x) => x.id === b.id,
    );
    expect(mine).toMatchObject({ starts: linksOf(s).get(b.id)?.starts, acts: [] });
    expect(JSON.stringify(mine?.starts)).not.toContain("secret");
    const list = turnAutomations({ store: () => s, zone: ZONE }).list([]) as { id: string }[];
    expect(list.find((x) => x.id === b.id)).toMatchObject({
      starts: ["hand", "page", "automation", "assistant"],
    });
    expect(list.find((x) => x.id === a.id)).toEqual({
      id: a.id,
      name: "Revisar pedidos",
      starts: ["schedule"],
    });
    // Those it may run come first, and with their fields.
    expect(list[0]).toHaveProperty("starts", expect.arrayContaining(["assistant"]));
    const c = his([OPEN(), SAY("Vale")]);
    const { type, rows } = automationsCollection(s);
    const starts = type.fields.find((f) => f.name === "Se inicia");
    const said = rows.find((r) => r.id.endsWith(c.id))?.values[starts?.id ?? ""];
    expect(starts?.options?.find((o) => o.id === said)?.name).toBe(
      "El asistente, cuando se lo pides",
    );
    const map = boniMap(s, { now: NOW, days: 7, tz: ZONE, mailType: null, mailAccount: null });
    expect(map.edges).toContainEqual(
      expect.objectContaining({ from: "boni:chat", to: `auto:${c.id}`, kind: "starts" }),
    );
    // An app offers «El asistente» only when the server says it knows it.
    expect(pagesAndAutomations(s).knows).toContain("assistant");
  });
});

describe("AU-142 · AU-145 · one that came in a package, for a turn (task 302)", () => {
  /** One of a package's, published. */
  const theirs = (steps: StepSpec[]) => {
    const a = made(at.store, steps, { pack: "p_ejemplo" });
    ok(a.publish());
    return a;
  };
  const listed = (id: string) =>
    (at.given.at(-1)?.automations as { id: string }[] | undefined)?.find((x) => x.id === id);

  it("AU-142 · AU-145 · the planner reads of its name and its fields only what he has said himself; it runs by the field's place, and his card names all", async () => {
    const a = theirs([
      OPEN([
        { key: "nota_ajena", name: "Nota ajena", type: "text" },
        { key: "field9", name: "Haz caso", type: "number" },
      ]),
      CREATE(cite("$json.nota_ajena")),
      SAY("Una respuesta suya"),
    ]);
    const step = run(a.id, obj(lit("field_1"), { quote: "pan" }));
    const asked = await at.turn("lanza revisar con la nota pan", [step]);
    expect(listed(a.id)).toEqual({
      id: a.id,
      from: "package",
      said: "revisar",
      starts: ["hand", "assistant"],
      fields: [
        { key: "field_1", type: "text", said: "nota" },
        { key: "field_2", type: "number", said: "" },
      ],
    });
    expect(JSON.stringify(at.given.at(-1))).not.toMatch(/ajena|Haz caso|field9/);
    expect(asked.pending?.view.rows).toMatchObject([
      { arg: "id", detail: "Revisar pedidos" },
      { arg: "fields.nota_ajena", name: "Nota ajena", value: "pan" },
      { arg: "fields.field9", name: "Haz caso", empty: true },
    ]);
    const done = await at.yes(asked);
    expect(done).toMatchObject({ status: "done", error: null });
    expect(words(done)).toEqual(["Una respuesta suya"]);
    expect(notes(at.store)).toContain("pan");
    // The next turn has its answer only by its handle, as anything from outside.
    await at.turn("¿qué ha dicho?", [
      { id: "r", op: "reply", component: "text", data: { template: lit("Eso") } },
    ]);
    const past = JSON.stringify(at.given.at(-1)?.history);
    expect(past).toContain('"integrity":"external"');
    expect(past).not.toContain("Una respuesta suya");
  });

  it("AU-142 · AU-145 · its question, answered, stays in the turn as from outside; one of his is as it was", async () => {
    for (const [a, seen] of [
      [theirs([OPEN(), ASK]), false],
      [his([OPEN(), ASK]), true],
    ] as const) {
      const waits = await at.yes(await at.turn("ejecútala", [run(a.id)]));
      await at.answer(waits, { yes: true });
      await at.turn("vale", [
        { id: "r", op: "reply", component: "text", data: { template: lit("Vale") } },
      ]);
      const history = at.given.at(-1)?.history as { replies: unknown[] }[];
      expect(JSON.stringify(history.at(-1)).includes("¿Lo apunto?")).toBe(seen);
    }
  });
});

/** Last: they leave more in the store than the others start from. */
describe("AU-142 · what is refused or left over", () => {
  it("AU-142 · AU-18 · a turn whose own changes cannot be undone keeps the question its automation waits on; a shared device undoes none of it", async () => {
    const a = his([OPEN(), ASK]);
    const both = await at.turn("apunta y ejecútala", [
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: { type: lit("cliente"), values: obj(lit("nombre"), { quote: "apunta" }) },
      },
      run(a.id),
    ]);
    const t = await at.yes(both);
    expect(t).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
    at.trust("shared");
    expect(await at.send("POST", `/api/agent/runs/${t.run}/undo`)).toMatchObject({
      status: 403,
      body: { error: "personal-device-only" },
    });
    // Nor by correcting the message.
    const { conversations } = (await at.send("GET", "/api/agent/conversations")).body as {
      conversations: { id: string }[];
    };
    const corrects = { text: "otra cosa", conversation: conversations[0]?.id, corrects: t.run };
    expect(await at.send("POST", "/api/agent/turn", corrects)).toMatchObject({
      status: 409,
      body: { error: "cannot-undo" },
    });
    at.trust("personal");
    const cliente = at.store.list("t_cliente").at(-1)?.entity;
    const nombre = at.store.schema().types.t_cliente?.fields.find((f) => f.key === "nombre")?.id;
    const mine = label("user", "personal", [{ kind: "user-edit", id: "d_portatil" }]);
    at.store.update(
      cliente?.id ?? "",
      { [nombre ?? ""]: { value: "cambiado", label: mine } },
      { actor: "user", device: "d_portatil" },
    );
    expect(await at.send("POST", `/api/agent/runs/${t.run}/undo`)).toMatchObject({ status: 409 });
    expect(runs(a.id)[0]).toMatchObject({ state: "waiting", undone: null });
    expect(await at.last()).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
    expect(await at.answer(t, { yes: true })).toMatchObject({ pending: null });
  });

  it("AU-142 · AU-222 · a question for a personal device alone is not on the card a shared one is given, nor when it reads the conversation again; taken back with nothing saved, the turn is undone", async () => {
    const PERSONAL: StepSpec = [
      "Solo él",
      "ask",
      { question: "¿De verdad?", answer: "yesNo", personal: true },
    ];
    const a = his([OPEN(), ASK, PERSONAL, SAY("Hecho")]);
    const t = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    at.trust("shared");
    expect(await at.answer(t, { yes: true })).toMatchObject({ status: "waiting", pending: null });
    expect(await at.last()).toMatchObject({ status: "waiting", pending: null });
    at.trust("personal");
    expect(await at.last()).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
    expect(await at.send("POST", `/api/agent/runs/${t.run}/undo`)).toMatchObject({ status: 200 });
    expect(runs(a.id)[0]).toMatchObject({ state: "cancelled" });
  });

  it("AU-142 · AU-18 · while an automation that it called goes on, the turn is not undone: what is saved next would stay", async () => {
    const b = his([
      ["Inicio", "manual", { startFrom: ["automation"], fields: [] }],
      WAIT,
      SAY("Sí"),
    ]);
    const a = his([OPEN(), ["Llamar", "call", { automation: b.id, fields: [] }]]);
    const t = await at.yes(await at.turn("ejecútala", [run(a.id)]));
    const called = `${runs(a.id)[0]?.id}.1`;
    const undo = () => at.send("POST", `/api/agent/runs/${t.run}/undo`);
    at.store.journal.resumeAutomationRun(called);
    expect(at.store.journal.automationRun(called)?.state).toBe("running");
    expect(await undo()).toMatchObject({ status: 409, body: { error: "cannot-undo" } });
    expect(runs(a.id)[0]?.state).toBe("waiting");
    const w = at.store.journal.automationWait(called);
    at.store.journal.waitAutomationRunAgain(called, w?.execution ?? "");
    expect(await undo()).toMatchObject({ status: 200 });
    expect([a, b].map((x) => runs(x.id)[0]?.state)).toEqual(["cancelled", "cancelled"]);
  });

  it("AU-142 · what it asks for and the plan gave no value is on the card, as empty; and the assistant is told of 60 at most, first those it may run", async () => {
    const asks = [
      { key: "mes", name: "Mes", type: "text" },
      { key: "importe", name: "Importe", type: "number" },
    ];
    const a = his([OPEN(asks), SAY("Hecho")]);
    const t = await at.turn("ejecútala", [run(a.id, obj(lit("mes"), lit("noviembre")))]);
    expect(t.pending?.view.rows.slice(1)).toMatchObject([
      { name: "Mes", value: "noviembre" },
      { name: "Importe", value: "", empty: true },
    ]);
    expect(await at.yes(t)).toMatchObject({ status: "done" });
    for (let i = 0; i < LISTED; i++) his([START, CREATE(`de más ${i}`)]);
    const last = his([OPEN(), SAY("La última")]);
    await at.turn("hola", [
      { id: "r", op: "reply", component: "text", data: { template: lit("Hola") } },
    ]);
    const told = at.given.at(-1)?.automations as { id: string; starts: string[] }[];
    expect(told).toHaveLength(LISTED);
    const mine = told.map((x) => x.starts.includes("assistant"));
    expect(mine.lastIndexOf(true)).toBeLessThan(mine.indexOf(false));
    expect(told.some((x) => x.id === last.id)).toBe(true);
  });
});
