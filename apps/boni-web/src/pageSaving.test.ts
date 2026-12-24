// A page's saves as the app's windows make them (task 209): the store whole, two of them as two tabs of a browser
// (one localStorage, one server), against a server of pages that can be cut off, refuse or not answer.
import { PAGE_LIMITS, type PageBlock } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "./core/agent.ts";
import type { PageWrite } from "./core/unsent.ts";
import type { Host } from "./host.ts";

const A = "e_01jfx3k9w2m4n6p8q0r2s4t6v8";
const B = "e_01jfx3m5c7d9f1g3h5j7k9m1n3";
const text = (id: string, t: string) => ({ id, type: "text", text: t }) as PageBlock;
const pageOf = (id: string, title: string, ...lines: string[]): Page => ({
  id,
  title,
  icon: "",
  parent: null,
  position: 1,
  spec: { version: 1, blocks: lines.map((t, i) => text(`${id.slice(-6)}${i}`, t)) },
  version: 1,
});
const texts = (p: { spec: Page["spec"] } | null | undefined) =>
  p?.spec.blocks.map((b) => (b as { text?: string }).text);

/** The server of pages, as `apps/server/src/pages.ts` answers it; everything else, it does not have. */
function serverOf(...list: Page[]) {
  const s = {
    pages: new Map(list.map((p) => [p.id, p])),
    offline: false,
    /** The answer to a page's save (0: as it goes). */
    refuse: 0,
    /** The page in the trash. */
    trash: "",
    /** A page whose saves are never answered. */
    silent: "",
    puts: [] as { id: string; base?: number }[],
    write(id: string, patch: Partial<Page>) {
      const p = s.pages.get(id) as Page;
      s.pages.set(id, { ...p, ...patch, version: (p.version ?? 0) + 1 });
    },
    /** The text of a page's line `n`, written by another device. */
    line(id: string, n: number, t: string) {
      const spec = structuredClone((s.pages.get(id) as Page).spec);
      (spec.blocks[n] as { text: string }).text = t;
      s.write(id, { spec });
    },
    async fetch(url: string, init: { method: string; body?: string }): Promise<Response> {
      const answer = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status });
      if (s.offline) throw new TypeError("offline");
      const id = /^\/api\/pages\/([^/]+)$/.exec(url)?.[1];
      const body = init.body ? JSON.parse(init.body) : {};
      if (url === "/api/pages" && init.method === "GET")
        return answer(200, { pages: [...s.pages.values()].map(({ spec: _s, ...p }) => p) });
      if (url === "/api/pages" && init.method === "POST") {
        const made = { ...pageOf(body.id ?? "e_01hecha", body.title), parent: body.parent ?? null };
        if (body.spec) made.spec = body.spec;
        if (!s.pages.has(made.id)) s.pages.set(made.id, made);
        return answer(200, { page: s.pages.get(made.id) });
      }
      if (!id) return answer(404, { error: "not-found" });
      const now = s.pages.get(id);
      if (!now) return answer(404, { error: "not-found" });
      if (s.trash === id)
        return init.method === "PUT" ? answer(410, { error: "deleted" }) : answer(404, {});
      if (init.method === "DELETE") {
        s.pages.delete(id);
        return answer(200, {});
      }
      if (init.method === "GET") return answer(200, { page: now });
      s.puts.push({ id, base: body.base });
      if (s.silent === id) return new Promise(() => undefined);
      if (s.refuse) return answer(s.refuse, { error: "bad-spec" });
      if (body.base !== undefined && body.base !== now.version)
        return answer(409, { error: "stale", page: now });
      const { base: _b, ...patch } = body;
      s.write(id, patch);
      return answer(200, { page: s.pages.get(id) });
    },
  };
  vi.stubGlobal("fetch", (url: string, init: { method: string; body?: string }) =>
    s.fetch(url, init),
  );
  return s;
}

