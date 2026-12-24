/**
 * The queue of changes the server has not taken yet, kept on the device at once (task 98): a window closed the
 * moment after a change finds it when it opens again, before IndexedDB has written its copy.
 */
import type { RowChange } from "@boni/calendar";
import { afterEach, describe, expect, it, vi } from "vitest";

// IndexedDB's copy, in memory: it is written only once a test lets its writes finish (`settle`), as a real one is
// written only after its database opens.
const idb = vi.hoisted(() => ({ data: new Map<string, unknown>(), pending: [] as (() => void)[] }));
vi.mock("./idb.ts", () => ({
  kvStore: () => ({
    get: async (key: string) => idb.data.get(key) ?? null,
    put: (key: string, value: unknown) =>
      new Promise<void>((done) =>
        idb.pending.push(() => {
          idb.data.set(key, structuredClone(value));
          done();
        }),
      ),
    delete: async (key: string) => {
      idb.data.delete(key);
    },
    keys: async () => [...idb.data.keys()],
  }),
}));
const { leftOutboxes, savedOutbox, saveOutbox } = await import("./remote.ts");
/** Another window of the same browser: a module of its own over the same storage. `close`: as its `pagehide` does. */
async function otherWindow() {
  vi.resetModules();
  const goes: (() => void)[] = [];
  const spy = vi.spyOn(window, "addEventListener").mockImplementation(((
    t: string,
    f: () => void,
  ) => {
    if (t === "pagehide") goes.push(f);
  }) as never);
  const remote = await import("./remote.ts");
  spy.mockRestore();
  return { ...remote, close: () => goes.map((f) => f()) };
}
type Outbox = Awaited<ReturnType<typeof savedOutbox>>[number];
const settle = () => {
  for (const write of idb.pending.splice(0)) write();
};

const batch = (title: string): Outbox => ({
  base: 3,
  changes: [
    {
      op: "upsert",
      row: {
        id: "local-1",
        collectionId: "docencia",
        values: { title, date: "2026-10-19" },
        created: 0,
        updated: 0,
      },
    } satisfies RowChange,
  ],
});

/** The device's storage with another way to write in it (happy-dom keeps the first `setItem` it was asked for). */
const onDevice = (setItem: (key: string, value: string) => void) => {
  const get = (t: Storage, k: string | symbol) => {
    const v = k === "setItem" ? setItem : Reflect.get(t, k);
    return typeof v === "function" ? v.bind(t) : v;
  };
  vi.stubGlobal("localStorage", new Proxy(localStorage, { get }));
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  idb.data.clear();
  idb.pending.length = 0;
});

