// A store's files on disk, named by their sha256, in the store's own folder (docs/datos.md §4.8, DT-01 to DT-03), and the move of the blobs once kept inside SQLite out to it and back (§6.1, DT-05).
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { StoreError } from "./errors.ts";
import { historyWaits } from "./history.ts";

/** A file's name: its sha256 in lowercase hex. */
export const SHA256 = /^[0-9a-f]{64}$/;
/** The largest attachment kept whole (`putFile`, `getFile`); a bigger one is kept and read in parts. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/**
 * The largest file kept in parts (a file dropped on Boni's window; decided 2026-11-12: a cap of 1 GB), in decimal bytes
 * as the desktop's file manager shows them; and the size of each part, all that is ever in memory of it (A-24).
 */
export const MAX_UPLOAD_BYTES = 1_000_000_000;
export const FILE_PART_BYTES = 1024 * 1024;
/** How long a file no record cites is kept: Undo within it finds the file (DT-03). */
export const UNCITED_KEEP_MS = 30 * 86_400_000;
/** How old an upload's parts or a temporary file must be to be taken as cut off (a 1 GB file goes up in far less). */
const STALE_MS = 24 * 3600_000;
/** What one call of `step` moves, checks or empties at most before it gives the loop back (A-47). */
export const STEP_BYTES = 16 * 1024 * 1024;

/**
 * Where a store's files are in the move of §6.1, kept in the store itself (`file_store`):
 * - `blobs`: every file's bytes are inside SQLite (a store from before D1, or one taken back);
 * - `moving`: the copy of before is made; each file is written to disk and its hash compared (step 2);
 * - `checking`: a second pass reads each file from disk and compares hash and size with its row (step 3);
 * - `emptying`: the blobs are taken out of SQLite in batches (step 4);
 * - `compact`: emptied; the database is compacted at the next start, before serving (`compactStore`);
 * - `disk`: files are on disk only, as every store made after D1 is from its start (DT-01).
 */
export type FilesPhase = "blobs" | "moving" | "checking" | "emptying" | "compact" | "disk";
export const FILES_PHASES: readonly FilesPhase[] = [
  "blobs",
  "moving",
  "checking",
  "emptying",
  "compact",
  "disk",
];
/**
 * `disk`: files go to disk (the move runs and new ones are written there). `db`: the way back (DT-05): before the
 * blobs are emptied they are read from SQLite again and nothing moves; after, the reverse move puts them back in.
 */
export type FilesMode = "disk" | "db";

/** An attachment kept in the store (a `file` value is its sha256). */
export interface StoredFile {
  mime: string;
  size: number;
  data: Uint8Array;
}

/** A file being kept as it arrives, a part at a time (`fileWriter`). */
export interface FileWriter {
  /** Adds bytes; past the writer's cap it throws (`too-big`) and keeps nothing. */
  write(chunk: Uint8Array): void;
  /** The bytes so far. */
  readonly size: number;
  /**
   * Keeps it and gives its sha256 (the same bytes are kept once). With `expected`, only when its sha256 is that
   * one: otherwise nothing is kept and it throws (`invalid`), as an import restores a file under the hash it had.
   */
  finish(expected?: string): string;
  /** Drops what was written. */
  abort(): void;
}

/** How far the move is: counts of files (`files`) by where their bytes are. */
export interface FilesProgress {
  phase: FilesPhase;
  mode: FilesMode;
  files: number;
  bytes: number;
  /** Written to disk with their hash compared (step 2 or later). */
  onDisk: number;
  /** Read again from disk and found whole (step 3). */
  checked: number;
  /** Still with their bytes inside SQLite. */
  inside: number;
  /** Whose bytes in SQLite are not the ones their hash says, or whose disk copy is lost while they are not inside. */
  bad: string[];
}

/** What a sweep did (DT-03). */
export interface Swept {
  /** Files no record cites now (their 30 days run from the first sweep that saw them so). */
  uncited: number;
  /** Rows and files removed: uncited for 30 days. */
  removed: number;
  /** Files on disk with no row, older than 30 days (a write cut between the file and its row), removed. */
  orphans: number;
}

