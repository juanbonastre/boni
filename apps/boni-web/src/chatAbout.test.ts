/**
 * What the conversation goes with when it fills the screen (task 351): kept as it opens over something of his, said with
 * its name, sent with each message until he takes it off, and never another account's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./chatAbout.ts";
import type { DataType } from "./core/agent.ts";
import { forgetChatAbout, screenNow, setRunOpen, setTableNow, useStore } from "./store.ts";

const set = useStore.setState;
const about = () => useStore.getState().chatAbout?.name ?? null;
const books = { id: "t_libros", key: "libro", name: "Libros", titleField: "f_t", fields: [] };
const collection = { kind: "collection" as const, type: "t_libros" };
const chat = { kind: "chat" as const };

beforeEach(() => {
  set({
    dataTypes: [books as unknown as DataType],
    activeViews: { t_libros: "v_mios" },
    tab: "home",
    view: { kind: "home" },
    chatAbout: null,
    boniFilter: null,
    tableNow: {},
  });
  document.body.innerHTML = "";
});

afterEach(() => vi.unstubAllGlobals());

describe("D-113 · the conversation goes with what he was looking at", () => {
  it("«Ampliar» over a collection keeps it: its view, its filter of the moment, what he looks for and the rows in view", () => {
    const rules = [{ field: "f_estado", op: "is" as const, value: "o_leido" }];
    set({ view: collection, boniFilter: { type: "t_libros", rules, caption: null, n: 1 } });
    setTableNow("tabla", { type: "t_libros", search: "mar", rules: [] });
    const row = document.createElement("div");
    row.setAttribute("data-boni-ref", JSON.stringify({ kind: "row", id: "e_1" }));
    row.getBoundingClientRect = () => new DOMRect(0, 10, 100, 20);
    document.body.append(row);
    const open = { kind: "collection", id: "t_libros", view: "v_mios", filter: rules };
    expect(screenNow().open).toEqual({ ...open, search: "mar" });

    set({ view: chat });
    // The table goes, with its filter and its rows; what he saw stays with the conversation.
    setTableNow("tabla", null);
    row.remove();
    expect(about()).toBe("Libros");
    const pointed = [{ kind: "row" as const, id: "e_2" }];
    expect(screenNow(pointed)).toMatchObject({
      open: { ...open, search: "mar", before: true },
      visible: [{ kind: "row", id: "e_1" }],
      controls: [],
      pointed,
    });

    forgetChatAbout();
    expect(screenNow().open).toEqual({ kind: "chat", id: null });
  });

  it("the phone's «Boni» keeps what was open in another tab, also the Bandeja, and nothing from Inicio", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    set({ tab: "pages", view: collection });
    set({ tab: "boni", view: { kind: "home" } });
    expect(about()).toBe("Libros");
    // Its own screens (Registro, Memoria) are a way through: back from them, it is as it was.
    set({ view: { kind: "memory" } });
    expect(screenNow().open).toMatchObject({ kind: "chat", screen: "memory" });
    set({ view: chat });
    expect(about()).toBe("Libros");
    set({ tab: "home", view: { kind: "home" } });
    expect(screenNow().open).toMatchObject({ kind: "home", screen: "today" });
    set({ tab: "boni", view: { kind: "home" } });
    expect(about()).toBeNull();
    set({ tab: "inbox", view: { kind: "home" } });
    set({ tab: "boni" });
    expect(screenNow().open).toMatchObject({ kind: "inbox", before: true });
  });

  it("another account finds nothing of the one before", () => {
    set({ view: collection });
    const { settings } = useStore.getState();
    set({ view: chat, settings: { ...settings, user: "ejemplo.b" } });
    expect(about()).toBeNull();
  });

  it("the run on the screen goes with what he writes, and only in «Automatizaciones»", () => {
    set({ view: { kind: "flows", automation: "a_1", runs: {} } });
    setRunOpen("r_1");
    expect(screenNow().open).toEqual({ kind: "flows", id: null, automation: "a_1", run: "r_1" });
    // On the map, the run drawn there and not the one of the list.
    const map = { automation: "a_1", run: "r_2" };
    set({ view: { kind: "flows", automation: null, map } as never });
    expect(screenNow().open).toMatchObject({ kind: "flows", run: "r_2" });
    set({ view: collection });
    expect(screenNow().open).not.toHaveProperty("run");
    setRunOpen(null);
  });

  it("the phone's «Pendientes» and «Hechas» are said with the list, and the computer's welcome is not «Hoy»", () => {
    const rules = [{ field: "f_hecha", op: "unchecked" as const }];
    set({ tab: "pages", view: collection });
    setTableNow("lista", { type: "t_libros", search: "", rules });
    expect(screenNow().open).toMatchObject({ kind: "collection", filter: rules });
    expect(screenNow().open).not.toHaveProperty("search");
    setTableNow("lista", null);
    expect(screenNow().open).not.toHaveProperty("filter");
    set({ tab: "home", view: { kind: "home" } });
    expect(screenNow().open).toEqual({ kind: "home", id: null });
  });

  it("a row, an automation and a proposal are kept too; a row still on its way here says its collection's name", () => {
    for (const [view, open, name] of [
      [{ kind: "row", type: "t_libros", id: "e_1" }, { kind: "row", id: "e_1" }, "Libros"],
      [{ kind: "flows", automation: "a_1", runs: {} }, { kind: "flows", automation: "a_1" }, null],
      [{ kind: "proposal", id: "p_1" }, { kind: "proposal", id: "p_1" }, null],
    ] as const) {
      set({ view: view as never });
      set({ view: chat });
      expect(about(), view.kind).toEqual(name ?? expect.any(String));
      expect(screenNow().open).toMatchObject({ ...open, before: true });
    }
  });
});
