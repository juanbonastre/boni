// The owner's own Claude plan in the chat (docs/suscripciones.md, D-126), over HTTP with two accounts, a personal and a
// shared device and a stand-in of the box: who may spend the plan, and what never does. No model, no sign-in; every name
// is invented.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countOf, KINDS, type ModelProvider, parseChoice } from "@boni/agent";
import { keepsServer, setKeepsServer, setTrust } from "@boni/identity";
import type { PlanRequest } from "@boni/subscription";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { createCollection } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { AccountModels } from "./models.ts";
import { OwnerPlan, type PlanReply, planBox } from "./subscription.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const ID = "claude-code:claude-opus-5-6";
const reply = (text: string) =>
  JSON.stringify({
    version: 1,
    steps: [{ id: "r", op: "reply", component: "text", data: { template: { lit: text } } }],
  });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let models: AccountModels;
let base: string;
let server: HttpServer;
/** What the box was asked, and what it says next. */
const asked: PlanRequest[] = [];
let ready: PlanReply;
let answer: (q: PlanRequest, signal?: AbortSignal) => PlanReply | Promise<PlanReply>;
/** The calls to the models of «Modelos», by role. */
const others: string[] = [];
const good = (q: PlanRequest): PlanReply => ({
  id: q.id,
  ok: true,
  text: reply("Contesta tu plan"),
  model: "claude-opus-5-6",
  input: 9000,
  output: 120,
});

async function login(user: string, device: string) {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
async function api(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}/api/agent/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, never> };
}
let mine: string;
let shared: string;
let other: string;
/** A conversation of the owner's that has the plan's model chosen. */
async function chat(token = mine, model = ID) {
  const made = await api(token, "POST", "conversations", {});
  const { id } = made.body.conversation as unknown as { id: string };
  const put = await api(token, "PUT", `conversations/${id}`, { model });
  return { id, status: put.status };
}
const say = (token: string, conversation: string, text = "¿qué tengo hoy?") =>
  api(token, "POST", "turn", { text, conversation });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-plan-http-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "otra", PASSWORD);
  const model = (role: string): ModelProvider => ({
    id: "anthropic",
    privacy: "external-api",
    complete: async (req) => {
      others.push(`${role}:${req.role}`);
      return {
        json: JSON.parse(reply("Contesta el de la cuenta")),
        usage: { input: 1, output: 1, cost: 0.01 },
        model: "de-la-cuenta",
      };
    },
  });
  host = new AgentHost({
    dataDir: dir,
    providers: { planner: model("planner"), reader: model("reader") },
  });
  host.turnBox = jsBox();
  const key = randomBytes(32);
  models = new AccountModels({
    db,
    key,
    host,
    defaults: {
      planner: { connection: "anthropic", model: "claude-opus-5-5" },
      reader: { connection: "anthropic", model: "claude-haiku-4-5" },
    },
    serverKeys: { anthropic: "clave-inventada-0001" },
    makeProvider: (v) => model(v.role),
    plan: new OwnerPlan({
      owner: () => 1,
      keepsServer: (account) => keepsServer(db, account),
      store: (account) => host.store(account),
      call: async (q, signal) => {
        if (q.op === "status") return { ...ready, id: q.id };
        asked.push(q);
        return answer(q, signal);
      },
    }),
  });
  host.models = models;
  host.providersFor = (a) => models.providers(a);
  host.plannerChoices = (a, trust) => models.plannerChoices(a, trust);
  host.plannerFor = (a, id, trust) => models.plannerProvider(a, id, trust);
  app = makeApp({
    db,
    key,
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mine = await login("elena", "portatil-ejemplo");
  shared = await login("elena", "tele-ejemplo");
  other = await login("otra", "portatil-otra");
  const tv = db.prepare("SELECT id FROM devices WHERE name = 'tele-ejemplo'").get() as {
    id: string;
  };
  setTrust(db, tv.id, "shared", { admin: true });
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  ready = { id: "", ok: true, ready: true, version: "2.1.358" };
  answer = good;
  await api(mine, "PUT", "models/plan", { on: false });
  asked.length = 0;
  others.length = 0;
});
const turnOn = async () =>
  expect((await api(mine, "PUT", "models/plan", { on: true })).status).toBe(200);

