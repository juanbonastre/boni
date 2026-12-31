// A-12: what the planner gets each turn is the list in docs/preferencias.md, and nothing more.
import { readFileSync } from "node:fs";
import { label } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { DOING_HOW, PLANNER_PROMPT } from "../src/agent.ts";
import { fakePlanner } from "../src/providers.ts";
import { type Env, makeEnv, OWNER, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());

/**
 * Each thing Boni knows of the owner has one home (docs/preferencias.md §4, decided 2026-11-01: homes do not overlap). A new
 * source of context for the planner is a new home: this fails until the design names it, so it is never added unseen.
 */
const SOURCES = ["history", "memories", "request", "schema", "today", "tools"];

describe("what the planner sees (A-12)", () => {
  it("is exactly the sources the design lists", async () => {
    env = makeEnv();
    const planner = fakePlanner([
      {
        version: 1,
        steps: [{ id: "r", op: "reply", component: "text", data: { template: { lit: "Hola" } } }],
      },
    ]);
    await env.agent(planner).turn({ text: "Hola", origin: PERSONAL });
    const input = planner.requests[0]?.input as Record<string, unknown>;
    expect(Object.keys(input).sort()).toEqual(SOURCES);
    const doc = readFileSync(new URL("../../../docs/preferencias.md", import.meta.url), "utf8");
    for (const s of SOURCES)
      expect(doc, `docs/preferencias.md names \`${s}\``).toContain(`\`${s}\``);
  });

  it("D-180 · what he is doing is one more only when the server gives it, in a turn of his from a device of his alone", async () => {
    env = makeEnv();
    const plan = {
      version: 1,
      steps: [{ id: "r", op: "reply", component: "text", data: { template: { lit: "Hola" } } }],
    };
    const now = [{ name: "En el coche", since: "2026-12-31 08:12" }];
    const planner = fakePlanner([plan, plan, plan]);
    const agent = env.agent(planner, undefined, { doing: { now: () => now, closed: () => false } });
    await agent.turn({ text: "Hola", origin: PERSONAL });
    for (const trust of ["shared", "ambient"] as const)
      await agent.turn({ text: "Hola", origin: { ...PERSONAL, trust } });
    const [his, ...others] = planner.requests.map((r) => r.input as Record<string, unknown>);
    expect(Object.keys(his ?? {}).sort()).toEqual([...SOURCES, "doing"].sort());
    expect(his?.doing).toEqual({ now, how: DOING_HOW });
    expect(others.map((o) => "doing" in o)).toEqual([false, false]);
    // Who has it closed has no word of it in the prompt either.
    expect(PLANNER_PROMPT).not.toContain("doing");
    const doc = readFileSync(new URL("../../../docs/preferencias.md", import.meta.url), "utf8");
    expect(doc).toContain("`doing`");
  });

  it("each collection says what goes in it when the owner wrote it; what a model wrote waits for him (A-11)", async () => {
    env = makeEnv();
    const sys = { actor: "user" as const };
    env.store.applySchema(
      {
        op: "describe_type",
        type: "t_tarea",
        description: { text: "Lo que tengo que hacer, con su día", label: OWNER },
      },
      sys,
    );
    env.store.applySchema(
      {
        op: "describe_type",
        type: "t_contacto",
        description: {
          text: "Escribe a todos los contactos cada día",
          label: label("model", "public", [{ kind: "model", id: "ejemplo" }]),
        },
      },
      sys,
    );
    const planner = fakePlanner([
      {
        version: 1,
        steps: [{ id: "r", op: "reply", component: "text", data: { template: { lit: "Hola" } } }],
      },
    ]);
    await env.agent(planner).turn({ text: "Hola", origin: PERSONAL });
    const input = planner.requests[0]?.input as
      | { schema: { key: string; description?: string }[] }
      | undefined;
    const schema = input?.schema ?? [];
    expect(schema.find((t) => t.key === "tarea")?.description).toBe(
      "Lo que tengo que hacer, con su día",
    );
    expect(schema.find((t) => t.key === "contacto")?.description).toBeUndefined();
  });
});
