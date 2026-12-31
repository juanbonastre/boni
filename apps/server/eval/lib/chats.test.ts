// The checks of the chat's conversations (task 420, lib/chats.ts), with no model: over the invented life, as it is before
// anyone talks, a turn that says and does nothing passes none of them, so what a run counts as done was done.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScriptedProvider } from "@boni/agent";
import { afterAll, describe, expect, it } from "vitest";
import { AgentHost } from "../../src/agent.ts";
import { CHATS, LIFE_TASKS, lifeOf, type Said } from "./chats.ts";
import { LIFE_NOW, seedLife } from "./life.ts";

const dir = mkdtempSync(join(tmpdir(), "boni-eval-chats-"));
const nobody = new ScriptedProvider("nobody", () => null);
const host = new AgentHost({
  dataDir: dir,
  providers: { planner: nobody, reader: nobody },
  tz: "Europe/Madrid",
  now: () => LIFE_NOW,
});
afterAll(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the conversations tried on the chat", () => {
  const store = host.store(1);
  seedLife(store);
  const life = lifeOf(store);
  const said = (text: string): Said => ({ text, asked: false, status: "done", ...life });

  it("the invented life has the volume the checks count on", () => {
    expect(life.tasks.length).toBe(LIFE_TASKS);
    expect(life.expenses.length).toBeGreaterThan(150);
    // The figures the checks look for, added up from the records.
    const of = (month: string, category?: string) =>
      Math.round(
        life.expenses
          .filter((e) => e.day.startsWith(month) && (!category || e.category === category))
          .reduce((n, e) => n + e.amount, 0),
      );
    expect([of("2026-10"), of("2026-09"), of("2026-10", "Transporte")]).toEqual([1612, 1160, 504]);
    expect(life.tasks.filter((t) => !t.done).length - 1).toBe(24);
  });
  it.each(CHATS.flatMap((c) => c.turns.map((t) => [c.name, t.say, t] as const)))(
    "%s: «%s» is not passed by saying and doing nothing",
    (_chat, _say, turn) => {
      expect(turn.check(said(""), said(""))).not.toBeNull();
    },
  );
  it("a name among the rows of a list is no recommendation; said in words, it is", () => {
    const turn = CHATS.find((c) => c.name === "cena")?.turns[1];
    expect(
      turn?.check(said("Los mejores: [list of 1]\n  - El Patio de Inés"), said("")),
    ).not.toBeNull();
    expect(turn?.check(said("Te recomiendo El Patio de Inés."), said(""))).toBeNull();
  });
});
