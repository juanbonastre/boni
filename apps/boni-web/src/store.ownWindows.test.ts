/**
 * Two windows of the desktop app with the same thing written in both (task 170, D-83): real stores, the main window's
 * and those of windows of their own, over one server and the desktop's own lists (apps/boni-desktop/unsent.cjs).
 */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { timeouts } from "@boni/pace";
import { textMark } from "@boni/views";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSettings, Host, ShellEvent } from "./host.ts";

type Store = typeof import("./store.ts");
interface List {
  sending(method: string, path: string, body: unknown): unknown;
  answered(ticket: unknown, reached: boolean, text: string): void;
  keep(text: string): void;
}
interface Windows {
  shared: List;
  open(): List & { text(): string | null; close(): void };
  give(): string | null;
  took(done: unknown): void;
}
const shell = createRequire(import.meta.url)("../../boni-desktop/unsent.cjs") as {
  createUnsentWindows(dir: string): Windows;
  taken(status: number): boolean;
};
const LIBRO = "t_libro";
/**
 * Until it holds, however long this machine takes: `waitFor` alone gives it one second. Half of a test's limit, so
 * what did not hold is what the failure says.
 */
const until = (holds: () => void) =>
  vi.waitFor(holds, { timeout: timeouts().testTimeout / 2, interval: 10 });

/** A server with one note, which refuses a text made on another than it has; `up` false: nothing reaches it. */
const server = {
  up: true,
  text: "",
  values: {} as Record<string, unknown>,
  version: 1,
  gone: false,
  /** Told before each write: a test may hold its answer or close a window meanwhile. */
  writing: null as null | (() => Promise<void> | void),
  answer(method: string, path: string, body: Record<string, unknown>) {
    const row = () => ({
      row: { id: "r_01", type: LIBRO, values: { ...this.values }, updated: this.version },
    });
    if (path.startsWith("api/data/changes"))
      return { status: 200, body: { version: this.version, types: {} } };
    if (path === "api/data/rows/r_02") return { status: 500, body: { error: "disk" } };
    if (path !== "api/data/rows/r_01") return { status: 404, body: { error: "none" } };
    if (method === "PUT" && this.gone) return { status: 410, body: { error: "deleted" } };
    if (method === "PUT") {
      const was = (body.was ?? {}) as Record<string, unknown[]>;
      const other = Object.keys((body.values ?? {}) as object).filter(
        (f) => was[f] && !was[f].some((v) => (v ?? null) === (this.values[f] ?? null)),
      );
      if (other.length) return { status: 409, body: { error: "changed", fields: other, ...row() } };
      if (body.body !== undefined) {
        if (!(body.bodyWas as string[]).includes(textMark(this.text)))
          return { status: 409, body: { error: "text-changed", text: this.text } };
        this.text = body.body as string;
      }
      Object.assign(this.values, body.values);
      this.version++;
      return { status: 200, body: row() };
    }
    return { status: 200, body: { row: { ...row().row, body: this.text } } };
  },
  lines: () => server.text.trim().split(/\n{2,}/),
};

let dir = "";
/** The cells nobody has decided on, one file for every window. */
const cells = new Map<string, string>();
let windows: Windows;
beforeEach(() => {
  cells.clear();
  dir = mkdtempSync(join(tmpdir(), "boni-own-"));
  windows = shell.createUnsentWindows(dir);
  Object.assign(server, {
    up: true,
    text: "Uno.",
    values: {},
    version: 1,
    gone: false,
    writing: null,
  });
});
const files = () => readdirSync(dir).filter((n) => n.startsWith("unsent"));
const kept = () =>
  files()
    .map((n) => readFileSync(join(dir, n), "utf8"))
    .join("");

