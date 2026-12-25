/**
 * «Modelos» used as a person uses it, with a false provider (task 316): what each call is charged counts once in the
 * month whatever became of it (D-109), the budget he sets holds from that moment, a key he changes is judged anew, and
 * a row left without a model never answers with another. Nothing here calls a real model.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type ModelProvider, ProviderError } from "@boni/agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { serverAi } from "./automations/ai.ts";
import { openDb } from "./db.ts";
import { AccountModels } from "./models.ts";

const A = "openrouter:ejemplo/modelo-a";
const HAIKU = "anthropic:claude-haiku-4-5";
const OPUS = "anthropic:claude-opus-5-5";
type Complete = ModelProvider["complete"];

describe("«Modelos» with a false provider (task 316)", () => {
  const made: (() => void)[] = [];
  afterEach(() => {
    for (const close of made.splice(0)) close();
    vi.restoreAllMocks();
  });

  function server(o: { defaults?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "boni-spending-"));
    const sys = openDb(join(dir, "system.db"));
    addUser(sys, "elena", "una contraseña larga de ejemplo");
    const clock = { now: Date.UTC(2026, 10, 18, 9) };
    const planner = fakePlanner([]);
    const h = new AgentHost({
      dataDir: dir,
      providers: o.defaults === false ? null : { planner, reader: planner },
      now: () => clock.now,
    });
    /** What the false provider does with a call: by default it answers and charges a dollar. */
    const does: { now: (model: string, connection: string) => Complete } = {
      now: (model) => async () => ({ json: {}, usage: { input: 10, output: 5, cost: 1 }, model }),
    };
    const keys: string[] = [];
    const m = new AccountModels({
      db: sys,
      key: randomBytes(32),
      host: h,
      defaults:
        o.defaults === false
          ? {}
          : {
              planner: { connection: "anthropic", model: "claude-opus-5-5" },
              reader: { connection: "anthropic", model: "claude-haiku-4-5" },
            },
      serverKeys: o.defaults === false ? {} : { anthropic: "clave-del-servidor-inventada" },
      now: () => clock.now,
      makeProvider: (v, key): ModelProvider => ({
        id: v.connection,
        privacy: "external-api",
        complete: (req, call) => {
          keys.push(key);
          return does.now(v.model, v.connection)(req, call);
        },
      }),
    });
    h.models = m;
    h.providersFor = (a) => m.providers(a);
    h.overBudget = (a, asking) => m.overBudget(a, asking);
    const told: string[] = [];
    h.subscribe(1, (event, data) => {
      if (event === "notify") told.push((data as { text: string }).text.replace(/\u00a0/g, " "));
    });
    made.push(() => {
      h.close();
      sys.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const budget = (monthlyEur: number, warnAt = 0.8) =>
      m.saveBudget(1, { ...m.config(1), usdToEur: 1, budget: { monthlyEur, warnAt } });
    /** One reading of an automation, with the model given. */
    const read = (model: string | null = HAIKU, timeouts = {}) =>
      serverAi({
        models: m,
        account: 1,
        store: h.store(1),
        run: "r_ejemplo",
        test: false,
        now: () => clock.now,
        timeouts,
      }).read({ reader: "summarize", texts: ["texto inventado"], model } as never);
    const evaluated = (id: string) => {
      const part = { right: 8, total: 10, wrong: 2, tokens: 9, cost: 0, cases: [], at: clock.now };
      h.store(1).setSetting(
        "models/evaluation",
        JSON.stringify({ ...m.marks(1), [id]: { parts: { agent: part, reading: part } } }),
      );
    };
    const load = (id: string) =>
      m.addModel(1, {
        connection: "openrouter",
        model: id.slice("openrouter:".length),
        zdr: false,
      });
    const rows = () => m.spending(1).rows.map((r) => [r.model, r.calls, r.cost, r.unpriced]);
    const listed = () =>
      Object.fromEntries(m.listView(1).models.map((x) => [x.id, x.eur] as const));
    return {
      host: h,
      models: m,
      clock,
      does,
      keys,
      told,
      budget,
      read,
      evaluated,
      load,
      rows,
      listed,
    };
  }
  /** What a provider's refusal of the account looks like. */
  const refuses = (code: string) => () => () => Promise.reject(new ProviderError(code));

  it("D-109 · each model's month adds up to the month's, also when its provider answers with its dated name", async () => {
    const s = server();
    s.budget(100);
    s.does.now = (model) => async () => ({
      json: {},
      usage: { input: 10, output: 5, cost: 2 },
      model: `${model}-20261001`,
    });
    await s.read(HAIKU);
    await s.read(OPUS);
    s.does.now = (model) => async () => ({
      json: {},
      usage: { input: 1, output: 1, cost: 1 },
      model,
    });
    await s.read(HAIKU);
    expect(s.listed()).toEqual({ [HAIKU]: 3, [OPUS]: 2 });
    expect(s.models.spending(1).eur).toBe(5);
  });

  it("D-109 · a call charged that failed is its model's; one given up on counts once, with no price, and a refused one not at all", async () => {
    const s = server();
    s.budget(100);
    s.does.now = () => () =>
      Promise.reject(
        Object.assign(new ProviderError("max-tokens"), {
          usage: { input: 10, output: 4000, cost: 3 },
        }),
      );
    expect(await s.read()).toMatchObject({ refused: "model-max-tokens" });
    expect(s.rows()).toEqual([["claude-haiku-4-5", 1, 3, 0]]);
    expect(s.listed()[HAIKU]).toBe(3);
    // Too late: the provider had the request, and nobody will say what it charges.
    s.does.now = () => (_req, call) =>
      new Promise((_, no) =>
        call?.signal?.addEventListener("abort", () => no(new ProviderError("aborted"))),
      );
    expect(await s.read(HAIKU, { reader: 5 })).toMatchObject({ refused: "timeout" });
    expect(s.rows()).toEqual([["claude-haiku-4-5", 2, 3, 1]]);
    s.does.now = refuses("overloaded");
    await s.read();
    expect(s.rows()).toEqual([["claude-haiku-4-5", 2, 3, 1]]);
  });

  it("several runs at once pass the budget by the calls already on their way, not by all they make in half a minute", async () => {
    const s = server();
    s.budget(10);
    // Eight automations reading at once, ten times each, in the same instant of the clock: a dollar a call.
    const run = async () => {
      let made = 0;
      for (let i = 0; i < 10; i++) if (!("refused" in (await s.read()))) made++;
      return made;
    };
    const calls = (await Promise.all(Array.from({ length: 8 }, run))).reduce((a, b) => a + b, 0);
    expect(calls).toBeGreaterThanOrEqual(10);
    expect(calls).toBeLessThan(10 + 8);
    expect(s.models.spending(1).eur).toBe(calls);
  });

  it("the budget raised, lowered or removed holds at once: what had stopped is said to go on, and the new warning tells again", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const s = server();
    s.budget(10);
    const spend = async (n: number) => {
      for (let i = 0; i < n; i++) await s.read();
      await s.models.idle();
    };
    await spend(11);
    expect(await s.read()).toEqual({ refused: "budget" });
    expect(s.told.map((x) => x.split(":")[0])).toEqual([
      "Los modelos llevan 8,00 € de 10,00 € este mes.",
      "Ha dejado de funcionar",
    ]);
    // Raised: told that it goes on without waiting for Boni to try something by itself.
    s.budget(20);
    expect(s.told.at(-1)).toMatch(/^Vuelve a funcionar/);
    await spend(7);
    expect(s.told.at(-1)).toBe("Los modelos llevan 16,00 € de 20,00 € este mes.");
    const n = s.told.length;
    // Lowered under what is spent: the very next call is not made.
    s.budget(12);
    expect(await s.read()).toEqual({ refused: "budget" });
    // Removed: no cap and no warning.
    s.budget(0);
    expect(await s.read()).not.toHaveProperty("refused");
    await s.models.idle();
    expect(s.told.slice(n).filter((x) => x.startsWith("Los modelos llevan"))).toEqual([]);
  });

  it("a key its provider refuses is said beside it; the one that takes its place is judged anew, and told again if it is refused too", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const s = server();
    const key = () => s.models.view(1).connections.find((c) => c.connection === "anthropic");
    s.models.setKey(1, "anthropic", "clave-mala-inventada-1");
    expect(key()).not.toHaveProperty("refused");
    s.does.now = refuses("bad-key");
    await s.read();
    expect(key()).toMatchObject({ mine: true, refused: "bad-key" });
    expect(s.told).toHaveLength(1);
    await s.read();
    expect(s.told).toHaveLength(1);
    // Another one: nothing is known of it until it is used.
    s.models.setKey(1, "anthropic", "clave-mala-inventada-2");
    expect(key()).not.toHaveProperty("refused");
    s.clock.now += 60_000;
    await s.read();
    expect(s.keys.at(-1)).toBe("clave-mala-inventada-2");
    expect(key()).toMatchObject({ refused: "bad-key" });
    expect(s.told).toHaveLength(2);
    // A good one: told once that it works again.
    s.models.setKey(1, "anthropic", "clave-buena-inventada");
    s.does.now = (model) => async () => ({
      json: {},
      usage: { input: 1, output: 1, cost: 1 },
      model,
    });
    await s.read();
    await s.read();
    expect(key()).not.toHaveProperty("refused");
    expect(s.told).toHaveLength(3);
    expect(s.told.at(-1)).toMatch(/^Vuelve a funcionar/);
  });

  it("a key changed or removed while a run goes on: the old one is not used again, and what it answers says nothing of the new one", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const s = server();
    const anthropic = () => s.models.view(1).connections.find((c) => c.connection === "anthropic");
    s.models.setKey(1, "anthropic", "clave-vieja-inventada");
    const run = s.models.stepProvider(1, "reading", HAIKU);
    if ("refused" in run) throw new Error(run.refused);
    const req = { role: "reader" as const, system: "", input: {}, schema: {}, maxTokens: 10 };
    // On its way with the old key when he puts another.
    let answer = (_: Error) => {};
    s.does.now = () => () => new Promise((_, no) => (answer = no));
    const going = run.provider.complete(req);
    s.models.setKey(1, "anthropic", "clave-nueva-inventada");
    answer(new ProviderError("bad-key"));
    await expect(going).rejects.toMatchObject({ code: "bad-key" });
    expect(anthropic()).not.toHaveProperty("refused");
    expect(s.told).toEqual([]);
    // The rest of that run goes with the new one.
    s.does.now = (model) => async () => ({ json: {}, usage: { input: 1, output: 1 }, model });
    await run.provider.complete(req);
    expect(s.keys).toEqual(["clave-vieja-inventada", "clave-nueva-inventada"]);
    // Removed: the server's own, as anywhere else.
    s.models.setKey(1, "anthropic", null);
    await run.provider.complete(req);
    expect(s.keys.at(-1)).toBe("clave-del-servidor-inventada");
    // With none left, nothing is sent.
    s.models.setKey(1, "openrouter", "clave-de-openrouter-inventada");
    s.load(A);
    s.evaluated(A);
    const other = s.models.stepProvider(1, "reading", A);
    if ("refused" in other) throw new Error(other.refused);
    s.models.setKey(1, "openrouter", null);
    const n = s.keys.length;
    await expect(other.provider.complete(req)).rejects.toMatchObject({ code: "no-api-key" });
    expect(s.keys).toHaveLength(n);
  });

  it("a new key, of the chosen model or of the one in its place, is not taken for refused until it is tried", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const s = server();
    s.models.setKey(1, "openrouter", "clave-de-openrouter-inventada");
    s.load(A);
    s.evaluated(A);
    const row = () => s.models.listView(1).account.find((r) => r.kind === "reading");
    const stands = { connection: "anthropic", id: A, why: "no-credit" };
    const has = () => JSON.stringify(row() ?? {}).includes('"why":"no-credit"');
    s.does.now = refuses("no-credit");
    await s.read(A);
    await s.read(HAIKU);
    // Both refused: nothing answers meanwhile.
    expect(has(), "both refused").toBe(false);
    s.models.setKey(1, "openrouter", "clave-de-openrouter-nueva");
    expect(row(), "the other has a new key").toMatchObject({ instead: stands });
    s.models.setKey(1, "anthropic", "clave-nueva-inventada");
    expect(has(), "its own is new").toBe(false);
  });

  it("a row whose tag has no model left is «Sin modelo» in the conversation too: the server's never answers in its place, nor for the other row", async () => {
    const s = server();
    s.models.setKey(1, "openrouter", "clave-de-openrouter-inventada");
    s.load(A);
    s.evaluated(A);
    const tag = (s.models.addTag(1, "Barato") as { id: string }).id;
    s.models.tagModel(1, A, [tag], true);
    expect(s.models.setAccountRow(1, "agent", tag)).toBe("done");
    expect(s.models.setAccountRow(1, "reading", A)).toBe("done");
    s.models.tagModel(1, A, [], true);
    expect(s.models.listView(1).account.map((r) => r.answers)).toEqual([null, A]);
    const asked: string[] = [];
    s.does.now = (model) => async () => {
      asked.push(model);
      return { json: {}, usage: { input: 1, output: 1 }, model };
    };
    const p = s.models.providers(1);
    const req = { role: "planner" as const, system: "", input: {}, schema: {}, maxTokens: 10 };
    await expect(p?.planner.complete(req)).rejects.toMatchObject({ code: "none-left" });
    await p?.reader.complete({ ...req, role: "reader" });
    expect(asked).toEqual(["ejemplo/modelo-a"]);
    // Given a model again, it answers.
    s.models.tagModel(1, A, [tag], true);
    await s.models.providers(1)?.planner.complete(req);
    expect(asked).toHaveLength(2);
  });

  it("D-109 · an evaluation cut halfway has spent what it spent, and one of a model with no price does not say it was free", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const s = server();
    s.models.setKey(1, "openrouter", "clave-de-openrouter-inventada");
    s.load(A);
    s.evaluated(A);
    const before = s.models.evaluationOf(1, A)?.parts;
    let n = 0;
    // Five calls answered, and then the account has no credit left.
    s.does.now = (model) => async () => {
      if (++n > 5) throw new ProviderError("no-credit");
      return { json: {}, usage: { input: 10, output: 5, cost: 0.5 }, model };
    };
    expect(s.models.evaluateModel(1, A)).toBe("started");
    await s.models.idle();
    expect(s.rows()).toEqual([["ejemplo/modelo-a", 5, 2.5, 0]]);
    // The cases nobody answered say nothing of the model: its last result stays, and why it did not finish is said.
    expect(s.models.evaluationOf(1, A)).toEqual({ parts: before, failed: "no-credit" });
    // With no price, and every other one answered too late.
    let asked = 0;
    s.does.now = (model) => async () => {
      if (++asked % 2) throw new ProviderError("timeout");
      return { json: {}, usage: { input: 10, output: 5 }, model };
    };
    s.models.evaluateModel(1, A);
    await s.models.idle();
    const [row] = s.models.spending(1).rows;
    expect(row?.calls).toBe(5 + asked);
    expect(row?.unpriced).toBe(asked);
    expect(row?.unpriced).toBeGreaterThan(5);
  });
});