type Store = typeof import("./store.ts");
/** What was typed and has no answer, as the device holds it. */
const keptKeys = () => Object.keys(localStorage).filter((k) => k.startsWith("boni:unsent:"));
const onDevice = () =>
  keptKeys().flatMap((k) => JSON.parse(localStorage.getItem(k) ?? "[]") as PageWrite[]);
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Long enough for a pause's save and its answer; and for the minute's resend of every window. */
const PAUSE = 600;
const MINUTE = 60_000;

/** What each open tab does when another one writes in the storage they share. */
const heard = new Set<(e: StorageEvent) => void>();

/** The app opened in a tab of its own: its own module, its own handlers of the window going. */
async function openTab(more: Partial<Host> = {}) {
  vi.resetModules();
  const goes: (() => void)[] = [];
  const back: (() => void)[] = [];
  const hears: ((e: StorageEvent) => void)[] = [];
  const onWindow = vi.spyOn(window, "addEventListener").mockImplementation(((
    type: string,
    f: () => void,
  ) => {
    if (type === "pagehide") goes.push(f);
    if (type === "storage") hears.push(f);
  }) as never);
  const onDocument = vi.spyOn(document, "addEventListener").mockImplementation(((
    type: string,
    f: () => void,
  ) => {
    if (type === "visibilitychange") back.push(f);
  }) as never);
  const { host } = await import("./host.ts");
  const store: Store = await import("./store.ts");
  const toasts: string[] = [];
  store.useStore.subscribe((now, was) => {
    if (now.toast && now.toast !== was.toast) toasts.push(now.toast.text);
  });
  for (const f of hears) heard.add(f);
  const started = store.init("main", { ...host, ...more });
  await settle(1100);
  await started;
  onWindow.mockRestore();
  onDocument.mockRestore();
  const page = () => store.useStore.getState().page;
  return {
    store,
    page,
    held: () => store.useStore.getState().pageHeld,
    toasts,
    type(n: number, t: string) {
      const blocks = structuredClone(page()?.spec.blocks ?? []);
      (blocks[n] as { text: string }).text = t;
      store.setPageBlocks(blocks);
    },
    /** The tab closes: what it does as it goes (nothing, `crashed`), and then nothing more. */
    close(crashed = false) {
      if (!crashed) for (const f of goes) f();
      for (const f of hears) heard.delete(f);
      const { settings } = store.useStore.getState();
      store.useStore.setState({ settings: { ...settings, serverUrl: "" } });
    },
    /** Back on the screen of a phone. */
    shown() {
      for (const f of back) f();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_798_000_000_000 });
  localStorage.clear();
  heard.clear();
  const { setItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    setItem.call(this, key, value);
    for (const f of heard) setTimeout(() => f(new StorageEvent("storage", { key })), 5);
  });
  localStorage.setItem("boni:settings", '{"serverUrl":"https://boni.example","user":"ejemplo"}');
  localStorage.setItem("boni:token", "inventado");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a page's saves in the app's windows (task 209)", () => {
  it("1: opened with no connection on the device's copy, what is typed is made on the server's copy, not on the screen", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const first = await openTab();
    server.offline = true;
    first.type(0, "Orden del día: actas");
    await settle(PAUSE);
    first.close();
    // Another device writes the other line; the next start has no connection either.
    server.line(A, 1, "Horarios: martes");
    const next = await openTab();
    expect(texts(next.page())).toEqual(["Orden del día: actas", "Horarios"]);
    next.type(0, "Orden del día: actas y más");
    await settle(PAUSE);
    expect(onDevice()).toMatchObject([{ id: A, base: { version: 1 } }]);
    expect(texts(onDevice()[0]?.base)).toEqual(["Orden del día", "Horarios"]);
    server.offline = false;
    await settle(MINUTE);
    const both = ["Orden del día: actas y más", "Horarios: martes"];
    expect(texts(server.pages.get(A))).toEqual(both);
    expect(texts(next.page())).toEqual(both);
    expect(onDevice()).toEqual([]);
  });

  it("1: typed on the device's copy of a page saved since from here: its first save names that copy's version", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const first = await openTab();
    first.type(0, "Orden del día: actas");
    await settle(PAUSE);
    first.close();
    server.offline = true;
    const next = await openTab();
    server.offline = false;
    next.type(1, "Horarios: martes");
    await settle(PAUSE);
    expect(server.puts.at(-1)).toEqual({ id: A, base: 2 });
    expect(texts(server.pages.get(A))).toEqual(["Orden del día: actas", "Horarios: martes"]);
    expect(next.toasts).toEqual([]);
  });

  it("2: what a tab left with no answer is joined with another tab's screen, shown, sent once and cleared from the device", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const one = await openTab();
    const other = await openTab();
    server.offline = true;
    one.type(0, "Orden del día: actas");
    await settle(PAUSE);
    one.close();
    expect(onDevice()).toHaveLength(1);
    // Nobody else sends it: the other tab, on the same page, writes and saves.
    server.offline = false;
    other.type(1, "Horarios: martes");
    await settle(PAUSE);
    await settle(MINUTE);
    const both = ["Orden del día: actas", "Horarios: martes"];
    expect(texts(other.page())).toEqual(both);
    expect(other.toasts).toEqual(["Página combinada con otros cambios"]);
    expect(texts(server.pages.get(A))).toEqual(both);
    expect(onDevice()).toEqual([]);
    // Not sent again: a text put back by another device stays.
    server.line(A, 0, "Orden del día");
    const saves = server.puts.length;
    await settle(3 * MINUTE);
    expect(server.puts).toHaveLength(saves);
    expect(texts(server.pages.get(A))).toEqual(["Orden del día", "Horarios: martes"]);
  });

  it("2: a tab keeping its list leaves another tab's in it", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día"), pageOf(B, "Viaje", "Lisboa"));
    const one = await openTab();
    const other = await openTab();
    await other.store.openPage(B);
    server.offline = true;
    one.type(0, "Orden del día: actas");
    await settle(PAUSE);
    other.type(0, "Lisboa y Oporto");
    await settle(PAUSE);
    expect(onDevice().map((w) => w.id)).toEqual([A, B]);
  });

  it("2: what an open tab is still writing is never taken by another, which would send it later, older", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const one = await openTab();
    const other = await openTab();
    server.offline = true;
    one.type(0, "hola");
    await settle(PAUSE);
    await settle(MINUTE);
    const third = await openTab();
    one.type(0, "hola mundo entero");
    await settle(PAUSE);
    await settle(5 * MINUTE);
    server.offline = false;
    await settle(3 * MINUTE);
    expect(texts(server.pages.get(A))).toEqual(["hola mundo entero", "Horarios"]);
    expect(server.puts).toHaveLength(1);
    for (const tab of [one, other, third])
      expect(tab.toasts).not.toContain("Página combinada con otros cambios");
    expect(onDevice()).toEqual([]);
  });

  it("2: a page past a limit in one of two open tabs stays as it is, minute after minute", async () => {
    serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const one = await openTab();
    await openTab();
    const long = "a".repeat(PAGE_LIMITS.text + 1);
    one.type(0, long);
    await settle(PAUSE);
    await settle(MINUTE);
    one.type(0, `${long}b`);
    await settle(PAUSE);
    await settle(5 * MINUTE);
    expect(texts(one.page())).toEqual([`${long}b`, "Horarios"]);
    expect(texts(onDevice()[0]?.patch as never)).toEqual([`${long}b`, "Horarios"]);
  });

  it("2: what a tab that crashed left (it never said it closed) is there in the next one, and sent", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const one = await openTab();
    server.offline = true;
    one.type(0, "Orden del día: actas");
    await settle(PAUSE);
    one.close(true);
    expect(Object.keys(localStorage).filter((k) => k.startsWith("boni:tab:"))).toHaveLength(1);
    server.offline = false;
    const next = await openTab();
    await settle(PAUSE);
    expect(texts(next.page())).toEqual(["Orden del día: actas", "Horarios"]);
    expect(texts(server.pages.get(A))).toEqual(["Orden del día: actas", "Horarios"]);
    expect(onDevice()).toEqual([]);
    // Only the open one's mark is left.
    expect(Object.keys(localStorage).filter((k) => k.startsWith("boni:tab:"))).toHaveLength(1);
  });

  it("a name past its limit stays whole, an emoji of several parts too, said not saved and sent once it fits (problem 335)", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día"));
    const tab = await openTab();
    const long = `${"a".repeat(PAGE_LIMITS.title - 5)}👩‍👩‍👧‍👦`;
    tab.store.setPageTitle(long);
    await settle(PAUSE);
    expect(tab.page()?.title).toBe(long);
    expect(tab.held()[A]).toMatchObject([{ limit: "title", max: PAGE_LIMITS.title }]);
    expect(server.puts).toEqual([]);
    // Closed and opened again, it is there as it was written.
    tab.close();
    const next = await openTab();
    expect(next.page()?.title).toBe(long);
    const short = long.slice(10);
    next.store.setPageTitle(short);
    await settle(PAUSE);
    expect(next.held()).toEqual({});
    expect(server.pages.get(A)?.title).toBe(short);
  });

  it("a page renamed from the list past the limit is kept whole and the notice says it (problem 335)", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día"), pageOf(B, "Viaje", "Lisboa"));
    const tab = await openTab();
    const long = "b".repeat(PAGE_LIMITS.title + 1);
    tab.store.renamePage(B, long);
    await settle(PAUSE);
    expect(tab.toasts).toEqual(["Sin guardar: el nombre pasa de 120 caracteres"]);
    expect(server.pages.get(B)?.title).toBe("Viaje");
    await tab.store.openPage(B);
    expect(tab.page()?.title).toBe(long);
    expect(tab.held()[B]).toMatchObject([{ limit: "title" }]);
  });

  it("a page not saved is not duplicated without what was typed: it says so", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día"));
    const tab = await openTab();
    tab.type(0, "a".repeat(PAGE_LIMITS.text + 1));
    await settle(PAUSE);
    void tab.store.duplicatePage(A);
    await settle(PAUSE);
    expect(server.pages.size).toBe(1);
    expect(tab.toasts).toEqual(["Sin guardar"]);
  });

  it("4: what the phone's worker sent with the page hidden is known when typed on: the paragraph once, nothing held", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const phone = {
      setTargets() {},
      pictureReady() {},
      pin: async () => false,
      takeLaunch: async () => null,
    };
    const app = await openTab({ phone });
    server.refuse = 413;
    app.type(0, "Orden del día: actas");
    await settle(PAUSE);
    expect(app.held()).toMatchObject({ [A]: [{ limit: "size" }] });
    server.refuse = 0;
    // The worker: each kept write sent with its base, taken out once written.
    for (const w of onDevice()) server.write(w.id, w.patch as Partial<Page>);
    for (const k of keptKeys()) localStorage.removeItem(k);
    app.shown();
    await settle();
    expect(app.held()).toEqual({});
    app.type(0, "Orden del día: actas y horarios");
    await settle(PAUSE);
    expect(texts(server.pages.get(A))).toEqual(["Orden del día: actas y horarios", "Horarios"]);
    expect(texts(app.page())).toEqual(["Orden del día: actas y horarios", "Horarios"]);
  });

  it("6: a page past a limit, or refused, is on the device at once and with each change after, with the window never closed", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const tab = await openTab();
    const long = "a".repeat(PAGE_LIMITS.text + 1);
    tab.type(0, long);
    await settle(PAUSE);
    expect(server.puts).toEqual([]);
    expect(texts(onDevice()[0]?.patch as never)).toEqual([long, "Horarios"]);
    tab.type(1, "Horarios: martes");
    await settle(PAUSE);
    expect(texts(onDevice()[0]?.patch as never)).toEqual([long, "Horarios: martes"]);
    // Read again, the copy the next start opens on is the server's, never the screen's.
    await tab.store.openPage(A);
    const last = JSON.parse(localStorage.getItem("boni:store:last-page.json") ?? "null");
    expect(texts(last.page)).toEqual(["Orden del día", "Horarios"]);
    expect(texts(tab.page())).toEqual([long, "Horarios: martes"]);
    // Within it again, but refused: the same.
    server.refuse = 400;
    tab.type(0, "Corto");
    await settle(PAUSE);
    expect(tab.held()).toEqual({ [A]: [] });
    expect(texts(onDevice()[0]?.patch as never)).toEqual(["Corto", "Horarios: martes"]);
    server.refuse = 0;
    tab.type(0, "Corto y bien");
    await settle(PAUSE);
    expect(tab.held()).toEqual({});
    expect(onDevice()).toEqual([]);
    expect(texts(server.pages.get(A))).toEqual(["Corto y bien", "Horarios: martes"]);
  });

  it("problem 545 · a page the server finds too large is said, kept on the device and not sent again each minute", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const tab = await openTab();
    server.refuse = 413;
    tab.type(0, "Texto enorme");
    await settle(PAUSE);
    expect(tab.toasts).toEqual(["Sin guardar: la página pasa de 8 MB"]);
    expect(tab.store.useStore.getState().toast?.action).toBeUndefined();
    await settle(5 * MINUTE);
    expect(server.puts).toHaveLength(1);
    expect(tab.toasts).toHaveLength(1);
    expect(texts(onDevice()[0]?.patch as never)).toEqual(["Texto enorme", "Horarios"]);
    expect(tab.held()).toMatchObject({ [A]: [{ limit: "size" }] });
    server.refuse = 0;
    tab.type(0, "Corto");
    await settle(PAUSE);
    expect(tab.held()).toEqual({});
    expect(onDevice()).toEqual([]);
    expect(texts(server.pages.get(A))).toEqual(["Corto", "Horarios"]);
  });

  it("a page in the trash keeps what is typed in it; restored and changed elsewhere, opening it again joins both and saves them", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const tab = await openTab();
    server.trash = A;
    tab.type(0, "Orden del día: actas");
    await settle(PAUSE);
    expect(onDevice()).toMatchObject([{ id: A, gone: true, base: { version: 1 } }]);
    expect(tab.held()).toEqual({});
    await settle(MINUTE);
    expect(texts(server.pages.get(A))).toEqual(["Orden del día", "Horarios"]);
    server.trash = "";
    server.line(A, 1, "Horarios: martes");
    await tab.store.openPage(A);
    await settle(PAUSE);
    expect(texts(server.pages.get(A))).toEqual(["Orden del día: actas", "Horarios: martes"]);
    expect(texts(tab.page())).toEqual(["Orden del día: actas", "Horarios: martes"]);
    expect(onDevice()).toEqual([]);
    expect(tab.store.useStore.getState().held).toEqual([]);
  });

  it("7: with a page's save never answered, another page opens, is made, duplicated and deleted without waiting for it", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día"), pageOf(B, "Viaje", "Lisboa"));
    const tab = await openTab();
    const { store } = tab;
    await store.openPage(A);
    server.silent = A;
    tab.type(0, "Orden del día: actas");
    await settle(PAUSE);
    expect(server.puts).toHaveLength(1);
    /** Whether it ends with no more than its own requests' time. */
    const ends = async (p: Promise<unknown>) => {
      let ended = false;
      void p.then(() => {
        ended = true;
      });
      await settle(100);
      return ended;
    };
    expect(await ends(store.openPage(B))).toBe(true);
    expect(tab.page()?.title).toBe("Viaje");
    expect(await ends(store.newSubpageBlock(tab.page()?.spec.blocks[0]?.id as string))).toBe(true);
    expect(tab.page()?.parent).toBe(B);
    // The line had a text: the link goes after it, never in its place (task 234).
    expect(server.pages.get(B)?.spec.blocks).toMatchObject([{ text: "Lisboa" }, { type: "page" }]);
    expect(await ends(store.newPage())).toBe(true);
    expect(tab.page()?.title).toBe("");
    expect(await ends(store.duplicatePage(B))).toBe(true);
    expect(await ends(store.deletePage(B))).toBe(true);
    expect(server.pages.has(B)).toBe(false);
    // The one not answered is still kept, and shown as written.
    expect(await ends(store.openPage(A))).toBe(true);
    expect(texts(tab.page())).toEqual(["Orden del día: actas"]);
  });

  it("11: another device put in the page a block this app does not know: held with its text, and nothing of the server's goes", async () => {
    const server = serverOf(pageOf(A, "Acta", "Orden del día", "Horarios"));
    const tab = await openTab();
    const now = server.pages.get(A) as Page;
    const blocks = [...now.spec.blocks, { id: "n0evo001", type: "del-futuro" } as never];
    server.write(A, { spec: { version: 1, blocks } });
    tab.type(0, "Orden del día: actas");
    await settle(PAUSE);
    expect(tab.held()).toEqual({ [A]: [] });
    expect(texts(tab.page())).toEqual(["Orden del día: actas", "Horarios"]);
    expect(server.pages.get(A)?.spec.blocks).toEqual(blocks);
    // Read again (the app opening): still held, still every block there.
    await tab.store.openPage(A);
    tab.type(1, "Horarios: martes");
    await settle(PAUSE);
    expect(texts(tab.page())).toEqual(["Orden del día: actas", "Horarios: martes"]);
    expect(server.pages.get(A)?.spec.blocks).toEqual(blocks);
    expect(texts(onDevice()[0]?.patch as never)).toEqual([
      "Orden del día: actas",
      "Horarios: martes",
    ]);
  });

  it("12: a new page whose create was made but not answered, written on another device: both texts, here and there", async () => {
    const server = serverOf();
    const tab = await openTab();
    const { fetch } = server;
    server.fetch = async (url, init) => {
      const answer = await fetch(url, init);
      if (init.method === "POST") throw new TypeError("cut");
      return answer;
    };
    await tab.store.newPage();
    const id = tab.page()?.id as string;
    expect(server.pages.get(id)?.version).toBe(1);
    tab.store.setPageBlocks([text("a1a1a1a1", "Escrito aquí")]);
    await settle(PAUSE);
    server.write(id, { spec: { version: 1, blocks: [text("b2b2b2b2", "Escrito en el móvil")] } });
    server.fetch = fetch;
    await settle(MINUTE);
    expect(texts(server.pages.get(id))?.sort()).toEqual(["Escrito aquí", "Escrito en el móvil"]);
    expect(texts(tab.page())).toEqual(texts(server.pages.get(id)));
    expect(onDevice()).toEqual([]);
  });

  it("a page's width changes nothing else of it: it is still the template's, and starts what it started (task 256)", async () => {
    const kept = { template: "actividad", onOpen: { flow: "a_01jx8x0t2v4x6z8b0d2f4h7a08" } };
    const page = pageOf(A, "Gastos del mes", "Resumen");
    const server = serverOf({ ...page, spec: { ...page.spec, ...kept } as Page["spec"] });
    const tab = await openTab();
    await tab.store.openPage(A);
    tab.store.setPageFull(true);
    await settle(PAUSE);
    expect(server.pages.get(A)?.spec).toEqual({ ...page.spec, ...kept, full: true });
    tab.store.setPageFull(false);
    await settle(PAUSE);
    expect(server.pages.get(A)?.spec).toEqual({ ...page.spec, ...kept });
  });
});