/** A window over the server and the desktop's lists: the main one, or one of its own on `launch`. */
async function open(kind: "main" | "own", launch: string | null = null, user = "ejemplo.uno") {
  vi.resetModules();
  const boni: Store = await import("./store.ts");
  const own = kind === "own" ? windows.open() : null;
  const list = own ?? windows.shared;
  const store = new Map<string, string>();
  const at = (n: string) => (n === "held-cells.json" ? cells : store);
  const asked: string[] = [];
  let tell: (e: ShellEvent) => void = () => undefined;
  let gone = false;
  const settings = {
    serverUrl: "https://boni.example.com",
    hasToken: true,
    user,
    device: "equipo",
    language: "es",
    theme: "dark",
    live: true,
    hiddenWidgets: [],
  } as unknown as ClientSettings;
  const desktop = {
    takeLaunch: async () => launch,
    openMain: (screen?: string) => void asked.push(`main ${screen}`),
    openWindow: (screen: string) => void asked.push(`window ${screen}`),
    closeWindow: () => void asked.push("close"),
    windowShows: () => undefined,
    tookUnsent: (done: unknown) => kind === "main" && !gone && windows.took(done),
    setWidgets: () => undefined,
    setLabels: () => undefined,
    broadcastRefresh: () => undefined,
    pageReady: () => undefined,
  };
  const host = {
    transport: {
      request: async (method: string, path: string, body?: unknown) => {
        if (gone) return new Promise(() => undefined);
        const ticket = list.sending(method, path, body);
        if (method === "PUT") await server.writing?.();
        const a = server.up
          ? server.answer(method, path, (body ?? {}) as Record<string, unknown>)
          : null;
        const text = JSON.stringify(a?.body ?? {});
        list.answered(ticket, a !== null && shell.taken(a.status), text);
        if (gone) return new Promise(() => undefined);
        return a
          ? { ok: true, status: a.status, body: text }
          : { ok: false, offline: true, message: "refused" };
      },
    },
    store: {
      read: async (n: string) =>
        n !== "unsent.json" ? (at(n).get(n) ?? null) : own ? own.text() : windows.give(),
      write: async (n: string, t: string) => void at(n).set(n, t),
      remove: async (n: string) => void at(n).delete(n),
    },
    // A page that is gone runs no more timers: its «no answer yet» (`KEPT_AFTER`) would put back what the next start sent.
    keepUnsent: (text: string) => (gone ? undefined : list.keep(text)),
    getSettings: async () => settings,
    onEvent: (cb: typeof tell) => {
      tell = cb;
      return () => undefined;
    },
    desktop,
    phone: null,
    live: true,
  } as unknown as Host;
  await boni.init(kind, host);
  return {
    boni,
    asked,
    files: store,
    state: () => boni.useStore.getState(),
    tell: (e: ShellEvent) => tell(e),
    texts: () =>
      boni.useStore
        .getState()
        .rowDoc?.spec.blocks.map((b) => ("text" in b ? (b.text as string) : "")),
    type: (...lines: string[]) => {
      const now = boni.useStore.getState().rowDoc?.spec.blocks ?? [];
      boni.setPageBlocks(
        lines.map((text, i) => ({ id: now[i]?.id ?? `nuevo${i}`, type: "text" as const, text })),
      );
      return boni.flushRowBody();
    },
    /** Closed: its page says no more, and its list is left. */
    close: () => {
      gone = true;
      own?.close();
    },
  };
}
const minute = { type: "tick", minute: 1, queue: false } as const;

