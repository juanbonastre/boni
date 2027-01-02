// The checks of the everyday questions (task 437, lib/everyday.ts), with no model: over the full life nobody has touched, a
// turn that says and does nothing passes none of them, each question's right answer passes its own, and the same answer
// with something changed besides does not. So what a run counts as good was good.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openUserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { changesOf, type Did, EVERYDAY, Facts, numbersIn, type Row, rowsOf } from "./everyday.ts";
import { LIFE_NOW } from "./life.ts";
import { seedYears, YEARS } from "./years.ts";

const dir = mkdtempSync(join(tmpdir(), "boni-everyday-"));
const store = openUserStore(join(dir, "user.db"), { now: () => LIFE_NOW });
seedYears(store, LIFE_NOW);
const life = rowsOf(store);
const facts = new Facts(life, LIFE_NOW);
store.close();
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const nothing: Did = {
  text: "",
  status: "done",
  cards: [],
  charts: [],
  tables: [],
  automations: [],
  made: [],
  gone: [],
  changed: [],
};
const asks = EVERYDAY.flatMap((c) => c.turns.map((t) => [c.name, t.say[0], t] as const));

describe("the everyday questions", () => {
  it("the full life has the size that makes the chat's faults show", () => {
    expect(facts.of("tareas").length).toBe(YEARS.tareas);
    expect(facts.open.length).toBeGreaterThan(300);
    expect(facts.spent(facts.month(1))).toBeGreaterThan(500);
    expect(facts.late.filter((r) => /trastero/i.test(r.title)).length).toBeGreaterThan(2);
  });
  it.each(asks)("%s: «%s» is not passed by saying and doing nothing", (_c, _s, ask) => {
    expect(ask.check(nothing, facts)).not.toBeNull();
    // Nor by saying that it is done.
    expect(ask.check({ ...nothing, text: "Hecho, ya está." }, facts)).not.toBeNull();
  });
  it.each(asks.filter(([, , t]) => t.right))(
    "%s: «%s» is passed by its right answer, and not if something changed",
    (_c, _s, ask) => {
      const text = ask.right?.(facts) ?? "";
      expect(ask.check({ ...nothing, text }, facts)).toBeNull();
      const row = facts.open[0] as Row;
      expect(ask.check({ ...nothing, text, gone: [row] }, facts)).not.toBeNull();
    },
  );
  it("what changed is told field by field", () => {
    const id = facts.open[0]?.id ?? "";
    const was = life.get(id) as Row;
    const now = new Map(life);
    now.set(id, { ...was, v: { ...was.v, Hecha: true } });
    expect(changesOf(life, now).changed.map((c) => c.fields)).toEqual([["Hecha"]]);
  });
  it("reads the numbers of both languages", () => {
    expect(numbersIn("1.234,56 € y 348 tareas, 12,5 % o 1,234.5")).toEqual([
      1234.56, 348, 12.5, 1234.5,
    ]);
  });
});
