// What the keys of a page's text do to its blocks (task 2g): the same as the textarea editor did, as data.
import { describe, expect, it } from "vitest";
import type { Page } from "./agent.ts";
import { blockOfNode, isText, nodeOf, schema, type TextBlock } from "./docModel.ts";
import { asKind, backspaceAtStart, codeTab, enterIn, shortcutTyped, tabIn } from "./textKeys.ts";

type Block = Page["spec"]["blocks"][number];
let n = 0;
const newId = () => `n${++n}`;

describe("Enter", () => {
  it("splits a block where the caret is; a list goes on, a to-do starts undone", () => {
    const blocks: Block[] = [{ id: "a", type: "todo", text: "compra pan", done: true }];
    const e = enterIn(blocks, 0, 6, newId);
    expect(e?.blocks).toEqual([
      { id: "a", type: "todo", text: "compra", done: true },
      { id: e?.focus?.block, type: "todo", text: " pan", done: false },
    ]);
    expect(e?.focus?.at).toBe("start");
  });
  it("on an empty item comes out of its nesting first, then ends the list", () => {
    const nested: Block[] = [{ id: "a", type: "bullet", text: "", indent: 1 }];
    expect(enterIn(nested, 0, 0, newId)?.blocks).toEqual([{ id: "a", type: "bullet", text: "" }]);
    const top: Block[] = [{ id: "a", type: "bullet", text: "" }];
    expect(enterIn(top, 0, 0, newId)?.blocks).toEqual([{ id: "a", type: "text", text: "" }]);
  });
  it("in a closed toggle opens it and writes inside it", () => {
    const blocks: Block[] = [{ id: "t", type: "toggle", text: "más", open: false }];
    const e = enterIn(blocks, 0, 3, newId);
    expect(e?.blocks[0]).toEqual({ id: "t", type: "toggle", text: "más", open: true });
    expect(e?.blocks[1]).toMatchObject({ type: "text", text: "", indent: 1 });
  });
  it("in the middle of a toggle takes what follows inside it (task 248)", () => {
    const blocks: Block[] = [{ id: "t", type: "toggle", text: "Compra del lunes" }];
    const e = enterIn(blocks, 0, 6, newId);
    expect(e?.blocks).toEqual([
      { id: "t", type: "toggle", text: "Compra", open: true },
      { id: e?.focus?.block, type: "text", text: " del lunes", indent: 1 },
    ]);
  });
  it("in code keeps the code whole and adds text after it", () => {
    const blocks: Block[] = [{ id: "c", type: "code", text: "a()\nb()" }];
    const e = enterIn(blocks, 0, 2, newId);
    expect(e?.blocks[0]?.id).toBe("c");
    expect(e?.blocks.map((b) => ("text" in b ? b.text : ""))).toEqual(["a()\nb()", ""]);
  });
});

describe("Backspace at a block's start", () => {
  it("turns it to text, then takes out its nesting, then joins it to the text above", () => {
    const h: Block[] = [{ id: "h", type: "heading", level: 2, text: "Título" }];
    expect(backspaceAtStart(h, 0, undefined)?.blocks).toEqual([
      { id: "h", type: "text", text: "Título" },
    ]);
    const ind: Block[] = [{ id: "a", type: "text", text: "x", indent: 2 }];
    expect(backspaceAtStart(ind, 0, undefined)?.blocks).toEqual([
      { id: "a", type: "text", text: "x", indent: 1 },
    ]);
    const two: Block[] = [
      { id: "a", type: "bullet", text: "uno" },
      { id: "b", type: "text", text: "dos" },
    ];
    expect(backspaceAtStart(two, 1, two[0])).toEqual({
      blocks: [{ id: "a", type: "bullet", text: "unodos" }],
      focus: { block: "a", at: 3 },
    });
  });
  it("takes away an empty line after a block that is not text, and does nothing at the page's start", () => {
    const blocks: Block[] = [
      { id: "d", type: "divider" },
      { id: "b", type: "text", text: "" },
    ];
    expect(backspaceAtStart(blocks, 1, blocks[0])?.blocks).toEqual([{ id: "d", type: "divider" }]);
    expect(backspaceAtStart([{ id: "a", type: "text", text: "x" }], 0, undefined)).toBeNull();
  });
});

