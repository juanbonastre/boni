import { expect, it } from "vitest";
import type { Block } from "./selection.ts";
import { editKind, goesOnAs, sameStep, TYPING_MS } from "./undoStep.ts";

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