describe("the same note written in two windows without a connection (D-83)", () => {
  it("each window sends its own, joined: neither text is over the other", async () => {
    const main = await open("main");
    const own = await open("own");
    await main.boni.openRow(LIBRO, "r_01");
    await own.boni.openRow(LIBRO, "r_01");
    server.up = false;
    await main.type("Uno.", "De la principal.");
    await own.type("Uno.", "De la suya.");
    expect(files()).toHaveLength(2);
    server.up = true;
    main.tell(minute);
    await until(() => expect(server.lines()).toContain("De la principal."));
    own.tell(minute);
    await until(() => expect(server.lines()).toHaveLength(3));
    expect(server.lines().toSorted()).toEqual(["De la principal.", "De la suya.", "Uno."]);
    await until(() => expect(kept()).toBe(""));
  });

  it("the window closed with no connection: the main one sends what it left, once, beside its own", async () => {
    const main = await open("main");
    const own = await open("own");
    await main.boni.openRow(LIBRO, "r_01");
    await own.boni.openRow(LIBRO, "r_01");
    server.up = false;
    await own.type("Uno.", "De la suya.");
    await main.type("Uno.", "De la principal.");
    own.close();
    // Told of it while nothing gets through: nothing is taken, nothing is lost.
    main.tell({ type: "elsewhere", left: true });
    await new Promise((ok) => setTimeout(ok, 20));
    expect(kept()).toContain("De la suya.");
    expect(kept()).toContain("De la principal.");
    server.up = true;
    for (let i = 0; i < 3; i++) {
      main.tell(minute);
      await new Promise((ok) => setTimeout(ok, 30));
    }
    expect(server.lines().toSorted()).toEqual(["De la principal.", "De la suya.", "Uno."]);
    expect(kept()).toBe("");
  });

  it("every window closed: the next start sends both, and a value left goes once, never over a newer one", async () => {
    const main = await open("main");
    const own = await open("own");
    await main.boni.openRow(LIBRO, "r_01");
    await own.boni.openRow(LIBRO, "r_01");
    server.up = false;
    await own.type("Uno.", "De la suya.");
    await own.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala 2");
    await main.type("Uno.", "De la principal.");
    own.close();
    main.close();
    // Boni starts again: other lists in memory, the same files.
    windows = shell.createUnsentWindows(dir);
    server.up = true;
    const again = await open("main");
    again.tell(minute);
    await until(() => expect(kept()).toBe(""));
    expect(server.lines().toSorted()).toEqual(["De la principal.", "De la suya.", "Uno."]);
    expect(server.values).toEqual({ lugar: "Sala 2" });
    server.values.lugar = "Sala 3";
    again.tell(minute);
    await new Promise((ok) => setTimeout(ok, 30));
    expect(server.values).toEqual({ lugar: "Sala 3" });
  });
});

describe("what two windows left of the same thing never becomes one on the device (D-83)", () => {
  /** A note written in the main window and in two of their own, all closed with no connection. */
  async function three(user?: string) {
    server.up = false;
    const all = [await open("main", null, user), await open("own", null, user)];
    all.push(await open("own", null, user));
    server.up = true;
    for (const w of all) await w.boni.openRow(LIBRO, "r_01");
    server.up = false;
    for (const [i, w] of all.entries()) await w.type("Uno.", `Ventana ${"abc"[i]}.`);
    for (const w of all) w.close();
    windows = shell.createUnsentWindows(dir);
    expect(files()).toHaveLength(3);
  }
  const everyone = ["Uno.", "Ventana a.", "Ventana b.", "Ventana c."];
  const settled = async (w: Awaited<ReturnType<typeof open>>) => {
    w.tell(minute);
    await until(() => expect(kept()).toBe(""));
    expect(server.lines().toSorted()).toEqual(everyone.toSorted());
  };

  it("three texts of a note: one after another, all of them there", async () => {
    await three();
    server.up = true;
    await settled(await open("main"));
  });

  it("the main window closed in the middle of any of its sends: the next start sends the rest", async () => {
    for (const at of [1, 2, 3, 4]) {
      Object.assign(server, { up: true, text: "Uno.", values: {}, version: 1, writing: null });
      await three();
      let sends = 0;
      server.up = true;
      let shut: () => void = () => undefined;
      server.writing = () => {
        if (++sends === at) shut();
      };
      const first = open("main");
      shut = () => void first.then((w) => w.close());
      await first;
      // Closed in that send, and its answer given (what follows it in the same turn).
      await until(() => expect(sends).toBeGreaterThanOrEqual(at));
      await new Promise((ok) => setTimeout(ok));
      server.writing = null;
      (await first).close();
      windows = shell.createUnsentWindows(dir);
      await settled(await open("main"));
    }
  });

  it("another account signs in: nothing of it is shown, sent nor joined, and the first finds the three", async () => {
    await three();
    server.up = true;
    const other = await open("main", null, "ejemplo.dos");
    other.tell(minute);
    await new Promise((ok) => setTimeout(ok, 40));
    expect(server.text).toBe("Uno.");
    other.close();
    windows = shell.createUnsentWindows(dir);
    await settled(await open("main"));
  });

  it("a note in the trash: each text waits, and all go once it is back", async () => {
    await three();
    Object.assign(server, { up: true, gone: true });
    const main = await open("main");
    main.tell(minute);
    await until(() => expect(main.state().held).toHaveLength(1));
    for (const line of everyone.slice(1)) expect(kept()).toContain(line);
    main.close();
    server.gone = false;
    windows = shell.createUnsentWindows(dir);
    const again = await open("main");
    await again.boni.openRow(LIBRO, "r_01");
    for (let i = 0; i < 4; i++) {
      window.dispatchEvent(new Event("focus"));
      again.tell(minute);
      await new Promise((ok) => setTimeout(ok, 40));
    }
    for (const line of everyone.slice(1)) expect(server.text + kept()).toContain(line);
  });

  it("a value changed in both: the second is said, never written over the first in silence", async () => {
    const main = await open("main");
    const own = await open("own");
    for (const w of [main, own]) await w.boni.openRow(LIBRO, "r_01");
    server.up = false;
    await main.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala 2");
    await own.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala 3");
    own.close();
    server.up = true;
    main.tell(minute);
    await until(() => expect(main.state().held).toHaveLength(1));
    expect(server.values).toEqual({ lugar: "Sala 2" });
    expect(main.state().held[0]).toMatchObject({ kind: "cell", typed: "Sala 3" });
  });
});

