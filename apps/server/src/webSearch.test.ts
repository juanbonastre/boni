/**
 * Searching the internet from the chat, over HTTP as the app does it (D-121, IN-32): the switch, the key, the day's limit,
 * the cost and the card. The keys are invented and the search a stand-in: no network.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type ModelRequest, ProviderError, SEARCH_LIMITS } from "@boni/agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { AccountModels } from "./models.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const KEY = "clave-de-openrouter-inventada-0001";
const ASK = "a qué hora cierra la biblioteca de Ejemplo";
const FOUND = {
  answer: "Cierra a las 21:00.",
  sources: [{ url: "https://biblioteca.example.org/horario", title: "Horario" }],
};
type Body = Record<string, never> & {
  run: string;
  status: string;
  error: string | null;
  pending: { id: string } | null;
  replies: { component: string; data: Record<string, unknown> }[];
};
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let models: AccountModels;
let server: Server;
let base: string;
let token: string;
let now: number;
let plans: object[];
let planned: ModelRequest[];
/** What went out, with the key it went with; and what the search does with it. */
let asked: { key: string; input: unknown }[];
let gives: () => unknown;

const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${base}/api/agent/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Body };
};
const step = (query: object, id = "s1") => ({
  id,
  op: "call",
  tool: "web.search",
  args: { query },
});
const say = async (text: string, ...steps: object[]) => {
  plans.push({ version: 1, steps });
  return (await call("POST", "turn", { text })).body;
};
const trust = (t: string) => db.prepare("UPDATE devices SET trust = ?").run(t);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-search-"));
  now = Date.UTC(2026, 9, 24, 12);
  plans = [];
  planned = [];
  asked = [];
  gives = () => FOUND;
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    planned.push(req);
    return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "planificador" };
  };
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    tz: "Europe/Madrid",
    now: () => now,
  });
  const key = randomBytes(32);
  models = new AccountModels({
    db,
    key,
    host,
    defaults: {},
    serverKeys: {},
    now: () => now,
    makeSearcher: (k) => ({
      id: "openrouter",
      privacy: "external-api",
      model: "un/modelo",
      complete: async (req) => {
        asked.push({ key: k, input: req.input });
        return {
          json: gives(),
          usage: { input: 900, output: 40, cost: 0.0093 },
          model: "un/modelo",
        };
      },
    }),
  });
  host.models = models;
  models.setKey(1, "openrouter", KEY);
  app = makeApp({
    db,
    key,
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    actions: serverRegistry().freeze(),
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  token = ((await r.json()) as { token: string }).token;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("searching the internet from the chat (D-121)", () => {
  it("D-121 · «busca a qué hora cierra…»: his words go out, the answer comes with its pages, and its cost is in «Modelos»", async () => {
    expect((await call("GET", "search")).body).toEqual({
      on: true,
      key: true,
      today: 0,
      max: SEARCH_LIMITS.perDay,
      eur: 0,
    });
    const r = await say(`busca ${ASK}`, step({ quote: ASK }));
    expect(r).toMatchObject({ status: "done", error: null, replies: [{ component: "web" }] });
    expect(asked).toEqual([{ key: KEY, input: { question: ASK, today: "2026-10-24" } }]);
    const usdToEur = models.config(1).usdToEur;
    expect((await call("GET", "search")).body).toMatchObject({ today: 1, eur: 0.0093 * usdToEur });
    expect(models.spending(1).rows.find((x) => x.role === "searcher")).toMatchObject({
      eur: 0.0093 * usdToEur,
    });
    expect(models.spending(1).eur).toBeCloseTo(0.0093 * usdToEur);
    // The key is never in what a device reads.
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("D-121 · the switch: any device of his reads it, only a personal one changes it; off, or with no key, the planner is not offered it and nothing goes out", async () => {
    expect((await call("PUT", "search", { on: "no" })).status).toBe(400);
    trust("shared");
    expect((await call("PUT", "search", { on: false })).status).toBe(403);
    expect((await call("GET", "search")).body).toMatchObject({ on: true });
    trust("personal");
    const offered = () => JSON.stringify(planned.at(-1)?.input).includes("web.search");
    await say("hola", step({ quote: "hola" }));
    expect(offered()).toBe(true);
    asked = [];
    expect((await call("PUT", "search", { on: false })).body).toMatchObject({ on: false });
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({
      error: "plan-invalid",
    });
    expect(offered()).toBe(false);
    await call("PUT", "search", { on: true });
    models.setKey(1, "openrouter", null);
    expect((await call("GET", "search")).body).toMatchObject({ on: true, key: false });
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({
      error: "plan-invalid",
    });
    expect(offered()).toBe(false);
    expect(asked).toEqual([]);
  });

  it("D-121 · thirty a day, counted as they go out: a failed one counts, a server started again keeps the count, and tomorrow there are more", async () => {
    gives = () => {
      throw new ProviderError("network");
    };
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({
      error: "model-network",
    });
    expect((await call("GET", "search")).body).toMatchObject({ today: 1 });
    gives = () => FOUND;
    host.store(1).journal.spend("2026-10-24", "search", SEARCH_LIMITS.perDay - 2);
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({ status: "done" });
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({
      error: "tool-search-day",
    });
    expect(asked).toHaveLength(2);
    // Midnight is his, not Greenwich's.
    now = Date.UTC(2026, 9, 24, 22, 30);
    expect(await say(`busca ${ASK}`, step({ quote: ASK }))).toMatchObject({ status: "done" });
    expect((await call("GET", "search")).body).toMatchObject({ today: 1 });
  });

  it("D-121 · the card of a phrase he did not write: he corrects it and only that goes out; an empty or a too long one is refused, and a shared device's yes sends nothing", async () => {
    const r = await say("¿y los domingos?", step({ lit: "biblioteca de la calle Inventada" }));
    expect(r).toMatchObject({ status: "waiting" });
    const yes = (query?: unknown) =>
      call("POST", "confirm", {
        run: r.run,
        confirmation: r.pending?.id,
        ...(query === undefined ? {} : { query }),
      });
    for (const bad of ["", "  ", 7, "x".repeat(SEARCH_LIMITS.query + 1)])
      expect((await yes(bad)).status).toBe(400);
    trust("shared");
    await yes("otra cosa");
    expect(asked).toEqual([]);
    trust("personal");
    expect((await yes("bibliotecas abiertas en domingo")).body).toMatchObject({ status: "done" });
    expect(asked.map((a) => a.input)).toMatchObject([
      { question: "bibliotecas abiertas en domingo" },
    ]);
  });

  it("D-121 · the phrase he corrected goes out on the server's own engine too, whatever came before it in the plan", async () => {
    const said = {
      id: "p1",
      op: "reply",
      component: "text",
      data: { template: { lit: "Voy a buscarlo." } },
    };
    const read = { id: "r1", op: "call", tool: "schema.describe", args: {} };
    for (const before of [[said], [read], [said, read], [step({ quote: ASK }, "s0")]]) {
      asked = [];
      const r = await say(
        `busca ${ASK}`,
        ...before,
        step({ lit: "biblioteca de la calle Inventada" }, "s9"),
      );
      expect(r).toMatchObject({ status: "waiting" });
      const yes = await call("POST", "confirm", {
        run: r.run,
        confirmation: r.pending?.id,
        query: "bibliotecas",
      });
      expect(yes.body).toMatchObject({ status: "done", error: null });
      expect(asked.at(-1)?.input).toMatchObject({ question: "bibliotecas" });
      expect(JSON.stringify(asked)).not.toContain("Inventada");
    }
  });

  it("D-121 · no automation searches: neither «Guardar como automatización» of the turn that did, nor one Boni writes, nor a flow", async () => {
    const r = await say("¿y los domingos?", step({ lit: "bibliotecas en domingo" }));
    await call("POST", "confirm", { run: r.run, confirmation: r.pending?.id });
    expect(asked).toHaveLength(1);
    const saved = await call("POST", `runs/${r.run}/automation`, { name: "Bibliotecas" });
    expect(saved).toMatchObject({ status: 400 });
    const plan = { version: 1, steps: [step({ lit: "bibliotecas en domingo" })] };
    const flow = await say("hazme una automatización que busque las bibliotecas", {
      id: "f1",
      op: "call",
      tool: "flows.save",
      args: {
        name: { lit: "Bibliotecas" },
        trigger: { lit: JSON.stringify({ manual: true }) },
        plan: { lit: JSON.stringify(plan) },
      },
    });
    expect(flow.status).not.toBe("done");
    expect(JSON.stringify(flow.error)).toMatch(/invalid|not/);
    expect(asked).toHaveLength(1);
  });
});
