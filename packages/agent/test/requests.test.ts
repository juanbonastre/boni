import { afterEach, describe, expect, it, vi } from "vitest";
import { endFlowWaits, REQUEST_DAYS } from "../src/agent.ts";
import { createConversation, turnViews } from "../src/conversations.ts";
import { fakePlanner, ScriptedProvider } from "../src/providers.ts";
import { type Env, makeEnv, PERSONAL } from "./fixture.ts";

/**
 * Questions (docs/conversacion.md §3.4): they are the conversation's. Work with no turn asks nothing (an automation asks
 * with its own «Preguntar», AU-125), and what still waited on the engine of before is closed (AU-226).
 */
let env: Env;
afterEach(() => env?.close());

const lit = (v: string | number | boolean | null) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const DAY = 24 * 60 * 60_000;

/** A plan that asks, then creates a task with the answer. */
const plan = {
  version: 1,
  steps: [
    { id: "q", op: "ask", control: "text", prompt: lit("¿Qué título le pongo?") },
    {
      id: "c",
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), ref("$q")] } },
    },
  ],
};

describe("work with no turn asks nothing", () => {
  it("a plan that would ask stops there, with no card left in the Bandeja", async () => {
    env = makeEnv();
    const r = await env.agent(fakePlanner([])).background(plan);
    expect([r.status, r.error]).toEqual(["stopped", "ask-only-in-a-turn"]);
    expect(env.store.journal.requests()).toEqual([]);
    expect(env.store.journal.runState(r.run)).toBeNull();
  });
});

describe("what waited on the engine of before", () => {
  it("AU-226 · a store opened with a question of a flow, a flow by hand, a page's chat and a proposed flow waiting closes them as «Caducada», once, and leaves a turn's own question waiting", async () => {
    env = makeEnv();
    const now = Date.UTC(2026, 9, 24, 9);
    const { journal } = env.store;
    const agent = env.agent(fakePlanner([plan, plan, plan]), undefined, { now: () => now });
    const talk = createConversation(env.store, { now });
    const turn = async () => {
      const r = await agent.turn({
        text: "apunta una tarea",
        origin: PERSONAL,
        conversation: talk,
      });
      expect(r.status).toBe("waiting");
      return r.run;
    };
    // Kept as that engine kept them: the state of a run that waits, with what made it a flow's.
    const kept = (run: string, more: object) =>
      journal.saveRunState(run, { ...(journal.runState(run) as object), ...more }, now);
    const own = await turn();
    const byHand = await turn();
    kept(byHand, { flowRun: true });
    const chat = await turn();
    kept(chat, { chat: { flow: "chat-gastos", instructions: "", scope: {} } });
    journal.startRun({
      id: "r_flujo",
      turn: null,
      origin: "background",
      device: null,
      started: now,
      flow: "avisos",
      flowVersion: 1,
    });
    journal.saveRunState("r_flujo", { origin: { kind: "background", trust: "personal" } }, now);
    journal.addRequest({
      id: "p_flujo",
      run: "r_flujo",
      view: { kind: "ask", id: "p_flujo" },
      created: now,
      expires: now + REQUEST_DAYS * DAY,
    });
    journal.addProposal({
      id: "pr_flujo",
      run: "r_flujo",
      tool: "flows.save",
      args: { values: {}, origins: [] },
      view: {},
      sources: [],
      created: now,
    });
    expect(endFlowWaits(env.store, now)).toBe(4);
    expect(journal.request("p_flujo")?.status).toBe("expired");
    expect(journal.proposal("pr_flujo")?.status).toBe("stale");
    for (const run of ["r_flujo", byHand, chat]) {
      expect(journal.run(run)?.status, run).toBe("stopped:run-expired");
      expect(journal.runState(run), run).toBeNull();
    }
    // The conversation says so of its turns; the one that is no flow's goes on waiting, and is answered.
    const said = turnViews(env.store, talk).map((t) => [t.run, t.status, t.error]);
    expect(said).toContainEqual([byHand, "stopped", "run-expired"]);
    expect(said).toContainEqual([chat, "stopped", "run-expired"]);
    expect(said).toContainEqual([own, "waiting", null]);
    expect(endFlowWaits(env.store, now)).toBe(0);
    const again = env.agent(fakePlanner([]), undefined, { now: () => now });
    const ask = turnViews(env.store, talk).find((t) => t.run === own)?.pending;
    const done = await again.answer(own, ask?.id ?? "", { text: "Pagar el IBI" });
    expect(done.status).toBe("done");
  });
});

