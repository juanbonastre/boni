import { dropped, withFolded, withoutBlocks } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { Page } from "./agent.ts";
import {
  countedAbove,
  duplicated,
  indented,
  linesApart,
  moved,
  pastedInto,
  rangeIds,
  replacedBy,
  withBlocksBack,
} from "./selection.ts";

type Block = Page["spec"]["blocks"][number];
const text = (id: string, t: string, extra: Record<string, unknown> = {}) =>
  ({ id, type: "text", text: t, ...extra }) as Block;
const page: Block[] = [
  text("a", "Uno"),
  { id: "b", type: "bullet", text: "Dos" } as Block,
  { id: "c", type: "divider" } as Block,
  text("d", "Cuatro"),
];
let n = 0;
const newId = () => `n${++n}`;

describe("a closed toggle and what it folds (problem 385)", () => {
  const list: Block[] = [
    text("a", "Uno"),
    { id: "t", type: "toggle", text: "Lista", open: false } as Block,
    text("t1", "Dentro", { indent: 1 }),
    text("t2", "Más dentro", { indent: 2 }),
    text("z", "Fuera"),
  ];
  const folded = new Set(["t1", "t2"]);
  it("go together; an open one's blocks are chosen by themselves", () => {
    expect(withFolded(list, ["t"])).toEqual(["t", "t1", "t2"]);
    expect(withFolded(list, ["a", "z"])).toEqual(["a", "z"]);
    const open = list.map((b) => (b.id === "t" ? ({ ...b, open: true } as Block) : b));
    expect(withFolded(open, ["t"])).toEqual(["t"]);
    expect(withoutBlocks(list, withFolded(list, ["t"]), newId).map((b) => b.id)).toEqual([
      "a",
      "z",
    ]);
  });
  it("Tab takes them as far as it goes, and no further: at the margin nothing falls out of it", () => {
    const depths = (b: Block[]) => b.map((x) => ("indent" in x && x.indent) || 0);
    expect(depths(indented(list, withFolded(list, ["t"]), -1))).toEqual([0, 0, 1, 2, 0]);
    const inner = indented(list, withFolded(list, ["t"]), 1);
    expect(depths(inner)).toEqual([0, 1, 2, 3, 0]);
    expect(indented(inner, withFolded(inner, ["t"]), -1)).toEqual(list);
  });
  it("in a column, what is nested is what is under it there", () => {
    const at = (col: number) => ({ row: "r", col, w: 6 });
    const placed = list.map((b, i) => ({ ...b, at: at(i < 3 ? 0 : 1) }) as Block);
    expect(withFolded(placed, ["t"])).toEqual(["t", "t1"]);
  });
  it("a block moved past one goes past all of it, never into what is not seen", () => {
    expect(moved(list, ["z"], -1, folded)?.map((b) => b.id)).toEqual(["a", "z", "t", "t1", "t2"]);
    expect(moved(list, ["a"], 1, folded)?.map((b) => b.id)).toEqual(["t", "t1", "t2", "a", "z"]);
    expect(moved(list, ["t", "t1", "t2"], 1, folded)?.map((b) => b.id)).toEqual([
      "a",
      "z",
      "t",
      "t1",
      "t2",
    ]);
  });
});

