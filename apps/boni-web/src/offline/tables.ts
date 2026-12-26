/**
 * Where a device keeps its copy of the collections (docs/datos.md §11.3): IndexedDB, in the page, the same on the
 * desktop and on the phone. Everything here is derived (DT-41): a database of another shape, or one that does not open,
 * is thrown away and made again. What is asked of it is behind `Tables`, so the tests run the same code over memory.
 */

/** `state`: what the copy is and how far it has got. `rows`: values. `texts`: apart, since a table needs none of them.
 * `titles`: of what is not kept and something kept points to. `sent`: written here and not yet in the copy (DT-45). */
export type TableName = "state" | "rows" | "texts" | "titles" | "sent";
export const TABLES: readonly TableName[] = ["state", "rows", "texts", "titles", "sent"];

/** Something kept: its id is unique in its table. */
export interface Kept {
  id: string;
  type?: string;
}

/** One transaction: all of it is kept or nothing is. Only its own reads and writes are waited for inside. */
export interface Tx {
  get<V extends Kept>(table: TableName, id: string): Promise<V | undefined>;
  all<V extends Kept>(table: TableName): Promise<V[]>;
  /** Of `rows` or `titles`: those of a collection. */
  ofType<V extends Kept>(table: "rows" | "titles", type: string): Promise<V[]>;
  put(table: TableName, value: Kept): void;
  drop(table: TableName, id: string): void;
  empty(table: TableName): void;
}
export interface Tables {
  read<T>(tables: readonly TableName[], fn: (tx: Tx) => Promise<T>): Promise<T>;
  write<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

const NAME = "boni-copy";
/**
 * Emptying the copy takes its files away under whoever has them open (`store:drop-databases`), and Chromium then may never
 * answer what was on its way: a transaction ends with no event but its connection's `close`, and one that was opening,
 * with none. Waited for without end, nothing of the copy worked until the app was started again, nor was it taken away
 * on signing out (DT-44). An opening that takes longer than this (ms) has failed, and the next use tries again.
 */
const OPEN_MS = 10_000;
/** `p`, or a failure when it says nothing in `ms`. */
export const within = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => {
    t = setTimeout(() => no(new Error("the copy does not answer")), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
};
/**
 * Opening the copy and taking its files away never meet, in any window: an opening caught by it can leave the page with
 * no answer to any later one until it is loaded again, and signed in again it would keep no copy (12 pages of 12 within
 * a few turns, and none in 720 one after the other). Each holds this for a bounded time.
 */
const FILES = "boni-copy-files";
/** Whoever has them does not let go in this long (ms): they are taken away all the same (DT-44). */
const AWAY_MS = 2_000;
const locks = () => (globalThis.navigator as Partial<Navigator> | undefined)?.locks;
const opening = <T>(fn: () => Promise<T>): Promise<T> =>
  (locks()?.request(FILES, { mode: "shared" }, fn) as Promise<T> | undefined) ?? fn();
/** Takes the copy's files away with `go`, once nobody is opening it. */
export async function filesAway(go: () => Promise<unknown>): Promise<void> {
  const held = locks();
  let begun = false;
  const away = async () => {
    begun = true;
    await within(go(), OPEN_MS);
  };
  if (!held) return away();
  const late = new AbortController();
  const t = setTimeout(() => late.abort(), AWAY_MS);
  try {
    await held.request(FILES, { signal: late.signal }, away);
  } catch (e) {
    if (begun) throw e;
    await away();
  } finally {
    clearTimeout(t);
  }
}
/** The copy's shape. Another number throws away what there is, and it is brought again (§11.8). */
const SHAPE = 1;

const done = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

/** Every key starts with whose copy it is (its server, its account and its space, DT-42). */
type Key = [string, string];

function opened(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(NAME, SHAPE);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
      for (const name of TABLES) {
        const s = db.createObjectStore(name, { keyPath: ["of", "id"] });
        if (name === "rows" || name === "titles") s.createIndex("type", ["of", "type"]);
      }
    };
    r.onsuccess = () => {
      const db = r.result;
      if (TABLES.every((t) => db.objectStoreNames.contains(t))) return ok(db);
      // Begun and never finished: it opens, and has nowhere to put anything.
      db.close();
      no(new Error("the copy has no tables"));
    };
    r.onerror = () => no(r.error);
  });
}
const dropped = () =>
  new Promise<void>((ok, no) => {
    const r = indexedDB.deleteDatabase(NAME);
    r.onsuccess = () => ok();
    r.onerror = () => no(r.error);
  });

