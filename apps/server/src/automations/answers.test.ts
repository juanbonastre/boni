/**
 * A «Preguntar» answered at awkward moments, and a run undone after what it made was deleted for good (task 244): no
 * answer is lost, and nothing keeps the owner from cancelling or undoing.
 */
import { join } from "node:path";
import { openUserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { purgeOne } from "../trash.ts";
import {
  answering,
  CODE,
  CREATE,
  folder,
  held,
  made,
  OWNER,
  ok,
  ran,
  START,
  type StepSpec,
  scheduler,
  seeded,
} from "./run.test-util.ts";
import {
  answerAsk,
  answerRun,
  interruptRuns,
  runView,
  settled,
  undoAutomationRun,
} from "./runs.ts";
import { askCardId } from "./waits.ts";

const files = folder("answers");
afterAll(() => files.done());
const real = () => Date.now();
const ask = (name: string): StepSpec => [name, "ask", { question: `¿${name}?`, answer: "yesNo" }];

describe("the answers of a run that waits", () => {
  it("one given while the run goes on with another is taken, and none is taken twice", async () => {
    const s = files.store(real);
    const a = made(s, [START, ask("Una"), ask("Otra"), CODE("yes"), CREATE("tras otra")], {
      arrows: [
        ["Inicio", "Una"],
        ["Inicio", "Otra"],
        ["Una", "Código"],
        ["Otra", "Crear"],
      ],
    });
    ok(a.publish());
    const w = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
    expect(w.state).toBe("waiting");
    const h = held(answering());
    const hand = { ...OWNER, now: Date.now() };
    const answer = (step: string) =>
      answerRun(s, a.id, w.id, a.step(step), 0, { yes: true }, hand, h.box);
    expect(answer("Una")).toEqual({ run: w.id });
    await h.arrived;
    // Its code runs now: the same question again is late, the other is not.
    expect(answer("Una")).toEqual({ gone: true });
    expect(answer("Otra")).toEqual({ run: w.id });
    // Its turn is behind this one: were it lost to a restart, the scheduler has it as due.
    const waits = s.journal.waitAutomationRun;
    let due: string[] = [];
    s.journal.waitAutomationRun = (...x) => {
      waits(...x);
      queueMicrotask(() => {
        due = s.journal.automationWaitsDue(Date.now(), 10);
      });
    };
    h.open();
    await settled(s);
    expect(due).toEqual([w.id]);
    expect(ok(runView(s, a.id, w.id)).run.state).toBe("done");
  });

  it("one whose turn a restart took goes on at the scheduler's next minute", async () => {
    const path = join(files.dir, "restart.db");
    const s = openUserStore(path, { now: real });
    seeded(s);
    const a = made(s, [START, ask("Una"), CREATE("tras")]);
    ok(a.publish());
    const w = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
    // Answered, and the server stops before the run has its turn: only what is written is left.
    const given = { value: true, by: { integrity: "user", sensitivity: "personal", sources: [] } };
    s.journal.setAutomationWaitAnswers(
      w.id,
      JSON.stringify({ [a.step("Una")]: { "0": given } }),
      true,
    );
    s.close();
    const again = openUserStore(path, { now: real });
    interruptRuns(again);
    await scheduler(again).at(Date.now() + 60_000);
    expect(ok(runView(again, a.id, w.id)).run.state).toBe("done");
    again.close();
  });

  it("the last answer of a step makes its wait due, whatever its limit", async () => {
    const s = files.store(real);
    const a = made(s, [START, ask("Una"), CREATE("tras")]);
    ok(a.publish());
    const w = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
    expect(s.journal.automationWaitsDue(Date.now(), 10)).toEqual([]);
    const hand = { ...OWNER, now: Date.now() };
    expect(answerAsk(s, askCardId(w.id, a.step("Una"), 0), { yes: true }, hand)).toEqual({
      run: w.id,
    });
    expect(s.journal.automationWaitsDue(Date.now(), 10)).toEqual([w.id]);
    await settled(s);
  });
});

describe("a run whose row was deleted for good", () => {
  const purgeFirst = (s: ReturnType<typeof files.store>, run: string) => {
    const row = s.runOps(run)[0]?.target as string;
    s.remove(row, { actor: "user", device: "d_portatil" });
    purgeOne(s, row, "d_portatil");
  };

  it("is undone without it: the rest it made goes, and nothing is left to undo", async () => {
    const s = files.store(real);
    const a = made(s, [START, CREATE("A", "yes", "Crear A"), CREATE("B", "yes", "Crear B")]);
    ok(a.publish());
    const w = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
    const other = s.runOps(w.id)[1]?.target as string;
    purgeFirst(s, w.id);
    expect(ok(runView(s, a.id, w.id)).undoable).toBe(true);
    ok(undoAutomationRun(s, a.id, w.id, OWNER));
    expect(s.get(other)?.entity.deleted).toBeDefined();
    expect(s.runUndoable(w.id)).toBe(false);
    expect(s.audit.verify().ok).toBe(true);
  });

  it("is cancelled while it waits, though nothing is left to undo", async () => {
    const s = files.store(real);
    const a = made(s, [START, CREATE("A", "yes", "Crear A"), ask("Una")]);
    ok(a.publish());
    const w = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
    purgeFirst(s, w.id);
    ok(undoAutomationRun(s, a.id, w.id, OWNER));
    expect(ok(runView(s, a.id, w.id)).run.state).toBe("cancelled");
  });
});
