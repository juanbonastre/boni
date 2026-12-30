/**
 * What the server's stores need of the disk, away from the server's thread (tasks 43 and 174). With SQLite's automatic
 * checkpoint, the commit that crosses a thousand pages pays it, and on the NAS's disk that is a second: a mail kept, a step
 * of a run, an action of the audit held the server that long (2026-11-04). The server opens its stores with the automatic
 * checkpoint off (`autoCheckpoint: false`), and every few seconds two things are done here, neither waiting for the other:
 *
 * - Each WAL written since the last time is **synced**, so that what was saved is on the disk by then: a power cut loses
 *   at most those seconds. Node's own threads do it, so a long checkpoint on a slow disk does not put it off.
 * - A worker **checkpoints**, passively (it waits for no one), only a WAL that has grown to `CHECKPOINT_FRAMES`. Once a
 *   checkpoint has moved everything, the next commit starts the WAL over, and SQLite makes that commit wait for the disk
 *   (it syncs the new header; without that, a power cut could mix the old frames with the new and break the database).
 *   Checkpointed every few seconds, the first save after each one paid it: most of a second on the NAS's disk (task 174).
 *
 * A sync that failed is not enough to try again: Linux forgets what it could not write, and the next sync answers well
 * without it. A power cut would then lose all that came after the hole, or break the database if what the hole hid had been
 * checkpointed. So the worker first writes the WAL again, the same bytes, and syncs that. And with little room on the disk
 * a WAL is checkpointed at each look: one that cannot grow would refuse every save, although starting it over needs no room.
 */
import { statSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { basename } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

export interface Checkpointed {
  path: string;
  /** Frames the WAL held, and how many of them went into the database now. */
  frames: number;
  moved: number;
  ms: number;
  bytes: number;
}

/** The WAL file's size, 0 when there is none (a store in memory, or never written). */
export function walBytes(path: string): number {
  try {
    return statSync(`${path}-wal`).size;
  } catch {
    return 0;
  }
}

/** One passive checkpoint of `path` through its own connection (what the worker does; here for tests and tools). */
export function checkpointOnce(path: string, db = new DatabaseSync(path)): Checkpointed {
  const t0 = performance.now();
  const bytes = walBytes(path);
  const r = db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get() as {
    busy: number;
    log: number;
    checkpointed: number;
  };
  return {
    path,
    frames: Number(r.log),
    moved: Number(r.checkpointed),
    ms: Math.round(performance.now() - t0),
    bytes,
  };
}

/**
 * A WAL is checkpointed once it holds this many frames (16 MB): about 130 saves of a record, of which one then waits for
 * the disk. No more, so that SQLite finds a page in the first block of the WAL's index (4,062 frames).
 */
export const CHECKPOINT_FRAMES = 4000;

/** With less room than this left on the disk, what the WAL holds is checkpointed at each look. */
const MIN_FREE = 256 * 1024 * 1024;

/**
 * Every `everyMs`, syncs the WAL of each database `paths()` names, if it was written, and has the worker checkpoint the
 * ones that hold `minFrames` or more. `log` gets a line for each checkpoint and for each failure.
 */
export function startCheckpoints(o: {
  paths: () => string[];
  everyMs?: number;
  minFrames?: number;
  minFree?: number;
  log?: (line: string) => void;
  /** Told of the milliseconds of each sync and of each checkpoint. */
  onDone?: (ms: number, what: "sync" | "checkpoint") => void;
}): { stop: () => Promise<void> } {
  const log = o.log ?? (() => {});
  let worker: Worker | null = null;
  try {
    worker = new Worker(CHECKPOINTER, {
      eval: true,
      workerData: {
        minFrames: o.minFrames ?? CHECKPOINT_FRAMES,
        minFree: o.minFree ?? MIN_FREE,
      },
      resourceLimits: { maxOldGenerationSizeMb: 32 },
    });
  } catch (e) {
    log(`wal checkpoint: no worker (${String(e)})`);
    return { stop: async () => {} };
  }
  const w = worker;
  w.on("message", (c: Checkpointed | { failed: string } | { again: string }) => {
    if ("failed" in c) return log(`wal checkpoint failed: ${c.failed}`);
    if ("again" in c) return log(`wal written again: ${basename(c.again)}`);
    o.onDone?.(c.ms, "checkpoint");
    log(
      `wal checkpoint: ${basename(c.path)} ${c.moved} of ${c.frames} frames (${(c.bytes / 1e6).toFixed(1)} MB) in ${c.ms} ms`,
    );
  });
  w.on("error", (e) => log(`wal checkpoint failed: ${String(e)}`));
  const ask = (paths: string[], torn: boolean) => {
    try {
      w.postMessage({ paths, torn });
    } catch {
      // the worker is gone: nothing to tell
    }
  };
  let paths: string[] = [];
  /** Each WAL's last write that is known to be on the disk. */
  const synced = new Map<string, number>();
  // Through a descriptor of its own: closing one takes away SQLite's locks only on the database file and its index, which
  // are never opened here.
  const sync = async (path: string) => {
    const now = Date.now();
    const wal = await stat(`${path}-wal`).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    if (!wal || synced.get(path) === wal.mtimeMs) return;
    const t0 = performance.now();
    const file = await open(`${path}-wal`, "r");
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    // A write in the same instant as the last one seen would not show: then it is synced again the next time.
    if (now - wal.mtimeMs > 100) synced.set(path, wal.mtimeMs);
    o.onDone?.(Math.round(performance.now() - t0), "sync");
  };
  let syncing = false;
  let round = Promise.resolve();
  let again = false;
  const syncAll = async () => {
    syncing = true;
    do {
      again = false;
      for (const path of paths) {
        try {
          await sync(path);
        } catch (e) {
          log(`wal sync failed: ${path}: ${e instanceof Error ? e.message : e}`);
          ask([path], true);
        }
      }
    } while (again);
    syncing = false;
  };
  const tick = () => {
    paths = o.paths();
    // One round at a time: on a disk that hangs they would take all of Node's threads.
    if (syncing) again = true;
    else round = syncAll();
    ask(paths, false);
  };
  const timer = setInterval(tick, o.everyMs ?? 15_000);
  timer.unref();
  return {
    stop: async () => {
      clearInterval(timer);
      again = false;
      await w.terminate();
      await round;
    },
  };
}

/** The worker's thread, plain JavaScript run as it is: a connection per database, a passive checkpoint when it is due. */
const CHECKPOINTER = `
const { workerData, parentPort } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
const { closeSync, fsyncSync, openSync, readSync, statSync, statfsSync, writeSync } = require("node:fs");
const { dirname } = require("node:path");
const { minFrames, minFree } = workerData;
const dbs = new Map();
/** The WALs a sync failed on, until they are written again. */
const torn = new Set();
const open = (path) => {
  let db = dbs.get(path);
  if (!db) {
    db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout = 5000");
    dbs.set(path, db);
  }
  return db;
};
/** Writes the WAL's own bytes over themselves, with the write lock so that nobody adds to it meanwhile, and syncs it. */
const mend = (path) => {
  const db = open(path);
  const fd = openSync(path + "-wal", "r+");
  try {
    const b = Buffer.alloc(1 << 20);
    db.exec("BEGIN IMMEDIATE");
    try {
      for (let at = 0, n; (n = readSync(fd, b, 0, b.length, at)) > 0; at += n)
        for (let w = 0; w < n; ) w += writeSync(fd, b, w, n - w, at + w);
    } finally { db.exec("ROLLBACK"); }
    fsyncSync(fd);
  } finally { closeSync(fd); }
  torn.delete(path);
  parentPort.postMessage({ again: path });
};
const little = (path) => { const s = statfsSync(dirname(path)); return s.bavail * s.bsize < minFree; };
const checkpoint = (path) => {
  const bytes = statSync(path + "-wal", { throwIfNoEntry: false })?.size ?? 0;
  if (!bytes) return torn.delete(path), null;
  if (torn.has(path)) mend(path);
  const low = little(path);
  // A file this small cannot hold that many frames (a page each, and its header).
  if (!low && bytes < minFrames * 512) return null;
  const db = open(path);
  // NOOP only counts. The file's size says nothing: SQLite starts it over without making it smaller.
  const held = db.prepare("PRAGMA wal_checkpoint(NOOP)").get();
  if ((!low && held.log < minFrames) || held.checkpointed >= held.log) return null;
  const t0 = performance.now();
  const r = db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
  return { path, frames: Number(r.log), moved: Number(r.checkpointed), ms: Math.round(performance.now() - t0), bytes };
};
parentPort.on("message", (m) => {
  for (const path of m.paths) {
    try {
      if (m.torn) torn.add(path);
      const done = checkpoint(path);
      if (done) parentPort.postMessage(done);
    } catch (e) {
      // SQLite syncs the WAL too, and may be the one that is told (SQLITE_IOERR).
      if ((e?.errcode & 255) === 10) torn.add(path);
      parentPort.postMessage({ failed: path + ": " + String(e && e.message ? e.message : e) });
    }
  }
});
`;
