import { expect, it } from "vitest";
import type { Block } from "./selection.ts";
import { type Caret, caretAfter, editKind, goesOnAs, sameStep, TYPING_MS } from "./undoStep.ts";

const page = (...texts: string[]) =>
  texts.map((text, i) => ({ id: `b${i}`, type: "text", text }) as Block);
const kind = (a: string, b: string) => editKind(page(a), page(b), "b0");

it("problem 71 · what a change of a text was: letters added, letters taken, or another thing", () => {
  expect(kind("Una fras", "Una frase")).toBe("typed");
  expect(kind("Una  frase", "Una bonita frase")).toBe("typed");
  expect(kind("Una frase", "Una ")).toBe("deleted");
  expect(kind("Una frase", "Una fecha")).toBe("other");
  expect(kind("aaa", "aa")).toBe("deleted");
  expect(editKind(page("a"), page("a", "b"), "b0")).toBe("other");
});

it("problem 71 · deleting after writing is a step of its own, and so is a pause or another block", () => {
  const last = { typing: "b0", kind: "typed" as const, at: 1000 };
  expect(sameStep(last, "b0", "typed", 1100)).toBe(true);
  expect(sameStep(last, "b0", "deleted", 1100)).toBe(false);
  expect(sameStep(last, "b1", "typed", 1100)).toBe(false);
  expect(sameStep(last, "b0", "typed", 1000 + TYPING_MS)).toBe(false);
  expect(sameStep({ ...last, kind: "other" }, "b0", "other", 1100)).toBe(false);
  expect(sameStep({ ...last, typing: "" }, "", "typed", 1100)).toBe(false);
  // A word replaced by typing goes on with its letters.
  expect(goesOnAs("other")).toBe("typed");
  expect(goesOnAs("deleted")).toBe("deleted");
});

const undone = (
  from: Block[],
  to: Block[],
  before: Caret | null = null,
  now: Caret | null = null,
) => caretAfter(from, to, before, false, now).focus;
const redone = (from: Block[], to: Block[], before: Caret | null = null) =>
  caretAfter(from, to, before, true, null).focus;
const place = <T>(block: string, at: T) => ({ block, at });

it("problem 153 · undone, the caret is where it was before the change; redone, after what was written", () => {
  const [was, now] = [page("uno", "ajo tres"), page("uno", "ano tres")];
  expect(undone(now, was, place("b1", 3))).toEqual(place("b1", 3));
  expect(redone(was, now, place("b1", 3))).toEqual(place("b1", 3));
  // Among equal letters, the place is the one written at.
  expect(redone(page("aaaa"), page("aaaaa"), place("b0", 2))).toEqual(place("b0", 3));
  expect(redone(page("calle"), page("cale"), place("b0", 2))).toEqual(place("b0", 2));
  // Over everything, with a letter the old text ended in.
  const over = [{ id: "n", type: "text", text: "s" } as Block];
  expect(redone(page("Uno", "Tres"), over, place("b1", 4))).toEqual(place("n", 1));
});

it("problem 153 · a change made with no caret in it is found by comparing", () => {
  const over = [{ id: "n", type: "text", text: "s" } as Block];
  expect(undone(over, page("Uno", "Tres"))).toEqual(place("b1", 4));
  expect(undone(page("hola mundo"), page("hola"), place("otro", 2))).toEqual(place("b0", 4));
  // Split and joined: where the two meet.
  expect(undone(page("hola", " mundo"), page("hola mundo"))).toEqual(place("b0", 4));
  // A block taken away: the end of the one before it, or the start of the page.
  expect(undone(page("a", "b"), page("a"))).toEqual(place("b0", "end"));
  expect(undone(page("a", "b"), page("a", "b").slice(1))).toEqual(place("b1", "start"));
  expect(undone(page("a"), [])).toBeNull();
  // No letter changed (nested): the caret stays, or goes to it.
  const nested = [{ ...page("hola")[0], indent: 1 } as Block];
  expect(undone(nested, page("hola"), null, place("b0", 2))).toEqual(place("b0", 2));
  expect(undone(nested, page("hola"))).toEqual(place("b0", "end"));
});

it("problem 153 · inside a closed toggle, the toggle takes the caret", () => {
  const list = (text: string) =>
    [
      { id: "g", type: "toggle", text: "Pliego", open: false },
      { id: "in", type: "text", text, indent: 1 },
      { id: "out", type: "text", text: "fuera" },
    ] as Block[];
  expect(undone(list("dentro!"), list("dentro"), place("in", 6))).toEqual(place("g", "end"));
});