describe("D-126 · the plan's switch", () => {
  it("is off until the owner turns it on, and off nothing offers it nor takes it", async () => {
    expect((await api(mine, "GET", "models/plan")).body).toEqual({
      on: false,
      looks: false,
      state: "ready",
      version: "2.1.358",
    });
    expect((await api(mine, "GET", "models/choices?kind=agent")).body.chat).toEqual([]);
    expect((await chat()).status).toBe(400);
    await turnOn();
    expect((await api(mine, "GET", "models/plan")).body).toMatchObject({ on: true });
    expect(
      (
        (await api(mine, "GET", "models/choices?kind=agent")).body.chat as unknown as {
          id: string;
        }[]
      ).map((c) => c.id),
    ).toEqual([ID, "claude-code:claude-sonnet-5-6", "claude-code:claude-haiku-5-5"]);
    expect((await chat()).status).toBe(200);
  });

  it("goes on only while the box is there and signed in, and says which of the two is missing", async () => {
    for (const [error, code, state] of [
      ["signed-out", "plan-signed-out", "signed-out"],
      ["unavailable", "plan-unavailable", "unavailable"],
      ["timeout", "plan-failed", "timeout"],
    ] as const) {
      ready = { id: "", ok: false, error };
      expect(await api(mine, "PUT", "models/plan", { on: true })).toMatchObject({
        status: 409,
        body: { error: code },
      });
      expect((await api(mine, "GET", "models/plan")).body).toEqual({
        on: false,
        looks: false,
        state,
        version: "",
      });
    }
    // Off always works, whatever the box says.
    ready = { id: "", ok: true, ready: true, version: "2.1.358" };
    await turnOn();
    ready = { id: "", ok: false, error: "unavailable" };
    expect(await api(mine, "PUT", "models/plan", { on: false })).toMatchObject({
      status: 200,
      body: { on: false },
    });
    expect((await api(mine, "PUT", "models/plan", { on: "sí" })).status).toBe(400);
  });
});