export interface FileStore {
  /** The folder: `<base>/files/ab/<sha256>`. */
  readonly dir: string;
  phase(): FilesPhase;
  readonly mode: FilesMode;
  put(data: Uint8Array, mime: string): string;
  get(sha256: string): StoredFile | null;
  info(sha256: string): { mime: string; size: number } | null;
  writer(mime: string, max?: number): FileWriter;
  chunks(sha256: string): Generator<Uint8Array>;
  /** Step 1 is done (the copy of before, made by the server): the move may start. */
  begin(): void;
  /** One batch of the phase the move is in (or of the reverse move, in mode `db`), up to `budget` bytes. */
  step(budget?: number): FilesProgress;
  status(): FilesProgress;
  /** One its writer replaced, that nobody can ask back: the next sweep removes it, if nothing cites it, without the 30 days. */
  letGo(sha256: string): void;
  /** Marks what no record cites and removes what has not been cited for 30 days (DT-03); only once on disk. */
  sweep(now: number): Swept;
  /**
   * No sweep removes a file until what this gives is called: a thread that copies or exports the store reads its files
   * after its records, and one gone in between would be missing from the copy (DT-36). The sweep comes back the next hour.
   */
  hold(): () => void;
  /** Whether a sweep would remove nothing now (`hold`). */
  held(): boolean;
  /** Hard links of the files on disk into another store's folder (a copy's: `copyTo`); a copy where links fail. */
  linkInto(dir: string): number;
  /** Removes the folder of a store with no file of its own (`:memory:`). */
  close(): void;
}

/** A store's files folder from its database's path: `users/7.db` keeps them in `users/7/files`. */
export function filesDirOf(dbPath: string): string {
  return dbPath.endsWith(".db") ? join(dbPath.slice(0, -3), "files") : `${dbPath}.files`;
}

/** Removes a store's copy whole: its database, its WAL and its files' folder (a dry run's copy, done with). */
export function removeStoreCopy(dbPath: string): void {
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) rmSync(f, { force: true });
  rmSync(
    dirname(filesDirOf(dbPath)) === dirname(dbPath)
      ? filesDirOf(dbPath)
      : dirname(filesDirOf(dbPath)),
    {
      recursive: true,
      force: true,
    },
  );
}

/** Durable: a renamed or new entry survives a crash only once its folder is synced. Some file systems refuse it. */
export function syncDir(path: string): void {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    // a file system without fsync for folders (some network mounts): the rename is still atomic
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function ensureDir(path: string): void {
  if (existsSync(path)) return;
  mkdirSync(path, { recursive: true, mode: 0o700 });
  syncDir(dirname(path));
}

function writeAll(fd: number, chunk: Uint8Array): void {
  let at = 0;
  while (at < chunk.byteLength) at += writeSync(fd, chunk, at, chunk.byteLength - at);
}

/** A file's bytes from disk a part at a time; a fresh buffer each, as a reader may keep one while it sends it. */
export function* diskChunks(path: string): Generator<Uint8Array> {
  const fd = openSync(path, "r");
  try {
    for (;;) {
      const buf = Buffer.allocUnsafe(FILE_PART_BYTES);
      const n = readSync(fd, buf, 0, FILE_PART_BYTES, null);
      if (n === 0) return;
      yield buf.subarray(0, n);
    }
  } finally {
    closeSync(fd);
  }
}

/** The sha256 and size of a file on disk, read a part at a time; null when it is missing. */
export function hashOnDisk(path: string): { sha256: string; size: number } | null {
  if (!existsSync(path)) return null;
  const h = createHash("sha256");
  let size = 0;
  for (const c of diskChunks(path)) {
    h.update(c);
    size += c.byteLength;
  }
  return { sha256: h.digest("hex"), size };
}

/**
 * A file written to a temporary in the folder's `tmp/`, hashed as it goes (DT-02): `seal` syncs and closes it,
 * `place` renames it to its hash's place and syncs the folder. Only then is its row written.
 */
class DiskWriter {
  readonly tmp: string;
  private fd: number | null;
  private readonly hash = createHash("sha256");
  size = 0;
  private readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    const tmpDir = join(dir, "tmp");
    ensureDir(tmpDir);
    this.tmp = join(tmpDir, randomUUID());
    this.fd = openSync(this.tmp, "wx", 0o600);
  }
  write(chunk: Uint8Array): void {
    if (this.fd === null) throw new StoreError("invalid", "upload closed");
    writeAll(this.fd, chunk);
    this.hash.update(chunk);
    this.size += chunk.byteLength;
  }
  seal(): string {
    if (this.fd === null) throw new StoreError("invalid", "upload closed");
    fsyncSync(this.fd);
    closeSync(this.fd);
    this.fd = null;
    return this.hash.digest("hex");
  }
  /**
   * Its bytes under `sha256`, renamed over a file already there (the rename is atomic: a reader keeps the file it
   * opened), so a copy damaged on disk is replaced by whole bytes (the check of step 3).
   */
  place(sha256: string): void {
    const at = pathIn(this.dir, sha256);
    ensureDir(dirname(at));
    try {
      renameSync(this.tmp, at);
    } catch (e) {
      // Its temporary went while it was written (a cleanup of another process): nothing is kept cut short.
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        throw new StoreError("invalid", "upload lost its file");
      throw e;
    }
    syncDir(dirname(at));
  }
  abort(): void {
    if (this.fd !== null) {
      closeSync(this.fd);
      this.fd = null;
    }
    rmSync(this.tmp, { force: true });
  }
}

