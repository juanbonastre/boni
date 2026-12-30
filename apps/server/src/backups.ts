import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { MS_DAY } from "@boni/calendar";
import { wrappedKeysIn } from "@boni/identity";
import {
  type BackupCheck,
  type BackupFiles,
  beforePath,
  checkBackup,
  checkingPath,
  copyingPath,
  hashOnDisk,
  noRoom,
  openFile,
  pruneBackupFiles,
  sealFile,
  type UserStore,
  wrappedKeyProvider,
} from "@boni/store";
import type { Db } from "./db.ts";
import { noteBeside } from "./perf.ts";

/** A day's copy of system.db, and a sealed copy of an account's store: the daily ones and those kept apart (`before-…`). */
const SYSTEM = /^boni-calendar-\d{4}-\d{2}-\d{2}\.db$/;
export const SEALED = /^user-(\d+)-(?:[a-z0-9-]+-)?(\d{4}-\d{2}-\d{2})\.db\.sealed$/;
/** system.db's copy as it may leave the machine (`sealSystemCopy`). */
export const SYSTEM_SEALED = /^boni-calendar-\d{4}-\d{2}-\d{2}\.db\.sealed$/;

/** The accounts whose data key a system.db holds, each with its key, wrapped. */
const keysHeld = (db: Pick<DatabaseSync, "prepare">): Map<string, Buffer> =>
  new Map(
    (
      db.prepare("SELECT account_id AS id, wrapped FROM data_keys").all() as {
        id: number;
        wrapped: Uint8Array;
      }[]
    ).map((r) => [String(r.id), Buffer.from(r.wrapped)]),
  );

/** A copy of system.db opened and checked: the accounts whose key it holds. It throws when it is not whole. */
function checkSystemCopy(file: string): Map<string, Buffer> {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const ok = (copy.prepare("PRAGMA quick_check").get() as { quick_check: string }).quick_check;
    if (ok !== "ok") throw new Error(`the copy does not check: ${ok}`);
    return keysHeld(copy);
  } finally {
    copy.close();
  }
}

/** Whether the day's copy of system.db is whole and holds every account's key as `db` does now. */
function systemCopyStands(db: Db, file: string): boolean {
  if (!existsSync(file)) return false;
  try {
    const held = checkSystemCopy(file);
    return [...keysHeld(db).keys()].every((id) => held.has(id));
  } catch {
    return false;
  }
}

/** The day a copy is named after (UTC). */
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Copies of the server's database (phase 6; system.db since the single account): accounts, devices,
 * sessions, the accounts' settings and their encrypted calendars. The file names stay as they were. One a day
 * into `dir` (a consistent copy even while the server writes: SQLite's `VACUUM INTO`), keeping the last `keep`.
 * It gets its name once it is whole and on disk; one cut short, or without the key of an account made later that day
 * (its store's copy could not be opened with it), is made again (A-58).
 * Each account's data is in its own store, copied by `backupStoresNow`.
 * The key that decrypts the secrets (secret.key) is not copied: keep it apart from these copies.
 */
export function backupNow(db: Db, dir: string, keep: number, now = new Date()): string | null {
  mkdirSync(dir, { recursive: true });
  const day = dayOf(now.getTime());
  const file = join(dir, `boni-calendar-${day}.db`);
  if (systemCopyStands(db, file)) return null;
  const partial = `${file}.partial`;
  rmSync(partial, { force: true });
  try {
    db.exec(`VACUUM INTO '${partial.replaceAll("'", "''")}'`);
    checkSystemCopy(partial);
    const fd = openSync(partial, "r+");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
  }
  const copies = readdirSync(dir)
    .filter((n) => SYSTEM.test(n))
    .sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - keep))) rmSync(join(dir, old));
  return file;
}

/** What a sealed copy of system.db is sealed as. */
const SYSTEM_AAD = "boni-system-copy";

/**
 * The last copy of system.db made (`made`, or the last by its instant: a day's name is only as good as the clock was), sealed with secret.key beside it, for whoever keeps the copies on another computer
 * (copiesOut.ts): the plain one names the accounts and their devices, and holds the password's hash and captures as they
 * were sent. The sealed ones of days whose plain copy is gone go too.
 */
