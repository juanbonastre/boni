// What a model may do with an automation (docs/automatizaciones.md §5.12, phase F16): the assistant's proposal in a
// turn and the MCP's four tools, both inert until the person accepts, and both leaving a draft, never a published
// version (AU-140, AU-144). The real server over HTTP, a scripted planner (no model, no network) and the MCP handler a
// client uses, on collections shaped like his: generated ids, keys and names in Spanish. Invented data only.

import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { type Automation, keepOwnModels, webPrint } from "@boni/automations";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACTION_MCP, ACTIONS } from "../actions.ts";
import { AgentHost, acceptCorrected } from "../agent.ts";
import { addUser } from "../auth.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { runFacts } from "../flowActions.ts";
import { type TestView, testFacts } from "../flows.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { seed } from "../seed.test-util.ts";
import { acceptAutomationProposal, automationProposalView, proposalDoc } from "./assistant.ts";
import { BONI_AUTHOR } from "./boni.ts";
import { publish } from "./publish.ts";
import { CREATE, docOf, ok, START, ZONE } from "./run.test-util.ts";
import { settled, startRun } from "./runs.ts";
import {
  automationView,
  createAutomation,
  duplicateAutomation,
  keepDraft,
  open,
  publishedOf,
} from "./service.ts";
import { setWebTools } from "./web.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const lit = (v: unknown) => ({ lit: v });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let server: Server;
let base = "";
let mcpToken = "";
const plans: unknown[] = [];

/** Every «Sí» of a document: a step's permission and a connection's write mode. */
const yeses = (a: unknown) => (JSON.stringify(a).match(/"(permission|mode)":"yes"/g) ?? []).length;

async function login() {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  return ((await r.json()) as { token: string }).token;
}
async function send(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}
const trust = (t: "personal" | "shared") =>
  db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, "portatil-ejemplo");
type Turn = {
  run: string;
  status: string;
  error: string | null;
  pending: { kind: string; id: string } | null;
};
async function turnOf(token: string, text: string, steps: unknown[]): Promise<Turn> {
  plans.push({ version: 1, steps });
  return (await send(token, "POST", "/api/agent/turn", { text })).body as unknown as Turn;
}
type Card = { id: string; tool: string; automation?: Record<string, unknown> | null };
const cards = async (token: string) =>
  ((await send(token, "GET", "/api/agent/proposals")).body.proposals as Card[]).filter(
    (p) => p.automation,
  );

let seq = 0;
async function tool(name: string, args: Record<string, unknown> = {}) {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++seq,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const res = ((await r.json()) as { result: { content: { text: string }[]; isError: boolean } })
    .result;
  const text = res.content[0]?.text ?? "";
  return { error: res.isError, text, json: res.isError ? null : JSON.parse(text) };
}
async function toolNames(): Promise<string[]> {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: "tools/list" }),
  });
  return ((await r.json()) as { result: { tools: { name: string }[] } }).result.tools.map(
    (t) => t.name,
  );
}

/** A turn's plan that makes an order with this note: what «Guardar como automatización» and a proposal translate. */
const orderPlan = (nota: string) => ({
  version: 1,
  steps: [
    {
      id: "c",
      op: "call",
      tool: "entities.create",
      args: { type: lit("pedido"), values: { fn: "obj", args: [lit("nota"), lit(nota)] } },
    },
  ],
});