/** A classify that may ask (mail's collection, decided 2026-10-24): the answer of the decider decides when to. */
const classify = {
  version: 1,
  steps: [
    {
      id: "c",
      op: "read",
      reader: "classify",
      input: lit("Entrega de actas del segundo parcial antes del viernes"),
      params: {
        options: { fn: "list", args: [lit("Docencia"), lit("Gestiones")] },
        ask: lit("¿A qué colección va «Entrega de actas»?"),
      },
    },
    {
      id: "n",
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), ref("$c.choice")] } },
    },
  ],
};
const jev = (c: [string, number], r: [string, number]) =>
  new ScriptedProvider("jev", () => ({
    c: { choice: c[0], confidence: c[1] },
    r: { choice: r[0], confidence: r[1] },
  }));
const titled = (e: Env, id: string) =>
  JSON.stringify(e.store.journal.proposal(id)?.args).match(/"value":"(Docencia|Gestiones)"/)?.[1];

describe("classify asks the owner only when the decider is unsure", () => {
  const ASK = { text: "¿a qué colección va?", origin: PERSONAL };
  const made = () =>
    env.store
      .list("t_tarea")
      .map((s) => s.entity.values.f_titulo)
      .filter((t) => t === "Docencia" || t === "Gestiones");

  it("the decider disagrees with itself: the owner chooses, and no model is called again", async () => {
    env = makeEnv();
    const reader = new ScriptedProvider("fake", () => ({ choice: "Gestiones" }));
    const decider = jev(["Docencia", 0.9], ["Gestiones", 0.8]);
    const a = env.agent(fakePlanner([classify]), reader, { decider });
    const r = await a.turn(ASK);
    expect(r.status).toBe("waiting");
    if (r.pending?.kind !== "ask") throw new Error("expected a question");
    expect(r.pending.options.map((o) => (o.t === "v" ? o.value : null))).toEqual([
      "Docencia",
      "Gestiones",
    ]);
    expect(reader.requests).toHaveLength(0);
    const done = await a.answer(r.run, r.pending.id, { choice: 0 }, { trust: "personal" });
    expect(done.status).toBe("done");
    expect(made()).toEqual(["Docencia"]);
    expect(decider.requests).toHaveLength(1);
    expect(reader.requests).toHaveLength(0);
  });

  it("not confident enough is unsure too; sure, it decides alone", async () => {
    env = makeEnv();
    const reader = new ScriptedProvider("fake", () => ({ choice: "Docencia" }));
    const low = await env
      .agent(fakePlanner([classify]), reader, {
        decider: jev(["Gestiones", 0.5], ["Gestiones", 0.9]),
      })
      .turn(ASK);
    expect(low.status).toBe("waiting");
    const sure = await env
      .agent(fakePlanner([classify]), reader, {
        decider: jev(["Gestiones", 0.9], ["Gestiones", 0.7]),
      })
      .turn(ASK);
    expect(sure.status).toBe("done");
    expect(made()).toEqual(["Gestiones"]);
    // With no turn there is nobody to ask: the reader decides.
    const alone = await env
      .agent(fakePlanner([]), reader, { decider: jev(["Gestiones", 0.5], ["Gestiones", 0.9]) })
      .background(classify);
    expect(alone.status).toBe("done");
    expect(titled(env, alone.proposals[0] as string)).toBe("Docencia");
    expect(env.store.journal.requests()).toEqual([]);
  });

  it("each choice is a decision with its confidence, judged by what the owner does with the proposal (docs/fiabilidad.md)", async () => {
    env = makeEnv();
    const reader = new ScriptedProvider("fake", () => ({ choice: "Docencia" }));
    const a = env.agent(fakePlanner([]), reader, {
      decider: jev(["Gestiones", 0.9], ["Gestiones", 0.7]),
    });
    const sure = await a.background(classify);
    const [d] = env.store.journal.decisionsOf(sure.run);
    expect(d).toMatchObject({ area: "choice", cost: "A", p: 0.7, outcome: "do", result: null });
    expect(d?.detail).toEqual({ options: 2, choice: "Gestiones" });
    // The owner moves the proposal to another collection: the choice was wrong. An acceptance that makes nothing (a
    // contact has no «titulo») is no decision: the proposal waits again, unjudged (task 93).
    const id = sure.proposals[0] as string;
    const failed = await a.acceptProposal(id, "personal", { type: "contacto" });
    expect(failed.status).toBe("stopped");
    expect(env.store.journal.proposal(id)?.status).toBe("pending");
    expect(env.store.journal.decisionsOf(sure.run)[0]?.result).toBeNull();
    await a.acceptProposal(id, "personal", {
      type: "contacto",
      values: { titulo: null, nombre: "Entrega de actas" },
    });
    expect(env.store.journal.proposal(id)?.status).toBe("accepted");
    expect(env.store.journal.decisionsOf(sure.run)[0]?.result).toBe("wrong");
    // Unsure: asked, and never judged (the owner chose).
    const unsure = await env
      .agent(fakePlanner([]), reader, { decider: jev(["Docencia", 0.9], ["Gestiones", 0.8]) })
      .background(classify);
    expect(env.store.journal.decisionsOf(unsure.run)[0]).toMatchObject({ p: 0, outcome: "ask" });
  });

  it("with the decider down, or a plan that does not ask, the reader chooses as before", async () => {
    env = makeEnv();
    const reader = new ScriptedProvider("fake", () => ({ choice: "Gestiones" }));
    const down = new ScriptedProvider("jev", () => {
      throw Object.assign(new Error("x"), { code: "http-529" });
    });
    const r = await env.agent(fakePlanner([]), reader, { decider: down }).background(classify);
    expect(r.status).toBe("done");
    expect(titled(env, r.proposals[0] as string)).toBe("Gestiones");
    const quiet = structuredClone(classify);
    delete (quiet.steps[0] as { params: { ask?: unknown } }).params.ask;
    const q = await env
      .agent(fakePlanner([]), reader, { decider: jev(["Docencia", 0.9], ["Gestiones", 0.9]) })
      .background(quiet);
    expect(q.status).toBe("done");
    expect(env.store.journal.requests("pending")).toEqual([]);
  });
});

