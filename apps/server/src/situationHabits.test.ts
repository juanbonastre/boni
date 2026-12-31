// What Boni proposes by how he takes its calls while a situation of his goes on (docs/situaciones.md §5, D-180): four in a row
// the same way, or three «No es así»; once a day among all that learns, only with «Aprender», and never by itself. How each
// call counts is in calls.test.ts.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { restoreBackup } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { folder, HOUR, MINUTE, NOW, ZONE } from "./automations/run.test-util.ts";
import { byHand, toldSign } from "./automations/situation.ts";
import { intentionView, setIntention } from "./intention.ts";
import { DAY, markSuggested, setLearning } from "./learning.ts";
import {
  answerHabit,
  habitCards,
  habitCounts,
  noteCall,
  noteNotSo,
  type Taken,
  tidyHabits,
} from "./situationHabits.ts";
import {
  addSituation,
  changeSituation,
  removeSituation,
  SITUATIONS,
  sayByAutomation,
  sayByHand,
  situationSigns,
} from "./situations.ts";

const files = folder("situation-habits");
afterAll(files.done);
beforeEach(() => {
  SITUATIONS.on = true;
});
afterEach(() => {
  SITUATIONS.on = false;
});
const ME = { id: "d_movil", name: "Móvil de ejemplo" };

function world() {
  const store = files.store();
  let now = NOW;
  const make = (name: string, signs: object[] = []) => {
    const r = addSituation(store, ME, { name, signs });
    if (typeof r === "string") throw new Error(r);
    return r.id;
  };
  return {
    store,
    make,
    /** One that goes on, begun by hand. */
    on(name: string, ago = 0) {
      const id = make(name);
      sayByHand(store, id, { on: true }, now - ago);
      return id;
    },
    calls(...how: Taken[]) {
      for (const h of how) noteCall(store, h, now);
      return tidyHabits(store, now);
    },
    later: (ms: number) => {
      now += ms;
      return tidyHabits(store, now);
    },
    cards: () => habitCards(store).map((c) => [c.situation, c.habit]),
    answer: (situation: string, habit: string, yes: boolean) =>
      answerHabit(store, { situation, habit, yes }, now),
    rules: () => intentionView(store, now).rules,
  };
}

