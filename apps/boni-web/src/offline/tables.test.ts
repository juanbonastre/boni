/**
 * The copy's tables over an IndexedDB whose files are taken away while it is asked (docs/datos.md DT-44): Chromium ends
 * what was on its way with no answer (seen in Electron), and only says that the connection closed, or nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceTables, filesAway, TABLES } from "./tables.ts";

/** An IndexedDB that answers what the test says: each opening, and nothing inside a transaction. */
const openings: { onsuccess?(): void; result?: unknown }[] = [];
const connection = () => ({
  objectStoreNames: { contains: () => true },
  close: vi.fn(),
  onclose: null as (() => void) | null,
  transaction: vi.fn(() => ({
    objectStore: () => ({ clear: () => ({}) }),
    abort: () => undefined,
  })),
});
const answer = async (db: ReturnType<typeof connection>) => {
  await vi.waitFor(() => expect(openings).toHaveLength(1));
  const r = openings.shift();
  if (r) r.result = db;
  r?.onsuccess?.();
  await vi.waitFor(() => expect(db.transaction).toHaveBeenCalled());
};
/** The browser's locks, as every window of the app shares them: served in order, `shared` ones together. */
function locks() {
  const line: { shared: boolean; go(): void }[] = [];
  let held: { shared: boolean; n: number } = { shared: true, n: 0 };
  const next = () => {
    const [first] = line;
    if (!first || (held.n && !(held.shared && first.shared))) return;
    line.shift();
    held = { shared: first.shared, n: held.n + 1 };
    first.go();
    next();
  };
  const request = async (
    _name: string,
    how: { mode?: string; signal?: AbortSignal },
    fn: () => Promise<unknown>,
  ) => {
    await new Promise<void>((go, no) => {
      const mine = { shared: how.mode === "shared", go };
      how.signal?.addEventListener("abort", () => {
        const at = line.indexOf(mine);
        if (at >= 0) line.splice(at, 1);
        no(new DOMException("late", "AbortError"));
      });
      line.push(mine);
      next();
    });
    try {
      return await fn();
    } finally {
      held.n--;
      next();
    }
  };
  return { request };
}
beforeEach(() => {
  openings.length = 0;
  vi.stubGlobal("navigator", { locks: locks() });
  vi.stubGlobal("indexedDB", {
    open: () => {
      const r = {};
      openings.push(r);
      return r;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const empty = (t: ReturnType<typeof deviceTables>) =>
  t.write(async (tx) => {
    for (const x of TABLES) tx.empty(x);
  });

describe("D-104 · the copy's files taken away while it is asked", () => {
  it("DT-44 · what was on its way fails as its connection closes, and the next use opens another", async () => {
    const tables = deviceTables(() => "ejemplo");
    const [one, two] = [connection(), connection()];
    const waits = empty(tables);
    await answer(one);
    one.onclose?.();
    await expect(waits).rejects.toThrow("the copy was closed");
    const again = empty(tables);
    await answer(two);
    two.onclose?.();
    await expect(again).rejects.toThrow();
    expect(one.transaction).toHaveBeenCalledTimes(1);
  });

  it("DT-44 · an opening that is never answered fails after a while, and the next use tries again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const tables = deviceTables(() => "ejemplo");
    const waits = expect(empty(tables)).rejects.toThrow("does not answer");
    await vi.advanceTimersByTimeAsync(10_000);
    await waits;
    vi.useRealTimers();
    openings.length = 0;
    const db = connection();
    const again = empty(tables);
    await answer(db);
    db.onclose?.();
    await expect(again).rejects.toThrow("the copy was closed");
  });

  it("DT-44 · it is not opened while its files are being taken away, nor are they while it is opening", async () => {
    const tables = deviceTables(() => "ejemplo");
    let away = () => {};
    const gone = filesAway(() => new Promise<void>((ok) => (away = ok)));
    const waits = empty(tables);
    await new Promise((ok) => setTimeout(ok, 30));
    expect(openings).toHaveLength(0);
    away();
    await gone;
    await vi.waitFor(() => expect(openings).toHaveLength(1));
    const second = vi.fn(async () => undefined);
    const later = filesAway(second);
    await new Promise((ok) => setTimeout(ok, 30));
    expect(second).not.toHaveBeenCalled();
    const db = connection();
    await answer(db);
    await later;
    expect(second).toHaveBeenCalledTimes(1);
    db.onclose?.();
    await expect(waits).rejects.toThrow("the copy was closed");
  });

  it("DT-44 · an opening that is never answered does not keep its files there", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const waits = expect(empty(deviceTables(() => "ejemplo"))).rejects.toThrow("does not answer");
    await vi.waitFor(() => expect(openings).toHaveLength(1));
    const wipe = vi.fn(async () => undefined);
    const gone = filesAway(wipe);
    await vi.advanceTimersByTimeAsync(2_000);
    await gone;
    expect(wipe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await waits;
  });
});
