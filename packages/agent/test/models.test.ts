import { describe, expect, it } from "vitest";
import {
  anthropicCost,
  anthropicOptions,
  DEFAULT_MODELS,
  DIRECT_MODELS,
  kindsOf,
  modelsErrors,
  privacyOf,
} from "../src/models.ts";

describe("which model does what (Modelos)", () => {
  it("says what a route does with the data only as the request guarantees it", () => {
    expect(privacyOf({ connection: "openrouter", zdr: true })).toBe("keeps-nothing");
    expect(privacyOf({ connection: "openrouter" })).toBe("may-keep");
    expect(privacyOf({ connection: "anthropic" })).toBe("deletes-in-30-days");
    expect(privacyOf({ connection: "typesafe" })).toBe("unknown");
  });

  it("checks a configuration", () => {
    expect(modelsErrors(DEFAULT_MODELS)).toEqual([]);
    expect(
      modelsErrors({
        ...DEFAULT_MODELS,
        roles: {
          reader: { connection: "openrouter", model: "deepseek/deepseek-v4.1-flash", zdr: true },
        },
      }),
    ).toEqual([]);
    expect(
      modelsErrors({
        roles: {
          writer: { connection: "openrouter", model: "x" },
          reader: { connection: "anthropic", model: "claude-haiku-4-5", zdr: true },
          planner: { connection: "elsewhere", model: "a b" },
          decider: { connection: "anthropic", model: "claude-haiku-4-5" },
        },
        budget: { monthlyEur: -1, warnAt: 2 },
        usdToEur: 0,
      }),
    ).toEqual([
      "roles.writer: unknown role",
      "roles.reader.zdr: only through OpenRouter",
      "roles.planner.connection: one of openrouter, anthropic, typesafe",
      "roles.planner.model: a model id",
      "roles.decider: Jev runs on TypeSafe or OpenRouter",
      "budget: monthlyEur 0-10000 and warnAt over 0 up to 1",
      "usdToEur: a rate between 0.1 and 10",
    ]);
  });

  it("prices a call to Anthropic's API; an unknown model is never under-counted", () => {
    expect(anthropicCost("claude-opus-5-5", 1_000_000, 0)).toBe(4);
    expect(anthropicCost("claude-haiku-4-5", 0, 1_000_000)).toBe(5);
    expect(anthropicCost("claude-haiku-5-5", 200_000, 0)).toBe(0.1);
    expect(anthropicCost("claude-opus-9", 1_000_000, 0)).toBe(5);
    expect(anthropicCost("modelo-desconocido", 1_000_000, 0)).toBe(10);
  });

  it("D-122 · the Claude models offered with his own key cost what their calls are counted at, cheapest first", () => {
    expect(DIRECT_MODELS).toEqual([
      {
        model: "claude-haiku-5-5",
        input: 0.1,
        output: 0.5,
        long: { over: 100_000, input: 0.5, output: 2.5 },
      },
      { model: "claude-sonnet-5-6", input: 2, output: 10 },
      { model: "claude-opus-5-6", input: 4, output: 20 },
      { model: "claude-fable-5-2", input: 8, output: 40 },
    ]);
    for (const m of DIRECT_MODELS) {
      expect(anthropicCost(m.model, 100_000, 0) * 10).toBeCloseTo(m.input, 9);
      expect(anthropicCost(m.model, 0, 1_000_000)).toBe(m.output);
      // Past its limit, the whole call at the dearer price the page shows too.
      expect(anthropicCost(m.model, 1_000_000, 0)).toBe(m.long?.input ?? m.input);
      expect(kindsOf({ connection: "anthropic", model: m.model })).toEqual(["agent", "reading"]);
    }
  });

  it("D-122 · each Claude is asked only for what it takes: effort, and the fallback no Haiku has", () => {
    expect(anthropicOptions("claude-opus-5-6", "planner")).toEqual({
      effort: "medium",
      fallbacks: true,
    });
    expect(anthropicOptions("claude-haiku-5-5", "planner")).toEqual({ effort: "medium" });
    expect(anthropicOptions("claude-haiku-4-5", "planner")).toEqual({});
    expect(anthropicOptions("claude-sonnet-4-5", "planner")).toEqual({ fallbacks: true });
    for (const m of DIRECT_MODELS)
      for (const role of ["reader", "reviewer"] as const)
        expect(anthropicOptions(m.model, role)).toEqual({ effort: "low" });
    expect(anthropicOptions("claude-haiku-4-5", "reader")).toEqual({});
    expect(anthropicOptions("claude-opus-4-8", "reader")).toEqual({});
  });
});