const pathIn = (dir: string, sha256: string) => join(dir, sha256.slice(0, 2), sha256);

/** An upload's parts are kept under its start time, zero-padded so that an older one sorts first, and its id. */
const uploadId = (at: number, id: string) =>
  `up-${String(Math.max(0, at)).padStart(15, "0")}-${id}`;

/** The type of a file nobody knows the type of. */
const UNKNOWN = "application/octet-stream";
const MIME = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i;
export const SHA_IN_TEXT = /[0-9a-f]{64}/g;

interface Row {
  sha256: string;
  mime: string;
  size: number;
  parts: number;
  disk: number;
  inside: number;
}

/**
 * The files of the store open on `db` (its tables `files`, `file_parts` and `file_store`, migration 38), kept in
 * `dir` (`filesDirOf`), or in a temporary folder removed on close for a store in memory.
 */
export function openFiles(
  db: DatabaseSync,
  dir: string | null,
  o: { now: () => number; mode?: FilesMode; readOnly?: boolean },
): FileStore {
  const now = o.now;
  const mode: FilesMode = o.mode ?? "disk";
  const own = dir === null;
  const root = dir ?? mkdtempSync(join(tmpdir(), "boni-files-"));
  if (!o.readOnly) ensureDir(root);
  const at = (sha256: string) => pathIn(root, sha256);
  /** Who reads the files for long now (`hold`). */
  const holds = new Set<object>();

  const phaseQ = db.prepare("SELECT v FROM file_store WHERE k = 'phase'");
  const phase = (): FilesPhase => {
    const v = (phaseQ.get() as { v: string } | undefined)?.v;
    return FILES_PHASES.includes(v as FilesPhase) ? (v as FilesPhase) : "blobs";
  };
  const setPhase = (p: FilesPhase) =>
    db
      .prepare(
        "INSERT INTO file_store (k, v) VALUES ('phase', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v",
      )
      .run(p);
  // From the index (migration 38): the columns after a blob are reached only by walking its pages.
  const rowQ = db.prepare(
    "SELECT sha256, mime, size, parts, disk, inside FROM files INDEXED BY files_meta WHERE sha256 = ?",
  );
  const row = (sha256: string) => rowQ.get(sha256) as Row | undefined;
  /** Where new files go now: SQLite, disk or both (while the move or the reverse is under way). */
  const targets = (): { db: boolean; disk: boolean } => {
    const p = phase();
    if (mode === "db") return p === "blobs" ? { db: true, disk: false } : { db: true, disk: true };
    return p === "blobs" || p === "moving" || p === "checking"
      ? { db: true, disk: true }
      : { db: false, disk: true };
  };
  /** A new file's mark on disk: checked at once when only there, by the check pass while the blob is kept too. */
  const diskMark = (t: { db: boolean; disk: boolean }) => (!t.disk ? 0 : t.db ? 1 : 2);

  /** In one write transaction, or in the caller's (a store's batch): all or nothing with it. */
  const inTx = <T>(fn: () => T): T => {
    if (db.isTransaction) return fn();
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK"); // on a full disk SQLite has already gone back by itself
      throw e;
    }
  };

  function* dbChunks(sha256: string, r: Row): Generator<Uint8Array> {
    if (!r.parts) {
      const d = db.prepare("SELECT data FROM files WHERE sha256 = ?").get(sha256) as
        | { data: Uint8Array }
        | undefined;
      if (d?.data.byteLength) yield d.data;
      return;
    }
    const part = db.prepare("SELECT data FROM file_parts WHERE sha256 = ? AND n = ?");
    for (let n = 0; n < r.parts; n++) {
      const p = part.get(sha256, n) as { data: Uint8Array } | undefined;
      if (!p) return;
      yield p.data;
    }
  }
  /** Where a file's bytes are read from: disk once it is marked there (§6.1, step 2), SQLite otherwise. */
  const source = (r: Row): "disk" | "db" | null => {
    const there = r.disk >= 1 && existsSync(at(r.sha256));
    if (mode === "disk" && there) return "disk";
    if (r.inside) return "db";
    return existsSync(at(r.sha256)) ? "disk" : null;
  };
  function* chunks(sha256: string): Generator<Uint8Array> {
    if (!SHA256.test(sha256)) return;
    const r = row(sha256);
    if (!r) return;
    const from = source(r);
    if (from === "disk") yield* diskChunks(at(sha256));
    else if (from === "db") yield* dbChunks(sha256, r);
  }

  // What a stop left: upload parts and temporary files a day old (never a younger one: another connection, the CLI
  // while the server runs, may be mid-upload), and a sweep's removal cut before its commit (its file goes back).
  // A connection that only reads leaves it to the one that writes.
  if (!o.readOnly) {
    db.prepare("DELETE FROM file_parts WHERE sha256 LIKE 'up-%' AND sha256 < ?").run(
      uploadId(now() - STALE_MS, ""),
    );
    for (const sub of ["tmp", "trash"]) {
      const d = join(root, sub);
      if (!existsSync(d)) continue;
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (sub === "trash" && SHA256.test(name) && row(name) && !existsSync(at(name))) {
          ensureDir(dirname(at(name)));
          renameSync(p, at(name));
        } else if (sub === "trash" || statSync(p).mtimeMs < now() - STALE_MS)
          rmSync(p, { force: true });
      }
    }
  }

  /** Keeps a new file's row, or marks the one there as wanted again (its uncited clock stops: DT-03). */
  function keep(
    sha256: string,
    mime: string,
    size: number,
    t: { db: boolean; disk: boolean },
    blob: { data: Uint8Array } | { parts: number; from: string } | null,
  ): void {
    const was = row(sha256);
    if (was) {
      db.prepare(
        "UPDATE files SET unref = NULL, disk = CASE WHEN ? > 0 AND disk = 0 THEN ? ELSE disk END WHERE sha256 = ?",
      ).run(t.disk ? 1 : 0, diskMark(t) || 1, sha256);
      // First kept under a name that did not say what it is: now it is known (task 274).
      if (was.mime === UNKNOWN && mime.toLowerCase() !== UNKNOWN)
        db.prepare("UPDATE files SET mime = ? WHERE sha256 = ?").run(mime.toLowerCase(), sha256);
      if (blob && "from" in blob)
        db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(blob.from);
      return;
    }
    if (blob && "from" in blob)
      db.prepare("UPDATE file_parts SET sha256 = ? WHERE sha256 = ?").run(sha256, blob.from);
    db.prepare(
      "INSERT INTO files (sha256, mime, size, data, at, parts, disk, inside) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      sha256,
      mime.toLowerCase(),
      size,
      blob && "data" in blob ? blob.data : new Uint8Array(),
      now(),
      blob && "parts" in blob ? blob.parts : 0,
      diskMark(t),
      t.db ? 1 : 0,
    );
  }

  const files: FileStore = {
    dir: root,
    mode,
    phase,
    put(data, mime) {
      if (data.byteLength > MAX_FILE_BYTES) throw new StoreError("invalid", "file too large");
      if (!MIME.test(mime)) throw new StoreError("invalid", "bad type");
      const sha256 = createHash("sha256").update(data).digest("hex");
      const t = targets();
      const was = row(sha256);
      // The file first, its row after (DT-02): a stop between them leaves a file no row names, swept in time.
      if (t.disk && !(was && was.disk >= 1 && existsSync(at(sha256)))) {
        const w = new DiskWriter(root);
        try {
          w.write(data);
          w.seal();
          w.place(sha256);
        } catch (e) {
          w.abort();
          throw e;
        }
      }
      inTx(() => keep(sha256, mime, data.byteLength, t, t.db ? { data } : null));
      return sha256;
    },
    get(sha256) {
      if (!SHA256.test(sha256)) return null;
      const r = row(sha256);
      if (!r) return null;
      if (Number(r.size) > MAX_FILE_BYTES)
        throw new StoreError("invalid", "file too large: read its chunks");
      return {
        mime: r.mime,
        size: Number(r.size),
        data: new Uint8Array(Buffer.concat([...chunks(sha256)])),
      };
    },
    info(sha256) {
      if (!SHA256.test(sha256)) return null;
      const r = db.prepare("SELECT mime, size FROM files WHERE sha256 = ?").get(sha256) as
        | { mime: string; size: number }
        | undefined;
      return r ? { mime: r.mime, size: Number(r.size) } : null;
    },
    writer(mime, max = MAX_UPLOAD_BYTES) {
      if (!MIME.test(mime)) throw new StoreError("invalid", "bad type");
      const t = targets();
      const id = uploadId(now(), randomUUID());
      const disk = t.disk ? new DiskWriter(root) : null;
      const hash = disk ? null : createHash("sha256");
      const insertPart = db.prepare("INSERT INTO file_parts (sha256, n, data) VALUES (?, ?, ?)");
      // The part being filled, one buffer for the whole file: what arrives is copied in (the caller may reuse its
      // buffer once write returns), and SQLite copies a part when it is inserted, so it is filled again after.
      let pending: Uint8Array = new Uint8Array(0);
      let pendingBytes = 0;
      let parts = 0;
      let size = 0;
      let done = false;
      const drop = () => {
        done = true;
        pending = new Uint8Array(0);
        disk?.abort();
        if (t.db) db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(id);
      };
      const flush = () => {
        if (!pendingBytes) return;
        insertPart.run(id, parts++, pending.subarray(0, pendingBytes));
        pendingBytes = 0;
      };
      return {
        get size() {
          return size;
        },
        write(chunk) {
          if (done) throw new StoreError("invalid", "upload closed");
          if (size + chunk.byteLength > max) {
            drop();
            throw new StoreError("too-big", "file too large");
          }
          size += chunk.byteLength;
          if (disk) disk.write(chunk);
          else hash?.update(chunk);
          if (!t.db) return;
          let from = 0;
          while (from < chunk.byteLength) {
            const take = Math.min(FILE_PART_BYTES - pendingBytes, chunk.byteLength - from);
            if (!pending.byteLength) pending = new Uint8Array(Math.min(FILE_PART_BYTES, max));
            pending.set(chunk.subarray(from, from + take), pendingBytes);
            pendingBytes += take;
            from += take;
            if (pendingBytes === FILE_PART_BYTES) flush();
          }
        },
        finish(expected) {
          if (done) throw new StoreError("invalid", "upload closed");
          if (t.db) flush();
          done = true;
          let sha256: string;
          // Every part written must still be there: a file is never kept cut short under its hash.
          const whole = () =>
            !t.db ||
            (
              db.prepare("SELECT count(*) AS n FROM file_parts WHERE sha256 = ?").get(id) as {
                n: number;
              }
            ).n === parts;
          try {
            sha256 = disk ? disk.seal() : (hash as ReturnType<typeof createHash>).digest("hex");
            if (expected !== undefined && sha256 !== expected)
              throw new StoreError("invalid", "file damaged: not the bytes it was kept as");
            if (!whole()) throw new StoreError("invalid", "upload lost its parts");
            // The file in its place before its row (DT-02).
            disk?.place(sha256);
          } catch (e) {
            drop();
            throw e;
          }
          try {
            inTx(() => {
              if (!whole()) throw new StoreError("invalid", "upload lost its parts");
              keep(sha256, mime, size, t, t.db ? { parts, from: id } : null);
            });
          } catch (e) {
            if (t.db) db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(id);
            throw e;
          }
          return sha256;
        },
        abort() {
          if (!done) drop();
        },
      };
    },
    chunks,
    begin() {
      if (phase() === "blobs" && mode === "disk") setPhase("moving");
    },
    step(budget = STEP_BYTES) {
      const p = phase();
      if (mode === "db") {
        if (p === "emptying" || p === "compact" || p === "disk") reverse(budget);
        return files.status();
      }
      if (p === "moving") move(budget);
      else if (p === "checking") check(budget);
      else if (p === "emptying") empty(budget);
      return files.status();
    },
    status() {
      const c = db
        .prepare(
          `SELECT count(*) AS files, coalesce(sum(size), 0) AS bytes, coalesce(sum(disk >= 1), 0) AS onDisk,
             coalesce(sum(disk = 2), 0) AS checked, coalesce(sum(inside), 0) AS inside FROM files`,
        )
        .get() as Record<string, number>;
      const bad = (
        db.prepare("SELECT sha256 FROM files WHERE disk < 0 ORDER BY sha256").all() as {
          sha256: string;
        }[]
      ).map((r) => r.sha256);
      return {
        phase: phase(),
        mode,
        files: Number(c.files),
        bytes: Number(c.bytes),
        onDisk: Number(c.onDisk),
        checked: Number(c.checked),
        inside: Number(c.inside),
        bad,
      };
    },
    letGo(sha256) {
      db.prepare("UPDATE files SET unref = 0 WHERE sha256 = ?").run(sha256);
    },
    hold() {
      const one = {};
      holds.add(one);
      return () => void holds.delete(one);
    },
    held: () => holds.size > 0,
    sweep(t) {
      const out: Swept = { uncited: 0, removed: 0, orphans: 0 };
      if (phase() !== "disk" || holds.size) return out;
      // Every hash a record, a pending proposal or a setting names (a file field's value, an embed in a text): a
      // trashed record cites nothing, so Undo within the 30 days finds its file and after them does not (DT-03).
      const cited = new Set<string>();
      const scan = (text: unknown) => {
        if (typeof text === "string") for (const m of text.matchAll(SHA_IN_TEXT)) cited.add(m[0]);
      };
      for (const r of db
        .prepare("SELECT vals, body FROM entities WHERE deleted IS NULL")
        .iterate() as Iterable<{ vals: string; body: string | null }>) {
        scan(r.vals);
        scan(r.body);
      }
      for (const r of db
        .prepare("SELECT args FROM proposals WHERE status = 'pending'")
        .iterate() as Iterable<{ args: string }>)
        scan(r.args);
      for (const r of db.prepare("SELECT value FROM settings").iterate() as Iterable<{
        value: string;
      }>)
        scan(r.value);
      const rows = db.prepare("SELECT sha256, unref FROM files").all() as {
        sha256: string;
        unref: number | null;
      }[];
      const cutoff = t - UNCITED_KEEP_MS;
      const due: string[] = [];
      inTx(() => {
        for (const r of rows) {
          if (cited.has(r.sha256)) {
            if (r.unref !== null)
              db.prepare("UPDATE files SET unref = NULL WHERE sha256 = ?").run(r.sha256);
            continue;
          }
          out.uncited++;
          if (r.unref === null)
            db.prepare("UPDATE files SET unref = ? WHERE sha256 = ?").run(t, r.sha256);
          else if (r.unref <= cutoff) due.push(r.sha256);
        }
      });
      // One write transaction per file: its row goes only while still uncited (a put since stopped its clock), and
      // its file goes to `trash/` under the same lock, so a writer of the same bytes (another process) cannot put it
      // back in between; a stop before the commit gives the file back at the next open.
      const trash = join(root, "trash");
      for (const sha256 of due) {
        const gone = inTx(() => {
          const r = db
            .prepare("DELETE FROM files WHERE sha256 = ? AND unref IS NOT NULL AND unref <= ?")
            .run(sha256, cutoff);
          if (!r.changes) return false;
          db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(sha256);
          if (existsSync(at(sha256))) {
            ensureDir(trash);
            renameSync(at(sha256), join(trash, sha256));
          }
          return true;
        });
        if (gone) {
          rmSync(join(trash, sha256), { force: true });
          out.removed++;
        }
      }
      // Files no row names (a stop between a file and its row), once as old as an uncited one.
      for (const prefix of readdirSync(root)) {
        if (!/^[0-9a-f]{2}$/.test(prefix)) continue;
        for (const name of readdirSync(join(root, prefix))) {
          const p = join(root, prefix, name);
          if (!SHA256.test(name) || row(name)) continue;
          if (statSync(p).mtimeMs <= cutoff) {
            rmSync(p, { force: true });
            out.orphans++;
          }
        }
      }
      return out;
    },
    linkInto(to) {
      let n = 0;
      for (const r of db.prepare("SELECT sha256 FROM files WHERE disk >= 1").iterate() as Iterable<{
        sha256: string;
      }>) {
        const from = at(r.sha256);
        if (!existsSync(from)) continue;
        const dest = pathIn(to, r.sha256);
        if (existsSync(dest)) continue;
        ensureDir(dirname(dest));
        try {
          linkSync(from, dest);
        } catch {
          copyFileSync(from, dest);
        }
        n++;
      }
      return n;
    },
    close() {
      if (own) rmSync(root, { recursive: true, force: true });
    },
  };

  /** Rows of a batch, until `budget` bytes (at least one). */
  const batch = (sql: string, budget: number): Row[] => {
    const out: Row[] = [];
    let bytes = 0;
    for (const r of db.prepare(sql).iterate() as Iterable<Row>) {
      out.push(r);
      bytes += Number(r.size);
      if (bytes >= budget) break;
    }
    return out;
  };
  const COLS = "sha256, mime, size, parts, disk, inside";

  /** Step 2: each blob written to disk, its hash compared, and marked; a blob not its hash's is set apart. */
  function move(budget: number): void {
    const rows = batch(
      `SELECT ${COLS} FROM files WHERE inside = 1 AND disk = 0 ORDER BY sha256`,
      budget,
    );
    if (!rows.length) {
      const bad = db.prepare("SELECT 1 FROM files WHERE disk < 0 LIMIT 1").get();
      if (!bad) setPhase("checking");
      return;
    }
    for (const r of rows) {
      const w = new DiskWriter(root);
      let sha256: string;
      try {
        for (const c of dbChunks(r.sha256, r)) w.write(c);
        sha256 = w.seal();
      } catch (e) {
        w.abort();
        throw e;
      }
      if (sha256 !== r.sha256 || w.size !== Number(r.size)) {
        w.abort();
        db.prepare("UPDATE files SET disk = -1 WHERE sha256 = ?").run(r.sha256);
        continue;
      }
      w.place(r.sha256);
      db.prepare("UPDATE files SET disk = 1 WHERE sha256 = ? AND disk = 0").run(r.sha256);
    }
  }

  /** Step 3: each file read again from disk, hash and size against its row; one that fails is moved again. */
  function check(budget: number): void {
    const rows = batch(`SELECT ${COLS} FROM files WHERE disk = 1 ORDER BY sha256`, budget);
    if (!rows.length) {
      if (!db.prepare("SELECT 1 FROM files WHERE disk < 1 LIMIT 1").get()) setPhase("emptying");
      else setPhase("moving");
      return;
    }
    for (const r of rows) {
      const h = hashOnDisk(at(r.sha256));
      const ok = h && h.sha256 === r.sha256 && h.size === Number(r.size);
      db.prepare("UPDATE files SET disk = ? WHERE sha256 = ?").run(ok ? 2 : 0, r.sha256);
    }
  }

  /** Step 4: the checked blobs taken out of SQLite, a batch per transaction (the WAL stays small). */
  function empty(budget: number): void {
    const rows = batch(
      `SELECT ${COLS} FROM files WHERE inside = 1 ORDER BY sha256`,
      Math.max(budget, 64 * 1024 * 1024),
    );
    if (!rows.length) {
      setPhase("compact");
      return;
    }
    inTx(() => {
      for (const r of rows) {
        const there = existsSync(at(r.sha256)) && statSync(at(r.sha256)).size === Number(r.size);
        if (r.disk !== 2 || !there) {
          // Not checked, or its disk copy went: the blob stays and the move takes it again.
          db.prepare("UPDATE files SET disk = 0 WHERE sha256 = ?").run(r.sha256);
          setPhase("moving");
          continue;
        }
        db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(r.sha256);
        db.prepare("UPDATE files SET data = x'', parts = 0, inside = 0 WHERE sha256 = ?").run(
          r.sha256,
        );
      }
    });
  }

  /** The way back after step 4 (DT-05): each file read from disk into SQLite again, its hash compared. */
  function reverse(budget: number): void {
    const rows = batch(
      `SELECT ${COLS} FROM files WHERE inside = 0 AND disk >= 0 ORDER BY sha256`,
      budget,
    );
    if (!rows.length) {
      // All inside again: as before the move, so moving them out again starts from the first step, every file
      // written and checked anew (the copies left on disk are not trusted).
      if (!db.prepare("SELECT 1 FROM files WHERE inside = 0 LIMIT 1").get())
        inTx(() => {
          db.exec("UPDATE files SET disk = 0");
          setPhase("blobs");
        });
      return;
    }
    const insertPart = db.prepare("INSERT INTO file_parts (sha256, n, data) VALUES (?, ?, ?)");
    for (const r of rows) {
      if (!existsSync(at(r.sha256))) {
        db.prepare("UPDATE files SET disk = -1 WHERE sha256 = ?").run(r.sha256);
        continue;
      }
      // The parts and the mark in one transaction: a stop halfway leaves the file as it was, on disk only.
      try {
        inTx(() => {
          const h = createHash("sha256");
          let n = 0;
          let size = 0;
          db.prepare("DELETE FROM file_parts WHERE sha256 = ?").run(r.sha256);
          for (const c of diskChunks(at(r.sha256))) {
            h.update(c);
            size += c.byteLength;
            insertPart.run(r.sha256, n++, c);
          }
          if (h.digest("hex") !== r.sha256 || size !== Number(r.size))
            throw new StoreError("invalid", "damaged");
          db.prepare(
            "UPDATE files SET parts = ?, inside = 1, data = x'', disk = 2 WHERE sha256 = ?",
          ).run(n, r.sha256);
        });
      } catch (e) {
        if (!(e instanceof StoreError)) throw e;
        db.prepare("UPDATE files SET disk = -1 WHERE sha256 = ?").run(r.sha256);
      }
    }
  }

  return files;
}