export function sealSystemCopy(
  dir: string,
  master: Buffer,
  made: string | null = null,
): string | null {
  const names = readdirSync(dir);
  const plain = names.filter((n) => SYSTEM.test(n)).sort();
  for (const n of names)
    if (SYSTEM_SEALED.test(n) && !plain.includes(n.slice(0, -".sealed".length)))
      rmSync(join(dir, n), { force: true });
  const at = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  let from = made;
  for (const n of plain.map((x) => join(dir, x)))
    if (!made && (!from || at(n) >= at(from))) from = n;
  if (!from) return null;
  const file = `${from}.sealed`;
  // Made again that day (`backupNow`), it is sealed again.
  if (!made && at(file) >= at(from)) return null;
  const partial = `${file}.partial`;
  try {
    sealFile(master, from, partial, SYSTEM_AAD);
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
  }
  return file;
}

/** A sealed copy of system.db back into a database, whole and checked, or nothing at `dest`. */
export function openSystemCopy(sealed: string, master: Buffer, dest: string): void {
  const opening = `${dest}.opening`;
  try {
    openFile(master, sealed, opening, SYSTEM_AAD);
    checkSystemCopy(opening);
    renameSync(opening, dest);
  } finally {
    rmSync(opening, { force: true });
  }
}

/** An account's sealed copies, oldest first by day: the daily ones, or with `all` also those kept apart. */
const copiesOf = (dir: string, account: number, all = false): string[] => {
  const daily = new RegExp(`^user-${account}-\\d{4}-\\d{2}-\\d{2}\\.db\\.sealed$`);
  return readdirSync(dir)
    .filter((n) => (all ? Number(SEALED.exec(n)?.[1] ?? -1) === account : daily.test(n)))
    .sort();
};

/**
 * An account's daily copies past `keep` go, each with its list of files, and then the files no copy left names: a copy
 * kept apart from the daily ones (`user-<id>-before-…`) keeps its own while its list is beside it.
 */
function prune(dir: string, account: number, keep: number): void {
  const daily = copiesOf(dir, account);
  for (const old of daily.slice(0, Math.max(0, daily.length - keep))) {
    rmSync(join(dir, old));
    rmSync(join(dir, `${old}.files`), { force: true });
  }
  const left = copiesOf(dir, account, true).filter(
    (n) => !n.includes("-before-") || existsSync(join(dir, `${n}.files`)),
  );
  pruneBackupFiles(
    join(dir, `user-${account}-files`),
    left.map((n) => join(dir, n)),
  );
}

export interface StoreBackups {
  /** Where the accounts' stores live (`users/<id>.db`). */
  usersDir: string;
  accounts: () => number[];
  /** The account's open store (the server's own connection). */
  store: (account: number) => UserStore;
  /** secret.key: it opens each account's data key, kept wrapped in system.db. */
  master: Buffer;
  /** How `startBackups` makes an account's copy: in a thread of its own (DT-36); a test gives another. */
  copy?: (account: number, file: string, key: Buffer, files: string) => Promise<BackupFiles>;
}

