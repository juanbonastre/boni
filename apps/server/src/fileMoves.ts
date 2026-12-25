// The moves of each account's store while the server runs (docs/datos.md §6): its files out onto disk (§6.1, DT-05) and their way back, its history to facts (§6.2, DT-13), the copy before each, the compaction at a start, the daily sweep of files no record cites (DT-03), and its records indexed again for «Buscar» when what it finds changes (D-93).
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import {
  beforePath,
  compactStore,
  type FilesPhase,
  type FilesProgress,
  freeBytes,
  type HistoryPhase,
  type HistoryProgress,
  openFile,
  type UserStore,
} from "@boni/store";

const DAY = 86_400_000;
/** How long the copy made before the move is kept (decided 2026-12-01: 30 days), apart from the daily ones. */
export const BEFORE_KEEP_DAYS = 30;
/** How long a history is kept in both forms before the old one goes (decided 2026-12-24: seven days). */
const KEEP_BOTH_DAYS = 7;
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
  /** The hours when nobody waits: the copy before the emptying holds the loop. Any hour by default, or two days late. */
  quiet?: (now: number) => boolean;
  /** Free bytes where the copy goes (a test's disk); the file system's by default. */
  free?: (dir: string) => number;
}

/** What a database holds, counted to tell that a copy of it is whole (`check`: its pages looked at too). */
function counts(path: string, check = false): string {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const ok = check
      ? (db.prepare("PRAGMA quick_check").get() as { quick_check: string }).quick_check
      : "ok";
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
 * What a sealed copy holds, opened; it throws when it does not open, or when more of the files it lists are not beside
 * it than those the store itself had lost.
 */
function opened(o: FileMoves, account: number, sealed: string, lost = 0): string {
  // Beside the store, not among the copies, which leave the machine (A-58).
  const check = beforePath(join(o.usersDir, `${account}.db`));
  rmSync(check, { force: true });
  try {
    openFile(o.keyOf(account), sealed, check, "boni-backup");
    const is = counts(check, true);
    const lacks = readFileSync(`${sealed}.files`, "utf8")
      .split("\n")
      .filter((n) => n && !existsSync(join(filesOf(o, account), n))).length;
    if (lacks > lost) throw new Error(`${lacks} files of the copy are not beside it`);
    return is;
  } finally {
    rmSync(check, { force: true });
  }
}
/** Where the copies' files are sealed, the daily ones' and these (DT-04). */
const filesOf = (o: FileMoves, account: number) => join(o.backupsDir, `user-${account}-files`);

/** Which move a copy is made before: its name in the copy's and what the log calls it. */
const MOVES = { d1: "files", d2: "history" } as const;

/**
 * Step 1 of §6.1 and §6.2: with free disk for twice the store, a whole copy of it as the daily ones (`backupTo`: sealed
 * with the account's key, its files on disk sealed beside it and listed in `<copy>.files`, DT-04), under a name the daily
 * rotation does not touch (`user-<id>-before-<move>-<day>.db.sealed`), opened again and counted the same as the store.
 * Gives its path, or null when the disk is short or another copy is being made.
 */
export function copyBefore(
  o: FileMoves,
  account: number,
  now = Date.now(),
  move: keyof typeof MOVES = "d1",
): string | null {
  const what = MOVES[move];
  // The day's copy is made by another thread (DT-36), through the same temporary files: one at a time.
  if (o.store(account).files.held()) {
    o.log(
      `${what} ${account}: not moved yet: a copy or an export is being made; tried again later`,
    );
    return null;
  }
  const db = join(o.usersDir, `${account}.db`);
  const wal = `${db}-wal`;
  const size = statSync(db).size + (existsSync(wal) ? statSync(wal).size : 0);
  mkdirSync(o.backupsDir, { recursive: true });
  // What a stop cut in two left, of today or of another day: nothing else would take it away, and an earlier server
  // left the one it was checking here, not sealed.
  const cut = new RegExp(`^user-${account}-before(-.*\\.partial(\\..*)?|\\.check\\.db.*)$`);
  for (const n of readdirSync(o.backupsDir))
    if (cut.test(n)) rmSync(join(o.backupsDir, n), { force: true });
  const free = (o.free ?? freeBytes)(o.backupsDir);
  if (free < 2 * size) {
    o.log(
      `${what} ${account}: not moved yet: ${MB(free)} free, the copy before needs ${MB(2 * size)}`,
    );
    return null;
  }
  const day = new Date(now).toISOString().slice(0, 10);
  const sealed = join(o.backupsDir, `user-${account}-before-${move}-${day}.db.sealed`);
  const partial = `${sealed}.partial`;
  // The copy holds the loop (a few seconds a gigabyte): said before it starts, so a server that does not answer right
  // after its start line is explained by its log (task 166). The size is the files', from stat.
  o.log(
    `${what} ${account}: copying the store before the move (${MB(size)}); the server answers when it ends`,
  );
  try {
    const { missing } = o.store(account).backupTo(partial, o.keyOf(account), filesOf(o, account));
    const was = counts(db);
    const is = opened(o, account, partial, missing);
    if (is !== was) throw new Error(`the sealed copy does not count the same: ${is} / ${was}`);
    // On the disk before anything is taken to be copied; its list first, so no copy is there without it.
    for (const f of [`${partial}.files`, partial]) {
      const fd = openSync(f, "r+");
      fsyncSync(fd);
      closeSync(fd);
    }
    renameSync(`${partial}.files`, `${sealed}.files`);
    renameSync(partial, sealed);
    const ages = agesOf(o.backupsDir);
    ages.kept[basename(sealed)] = 0;
    keepAges(o.backupsDir, ages);
    o.log(
      `${what} ${account}: copy before the move ${sealed} (${MB(statSync(sealed).size)}; ${is}${missing ? `; ${missing} files were missing already` : ""})`,
    );
    return sealed;
  } finally {
    for (const f of [partial, `${partial}.files`]) rmSync(f, { force: true });
  }
}

const BEFORE = /^user-(\d+)-before-(d\d)-(\d{4}-\d{2}-\d{2})\.db\.sealed$/;
/** An account's copies made before a move, oldest first. */
export const beforeCopies = (dir: string, account: number, move?: keyof typeof MOVES): string[] =>
  readdirSync(dir)
    .filter((n) => {
      const m = BEFORE.exec(n);
      return m?.[1] === String(account) && (!move || m[2] === move);
    })
    .sort()
    .map((n) => join(dir, n));

/** Whether the last copy before the emptying is there and opens, at this moment: without it nothing is emptied. */
function copyHolds(o: FileMoves, account: number): boolean {
  const last = existsSync(o.backupsDir) ? beforeCopies(o.backupsDir, account, "d2").at(-1) : null;
  if (!last) {
    o.log(`history ${account}: the copy before the emptying is not there`);
    return false;
  }
  try {
    opened(o, account, last);
    return true;
  } catch (e) {
    o.log(`history ${account}: ${last} does not open: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

/** How long each copy of before has been kept, in ms, and when that was last looked at. */
interface Ages {
  looked: number | null;
  kept: Record<string, number>;
}
const AGES = "before-copies.json";
function agesOf(dir: string): Ages {
  try {
    const a = JSON.parse(readFileSync(join(dir, AGES), "utf8")) as Partial<Ages> | null;
    return { looked: Number.isFinite(a?.looked) ? Number(a?.looked) : null, kept: { ...a?.kept } };
  } catch {
    return { looked: null, kept: {} };
  }
}
function keepAges(dir: string, ages: Ages): void {
  writeFileSync(join(dir, `${AGES}.partial`), JSON.stringify(ages), { flush: true });
  renameSync(join(dir, `${AGES}.partial`), join(dir, AGES));
}

/**
 * The copies of before kept for 30 days go, each with its list. Their time is what went by between looks, a day at most
 * each (as the history's seven, `keptBoth`): a clock that is wrong, or is put right, never removes the only way back.
 * One from before this was counted starts with the age its name says, and a day left at least.
 */
export function pruneBefore(dir: string, now = Date.now()): string[] {
  if (!existsSync(dir)) return [];
  const copies = readdirSync(dir).flatMap((n) => {
    const day = BEFORE.exec(n)?.[3];
    return day ? [{ n, day }] : [];
  });
  const was = agesOf(dir);
  if (!copies.length && !Object.keys(was.kept).length) return [];
  const went = was.looked === null ? 0 : Math.min(Math.max(now - was.looked, 0), DAY);
  const kept: Record<string, number> = {};
  const gone: string[] = [];
  for (const { n, day } of copies) {
    const named = Math.max(now - Date.parse(`${day}T00:00:00Z`), 0);
    const known = Number.isFinite(was.kept[n]) ? was.kept[n] : undefined;
    const age = known === undefined ? Math.min(named, (BEFORE_KEEP_DAYS - 1) * DAY) : known + went;
    if (age < BEFORE_KEEP_DAYS * DAY) {
      kept[n] = age;
      continue;
    }
    for (const f of [n, `${n}.files`]) rmSync(join(dir, f), { force: true });
    gone.push(n);
  }
  keepAges(dir, { looked: now, kept });
  return gone;
}

/**
 * The compaction at a start, before any store is opened (main.ts; §6.1 step 4, §6.2 step 5): each store whose files or
 * whose old history were emptied is copied without the space they left. Logs what each took.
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
          `store ${a}: compacted ${MB(done.before)} -> ${MB(done.after)} in ${(done.ms / 1000).toFixed(1)} s`,
        );
    } catch (e) {
      log(
        `store ${a}: not compacted (${e instanceof Error ? e.message : e}); served as it is, tried again at the next start`,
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

const sayHistory = (p: HistoryProgress) =>
  `${p.last} changes: ${p.converted} are facts, ${p.emptied} emptied; ${p.found} records completed with what was found`;

/**
 * One account's history moved to facts as far as it goes now (§6.2, DT-13), with the loop given back between steps
 * (A-47): the copy before, the conversion and the check; and, once both forms have been kept their seven days, one more
 * copy and the emptying of the old one (decided 2026-12-01, and again 2026-12-24 before building it). What does not
 * agree stops it with nothing lost: it is said, and looked at again at the next start (`again`), or at the next hour while
 * it only compares, since a record written meanwhile may be all it lacked.
 */
export async function moveHistory(
  o: FileMoves,
  account: number,
  stopped: () => boolean = () => false,
  again = false,
): Promise<HistoryPhase> {
  const { history } = o.store(account);
  const now = (o.now ?? Date.now)();
  let phase = history.phase();
  let copied = false;
  if (history.mode !== "facts") return phase;
  if (phase === "ops") {
    if (!copyBefore(o, account, now, "d2")) return phase;
    history.begin();
  } else if (
    history.keptBoth(now, DAY) >= (KEEP_BOTH_DAYS + ((o.quiet?.(now) ?? true) ? 0 : 2)) * DAY &&
    history.phase() === "both"
  ) {
    if (!copyBefore(o, account, now, "d2")) return phase;
    copied = true;
    history.beginEmptying();
  } else if ((again || phase === "checking") && history.status().stopped) history.begin();
  const moving = () => phase === "converting" || phase === "checking" || phase === "emptying";
  phase = history.phase();
  let p = history.status();
  if (!moving() || p.stopped) return phase;
  // Each time it goes on, not only when it was made: a copy lost or damaged since is made again, or nothing is emptied.
  if (phase === "emptying" && !copied && !copyHolds(o, account))
    if (!copyBefore(o, account, now, "d2")) return phase;
  o.log(`history ${account}: ${phase}; ${sayHistory(p)}`);
  let t0 = performance.now();
  while (moving() && !p.stopped && !stopped()) {
    p = history.step();
    if (p.phase !== phase) {
      o.log(
        `history ${account}: ${phase} done in ${((performance.now() - t0) / 1000).toFixed(1)} s; now ${p.phase}; ${sayHistory(p)}`,
      );
      phase = p.phase;
      t0 = performance.now();
    }
    await new Promise((r) => setImmediate(r));
  }
  if (p.stopped)
    o.log(
      `history ${account}: stopped while ${phase}, nothing is lost: ${p.bad.length} do not agree: ${p.bad.slice(0, 5).join("; ")}`,
    );
  if (phase === "compact")
    o.log(`history ${account}: emptied; the database is compacted at the next start`);
  return phase;
}

/**
 * One account's records indexed again for «Buscar», those whose entry is of before a change of what it finds (D-93), by a
 * thread of its own (indexWorker.ts): the server answers meanwhile, and what is not done yet is found as before. Stopped
 * halfway, the next start goes on where it was.
 */
export async function indexAgain(
  o: Pick<FileMoves, "usersDir" | "store" | "log">,
  account: number,
  stopped: () => boolean = () => false,
  threads: Set<Worker> = new Set(),
): Promise<void> {
  const n = o.store(account).toIndexAgain();
  if (!n) return;
  const t0 = performance.now();
  const worker = new Worker(new URL("./indexWorker.ts", import.meta.url), {
    workerData: { path: join(o.usersDir, `${account}.db`) },
  });
  threads.add(worker);
  try {
    await new Promise<void>((ok, no) => {
      worker.once("error", no);
      worker.once("exit", () => ok());
    });
  } finally {
    threads.delete(worker);
  }
  if (stopped()) return; // the stores close
  o.log(
    `search ${account}: ${n - o.store(account).toIndexAgain()} of ${n} records indexed again in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  );
}

/**
 * The moves now and every hour, and each store's sweep once a day; returns the function that stops them. Nothing
 * runs twice at once: a pass still going when the next is due lets it go.
 */
export function startFileMoves(o: FileMoves): () => void {
  let stopped = false;
  let running = false;
  const swept = new Map<number, number>();
  /** The accounts this start already looked at. */
  const seen = new Set<number>();
  const threads = new Set<Worker>();
  const now = o.now ?? Date.now;
  const run = async () => {
    if (running || stopped) return;
    running = true;
    try {
      for (const a of o.accounts()) {
        if (stopped) break;
        if (!existsSync(join(o.usersDir, `${a}.db`))) continue;
        const phase = await moveFiles(o, a, () => stopped);
        // One account's history never stops the others' moves, nor its own sweep.
        if (!stopped)
          await moveHistory(o, a, () => stopped, !seen.has(a)).catch((e) =>
            o.log(`history ${a}: move stopped: ${e instanceof Error ? e.message : e}`),
          );
        seen.add(a);
        if (!stopped)
          await indexAgain(o, a, () => stopped, threads).catch((e) =>
            o.log(`search ${a}: stopped, to go on later: ${e instanceof Error ? e.message : e}`),
          );
        if (phase !== "disk" || stopped) continue;
        const t = now();
        // A copy or an export being read keeps the files it still has to read: swept the next hour.
        if ((swept.get(a) ?? 0) > t - DAY || o.store(a).files.held()) continue;
        swept.set(a, t);
        const s = o.store(a).files.sweep(t);
        if (s.uncited || s.removed || s.orphans)
          o.log(
            `files ${a}: swept: ${s.uncited} not cited, ${s.removed} removed after 30 days, ${s.orphans} without a record removed`,
          );
      }
      for (const n of pruneBefore(o.backupsDir, now())) o.log(`copy before a move removed ${n}`);
    } catch (e) {
      o.log(`moves stopped: ${e instanceof Error ? e.message : e}`);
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
    for (const w of threads) void w.terminate();
    clearTimeout(first);
    clearInterval(timer);
  };
}
