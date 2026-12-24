import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { wrappedKeysIn } from "@boni/identity";
import { pruneBackupFiles, type UserStore, wrappedKeyProvider } from "@boni/store";
import type { Db } from "./db.ts";
import { beforeCopies } from "./fileMoves.ts";
import { timed } from "./perf.ts";

/**
 * Copies of the server's database (phase 6; system.db since the single account): accounts, devices,
 * sessions, the accounts' settings and their encrypted calendars. The file names stay as they were. One a day
 * into `dir` (a consistent copy even while the server writes: SQLite's `VACUUM INTO`), keeping the last `keep`.
 * Each account's data is in its own store, copied by `backupStoresNow`.
 * The key that decrypts the secrets (secret.key) is not copied: keep it apart from these copies.
 */
export function backupNow(db: Db, dir: string, keep: number, now = new Date()): string | null {
  mkdirSync(dir, { recursive: true });
  const day = now.toISOString().slice(0, 10);
  const file = join(dir, `boni-calendar-${day}.db`);
  if (existsSync(file)) return null;
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  const copies = readdirSync(dir)
    .filter((n) => /^boni-calendar-\d{4}-\d{2}-\d{2}\.db$/.test(n))
    .sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - keep))) rmSync(join(dir, old));
  return file;
}

/** The oldest copies past `keep` go, each with its list of files; gives the ones kept. */
const prune = (dir: string, prefix: string, keep: number): string[] => {
  const pattern = new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.db\\.sealed$`);
  const copies = readdirSync(dir)
    .filter((n) => pattern.test(n))
    .sort();
  const cut = Math.max(0, copies.length - keep);
  for (const old of copies.slice(0, cut)) {
    rmSync(join(dir, old));
    rmSync(join(dir, `${old}.files`), { force: true });
  }
  return copies.slice(cut).map((n) => join(dir, n));
};

export interface StoreBackups {
  /** Where the accounts' stores live (`users/<id>.db`). */
  usersDir: string;
  accounts: () => number[];
  /** The account's open store (the server's own connection). */
  store: (account: number) => UserStore;
  /** secret.key: it opens each account's data key, kept wrapped in system.db. */
  master: Buffer;
}

/**
 * Copies of each account's store (its entities, labels, log and the agent's journal), one a day, encrypted with
 * the account's own data key (AES-256-GCM, `restoreBackup` / `cli.ts restore` open them). Names:
 * user-<id>-<day>.db.sealed (the mirror-<id>-… copies of the retired Markdown mirror are no longer made). Its files on
 * disk go sealed into user-<id>-files/, each once: a copy adds only those the folder lacks, lists the ones it needs in
 * user-<id>-<day>.db.sealed.files, and a file no kept copy lists, these or those made before a move (`fileMoves.ts`), goes with the last that did (DT-04).
 */
export function backupStoresNow(
  db: Db,
  dir: string,
  keep: number,
  o: StoreBackups,
  now = new Date(),
): string[] {
  mkdirSync(dir, { recursive: true });
  const day = now.toISOString().slice(0, 10);
  const keys = wrappedKeyProvider(o.master, wrappedKeysIn(db));
  const made: string[] = [];
  for (const a of o.accounts()) {
    if (!existsSync(join(o.usersDir, `${a}.db`))) continue;
    const key = keys.dataKey(String(a));
    const file = join(dir, `user-${a}-${day}.db.sealed`);
    const files = join(dir, `user-${a}-files`);
    if (!existsSync(file)) {
      const f = timed("the daily copy", 1000, () => o.store(a).backupTo(file, key, files));
      made.push(
        `${file} (files: ${f.files}, ${f.added} new${f.missing ? `, ${f.missing} missing` : ""})`,
      );
    }
    pruneBackupFiles(files, [...prune(dir, `user-${a}`, keep), ...beforeCopies(dir, a)]);
  }
  return made;
}

/** How long a copy that failed waits to be tried again: over the hour after which it is told (health.ts). */
const AGAIN_MS = 65 * 60_000;

/** Why a copy failed, as a fixed code. */
export const backupCode = (e: unknown): string => {
  const x = e as { code?: unknown; errcode?: unknown } | null;
  // Node's, and SQLite's SQLITE_FULL.
  return x?.code === "ENOSPC" || x?.code === "EDQUOT" || x?.errcode === 13 ? "disk-full" : "failed";
};

/**
 * A copy now (if today's is missing) and then every few hours, sooner after one that failed; returns the function
 * that stops it. `onEnd`: how each went, null or a code (task 208).
 */
export function startBackups(
  db: Db,
  dir: string,
  keep: number,
  stores?: StoreBackups,
  onEnd: (code: string | null) => void = () => {},
): () => void {
  let again: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(again);
    let code: string | null = null;
    try {
      const made = backupNow(db, dir, keep);
      if (made) console.log(`backup ${made}`);
      if (stores)
        for (const f of backupStoresNow(db, dir, keep, stores)) console.log(`backup ${f}`);
    } catch (e) {
      console.warn("backup failed", e instanceof Error ? e.message : e);
      code = backupCode(e);
      again = setTimeout(run, AGAIN_MS);
      again.unref?.();
    }
    try {
      onEnd(code);
    } catch (e) {
      console.warn("backup not told", e instanceof Error ? e.message : e);
    }
  };
  run();
  const timer = setInterval(run, 6 * 3_600_000);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    clearTimeout(again);
  };
}
