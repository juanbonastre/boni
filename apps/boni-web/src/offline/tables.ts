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
  let db: Promise<IDBDatabase> | null = null;
  const open = () => {
    db ??= opened()
      // Made by a newer app, or damaged: thrown away.
      .catch(() => dropped().then(opened))
      .then((d) => {
        const close = () => {
          d.close();
          db = null;
        };
        // Another window needs it closed (it is throwing it away), or the browser closed it.
        d.onversionchange = close;
        d.onclose = close;
        return d;
      });
    db.catch(() => {
      db = null;
    });
    return db;
  };
  const run = async <T>(
    tables: readonly TableName[],
    mode: IDBTransactionMode,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> => {
    const mine = of();
    const begin = async () => (await open()).transaction([...tables], mode);
    const tx = await begin().catch((e) => {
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
      const out = await fn({
        get: (t, id) => done(tx.objectStore(t).get(key(id))),
        all: (t) => done(tx.objectStore(t).getAll(IDBKeyRange.bound([mine], [mine, []]))),
        ofType: (t, type) => done(tx.objectStore(t).index("type").getAll([mine, type])),
        put: (t, value) => void tx.objectStore(t).put({ ...value, of: mine }),
        drop: (t, id) => void tx.objectStore(t).delete(key(id)),
        // Whosever it is: only one account at a time has a copy here.
        empty: (t) => void tx.objectStore(t).clear(),
      });
      await ended;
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
