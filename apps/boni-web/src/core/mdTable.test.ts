import { describe, expect, it } from "vitest";
import { tableOf } from "./mdTable.ts";

const cells = (row: { text: string }[] | undefined) => row?.map((c) => c.text);

describe("problem 272 · a Markdown table read from a block's text", () => {
  it("reads its head, its rows and how each column is aligned, and where each cell is in the text", () => {
    const text =
      "| Día | Gasto \\| neto | Nota |\n|:---|---:|:-:|\n| 1 | **5** |  |\n| 2 | 7 | fin |";
    const t = tableOf(text);
    expect(cells(t?.head)).toEqual(["Día", "Gasto | neto", "Nota"]);
    expect(t?.align).toEqual(["left", "right", "center"]);
    expect(t?.rows.map(cells)).toEqual([
      ["1", "**5**", ""],
      ["2", "7", "fin"],
    ]);
    const second = t?.rows[1]?.[2];
    expect(text.slice(second?.from, second?.to)).toBe("fin");
    expect(text.slice(0, t?.head[1]?.to)).toBe("| Día | Gasto \\| neto");
  });

  it("without the outer bars, after a paragraph's line, and with a row longer than the head kept whole", () => {
    const t = tableOf("Gastos de hoy\na | b\n--|--\n1 | 2 | 3\n4");
    expect(t?.before).toBe("Gastos de hoy");
    expect(t?.rows.map(cells)).toEqual([["1", "2", "3"], ["4"]]);
    expect(t?.width).toBe(3);
  });

  it("is no table without its line of dashes, or with another number of them", () => {
    for (const text of [
      "a | b",
      "| a | b |\n| 1 | 2 |",
      "| a | b |\n|---|",
      "Uno\n---",
      "> [!note] a | b\n> uno",
    ])
      expect(tableOf(text), text).toBeNull();
  });
});
