/**
 * A widget with a view he saved (task 336): its page's own list, over the device it keeps it on and a server that can be
 * out of reach, refuse, or answer late.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSettings, Host } from "./host.ts";

const V = { type: "t_pagos", view: "v_vence" };
const FILE = "view-t_pagos.v_vence.json";
type Answer = { status: number; body: unknown } | null;
const list = (mark: string, ...titles: string[]) => ({
  mark,
  name: "Lo que vence",
  collection: "Pagos",
  by: { name: "Vence", type: "date" },
  rows: titles.map((title, i) => ({
    id: `e_${i}`,
    title,
    says: { date: "2026-10-24", amount: { amount: 50, currency: "EUR" } },
    group: { key: "2026-10" },
  })),
  total: titles.length,
});

let files: Map<string, string>;
let answer: (path: string) => Answer | Promise<Answer>;
let asked: string[];
let user: string;
beforeEach(() => {
  files = new Map();
  asked = [];
  user = "ejemplo.uno";
  answer = () => ({ status: 200, body: list("1.a", "Luz", "Agua") });
});

/** The widget's page, as main.tsx opens it. */
async function widget() {
  vi.resetModules();
  const boni = await import("./store.ts");
  const shown = await import("./viewShown.ts");
  let listen: (e: unknown) => void = () => undefined;
  const settings = () =>
    ({
      ...{ serverUrl: "https://boni.example.com", hasToken: user !== "", user, device: "equipo" },
      ...{ language: "es", theme: "dark", live: true, hiddenWidgets: [] },
    }) as unknown as ClientSettings;
  await boni.init("widget", {
    transport: {
      request: async (_method: string, path: string) => {
        if (!path.includes("/views/")) return { ok: true, status: 200, body: "{}" };
        asked.push(path);
        const a = await answer(path);
        return a
          ? { ok: true, status: a.status, body: JSON.stringify(a.body) }
          : { ok: false, offline: true, message: "refused" };
      },
    },
    store: {
      read: async (n: string) => files.get(n) ?? null,
      write: async (n: string, t: string) => void files.set(n, t),
      remove: async (n: string) => void files.delete(n),
      names: async () => [...files.keys()],
    },
    getSettings: async () => settings(),
    onEvent: (l: (e: unknown) => void) => {
      listen = l;
      return () => undefined;
    },
    desktop: new Proxy({}, { get: () => () => undefined }),
    phone: null,
    live: true,
  } as unknown as Host);
  await shown.openView(V);
  return {
    load: () => shown.loadView(V),
    state: () => shown.useShownView.getState(),
    titles: () => shown.useShownView.getState().list?.rows.map((r) => r.title),
    signIn: (as: string) => {
      user = as;
      listen({ type: "settings", settings: settings() });
    },
  };
}

