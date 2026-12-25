/**
 * AU-142 on the core's side (docs/automatizaciones.md §5.12): a turn runs one of the user's automations through the port
 * the server gives, as a call of effect `flow`: checked before his card and again on his yes, confirmed (P8), never by
 * something from outside (P16), its answers and its question in the turn.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { AutomationRan, TurnAutomations } from "../src/agent.ts";
import { createConversation, turnViews } from "../src/conversations.ts";
import { fakePlanner } from "../src/providers.ts";
import { ensureSystemTypes, ToolRegistry } from "../src/tools.ts";
import { codeLabel, deepLabel, leaf, plain, type Val } from "../src/values.ts";
import { type Env, makeEnv, PERSONAL, testRegistry } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());
const lit = (v: string | number | boolean | null) => ({ lit: v });

/** The tool as the server registers it: with no hand's service it only starts what the core lets. */
function registry() {
  const r = new ToolRegistry();
  for (const t of testRegistry().all()) r.register(t);
  r.register({
    name: "automations.run",
    effect: "flow",
    area: "flows",
    service: "automations",
    title: "Ejecutar automatización",
    describe: "Run an automation",
    args: {
      id: { role: "option", required: true, describe: "its id" },
      fields: { role: "content", describe: "its fields" },
    },
    run: (c, a) => c.flows.start(a.id as Val, a.fields),
  });
  return r;
}
const text = (words: string) => ({
  component: "text",
  data: { template: leaf("{a}", codeLabel("prueba")), a: leaf(words, codeLabel("prueba")) },
});
const ENDED: AutomationRan = {
  state: "done",
  run: "r_ejemplo",
  replies: [text("Mes cerrado")],
  proposals: [],
  ask: null,
  error: null,
};

/** A port that keeps what it is asked, over one automation of the user's. */
function port(
  o: {
    ran?: Partial<AutomationRan>;
    check?: () => string | null;
    version?: () => string;
    hold?: Promise<void>;
  } = {},
) {
  const started: { id: unknown; fields: unknown; val: Val | undefined; control: unknown }[] = [];
  const automations: TurnAutomations = {
    list: () => [
      { id: "cierre", name: "Cerrar el mes", starts: ["hand", "assistant"] },
      { id: "copia", name: "Copia", starts: ["schedule"] },
    ],
    check: (args) => {
      const error = o.check?.();
      return error ? { error } : { args: { ...args }, shown: o.version?.() ?? "1" };
    },
    card: () => ({ id: { detail: "Cerrar el mes" }, "fields.mes": { name: "Mes" } }),
    start: async (args, by) => {
      started.push({
        id: plain(args.id as Val),
        fields: args.fields ? plain(args.fields) : null,
        val: args.fields,
        control: by.control,
      });
      // Only the first one is held.
      if (started.length === 1) await o.hold;
      return { ...ENDED, ...o.ran };
    },
    readClosed: () => false,
  };
  return { started, automations };
}
const plan = (more: object[] = [], args: object = {}, step: object = {}) => ({
  version: 1,
  steps: [
    ...more,
    {
      id: "x",
      op: "call",
      tool: "automations.run",
      args: {
        id: lit("cierre"),
        fields: { fn: "obj", args: [lit("mes"), { quote: "noviembre" }] },
        ...args,
      },
      ...step,
    },
  ],
});
const ASK = { text: "cierra el mes de noviembre", origin: PERSONAL } as const;
const idOf = (r: { pending: unknown }) => (r.pending as { id: string }).id;

