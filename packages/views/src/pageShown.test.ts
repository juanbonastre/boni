import { describe, expect, it } from "vitest";
import type { PageBlock } from "./page.ts";
import { blockNames, shownAs, shownIsOld } from "./pageShown.ts";

/** What an automation shows in a page's block and what each block is called (phase F17). Invented data. */

const kind = (b: PageBlock) => (b.type === "text" ? "Texto" : "Gráfica");
const blocks = [
  { id: "b_1", type: "text", text: "" },
  { id: "b_2", type: "graph", title: "Gasto por día" },
  { id: "b_3", type: "text" },
  { id: "b_4", type: "text", text: "  Lo que queda del mes\ny lo demás" },
  { id: "b_5", type: "graph", title: "Gasto por día" },
  { id: "b_6", type: "text", text: "Texto 2" },
] as unknown as PageBlock[];

describe("a page's blocks by their name", () => {
  it("AU-130 · each block has a name that is its own in the page: its words, or its kind and a number", () => {
    const names = blockNames(blocks, kind);
    expect(names).toEqual({
      b_1: "Texto",
      b_2: "Gasto por día",
      b_3: "Texto 2",
      b_4: "Lo que queda del mes",
      b_5: "Gasto por día 2",
      b_6: "Texto 2 2",
    });
    expect(new Set(Object.values(names)).size).toBe(blocks.length);
    // Renamed or moved, it is the same block: names are by id, never what is saved.
    const renamed = blocks.map((b) => (b.id === "b_2" ? { ...b, title: "Otro" } : b)).reverse();
    expect(blockNames(renamed as PageBlock[], kind).b_2).toBe("Otro");
  });

  it("AU-134 · a chart, a number, a table and a text take a result; a button and a control do not", () => {
    const as = (type: string) => shownAs({ type } as PageBlock);
    expect(["graph", "bars", "number", "database", "text", "callout"].map(as)).toEqual([
      "chart",
      "chart",
      "number",
      "table",
      "text",
      "text",
    ]);
    expect(["button", "choice", "month", "h1", "divider"].map(as)).toEqual(Array(5).fill(null));
  });

  it("AU-134 · a result is old once the controls its button was pressed with hold something else", () => {
    expect(
      shownIsOld({ values: { month: "2026-11", cat: "e_1" } }, { month: "2026-11", cat: "e_1" }),
    ).toBe(false);
    expect(shownIsOld({ values: { month: "2026-11" } }, { month: "2026-12" })).toBe(true);
    // One passed empty that holds something now; one the button does not pass changes nothing.
    expect(shownIsOld({ values: { month: "2026-11", cat: "" } }, { month: "2026-11" })).toBe(false);
    expect(
      shownIsOld({ values: { month: "2026-11", cat: "" } }, { month: "2026-11", cat: "e_1" }),
    ).toBe(true);
    expect(shownIsOld({ values: { month: "2026-11" } }, { month: "2026-11", cat: "e_1" })).toBe(
      false,
    );
    // Nobody pressed: a «Programada» showed it, and no control decided it.
    expect(shownIsOld({}, { month: "2026-12" })).toBe(false);
  });
});