describe("what is left while something else waits (D-83)", () => {
  const typed = (w: Awaited<ReturnType<typeof open>>) =>
    w.state().held.map((h) => (h.kind === "cell" ? h.typed : h.kind));
  const pause = () => new Promise((ok) => setTimeout(ok, 40));
  async function pair() {
    const main = await open("main");
    const own = await open("own");
    for (const w of [main, own]) await w.boni.openRow(LIBRO, "r_01");
    return { main, own };
  }

  it("the same value typed in two that closed, and changed elsewhere: asked about one after the other", async () => {
    const { main, own } = await pair();
    const other = await open("own");
    await other.boni.openRow(LIBRO, "r_01");
    server.up = false;
    await own.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala A");
    await other.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala B");
    own.close();
    other.close();
    Object.assign(server, { values: { lugar: "Patio" }, up: true });
    for (let i = 0; i < 3; i++) {
      main.tell(minute);
      await pause();
    }
    expect(typed(main)).toEqual(["Sala A"]);
    expect(kept()).toContain("Sala B");
    main.boni.dropHeld(main.state().held[0] as never);
    main.tell(minute);
    await until(() => expect(typed(main)).toEqual(["Sala B"]));
    expect(server.values).toEqual({ lugar: "Patio" });
  });

  it("a value undecided in each of two windows: the one that closes hands its own over, and both are asked about", async () => {
    const { main, own } = await pair();
    server.up = false;
    await main.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala A");
    await own.boni.editRowValue(LIBRO, "r_01", "lugar", "Sala B");
    Object.assign(server, { values: { lugar: "Patio" }, up: true });
    for (const w of [main, own]) {
      w.tell(minute);
      await until(() => expect(typed(w)).toHaveLength(1));
    }
    await pause();
    own.close();
    main.tell({ type: "elsewhere", left: true });
    await until(() => expect(typed(main)).toEqual(["Sala A", "Sala B"]));
    main.boni.dropHeld(main.state().held[0] as never);
    await pause();
    expect(typed(main)).toEqual(["Sala B"]);
    expect(cells.get("held-cells.json")).toContain("Sala B");
    expect(cells.get("held-cells.json")).not.toContain("Sala A");
  });

  it("a write that the server always fails does not hold back what another window left", async () => {
    const { main, own } = await pair();
    await main.boni.editRowValue(LIBRO, "r_02", "lugar", "Sala");
    server.up = false;
    await own.type("Uno.", "De la suya.");
    own.close();
    server.up = true;
    main.tell({ type: "elsewhere", left: true });
    await until(() => expect(server.lines()).toEqual(["Uno.", "De la suya."]));
  });

  it("the main window gone before the answer to a text it was sending: not sent again over what came later", async () => {
    const { main, own } = await pair();
    server.up = false;
    await own.type("Uno.", "De la suya.");
    own.close();
    Object.assign(server, { up: true, writing: () => main.close() });
    main.tell(minute);
    await until(() => expect(server.lines()).toEqual(["Uno.", "De la suya."]));
    await pause();
    expect(kept()).toBe("");
    Object.assign(server, { writing: null, text: "Uno.\n\nDe la suya, corregida." });
    windows = shell.createUnsentWindows(dir);
    const again = await open("main");
    again.tell(minute);
    await pause();
    expect(server.lines()).toEqual(["Uno.", "De la suya, corregida."]);
  });

  it("two texts too long for one note: said, and the one left stays on the device", async () => {
    const { main, own } = await pair();
    server.up = false;
    await own.type("Uno.", "a".repeat(600_000));
    own.close();
    Object.assign(server, { up: true, text: `Uno.\n\n${"b".repeat(600_000)}` });
    main.tell(minute);
    await until(() => expect(main.state().toast?.text).toContain("Sin guardar"));
    expect(kept()).toContain("aaaa");
    expect(server.text).toContain("bbbb");
  });
});