describe("blocks selected as a whole (Notion's)", () => {
  it("a range is every block between two, in the page's order, whichever comes first", () => {
    expect(rangeIds(page, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rangeIds(page, "a", "a")).toEqual(["a"]);
    expect(rangeIds(page, "a", "zz")).toEqual([]);
  });

  it("delete, duplicate, move and indent act on the selected blocks only", () => {
    expect(withoutBlocks(page, ["b", "c"], newId).map((b) => b.id)).toEqual(["a", "d"]);
    expect(withoutBlocks(page, ["a", "b", "c", "d"], newId)).toEqual([
      { id: expect.any(String), type: "text", text: "" },
    ]);
    const dup = duplicated(page, ["a", "b"], newId);
    expect(dup.blocks.map((b) => b.id)).toEqual(["a", "b", ...dup.ids, "c", "d"]);
    expect(dup.blocks[2]).toMatchObject({ type: "text", text: "Uno" });
    expect(moved(page, ["b", "c"], -1)?.map((b) => b.id)).toEqual(["b", "c", "a", "d"]);
    expect(moved(page, ["a"], -1)).toBeNull();
    expect(moved(page, ["c"], 1)?.map((b) => b.id)).toEqual(["a", "b", "d", "c"]);
    const deeper = indented(page, ["b", "c", "d"], 1);
    expect(deeper[1]).toMatchObject({ id: "b", indent: 1 });
    expect(deeper[2]).toEqual(page[2]);
    expect(deeper[3]).toMatchObject({ id: "d", indent: 1 });
    expect(indented(deeper, ["b"], -1)[1]).not.toHaveProperty("indent");
  });

  it("pasting several blocks into a text: the text before joins the first, the text after the last", () => {
    const incoming = [
      text("x", "pegado uno"),
      { id: "y", type: "bullet", text: "pegado dos" } as Block,
    ];
    const r = pastedInto(page, { id: "a", start: 1, end: 2 }, incoming, newId);
    expect(r?.blocks.map((b) => [b.type, "text" in b ? b.text : ""])).toEqual([
      ["text", "Upegado uno"],
      ["bullet", "pegado doso"],
      ["bullet", "Dos"],
      ["divider", ""],
      ["text", "Cuatro"],
    ]);
    expect(r?.focus).toEqual({ block: r?.blocks[1]?.id, at: "pegado dos".length });
    // An empty plain block becomes the first pasted block (a heading stays a heading).
    const empty = [text("e", "")];
    const h = pastedInto(
      empty,
      { id: "e", start: 0, end: 0 },
      [{ id: "h", type: "heading", text: "Título", level: 2 } as Block, text("p", "Párrafo")],
      newId,
    );
    expect(h?.blocks).toEqual([
      { id: "e", type: "heading", text: "Título", level: 2 },
      { id: expect.any(String), type: "text", text: "Párrafo" },
    ]);
  });

  it("pasted at the end of a closed toggle, what it holds stays in it (t02-09)", () => {
    const toggle = (open?: true) =>
      ({ id: "t", type: "toggle", text: "Plan", ...(open ? { open } : {}) }) as Block;
    const inside = { ...text("i", "dentro"), indent: 1 } as Block;
    const said = (r: ReturnType<typeof pastedInto>) =>
      r?.blocks.map((b) => {
        const { indent = 0, text: words } = b as { indent?: number; text: string };
        return "  ".repeat(indent) + words;
      });
    const lines = [text("x", " uno"), text("y", "dos")];
    const end = { id: "t", start: 4, end: 4 };
    for (const t of [toggle(), toggle(true)]) {
      const r = pastedInto([t, inside, text("z", "fuera")], end, lines, newId);
      expect(said(r)).toEqual(["Plan uno", "  dentro", "dos", "fuera"]);
      expect(r?.focus).toEqual({ block: r?.blocks[2]?.id, at: 3 });
    }
    // Its name cut in two: what it holds stays in it, and is not in sight.
    expect(
      said(pastedInto([toggle(), inside], { id: "t", start: 2, end: 2 }, lines, newId)),
    ).toEqual(["Pl uno", "  dentro", "dosan"]);
    // A heading or a list pasted there comes after it too.
    const list = [
      { id: "p", type: "bullet", text: "a" },
      { id: "q", type: "bullet", text: "b", indent: 1 },
    ] as Block[];
    expect(said(pastedInto([toggle(), inside], end, list, newId))).toEqual([
      "Plan",
      "  dentro",
      "a",
      "  b",
    ]);
    // What is pasted under it deeper would be hidden as it comes: it opens.
    const deep = pastedInto(
      [toggle(), inside],
      end,
      [text("x", " uno"), { ...text("y", "dos"), indent: 1 } as Block],
      newId,
    );
    expect(said(deep)).toEqual(["Plan uno", "  dentro", "  dos"]);
    expect(deep?.blocks[0]).toMatchObject({ open: true });
  });

  it("pasted at the end of an item, its nested ones stay under it; in its middle, they go with its end, as with Enter", () => {
    const list = [
      { id: "a", type: "bullet", text: "uno" },
      { id: "b", type: "bullet", text: "suyo", indent: 1 },
      { id: "c", type: "bullet", text: "dos" },
    ] as Block[];
    const more = [text("x", "!"), { id: "y", type: "bullet", text: "nuevo" } as Block];
    const said = (at: number) =>
      pastedInto(list, { id: "a", start: at, end: at }, more, newId)?.blocks.map((b) =>
        "text" in b ? b.text : "",
      );
    expect(said(3)).toEqual(["uno!", "suyo", "nuevo", "dos"]);
    expect(said(1)).toEqual(["u!", "nuevono", "suyo", "dos"]);
  });

  it("an item's number where it lands counts the ones right above it, of its depth", () => {
    const item = (id: string, indent = 0) =>
      ({ id, type: "numbered", text: id, ...(indent ? { indent } : {}) }) as Block;
    const list = [text("a", ""), item("b"), item("c", 1), item("d"), item("e"), text("f", "")];
    expect(list.map((_, i) => countedAbove(list, i))).toEqual([0, 0, 0, 1, 2, 3]);
  });

  it("pasting over selected blocks puts the new ones in their place", () => {
    const r = replacedBy(page, ["b", "c"], [text("x", "nuevo")], newId);
    expect(r.map((b) => ("text" in b ? b.text : b.type))).toEqual(["Uno", "nuevo", "Cuatro"]);
    expect(r[1]?.id).not.toBe("x");
  });
});

it("problem 70 · pasted lines are a block each; a table's and a callout's stay together", () => {
  let n = 0;
  const apart = (t: string) => linesApart([text("a", t)], () => `n${++n}`);
  expect(apart("uno\ndos  \n\ntres").map((b) => (b as { text: string }).text)).toEqual([
    "uno",
    "dos",
    "tres",
  ]);
  expect(new Set(apart("uno\ndos\ntres").map((b) => b.id)).size).toBe(3);
  expect(apart("| a | b |\n|---|---|\n| 1 | 2 |")).toHaveLength(1);
  expect(apart("> [!note] Aviso\n> dos")).toHaveLength(1);
  // One without its outer bars, or with a line of another kind under it, is a table too (problem 272).
  const table = apart("Gastos\na | b\n--|--\n1 | 2\nfuera");
  expect(table.map((b) => (b as { text: string }).text)).toEqual([
    "Gastos",
    "a | b\n--|--\n1 | 2\nfuera",
  ]);
});

describe("problem 107 · blocks of the page's grid pasted are where they are pasted", () => {
  const number = (id: string, at?: object) =>
    ({ id, type: "number", collection: "c", measure: "count", ...(at ? { at } : {}) }) as Block;
  const rows = [
    number("k1", { row: "r1", col: 0, w: 3 }),
    number("k2", { row: "r1", col: 1, w: 4 }),
    text("a", "Uno"),
    text("z", ""),
  ];
  const at = (b: Block | undefined) => b?.at;

  it("in rows of their own, side by side as they were, again and again", () => {
    const once = pastedInto(rows, { id: "z", start: 0, end: 0 }, rows.slice(0, 2), newId);
    const first = once?.blocks.slice(3, 5) ?? [];
    expect(first.map((b) => b.at?.col)).toEqual([0, 1]);
    expect(first.map((b) => b.at?.w)).toEqual([3, 4]);
    expect(at(first[0])?.row).toBe(at(first[1])?.row);
    expect(at(first[0])?.row).not.toBe("r1");
    const last = once?.blocks.at(-1) as Block;
    const twice = pastedInto(
      once?.blocks ?? [],
      { id: last.id, start: 0, end: 0 },
      [rows[1] as Block],
      newId,
    );
    const again = twice?.blocks.at(-2);
    // Its row's other column stayed behind: it is the first of its own.
    expect(again?.at).toMatchObject({ col: 0, w: 4 });
    expect(new Set(["r1", at(first[0])?.row, at(again)?.row]).size).toBe(3);
  });

  it("into a column, they stay in it; over a block selected in one, too", () => {
    const col = { row: "r9", col: 1, w: 6 };
    const page = [number("k", { row: "r9", col: 0, w: 6 }), text("t", "", { at: col })];
    const r = pastedInto(page, { id: "t", start: 0, end: 0 }, [rows[0] as Block], newId);
    expect(r?.blocks.slice(1).map(at)).toEqual([col, col]);
    expect(at(replacedBy(page, ["t"], [text("x", "nuevo")], newId)[1])).toEqual(col);
    // Alone in its row, what takes its place is as wide as the page.
    expect(
      at(replacedBy([number("k", { ...col, w: 3 })], ["k"], [text("x", "a")], newId)[0]),
    ).toBeUndefined();
  });

  it("duplicated with a line of text, both go after it; alone, it stays in its column", () => {
    const d = duplicated(rows, ["k2", "a"], newId);
    expect(at(d.blocks[3])?.row).not.toBe("r1");
    expect(at(duplicated(rows, ["k2"], newId).blocks[2])).toEqual(rows[1]?.at);
  });
});

describe("problem 159 · a block dropped among nested ones is nested with them", () => {
  const b = (id: string, indent = 0, type = "bullet") =>
    ({ id, type, text: id, ...(indent ? { indent } : {}) }) as Block;
  const list = [
    b("t", 0, "toggle"),
    b("t1", 1),
    b("t2", 2),
    b("q", 0, "quote"),
    b("q1", 1),
    b("z"),
  ];
  const seen = (r: ReturnType<typeof dropped>) =>
    r?.blocks.map((x) => `${x.id}${"indent" in x && x.indent ? x.indent : ""}`).join(" ");

  it("above or below a nested one: as deep as it, with its own", () => {
    expect(seen(dropped(list, "q", "t1", "above"))).toBe("t q1 q12 t11 t22 z");
    expect(seen(dropped(list, "q", "t2", "below"))).toBe("t t11 t22 q2 q13 z");
    expect(seen(dropped(list, "t2", "z", "below"))).toBe("t t11 q q11 z t2");
    // Never past the fourth level.
    const deep = [b("a", 4), b("q"), b("q1", 1)];
    expect(seen(dropped(deep, "q", "a", "below"))).toBe("a4 q4 q14");
  });

  it("below one with others under it, after them all, and its line says so", () => {
    const r = dropped(list, "z", "t", "below");
    expect(seen(r)).toBe("t t11 t22 z q q11");
    expect(r?.line).toEqual({ over: "t2", where: "below", indent: 0 });
    // Folded, the line is under the toggle itself.
    const folded = dropped(list, "z", "t", "below", new Set(["t1", "t2"]));
    expect(folded?.line.over).toBe("t");
    expect(seen(folded)).toBe("t t11 t22 z q q11");
    expect(dropped(list, "t", "t1", "above")).toBeNull();
  });

  it("one that nests nowhere goes after the whole list; one from a column leaves it", () => {
    const line = { id: "d", type: "divider" } as Block;
    const r = dropped([...list, line], "d", "t1", "above");
    expect(r?.blocks.map((x) => x.id).join(" ")).toBe("t t1 t2 d q q1 z");
    expect(r?.line).toEqual({ over: "t2", where: "below", indent: 0 });
    const placed = { ...b("c"), at: { row: "r1", col: 0, w: 6 } } as Block;
    const out = dropped([...list, placed], "c", "t1", "above");
    expect(seen(out)).toBe("t c1 t11 t22 q q11 z");
    expect(out?.blocks[1]).not.toHaveProperty("at");
  });
});

describe("blocks deleted, put back after more was written (task 223)", () => {
  const ids = (bs: readonly Block[]) => bs.map((b) => b.id).join(" ");
  const without = (...gone: string[]) => page.filter((b) => !gone.includes(b.id));

  it("each goes after the one before it, and what was written since stays", () => {
    const left = without("b", "c");
    const now = [text("a", "Uno y más"), left[1] as Block, text("n", "Nuevo")];
    const back = withBlocksBack(now, page, left);
    expect(ids(back)).toBe("a b c d n");
    expect(back[0]).toMatchObject({ text: "Uno y más" });
  });

  it("the first goes first; one whose neighbour went too, beside the nearest that is left", () => {
    expect(ids(withBlocksBack([...without("a"), text("n", "")], page, without("a")))).toBe(
      "a b c d n",
    );
    expect(ids(withBlocksBack([text("a", "Uno")], page, without("c")))).toBe("a c");
    expect(ids(withBlocksBack([text("n", ""), text("d", "Cuatro")], page, without("c")))).toBe(
      "n c d",
    );
    expect(ids(withBlocksBack([text("n", "Nuevo")], page, []))).toBe("a b c d n");
  });

  it("one that is back already is not put twice", () => {
    expect(ids(withBlocksBack(page, page, without("b")))).toBe("a b c d");
  });

  it("a row's text read again, its blocks numbered anew: by what they say, with ids of their own", () => {
    // «c» is now the last one's number.
    const again = [text("a", "Uno y más"), text("b", "Nuevo"), text("c", "Cuatro")];
    const back = withBlocksBack(again, page, without("b", "c"), newId);
    expect(back.map((b) => ("text" in b ? b.text : b.type))).toEqual([
      "Uno y más",
      "Nuevo",
      "Dos",
      "divider",
      "Cuatro",
    ]);
    expect(new Set(back.map((b) => b.id)).size).toBe(5);
  });
});