/**
 * The compaction of §6.1, step 4, at a start before the store is opened: when its files were emptied out
 * (`compact`), the database is copied whole without the space they left (`VACUUM INTO`, which keeps every row's
 * rowid and so the order of A-48) and the copy takes its place. Needs free disk for the copy, not twice the store
 * as an in-place `VACUUM` would (its whole new database goes through the WAL). Null when nothing was due.
 */
export function compactStore(path: string): { before: number; after: number; ms: number } | null {
  if (!existsSync(path)) return null;
  const t0 = performance.now();
  const db = new DatabaseSync(path);
  const tmp = `${path}.compact`;
  let before = 0;
  try {
    db.exec("PRAGMA busy_timeout = 15000");
    const has = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'file_store'")
      .get();
    const phase = has
      ? (
          db.prepare("SELECT v FROM file_store WHERE k = 'phase'").get() as
            | { v: string }
            | undefined
        )?.v
      : undefined;
    // Its files or its history (§6.2) were emptied out of it.
    if (phase !== "compact" && !historyWaits(db)) return null;
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    before = statSync(path).size;
    const pages = (sql: string) => Number(Object.values(db.prepare(sql).get() ?? {})[0] ?? 0);
    const used =
      (pages("PRAGMA page_count") - pages("PRAGMA freelist_count")) * pages("PRAGMA page_size");
    const free = freeBytes(dirname(path));
    if (free < used * 1.2)
      throw new Error(
        `${(free / 1e6).toFixed(1)} MB free, the compacted copy needs ${((used * 1.2) / 1e6).toFixed(1)} MB`,
      );
    rmSync(tmp, { force: true });
    db.prepare("VACUUM INTO ?").run(tmp);
  } finally {
    db.close();
  }
  const copy = new DatabaseSync(tmp);
  try {
    const ok = (copy.prepare("PRAGMA quick_check").get() as { quick_check: string }).quick_check;
    if (ok !== "ok") throw new Error(`compaction: the copy does not check (${ok})`);
    copy.exec("UPDATE file_store SET v = 'disk' WHERE k = 'phase' AND v = 'compact'");
    if (historyWaits(copy)) copy.exec("UPDATE history_store SET v = 'facts' WHERE k = 'phase'");
  } catch (e) {
    copy.close();
    rmSync(tmp, { force: true });
    throw e;
  }
  copy.close();
  const fd = openSync(tmp, "r+");
  fsyncSync(fd);
  closeSync(fd);
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
  renameSync(tmp, path);
  syncDir(dirname(path));
  return { before, after: statSync(path).size, ms: Math.round(performance.now() - t0) };
}

/** Free bytes on the file system that holds `path` (the copy of §6.1, step 1, needs twice the store). */
export function freeBytes(path: string): number {
  const s = statfsSync(path);
  return Number(s.bavail) * Number(s.bsize);
}