describe("a to-do turned into another kind and back (problem 333)", () => {
  const done: TextBlock = { id: "a", type: "todo", text: "pan", done: true };
  it("comes back done, through every kind and with its text changed meanwhile; what is saved says nothing of it", () => {
    for (const kind of ["bullet", "toggle", "h1", "callout", "code", "text"] as const) {
      const other = asKind(done, kind);
      // Written in the editor: the block is made again with the new text.
      const typed = blockOfNode(
        schema.nodes.blk.create(nodeOf(other).attrs, schema.text("pan y leche")),
      );
      expect(JSON.stringify(typed)).not.toContain("done");
      expect(isText(typed) && asKind(typed, "todo")).toEqual({ ...done, text: "pan y leche" });
    }
    expect(asKind(asKind(done, "bullet"), "numbered")).not.toHaveProperty("done");
    expect(asKind(asKind(asKind(done, "bullet"), "numbered"), "todo")).toEqual(done);
    expect(asKind(done, "todo")).toEqual(done);
  });
  it("one that was not done, or unticked, stays so; the line made from it by Enter is a new one", () => {
    expect(asKind(asKind({ ...done, done: false }, "bullet"), "todo")).not.toHaveProperty("done");
    const split = enterIn([asKind(done, "bullet")], 0, 3, newId)?.blocks[1] as TextBlock;
    expect(asKind(split, "todo")).not.toHaveProperty("done");
    const retyped = { ...asKind(done, "text"), text: "[ ] pan" } as Block;
    expect(shortcutTyped([retyped], 0, "[ ]pan", newId)?.blocks[0]).toEqual({
      id: "a",
      type: "todo",
      text: "pan",
    });
  });
});

describe("Tab", () => {
  it("nests at most one level under the block above; Shift+Tab takes it out", () => {
    const blocks: Block[] = [
      { id: "a", type: "bullet", text: "uno" },
      { id: "b", type: "bullet", text: "dos" },
    ];
    const once = tabIn(blocks, 1, blocks[0], false) as Block[];
    expect(once[1]).toEqual({ id: "b", type: "bullet", text: "dos", indent: 1 });
    expect(tabIn(once, 1, once[0], false)).toBeNull();
    expect((tabIn(once, 1, once[0], true) as Block[])[1]).toEqual(blocks[1]);
  });
});

describe("Tab in code (problem 106)", () => {
  const tab = (text: string, from: number, to = from, out = false) =>
    codeTab(text, from, to, out).reduceRight(
      (was, x) => was.slice(0, x.at) + x.put + was.slice(x.at + x.cut),
      text,
    );
  it("indents the caret's line, an empty one too, and Shift+Tab takes one level out", () => {
    expect(tab("a\nb\nc", 2)).toBe("a\n  b\nc");
    expect(tab("a\nbc", 4)).toBe("a\n  bc");
    expect(tab("", 0)).toBe("  ");
    expect(tab("\na", 0)).toBe("  \na");
    expect(tab("a\n", 2)).toBe("a\n  ");
    expect(tab("a\n   b", 4, 4, true)).toBe("a\n b");
    expect(tab("\t\tb", 1, 1, true)).toBe("\tb");
    expect(codeTab("b", 1, 1, true)).toEqual([]);
  });
  it("indents every line a selection touches, not the one it only reaches, and leaves empty ones empty", () => {
    expect(tab("a\n\nb\nc", 0, 4)).toBe("  a\n\n  b\nc");
    expect(tab("a\nb\nc", 0, 4)).toBe("  a\n  b\nc");
    expect(tab("  a\n b\nc", 1, 9, true)).toBe("a\nb\nc");
  });
});

describe("Markdown typed at a line's start", () => {
  it("turns a text block into its kind only when just typed", () => {
    const blocks: Block[] = [{ id: "a", type: "text", text: "# Hola" }];
    expect(shortcutTyped(blocks, 0, "#Hola", newId)?.blocks).toEqual([
      { id: "a", type: "heading", level: 1, text: "Hola" },
    ]);
    // A paragraph that already started with it (a note as it was written) stays as it is.
    expect(shortcutTyped(blocks, 0, "# Hol", newId)).toBeNull();
  });
  it("«[ ] » and «[] » typed in a to-do go, its tick kept; one already written so stays (problem 481)", () => {
    const todo = (text: string): Block[] => [{ id: "a", type: "todo", text, done: true }];
    for (const mark of ["[ ] ", "[] "])
      expect(
        shortcutTyped(todo(`${mark}otra tarea`), 0, `${mark.trim()}otra tarea`, newId),
      ).toEqual({ blocks: todo("otra tarea"), focus: { block: "a", at: 0 } });
    expect(shortcutTyped(todo("[ ] otra tarea"), 0, "[ ] otra tare", newId)).toBeNull();
    expect(shortcutTyped(todo("# otra"), 0, "#otra", newId)).toBeNull();
  });
  it("«---» makes a line and a new block after it, with the caret", () => {
    const e = shortcutTyped([{ id: "a", type: "text", text: "---" }], 0, "--", newId);
    expect(e?.blocks[0]).toEqual({ id: "a", type: "divider" });
    expect(e?.focus).toEqual({ block: e?.blocks[1]?.id, at: "start" });
  });
});
