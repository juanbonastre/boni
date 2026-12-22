import { describe, expect, it } from "vitest";
import { mergeViews, type SavedView } from "./page.ts";

/** A collection's views changed in two tabs at once (task 217, problem 89). */
const view = (id: string, more: Partial<SavedView> = {}): SavedView => ({
  id,
  name: id,
  layout: "table",
  ...more,
});
const ids = (l: readonly SavedView[]) => l.map((v) => v.id);
const was = [view("a"), view("b")];

describe("mergeViews", () => {
  it("one added on each side: both stay, the new one after the one it was put after", () => {
    const out = mergeViews(was, [view("a"), view("mia"), view("b")], [...was, view("suya")]);
    expect(ids(out)).toEqual(["a", "mia", "b", "suya"]);
  });
  it("one view changed on both sides keeps each setting; the same setting, as it is here", () => {
    const out = mergeViews(
      was,
      [view("a", { sort: { field: "f_x" }, name: "Mía" }), view("b")],
      [view("a", { layout: "board", name: "Suya" }), view("b")],
    );
    expect(out[0]).toEqual({
      ...view("a"),
      layout: "board",
      sort: { field: "f_x" },
      name: "Mía",
    });
  });
  it("one deleted stays deleted, on either side, unless the other changed it", () => {
    expect(ids(mergeViews(was, [view("a")], [...was, view("c")]))).toEqual(["a", "c"]);
    expect(ids(mergeViews(was, [view("a", { name: "X" }), view("b")], [view("a")]))).toEqual(["a"]);
    expect(ids(mergeViews(was, [view("a")], [view("a"), view("b", { name: "Suya" })]))).toEqual([
      "a",
      "b",
    ]);
  });
  it("nobody else changed them: as they are here, their order too", () => {
    const mine = [view("b"), view("a")];
    expect(mergeViews(was, mine, was)).toEqual(mine);
    expect(mergeViews([], mine, [])).toEqual(mine);
  });
});