describe("the month's budget (Modelos)", () => {
  it("at the limit, background work calls no model; the owner's own requests go on", async () => {
    env = makeEnv();
    const reader = new ScriptedProvider("fake", () => ({ choice: "Gestiones" }));
    const planner = fakePlanner([
      {
        version: 1,
        steps: [{ id: "r", op: "reply", component: "text", data: { template: lit("Hola") } }],
      },
    ]);
    const a = env.agent(planner, reader, { overBudget: () => true });
    const quiet = structuredClone(classify);
    delete (quiet.steps[0] as { params: { ask?: unknown } }).params.ask;
    const bg = await a.background(quiet);
    expect([bg.status, bg.error]).toEqual(["stopped", "P13-month-budget"]);
    expect(bg.notices).toContainEqual({ code: "budget" });
    expect(reader.requests).toHaveLength(0);
    const turn = await a.turn({ text: "hola", origin: { kind: "turn", trust: "personal" } });
    expect(turn.status).toBe("done");
  });

  it("AU-226 · one that fails halfway is closed whole at the next opening, never left running", () => {
    env = makeEnv();
    const now = Date.UTC(2026, 9, 24, 9);
    const { journal } = env.store;
    const run = "r_flujo";
    journal.startRun({ id: run, turn: null, origin: "background", device: null, started: now });
    journal.saveRunState(run, { origin: { kind: "background", trust: "personal" } }, now);
    const finish = vi.spyOn(journal, "finishRun").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    const { store } = env;
    expect(() => endFlowWaits(store, now)).toThrow("disk full");
    expect(journal.runState(run)).not.toBeNull();
    expect(endFlowWaits(store, now)).toBe(1);
    expect(journal.run(run)?.status).toBe("stopped:run-expired");
    finish.mockRestore();
  });
});
