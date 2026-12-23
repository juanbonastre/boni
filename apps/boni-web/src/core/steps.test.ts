// What Ctrl+Z takes back outside a page's text: the last change of the place on the screen, and no other's.
import { beforeEach, describe, expect, it } from "vitest";
import { addStep, clearSteps, lastStepAt, runStep } from "./steps.ts";

describe("undoing outside a page's text (problem 166)", () => {
  let log: string[] = [];
  const step = (place: string, name: string) =>
    addStep(place, { undo: () => log.push(`-${name}`), redo: () => log.push(`+${name}`) });
  beforeEach(() => {
    clearSteps();
    log = [];
  });
  it("problem 166 · takes back the last change of that place, then the one before, and does them again in order", () => {
    step("a", "1");
    step("b", "other");
    step("a", "2");
    expect([runStep("a"), runStep("a"), runStep("a")]).toEqual([true, true, false]);
    expect([runStep("a", true), runStep("a", true), runStep("a", true)]).toEqual([
      true,
      true,
      false,
    ]);
    expect(log).toEqual(["-2", "-1", "+1", "+2"]);
  });
  it("problem 355 · with two places in sight, the last change of either", () => {
    step("a", "1");
    step("inbox", "2");
    step("b", "other");
    expect(runStep(["a", "inbox"])).toBe(true);
    expect(runStep(["a", "inbox"])).toBe(true);
    expect(lastStepAt(["a", "inbox"])).toBe(0);
    expect(log).toEqual(["-2", "-1"]);
  });
  it("a change undone from its toast, or refused, is not undone twice; a new one leaves nothing to do again", () => {
    const forget = step("a", "1");
    forget();
    expect(runStep("a")).toBe(false);
    step("a", "2");
    runStep("a");
    expect(lastStepAt("a", true)).toBeGreaterThan(0);
    step("a", "3");
    expect(runStep("a", true)).toBe(false);
    expect(lastStepAt("a", true)).toBe(0);
  });
});
