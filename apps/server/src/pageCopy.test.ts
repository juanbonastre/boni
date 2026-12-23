import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyPage, createPage, getPage, listPages, updatePage } from "./pages.ts";

/** «Duplicar» (task 221, problem 145): the page and what is under it, below it, whole or not at all. */
let dir: string;
let store: UserStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-page-copy-"));
  store = openUserStore(join(dir, "user.db"));
  ensureSystemTypes(store);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const make = (title: string, parent?: string) => createPage(store, { title, parent }).id;
const names = (parent: string | null = null): string[] =>
  listPages(store)
    .filter((p) => p.parent === parent)
    .map((p) => p.title);

describe("problem 145 · a page copied", () => {
  it("problem 145 · carries its subpages, below it, and its links lead to the copies", () => {
    const alfa = make("Alfa");
    const uno = make("Uno", alfa);
    const detalle = make("Detalle", uno);
    const beta = make("Beta");
    updatePage(store, alfa, {
      icon: "📚",
      spec: {
        version: 1,
        blocks: [
          { id: "b1", type: "page", page: uno },
          { id: "b2", type: "page", page: beta },
        ],
      },
    });
    const ids = copyPage(store, alfa);
    expect(ids).toHaveLength(3);
    expect(names()).toEqual(["Alfa", "Alfa (1)", "Beta"]);
    const [copy, sub, leaf] = ids.map((id) => getPage(store, id));
    expect(copy?.icon).toBe("📚");
    expect(copy?.spec.blocks.map((b) => b.type === "page" && b.page)).toEqual([sub?.id, beta]);
    expect([sub?.title, sub?.parent]).toEqual(["Uno", copy?.id]);
    expect([leaf?.title, leaf?.parent]).toEqual(["Detalle", sub?.id]);
    // The original keeps its own.
    expect(getPage(store, detalle)?.parent).toBe(uno);
    expect(names(alfa)).toEqual(["Uno"]);
  });

  it("problem 145 · takes the first number free, also as the copy of a copy or of a long name", () => {
    const alfa = make("Alfa");
    const [one] = copyPage(store, alfa);
    copyPage(store, alfa);
    copyPage(store, one as string);
    expect(names().sort()).toEqual(["Alfa", "Alfa (1)", "Alfa (2)", "Alfa (3)"]);
    const [long] = copyPage(store, make("x".repeat(120)));
    expect(getPage(store, long as string)?.title).toBe(`${"x".repeat(116)} (1)`);
    // Never half an emoji at its end (problem 335).
    const [family] = copyPage(store, make(`${"x".repeat(109)}👩‍👩‍👧‍👦`));
    expect(getPage(store, family as string)?.title).toBe(`${"x".repeat(109)} (1)`);
  });

  it("problem 145 · leaves nothing behind when it fails halfway", () => {
    const alfa = make("Alfa");
    make("Uno", alfa);
    const update = store.update;
    let n = 0;
    store.update = ((...a: Parameters<typeof update>) => {
      if (++n === 2) throw new Error("full");
      return update(...a);
    }) as typeof update;
    expect(() => copyPage(store, alfa)).toThrow("full");
    store.update = update;
    expect(listPages(store).map((p) => p.title)).toEqual(["Alfa", "Uno"]);
  });
});