/** Not there, for sure: one that the disk does not let be looked at is not said to be lost (its copy says why it fails). */
const storeAt = (o: StoreBackups, a: number): boolean => {
  try {
    statSync(join(o.usersDir, `${a}.db`));
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
};
const sealedAt = (dir: string, a: number, now: Date) =>
  join(dir, `user-${a}-${dayOf(now.getTime())}.db.sealed`);

/** What the log says of a copy made. */
const madeLine = (file: string, f: BackupFiles) =>
  `${file} (files: ${f.files}, ${f.added} new${f.missing ? `, ${f.missing} missing` : ""})`;

/**
 * Copies of each account's store (its entities, labels, log and the agent's journal), one a day, encrypted with
 * the account's own data key (AES-256-GCM, `restoreBackup` / `cli.ts restore` open them). Names:
 * user-<id>-<day>.db.sealed (the mirror-<id>-… copies of the retired Markdown mirror are no longer made). Its files on
 * disk go sealed into user-<id>-files/, each once: a copy adds only those the folder lacks, lists the ones it needs in
 * user-<id>-<day>.db.sealed.files, and a file goes once no kept copy lists it, neither these nor those made before a
 * move (`fileMoves.ts`), DT-04.
 */
export function backupStoresNow(
  db: Db,
  dir: string,
  keep: number,
  o: StoreBackups,
  now = new Date(),
): string[] {
  mkdirSync(dir, { recursive: true });
  const keys = wrappedKeyProvider(o.master, wrappedKeysIn(db));
  const made: string[] = [];
  for (const a of o.accounts()) {
    if (!storeAt(o, a)) continue;
    const file = sealedAt(dir, a, now);
    if (!existsSync(file)) {
      const files = join(dir, `user-${a}-files`);
      made.push(madeLine(file, o.store(a).backupTo(file, keys.dataKey(String(a)), files)));
    }
    prune(dir, a, keep);
  }
  return made;
}

/** What a stop left half made, plain databases among it: nothing here is being written when a round starts. */
function clearLeftovers(dir: string, o: StoreBackups | undefined): void {
  if (existsSync(dir))
    for (const n of readdirSync(dir))
      if (/^(user-|boni-calendar-)/.test(n) && /\.partial|\.tmp-\d/.test(n))
        rmSync(join(dir, n), { force: true });
  for (const a of o?.accounts() ?? []) {
    const store = join((o as StoreBackups).usersDir, `${a}.db`);
    for (const f of [copyingPath(store), checkingPath(store), beforePath(store)])
      for (const end of ["", ".partial", "-journal", "-wal", "-shm"])
        rmSync(f + end, { force: true });
  }
}

/** How long a copy that failed waits to be tried again: over the hour after which it is told (health.ts). */
const AGAIN_MS = 65 * 60_000;
/** How long the thread that opens a copy may take: past it, that round is a failure and not the copy's fault. */
const CHECK_MS = 30 * 60_000;
/** And the one that makes it: the first one seals every file, gigabytes on a slow disk. */
const COPY_MS = 3 * 60 * 60_000;
/** After this long opening older copies, the rest wait for the next round. */
const OLDER_MS = 60 * 60_000;

/** Why a copy failed, as a fixed code. */
export const backupCode = (e: unknown): string => {
  const x = e as { code?: unknown; errcode?: unknown } | null;
  // Node's, and SQLite's SQLITE_FULL.
  return x?.code === "ENOSPC" || x?.code === "EDQUOT" || x?.errcode === 13 ? "disk-full" : "failed";
};

/** What a round says when more than one thing went wrong, the first of these: what the owner has to mend sooner. */
const WORST = ["store-gone", "disk-full", "failed", "damaged", "incomplete"];

/** How a kept copy came out when it was opened as a restore would; null: not opened yet since the server started. */
export type CopyState = "whole" | "incomplete" | "damaged" | null;

/** One of an account's sealed copies as «Medidas» says it (A-56): the day, never what is in it. */
export interface KeptCopy {
  day: string;
  /** Made before a move of the data and kept 30 days, not one of the daily ones. */
  before: boolean;
  state: CopyState;
  /** Files it names that would not come back. */
  lost: number;
}

/** What the server found on opening each copy it keeps, for whoever asks without its console. */
export class CopiesSeen {
  private seen = new Map<string, { made: number; state: CopyState; lost: number }>();
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** A copy as it was opened: one made again over it is another one. */
  put(name: string, state: CopyState, lost = 0): void {
    const at = statSync(join(this.dir, name), { throwIfNoEntry: false });
    if (at) this.seen.set(name, { made: at.mtimeMs, state, lost });
  }

  /** How the copy of that name on disk now came out; null: not opened yet, or made again since. */
  stateOf(name: string): CopyState {
    const was = this.seen.get(name);
    const at = was && statSync(join(this.dir, name), { throwIfNoEntry: false });
    return at && was.made === at.mtimeMs ? was.state : null;
  }

  /** The account's copies on disk now, the newest first. */
  of(account: number): KeptCopy[] {
    if (!existsSync(this.dir)) return [];
    return copiesOf(this.dir, account, true)
      .map((n) => {
        const was = this.seen.get(n);
        const made = statSync(join(this.dir, n), { throwIfNoEntry: false })?.mtimeMs;
        const known = was && was.made === made ? was : null;
        return {
          day: SEALED.exec(n)?.[2] as string,
          before: n.includes("-before-"),
          state: known?.state ?? null,
          lost: known?.lost ?? 0,
        };
      })
      .sort((a, b) =>
        a.day < b.day ? 1 : a.day > b.day ? -1 : Number(a.before) - Number(b.before),
      );
  }

  /** Those of the account still to be opened, the newest first. */
  left(account: number): string[] {
    return copiesOf(this.dir, account, true)
      .filter((n) => {
        const at = statSync(join(this.dir, n), { throwIfNoEntry: false });
        return at && this.seen.get(n)?.made !== at.mtimeMs;
      })
      .reverse();
  }
}

/** How the server opens a copy to check it, at `tmp` meanwhile: in a thread of its own; a test gives another. */
export type CheckCopy = (
  file: string,
  key: Buffer,
  files: string,
  tmp: string,
) => Promise<BackupCheck>;

/** The check, or the copy, could not be made (it took too long): it says nothing of a copy. */
class NotChecked extends Error {}

/** The one answer of a thread of backupWorker.ts; `what` it was doing, for the log, when there is none. */
const inThread = <T>(threads: Set<Worker>, workerData: unknown, ms: number, what: string) =>
  new Promise<T>((ok, no) => {
    const worker = new Worker(new URL("./backupWorker.ts", import.meta.url), { workerData });
    threads.add(worker);
    const late = setTimeout(() => {
      no(new NotChecked(`${what} took too long`));
      void worker.terminate();
    }, ms);
    late.unref?.();
    worker.once("message", ok);
    worker.once("error", no);
    worker.once("exit", () => {
      clearTimeout(late);
      threads.delete(worker);
      no(new NotChecked(`${what}: the thread ended without an answer`));
    });
  });

/**
 * A copy now (if today's is missing) and then every few hours, sooner after one that failed; returns the function
 * that stops it. Each store is copied by a thread of its own, with a connection opened only to read (DT-36). Each account's newest copy is then opened as a restore would, once in the server's life (A-58): one
 * that does not come back whole is made again on the spot, and only one that does lets an older one go.
 * The older ones are opened after it, one by one and once too, only to be said (`seen`): no newer one is made for them.
 * `onEnd`: how each round went, null or a code (task 208): `damaged`, made and it does not open; `incomplete`, it
 * opens and names files that are no longer on the server's disk either; `store-gone`, an account with copies had no store.
 */
export function startBackups(
  db: Db,
  dir: string,
  keep: number,
  stores?: StoreBackups,
  onEnd: (code: string | null) => void = () => {},
  check?: CheckCopy,
  seen = new CopiesSeen(dir),
): () => void {
  let again: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  const threads = new Set<Worker>();
  const open: CheckCopy =
    check ??
    ((file, key, files, tmp) =>
      inThread(threads, { file, key, files, tmp }, CHECK_MS, "opening the copy"));
  /** One account's copy of the day, over the one there if there is one. Gives what the log says of it. */
  const copyStore = async (o: StoreBackups, a: number, key: Buffer): Promise<string> => {
    const file = sealedAt(dir, a, new Date());
    // The files its records name stay until it has sealed them.
    const release = o.store(a).files.hold();
    const t0 = performance.now();
    try {
      const files = join(dir, `user-${a}-files`);
      const asked = { file, key, files, path: join(o.usersDir, `${a}.db`) };
      const made = o.copy
        ? o.copy(a, file, key, files)
        : inThread<BackupFiles>(threads, asked, COPY_MS, "the copy");
      return madeLine(file, await made);
    } finally {
      release();
      noteBeside("the daily copy", performance.now() - t0, 1000);
    }
  };
  /** The copies opened already, with what each lacks. */
  const checked = new Map<string, "whole" | "incomplete">();
  /** The days' copies made a second time: a disk that spoils each one is not given a new one every hour. */
  const remade = new Set<string>();
  /**
   * Accounts with copies whose store was not there. The server opens an empty one in its place, so from the next round
   * on nothing would show it: until the next start it is said, and no copy of the store that was lost goes.
   */
  const gone = new Set<number>();
  const failed = (e: unknown): string => {
    console.warn("backup failed", e instanceof Error ? e.message : e);
    return backupCode(e);
  };

  /** An account's newest copy, opened; made again when that can mend it, once a day. Gives a code, or null. */
  const checkNewest = async (o: StoreBackups, a: number, key: Buffer): Promise<string | null> => {
    const files = join(dir, `user-${a}-files`);
    const tmp = checkingPath(join(o.usersDir, `${a}.db`));
    for (;;) {
      const newest = copiesOf(dir, a).at(-1);
      if (!newest) return null;
      const file = join(dir, newest);
      const known = checked.get(file);
      if (known) return known === "whole" ? null : known;
      const today = sealedAt(dir, a, new Date());
      const again = !remade.has(today);
      const aside: string[] = [];
      let r: BackupCheck | null = null;
      const t0 = performance.now();
      try {
        r = await open(file, key, files, tmp);
      } catch (e) {
        if (stopped) return null;
        const why = e instanceof Error ? e.message : e;
        if (noRoom(e) || e instanceof NotChecked || !again) {
          console.warn(`backup failed: ${file} not opened:`, why);
          if (noRoom(e) || e instanceof NotChecked) return backupCode(e);
          seen.put(newest, "damaged");
          return "damaged";
        }
        seen.put(newest, "damaged");
        console.warn(`backup ${file} does not open, made again:`, why);
      }
      if (stopped) return null;
      if (r) {
        const here = o.store(a).files.dir;
        const mends = r.missing.filter(
          (m) => hashOnDisk(join(here, m.sha256.slice(0, 2), m.sha256))?.sha256 === m.sha256,
        );
        if (!mends.length || !again) {
          const lost = r.missing.map((m) => m.sha256);
          console.log(
            `backup checked ${file}: ${r.records} records, ${r.files} files${lost.length ? `, ${lost.length} lost: ${lost.slice(0, 5).join(", ")}` : ""}; ${((performance.now() - t0) / 1000).toFixed(1)} s`,
          );
          checked.set(file, lost.length ? "incomplete" : "whole");
          seen.put(newest, lost.length ? "incomplete" : "whole", lost.length);
          // One that lacks a file lets the older ones, which may have it, stay twice as long, and not for ever.
          if (!gone.has(a)) prune(dir, a, lost.length ? 2 * keep : keep);
          return lost.length ? "incomplete" : null;
        }
        seen.put(newest, "incomplete", r.missing.length);
        console.warn(`backup ${file} lacks ${r.missing.length} files, made again`);
        // The server still has them whole: sealed again from there, and put back as they were if that fails.
        for (const m of mends) if (m.damaged) aside.push(m.damaged);
      }
      for (const f of aside) renameSync(f, `${f}.damaged`);
      try {
        console.log(`backup ${await copyStore(o, a, key)}`);
        remade.add(today);
      } finally {
        for (const f of aside)
          if (existsSync(f)) rmSync(`${f}.damaged`, { force: true });
          else renameSync(`${f}.damaged`, f);
      }
    }
  };

  /** The older copies and those from before a move, opened to say how they are. The disk's refusal says nothing of them. */
  const checkOlder = async (o: StoreBackups, due: [number, Buffer][]) => {
    const t0 = performance.now();
    for (const [a, key] of due)
      for (const name of seen.left(a)) {
        if (stopped || performance.now() - t0 > OLDER_MS) return;
        const file = join(dir, name);
        try {
          const r = await open(
            file,
            key,
            join(dir, `user-${a}-files`),
            checkingPath(join(o.usersDir, `${a}.db`)),
          );
          if (stopped) return;
          const lost = r.missing.length;
          seen.put(name, lost ? "incomplete" : "whole", lost);
          if (lost) console.warn(`backup ${file}, an older one, lacks ${lost} files`);
        } catch (e) {
          if (stopped) return;
          const why = e instanceof Error ? e.message : e;
          if (noRoom(e) || e instanceof NotChecked)
            return console.warn(`backup ${file} not opened:`, why);
          seen.put(name, "damaged");
          console.warn(`backup ${file}, an older one, does not open:`, why);
        }
      }
  };

  const tell = (code: string | null) => {
    if (stopped) return;
    try {
      onEnd(code);
    } catch (e) {
      console.warn("backup not told", e instanceof Error ? e.message : e);
    }
  };

  const end = (code: string | null) => {
    running = false;
    // Also what trying again cannot mend: health.ts takes failures over three hours apart as new ones, and tells none.
    if (stopped || code === null) return;
    again = setTimeout(run, AGAIN_MS);
    again.unref?.();
  };

  const run = () => {
    if (running || stopped) return;
    running = true;
    clearTimeout(again);
    let code: string | null = null;
    const say = (c: string | null) => {
      if (c !== null && (code === null || WORST.indexOf(c) < WORST.indexOf(code))) code = c;
    };
    const due: [number, Buffer][] = [];
    try {
      clearLeftovers(dir, stores);
      // Each account's key first, so the day's system.db holds it.
      if (stores) {
        const keys = wrappedKeyProvider(stores.master, wrappedKeysIn(db));
        for (const a of stores.accounts()) {
          if (!storeAt(stores, a)) {
            // One that never had a store has nothing to copy; one with copies has lost it.
            if (existsSync(dir) && copiesOf(dir, a).length) gone.add(a);
            continue;
          }
          try {
            due.push([a, keys.dataKey(String(a))]);
          } catch (e) {
            say(failed(new Error(opensNot(e))));
          }
        }
      }
      const made = backupNow(db, dir, keep);
      if (made) console.log(`backup ${made}`);
      if (stores) sealSystemCopy(dir, stores.master, made);
    } catch (e) {
      say(failed(e));
    }
    for (const a of gone) {
      console.warn(`backup failed: account ${a} has copies and its store was not there`);
      say("store-gone");
    }
    const o = stores;
    if (!o || !due.length) {
      end(code);
      return tell(code);
    }
    void (async () => {
      // One account's failure leaves the others their copy.
      const good: typeof due = [];
      for (const [a, key] of due) {
        if (stopped) return;
        try {
          if (!existsSync(sealedAt(dir, a, new Date())))
            console.log(`backup ${await copyStore(o, a, key)}`);
          good.push([a, key]);
        } catch (e) {
          if (!stopped) say(failed(e));
        }
      }
      for (const [a, key] of good) {
        if (stopped) return;
        try {
          say(await checkNewest(o, a, key));
        } catch (e) {
          if (!stopped) say(failed(e));
        }
      }
      tell(code);
      try {
        await checkOlder(o, due);
      } catch (e) {
        console.warn("older backups not opened", e instanceof Error ? e.message : e);
      }
      end(code);
    })();
  };
  run();
  const timer = setInterval(run, 6 * 3_600_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(again);
    for (const w of threads) void w.terminate();
  };
}

/**
 * How many daily copies to keep, from BONI_BACKUPS: 14 without it, or when it is not a number of days (an empty or
 * mistyped value turned the copies off without a word); 0 turns them off.
 */
export function backupsKept(value: string | undefined, warn: (line: string) => void): number {
  const v = value?.trim();
  if (v === "0") warn("backups off (BONI_BACKUPS=0): no copy is made of anyone's data");
  if (!v || /^\d{1,4}$/.test(v)) return v ? Number(v) : 14;
  warn(`BONI_BACKUPS is not a number of copies (${v}): the last 14 are kept`);
  return 14;
}

/** How old the newest whole copy may be before `check-backups` calls it a failure: there is one a day. */
const OLD_DAYS = 2;

/**
 * Every copy in a copies folder opened as a restore would, with nothing but that folder and secret.key (`cli.ts
 * check-backups`): each day's system.db, and with the newest whole one's keys each account's sealed copies and each of
 * their files. The folder is only read; a copy is opened at `tmp`. One line a copy and one an account; `bad`, how many
 * copies would not come back whole; `good`, that all would and that every account has a recent one.
 */
export function checkCopies(
  dir: string,
  master: Buffer,
  tmp: string,
  say: (line: string) => void,
  now = new Date(),
): { copies: number; bad: number; good: boolean } {
  const names = readdirSync(dir).sort();
  const out = { copies: 0, bad: 0, good: true };
  /** The accounts' wrapped keys, of the newest whole copy of system.db. */
  let keys = new Map<string, Buffer>();
  const line = (name: string, bad: boolean, text: string) => {
    out.copies++;
    if (bad) out.bad++;
    say(`${bad ? "BAD " : "ok  "}${name}: ${text}`);
  };
  /** The newest whole copy of each: system.db's under "", an account's under its number. */
  const newest = new Map<string, string>();
  const whole = (whose: string, name: string) => {
    const day = /(\d{4}-\d{2}-\d{2})\.db(\.sealed)?$/.exec(name)?.[1] as string;
    if (day > (newest.get(whose) ?? "")) newest.set(whose, day);
  };
  for (const n of names.filter((x) => SYSTEM.test(x) || SYSTEM_SEALED.test(x))) {
    const sealed = SYSTEM_SEALED.test(n);
    const file = sealed ? tmp : join(dir, n);
    try {
      if (sealed) openSystemCopy(join(dir, n), master, tmp);
      keys = checkSystemCopy(file);
      whole("", n);
      line(n, false, `the keys of ${keys.size} accounts`);
    } catch (e) {
      if (sealed && noRoom(e)) throw new Error(`not checked, ${tmp}: ${(e as Error).message}`);
      line(n, true, opensNot(e));
    } finally {
      if (sealed) rmSync(tmp, { force: true });
    }
  }
  const known = new Map<string, boolean>();
  const accounts = new Set(keys.keys());
  for (const n of names) {
    const account = SEALED.exec(n)?.[1];
    if (!account) continue;
    accounts.add(account);
    const file = join(dir, n);
    try {
      if (!keys.has(account))
        throw new Error("no whole copy of system.db here holds its account's key");
      const wrapped = { get: (id: string) => keys.get(id) ?? null, put: () => {} };
      const key = wrappedKeyProvider(master, wrapped).dataKey(account);
      const r = checkBackup(file, key, join(dir, `user-${account}-files`), tmp, known);
      const lost = r.missing.length;
      line(
        n,
        lost > 0,
        `${(statSync(file).size / 1e6).toFixed(1)} MB, ${r.records} records, ${r.files} files${lost ? `, ${lost} of them would not come back: ${r.missing.map((m) => m.damaged ?? m.sha256).join(", ")}` : ""}`,
      );
      if (!lost && !n.includes("-before-")) whole(account, n);
    } catch (e) {
      // The disk's refusal is not the copy's fault: no copy is called bad for it.
      if (noRoom(e)) throw new Error(`not checked, ${tmp}: ${(e as Error).message}`);
      line(n, true, opensNot(e));
    }
  }
  const limit = dayOf(now.getTime() - OLD_DAYS * MS_DAY);
  for (const whose of ["", ...[...accounts].sort()]) {
    const day = newest.get(whose);
    const late = !day || day < limit;
    if (late) out.good = false;
    say(
      `${late ? "BAD " : "ok  "}${whose ? `account ${whose}` : "system.db"}: ${day ? `its newest whole copy is of ${day}` : "no whole copy"}`,
    );
  }
  if (out.bad) out.good = false;
  return out;
}

/** What to say when a sealed copy or a key does not open: OpenSSL's own words name neither cause. */
export const opensNot = (e: unknown): string =>
  /unable to authenticate|Not a sealed box/i.test((e as Error)?.message ?? "")
    ? "it does not open: it is damaged or cut short, or secret.key is not the one it was made with"
    : ((e as Error)?.message ?? String(e));
