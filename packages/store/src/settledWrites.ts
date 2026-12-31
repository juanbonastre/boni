import type { DatabaseSync } from "node:sqlite";

/**
 * The writes of a device that are over (docs/datos.md §11.6, D-119), in the user's store (D-02) through `store.journal`:
 *
 *   CREATE TABLE settled_writes (id TEXT PRIMARY KEY, over INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
 *
 * A network that hangs brings a request long after another newer one, or the same one sent again, has been answered.
 * What says so is not a clock: each write has a name the device gave it, and a newer one names those it takes the place
 * of. `in`: it was done, and does nothing more; `over`: another took its place, whether or not it ever comes.
 * Only names, never what was written: it is not in the operation log, as nothing of his changes with it.
 */
export type Settled = "in" | "over";

export interface SettledWritesJournal {
  /** What became of the write called `id`; null when nothing is known of it. */
  settledWrite(id: string): Settled | null;
  /** `id` is over at `at` (epoch ms), and those over for longer than `kept` ms are forgotten. An `over` stays so. */
  settleWrite(id: string, as: Settled, at: number, kept: number): void;
}

/** It may run again on a database that has it: a test rewinds the version. */
export const SETTLED_WRITES_MIGRATION = `CREATE TABLE IF NOT EXISTS settled_writes (
     id TEXT PRIMARY KEY, over INTEGER NOT NULL, at INTEGER NOT NULL
   ) WITHOUT ROWID;
   CREATE INDEX IF NOT EXISTS settled_writes_at ON settled_writes(at);`;

export function settledWritesJournal(db: DatabaseSync): SettledWritesJournal {
  return {
    settledWrite: (id) => {
      const r = db.prepare("SELECT over FROM settled_writes WHERE id = ?").get(id) as
        | { over: number }
        | undefined;
      return r ? (r.over ? "over" : "in") : null;
    },
    settleWrite: (id, as, at, kept) => {
      db.prepare("DELETE FROM settled_writes WHERE at < ?").run(at - kept);
      db.prepare(
        `INSERT INTO settled_writes (id, over, at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET over = max(over, excluded.over), at = excluded.at`,
      ).run(id, as === "over" ? 1 : 0, at);
    },
  };
}
