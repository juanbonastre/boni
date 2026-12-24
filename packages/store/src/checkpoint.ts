/**
 * Checkpoints of the WAL from a thread of their own (task 43). With SQLite's automatic checkpoint, the commit that
 * crosses a thousand pages pays it, and on the NAS's disk that is a second: a mail kept, a step of a run, an action of
 * the audit held the server that long (2026-11-04). The server opens its stores with the automatic checkpoint off
 * (`autoCheckpoint: false`) and this worker does two things apart, neither of which holds the server's thread:
 *
 * - Every few seconds it **syncs** each WAL written since the last time, so that what was saved is on the disk by then: a
 *   power cut loses at most those seconds.
 * - Only a WAL that has grown to `CHECKPOINT_FRAMES` is **checkpointed**, passively (it waits for no one). Once a
 *   checkpoint has moved everything, the next commit starts the WAL over, and SQLite makes that commit wait for the disk
 *   (it syncs the new header; without that, a power cut could mix the old frames with the new and break the database).
 *   Checkpointed every few seconds, the first save after each one paid it: most of a second on the NAS's disk (task 174).
 */
import { statSync } from "node:fs";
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

/**
 * Starts the worker: every `everyMs` it syncs the WAL of each database `paths()` names, if it was written, and checkpoints
 * the ones that hold `minFrames` or more. `log` gets a line for each checkpoint and for each failure.
 */
export function startCheckpoints(o: {
  paths: () => string[];
  everyMs?: number;
  minFrames?: number;
  log?: (line: string) => void;
  /** Told of the milliseconds each database took to be written to the disk (the sync, and the checkpoint if any). */
  onDone?: (ms: number) => void;
}): { stop: () => Promise<void> } {
  const log = o.log ?? (() => {});
  let worker: Worker | null = null;
  try {
    worker = new Worker(CHECKPOINTER, {
      eval: true,
      workerData: { minFrames: o.minFrames ?? CHECKPOINT_FRAMES },
      resourceLimits: { maxOldGenerationSizeMb: 32 },
    });
  } catch (e) {
    log(`wal checkpoint: no worker (${String(e)})`);
    return { stop: async () => {} };
  }
  const w = worker;
  w.on("message", (m: { ms: number; checkpoint: Checkpointed | null } | { failed: string }) => {
    if ("failed" in m) return log(`wal checkpoint failed: ${m.failed}`);
    o.onDone?.(m.ms);
    const c = m.checkpoint;
    if (c)
      log(
        `wal checkpoint: ${basename(c.path)} ${c.moved} of ${c.frames} frames (${(c.bytes / 1e6).toFixed(1)} MB) in ${c.ms} ms`,
      );
  });
  w.on("error", (e) => log(`wal checkpoint failed: ${String(e)}`));
  const tick = () => {
    try {
      w.postMessage(o.paths());
    } catch {
      // the worker is gone: nothing to tell
    }
  };
  const timer = setInterval(tick, o.everyMs ?? 15_000);
  timer.unref();
  return {
    stop: async () => {
      clearInterval(timer);
      await w.terminate();
    },
  };
}

/**
 * The worker's thread, plain JavaScript run as it is. The WAL is synced through a descriptor of its own: closing one takes
 * away SQLite's locks only on the database file and its index, which are never opened here.
 */
const CHECKPOINTER = `
const { workerData, parentPort } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
const { closeSync, fsyncSync, openSync, statSync } = require("node:fs");
const { minFrames } = workerData;
const dbs = new Map();
/** Each WAL's last write that is known to be on the disk. */
const synced = new Map();
const sync = (path, wal) => {
  if (synced.get(path) === wal.mtimeMs) return false;
  // A write in the same instant as the last one seen would not show: then it is synced again the next time.
  const settled = Date.now() - wal.mtimeMs > 100;
  const fd = openSync(path + "-wal", "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
  if (settled) synced.set(path, wal.mtimeMs);
  return true;
};
const checkpoint = (path, bytes) => {
  // A file this small cannot hold that many frames (a page each, and its header).
  if (bytes < minFrames * 512) return null;
  let db = dbs.get(path);
  if (!db) {
    db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout = 5000");
    dbs.set(path, db);
  }
  // NOOP only counts. The file's size says nothing: SQLite starts it over without making it smaller.
  const held = db.prepare("PRAGMA wal_checkpoint(NOOP)").get();
  if (held.log < minFrames || held.checkpointed >= held.log) return null;
  const t0 = performance.now();
  const r = db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
  return { path, frames: Number(r.log), moved: Number(r.checkpointed), ms: Math.round(performance.now() - t0), bytes };
};
parentPort.on("message", (paths) => {
  for (const path of paths) {
    try {
      const wal = statSync(path + "-wal", { throwIfNoEntry: false });
      if (!wal) continue;
      const t0 = performance.now();
      const wrote = sync(path, wal);
      const done = checkpoint(path, wal.size);
      if (wrote || done) parentPort.postMessage({ ms: Math.round(performance.now() - t0), checkpoint: done });
    } catch (e) {
      parentPort.postMessage({ failed: path + ": " + String(e && e.message ? e.message : e) });
    }
  }
});
`;
