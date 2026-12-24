import { label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { openUserStore, type UserStore } from "./store.ts";

/** What automations show in his pages' blocks, kept in his store (phase F17). Invented data only. */
const OWNER = label("user", "personal", []);
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});
const page = {
  id: "t_pagina",
  key: "pagina",
  name: "Páginas",
  fields: [{ id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER }],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
} satisfies TypeDef;

describe("a page's shown results", () => {
  it("AU-134 · D-78 · a block keeps the last result only, its page's Undo does not touch it, and it goes with the page", () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    store.applySchema({ op: "create_type", type: page }, { actor: "system" });
    const me = { actor: "user", device: "d_ejemplo" } as const;
    const { id } = store.create(
      page.id,
      { f_titulo: { value: "Gastos", label: OWNER } },
      me,
    ).entity;
    const row = (over: object) => ({
      page: id,
      block: "b_1",
      automation: "f_1",
      run: "r_1",
      at: 1000,
      content: JSON.stringify({ as: "number", value: 3 }),
      label: JSON.stringify(OWNER),
      held: null,
      ...over,
    });
    expect(store.journal.pageShownMark()).toBeNull();
    store.journal.showInPage(row({}));
    store.journal.showInPage(row({ block: "b_2" }));
    store.journal.showInPage(row({ run: "r_2", held: JSON.stringify({ month: "2026-11" }) }));
    store.journal.showInPage(row({ page: "e_otra" }));
    expect(store.journal.pageShown(id).map((r) => [r.block, r.run, r.held])).toEqual([
      ["b_1", "r_2", '{"month":"2026-11"}'],
      ["b_2", "r_1", null],
    ]);
    // What a page back in front asks: whether any result came or went since.
    const mark = store.journal.pageShownMark();
    expect(store.journal.pageShownMark()).toBe(mark);
    expect(store.journal.dropPageShown(id, "b_2")).toBe(true);
    expect(store.journal.pageShownMark()).not.toBe(mark);
    const dropped = store.journal.pageShownMark();
    store.journal.showInPage(row({ run: "r_3", at: 2000, held: '{"month":"2026-11"}' }));
    expect(store.journal.pageShownMark()).not.toBe(dropped);
    // What an automation feeds a block (AU-135) is asked for by each window as it needs it: it is not one that came.
    const came = store.journal.pageShownMark();
    store.journal.showInPage(row({ block: "b_3", run: "", at: 3000 }));
    expect(store.journal.pageShownMark()).toBe(came);
    expect(store.journal.dropPageShown(id, "b_3")).toBe(true);
    expect(store.journal.dropPageShown(id, "b_2")).toBe(false);
    // In the trash it is still his page; deleted for good, nothing of it stays.
    store.remove(id, me);
    expect(store.journal.pageShown(id)).toHaveLength(1);
    store.purge([id], me);
    expect(store.journal.pageShown(id)).toEqual([]);
    expect(store.journal.pageShown("e_otra")).toHaveLength(1);
  });
});