describe("a window of its own (task 170, I-47)", () => {
  it("opens on its page or collection; the conversation, the Bandeja and Ajustes come up in the main one", async () => {
    const own = await open("own", "collection:t_libro");
    expect(own.state().view).toEqual({ kind: "collection", type: LIBRO });
    expect(own.state().sidebarOpen).toBe(false);
    own.boni.toggleSidebar();
    expect(own.state().sidebarOpen).toBe(false);
    own.boni.showChat();
    own.boni.toggleInbox(true);
    own.boni.openSettings(true, "models");
    own.boni.openBoniWindow();
    await own.boni.openConversation("c_1");
    expect(own.asked).toEqual([
      "main talk",
      "main inbox",
      "main settings:models",
      "main talk",
      "main conversation:c_1",
    ]);
    expect(own.state()).toMatchObject({
      view: { kind: "collection" },
      settingsOpen: false,
      inboxOpen: false,
      boniWindow: "closed",
    });
    own.boni.setPointing(true);
    expect(own.state().pointing).toBe(false);
  });

  it("«Abrir en Boni» takes what it shows to the main one, and closes it", async () => {
    const own = await open("own", "collection:t_libro");
    await own.boni.backToMain();
    expect(own.asked).toEqual(["main collection:t_libro", "close"]);
    expect(own.boni.opensWindows()).toBe(false);
  });

  it("«Abrir en Boni» with something saved nowhere (a message that did not arrive) says so, and stays", async () => {
    const own = await open("own", "collection:t_libro");
    own.boni.useStore.setState({
      view: { kind: "chat" },
      chat: [{ id: "x", request: "¿Qué hay?", result: null, error: "Sin respuesta" }],
    });
    await own.boni.backToMain();
    expect(own.asked).toEqual([]);
    expect(own.state().toast?.text).toContain("no está guardado en ningún otro sitio");
  });

  it("the main one opens them, and shows what one of them asks of it", async () => {
    const main = await open("main");
    expect(main.boni.opensWindows()).toBe(true);
    await main.boni.openInWindow("collection:t_libro");
    expect(main.asked).toEqual(["window collection:t_libro"]);
    main.tell({ type: "navigate", screen: "collection:t_libro" });
    expect(main.state().view).toEqual({ kind: "collection", type: LIBRO });
    main.tell({ type: "navigate", screen: "settings:models" });
    expect(main.state()).toMatchObject({ settingsOpen: true, settingsSection: "models" });
  });

  it("writes nothing of what the device remembers of the main one", async () => {
    const own = await open("own", "collection:t_libro");
    own.boni.toggleFold("pages", "p_1");
    await new Promise((ok) => setTimeout(ok, 20));
    expect([...own.files.keys()]).not.toContain("sidebar.json");
    expect([...own.files.keys()]).not.toContain("recent.json");
  });
});

describe("a conversation found from a window of its own (D-93)", () => {
  it("opens in the main one, at the message", async () => {
    const own = await open("own");
    await own.boni.openTalkAt({
      conversation: "k_1",
      turn: "e_1",
      run: "corrida-1",
      words: ["pan"],
      mine: true,
    });
    expect(own.asked).toEqual(["main conversation:k_1:e_1:corrida-1"]);
    expect(own.state().talkAt).toBeNull();
  });
});
