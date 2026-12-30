/**
 * What the conversation goes with when it fills the screen (task 351): kept as it opens over something of his, said with
 * its name, sent with each message until he takes it off, and never another account's.
 */
import { beforeEach, describe, expect, it } from "vitest";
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

describe("D-111 · the conversation goes with what he was looking at", () => {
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
    set({ view: collection });
    expect(screenNow().open).not.toHaveProperty("run");
    setRunOpen(null);
  });
});
