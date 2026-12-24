import type { DatabaseSync } from "node:sqlite";

/**
 * What an automation shows in the blocks of his pages (docs/automatizaciones.md §5.11, AU-134, phase F17), and what
 * button of which page a run was started by (AU-111), in the user's store (D-02) through `store.journal`:
 *
 *   ALTER TABLE automation_runs ADD COLUMN page TEXT;
 *   CREATE TABLE page_shown (
 *     page TEXT NOT NULL, block TEXT NOT NULL, automation TEXT NOT NULL, run TEXT NOT NULL, at INTEGER NOT NULL,
 *     content TEXT NOT NULL, label TEXT NOT NULL, held TEXT, PRIMARY KEY (page, block)
 *   ) WITHOUT ROWID;
 *
 * One result per block, the last one: it is kept beside the page and never in it, so the page's own changes and its Undo
 * know nothing of it. It is not in the operation log, as nothing of a run is; it goes when it is put away, and with its
 * page when that is deleted for good (`doPurge`).
 */
export interface PageShownRow {
  page: string;
  block: string;
  automation: string;
  /** "" when no run gave it: an automation the block takes its data from (AU-135). */
  run: string;
  /** Epoch ms. */
  at: number;
  /** JSON of `ShownContent` (`@boni/views`). */
  content: string;
  /** JSON of its label: where what it holds came from. */
  label: string;
  /** JSON of what the page's controls held when its button started the run; null when no button did. */
  held: string | null;
}

export interface PageShownJournal {
  /** Keeps a result in its block, over the one it had. */
  showInPage(r: PageShownRow): void;
  /** The results of a page's blocks. */
  pageShown(page: string): PageShownRow[];
  /** Puts a block's result away. False when it had none. */
  dropPageShown(page: string, block: string): boolean;
  /**
   * Changes when any page's results do, which `version()` does not say; null with none. One row per block: it is small.
   * What an automation fed a block (`run` "") is not one of them: each window asks for it as it needs it.
   */
  pageShownMark(): string | null;
}

/** Its migration (see above). It may run again on a database that has it: a test rewinds the version. */
export function pageShownMigration(db: DatabaseSync): void {
  const has = (db.prepare("PRAGMA table_info(automation_runs)").all() as { name: string }[]).some(
    (c) => c.name === "page",
  );
  if (!has) db.exec("ALTER TABLE automation_runs ADD COLUMN page TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS page_shown (
     page TEXT NOT NULL, block TEXT NOT NULL, automation TEXT NOT NULL, run TEXT NOT NULL, at INTEGER NOT NULL,
     content TEXT NOT NULL, label TEXT NOT NULL, held TEXT, PRIMARY KEY (page, block)
   ) WITHOUT ROWID;`);
}

export function pageShownJournal(db: DatabaseSync): PageShownJournal {
  return {
    showInPage: (r) =>
      void db
        .prepare(
          `INSERT OR REPLACE INTO page_shown (page, block, automation, run, at, content, label, held)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(r.page, r.block, r.automation, r.run, r.at, r.content, r.label, r.held),
    pageShown: (page) =>
      db
        .prepare("SELECT * FROM page_shown WHERE page = ? ORDER BY block")
        .all(page) as unknown as PageShownRow[],
    dropPageShown: (page, block) =>
      Number(
        db.prepare("DELETE FROM page_shown WHERE page = ? AND block = ?").run(page, block).changes,
      ) > 0,
    pageShownMark: () => {
      const { n, at } = db
        .prepare("SELECT COUNT(*) AS n, MAX(at) AS at FROM page_shown WHERE run <> ''")
        .get() as {
        n: number;
        at: number | null;
      };
      return n ? `${n}.${at}` : null;
    },
  };
}
