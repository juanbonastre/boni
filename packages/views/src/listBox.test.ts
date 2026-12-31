import { describe, expect, it } from "vitest";
import { matchesFilters } from "./filter.ts";
import { boxOfView, boxRules, filtersBox, type ListShow, opensOn } from "./listBox.ts";
import { databaseViewOk, savedViewsOf } from "./page.ts";

const kept = (show: ListShow, events: boolean) =>
  Object.entries({ done: true, not: false, untouched: null }).flatMap(([name, v]) =>
    matchesFilters({ f_ok: v }, () => "checkbox", boxRules("f_ok", show, events), {
      today: "2026-12-31",
      zone: "Europe/Madrid",
    })
      ? [name]
      : [],
  );

describe("the box a list goes by (D-168)", () => {
  it("D-168 · shows what is to do, what is done or all of it; a box never touched is «not done»", () => {
    expect(kept("todo", false)).toEqual(["not", "untouched"]);
    expect(kept("done", false)).toEqual(["done"]);
    expect(kept("all", false)).toEqual(["done", "not", "untouched"]);
  });
  it("D-140 · where the collection keeps events too, one never touched is neither, and it opens on all", () => {
    expect(kept("todo", true)).toEqual(["not"]);
    expect(kept("done", true)).toEqual(["done"]);
    expect([opensOn(true), opensOn(false)]).toEqual(["all", "todo"]);
  });
  it("is a list's alone, and nothing is chosen over a filter that already says it, also in a group", () => {
    expect(boxOfView({ layout: "table", box: "f_ok" }, "f_h")).toBeUndefined();
    expect(filtersBox([{ field: "f_x", op: "empty" }], "f_ok")).toBe(false);
    const group = { join: "or" as const, rules: [{ field: "f_ok", op: "checked" as const }] };
    expect(filtersBox([group], "f_ok")).toBe(true);
  });
  it("D-168 · is the one its collection says that means done, another of its own, or none; not said, a view from before", () => {
    const of = (box: string | boolean | undefined, done?: string) =>
      boxOfView({ layout: "list", box }, done);
    expect(of(true, "f_h")).toBe("f_h");
    expect(of("f_ok", "f_h")).toBe("f_ok");
    expect([of(true), of(false, "f_h")]).toEqual([null, null]);
    expect(of(undefined, "f_h")).toBeUndefined();
  });
  it("is kept with the view", () => {
    for (const box of ["f_ok", true, false])
      expect(databaseViewOk({ layout: "list", box })).toBe(true);
    expect(databaseViewOk({ layout: "list", box: 3 })).toBe(false);
    const view = { id: "v_a", name: "Lista", layout: "list" as const, box: "f_ok" };
    expect(savedViewsOf([view])).toEqual([view]);
  });
});
