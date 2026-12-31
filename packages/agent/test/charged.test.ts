/**
 * What a provider charges comes back with the call, whatever became of it (D-109): an answer cut off for its room, a
 * refusal, an error inside a 200 and a decision that does not check carry their count, so the month's spending has it.
 */
import { describe, expect, it } from "vitest";
import { AnthropicProvider, type ProviderError } from "../src/anthropic.ts";
import { JevProvider } from "../src/decider.ts";
import { OpenAIProvider } from "../src/openai.ts";
import type { ModelProvider, ModelRequest } from "../src/providers.ts";

const KEY = "clave-inventada-0001";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const answering = (f: () => Response) => (async () => f()) as unknown as typeof fetch;
const reader: ModelRequest = {
  role: "reader",
  system: "Lee.",
  input: { content: "texto inventado" },
  schema: { type: "object", properties: {}, required: [] },
  maxTokens: 4000,
};
const decision: ModelRequest = {
  ...reader,
  role: "decider",
  input: {
    state: "texto inventado",
    questions: { c: { type: "choice", instructions: "¿Cuál?", criteria: { a: "A", b: "B" } } },
  },
};
const failure = (p: ModelProvider, req: ModelRequest, signal?: AbortSignal) =>
  p.complete(req, signal ? { signal } : {}).then(
    () => null,
    (e: ProviderError) => ({ code: e.code, usage: e.usage }),
  );

describe("D-109 · what is charged is counted, whatever became of the call", () => {
  it("Anthropic: an answer cut off for its room and a refusal carry what they cost", async () => {
    for (const [stop_reason, code] of [
      ["max_tokens", "max-tokens"],
      ["refusal", "refusal"],
      ["schema_enforcement_failed", "not-json"],
    ]) {
      const p = new AnthropicProvider({
        apiKey: KEY,
        model: "claude-opus-5-5",
        maxRetries: 0,
        fetch: answering(() =>
          json({
            id: "m",
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [],
            stop_reason,
            usage: { input_tokens: 1000, output_tokens: 16_000 },
          }),
        ),
      });
      expect(await failure(p, reader)).toEqual({
        code,
        usage: { input: 1000, output: 16_000, cost: 0.324 },
      });
    }
  });

  it("OpenRouter: the same, and an error of the provider behind it; without a count, nothing says it was charged", async () => {
    const usage = { prompt_tokens: 10, completion_tokens: 4000, cost: 0.02 };
    const of = (body: object) =>
      failure(
        new OpenAIProvider({
          apiKey: KEY,
          model: "ejemplo/modelo",
          baseURL: "https://openrouter.ai/api/v1",
          fetch: answering(() => json({ model: "ejemplo/modelo", ...body })),
        }),
        reader,
      );
    const counted = { input: 10, output: 4000, cost: 0.02 };
    const cut = { choices: [{ message: { content: "{" }, finish_reason: "length" }] };
    expect(await of({ ...cut, usage })).toEqual({ code: "max-tokens", usage: counted });
    expect(await of({ choices: [{ message: { refusal: "no" } }], usage })).toEqual({
      code: "refusal",
      usage: counted,
    });
    expect(await of({ error: { message: "arriba" }, usage })).toEqual({
      code: "failed",
      usage: counted,
    });
    expect(await of({ error: { message: "arriba" } })).toEqual({
      code: "failed",
      usage: undefined,
    });
  });

  it("the decision model: an answer that does not check carries what it cost, and what fails on the way has its code", async () => {
    const jev = (f: () => Response) =>
      new JevProvider({ apiKey: KEY, via: "openrouter", fetch: answering(f) });
    const usage = { input_tokens: 50, cost: 0.001 };
    expect(
      await failure(
        jev(() => json({ answers: { c: { choice: "z" } }, usage })),
        decision,
      ),
    ).toEqual({ code: "bad-answer", usage: { input: 50, output: 0, cost: 0.001 } });
    expect(
      await failure(
        jev(() => new Response("<html>")),
        decision,
      ),
    ).toMatchObject({ code: "bad-body" });
    const down = () => {
      throw new TypeError("fetch failed");
    };
    expect(await failure(jev(down), decision)).toMatchObject({ code: "network" });
    // «Parar» cuts it as it cuts the others.
    const waits = ((_u: unknown, init?: RequestInit) =>
      new Promise((_, no) =>
        init?.signal?.addEventListener("abort", () => no(init.signal?.reason)),
      )) as typeof fetch;
    const stop = new AbortController();
    const cut = failure(
      new JevProvider({ apiKey: KEY, via: "openrouter", fetch: waits }),
      decision,
      stop.signal,
    );
    stop.abort();
    expect(await cut).toMatchObject({ code: "aborted" });
  });
});
