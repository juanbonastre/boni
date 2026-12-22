import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPage, listPages, removePage, restorePage, updatePage } from "./pages.ts";

/** A deleted page brought back («Deshacer», «Restaurar»): the tree as it was, its subpages under it again. */
let dir: string;
let store: UserStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-page-restore-"));
  store = openUserStore(join(dir, "user.db"));
  ensureSystemTypes(store);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const make = (title: string, parent?: string) => createPage(store, { title, parent }).id;
/** The tree as the sidebar paints it: each page's title and depth, in order. */
const tree = () => {
  const all = listPages(store);
  const under = (parent: string | null, depth: number): string[] =>
    all
      .filter((p) => p.parent === parent)
      .flatMap((p) => [`${"  ".repeat(depth)}${p.title}`, ...under(p.id, depth + 1)]);
  return under(null, 0);
};

/** Curso › (Antes, Temas › (Uno › Detalle, Dos), Después). */
function course() {
  const curso = make("Curso");
  const antes = make("Antes", curso);
  const temas = make("Temas", curso);
  const uno = make("Uno", temas);
  const detalle = make("Detalle", uno);
  const dos = make("Dos", temas);
  const despues = make("Después", curso);
  return { curso, antes, temas, uno, detalle, dos, despues };
}
const WHOLE = ["Curso", "  Antes", "  Temas", "    Uno", "      Detalle", "    Dos", "  Después"];

describe("problem 17 · a page back from the trash", () => {
  it("problem 17 · has its subpages under it again, in their order, every time", () => {
    const p = course();
    expect(tree()).toEqual(WHOLE);
    const before = listPages(store).map(({ updated: _, ...x }) => x);
    for (let i = 0; i < 2; i++) {
      removePage(store, p.temas);
      // While it is in the trash they are one level up.
      expect(tree()).toEqual(["Curso", "  Antes", "  Uno", "    Detalle", "  Dos", "  Después"]);
      restorePage(store, p.temas);
      expect(listPages(store).map(({ updated: _, ...x }) => x)).toEqual(before);
    }
  });

  it("problem 17 · leaves a subpage moved, reordered or left out meanwhile where the person put it", () => {
    const p = course();
    const tres = make("Tres", p.temas);
    const otra = make("Otra");
    removePage(store, p.temas);
    updatePage(store, p.uno, { parent: otra });
    updatePage(store, p.dos, { position: 0.5 });
    make("Nueva", p.curso);
    updatePage(store, tres, { title: "Tercero" }); // changed, not moved
    restorePage(store, p.temas);
    expect(tree()).toEqual([
      "Curso",
      "  Dos",
      "  Antes",
      "  Temas",
      "    Tercero",
      "  Después",
      "  Nueva",
      "Otra",
      "  Uno",
      "    Detalle",
    ]);
  });

  it("problem 17 · a subpage deleted meanwhile stays in the trash, and comes back under it", () => {
    const p = course();
    removePage(store, p.temas);
    removePage(store, p.uno);
    restorePage(store, p.temas);
    expect(tree()).toEqual(["Curso", "  Antes", "  Temas", "    Dos", "  Detalle", "  Después"]);
    restorePage(store, p.uno);
    expect(tree()).toEqual(WHOLE);
  });

  it("problem 17 · several levels deleted come back whole, in any order", () => {
    const p = course();
    const ids = [p.curso, p.temas, p.uno];
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ].map((o) => o.map((i) => ids[i] as string));
    for (const gone of orders)
      for (const back of orders) {
        for (const id of gone) removePage(store, id);
        for (const id of back) restorePage(store, id);
        expect(tree()).toEqual(WHOLE);
      }
  });

  it("problem 292 · a subpage added to it from a tab that had not learnt of its removal is listed at the top, and comes back under it", () => {
    const madre = make("Madre");
    removePage(store, madre);
    const hija = createPage(
      store,
      { title: "", parent: madre },
      "portatil",
      "e_01jbqzv7m0h2k3n4p5r6s7t8v9",
    );
    updatePage(store, hija.id, { title: "Hija" });
    // The app lists at the top a page whose mother it does not have; nothing else is changed.
    expect(listPages(store).map((p) => [p.title, p.parent])).toEqual([["Hija", madre]]);
    restorePage(store, madre);
    expect(tree()).toEqual(["Madre", "  Hija"]);
    // Under something that is no page, at the top, as before.
    expect(createPage(store, { title: "Suelta", parent: "e_nada" }).parent).toBeNull();
  });

  it("problem 17 · never ends inside itself: a place now under its own subpage is the top", () => {
    const x = make("X");
    const a = make("A", x);
    const b = make("B", a);
    removePage(store, b);
    removePage(store, a);
    restorePage(store, b); // the page above it is still in the trash
    updatePage(store, x, { parent: b });
    restorePage(store, a);
    expect(tree()).toEqual(["A", "  B", "    X"]);
  });
});
