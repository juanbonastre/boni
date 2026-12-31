import { describe, expect, it } from "vitest";
import { segmentsOf } from "./grid.ts";
import { putBy, toEdge } from "./nesting.ts";
import { type PageBlock, pageErrors } from "./page.ts";

const text = (id: string, more: object = {}) =>
  ({ id, type: "bullet", text: id, ...more }) as PageBlock;
const at = (row: string, col: number, w: number) => ({ at: { row, col, w } });
const said = (blocks: PageBlock[] | null) => {
  expect(pageErrors({ version: 1, blocks })).toEqual([]);
  return segmentsOf(blocks ?? []).map((s) =>
    s.kind === "flow"
      ? `${s.block.id}${"indent" in s.block && s.block.indent ? s.block.indent : ""}`
      : s.cols.map((c) => `${c.w}:${c.blocks.map((b) => b.id).join("")}`).join(" | "),
  );
};
const page = [
  text("a"),
  text("b", { indent: 1 }),
  text("c"),
  text("x", at("r", 0, 4)),
  text("y", at("r", 1, 8)),
  text("z"),
];

describe("D-170: a block put by another or at an edge, by the editor and by the chat", () => {
  it("goes with what is nested under it in the page's flow, and alone into a row", () => {
    expect(said(putBy(page, "a", "z", "below"))).toEqual(["c", "4:x | 8:y", "z", "a", "b1"]);
    expect(said(putBy(page, "c", "a", "below"))).toEqual(["a", "b1", "c", "4:x | 8:y", "z"]);
    expect(said(putBy(page, "z", "x", "below"))).toEqual(["a", "b1", "c", "4:xz | 8:y"]);
    expect(said(putBy(page, "z", "c", "left"))).toEqual(["a", "b1", "6:z | 6:c", "4:x | 8:y"]);
    // Under itself, or by one that is not there: nowhere to go.
    expect(putBy(page, "a", "b", "below")).toBeNull();
    expect(putBy(page, "a", "no", "below")).toBeNull();
  });

  it("goes to the start or the end: out of its list, or out of its row as wide as it was", () => {
    expect(said(toEdge(page, "a", "end"))).toEqual(["c", "4:x | 8:y", "z", "a", "b1"]);
    expect(said(toEdge(page, "b", "start"))).toEqual(["b", "a", "c", "4:x | 8:y", "z"]);
    // The row it leaves has one column left: the whole width again.
    expect(said(toEdge(page, "x", "end"))).toEqual(["a", "b1", "c", "y", "z", "4:x"]);
    const three = [
      ...page,
      text("w", at("q", 0, 3)),
      text("v", at("q", 1, 3)),
      text("u", at("q", 2, 6)),
    ];
    expect(said(toEdge(three, "v", "start"))[0]).toBe("3:v");
    expect(said(toEdge(three, "v", "start")).at(-1)).toBe("3:w | 6:u");
  });
});
