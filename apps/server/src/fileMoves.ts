// The move of each account's files out of its store onto disk while the server runs (docs/datos.md §6.1, DT-05), its way back, the compaction at a start, and the daily sweep of files no record cites (DT-03).
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  compactStore,
  type FilesPhase,
  type FilesProgress,
  freeBytes,
  openFile,
  removeStoreCopy,
  sealFile,
  type UserStore,
} from "@boni/store";

const DAY = 86_400_000;
/** How long the copy made before the move is kept (decided 2026-12-01: 30 days), apart from the daily ones. */
export const BEFORE_KEEP_DAYS = 30;
const MB = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

export interface FileMoves {
  /** Where the accounts' stores live (`users/<id>.db`). */
  usersDir: string;
  /** Where the copy of before goes (the daily copies' folder). */
  backupsDir: string;
  accounts: () => number[];
  /** The account's open store (the server's own connection). */
  store: (account: number) => UserStore;
  /** The account's data key: the copy of before is sealed with it, as the daily ones. */
  keyOf: (account: number) => Buffer;
  log: (line: string) => void;
  now?: () => number;
  /** Bytes a step moves, checks or empties before it gives the loop back (A-47); the store's own by default. */
  budget?: number;
  /** Free bytes where the copy goes (a test's disk); the file system's by default. */
  free?: (dir: string) => number;
}

/** What a database holds, counted to tell that a copy of it is whole. */
function counts(path: string): string {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const ok = (db.prepare("PRAGMA quick_check").get() as { quick_check: string }).quick_check;
    if (ok !== "ok") throw new Error(`the copy does not check: ${ok}`);
    const n = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
    return [
      `${n("SELECT count(*) AS n FROM entities")} records`,
      `${n("SELECT count(*) AS n FROM ops")} operations`,
      `${n("SELECT count(*) AS n FROM files")} files`,
      `${n("SELECT coalesce(sum(size), 0) AS n FROM files")} file bytes`,
    ].join(", ");
  } finally {
    db.close();
  }
}

/**
 * Step 1 of §6.1: with free disk for twice the store, a whole copy of it (`VACUUM INTO`), opened and counted, sealed
 * with the account's key under a name the daily rotation does not touch (`user-<id>-before-d1-<day>.db.sealed`), and
 * opened again from the sealed file and counted the same. Gives its path, or null when the disk is short.
 */
export function copyBefore(o: FileMoves, account: number, now = Date.now()): string | null {
  const db = join(o.usersDir, `${account}.db`);
  const wal = `${db}-wal`;
  const size = statSync(db).size + (existsSync(wal) ? statSync(wal).size : 0);
  mkdirSync(o.backupsDir, { recursive: true });
  const free = (o.free ?? freeBytes)(o.backupsDir);
  if (free < 2 * size) {
    o.log(
      `files ${account}: not moved yet: ${MB(free)} free, the copy before needs ${MB(2 * size)}`,
    );
    return null;
  }
  const day = new Date(now).toISOString().slice(0, 10);
  const sealed = join(o.backupsDir, `user-${account}-before-d1-${day}.db.sealed`);
  const plain = join(o.backupsDir, `user-${account}-before-d1.tmp.db`);
  const check = join(o.backupsDir, `user-${account}-before-d1.check.db`);
  for (const f of [plain, check, `${sealed}.partial`]) rmSync(f, { force: true });
  // The copy holds the loop (a few seconds a gigabyte): said before it starts, so a server that does not answer right
  // after its start line is explained by its log (task 166). The size is the files', from stat.
  o.log(
    `files ${account}: copying the store before the move (${MB(size)}); the server answers when it ends`,
  );
  try {
    o.store(account).copyTo(plain);
    const was = counts(plain);
    sealFile(o.keyOf(account), plain, `${sealed}.partial`, "boni-backup");
    renameSync(`${sealed}.partial`, sealed);
    // At most two copies on disk at once (the free disk asked for): the plain one goes before the check's.
    removeStoreCopy(plain);
    openFile(o.keyOf(account), sealed, check, "boni-backup");
    const is = counts(check);
    if (is !== was) throw new Error(`the sealed copy does not count the same: ${is} / ${was}`);
    o.log(`files ${account}: copy before the move ${sealed} (${MB(statSync(sealed).size)}; ${is})`);
    return sealed;
  } finally {
    removeStoreCopy(plain);
    rmSync(check, { force: true });
  }
}

/** The copies of before older than 30 days go (their day is in their name). */
export function pruneBefore(dir: string, now = Date.now()): string[] {
  if (!existsSync(dir)) return [];
  const gone: string[] = [];
  for (const n of readdirSync(dir)) {
    const m = /^user-\d+-before-d1-(\d{4}-\d{2}-\d{2})\.db\.sealed$/.exec(n);
    if (!m || Date.parse(`${m[1]}T00:00:00Z`) > now - BEFORE_KEEP_DAYS * DAY) continue;
    rmSync(join(dir, n), { force: true });
    gone.push(n);
  }
  return gone;
}