describe("four in a row the same way (D-180)", () => {
  it("D-180 · put off four times in a row it proposes to wait for its end; «Sí» is a rule like the ones he sets, and nothing changes before", () => {
    const w = world();
    const car = w.on("En el coche");
    expect(w.calls("later", "later", "later")).toBe(false);
    expect(w.calls("taken", "later", "later", "later")).toBe(false);
    expect(w.cards()).toEqual([]);
    expect(w.calls("later")).toBe(true);
    expect(w.cards()).toEqual([[car, "later"]]);
    expect(w.rules()).toEqual({});
    setIntention(w.store, { situation: car, rule: { notices: "silent" } }, NOW);
    expect(w.answer(car, "later", true)).toBe("ok");
    expect(w.rules()).toEqual({ [car]: { notices: "silent", calls: "later" } });
    expect(w.cards()).toEqual([]);
    expect(w.answer(car, "later", true)).toBe("gone");
  });

  it("D-180 · let go four times it proposes a notice; taken, nothing; and nothing that its rule says already", () => {
    const w = world();
    const work = w.on("En el trabajo");
    w.calls("taken", "taken", "taken", "taken", "taken");
    expect(w.cards()).toEqual([]);
    w.calls("passed", "passed", "passed", "passed");
    expect(w.cards()).toEqual([[work, "notice"]]);
    // He sets it himself meanwhile: the card has nothing left to say.
    setIntention(w.store, { situation: work, rule: { calls: "no" } }, NOW);
    expect(w.cards()).toEqual([]);
    expect(w.answer(work, "notice", true)).toBe("gone");
    expect(w.later(MINUTE)).toBe(true);
    // With a rule that says less, it is still worth it.
    setIntention(w.store, { situation: work, rule: { calls: "later" } }, NOW);
    expect(w.later(DAY)).toBe(true);
    expect(w.cards()).toEqual([[work, "notice"]]);
  });

  it("D-180 · «No» is for good, and only for that; and no answer is one that waits, not another card each day", () => {
    const w = world();
    const car = w.on("En el coche");
    w.calls("later", "later", "later", "later");
    expect(w.answer(car, "later", false)).toBe("ok");
    expect(w.rules()).toEqual({});
    w.later(DAY);
    w.calls("later", "later", "later", "later");
    expect(w.cards()).toEqual([]);
    w.calls("passed", "passed", "passed", "passed");
    expect(w.cards()).toEqual([[car, "notice"]]);
    expect(w.later(DAY)).toBe(false);
    expect(w.cards()).toHaveLength(1);
  });

  it("D-180 · of several that go on it is the one that began last; with none, nobody's; one it was let ring in is not counted", () => {
    const w = world();
    w.calls("later", "later", "later", "later");
    expect(habitCounts(w.store)).toEqual({});
    w.on("De vacaciones", 5 * HOUR);
    const car = w.on("En el coche", HOUR);
    w.calls("later", "taken", "passed");
    expect(habitCounts(w.store)).toEqual({ [car]: { taken: 1, later: 1, passed: 1 } });
    noteCall(w.store, "later", NOW, [car]);
    expect(habitCounts(w.store)[car]?.later).toBe(1);
    // The last twenty, with no hour of any.
    w.calls(...Array<Taken>(25).fill("taken"));
    expect(habitCounts(w.store)[car]).toEqual({ taken: 20, later: 0, passed: 0 });
    const kept = JSON.parse(w.store.setting("live:situation-habits") as string);
    expect(kept).toEqual({ [car]: { calls: Array(20).fill("taken") } });
  });

  it("D-180 · one suggestion a day among all that learns; «Aprender» off, it neither counts nor proposes, and the card hides", () => {
    const w = world();
    const car = w.on("En el coche");
    markSuggested(w.store, NOW - HOUR);
    expect(w.calls("later", "later", "later", "later")).toBe(false);
    expect(w.later(DAY - HOUR - 1)).toBe(false);
    expect(w.later(1)).toBe(true);
    expect(w.cards()).toEqual([[car, "later"]]);
    setLearning(w.store, false);
    expect(w.cards()).toEqual([]);
    expect(w.answer(car, "later", true)).toBe("gone");
    w.calls("passed");
    setLearning(w.store, true);
    expect(habitCounts(w.store)).toEqual({ [car]: { taken: 0, later: 4, passed: 0 } });
    SITUATIONS.on = false;
    expect(w.cards()).toEqual([]);
    expect(w.calls("later")).toBe(false);
  });

  it("D-180 · three «No es así» with the same signs propose to look at them; with others it counts again", () => {
    const w = world();
    const s = w.make("En casa", [{ kind: "bluetooth" }]);
    for (let i = 0; i < 2; i++) noteNotSo(w.store, s);
    changeSituation(w.store, ME, s, { signs: [{ kind: "bluetooth" }] });
    noteNotSo(w.store, s);
    expect(w.later(MINUTE)).toBe(false);
    for (let i = 0; i < 2; i++) noteNotSo(w.store, s);
    expect(w.later(MINUTE)).toBe(true);
    expect(w.cards()).toEqual([[s, "signs"]]);
    // He changes them before he answers: there is nothing left to look at.
    changeSituation(w.store, ME, s, { signs: [] });
    expect(w.cards()).toEqual([]);
    expect(w.later(MINUTE)).toBe(true);
  });

  it("D-180 · «No es así» counts where his signs said it, not where he or an automation of his did", async () => {
    const w = world();
    const s = w.make("En casa", [{ kind: "bluetooth" }]);
    const [sign] = situationSigns(w.store, s);
    const end = (now: number) => byHand(w.store, s, { on: false }, { now, zone: ZONE });
    const tells = (state: string, now: number) =>
      toldSign(w.store, ME, { sign, state, ago: 0 }, { now, zone: ZONE });
    sayByHand(w.store, s, { on: true }, NOW);
    expect(await end(NOW + MINUTE)).toBe("ok");
    expect(w.store.setting("live:situation-habits")).toBeNull();
    sayByAutomation(w.store, s, { when: "began", until: null, test: false }, NOW + 2 * MINUTE);
    expect(await end(NOW + 3 * MINUTE)).toBe("ok");
    expect(w.store.setting("live:situation-habits")).toBeNull();
    for (let i = 1; i < 4; i++) {
      await tells("ended", NOW + i * DAY);
      await tells("began", NOW + i * DAY + HOUR);
      expect(await end(NOW + i * DAY + HOUR + MINUTE)).toBe("ok");
      // Said twice, it is one.
      expect(await end(NOW + i * DAY + HOUR + 2 * MINUTE)).toBe("ok");
    }
    const kept = JSON.parse(w.store.setting("live:situation-habits") as string);
    expect(kept[s].notSo).toEqual({ n: 3, signs: sign });
  });

  it("D-180 · a «No» to a rule for his calls leaves the other proposal: three «No es así» are asked about though he goes on putting them off", () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    sayByHand(w.store, car, { on: true }, NOW);
    w.calls("later", "later", "later", "later");
    expect(w.answer(car, "later", false)).toBe("ok");
    for (let i = 0; i < 3; i++) noteNotSo(w.store, car);
    w.calls("later", "later", "later", "later");
    w.later(2 * DAY);
    expect(w.cards()).toEqual([[car, "signs"]]);
  });

  it("D-180 · one deleted with «Aprender» off leaves nothing counted, and with the switch off nothing is lost", () => {
    const w = world();
    const car = w.on("En el coche");
    w.calls("later", "later");
    SITUATIONS.on = false;
    tidyHabits(w.store, NOW);
    SITUATIONS.on = true;
    expect(Object.keys(habitCounts(w.store))).toEqual([car]);
    setLearning(w.store, false);
    removeSituation(w.store, car);
    tidyHabits(w.store, NOW);
    expect(habitCounts(w.store)).toEqual({});
  });

  it("D-180 · deleted, nothing of it is left; its counts are in no daily copy; and an answer that does not fit is refused", () => {
    const w = world();
    const car = w.on("En el coche");
    w.calls("later", "later", "later", "later");
    const key = randomBytes(32);
    const [sealed, plain] = [`${files.dir}/copia.sealed`, `${files.dir}/copia.db`] as const;
    w.store.backupTo(sealed, key);
    restoreBackup(sealed, key, plain);
    expect(readFileSync(plain).includes(car)).toBe(true);
    expect(readFileSync(plain).includes("live:situation-habits")).toBe(false);
    for (const bad of [
      null,
      { situation: car, habit: "no", yes: true },
      { situation: car, habit: "later" },
      { situation: car, habit: "later", yes: true, more: 1 },
      { situation: 3, habit: "later", yes: true },
    ])
      expect(answerHabit(w.store, bad, NOW)).toBe("bad");
    expect(w.answer("s_otra", "later", true)).toBe("gone");
    removeSituation(w.store, car);
    w.later(MINUTE);
    expect(w.store.setting("situation-habits")).toBeNull();
    expect(w.store.setting("live:situation-habits")).toBeNull();
  });
});