/** The device's tables of `of` (whose copy it is); `of` is asked at each use, since the account may change. */
export function deviceTables(of: () => string): Tables {
  type Open = { d: IDBDatabase; closed: Promise<never> };
  let db: Promise<Open> | null = null;
  const open = () => {
    if (db) return db;
    const mine = opening(() =>
      // Made by a newer app, or damaged: thrown away.
      within(
        opened().catch(() => dropped().then(opened)),
        OPEN_MS,
      ),
    ).then((d): Open => {
      const close = () => {
        d.close();
        if (db === mine) db = null;
      };
      // Another window needs it closed (it is throwing it away): what is on its way ends first.
      d.onversionchange = close;
      // The browser closed it: what was on its way may never be answered.
      const closed = new Promise<never>((_, no) => {
        d.onclose = () => {
          close();
          no(new Error("the copy was closed"));
        };
      });
      closed.catch(() => undefined);
      return { d, closed };
    });
    db = mine;
    mine.catch(() => {
      if (db === mine) db = null;
    });
    return mine;
  };
  const run = async <T>(
    tables: readonly TableName[],
    mode: IDBTransactionMode,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> => {
    const mine = of();
    const begin = async () => {
      const { d, closed } = await open();
      return { tx: d.transaction([...tables], mode), closed };
    };
    const { tx, closed } = await begin().catch((e) => {
      // Closed under it (its files were taken away) before this page was told: opened again.
      if ((e as Error)?.name !== "InvalidStateError") throw e;
      db = null;
      return begin();
    });
    const ended = new Promise<void>((ok, no) => {
      tx.oncomplete = () => ok();
      tx.onerror = tx.onabort = () => no(tx.error ?? new Error("the copy was not written"));
    });
    // Waited for at the end; until then a failure of it is not one nobody listens to.
    ended.catch(() => undefined);
    const key = (id: string): Key => [mine, id];
    try {
      const asked = fn({
        get: (t, id) => done(tx.objectStore(t).get(key(id))),
        all: (t) => done(tx.objectStore(t).getAll(IDBKeyRange.bound([mine], [mine, []]))),
        ofType: (t, type) => done(tx.objectStore(t).index("type").getAll([mine, type])),
        put: (t, value) => void tx.objectStore(t).put({ ...value, of: mine }),
        drop: (t, id) => void tx.objectStore(t).delete(key(id)),
        // Whosever it is: only one account at a time has a copy here.
        empty: (t) => void tx.objectStore(t).clear(),
      });
      asked.catch(() => undefined);
      const out = await Promise.race([asked, closed]);
      await Promise.race([ended, closed]);
      return out;
    } catch (e) {
      try {
        tx.abort();
      } catch {
        // It had ended by itself.
      }
      throw tx.error ?? e;
    }
  };
  return {
    read: (tables, fn) => run(tables, "readonly", fn),
    write: (fn) => run(TABLES, "readwrite", fn),
  };
}

/** The same in memory (the tests): a transaction that throws leaves everything as it was. */
export function memoryTables(): Tables & { count(table: TableName): number } {
  let kept = new Map(TABLES.map((t) => [t, new Map<string, Kept>()]));
  let last: Promise<unknown> = Promise.resolve();
  const at = (from: typeof kept, t: TableName) => from.get(t) as Map<string, Kept>;
  const run = <T>(fn: (tx: Tx) => Promise<T>, write: boolean): Promise<T> => {
    const go = async () => {
      const now = new Map([...kept].map(([t, m]) => [t, new Map(m)]));
      const out = await fn({
        get: async (t, id) => structuredClone(at(now, t).get(id)) as never,
        all: async (t) => structuredClone([...at(now, t).values()]) as never,
        ofType: async (t, type) =>
          structuredClone([...at(now, t).values()].filter((v) => v.type === type)) as never,
        put: (t, value) => void at(now, t).set(value.id, structuredClone(value)),
        drop: (t, id) => void at(now, t).delete(id),
        empty: (t) => at(now, t).clear(),
      });
      if (write) kept = now;
      return out;
    };
    const next = last.then(go, go);
    last = next.catch(() => undefined);
    return next;
  };
  return {
    read: (_, fn) => run(fn, false),
    write: (fn) => run(fn, true),
    count: (t) => at(kept, t).size,
  };
}