describe("D-191 · the chat that looks before it answers (D-176), with the plan", () => {
  const says = (q: PlanRequest, o: object): PlanReply =>
    ({ ...(good(q) as object), text: JSON.stringify(o) }) as PlanReply;
  const sent = () => asked.map((q) => q as Extract<PlanRequest, { op: "ask" }>);
  beforeEach(() => {
    models.setLooks(1, true);
    host.store(1).setSetting("models/plan-looks", null);
  });
  afterAll(() => models.setLooks(1, false));

  it("until its owner says so, it plans as it did, though the account's chat looks", async () => {
    await turnOn();
    const c = await chat();
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta tu plan");
    expect(asked).toHaveLength(1);
    expect(JSON.stringify(sent()[0]?.input)).not.toContain('conversation":[{"he');
  });

  it("on, it is given the tools as text, the agent runs what it asks for, and it answers with what it saw", async () => {
    await turnOn();
    expect((await api(mine, "PUT", "models/plan", { looks: true })).body).toMatchObject({
      on: true,
      looks: true,
    });
    const c = await chat();
    answer = (q) =>
      says(
        q,
        asked.length === 1
          ? { calls: [{ name: "entities_search", args: { text: "gato" } }], text: "" }
          : { calls: [], text: "No hay nada del gato." },
      );
    const r = await say(mine, c.id, "¿qué sé del gato?");
    expect(r).toMatchObject({ status: 200, body: { status: "done" } });
    expect(JSON.stringify(r.body)).toContain("No hay nada del gato.");
    const [first, second] = sent();
    expect(asked).toHaveLength(2);
    expect(first?.system).toContain('"name":"entities_search"');
    expect(JSON.stringify(first?.input)).toContain("¿qué sé del gato?");
    expect(JSON.stringify(second?.input)).toContain('"gave":[{"id":"t');
    // What it is asked still has no tool, path nor option: the box is the same (D-126).
    for (const q of asked)
      expect(Object.keys(q).sort()).toEqual(["id", "input", "model", "ms", "op", "system"]);
    expect(others).toEqual([]);
    const row = models.spending(1).rows.find((x) => x.provider === "claude-code");
    expect(row).toMatchObject({ eur: 0, unpriced: 0 });
  });

  it("needs both switches: with the account's off it plans; and it is nobody else's to move", async () => {
    await turnOn();
    await api(mine, "PUT", "models/plan", { looks: true });
    models.setLooks(1, false);
    const c = await chat();
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta tu plan");
    expect(asked).toHaveLength(1);
    expect((await api(shared, "PUT", "models/plan", { looks: false })).status).toBe(403);
    expect((await api(other, "PUT", "models/plan", { looks: true })).status).toBe(404);
    expect((await api(mine, "PUT", "models/plan", { looks: "sí" })).status).toBe(400);
    expect((await api(mine, "GET", "models/plan")).body).toMatchObject({ looks: true });
  });

  it("turned off while it looks, the plan is not used again", async () => {
    await turnOn();
    await api(mine, "PUT", "models/plan", { looks: true });
    const c = await chat();
    answer = async (q) => {
      await api(mine, "PUT", "models/plan", { on: false });
      return says(q, { calls: [{ name: "entities_search", args: { text: "gato" } }], text: "" });
    };
    const r = await say(mine, c.id);
    expect(JSON.stringify(r.body)).toContain("plan-off");
    expect(asked).toHaveLength(1);
    expect(others).toEqual([]);
  });

  it("what it asks to write is written as by any model, and stays with its Undo if its next answers are none", async () => {
    const store = host.store(1);
    const { id: type } = createCollection(store, { name: "Cosa" }, "portatil-ejemplo");
    const title = store.schema().types[type]?.titleField as string;
    await turnOn();
    await api(mine, "PUT", "models/plan", { looks: true });
    const c = await chat();
    const rows = () => store.list(type).length;
    answer = (q) =>
      asked.length === 1
        ? says(q, {
            calls: [{ name: "entities_create", args: { type, values: { [title]: "pan" } } }],
            text: "",
          })
        : says(q, { nada: 1 });
    const r = await say(mine, c.id, "apunta pan");
    expect(asked).toHaveLength(3);
    // It reads what it asked for beside what that gave.
    expect(JSON.stringify(sent()[1]?.input)).toMatch(
      /"you":\{"calls":\[\{"id":"t1_1","name":"entities_create"/,
    );
    expect(r.body).toMatchObject({ status: "stopped" });
    expect(rows()).toBe(1);
  });

  it("an answer out of shape is asked for once more; the second time it is said, and nothing of it was done", async () => {
    await turnOn();
    await api(mine, "PUT", "models/plan", { looks: true });
    const c = await chat();
    answer = (q) => ({ ...good(q), text: '<invoke name="entities_delete">' }) as PlanReply;
    const r = await say(mine, c.id);
    expect(asked).toHaveLength(2);
    expect(r.body).toMatchObject({ status: "stopped" });
    expect(JSON.stringify(r.body)).not.toContain("invoke");
  });
});

describe("D-126 · only a message written in the chat, by its owner, spends the plan", () => {
  it("answers the turn, counts as no money, and only the planner is asked: what reads his data is another model", async () => {
    await turnOn();
    const c = await chat();
    const r = await say(mine, c.id);
    expect(r).toMatchObject({ status: 200, body: { status: "done" } });
    expect(JSON.stringify(r.body)).toContain("Contesta tu plan");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ op: "ask", model: "claude-opus-5-6" });
    // Nothing goes to the box but the text of the call: no path, no option, no address of the owner.
    expect(Object.keys(asked[0] as object).sort()).toEqual([
      "id",
      "input",
      "model",
      "ms",
      "op",
      "system",
    ]);
    expect(others).toEqual([]);
    const row = models.spending(1).rows.find((x) => x.provider === "claude-code");
    expect(row).toMatchObject({ role: "planner", model: "claude-opus-5-6", eur: 0, unpriced: 0 });
  });

  it("no other account of the server: it is told of no plan, is offered none and cannot take one", async () => {
    await turnOn();
    expect((await api(other, "GET", "models")).body.plan).toBe(false);
    expect((await api(mine, "GET", "models")).body.plan).toBe(true);
    expect((await api(other, "GET", "models/plan")).status).toBe(404);
    expect((await api(other, "PUT", "models/plan", { on: true })).status).toBe(404);
    expect((await api(other, "GET", "models/choices?kind=agent")).body.chat).toEqual([]);
    const c = await chat(other);
    expect(c.status).toBe(400);
    await say(other, c.id);
    // Even with its own switch written on in its store.
    host.store(2).setSetting("models/plan", "on");
    expect(models.plannerProvider(2, ID, "personal")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("nor the account it is of, once it no longer keeps the server: the box is the machine's (D-125)", async () => {
    await turnOn();
    const c = await chat();
    setKeepsServer(db, "otra", true);
    setKeepsServer(db, "elena", false);
    try {
      expect((await api(mine, "GET", "models")).body.plan).toBe(false);
      expect((await api(mine, "GET", "models/plan")).status).toBe(404);
      expect((await api(mine, "PUT", "models/plan", { on: true })).status).toBe(404);
      expect((await chat()).status).toBe(400);
      expect(models.plannerProvider(1, ID, "personal")).toBeNull();
      await say(mine, c.id);
      // Keeping the server gives nobody the plan either: it is still one account's.
      expect((await api(other, "GET", "models")).body.plan).toBe(false);
      expect(asked).toEqual([]);
    } finally {
      setKeepsServer(db, "elena", true);
      setKeepsServer(db, "otra", false);
    }
    await say(mine, c.id);
    expect(asked).toHaveLength(1);
  });

  it("no shared device, though the conversation has it chosen: it answers with the account's model", async () => {
    await turnOn();
    const c = await chat();
    expect((await api(shared, "GET", "models")).body.plan).toBe(false);
    expect((await api(shared, "GET", "models/plan")).status).toBe(404);
    expect((await api(shared, "PUT", "models/plan", { on: false })).status).toBe(403);
    expect((await api(shared, "GET", "models/choices?kind=agent")).body.chat).toEqual([]);
    expect((await api(shared, "GET", "planners")).body.planners).not.toContainEqual(
      expect.objectContaining({ id: ID }),
    );
    const r = await say(shared, c.id);
    expect(JSON.stringify(r.body)).toContain("Contesta el de la cuenta");
    expect(asked).toEqual([]);
  });

  it("nothing Boni does by itself: no step, tag, row «De la cuenta», evaluation, list or role takes its id", async () => {
    await turnOn();
    // Of no connection of «Modelos», so what reads a model's id finds none.
    expect(parseChoice(ID)).toBeNull();
    for (const kind of KINDS) {
      expect(models.stepProvider(1, kind, ID)).toEqual({ refused: "no-model" });
      expect(models.setAccountRow(1, kind, ID)).not.toBe("done");
      expect(JSON.stringify(models.choices(1, kind))).not.toContain("claude-code");
    }
    expect(models.evaluateModel(1, ID)).not.toBe("started");
    const add = { connection: "claude-code", model: "claude-opus-5-6" };
    expect((await api(mine, "POST", "models/list", add)).status).toBe(400);
    expect((await api(mine, "PUT", "models/order", { ids: [ID] })).status).not.toBe(200);
    expect((await api(mine, "PUT", "models/tagged", { id: ID, tags: [] })).status).not.toBe(200);
    expect((await api(mine, "PUT", "models/roles/planner", add)).status).toBe(400);
    expect((await api(mine, "POST", "models/evaluate", { role: "reader", ...add })).status).toBe(
      400,
    );
    expect(
      (await api(mine, "PUT", "models/keys/claude-code", { key: "clave-inventada-0002" })).status,
    ).toBe(404);
    // What answers for the account is never it: automations, mail and the turns that chose nothing.
    const p = models.providers(1);
    expect([p?.planner.id, p?.reader.id]).not.toContain("claude-code");
    expect(asked).toEqual([]);
  });

  it("nor does it answer any role but the planner's, whoever holds it", async () => {
    await turnOn();
    const p = models.plannerProvider(1, ID, "personal") as ModelProvider;
    const req = { system: "s", input: {}, schema: {}, maxTokens: 10 };
    for (const role of ["reader", "decider", "reviewer"] as const)
      await expect(p.complete({ ...req, role })).rejects.toMatchObject({ code: "plan-chat-only" });
    expect(asked).toEqual([]);
    // Turned off while something still holds it: it is not used again.
    await api(mine, "PUT", "models/plan", { on: false });
    await expect(p.complete({ ...req, role: "planner" })).rejects.toMatchObject({
      code: "plan-off",
    });
    expect(asked).toEqual([]);
  });

  it("turned off, a conversation that had it answers with the account's model", async () => {
    await turnOn();
    const c = await chat();
    await api(mine, "PUT", "models/plan", { on: false });
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta el de la cuenta");
    expect(asked).toEqual([]);
  });
});

describe("D-126 · when the plan does not answer", () => {
  it.each([
    ["limit", "model-plan-limit"],
    ["signed-out", "model-plan-signed-out"],
    ["busy", "model-plan-busy"],
    ["unavailable", "model-plan-unavailable"],
    ["failed", "model-plan-failed"],
    ["network", "model-plan-network"],
    ["overloaded", "model-plan-provider"],
    ["server-error", "model-plan-provider"],
    ["max-tokens", "model-max-tokens"],
  ] as const)(
    "«%s» stops the turn as «%s», and no other model answers in its place",
    async (error, code) => {
      await turnOn();
      const c = await chat();
      answer = (q) => ({ id: q.id, ok: false, error });
      const r = await say(mine, c.id);
      expect(JSON.stringify(r.body)).toContain(code);
      expect(asked).toHaveLength(1);
      expect(others).toEqual([]);
    },
  );

  it("an answer that is no plan is asked for once more, and then said", async () => {
    await turnOn();
    const c = await chat();
    answer = (q) => ({ ...good(q), text: "No puedo ayudarte con eso." }) as PlanReply;
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-not-json");
    expect(asked).toHaveLength(2);
  });

  it("turned off from another device while it answers, the turn does not use it again and says so", async () => {
    await turnOn();
    const c = await chat();
    // Its first answer is no plan, so the turn asks again: by then it is off.
    answer = async (q) => {
      await api(mine, "PUT", "models/plan", { on: false });
      return { ...good(q), text: "No puedo ayudarte con eso." } as PlanReply;
    };
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-off");
    expect(asked).toHaveLength(1);
    expect(others).toEqual([]);
  });

  it("what it spent without an answer is kept, and is never money of an unknown price", async () => {
    await turnOn();
    const p = models.plannerProvider(1, ID, "personal") as ModelProvider;
    const req = { role: "planner" as const, system: "s", input: {}, schema: {}, maxTokens: 10 };
    const own = { provider: "claude-code", model: "claude-opus-5-6" };
    for (const [error, kept] of [
      ["aborted", true],
      ["timeout", true],
      ["refusal", true],
      ["signed-out", false],
      ["unavailable", false],
    ] as const) {
      answer = (q) => ({ id: q.id, ok: false, error });
      const e = await p.complete(req).catch((x: unknown) => x);
      expect(countOf(e, req, own)).toEqual(
        kept ? expect.objectContaining({ usage: expect.objectContaining({ cost: 0 }) }) : null,
      );
    }
  });
});

describe("D-126 · the server's side of the box's socket", () => {
  let box: Server;
  let path: string;
  const got: string[] = [];
  let does: (line: string, write: (s: string) => void) => void;
  let closed = 0;
  beforeAll(async () => {
    path = join(dir, "box.sock");
    box = createServer((s) => {
      let b = "";
      s.setEncoding("utf8");
      s.on("error", () => {});
      s.on("close", () => {
        closed++;
      });
      s.on("data", (d: string) => {
        b += d;
        if (!b.endsWith("\n")) return;
        got.push(b);
        does(b, (x) => s.write(x));
      });
    });
    await new Promise<void>((r) => box.listen(path, () => r()));
  });
  afterAll(() => new Promise<void>((r) => box.close(() => r())));
  const q = {
    id: "q1",
    op: "ask" as const,
    model: "claude-opus-5-6" as const,
    system: "s",
    input: { a: "ñ" },
    ms: 1000,
  };

  it("takes what the protocol names and leaves out anything else the line carries", async () => {
    does = (_l, write) => {
      const line = JSON.stringify({ ...good(q), id: "q1", email: "ejemplo.titular@example.org" });
      write(line.slice(0, 20));
      write(`${line.slice(20)}\n`);
    };
    expect(await planBox(path)(q)).toEqual(good(q));
    expect(JSON.parse(got.at(-1) as string)).toEqual(q);
  });

  it("an answer to another call, one that is not JSON or an unknown code is none", async () => {
    for (const line of [
      JSON.stringify({ ...good(q), id: "q2" }),
      "hola",
      JSON.stringify({ id: "q1", ok: false, error: "ejemplo.titular@example.org" }),
      JSON.stringify({ id: "q1", ok: true, text: 1 }),
    ]) {
      does = (_l, write) => write(`${line}\n`);
      expect(await planBox(path)(q)).toEqual({ id: "q1", ok: false, error: "bad-body" });
    }
  });

  it("«Parar» closes the connection, which is what ends the call in the box", async () => {
    does = () => {};
    const stop = new AbortController();
    const before = closed;
    const r = planBox(path)(q, stop.signal);
    await expect.poll(() => got.length, { timeout: 10_000 }).toBeGreaterThan(0);
    stop.abort();
    expect(await r).toEqual({ id: "q1", ok: false, error: "aborted" });
    await expect.poll(() => closed, { timeout: 10_000 }).toBe(before + 1);
  });

  it("with no box it says so, and one too long is not sent", async () => {
    expect(await planBox(join(dir, "nada.sock"))(q)).toMatchObject({ error: "unavailable" });
    expect(await planBox(path)({ ...q, input: "x".repeat(4_000_001) })).toMatchObject({
      error: "too-long",
    });
  });
});