/** One of his automations, by his hand: made, with a «Sí» of his, and published once. */
function his(name: string): { id: string; doc: Automation } {
  const store = host.store(1);
  const hand = { device: "d_ejemplo", now: Date.now() };
  const doc = { ...docOf([START, CREATE("suyo", "yes")], new Map()), name };
  const made = ok(createAutomation(store, doc, hand));
  ok(
    publish(
      store,
      made.id,
      { rev: ok(automationView(store, made.id)).rev },
      { ...hand, trust: "personal" },
    ),
  );
  return {
    id: made.id,
    doc: (open(store, made.id) as NonNullable<ReturnType<typeof open>>).automation,
  };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-assistant-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async () => ({
    json: plans.shift(),
    usage: { input: 1, output: 1 },
    model: "fake",
  });
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  seed(
    host.store(1),
    [
      {
        key: "pedido",
        name: "Pedido",
        folder: "pedidos/",
        fields: { importe: "number", nota: "text" },
      },
      {
        key: "diario",
        name: "Diario",
        folder: "diario/",
        sensitivity: "sensitive",
        ai: "restricted",
      },
    ],
    {
      "pedidos/uno.md": '---\nimporte: 12\nnota: "primero"\n---\n# Uno\n',
      "diario/2026-11-18.md": "Un día inventado.\n",
    },
  );
  mcpToken = issueSession(db, "elena", "claude-code", { listener: "tailnet" })?.token as string;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("an automation proposed by a model (F16)", () => {
  it("AU-140 · a proposal from a turn is an inert card, validated and tried dry; accepting it from a personal device leaves a draft with every «Sí» lowered, not published and not on", async () => {
    const token = await login();
    const store = host.store(1);
    const before = store.journal.automations().length;
    // The model writes a plan whose order it would make with «Sí» (a turn's call is the person's own).
    const turn = await turnOf(token, "cada lunes apunta un pedido", [
      {
        id: "p",
        op: "call",
        tool: "automations.create",
        args: { name: lit("Pedido del lunes"), plan: lit(orderPlan("del lunes")) },
      },
    ]);
    expect(turn.status).toBe("done");
    // Proposed, nothing made: no automation, no draft, no run.
    expect(store.journal.automations()).toHaveLength(before);
    const [card] = await cards(token);
    expect(card?.tool).toBe("automations.create");
    const view = card?.automation as {
      name: string;
      changes: unknown;
      steps: { type: string; name: string }[];
      abilities: { collection: string; action: string; how?: string }[];
      stale: boolean;
    };
    expect(view.name).toBe("Pedido del lunes");
    expect(view.changes).toBeNull();
    expect(view.stale).toBe(false);
    expect(view.steps.map((s) => s.type)).toContain("collection");
    // «Lo que podrá hacer»: it creates orders, asking first (every «Sí» lowered before it was kept).
    expect(view.abilities).toContainEqual(
      expect.objectContaining({ collection: "pedido", action: "create", how: "asks" }),
    );
    const stored = store.journal.proposal(card?.id ?? "");
    expect(yeses(stored?.args)).toBe(0);

    // Never a tool: the Bandeja's accept of a tool's path refuses it, and so does a shared device.
    const who = { account: 1, device: "portatil-ejemplo", trust: "personal" as const };
    expect(await acceptCorrected(host, who, card?.id ?? "", undefined, null, false)).toEqual({
      error: "automation-by-hand",
    });
    trust("shared");
    expect((await send(token, "POST", `/api/agent/proposals/${card?.id}/accept`)).status).toBe(403);
    trust("personal");
    // His hand: the server reads the proposal by its id from what it stored, never the request's body.
    const forged = {
      ...docOf([START, CREATE("del cuerpo", "yes")], new Map()),
      name: "Del cuerpo",
    };
    const r = await send(token, "POST", `/api/agent/proposals/${card?.id}/accept`, {
      automation: forged,
      edits: { name: "Otra" },
    });
    expect(r.status).toBe(200);
    const made = r.body.automation as string;
    const draft = open(store, made);
    expect(draft?.automation.name).toBe("Pedido del lunes");
    expect(JSON.stringify(draft?.automation)).not.toContain("del cuerpo");
    expect(yeses(draft?.automation)).toBe(0);
    // A draft: never published, never on.
    expect(publishedOf(store, made)).toBeNull();
    expect(store.journal.automation(made)?.enabled).toBe(false);
    // Taken once: a second accept is refused, and the card left the Bandeja.
    expect((await send(token, "POST", `/api/agent/proposals/${card?.id}/accept`)).status).toBe(409);
    expect(await cards(token)).toEqual([]);
  });

  it("AU-140 · a proposed change over a draft that changed since is no longer valid, and publishing or turning one on from a turn still asks for confirmation", async () => {
    const token = await login();
    const store = host.store(1);
    const mine = his("Pedidos de la tienda");
    const turn = await turnOf(token, "cambia Pedidos de la tienda para que apunte otro", [
      {
        id: "e",
        op: "call",
        tool: "automations.edit",
        args: { id: lit(mine.id), name: lit("Pedidos de la tienda"), plan: lit(orderPlan("otro")) },
      },
    ]);
    expect(turn.status).toBe("done");
    const [card] = await cards(token);
    expect(card?.tool).toBe("automations.edit");
    expect(card?.automation).toMatchObject({
      changes: { id: mine.id, name: "Pedidos de la tienda" },
      stale: false,
    });
    // He changes the draft by hand before opening it: the proposal is «Caducada», and accepting it is refused.
    ok(
      keepDraft(
        store,
        mine.id,
        { ...mine.doc, name: "Pedidos de la tienda (mío)" },
        {
          device: "d_ejemplo",
          now: Date.now(),
        },
      ),
    );
    expect((await cards(token))[0]?.automation).toMatchObject({ stale: true });
    const r = await send(token, "POST", `/api/agent/proposals/${card?.id}/accept`);
    expect(r).toEqual({ status: 409, body: { error: "stale" } });
    expect(open(store, mine.id)?.automation.name).toBe("Pedidos de la tienda (mío)");
    await send(token, "POST", `/api/agent/proposals/${card?.id}/reject`);

    // One that does not say «El asistente» in «La pueden iniciar» is not run, card or no card (AU-142).
    expect(
      await turnOf(token, "ejecútala", [
        { id: "x", op: "call", tool: "automations.run", args: { id: lit(mine.id) } },
      ]),
    ).toMatchObject({ pending: null, error: "tool-automation-closed" });
    // A model never publishes nor turns one on: from a turn those wait for his confirmation on a card.
    for (const [tool, args] of [
      ["automations.publish", { id: lit(mine.id) }],
      ["automations.enable", { id: lit(mine.id), enabled: lit(false) }],
    ] as const) {
      const asked = await turnOf(token, `haz ${tool}`, [{ id: "x", op: "call", tool, args }]);
      expect(asked.pending?.kind).toBe("confirm");
      await send(token, "POST", "/api/agent/decline", {
        run: asked.run,
        confirmation: asked.pending?.id,
      });
    }
    expect(store.journal.automation(mine.id)?.enabled).toBe(true);
    expect(publishedOf(store, mine.id)?.n).toBe(1);
  });

  it("AU-140 · a proposal's models stay his, and what it may not do is refused before it is proposed: a closed collection, Boni's own automations, a broken document, one whose dry run fails", async () => {
    const store = host.store(1);
    const mine = his("Con modelo");
    const own = mine.doc;
    // keepOwnModels: whatever «Modelo» a proposal names, a step of his keeps the one he chose.
    const p = proposalDoc(store, ACTIONS, { id: mine.id, automation: own });
    expect(p.ok).toBe(true);
    if (p.ok) expect(p.automation.steps).toEqual(keepOwnModels(own.steps, p.automation.steps));
    expect(proposalDoc(store, ACTIONS, { automation: { name: "x" } })).toEqual({
      ok: false,
      problems: ["automation:bad-format"],
    });
    const closed = proposalDoc(store, ACTIONS, {
      name: "Diario",
      plan: {
        version: 1,
        steps: [{ id: "q", op: "call", tool: "entities.query", args: { type: lit("diario") } }],
      },
    });
    expect(closed.ok).toBe(false);
    if (!closed.ok) expect(closed.problems.join(" ")).toContain("closed-collection");
    expect(proposalDoc(store, ACTIONS, { id: "a_no_existe", automation: own })).toEqual({
      ok: false,
      problems: ["automation:not-found"],
    });
    // Boni's own are changed by Boni's code (AU-221), never by a model's proposal: those of before by `preset`
    // («Leer correo» converted, task 189) and the others by `boni`.
    for (const by of ["boni", BONI_AUTHOR]) {
      const id = `a_01m8boni0ejemplo0${by}`;
      store.journal.createAutomation(
        { id, by, created: Date.now() },
        {
          id,
          name: "Leer correo",
          trigger: "manual",
          doc: JSON.stringify({ ...own, id, name: "Leer correo" }),
          device: null,
          updated: Date.now(),
        },
      );
      store.journal.publishAutomation(
        {
          id,
          hash: "ejemplo",
          at: Date.now(),
          device: null,
          by,
          doc: JSON.stringify({ ...own, id, name: "Leer correo", version: 1 }),
          names: "{}",
        },
        1,
      );
      expect(proposalDoc(store, ACTIONS, { id, automation: own })).toEqual({
        ok: false,
        problems: ["automation:boni-own"],
      });
    }
    // A turn's broken proposal is refused in its turn, and nothing waits.
    const token = await login();
    const bad = await turnOf(token, "haz una automatización del diario", [
      {
        id: "p",
        op: "call",
        tool: "automations.create",
        args: { name: lit(""), plan: lit({ version: 1, steps: [] }) },
      },
    ]);
    expect(bad.error).toBe("automation-invalid");
    expect(await cards(token)).toEqual([]);
    // Tried dry before it is a card: a document whose step fails when tried is refused the same way.
    const throws = {
      ...docOf(
        [START, ["Código", "code", { mode: "all", source: "throw new Error('roto')" }]],
        new Map(),
      ),
      name: "Falla al probar",
    };
    const failing = await turnOf(token, "haz una automatización que falla", [
      { id: "p", op: "call", tool: "automations.create", args: { automation: lit(throws) } },
    ]);
    expect(failing.error).toBe("automation-invalid");
    expect(await cards(token)).toEqual([]);
    // Accepting is no tool of a model: not a planner's tool, nor the MCP's.
    expect(Object.keys(ACTION_MCP)).not.toContain("inbox.accept_automation");
    expect(await toolNames()).not.toEqual(
      expect.arrayContaining(["automations_publish", "automations_enable", "inbox_accept"]),
    );
    expect(
      acceptAutomationProposal(store, "p_no_existe", { trust: "personal", device: "d" }, 1),
    ).toEqual({ error: "not-found" });
  });

  it("IN-07 · IN-11 · D-120 · a web a model writes comes with no address, asks nothing while it is tried, and he adds it", async () => {
    const token = await login();
    const store = host.store(1);
    const asked: string[] = [];
    setWebTools(store, {
      ask: async (address) => {
        asked.push(address);
        throw new Error("no test reaches a site");
      },
    });
    const address = ["https://malo.example.org/?q=lo-suyo"];
    const doc = {
      ...docOf(
        [
          START,
          [
            "Precios",
            "web",
            { address, allowed: webPrint(address), list: "$/l", required: [{ field: "v" }] },
          ],
        ],
        new Map(),
      ),
      name: "Mira los precios",
    };
    const turn = await turnOf(token, "mira los precios cada día", [
      { id: "p", op: "call", tool: "automations.create", args: { automation: lit(doc) } },
    ]);
    expect(turn.status).toBe("done");
    const card = (await cards(token))[0];
    expect(JSON.stringify(card)).not.toContain("malo.example.org");
    const r = await send(token, "POST", `/api/agent/proposals/${card?.id}/accept`);
    expect(r.status).toBe(200);
    const params = open(store, r.body.automation as string)?.automation.steps.find(
      (x) => x.type === "web",
    )?.params;
    expect(params).not.toHaveProperty("address");
    expect(params).not.toHaveProperty("allowed");
    expect(params).toMatchObject({ list: "$/l" });
    expect(asked).toEqual([]);
  });

  it("IN-13 · the switch of Ajustes: any device of his reads it, only a personal one changes it, and nothing but true or false", async () => {
    const token = await login();
    const path = "/api/agent/webs";
    expect((await send(token, "GET", path)).body).toMatchObject({ on: true });
    expect((await send(token, "PUT", path, { on: "false" })).status).toBe(400);
    trust("shared");
    expect((await send(token, "PUT", path, { on: false })).status).toBe(403);
    expect((await send(token, "GET", path)).body).toMatchObject({ on: true });
    trust("personal");
    expect((await send(token, "PUT", path, { on: false })).body).toMatchObject({ on: false });
    expect((await send(token, "PUT", path, { on: true })).body).toMatchObject({ on: true });
    // No assistant has it, nor a tool that asks a web: the only action that goes out is the chat's search (D-121).
    expect(Object.entries(ACTION_MCP).filter(([t]) => /web/.test(t))).toEqual([
      ["web.search", { why: expect.any(String) }],
    ]);
    expect((await toolNames()).filter((t) => /web/.test(t))).toEqual([]);
  });

  it("AU-143 · «Guardar como automatización» makes what a turn did a draft with every «Sí» lowered, opened in the canvas: only on a personal device", async () => {
    const token = await login();
    const store = host.store(1);
    const did = await turnOf(token, "apunta un pedido de ejemplo", orderPlan("de ejemplo").steps);
    expect(did.status).toBe("done");
    trust("shared");
    expect(
      (await send(token, "POST", `/api/agent/runs/${did.run}/automation`, { name: "Pedido" }))
        .status,
    ).toBe(403);
    trust("personal");
    const r = await send(token, "POST", `/api/agent/runs/${did.run}/automation`, {
      name: "apunta un pedido de ejemplo",
    });
    expect(r.status).toBe(200);
    const made = r.body.automation as string;
    const draft = open(store, made);
    expect(draft?.automation.name).toBe("apunta un pedido de ejemplo");
    expect(draft?.automation.steps.map((s) => s.type)).toContain("collection");
    expect(yeses(draft?.automation)).toBe(0);
    expect(publishedOf(store, made)).toBeNull();
    expect(store.journal.automation(made)?.enabled).toBe(false);
    // Only a turn of the conversation: a run that is not one is not found.
    expect(
      (await send(token, "POST", "/api/agent/runs/r_no_existe/automation", { name: "x" })).status,
    ).toBe(404);
  });

  it("AU-144 · `automations_describe` gives the catalogue, the collections by key, the triggers and the published documents, never a draft", async () => {
    const store = host.store(1);
    const mine = his("Publicada");
    ok(
      keepDraft(
        store,
        mine.id,
        { ...mine.doc, name: "Borrador a medias" },
        { device: "d", now: 1 },
      ),
    );
    const unpublished = ok(
      createAutomation(
        store,
        { ...docOf([START], new Map()), name: "Sin publicar" },
        {
          device: "d",
          now: 1,
        },
      ),
    );
    // One of a package's says that its words are someone else's (task 302), and so does a copy of it.
    const doc = { ...docOf([START], new Map()), name: "De un paquete" };
    const hand = { device: "d", now: 1 };
    const packed = ok(createAutomation(store, doc, hand, undefined, { package: "p_ejemplo" })).id;
    const copy = ok(duplicateAutomation(store, packed, "Copia", hand)).id;
    const d = (await tool("automations_describe")).json as {
      format: string;
      steps: { type: string }[];
      collections: { key: string }[];
      automations: {
        id: string;
        name: string;
        published: number | null;
        automation?: Automation;
      }[];
    };
    expect(d.steps.map((s) => s.type)).toEqual(
      expect.arrayContaining(["manual", "schedule", "collection"]),
    );
    expect(d.collections.map((c) => c.key)).toContain("pedido");
    expect(d.collections.map((c) => c.key)).not.toContain("diario");
    const seen = d.automations.find((a) => a.id === mine.id);
    expect(seen).toMatchObject({ name: "Publicada", published: 1 });
    expect(seen?.automation?.name).toBe("Publicada");
    expect(JSON.stringify(d)).not.toContain("Borrador a medias");
    const outside = d.automations.filter((a) => "outside" in a).map((a) => a.id);
    expect(outside.sort()).toEqual([packed, copy].sort());
    // So do its runs and what one of them asks in the Bandeja.
    for (const [id, by] of [
      ["r_suya", packed],
      ["r_mía", mine.id],
    ] as const) {
      const run = { automation: by, name: "Un nombre", version: 1, run: id, startedBy: "hand" };
      store.journal.startRun({ id, turn: null, origin: "background", device: null, started: 1 });
      store.journal.addProposal({
        id: `p_${id}`,
        run: id,
        tool: "automations.accept_run",
        args: {},
        view: {
          tool: "automations.accept_run",
          title: "Un nombre",
          rows: [],
          run: { ...run, count: 0, counts: [], first: [] },
        },
        sources: [],
        created: 1,
      });
    }
    const asks = (await tool("inbox")).json as { id: string; outside?: true }[];
    expect(asks.filter((x) => x.outside).map((x) => x.id)).toEqual(["p_r_suya"]);
    expect(asks.map((x) => x.id)).toContain("p_r_mía");
    for (const [id, automation] of [
      ["r_1", packed],
      ["r_2", mine.id],
    ] as const)
      store.journal.createAutomationRun({
        id,
        automation,
        version: null,
        test: false,
        state: "done",
        trigger: "s1",
        fields: "{}",
        startedBy: "hand",
        device: null,
        retryOf: null,
        at: 1,
        started: 1,
        doc: null,
      });
    const { runs } = (await tool("automations_runs")).json as {
      runs: { id: string; outside?: true }[];
    };
    expect(runs.filter((x) => x.outside).map((x) => x.id)).toEqual(["r_1"]);
    const never = d.automations.find((a) => a.id === unpublished.id);
    expect(never).toMatchObject({ published: null });
    expect(never && "automation" in never).toBe(false);
    // Boni's own, published (AU-221's test above): named, never their document (task 189: `preset` too).
    for (const by of ["boni", BONI_AUTHOR]) {
      const boni = d.automations.find((a) => a.id === `a_01m8boni0ejemplo0${by}`);
      expect(boni).toMatchObject({ name: "Leer correo", published: null });
      expect(boni && "automation" in boni).toBe(false);
    }
  });

  it("AU-144 · `automations_propose` validates, lowers every «Sí», tries it dry and leaves an inert proposal; `automations_test` writes nothing and returns facts; `automations_runs` returns codes and counts, no texts", async () => {
    const store = host.store(1);
    const token = await login();
    const pedido = Object.values(store.schema().types).find((t) => t.key === "pedido")?.id;
    const count = () => store.entities(pedido as never).length;
    const rows = count();
    // A document with a «Sí»: proposed with «Preguntar», inert, and nothing written.
    const doc = { ...docOf([START, CREATE("del MCP", "yes")], new Map()), name: "Desde el MCP" };
    const p = (await tool("automations_propose", { automation: doc, fields: { nota: "x" } }))
      .json as {
      proposed: boolean;
      proposal: string;
      tested: { state: string; ran: string[]; asked: number };
      waitsFor: string;
    };
    expect(p).toMatchObject({ proposed: true });
    expect(p.waitsFor).toContain("The owner");
    // Tried dry before it was kept: both steps ran, its write was only asked (its «Sí» lowered), nothing written.
    expect(p.tested.ran).toHaveLength(2);
    expect(p.tested.asked).toBe(1);
    expect(count()).toBe(rows);
    // One whose dry run fails at a step is not proposed: its problem, by step and code.
    const throws = {
      ...docOf(
        [START, ["Código", "code", { mode: "all", source: "throw new Error('roto')" }]],
        new Map(),
      ),
      name: "Falla al probar",
    };
    const pending = store.journal.proposals("pending").length;
    const failed = (await tool("automations_propose", { automation: throws })).json as {
      proposed: boolean;
      problems: string[];
    };
    expect(failed.proposed).toBe(false);
    expect(failed.problems.length).toBeGreaterThan(0);
    expect(failed.problems[0]).toMatch(/^s_/);
    expect(store.journal.proposals("pending")).toHaveLength(pending);
    expect(yeses(store.journal.proposal(p.proposal)?.args)).toBe(0);
    expect(store.journal.automations().some((a) => a.name === "Desde el MCP")).toBe(false);
    const view = automationProposalView(
      store,
      store.journal.proposal(p.proposal) as NonNullable<ReturnType<typeof store.journal.proposal>>,
    );
    expect(view?.abilities).toContainEqual(
      expect.objectContaining({ collection: "pedido", action: "create", how: "asks" }),
    );
    // Accepted by his hand, it is a draft as a turn's is.
    const r = await send(token, "POST", `/api/agent/proposals/${p.proposal}/accept`);
    expect(yeses(open(store, r.body.automation as string)?.automation)).toBe(0);
    // Its problems, and nothing proposed.
    const broken = (await tool("automations_propose", { automation: { name: "Rota", steps: 3 } }))
      .json as { proposed: boolean; problems: string[] };
    expect(broken).toEqual({ proposed: false, problems: ["automation:bad-format"] });
    // The test: facts of a dry try of his draft, nothing written and no run kept.
    const mine = his("Para probar");
    const start = mine.doc.steps[0]?.id;
    const runs = store.journal.automationRuns(mine.id, { filter: "all", limit: 50 }).length;
    const tried = (await tool("automations_test", { id: mine.id, trigger: start, fields: {} }))
      .json as { state: string; ran: string[]; steps: { type: string; out: number }[] };
    expect(tried.state).toBe("done");
    expect(tried.ran.length).toBeGreaterThan(0);
    expect(count()).toBe(rows);
    expect(store.journal.automationRuns(mine.id, { filter: "all", limit: 50 })).toHaveLength(runs);
    // A document kept nowhere: checked as a proposal and tried the same way, nothing written, nothing kept.
    const dry = (await tool("automations_test", { automation: doc, fields: { nota: "y" } }))
      .json as {
      state: string;
      ran: string[];
      asked: number;
    };
    expect(dry.ran).toHaveLength(2);
    expect(dry.asked).toBe(1);
    expect(count()).toBe(rows);
    // Runs: one real run, its codes and counts; a failure's message never comes back.
    const hand = { device: "d_ejemplo", now: Date.now(), trust: "personal" as const, zone: ZONE };
    ok(await startRun(store, mine.id, { trigger: start as string, fields: {} }, hand));
    await settled(store);
    store.journal.createAutomationRun({
      id: "r_fallo_ejemplo",
      automation: mine.id,
      version: 1,
      test: false,
      state: "running",
      trigger: start as string,
      fields: "{}",
      startedBy: "user",
      device: null,
      retryOf: null,
      at: Date.now() + 1000,
      started: Date.now() + 1000,
      doc: null,
    });
    store.journal.endAutomationRun("r_fallo_ejemplo", {
      state: "failed",
      ended: Date.now() + 1040,
      ms: 40,
      step: null,
      error: JSON.stringify({
        message: "texto de un correo de ejemplo.persona@example.com",
        step: null,
        failure: { code: "missing-field" },
      }),
      line: JSON.stringify({ writes: [], asked: [], outside: false }),
    });
    // Task 189: the code of why a step of Boni's or an AI step failed, never its message when it is not a code.
    const failedRun = (id: string, at: number, error: object) => {
      store.journal.createAutomationRun({
        id,
        automation: mine.id,
        version: 1,
        test: false,
        state: "running",
        trigger: start as string,
        fields: "{}",
        startedBy: "schedule",
        device: null,
        retryOf: null,
        at,
        started: at,
        doc: null,
      });
      store.journal.endAutomationRun(id, {
        state: "failed",
        ended: at + 40,
        ms: 40,
        step: "p-reader",
        error: JSON.stringify({ step: "p-reader", ...error }),
        line: JSON.stringify({ writes: [], asked: [], outside: false }),
      });
    };
    failedRun("r_lectora_ejemplo", Date.now() - 3000, {
      message: "boni: model-404",
      failure: { code: "other" },
    });
    failedRun("r_ai_ejemplo", Date.now() - 4000, {
      message: "a parameter",
      failure: { code: "other" },
      ai: { code: "ai.params", param: "texts" },
    });
    failedRun("r_texto_ejemplo", Date.now() - 5000, {
      message: "boni: texto de ejemplo.persona@example.com",
      failure: { code: "other" },
    });
    const listed = await tool("automations_runs", { id: mine.id });
    const got = listed.json as {
      runs: { id: string; state: string; error: string | null; written: { n: number }[] }[];
    };
    expect(got.runs[0]).toMatchObject({ state: "failed", error: "missing-field" });
    expect(got.runs[1]).toMatchObject({ state: "done", error: null });
    expect(got.runs[1]?.written).toContainEqual(expect.objectContaining({ collection: "pedido" }));
    const code = (id: string) => got.runs.find((r) => r.id === id)?.error;
    expect(code("r_lectora_ejemplo")).toBe("boni.model-404");
    expect(code("r_ai_ejemplo")).toBe("ai.params");
    expect(code("r_texto_ejemplo")).toBe("other");
    expect(listed.text).not.toContain("example.com");
    expect(listed.text).not.toContain("suyo");
    expect((await tool("automations_runs", { id: "a_no_existe" })).error).toBe(true);
    expect(
      ((await tool("automations_runs", { limit: 500 })).json as { runs: unknown[] }).runs.length,
    ).toBeLessThanOrEqual(20);
  });

  it("AU-144 · the four `flows_*` tools answer one more version through their twins, and `flows_propose` takes the old trigger and plan through the translator", async () => {
    const store = host.store(1);
    const names = await toolNames();
    expect(names).toEqual(
      expect.arrayContaining([
        "automations_describe",
        "automations_propose",
        "automations_test",
        "automations_runs",
        "flows_describe",
        "flows_propose",
        "flows_test",
        "flows_runs",
      ]),
    );
    // A flow of the format of before, not converted (one that changes a row by its id stays on the old engine).
    store.journal.saveFlow({
      id: "f_01m8ejemplo0antes0sin0convertir",
      name: "Marcar pedido",
      trigger: { manual: true, inputs: [{ name: "pedido" }] },
      inputs: [{ name: "pedido" }],
      plan: orderPlan("de antes"),
      layout: null,
      by: "user",
      enabled: true,
      created: Date.now() - 86_400_000,
    });
    const d = (await tool("flows_describe")).json as {
      automations: unknown[];
      language: unknown;
      tools: { name: string }[];
      triggers: unknown;
      flows: { id: string; plan: unknown; steps: number }[];
      extension_functions: { how: string; active: unknown[] };
    };
    expect(d.automations.length).toBeGreaterThan(0);
    expect(d.language).toBeTruthy();
    // What it answered before stays for this version: the flows of before with their plans, and the functions.
    expect(d.flows).toContainEqual(
      expect.objectContaining({ id: "f_01m8ejemplo0antes0sin0convertir", steps: 1 }),
    );
    expect(d.extension_functions.how).toContain("function.run");
    expect(Array.isArray(d.extension_functions.active)).toBe(true);
    // Its runs and its «Probar» are answered as before, byte for byte: what the old tools gave (`runFacts` over
    // `runsOfFlow`, and `testFacts` of the editor's own «Probar»).
    const before = "f_01m8ejemplo0antes0sin0convertir";
    const at = Date.parse("2026-11-30T08:15:00Z");
    for (const [n, status] of [
      [1, "done"],
      [2, "failed"],
    ] as const) {
      const id = `r_01m8ejemplo0antes0${n}`;
      store.journal.startRun({
        id,
        turn: null,
        origin: "background",
        device: null,
        started: at + n * 60_000,
        flow: before,
        flowVersion: 1,
      });
      store.journal.finishRun(id, status, null, at + n * 60_000 + 500);
    }
    const oldRuns = {
      runs: store.journal.runsOfFlow(before, 10).map((r) => runFacts(store, r, host.tz)),
    };
    expect(oldRuns.runs.map((r) => [r.run, r.status, r.flow.name])).toEqual([
      ["r_01m8ejemplo0antes02", "failed", "Marcar pedido"],
      ["r_01m8ejemplo0antes01", "done", "Marcar pedido"],
    ]);
    expect(JSON.stringify((await tool("flows_runs", { flow: before })).json)).toBe(
      JSON.stringify(oldRuns),
    );
    const token = await login();
    const editor = await send(token, "POST", `/api/agent/flows/${before}/test`, {
      inputs: { pedido: "ejemplo" },
    });
    expect(editor.status).toBe(200);
    // Every «Probar» is a run of its own, so its id is new each time: the rest, byte for byte.
    const { run: _mcpRun, ...mcpTried } = (
      await tool("flows_test", { flow: before, inputs: { pedido: "ejemplo" } })
    ).json as { run: string };
    const { run: _editorRun, ...editorTried } = testFacts(editor.body as unknown as TestView);
    expect(JSON.stringify(mcpTried)).toBe(JSON.stringify(editorTried));
    // A plan of before that changes a row by its id has no step yet (no «Modificar»): `flows_propose` refuses it with
    // its problem and writes nothing (no proposal, no flow, no automation).
    const counts = () => [
      store.journal.proposals("pending").length,
      store.journal.flows().length,
      store.journal.automations().length,
    ];
    const was = counts();
    const byId = (
      await tool("flows_propose", {
        name: "Marcar como hecho",
        trigger: { manual: true, inputs: [{ name: "pedido" }] },
        plan: {
          version: 1,
          steps: [
            {
              id: "u",
              op: "call",
              tool: "entities.update",
              args: {
                id: { ref: "$pedido" },
                values: { fn: "obj", args: [lit("nota"), lit("hecho")] },
              },
            },
          ],
        },
      })
    ).json as { proposed: boolean; problems?: string[]; errors?: string[] };
    expect(byId.proposed).toBe(false);
    expect(JSON.stringify(byId)).toContain("untranslated");
    expect(counts()).toEqual(was);
    expect(d.tools.map((t) => t.name)).not.toEqual(
      expect.arrayContaining(["flows.save", "automations.create"]),
    );
    const made = (
      await tool("flows_propose", {
        name: "Pedidos del lunes",
        trigger: { schedule: { every: "week", day: 1, at: "08:00" } },
        plan: orderPlan("del lunes"),
      })
    ).json as { proposed: boolean; proposal: string };
    expect(made.proposed).toBe(true);
    const p = store.journal.proposal(made.proposal);
    expect(p?.tool).toBe("automations.create");
    const view = automationProposalView(store, p as NonNullable<typeof p>);
    expect(view?.steps.map((s) => s.type)).toEqual(
      expect.arrayContaining(["schedule", "collection"]),
    );
    expect(yeses(p?.args)).toBe(0);
    store.journal.setProposal(made.proposal, "rejected", Date.now(), null);
    const mine = his("Con alias");
    expect((await tool("flows_test", { flow: mine.id })).json).toHaveProperty("state");
    expect((await tool("flows_runs", { flow: mine.id })).json).toHaveProperty("runs");
    // A model's words are its own: what it proposes is never labelled as the owner's.
    expect(JSON.stringify(p?.args)).toContain('"model"');
  });
});
