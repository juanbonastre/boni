import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label } from "@boni/entities";
import { clock } from "@boni/pace";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkpointOnce, startCheckpoints, walBytes } from "./checkpoint.ts";
import { openUserStore, type UserStore } from "./store.ts";

const own = label("user", "personal", [{ kind: "user-edit", id: "portatil" }]);
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function filled(opts: Parameters<typeof openUserStore>[1]): { store: UserStore; path: string } {
  const dir = mkdtempSync(join(tmpdir(), "boni-wal-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "user.db");
  const store = openUserStore(path, opts);
  cleanups.push(() => store.close());
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_nota",
        key: "nota",
        name: "Notas",
        fields: [{ id: "f_t", key: "titulo", name: "Título", type: "text", label: own }],
        titleField: "f_t",
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  // Thousands of pages into the WAL (the notes and their operations' log): more than the automatic
  // checkpoint's thousand, in a few commits so a slow runner takes no longer than it must.
  const text = "x".repeat(4000);
  for (let b = 0; b < 3; b++)
    store.batch(() => {
      for (let i = 0; i < 400; i++)
        store.create(
          "t_nota",
          { f_t: { value: `${b}-${i} ${text}`, label: own } },
          { actor: "user" },
        );
    });
  return { store, path };
}

/** The frames a WAL holds and how many are in the database already, from a connection of our own. */
const frames = (path: string) => {
  const db = new DatabaseSync(path);
  try {
    // A passive checkpoint from here would move them itself: ask with no work (PRAGMA wal_checkpoint moves too),
    // so read the counts as the next checkpoint reports them after moving nothing new.
    const r = checkpointOnce(path, db);
    return { frames: r.frames, moved: r.moved };
  } finally {
    db.close();
  }
};

describe("checkpoints of the WAL from a thread of their own (task 43)", () => {
  it("with the automatic checkpoint off the WAL grows past a thousand pages; one passive checkpoint moves it all", {
    timeout: 30_000,
  }, () => {
    const { path } = filled({ autoCheckpoint: false });
    expect(walBytes(path)).toBeGreaterThan(1000 * 4096);
    // Nothing moved yet: the database file holds little more than the schema, the WAL everything else.
    const before = statSync(path).size;
    expect(before).toBeLessThan(1_000_000);
    const first = checkpointOnce(path);
    expect(first.frames).toBeGreaterThan(1000);
    expect(first.moved).toBe(first.frames);
    expect(first.bytes).toBe(walBytes(path));
    expect(statSync(path).size).toBeGreaterThan(before + 1000 * 4096);
    // Nothing left to move; the WAL file stays (SQLite reuses it from its start).
    expect(checkpointOnce(path).moved).toBe(first.frames);
  });

  it("with it on (the default), SQLite keeps the WAL under its thousand pages by itself", {
    timeout: 30_000,
  }, () => {
    const { path } = filled({});
    // The commits themselves moved the pages into the database: no checkpoint of ours was needed.
    expect(statSync(path).size).toBeGreaterThan(1000 * 4096);
  });

  it("says a slow commit with the WAL's size; the worker checkpoints the databases it is told of and says what took long", {
    timeout: 40_000,
  }, async () => {
    const slow: [number, number][] = [];
    const { path } = filled({
      autoCheckpoint: false,
      onSlowCommit: (ms, bytes) => slow.push([ms, bytes]),
      slowCommitMs: -1, // every commit, for the test
    });
    expect(slow.length).toBeGreaterThanOrEqual(3);
    expect(slow.at(-1)?.[1]).toBe(walBytes(path));
    const lines: string[] = [];
    const cp = startCheckpoints({
      paths: () => [path, join(path, "..", "none.db")],
      everyMs: 30,
      minFrames: 1,
      log: (l) => lines.push(l),
    });
    cleanups.push(() => cp.stop());
    const until = async (ok: () => boolean, ms = 15_000) => {
      const t0 = clock();
      while (!ok()) {
        if (clock() - t0 > ms) return false;
        await new Promise((r) => setTimeout(r, 50));
      }
      return true;
    };
    // Said in the log, as the worker's own line (a database that is not there is not).
    expect(
      await until(() => lines.some((l) => /^wal checkpoint: user\.db \d+ of \d+ frames/.test(l))),
    ).toBe(true);
    // Moved by the worker: our own passive checkpoint then finds every frame already in the database (-1 while
    // the worker holds the checkpoint lock that very moment: asked again).
    expect(
      await until(() => {
        const f = frames(path);
        return f.frames > 1000 && f.moved === f.frames;
      }),
    ).toBe(true);
    expect(lines.some((l) => /failed/.test(l))).toBe(false);
    await cp.stop();
  });

  it("A-60 · the WAL starts over only once it holds its frames, not after each look: a save does not wait for the disk (task 174)", {
    timeout: 40_000,
  }, async () => {
    const { store, path } = filled({ autoCheckpoint: false });
    checkpointOnce(path); // the WAL of `filled` is over the limit: from here it starts over with the next save
    const save = (i: number) => store.setSetting("look", String(i));
    save(0);
    // The two salts of the WAL's header change when it starts over; the commit that does it syncs the header.
    const salts = () => readFileSync(`${path}-wal`).subarray(16, 24).toString("hex");
    const first = salts();
    const done: number[] = [];
    const lines: string[] = [];
    const minFrames = 200;
    const cp = startCheckpoints({
      paths: () => [path],
      everyMs: 20,
      minFrames,
      onDone: (ms) => done.push(ms),
      log: (l) => lines.push(l),
    });
    cleanups.push(() => cp.stop());
    const until = async (ok: () => boolean) => {
      const t0 = clock();
      while (!ok() && clock() - t0 < 15_000) await new Promise((r) => setTimeout(r, 20));
      return ok();
    };
    // Five saves, each on the disk before the next: a look that checkpointed would start the WAL over with each.
    for (let i = 1; i <= 5; i++) {
      const n = done.length;
      save(i);
      expect(await until(() => done.length > n)).toBe(true);
    }
    expect(salts()).toBe(first);
    expect(lines).toEqual([]);
    // Nothing written: once the last save is surely on the disk, the looks leave the disk alone.
    const quiet = async () => {
      const n = done.length;
      await new Promise((r) => setTimeout(r, 300));
      return done.length === n;
    };
    let rests = false;
    for (let i = 0; i < 20 && !rests; i++) rests = await quiet();
    expect(rests).toBe(true);
    // Its frames reached: checkpointed whole, and the next save starts it over.
    for (let i = 0; i < 2 * minFrames; i++) save(i);
    expect(await until(() => lines.some((l) => /^wal checkpoint: user\.db /.test(l)))).toBe(true);
    await cp.stop();
    checkpointOnce(path); // whatever a save left while the worker was at it
    save(-1);
    expect(salts()).not.toBe(first);
    expect(store.setting("look")).toBe("-1");
  });

  it("A-60 · each WAL written is synced, and a sync that fails is said and tried again (task 174)", {
    timeout: 30_000,
  }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-wal-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    // A device refuses to be synced: the refusal is the proof that the worker asked for it.
    symlinkSync("/dev/null", join(dir, "user.db-wal"));
    const lines: string[] = [];
    const done: number[] = [];
    const cp = startCheckpoints({
      paths: () => [join(dir, "user.db")],
      everyMs: 20,
      onDone: (ms) => done.push(ms),
      log: (l) => lines.push(l),
    });
    cleanups.push(() => cp.stop());
    const t0 = clock();
    while (lines.length < 2 && clock() - t0 < 15_000) await new Promise((r) => setTimeout(r, 20));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) expect(l).toMatch(/^wal sync failed: .*fsync/);
    expect(done).toEqual([]);
  });

  it("A-60 · after a sync that failed the WAL is written again, the same, and synced: the next sync alone would answer well without it (task 174)", {
    timeout: 30_000,
  }, async () => {
    const { store, path } = filled({ autoCheckpoint: false });
    checkpointOnce(path);
    store.setSetting("look", "0"); // the WAL starts over: far from its frames
    const file = await open(`${path}-wal`, "r");
    const sync = vi.spyOn(Object.getPrototypeOf(file) as typeof file, "sync");
    await file.close();
    cleanups.push(() => sync.mockRestore());
    sync.mockRejectedValueOnce(new Error("EIO: i/o error, fsync"));
    const wal = readFileSync(`${path}-wal`);
    const written = statSync(`${path}-wal`).mtimeMs;
    const lines: string[] = [];
    const cp = startCheckpoints({ paths: () => [path], everyMs: 20, log: (l) => lines.push(l) });
    cleanups.push(() => cp.stop());
    const t0 = clock();
    const looks = async (n: number) => {
      while (sync.mock.calls.length < n && clock() - t0 < 15_000)
        await new Promise((r) => setTimeout(r, 20));
    };
    while (lines.length < 2 && clock() - t0 < 15_000) await new Promise((r) => setTimeout(r, 20));
    expect(lines[0]).toMatch(/^wal sync failed: .*EIO/);
    expect(lines[1]).toBe("wal written again: user.db");
    expect(statSync(`${path}-wal`).mtimeMs).toBeGreaterThan(written);
    expect(readFileSync(`${path}-wal`).equals(wal)).toBe(true);
    // Once is enough, and saves go on into the same WAL.
    store.setSetting("look", "1");
    await looks(sync.mock.calls.length + 2);
    expect(lines).toHaveLength(2);
    expect(readFileSync(`${path}-wal`).subarray(16, 24)).toEqual(wal.subarray(16, 24));
    expect(store.setting("look")).toBe("1");
  });

  it("A-60 · a look with no store open does not stop the next ones (task 174)", async () => {
    const { store, path } = filled({ autoCheckpoint: false });
    checkpointOnce(path);
    store.setSetting("look", "0"); // far from its frames: only a sync can be told
    let looks = 0;
    let synced = 0;
    const cp = startCheckpoints({
      paths: () => (looks++ ? [path] : []),
      everyMs: 20,
      onDone: () => synced++,
    });
    cleanups.push(() => cp.stop());
    const t0 = clock();
    while (!synced && clock() - t0 < 4000) await new Promise((r) => setTimeout(r, 20));
    expect(synced).toBeGreaterThan(0);
  });

  it("A-60 · with little room on the disk the WAL is checkpointed at each look, so it starts over instead of growing until saves are refused (task 174)", {
    timeout: 30_000,
  }, async () => {
    const { store, path } = filled({ autoCheckpoint: false });
    checkpointOnce(path);
    store.setSetting("look", "0");
    const lines: string[] = [];
    const cp = startCheckpoints({
      paths: () => [path],
      everyMs: 20,
      minFree: Number.MAX_SAFE_INTEGER,
      log: (l) => lines.push(l),
    });
    cleanups.push(() => cp.stop());
    const t0 = clock();
    for (let i = 1; i <= 3; i++) {
      while (lines.length < i && clock() - t0 < 15_000) await new Promise((r) => setTimeout(r, 20));
      store.setSetting("look", String(i));
    }
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const l of lines) expect(l).toMatch(/^wal checkpoint: user\.db /);
  });

  it("A-60 · a checkpoint that takes long does not put off the syncs (task 174)", {
    timeout: 30_000,
  }, async () => {
    const { path } = filled({ autoCheckpoint: false });
    // A database held by another connection keeps the worker waiting for it: five seconds.
    const held = join(path, "..", "held.db");
    const other = new DatabaseSync(held);
    other.exec("PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; CREATE TABLE t (x)");
    const said: string[] = [];
    const cp = startCheckpoints({
      paths: () => [held, path],
      everyMs: 20,
      minFrames: 1,
      onDone: () => said.push("synced"),
      log: (l) => said.push(l),
    });
    cleanups.push(() => cp.stop());
    const t0 = clock();
    while (said.length < 2 && clock() - t0 < 15_000) await new Promise((r) => setTimeout(r, 20));
    other.close();
    expect(said.slice(0, 2)).toEqual(["synced", "synced"]);
  });
});
