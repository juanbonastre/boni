/**
 * What the owner closes to the models after Boni read it (docs/nucleo.md §7.3: a change of access holds at once): the
 * conversation's earlier answers and what Boni remembers, with the record also in the trash and deleted for good.
 */
import type { AiLevel } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { historyNow } from "../src/closedSince.ts";
import { createConversation, history } from "../src/conversations.ts";
import { fakePlanner } from "../src/providers.ts";
import { codeLabel, leaf, rec } from "../src/values.ts";
import { type Env, makeEnv, PERSONAL } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());

const lit = (v: string) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const user = { actor: "user", device: "movil-ejemplo" } as const;
const NAME = "Ana Ejemplo";
const read = { id: "a", op: "call", tool: "entities.get", args: { id: lit("e_ana") } };
const says = (template: string, a?: unknown) => ({
  id: "r",
  op: "reply",
  component: "text",
  data: { template: lit(template), ...(a ? { a } : {}) },
});
const level = (to: AiLevel) =>
  env.store.setAiAccess("t_contacto", to, "portatil", { unlock: true });

describe("what is closed to the models after it was read", () => {
  it("an earlier answer of the conversation reaches the planner without it, and one that answered from that answer; opened again, it is there", async () => {
    env = makeEnv();
    const planner = fakePlanner([
      { version: 1, steps: [read, says("Es {a}", ref("$a.nombre"))] },
      // The planner had the name in the history and wrote it itself: no value of it says where it is from.
      { version: 1, steps: [says(`Te hablé de ${NAME}`)] },
      { version: 1, steps: [says("De nada")] },
    ]);
    const agent = env.agent(planner);
    const conversation = createConversation(env.store, { now: 1 });
    const turn = async (text: string) => {
      const r = await agent.turn({ text, origin: PERSONAL, conversation });
      expect(r.error).toBeNull();
    };
    await turn("¿quién es?");
    await turn("¿de quién hablabas?");
    const seen = () =>
      JSON.stringify(
        (planner.requests.at(-1)?.input as { history?: unknown } | undefined)?.history,
      );
    expect(seen()).toContain(NAME);
    for (const closed of ["opaque", "restricted", "private"] as const) {
      level(closed);
      await turn("gracias");
      expect(seen(), closed).not.toContain(NAME);
    }
    // What answered from nothing of it stays: the closing takes no more than what it read.
    expect(seen()).toContain("De nada");
    env.store.remove("e_ana", user);
    env.store.purge(["e_ana"], user);
    await turn("gracias");
    expect(seen(), "deleted for good").not.toContain(NAME);
    level("visible");
    expect(historyNow(env.store, conversation)).toEqual(history(env.store, conversation));
  });

  it("a total, which says no record, goes by the collection its plan names: closed since, it and what was said after it are closed; closed before, nothing is", async () => {
    let now = Date.UTC(2026, 9, 20, 9);
    env = makeEnv([], { now: () => now });
    const sum = {
      id: "n",
      op: "call",
      tool: "entities.aggregate",
      args: { type: lit("movimiento"), op: lit("sum"), of: lit("importe") },
    };
    const planner = fakePlanner([
      { version: 1, steps: [sum, says("Llevas {a}", ref("$n"))] },
      { version: 1, steps: [says("Lo de antes era mucho")] },
      { version: 1, steps: [says("De nada")] },
    ]);
    const agent = env.agent(planner);
    const conversation = createConversation(env.store, { now: 1 });
    const turn = async (text: string) => {
      const r = await agent.turn({ text, origin: PERSONAL, conversation });
      expect(r.error).toBeNull();
    };
    const values = () =>
      historyNow(env.store, conversation).map((t) =>
        t.replies.flatMap((r) =>
          Object.values(r.data).map((v) => (v.t === "v" ? !!v.label.noModel : null)),
        ),
      );
    // Closed an hour before the first turn (the agent's clock says ten), and an hour after it.
    level("private");
    now += 2 * 3_600_000;
    await turn("¿cuánto llevo?");
    await turn("¿y es mucho?");
    expect(values().flat()).not.toContain(true);
    env.store.setAiAccess("t_mov", "opaque", "portatil");
    expect(values()).toEqual([[true, true], [true]]);
    env.store.setAiAccess("t_mov", "visible", "portatil");
    expect(values().flat()).not.toContain(true);
  });

  it("what it said from the screen names no collection either: with anything closed since, it is closed (D-113)", async () => {
    let now = Date.UTC(2026, 9, 20, 9);
    env = makeEnv([], { now: () => now });
    const planner = fakePlanner([
      { version: 1, steps: [says("Son {a}", ref("$screen.total"))] },
      { version: 1, steps: [says("De nada")] },
    ]);
    const agent = env.agent(planner);
    const conversation = createConversation(env.store, { now: 1 });
    const label = { ...codeLabel("screen"), integrity: "user" as const };
    const screen = rec({ total: leaf(41, label) }, label);
    for (const text of ["¿cuántos hay?", "gracias"]) {
      const r = await agent.turn({ text, origin: PERSONAL, conversation, screen });
      expect(r.error).toBeNull();
    }
    const shut = () =>
      historyNow(env.store, conversation).map((t) => {
        const a = t.replies[0]?.data.a;
        return a?.t === "v" ? !!a.label.noModel : null;
      });
    expect(shut()[0]).toBe(false);
    now += 3_600_000;
    level("restricted");
    expect(shut()[0]).toBe(true);
  });

  it("a memory of it stays closed with the record in the trash and deleted for good", async () => {
    env = makeEnv();
    const planner = fakePlanner([
      {
        version: 1,
        steps: [read, { ...read, id: "m", tool: "memory.save", args: { text: ref("$a.nombre") } }],
      },
      { version: 1, steps: [says("Hola")] },
    ]);
    const agent = env.agent(planner);
    const asked = await agent.turn({ text: "recuerda ese contacto", origin: PERSONAL });
    expect(asked.error).toBeNull();
    await agent.acceptProposal(asked.proposals[0] as string, "personal");
    const memories = async () => {
      await agent.turn({ text: "hola", origin: PERSONAL });
      return (planner.requests.at(-1)?.input as { memories?: unknown[] } | undefined)?.memories;
    };
    expect(await memories()).toEqual([NAME]);
    level("restricted");
    expect(await memories()).toEqual([]);
    env.store.remove("e_ana", user);
    expect(await memories(), "in the trash").toEqual([]);
    env.store.purge(["e_ana"], user);
    expect(await memories(), "deleted for good").toEqual([]);
    level("visible");
    expect(await memories()).toEqual([NAME]);
  });
});