/**
 * The compaction of step 4 at a start, before any store is opened (main.ts): each store whose files were emptied is
 * copied without the space they left. Logs what each took.
 */
export function compactStores(usersDir: string, accounts: number[], log: (l: string) => void) {
  for (const a of accounts) {
    const path = join(usersDir, `${a}.db`);
    // A compaction that fails (a full disk, a copy that does not check) leaves the store as it was, served with its
    // files on disk and the emptied space still inside; it is tried again at the next start.
    try {
      const done = compactStore(path);
      if (done)
        log(
          `files ${a}: compacted ${MB(done.before)} -> ${MB(done.after)} in ${(done.ms / 1000).toFixed(1)} s`,
        );
    } catch (e) {
      log(
        `files ${a}: not compacted (${e instanceof Error ? e.message : e}); served as it is, tried again at the next start`,
      );
    }
  }
}

const say = (p: FilesProgress) =>
  `${p.files} files (${MB(p.bytes)}): ${p.onDisk} on disk, ${p.checked} checked, ${p.inside} inside the database`;

/**
 * One account's files moved as far as they go now, a step at a time with the loop given back between steps, so the
 * server keeps answering (A-47): the copy before, then the move, the check and the emptying; or, in mode `db`, the
 * way back. Each phase it reaches is logged with the time it took.
 */
export async function moveFiles(
  o: FileMoves,
  account: number,
  stopped: () => boolean = () => false,
): Promise<FilesPhase> {
  const store = o.store(account);
  const files = store.files;
  if (files.mode === "disk" && files.phase() === "blobs") {
    if (!copyBefore(o, account, (o.now ?? Date.now)())) return "blobs";
    files.begin();
    o.log(`files ${account}: moving; ${say(files.status())}`);
  }
  let phase = files.phase();
  let t0 = performance.now();
  let badSaid = "";
  const moving = () =>
    files.mode === "disk"
      ? phase === "moving" || phase === "checking" || phase === "emptying"
      : phase === "emptying" || phase === "compact" || phase === "disk";
  while (moving() && !stopped()) {
    const before = files.status();
    const p = files.step(o.budget);
    if (p.bad.length && p.bad.join() !== badSaid) {
      badSaid = p.bad.join();
      o.log(
        `files ${account}: ${p.bad.length} damaged (their bytes are not their hash's), left inside: ${p.bad.slice(0, 5).join(", ")}`,
      );
    }
    if (p.phase !== phase) {
      o.log(
        `files ${account}: ${phase} done in ${((performance.now() - t0) / 1000).toFixed(1)} s; now ${p.phase}; ${say(p)}`,
      );
      phase = p.phase;
      t0 = performance.now();
    } else if (
      p.onDisk === before.onDisk &&
      p.checked === before.checked &&
      p.inside === before.inside
    )
      break; // nothing moves (damaged files only): a person looks at them
    await new Promise((r) => setImmediate(r));
  }
  if (phase === "compact" && files.mode === "disk")
    o.log(`files ${account}: emptied; the database is compacted at the next start`);
  return phase;
}

/**
 * The moves now and every hour, and each store's sweep once a day; returns the function that stops them. Nothing
 * runs twice at once: a pass still going when the next is due lets it go.
 */
export function startFileMoves(o: FileMoves): () => void {
  let stopped = false;
  let running = false;
  const swept = new Map<number, number>();
  const now = o.now ?? Date.now;
  const run = async () => {
    if (running || stopped) return;
    running = true;
    try {
      for (const a of o.accounts()) {
        if (stopped) break;
        if (!existsSync(join(o.usersDir, `${a}.db`))) continue;
        const phase = await moveFiles(o, a, () => stopped);
        if (phase !== "disk" || stopped) continue;
        const t = now();
        if ((swept.get(a) ?? 0) > t - DAY) continue;
        swept.set(a, t);
        const s = o.store(a).files.sweep(t);
        if (s.uncited || s.removed || s.orphans)
          o.log(
            `files ${a}: swept: ${s.uncited} not cited, ${s.removed} removed after 30 days, ${s.orphans} without a record removed`,
          );
      }
      for (const n of pruneBefore(o.backupsDir, now())) o.log(`files: copy before removed ${n}`);
    } catch (e) {
      o.log(`files: move stopped: ${e instanceof Error ? e.message : e}`);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => void run(), 0);
  const timer = setInterval(() => void run(), 3_600_000);
  timer.unref?.();
  first.unref?.();
  return () => {
    stopped = true;
    clearTimeout(first);
    clearInterval(timer);
  };
}
