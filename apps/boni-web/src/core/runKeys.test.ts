import { describe, expect, it } from "vitest";
import { type KeyedRun, keyRuns } from "./runKeys.ts";

const keys = (runs: readonly KeyedRun[]) => runs.map((r) => r.key);

describe("the keys of a page's runs of text (problem 24)", () => {
  const one = keyRuns([], [["a", "b", "c"]]);

  it("a run keeps its key without its first block, and with another before it", () => {
    expect(keys(one)).toEqual(["run-a"]);
    const cut = keyRuns(one, [["b", "c"]]);
    expect(keys(cut)).toEqual(["run-a"]);
    expect(keys(keyRuns(cut, [["a", "b", "c"]]))).toEqual(["run-a"]);
    expect(keys(keyRuns(one, [["x", "a", "b", "c"]]))).toEqual(["run-a"]);
  });

  it("a run whose blocks are all new keeps the key of the one in its place", () => {
    expect(keys(keyRuns(one, [["x"]]))).toEqual(["run-a"]);
  });

  it("task 211 · a «/» line that became a number hands its key to no one: the line after it is another editor", () => {
    const line = keyRuns([], [["a"]]);
    expect(keys(keyRuns(line, [["x"]], undefined, new Set(["a", "x"])))).toEqual(["run-x"]);
    expect(keys(keyRuns(line, [["x"]], undefined, new Set(["x"])))).toEqual(["run-a"]);
  });

  it("a run split in two: one part keeps the key, the other gets its own; joined again, one key", () => {
    const split = keyRuns(one, [["a"], ["b", "c"]]);
    expect(keys(split)).toEqual(["run-a+", "run-a"]);
    expect(keys(keyRuns(split, [["a", "b", "c"]]))).toEqual(["run-a"]);
  });

  it("task 211 · split in two, the part with the caret keeps the key, however few blocks it has", () => {
    expect(keys(keyRuns(one, [["a"], ["b", "c"]], "a"))).toEqual(["run-a", "run-b"]);
    expect(keys(keyRuns(one, [["a"], ["b", "c"]], "c"))).toEqual(["run-a+", "run-a"]);
    // The caret's block deleted: as with no caret.
    expect(keys(keyRuns(one, [["a"], ["c"]], "b"))).toEqual(["run-a", "run-c"]);
  });

  it("two runs never share a key", () => {
    // The run named after «b» lost it; «b» then starts another run.
    const two = keyRuns([], [["a"], ["b", "c"]]);
    const cut = keyRuns(two, [["a"], ["c"]]);
    const moved = keyRuns(cut, [["a"], ["c"], ["b"]]);
    expect(keys(moved)).toEqual(["run-a", "run-b", "run-b+"]);
  });
});
