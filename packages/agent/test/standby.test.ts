// When a provider refuses the account (A-54): the change to another model, by itself and inside a turn of the agent,
// with what the journal, the trace and the answer keep of it. Providers are scripted: no model is called.
import { afterEach, describe, expect, it } from "vitest";
import { ProviderError } from "../src/anthropic.ts";
import { JevProvider } from "../src/decider.ts";
import type { ModelProvider, ModelRequest } from "../src/providers.ts";
import { countOf, stoodIn, withStandby } from "../src/standby.ts";
import { traceOf } from "../src/trace.ts";
import { type Env, makeEnv, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());

const req: ModelRequest = {
  role: "reader",
  system: "",
  input: {},
  schema: {},
  maxTokens: 10,
};
/** A provider that answers `json` with 10 tokens in and 2 out, or fails with what `fail` gives. */
function model(id: string, o: { fail?: () => Error | null; json?: unknown } = {}) {
  let calls = 0;
  const p: ModelProvider = {
    id,
    privacy: "external-api",
    async complete() {
      calls++;
      const e = o.fail?.();
      if (e) throw e;
      return { json: o.json ?? {}, usage: { input: 10, output: 2 }, model: `${id}-modelo` };
    },
  };
  return { p, calls: () => calls };
}

describe("when a provider refuses the account, another admitted model answers (A-54)", () => {
  it("only for the account's refusals, once, and it says which was chosen and why; the chosen one answers again as soon as it is accepted", async () => {
    let code: string | null = null;
    const first = model("uno", { fail: () => (code ? new ProviderError(code) : null) });
    const second = model("dos");
    let asked = 0;
    const p = withStandby(first.p, "modelo-uno", () => {
      asked++;
      return { provider: second.p, model: "modelo-dos" };
    });
    // It answers: nobody looks for another, and nothing is said.
    expect(await p.complete(req)).toEqual({
      json: {},
      usage: { input: 10, output: 2 },
      model: "uno-modelo",
    });
    expect([asked, second.calls()]).toEqual([0, 0]);
    for (const why of ["bad-key", "no-credit", "spend-limit"]) {
      code = why;
      expect(await p.complete(req)).toMatchObject({
        model: "dos-modelo",
        by: "dos",
        instead: { of: "modelo-uno", why },
      });
    }
    expect([first.calls(), second.calls()]).toEqual([4, 3]);
    // Any other failure is the call's, as always.
    for (const other of [
      "forbidden",
      "no-model",
      "no-api-key",
      "rate-limit",
      "overloaded",
      "timeout",
      "network",
      "http-500",
      "not-json",
      "max-tokens",
      "refusal",
      "too-long",
      "aborted",
    ]) {
      code = other;
      await expect(p.complete(req), other).rejects.toMatchObject({ code: other });
    }
    expect([asked, second.calls()]).toEqual([3, 3]);
    code = null;
    expect((await p.complete(req)).instead).toBeUndefined();
  });

  it("with none to stand in, or one that is not reached either, it fails as the first did; one that answered badly fails as itself, with who it was", async () => {
    const refused = model("uno", { fail: () => new ProviderError("no-credit") });
    await expect(withStandby(refused.p, "m-uno", () => null).complete(req)).rejects.toMatchObject({
      code: "no-credit",
    });
    // One change and no more: the second one's refusal looks for no third.
    for (const code of ["bad-key", "no-credit", "network", "overloaded"]) {
      const down = model("dos", { fail: () => new ProviderError(code) });
      let asked = 0;
      const p = withStandby(refused.p, "m-uno", () => {
        asked++;
        return { provider: down.p, model: "m-dos" };
      });
      const e = await p.complete(req).catch((x: unknown) => x);
      expect(e).toMatchObject({ code: "no-credit" });
      expect(stoodIn(e)).toBeUndefined();
      expect([asked, down.calls()]).toEqual([1, 1]);
    }
    // Too late, it fails as the first did too; the one that was asked and may charge it is still counted (D-109).
    const slow = model("dos", { fail: () => new ProviderError("timeout") });
    const lost = await withStandby(refused.p, "m-uno", () => ({ provider: slow.p, model: "m-dos" }))
      .complete(req)
      .catch((x: unknown) => x);
    expect(lost).toMatchObject({ code: "no-credit" });
    expect(stoodIn(lost)).toBeUndefined();
    expect(countOf(lost, req, { provider: "uno", model: "m-uno" })).toMatchObject({
      provider: "dos",
      model: "m-dos",
      charged: false,
    });
    // Jev's own bad answer, or a body nobody can read: it did answer.
    for (const code of ["bad-answer", "bad-body"]) {
      const odd = model("dos", { fail: () => new ProviderError(code) });
      const p = withStandby(refused.p, "m-uno", () => ({ provider: odd.p, model: "m-dos" }));
      expect(stoodIn(await p.complete(req).catch((x: unknown) => x))?.model, code).toBe("m-dos");
    }
    const bad = model("dos", {
      fail: () =>
        Object.assign(new ProviderError("not-json"), { usage: { input: 10, output: 900 } }),
    });
    const e = await withStandby(refused.p, "m-uno", () => ({ provider: bad.p, model: "m-dos" }))
      .complete(req)
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "not-json", usage: { output: 900 } });
    expect(stoodIn(e)).toEqual({
      provider: "dos",
      model: "m-dos",
      instead: { of: "m-uno", why: "no-credit" },
    });
  });

  it("a call its owner stopped goes to nobody else", async () => {
    const stop = new AbortController();
    const first = model("uno", {
      fail: () => {
        stop.abort();
        return new ProviderError("no-credit");
      },
    });
    const second = model("dos");
    const p = withStandby(first.p, "m-uno", () => ({ provider: second.p, model: "m-dos" }));
    await expect(p.complete(req, { signal: stop.signal })).rejects.toMatchObject({
      code: "no-credit",
    });
    expect(second.calls()).toBe(0);
  });

  it("Jev refused by its account fails with the same codes as the others", async () => {
    for (const [status, code] of [
      [401, "bad-key"],
      [402, "no-credit"],
    ] as const) {
      const jev = new JevProvider({
        apiKey: "k",
        via: "typesafe",
        fetch: (async () => new Response("{}", { status })) as typeof fetch,
      });
      await expect(jev.complete({ ...req, role: "decider" })).rejects.toMatchObject({ code });
    }
  });

  it("in a turn, the run is done and its answer, its journal, its trace and its audit name the model that answered, the chosen one and why", async () => {
    env = makeEnv();
    const plan = {
      version: 1,
      steps: [
        {
          id: "n",
          op: "call",
          tool: "entities.aggregate",
          args: { type: { lit: "tarea" }, op: { lit: "count" } },
        },
        {
          id: "r",
          op: "reply",
          component: "number",
          data: { value: { ref: "$n" }, caption: { lit: "tareas" } },
        },
      ],
    };
    let code: string | null = "spend-limit";
    const first = model("uno", {
      fail: () => (code ? new ProviderError(code) : null),
      json: plan,
    });
    const second = model("dos", { json: plan });
    const agent = env.agent(
      withStandby(first.p, "m-uno", () => ({ provider: second.p, model: "m-dos" })),
    );
    const res = await agent.turn({ text: "¿cuántas tareas tengo?", origin: PERSONAL });
    const instead = { of: "m-uno", why: "spend-limit" };
    expect(res).toMatchObject({ status: "done", error: null });
    expect(res.instead).toEqual([{ model: "dos-modelo", ...instead }]);
    expect(traceOf(env.store, res.run)?.models).toEqual([
      expect.objectContaining({ provider: "dos", model: "dos-modelo", instead }),
    ]);
    expect(env.store.audit.actions({ run: res.run }).map((a) => a.by)).toContain(
      "model:planner:dos/dos-modelo",
    );
    // Each once, and eight at most, however many stood in.
    for (let i = 0; i < 10; i++)
      env.store.journal.modelCall({
        run: "r_muchos",
        role: "reader",
        provider: "dos",
        model: `m-${i}`,
        instead,
        promptHash: "h",
        request: {},
        response: {},
        usage: null,
        at: 0,
      });
    expect(env.store.journal.standIns("r_muchos")).toHaveLength(8);
    // Accepted again: the chosen one, with nothing to say.
    code = null;
    const again = await agent.turn({ text: "¿cuántas tareas tengo?", origin: PERSONAL });
    expect(again.instead).toBeUndefined();
    expect(traceOf(env.store, again.run)?.models[0]).toMatchObject({ provider: "uno" });
    expect(traceOf(env.store, again.run)?.models[0]).not.toHaveProperty("instead");
  });
});