describe("the outbox on the device", () => {
  it("holds a queue the moment it is saved, with none of its writes finished (the window closed at once)", async () => {
    // Not awaited, and IndexedDB never written: the page goes before either.
    void saveOutbox("srv", [batch(""), batch("Creada y cerrada")]);
    expect(await savedOutbox("srv")).toEqual([batch(""), batch("Creada y cerrada")]);
    void saveOutbox("srv", []);
    expect(await savedOutbox("srv")).toEqual([]);
  });

  it("keeps each server's queue apart", async () => {
    void saveOutbox("a", [batch("Una")]);
    void saveOutbox("b", [batch("Otra")]);
    expect(await savedOutbox("a")).toEqual([batch("Una")]);
    expect(await savedOutbox("b")).toEqual([batch("Otra")]);
  });

  it("takes once the queue all windows shared before task 246, in localStorage or only in IndexedDB", async () => {
    for (const keep of [
      () => idb.data.set("srv", [batch("De antes")]),
      () =>
        localStorage.setItem(
          "boni-calendar-server-outbox:srv",
          JSON.stringify([batch("De antes")]),
        ),
    ]) {
      keep();
      const { left, taken } = await leftOutboxes("srv");
      expect(left).toEqual([batch("De antes")]);
      await taken();
      expect((await leftOutboxes("srv")).left).toEqual([]);
      expect([idb.data.size, localStorage.length]).toEqual([0, 0]);
    }
  });

  it("D-77 · keeps each window's queue apart, and takes another's once it is closed, for its account only (task 246)", async () => {
    const [one, two] = [await otherWindow(), await otherWindow()];
    void one.saveOutbox("srv", [batch("De una")]);
    void two.saveOutbox("srv", [batch("De otra")]);
    void two.saveOutbox("srv", [batch("De otra"), batch("Y más")]);
    settle();
    expect(await one.savedOutbox("srv")).toEqual([batch("De una")]);
    one.close();
    two.close();
    expect((await leftOutboxes("otro")).left).toEqual([]);
    const { left, taken } = await leftOutboxes("srv");
    expect(left).toEqual([batch("De una"), batch("De otra"), batch("Y más")]);
    await taken();
    expect((await leftOutboxes("srv")).left).toEqual([]);
    expect([idb.data.size, localStorage.length]).toEqual([0, 0]);
  });

  it("leaves an open window's queue to it, and takes that of one that crashed and does not answer (task 246)", async () => {
    const other = await otherWindow();
    void other.saveOutbox("srv", [batch("De la otra")]);
    // What the browser does with a write to the storage: the other windows hear of it, and an open one answers.
    const mark = Object.keys(localStorage).find((k) => k.includes("tab:")) as string;
    const device = localStorage;
    onDevice((key, value) => {
      device.setItem(key, value);
      if (key.endsWith("tabs-asked")) device.setItem(mark, String(Date.now()));
    });
    device.setItem(mark, "1");
    expect((await leftOutboxes("srv")).left).toEqual([]);
    vi.unstubAllGlobals();
    localStorage.setItem(mark, "1");
    expect((await leftOutboxes("srv")).left).toEqual([batch("De la otra")]);
  });

  it("a window left and come back to knows that its queue was taken; a new change is its own again, and stays (task 246)", async () => {
    const other = await otherWindow();
    const queue = [batch("Antes de irse")];
    void other.saveOutbox("srv", queue);
    expect(other.outboxTaken("srv", queue)).toBe(false);
    other.close();
    const { taken } = await leftOutboxes("srv");
    await taken();
    expect(other.outboxTaken("srv", queue)).toBe(true);
    void other.saveOutbox("srv", [batch("Al volver")]);
    expect(other.outboxTaken("srv", [batch("Al volver")])).toBe(false);
    // Taken a moment too late: what it has now is not what was read.
    await taken();
    expect(await other.savedOutbox("srv")).toEqual([batch("Al volver")]);
  });

  it("loaded again a window is the same one, unless another took what it had waiting meanwhile (task 246)", async () => {
    const one = await otherWindow();
    void one.saveOutbox("srv", [batch("Sin enviar")]);
    one.close();
    const again = await otherWindow();
    expect(again.WINDOW).toBe(one.WINDOW);
    expect(await again.savedOutbox("srv")).toEqual([batch("Sin enviar")]);
    again.close();
    await (await leftOutboxes("srv")).taken();
    expect((await otherWindow()).WINDOW).not.toBe(one.WINDOW);
  });

  it("an emptied queue is not brought back by IndexedDB's older copy, the window closed before that one goes", async () => {
    const other = await otherWindow();
    // As it is between the two: localStorage says that it is empty, IndexedDB still has what was sent.
    idb.data.set(`${other.WINDOW}:srv`, [batch("Ya enviada")]);
    localStorage.setItem(`boni-calendar-server-outbox:${other.WINDOW}:srv`, "[]");
    other.close();
    expect((await leftOutboxes("srv")).left).toEqual([]);
  });

  it("never leaves an older queue behind when localStorage refuses a write (full): IndexedDB's copy is read", async () => {
    void saveOutbox("srv", [batch("Ya enviada")]);
    settle();
    onDevice(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    void saveOutbox("srv", [batch("La última")]);
    settle();
    expect(await savedOutbox("srv")).toEqual([batch("La última")]);
  });
});