describe("a widget with a view he saved (task 336)", () => {
  it("asks for its rows once: told that nothing changed, they stay and are of now", async () => {
    const w = await widget();
    await w.load();
    expect(asked[0]).toMatch(/^api\/data\/types\/t_pagos\/views\/v_vence\?tz=[^&]+$/);
    expect(w.titles()).toEqual(["Luz", "Agua"]);
    const { at } = w.state();
    answer = () => ({ status: 200, body: { mark: "1.a", same: true } });
    await new Promise((ok) => setTimeout(ok, 5));
    await w.load();
    expect(asked[1]).toMatch(/&had=1%2Ea$/);
    expect(w.titles()).toEqual(["Luz", "Agua"]);
    expect(w.state().at).toBeGreaterThan(at as number);
  });

  it("with no server keeps its rows and says why; the next one opens on them, with their hour", async () => {
    let w = await widget();
    await w.load();
    const { at } = w.state();
    answer = () => null;
    await w.load();
    expect(w.state()).toMatchObject({ at, missed: { why: "offline" }, kept: false });
    w = await widget();
    expect(w.state()).toMatchObject({ at, kept: true, missed: null });
    expect(w.state().list?.rows[0]).toMatchObject({
      title: "Luz",
      says: { date: "2026-10-24", amount: { amount: 50, currency: "EUR" } },
      group: { key: "2026-10" },
    });
    await w.load();
    expect(w.titles()).toEqual(["Luz", "Agua"]);
  });

  it("D-170 · one drawn with a view of his own opens on its cards too; a drawing this app cannot read is its lines", async () => {
    const values = { f_que: "Luz", f_n: 5 };
    const spec = {
      version: 1,
      shape: "cards",
      slots: [{ id: "n", name: "N", kind: "number" }],
      pieces: [{ type: "title" }, { type: "bar", slot: "n", of: 10 }],
    };
    const fields = [
      { id: "f_que", name: "Qué", type: "text" },
      { id: "f_n", name: "N", type: "number" },
    ];
    const drawn = (drawing: object) => {
      const said = list("1.a", "Luz");
      const type = { id: "t_pagos", name: "Pagos", titleField: "f_que", fields };
      return {
        ...said,
        rows: said.rows.map((r) => ({ ...r, values })),
        own: { spec: drawing, slots: { n: "f_n" }, type, titles: {} },
      };
    };
    answer = () => ({ status: 200, body: drawn(spec) });
    let w = await widget();
    await w.load();
    answer = () => null;
    w = await widget();
    expect(w.state().list).toMatchObject({
      rows: [{ values }],
      own: { spec, slots: { n: "f_n" } },
    });
    expect(w.state().list?.own?.type.fields).toMatchObject(fields);
    answer = () => ({ status: 200, body: drawn({ ...spec, pieces: [{ type: "nueva" }] }) });
    await w.load();
    expect(w.state().list?.own).toBeUndefined();
    expect(w.titles()).toEqual(["Luz"]);
  });

  it("its view deleted: none of its rows stays, only which it was; made again as it was, they come", async () => {
    let w = await widget();
    await w.load();
    answer = () => ({ status: 404, body: { error: "view-gone" } });
    await w.load();
    expect(w.state()).toMatchObject({ over: "gone", list: { name: "Lo que vence", rows: [] } });
    expect(files.get(FILE)).not.toContain("Luz");
    w = await widget();
    expect(w.state()).toMatchObject({ over: "gone", list: { name: "Lo que vence", rows: [] } });
    // A server that fails, or one from before the widgets with a view, is no deleted view.
    answer = () => ({ status: 200, body: list("1.a", "Luz") });
    await w.load();
    expect(asked.at(-1)).not.toContain("had=");
    expect(w.state()).toMatchObject({ over: null });
    for (const [status, error] of [
      [500, "server"],
      [404, "not-found"],
    ] as const) {
      answer = () => ({ status, body: { error } });
      await w.load();
      expect(w.state()).toMatchObject({ over: null, missed: { why: "error" } });
      expect(w.titles()).toEqual(["Luz"]);
    }
  });

  it("D-170 · of a view taken away nothing of its drawing is kept, nor the names of what its rows were with", async () => {
    const w = await widget();
    const own = {
      spec: { version: 1, shape: "cards", slots: [], pieces: [{ type: "title" }] },
      slots: {},
      type: { id: "t_pagos", name: "Pagos", titleField: "f_que", fields: [] },
      titles: { e_x: "Luz del Norte" },
    };
    answer = () => ({ status: 200, body: { ...list("1.a", "Luz"), own } });
    await w.load();
    expect(files.get(FILE)).toContain("Luz del Norte");
    answer = () => ({ status: 404, body: { error: "view-gone" } });
    await w.load();
    expect(w.state()).toMatchObject({ over: "gone", list: { name: "Lo que vence", rows: [] } });
    expect(w.state().list).not.toHaveProperty("own");
    expect(files.get(FILE) ?? "").not.toContain("Luz del Norte");
  });

  it("on a device made a shared one nothing of it stays", async () => {
    const w = await widget();
    await w.load();
    answer = () => ({ status: 403, body: { error: "personal-device-only" } });
    await w.load();
    expect(w.state()).toMatchObject({ over: "closed", list: null });
    expect(files.has(FILE)).toBe(false);
  });

  it("A-61 · another account sees nothing of it, though its answer comes late", async () => {
    const w = await widget();
    await w.load();
    let say = (_: Answer) => undefined as unknown;
    answer = () => new Promise((ok) => (say = ok));
    const late = w.load();
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    w.signIn("ejemplo.dos");
    files.clear();
    say({ status: 200, body: list("2.a", "De la otra cuenta") });
    await late;
    expect(files.has(FILE)).toBe(false);
    expect(w.titles()).not.toContain("De la otra cuenta");
    answer = () => null;
    await w.load();
    expect(w.state()).toMatchObject({ list: null, missed: { why: "offline" } });
  });

  it("an answer that comes after a later one says nothing", async () => {
    const w = await widget();
    let first = (_: Answer) => undefined as unknown;
    answer = () => new Promise((ok) => (first = ok));
    const slow = w.load();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    answer = () => ({ status: 200, body: list("2.a", "Nueva") });
    await w.load();
    first({ status: 200, body: list("1.a", "Vieja") });
    await slow;
    expect(w.titles()).toEqual(["Nueva"]);
  });
});