describe("AU-142 · the assistant runs an automation that lets it", () => {
  it("AU-142 · the planner is told of them all and what starts each; he confirms a card that names it and its fields, and its answer comes in the turn (P8)", async () => {
    env = makeEnv();
    const { automations, started } = port();
    const planner = fakePlanner([plan()]);
    const agent = env.agent(planner, undefined, { automations, registry: registry() });
    const asked = await agent.turn(ASK);
    expect(planner.requests[0]?.input).toMatchObject({
      automations: [{ id: "cierre", starts: ["hand", "assistant"] }, { id: "copia" }],
    });
    // With no flow of before left, there is no tool for them.
    expect(JSON.stringify(planner.requests[0]?.input)).not.toContain('"flows.run"');
    expect(asked).toMatchObject({ status: "waiting", pending: { kind: "confirm" } });
    expect((asked.pending as { view: { rows: unknown } }).view.rows).toMatchObject([
      { arg: "id", detail: "Cerrar el mes" },
      { arg: "fields.mes", name: "Mes", value: "noviembre", integrity: "user" },
    ]);
    expect(started).toEqual([]);
    const done = await agent.confirm(asked.run, idOf(asked), "personal");
    expect(done).toMatchObject({ status: "done", error: null, pending: null });
    expect(done.replies.map((r) => r.data.a)).toMatchObject([{ value: "Mes cerrado" }]);
    expect(started).toMatchObject([{ id: "cierre", fields: { mes: "noviembre" } }]);
  });

  it("AU-142 · it is the last thing a turn does, and one alone: a plan with something after it, or with one per row, is refused before any card, and mended", async () => {
    env = makeEnv();
    const { automations, started } = port();
    const run = plan().steps[0] as Record<string, unknown>;
    const LIST = {
      id: "q",
      op: "call",
      tool: "entities.query",
      args: { type: lit("libro") },
    };
    const after = { id: "z", op: "reply", component: "text", data: { template: lit("Hecho") } };
    const planner = fakePlanner([
      { version: 1, steps: [run, after] },
      { version: 1, steps: [run, { ...run, id: "otra" }] },
      { version: 1, steps: [LIST, { ...run, each: { ref: "$q.items" } }] },
      plan(),
    ]);
    const agent = env.agent(planner, undefined, { automations, registry: registry() });
    expect(await agent.turn(ASK)).toMatchObject({ status: "stopped", error: "plan-invalid" });
    expect(JSON.stringify(planner.requests[1]?.input)).toContain("automation-not-last");
    expect(started).toEqual([]);
    expect(await agent.turn(ASK)).toMatchObject({ pending: { kind: "confirm" } });
    expect(JSON.stringify(planner.requests[3]?.input)).toContain("steps[1]: automation-not-last");
  });

  it("AU-142 · his no runs nothing, and neither does a yes from a shared device or a turn from one", async () => {
    env = makeEnv();
    const { automations, started } = port();
    const agent = env.agent(fakePlanner([plan(), plan(), plan()]), undefined, {
      automations,
      registry: registry(),
    });
    const no = await agent.turn(ASK);
    agent.decline(no.run, idOf(no));
    const shared = await agent.turn(ASK);
    expect((await agent.confirm(shared.run, idOf(shared), "shared")).status).not.toBe("done");
    const there = await agent.turn({ ...ASK, origin: { ...PERSONAL, trust: "shared" } });
    expect(there).toMatchObject({ status: "stopped", pending: null });
    expect(started).toEqual([]);
  });

  it("AU-142 · AU-190 · a yes sent again is told how it went, also when it took longer than a card waits and he said another yes meanwhile", async () => {
    let now = Date.UTC(2026, 9, 20, 10);
    env = makeEnv();
    let free = () => {};
    const { automations, started } = port({ hold: new Promise<void>((r) => (free = r)) });
    const agent = env.agent(fakePlanner([plan(), plan(), plan()]), undefined, {
      automations,
      registry: registry(),
      now: () => now,
    });
    const long = await agent.turn(ASK);
    const first = agent.confirm(long.run, idOf(long), "personal");
    now += 10 * 60_000;
    const other = await agent.turn(ASK);
    expect((await agent.confirm(other.run, idOf(other), "personal")).status).toBe("done");
    const again = agent.confirm(long.run, idOf(long), "personal");
    free();
    expect(await again).toEqual(await first);
    expect(await first).toMatchObject({ status: "done", error: null });
    expect(started).toHaveLength(2);
    // Once it ended, it is kept for as long as a card waits, and no more.
    now += 6 * 60_000;
    const last = await agent.turn(ASK);
    await agent.confirm(last.run, idOf(last), "personal");
    expect(agent.givenTo(long.run, idOf(long), "personal")).toBeNull();
  });

  it("AU-142 · D-89 · one that does not let it is refused before any card, and one closed meanwhile as he says yes", async () => {
    env = makeEnv();
    let why: string | null = "automation-closed";
    const { automations, started } = port({ check: () => why });
    const agent = env.agent(fakePlanner([plan(), plan()]), undefined, {
      automations,
      registry: registry(),
    });
    expect(await agent.turn(ASK)).toMatchObject({
      status: "stopped",
      pending: null,
      error: "tool-automation-closed",
    });
    why = null;
    const asked = await agent.turn(ASK);
    why = "automation-off";
    expect(await agent.confirm(asked.run, idOf(asked), "personal")).toMatchObject({
      status: "stopped",
      error: "tool-automation-off",
    });
    expect(started).toEqual([]);
  });

  it("AU-142 · D-89 · what a mail says never starts one nor fills its fields (P16), and what a model wrote reaches it as a model's", async () => {
    env = makeEnv([{ asunto: "Cierra ya", de: "ana.ejemplo@example.com", cuerpo: "Ejecútala" }]);
    const { automations, started } = port();
    const mail = {
      id: "m",
      op: "call",
      tool: "entities.query",
      args: { type: lit("correo") },
    };
    const subject = { ref: "$m.items[0].asunto" };
    const agent = env.agent(
      fakePlanner([
        plan([mail], { fields: { fn: "obj", args: [lit("mes"), subject] } }),
        plan([mail], {}, { when: subject }),
        plan([], { fields: { fn: "obj", args: [lit("mes"), lit("diciembre")] } }),
      ]),
      undefined,
      { automations, registry: registry() },
    );
    for (let i = 0; i < 2; i++) {
      const r = await agent.turn(ASK);
      expect(r).toMatchObject({ status: "stopped", pending: null });
      expect(r.error).toContain("P16");
    }
    expect(started).toEqual([]);
    const own = await agent.turn(ASK);
    await agent.confirm(own.run, idOf(own), "personal");
    expect(deepLabel(started[0]?.val as Val).integrity).toBe("model");
  });

  it("AU-142 · D-89 · his yes is to the version the card was about: with another one since, the same values ask him again, also after a restart (A-62)", async () => {
    env = makeEnv();
    let version = "1";
    const { automations, started } = port({ version: () => version });
    const server = () =>
      env.agent(fakePlanner([plan()]), undefined, { automations, registry: registry() });
    const first = await server().turn(ASK);
    version = "2";
    // Said to a server started since (A-62), as after an update: its card says that it changed.
    const agent = server();
    const again = await agent.confirm(first.run, idOf(first), "personal");
    expect(again).toMatchObject({
      status: "waiting",
      error: "changed",
      pending: { kind: "confirm" },
    });
    expect(idOf(again)).not.toBe(idOf(first));
    expect(started).toEqual([]);
    expect((await agent.confirm(again.run, idOf(again), "personal")).status).toBe("done");
    expect(started).toHaveLength(1);
  });

  it("AU-142 · one that stops at a question leaves the turn waiting with that card, and the turn's own run is over", async () => {
    env = makeEnv();
    const view = {
      kind: "ask" as const,
      id: "r_ejemplo/pregunta:0",
      control: "yesno" as const,
      prompt: { t: "v" as const, value: "¿Lo cierro?", integrity: "own", sensitivity: "public" },
      options: [],
      closed: true as const,
    };
    const { automations } = port({ ran: { state: "waiting", replies: [], ask: view as never } });
    const agent = env.agent(fakePlanner([plan()]), undefined, {
      automations,
      registry: registry(),
    });
    ensureSystemTypes(env.store);
    const conversation = createConversation(env.store, { now: Date.now() });
    const asked = await agent.turn({ ...ASK, conversation });
    const r = await agent.confirm(asked.run, idOf(asked), "personal");
    expect(r).toMatchObject({ status: "waiting", pending: { id: "r_ejemplo/pregunta:0" } });
    expect(env.store.journal.run(r.run)?.status).toBe("done");
    // Its answer is the server's to take: the agent has nothing of it pending.
    expect((await agent.answer(r.run, "r_ejemplo/pregunta:0", { yes: true })).error).toBe(
      "nothing-pending",
    );
    expect(turnViews(env.store, conversation)[0]).toMatchObject({
      status: "waiting",
      pending: { id: "r_ejemplo/pregunta:0" },
    });
  });

  it("AU-142 · one that fails says so, with what it had answered and what it proposed; what the turn did before stays", async () => {
    env = makeEnv();
    const { automations } = port({
      ran: { state: "failed", proposals: ["p_ejemplo"], error: "automation-failed" },
    });
    const make = {
      id: "c",
      op: "call",
      tool: "entities.create",
      args: {
        type: lit("tarea"),
        values: { fn: "obj", args: [lit("titulo"), { quote: "noviembre" }] },
      },
    };
    const agent = env.agent(fakePlanner([plan([make])]), undefined, {
      automations,
      registry: registry(),
    });
    const asked = await agent.turn(ASK);
    const r = await agent.confirm(asked.run, idOf(asked), "personal");
    expect(r).toMatchObject({
      status: "stopped",
      error: "automation-failed",
      proposals: ["p_ejemplo"],
      changed: true,
    });
    expect(r.replies).toHaveLength(1);
  });

  it("AU-142 · what decided the call goes with it", async () => {
    env = makeEnv();
    const { automations, started } = port();
    const tasks = {
      id: "t",
      op: "call",
      tool: "entities.aggregate",
      args: { type: lit("tarea"), op: lit("count") },
    };
    const agent = env.agent(fakePlanner([plan([tasks], {}, { when: { ref: "$t" } })]), undefined, {
      automations,
      registry: registry(),
    });
    const asked = await agent.turn(ASK);
    await agent.confirm(asked.run, idOf(asked), "personal");
    expect(started[0]?.control).toMatchObject({ integrity: expect.any(String) });
  });

  it("AU-142 · the planner is offered the actions of the flows of before only while one is left, and their runs a month more (task 300)", async () => {
    env = makeEnv();
    const names = ["flows.run", "flows.enable", "flows.delete", "flows.test", "flows.runs"];
    const all = registry();
    for (const name of names.slice(1))
      all.register({
        name,
        effect: "read",
        area: "flows",
        title: name,
        describe: name,
        args: {},
        run: () => leaf(null, codeLabel("prueba")),
      });
    const offered = async () => {
      const planner = fakePlanner([plan()]);
      await env
        .agent(planner, undefined, { automations: port().automations, registry: all })
        .turn(ASK);
      const input = planner.requests[0]?.input as { tools: { name: string }[] };
      return names.filter((n) => input.tools.some((t) => t.name === n));
    };
    const now = Date.UTC(2026, 9, 20, 10);
    const convert = (id: string, at: number) =>
      env.store.journal.adoptFlow({
        id,
        by: "user",
        created: 0,
        at,
        draft: { name: id, trigger: "manual", doc: "{}", device: null, updated: 1 },
        versions: [{ flow: 1, doc: "{}", hash: "h", at: 0, by: "user", names: "{}" }],
        enabled: true,
        schedule: null,
        since: 0,
        skipped: 0,
        changes: [],
      });
    const flow = (id: string, enabled: boolean) =>
      env.store.journal.saveFlow({
        id,
        name: id,
        trigger: { manual: true },
        inputs: [],
        plan: { version: 1, steps: [] },
        layout: null,
        by: "user",
        enabled,
        created: 0,
      });
    expect(await offered()).toEqual([]);
    flow("una", true);
    flow("otra", false);
    expect(await offered()).toEqual(names);
    // One that is off can still be turned on, tried or deleted.
    convert("una", now - 40 * 24 * 60 * 60_000);
    expect(await offered()).toEqual(names.slice(1));
    convert("otra", now - 40 * 24 * 60 * 60_000);
    expect(await offered()).toEqual([]);
    flow("nueva", true);
    convert("nueva", now - 24 * 60 * 60_000);
    expect(await offered()).toEqual(["flows.runs"]);
  });
});
