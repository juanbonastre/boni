/**
 * The copy's tables over an IndexedDB whose files are taken away while it is asked (docs/datos.md DT-44): Chromium ends
 * what was on its way with no answer (seen in Electron), and only says that the connection closed, or nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceTables, TABLES } from "./tables.ts";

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
beforeEach(() => {
  openings.length = 0;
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
});
