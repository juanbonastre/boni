/** (test) Where a page goes in the tree and which one follows a deleted one (task 221, problems 144 and 146). */
import { expect, test } from "vitest";
import type { PageInfo } from "./agent.ts";
import { neighbourOf, placeAt, targetsOf } from "./pageTree.ts";

const page = (id: string, position: number, parent: string | null = null, template?: string) =>
  ({ id, title: id, icon: "", parent, position, updated: 0, template }) as PageInfo;
const PAGES = [
  page("a", 1),
  page("a1", 1, "a"),
  page("a11", 1, "a1"),
  page("b", 2),
  page("c", 3),
  page("boni", 4, null, "registro"),
];

test("problem 146 · after a page goes: the one above it, the next, the one before, and never one of Boni's", () => {
  expect(neighbourOf(PAGES, "a11")).toBe("a1");
  expect(neighbourOf(PAGES, "b")).toBe("c");
  expect(neighbourOf(PAGES, "c")).toBe("b");
  // Alone, its subpage, which goes up; with nothing left, none.
  expect(neighbourOf([page("a", 1), page("a1", 1, "a"), page("boni", 4, null, "x")], "a")).toBe(
    "a1",
  );
  expect(neighbourOf([page("a", 1), page("boni", 4, null, "x")], "a")).toBeNull();
});

test("problem 144 · a page goes last inside another or at the top, between two, and never under itself", () => {
  expect(placeAt(PAGES, "c", "a", "inside")).toEqual({ parent: "a", position: 2 });
  expect(placeAt(PAGES, "a1", null, "inside")).toEqual({ parent: null, position: 5 });
  expect(placeAt(PAGES, "c", "b", "before")).toEqual({ parent: null, position: 1.5 });
  expect(placeAt(PAGES, "a", "a11", "inside")).toBeNull();
  expect(targetsOf(PAGES, "a1").map((p) => p.id)).toEqual(["b", "c"]);
});
