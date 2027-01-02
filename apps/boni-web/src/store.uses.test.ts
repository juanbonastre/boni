/**
 * What the store counts of the app's own use (D-199), over a transport that answers what each test says: when each part
 * counts, and that what was counted is sent to its own account and never twice.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientSettings, Host } from "./host.ts";

type Store = typeof import("./store.ts");
const MIN = 60_000;
const files = new Map<string, string>();
/** What the server answers the counts with; "lost": it took them, and the answer did not come. */
let answers: number | "lost" | "out" | Promise<number>;
let sent: unknown[];
let listen: (e: unknown) => void;
let settings: Record<string, unknown>;
/** What a page listens to: a closed one hears nothing of the next test. */
const heard: (() => void)[] = [];
function listening() {
  for (const of of [document, window]) {
    const add = of.addEventListener.bind(of) as typeof document.addEventListener;
    vi.spyOn(of, "addEventListener").mockImplementation(((t: string, f: EventListener) => {
      add(t, f);
      heard.push(() => of.removeEventListener(t, f));
    }) as never);
  }
}
const settled = () => new Promise((ok) => setTimeout(ok, 20));

async function open(o: { phone?: boolean; launch?: string } = {}) {
  vi.resetModules();
  const boni: Store = await import("./store.ts");
  const nothing = new Proxy({}, { get: () => () => undefined });
  const phone = new Proxy(
    {},
    { get: (_, k) => (k === "takeLaunch" ? async () => o.launch ?? null : () => undefined) },
  );
  await boni.init("main", {
    transport: {
      request: async (_method: string, path: string, body?: unknown) => {
        if (path !== "api/data/uses") return { ok: true, status: 404, body: '{"error":"none"}' };
        sent.push((body as { days: unknown }).days);
        const a = await answers;
        if (a === "lost") return { ok: false, offline: true, message: "x", timedOut: 30_000 };
        if (a === "out") return { ok: false, offline: true, message: "refused" };
        return { ok: true, status: a, body: "{}" };
      },
    },
    store: {
      read: async (n: string) => files.get(n) ?? null,
      write: async (n: string, t: string) => void files.set(n, t),
      remove: async (n: string) => void files.delete(n),
      names: async () => [...files.keys()],
    },
    getSettings: async () => settings as unknown as ClientSettings,
    onEvent: (l: (e: unknown) => void) => {
      listen = l;
      return () => undefined;
    },
    desktop: o.phone ? null : nothing,
    phone: o.phone ? phone : null,
    live: true,
  } as unknown as Host);
  await settled();
  const { useVoice } = await import("./voice.ts");
  return { boni, set: boni.useStore.setState, voice: useVoice.setState };
}
/** What is kept to send, all its days together. */
const kept = () =>
  Object.assign(
    {},
    ...Object.values(JSON.parse(localStorage.getItem("boni:uses") ?? "{}").days ?? {}),
  ) as Record<string, number>;
let now: number;
async function tick(minutes: number) {
  now += minutes * MIN;
  listen({ type: "tick", minute: 1 });
  await settled();
}

beforeEach(() => {
  for (const off of heard.splice(0)) off();
  files.clear();
  localStorage.clear();
  answers = 200;
  sent = [];
  settings = {
    ...{ serverUrl: "https://boni.example.com", hasToken: true, user: "ejemplo.uno" },
    ...{ device: "equipo", language: "es", theme: "dark", live: true, hiddenWidgets: [] },
  };
  vi.restoreAllMocks();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  listening();
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});

describe("D-199 · what counts as a use", () => {
  it("each page opened, one after another too, and not the same one drawn again", async () => {
    const { set } = await open();
    const before = kept()["screen.page"] ?? 0;
    for (const id of ["turquesino", "b", "b", "turquesino"]) set({ view: { kind: "page", id } });
    expect(kept()["screen.page"]).toBe(before + 3);
    expect(localStorage.getItem("boni:uses")).not.toContain("turquesino");
  });

  it("nothing of a window of the computer that nobody has been in, until it is", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const { set } = await open();
    set({ view: { kind: "page", id: "a" } });
    expect(kept()).toEqual({});
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    window.dispatchEvent(new Event("focus"));
    expect(kept()).toEqual({ "app.desktop": 1, "screen.page": 1 });
  });

  it("coming back counts the app and its screen, not what was left open over it", async () => {
    const { set } = await open();
    set({ view: { kind: "today" }, settingsOpen: true });
    const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    const before = kept();
    seen.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(kept()).toEqual({
      ...before,
      "app.desktop": 2,
      "screen.today": (before["screen.today"] ?? 0) + 1,
    });
    expect(kept()["over.settings"]).toBe(1);
  });

  it("the phone opened from a widget counts what it was opened for, and a notice of the day is no widget", async () => {
    await open({ phone: true, launch: "chat" });
    expect(kept()).toMatchObject({ "app.phone": 1 });
    expect(kept()).not.toHaveProperty("screen.home");
    listen({ type: "navigate", screen: "today" });
    expect(kept()).not.toHaveProperty("widget.open");
    listen({ type: "navigate", screen: "today:widget" });
    expect(kept()["widget.open"]).toBe(1);
  });

  it("dictating and talking with Boni, once each time the microphone opens", async () => {
    const { voice } = await open();
    voice({ phase: "opening" });
    voice({ phase: "listening", talk: false });
    voice({ level: 3 });
    voice({ phase: "off" });
    voice({ phase: "listening", talk: true });
    expect(kept()).toMatchObject({ "voice.dictation": 1, "voice.talk": 1 });
  });

  it("what is written with no connection, once it is sure that there is none", async () => {
    const { set } = await open();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      set({ lost: true });
      set({ pending: 1 });
      set({ lost: false });
      vi.advanceTimersByTime(10_000);
      expect(kept()).not.toHaveProperty("offline.write");
      set({ lost: true });
      set({ pending: 2 });
      vi.advanceTimersByTime(10_000);
      expect(kept()["offline.write"]).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("D-199 · what was counted is sent once, to its account", () => {
  it("not sent again when it may have arrived; kept when it did not", async () => {
    await open();
    answers = "out";
    await tick(2);
    answers = "lost";
    await tick(6);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(kept()).toEqual({});
    await tick(6);
    expect(sent).toHaveLength(2);
  });

  it("another account's are never sent, nor touched by an answer that comes late", async () => {
    await open();
    localStorage.setItem(
      "boni:uses",
      JSON.stringify({ of: "https://boni.example.com ejemplo.dos", days: { x: { shortcut: 7 } } }),
    );
    await tick(2);
    expect(sent).toEqual([]);
    const { boni } = await open();
    let answer = (_: number) => {};
    answers = new Promise((ok) => {
      answer = ok;
    });
    await tick(2);
    expect(sent).toHaveLength(1);
    const others = JSON.stringify({ of: "https://boni.example.com ejemplo.dos", days: {} });
    boni.useStore.setState((s) => ({ settings: { ...s.settings, user: "ejemplo.dos" } }));
    localStorage.setItem("boni:uses", others);
    answer(200);
    await settled();
    expect(localStorage.getItem("boni:uses")).toBe(others);
  });
});
