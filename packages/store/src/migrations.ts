import type { DatabaseSync } from "node:sqlite";
import { accessMigration, shareMigration } from "./access.ts";
import { chainExisting } from "./audit.ts";
import { AUTOMATION_PACKAGES_MIGRATION } from "./automationPackages.ts";
import {
  AUTOMATION_RUN_WAITS_MIGRATION,
  AUTOMATION_RUNS_MIGRATION,
  automationRunsKeepMigration,
} from "./automationRuns.ts";
import {
  AUTOMATIONS_MIGRATION,
  automationsDeletedAtMigration,
  automationsScheduleMigration,
  automationsTriggerMigration,
  automationsVersionsMigration,
} from "./automations.ts";
import { conversionsMigration, conversionsWasOn } from "./conversions.ts";
import { FORMER_TITLES_MIGRATION } from "./formerTitles.ts";
import { historyMigration } from "./history.ts";
import { gistSql } from "./journal.ts";
import { OBSERVATIONS_MIGRATION, placesMigration } from "./observations.ts";
import { pageShownMigration } from "./pageShown.ts";
import { partsMigration } from "./parts.ts";
import { SAVED_FUNCTIONS_MIGRATION } from "./savedFunctions.ts";
import { searchRuleMigration, searchSaidMigration } from "./searchText.ts";
import { SETTLED_WRITES_MIGRATION } from "./settledWrites.ts";

/**
 * The per-user database's tables (docs/nucleo.md, 5.1). Numbered migrations, as in the calendar
 * server's db.ts: `PRAGMA user_version` says how many ran. Types of the user are data in `types`,
 * never tables: nothing here is generated from a schema, and the agent never writes DDL.
 */
export const MIGRATIONS: (string | ((db: DatabaseSync) => void))[] = [
  `CREATE TABLE types (
     id TEXT PRIMARY KEY,
     def TEXT NOT NULL
   );
   CREATE TABLE entities (
     id TEXT PRIMARY KEY,
     type TEXT NOT NULL,
     vals TEXT NOT NULL,
     body TEXT,
     created INTEGER NOT NULL,
     updated INTEGER NOT NULL,
     version INTEGER NOT NULL,
     deleted INTEGER
   );
   CREATE INDEX entities_type ON entities(type);
   CREATE TABLE links (
     src TEXT NOT NULL,
     field TEXT NOT NULL,
     dst TEXT NOT NULL,
     pos INTEGER NOT NULL,
     PRIMARY KEY (src, field, pos)
   );
   CREATE INDEX links_dst ON links(dst);
   CREATE TABLE field_prov (
     entity TEXT NOT NULL,
     field TEXT NOT NULL,
     label TEXT NOT NULL,
     op INTEGER NOT NULL,
     PRIMARY KEY (entity, field)
   );
   CREATE TABLE ops (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     at INTEGER NOT NULL,
     actor TEXT NOT NULL,
     device TEXT,
     run TEXT,
     kind TEXT NOT NULL,
     target TEXT NOT NULL,
     before TEXT,
     after TEXT,
     label TEXT,
     undoes INTEGER
   );
   CREATE INDEX ops_run ON ops(run);
   CREATE INDEX ops_target ON ops(target);
   CREATE UNIQUE INDEX ops_undoes ON ops(undoes) WHERE undoes IS NOT NULL;
   CREATE VIRTUAL TABLE entities_fts USING fts5(entity UNINDEXED, title, text);`,
  // 2: the agent's journal (journal.ts): runs, their steps and model calls, proposals,
  // confirmations and daily budgets.
  `CREATE TABLE runs (
     id TEXT PRIMARY KEY,
     turn TEXT,
     origin TEXT NOT NULL,
     device TEXT,
     status TEXT NOT NULL,
     plan TEXT,
     started INTEGER NOT NULL,
     finished INTEGER
   );
   CREATE TABLE run_steps (
     run TEXT NOT NULL,
     seq INTEGER NOT NULL,
     step TEXT NOT NULL,
     kind TEXT NOT NULL,
     decision TEXT NOT NULL,
     rule TEXT,
     detail TEXT,
     at INTEGER NOT NULL,
     PRIMARY KEY (run, seq)
   );
   CREATE TABLE model_calls (
     run TEXT NOT NULL,
     role TEXT NOT NULL,
     provider TEXT NOT NULL,
     model TEXT NOT NULL,
     prompt_hash TEXT NOT NULL,
     request TEXT,
     response TEXT,
     usage TEXT,
     at INTEGER NOT NULL
   );
   CREATE INDEX model_calls_run ON model_calls(run);
   CREATE TABLE proposals (
     id TEXT PRIMARY KEY,
     run TEXT NOT NULL,
     tool TEXT NOT NULL,
     args TEXT NOT NULL,
     view TEXT,
     sources TEXT,
     status TEXT NOT NULL,
     created INTEGER NOT NULL,
     decided INTEGER
   );
   CREATE TABLE confirmations (
     id TEXT PRIMARY KEY,
     run TEXT NOT NULL,
     tool TEXT NOT NULL,
     hash TEXT NOT NULL,
     view TEXT,
     expires INTEGER NOT NULL,
     used INTEGER
   );
   CREATE TABLE budgets (
     day TEXT NOT NULL,
     key TEXT NOT NULL,
     n REAL NOT NULL,
     PRIMARY KEY (day, key)
   );`,
  // 3: what the models may see of each type (the owner's choice, never the agent's; docs/nucleo.md 7.3).
  `CREATE TABLE ai_access (
     type TEXT PRIMARY KEY,
     level TEXT NOT NULL CHECK (level IN ('visible', 'opaque', 'hidden')),
     at INTEGER NOT NULL,
     by TEXT
   );`,
  // 4: settings of the user's extensions and their working state (docs/extensiones.md 4): kept here, in the
  // user's own store, but outside the operation log (a mailbox cursor moving every few minutes is not a
  // change to undo); not readable by readQuery. Secrets are stored sealed with the user's data key.
  `CREATE TABLE settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated INTEGER NOT NULL
   );`,
  // 5: the vault's zones moved into Boni (types no model may ever see, set by the import the owner runs and never
  // lowered) and attachments by content (a `file` value is the sha256 of a row here; immutable, outside the log
  // and out of readQuery's reach).
  `CREATE TABLE zones (
     type TEXT PRIMARY KEY,
     zone TEXT NOT NULL CHECK (zone IN ('restricted', 'private')),
     at INTEGER NOT NULL,
     by TEXT
   );
   CREATE TABLE files (
     sha256 TEXT PRIMARY KEY,
     mime TEXT NOT NULL,
     size INTEGER NOT NULL,
     data BLOB NOT NULL,
     at INTEGER NOT NULL
   );`,
  // 6: four levels of protection (decided 2026-10-22): "hidden" becomes "restricted" (closed to the models; one
  // conversation may open it), "private" is closed and locked. A zone's collections take its level; the zone
  // table stays as where each came from.
  `CREATE TABLE ai_access_new (
     type TEXT PRIMARY KEY,
     level TEXT NOT NULL CHECK (level IN ('visible', 'opaque', 'restricted', 'private')),
     at INTEGER NOT NULL,
     by TEXT
   );
   INSERT INTO ai_access_new (type, level, at, by)
     SELECT type, CASE level WHEN 'hidden' THEN 'restricted' ELSE level END, at, by FROM ai_access;
   INSERT INTO ai_access_new (type, level, at, by)
     SELECT type, zone, at, by FROM zones WHERE true
     ON CONFLICT (type) DO UPDATE SET level = excluded.level, at = excluded.at, by = excluded.by;
   DROP TABLE ai_access;
   ALTER TABLE ai_access_new RENAME TO ai_access;`,
  // 7: a part of a collection with its own level (decided 2026-10-22): the rows that match a filter (Notion's
  // rules, as JSON) are seen by the models at that level instead of the collection's.
  `CREATE TABLE ai_rules (
     id TEXT PRIMARY KEY,
     type TEXT NOT NULL,
     filter TEXT NOT NULL,
     level TEXT NOT NULL CHECK (level IN ('visible', 'opaque', 'restricted', 'private')),
     at INTEGER NOT NULL,
     by TEXT
   );`,
  // 8: what the owner changed when accepting a proposal (decided 2026-10-23: a corrected title or collection is a
  // prediction error the reviewer learns from).
  `ALTER TABLE proposals ADD COLUMN edits TEXT;`,
  // 9: questions Boni asks the owner with no turn of his (decided 2026-10-24: the panel of requests). A background run that
  // reaches an `ask` waits here, its state saved, and goes on when he answers, also after a restart; unanswered, it
  // expires (7 days) and ends having done nothing more.
  `CREATE TABLE requests (
     id TEXT PRIMARY KEY,
     run TEXT NOT NULL,
     view TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'expired', 'dismissed')),
     created INTEGER NOT NULL,
     expires INTEGER NOT NULL,
     decided INTEGER,
     answer TEXT
   );
   CREATE INDEX requests_status ON requests(status);
   CREATE TABLE waiting_runs (
     run TEXT PRIMARY KEY,
     state TEXT NOT NULL,
     saved INTEGER NOT NULL
   );`,
  // 10: the audit (decided 2026-10-24; audit.ts): who did what and saw what, models above all. Every operation says
  // who made it (`by`) and in which action, and is chained by hash; actions and what each saw (ids, never values),
  // chained too; each entity's system columns. Existing operations are chained and their entities' columns filled
  // from the history, in code.
  (db) => {
    db.exec(`ALTER TABLE ops ADD COLUMN by TEXT;
     ALTER TABLE ops ADD COLUMN action INTEGER;
     ALTER TABLE ops ADD COLUMN hash TEXT;
     CREATE INDEX ops_at ON ops(at);
     CREATE TABLE actions (
       seq INTEGER PRIMARY KEY AUTOINCREMENT,
       at INTEGER NOT NULL,
       by TEXT NOT NULL,
       run TEXT,
       tool TEXT NOT NULL,
       target TEXT,
       decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
       rule TEXT,
       call INTEGER,
       result TEXT,
       hash TEXT NOT NULL
     );
     CREATE INDEX actions_at ON actions(at);
     CREATE INDEX actions_run ON actions(run);
     CREATE INDEX actions_by ON actions(by, at);
     CREATE TABLE access (
       action INTEGER NOT NULL,
       entity TEXT NOT NULL,
       type TEXT NOT NULL,
       version INTEGER NOT NULL,
       fields TEXT NOT NULL,
       shapes TEXT NOT NULL,
       body TEXT CHECK (body IN ('text', 'shape')),
       files TEXT NOT NULL,
       PRIMARY KEY (action, entity)
     );
     CREATE INDEX access_entity ON access(entity, action);
     CREATE INDEX access_type ON access(type, action);
     CREATE TABLE entity_meta (
       entity TEXT PRIMARY KEY,
       created_by TEXT,
       updated_by TEXT,
       editors TEXT NOT NULL DEFAULT '[]',
       viewers TEXT NOT NULL DEFAULT '[]',
       seen_at INTEGER,
       seen_by TEXT
     );`);
    chainExisting(db);
  },
  // 11: the decisions Boni takes for the owner (docs/fiabilidad.md): each with its area, its cost class, its confidence,
  // the way out it took, and, once the owner decided, whether it was right. What the Registro counts per area, and what
  // moves an area's thresholds and its «Solo».
  `CREATE TABLE decisions (
     id TEXT PRIMARY KEY,
     run TEXT NOT NULL,
     area TEXT NOT NULL,
     cost TEXT NOT NULL CHECK (cost IN ('A', 'B', 'C')),
     p REAL NOT NULL,
     outcome TEXT NOT NULL CHECK (outcome IN ('do', 'ask', 'nothing')),
     detail TEXT,
     at INTEGER NOT NULL,
     result TEXT CHECK (result IN ('right', 'wrong')),
     result_at INTEGER
   );
   CREATE INDEX decisions_run ON decisions(run);
   CREATE INDEX decisions_area ON decisions(area, at);`,
  // 12: what a proposal said before a reply in the same thread of mail changed it (task 46): the earlier proposal
  // gives way (stale) and the new one keeps its day and hours, so the card can say «Antes: …».
  "ALTER TABLE proposals ADD COLUMN before TEXT",
  // 13: the model calls by when (task 43). Boni's own records and the day's spending read the last days' calls on
  // every first pass; with no index on `at` that scanned the whole table, every row carrying its request and its
  // response (4.5 s on the NAS at start-up, 2026-11-04). The index carries the light columns those reads take, so
  // they never touch a row. Building it once reads the table whole: the first start after it takes a few seconds.
  "CREATE INDEX model_calls_at ON model_calls(at, run, role, provider, model, usage)",
  // 14: the activity per quarter of an hour, actor and collection, kept as it grows (task 43): Boni's «Actividad»
  // summed the whole audit (400 days of reads, one row per entity seen) on every start, 1 to 10 s on the NAS by the
  // disk's cache; now the sum lives here, brought up to date from the cursor on, and a start reads it in milliseconds.
  // The first call after this fills it once from the whole audit (the old first pass, for the last time).
  `CREATE TABLE activity_q (
     q INTEGER NOT NULL,
     by TEXT NOT NULL,
     type TEXT NOT NULL,
     reads INTEGER NOT NULL DEFAULT 0,
     writes INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (q, by, type)
   ) WITHOUT ROWID;
   CREATE TABLE activity_cursor (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     action INTEGER NOT NULL,
     op INTEGER NOT NULL
   );`,
  // 15: a run's proposals by their run («Recorrido», task 52): read per run, never the whole table.
  "CREATE INDEX proposals_run ON proposals(run)",
  // 16: flows (docs/flujos.md, F1): a plan with a trigger kept as data, a row per version, the latest one current;
  // and which flow and version a run executed, with the record that triggered it (a mail's id: the flow's plan
  // names it `$mail`, so the plan no longer carries it).
  `CREATE TABLE flows (
     id TEXT NOT NULL,
     version INTEGER NOT NULL,
     name TEXT NOT NULL,
     trigger TEXT NOT NULL,
     inputs TEXT NOT NULL,
     plan TEXT NOT NULL,
     layout TEXT,
     by TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 1,
     hash TEXT NOT NULL,
     created INTEGER NOT NULL,
     PRIMARY KEY (id, version)
   );
   ALTER TABLE runs ADD COLUMN flow TEXT;
   ALTER TABLE runs ADD COLUMN flow_version INTEGER;
   ALTER TABLE runs ADD COLUMN input TEXT;
   CREATE INDEX runs_flow ON runs(flow, started);`,
  // 17: a flow the user deleted (docs/flujos.md, F2): its versions stay (its runs name them), the list leaves it out.
  "ALTER TABLE flows ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0",
  // 18: the proposal an «accepted» run applied («¿De dónde viene?», docs/sistema.md §4.4): from a record to the run
  // that proposed it.
  "ALTER TABLE runs ADD COLUMN proposal TEXT",
  // 19: the step of its run a model answered in, so each step of a flow says its calls and their cost (docs/sistema.md
  // §4.4); null for a planner's call and for those before 2026-11-06.
  "ALTER TABLE model_calls ADD COLUMN step TEXT",
  // 20: each step's calls counted from an index, never from the rows with their texts (A-15): the map and a flow's
  // page ask it on every request.
  "CREATE INDEX model_calls_step ON model_calls(run, step, usage) WHERE step IS NOT NULL",
  // 21: a flow's draft (docs/flujos.md §6, decision 6; task 80): what the editor changed since the version it started
  // from (`base`), one per flow, kept until «Guardar» makes it a version or «Descartar» drops it. Nothing runs it.
  `CREATE TABLE flow_drafts (
     id TEXT PRIMARY KEY,
     base INTEGER NOT NULL,
     trigger TEXT NOT NULL,
     plan TEXT NOT NULL,
     device TEXT,
     updated INTEGER NOT NULL
   )`,
  // 22: a file kept in parts as it arrives (a file dropped on Boni's window, up to 1 GB; docs/sistema.md §4.7, A-24):
  // never whole in memory, and each part below SQLite's limit for one value. `files.parts` says how many it has; a
  // file with none keeps its bytes in `files.data`, as before. An upload not finished has parts named `up-…`.
  `CREATE TABLE file_parts (
     sha256 TEXT NOT NULL,
     n INTEGER NOT NULL,
     data BLOB NOT NULL,
     PRIMARY KEY (sha256, n)
   );
   ALTER TABLE files ADD COLUMN parts INTEGER NOT NULL DEFAULT 0;`,
  // 23: the storage figures kept as they grow (task 107): summing the history, the audit and the models' calls read
  // those tables whole on every «Todas las páginas», and on the NAS that held the server 40 s. Now each part's sum
  // lives here with the last row it counted (`upto`: an operation's or an action's seq, a call's rowid), and the
  // history per record; a request adds only what came after. Those tables only ever grow (nothing deletes from them),
  // so a row once counted stays counted. The first request after this fills it once, a slice at a time. The files'
  // sizes are summed from an index of their own: each file's row sits on a page of its own between its bytes, so
  // summing them from the table was one read of the disk per file.
  `CREATE INDEX files_size ON files(size);
   CREATE TABLE storage_sums (
     part TEXT PRIMARY KEY,
     upto INTEGER NOT NULL,
     rows INTEGER NOT NULL,
     bytes INTEGER NOT NULL
   ) WITHOUT ROWID;
   CREATE TABLE storage_history (
     target TEXT PRIMARY KEY,
     bytes INTEGER NOT NULL
   ) WITHOUT ROWID;`,
  // 24: the same activity as migration 14 per UTC day (`day`: days since 1970), kept with it as it grows (task 108):
  // «Todas las páginas» counts thirty days of it on every open, and per quarter that is thousands of rows (each
  // quarter has a row per actor and collection). Filled here once from the quarters already kept, which stay as they
  // are; from then on the catch-up adds what is new to both. And the runs by when they started, with their origin, so
  // the requests of a period are counted from the index: counting them read every run whole, plan and all.
  `CREATE INDEX runs_started ON runs(started, origin);
   CREATE TABLE activity_d (
     day INTEGER NOT NULL,
     by TEXT NOT NULL,
     type TEXT NOT NULL,
     reads INTEGER NOT NULL DEFAULT 0,
     writes INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, by, type)
   ) WITHOUT ROWID;
   INSERT INTO activity_d (day, by, type, reads, writes)
     SELECT q / 96, by, type, sum(reads), sum(writes) FROM activity_q GROUP BY q / 96, by, type;`,
  // 25: «Automatizaciones» (docs/automatizaciones.md §7, F14b): an automation, its draft, where its boxes are and the
  // last test of each step, its rows 50 to a chunk (automations.ts).
  AUTOMATIONS_MIGRATION,
  // 26: an automation's trigger kept beside its name at each save, for the list's «Se inicia» (AU-61).
  automationsTriggerMigration,
  // 27: an automation's versions, which one runs and its switch (F14d, AU-95, AU-194).
  automationsVersionsMigration,
  // 28: an automation's runs, each step's record and rows, and what is pinned on its draft (F14d S2, AU-99, AU-93).
  AUTOMATION_RUNS_MIGRATION,
  // 29: a «Programada»'s hours in a column, where they count from, and each scheduled run's hour (F14d S3, AU-114).
  automationsScheduleMigration,
  // 30: what a run told, when its steps were let go, and the list's counts by a table (F14d S4, AU-102, AU-103, AU-61).
  automationRunsKeepMigration,
  // 31: where each record's entry in the search index is (task 137). `entity` is UNINDEXED in FTS5, so deleting a
  // record's entry by it read the whole index on every write; a write now finds the entry by its rowid. One pass over
  // the index in SQLite, nothing read into memory; an entity found twice (none should be) keeps its newest entry. It
  // can run again over itself (a test replays migrations from 23): the map is made again from the index.
  `CREATE TABLE IF NOT EXISTS fts_rows (entity TEXT PRIMARY KEY, rid INTEGER NOT NULL) WITHOUT ROWID;
   DELETE FROM fts_rows;
   INSERT INTO fts_rows (entity, rid) SELECT entity, max(rowid) FROM entities_fts GROUP BY entity;
   DELETE FROM entities_fts WHERE rowid NOT IN (SELECT rid FROM fts_rows);`,
  // 32: what a run that waits for the owner's answer keeps to go on (F15 S2, AU-203): its execution, its limit, its
  // answers so far (automationRuns.ts).
  AUTOMATION_RUN_WAITS_MIGRATION,
  // 33: the decisions of a few days, by when they were taken (F15 S3, AU-207): once a day the server judges what a
  // run saved in the last 7 days by what the owner's hand did since, reading only those, never an area whole.
  `CREATE INDEX IF NOT EXISTS decisions_at ON decisions(at);`,
  // 34: a card of a waiting run the owner cancelled ends as `cancelled`, apart from one past its limit (`expired`): decision
  // 27 of docs/automatizaciones.md §10. SQLite cannot change a CHECK, so the table is made again with its rows.
  `CREATE TABLE requests_new (
     id TEXT PRIMARY KEY,
     run TEXT NOT NULL,
     view TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'expired', 'dismissed', 'cancelled')),
     created INTEGER NOT NULL,
     expires INTEGER NOT NULL,
     decided INTEGER,
     answer TEXT
   );
   INSERT INTO requests_new (id, run, view, status, created, expires, decided, answer)
     SELECT id, run, view, status, created, expires, decided, answer FROM requests;
   DROP TABLE requests;
   ALTER TABLE requests_new RENAME TO requests;
   CREATE INDEX requests_status ON requests(status);`,
  // 35: flows of before made automations (F16 S1, AU-225 to AU-228): what each conversion did, «Convertida» on a
  // version, «De antes» on a run (conversions.ts). Nothing of the flows is changed or deleted.
  conversionsMigration,
  // 36: «Convertir otra vez» leaves the automation's switch as it was when it went back (F16 P1, conversions.ts).
  conversionsWasOn,
  // 37: what the app asks on opening, on a page and in «Mis datos» found by an index, never by reading a growing
  // table whole (task 168, A-47): the runs' last finish (`lastRun`, asked on every request over Boni's own records,
  // read every plan on the owner's server: 17.6 s), the runs that changed since a mark (`runsSince`), the readings of a
  // period (`countActions`: tool, instant and actor in the index, counted without the actions), and the proposals
  // by state and by date (the Bandeja's pending ones, «Mis datos»'s figures).
  // The runs remade with their plan last and its gist before it (task 168): SQLite reads a row's columns in order and
  // walks a long value's overflow pages to reach what follows it, so a run's start, finish or input read the plan too.
  `DROP TABLE IF EXISTS runs_lean;
   CREATE TABLE runs_lean (
     id TEXT PRIMARY KEY,
     turn TEXT,
     origin TEXT NOT NULL,
     device TEXT,
     status TEXT NOT NULL,
     started INTEGER NOT NULL,
     finished INTEGER,
     flow TEXT,
     flow_version INTEGER,
     input TEXT,
     proposal TEXT,
     gist TEXT,
     plan TEXT
   );
   INSERT INTO runs_lean (rowid, id, turn, origin, device, status, started, finished, flow, flow_version, input,
     proposal, gist, plan)
     SELECT rowid, id, turn, origin, device, status, started, finished, flow, flow_version, input, proposal,
       ${gistSql("plan")}, plan FROM runs;
   DROP TABLE runs;
   ALTER TABLE runs_lean RENAME TO runs;
   CREATE INDEX runs_flow ON runs(flow, started);
   CREATE INDEX runs_started ON runs(started, origin);
   CREATE INDEX runs_finished ON runs(finished);
   CREATE INDEX IF NOT EXISTS actions_tool ON actions(tool, at, by);
   CREATE INDEX IF NOT EXISTS proposals_status ON proposals(status, created);
   CREATE INDEX IF NOT EXISTS proposals_created ON proposals(created, status);`,
  // Files on disk (docs/datos.md, D1): each row says where its bytes are (`disk`: 0 not there, 1 written with its
  // hash compared, 2 read again and found whole, -1 damaged; `inside`: its bytes still in SQLite) and since when no
  // record cites it (`unref`, DT-03). `file_store` keeps the move's phase (files.ts): a store with files starts it
  // with them inside, an empty one has them on disk from its start.
  // Run again by a test that rewinds `user_version`, it adds only what is not there.
  (db) => {
    const cols = new Set(
      (db.prepare("SELECT name FROM pragma_table_info('files')").all() as { name: string }[]).map(
        (c) => c.name,
      ),
    );
    if (!cols.has("disk")) db.exec("ALTER TABLE files ADD COLUMN disk INTEGER NOT NULL DEFAULT 0");
    if (!cols.has("inside"))
      db.exec("ALTER TABLE files ADD COLUMN inside INTEGER NOT NULL DEFAULT 1");
    if (!cols.has("unref")) db.exec("ALTER TABLE files ADD COLUMN unref INTEGER");
    // What the move, the sweep and the storage figures read of each file, in an index of its own: a row read from the
    // table walks its blob's pages to reach the columns added after it (task 168), 413 MB for every pass.
    db.exec(`DROP INDEX IF EXISTS files_size;
      CREATE INDEX IF NOT EXISTS files_meta ON files(sha256, mime, size, parts, disk, inside, unref);
      CREATE TABLE IF NOT EXISTS file_store (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      INSERT OR IGNORE INTO file_store (k, v)
        SELECT 'phase', CASE WHEN EXISTS (SELECT 1 FROM files) THEN 'blobs' ELSE 'disk' END;`);
  },
  // The records and their history remade with their long values last (task 173, A-49), as the runs were (task 168):
  // a record's text came before its instants, version and trash mark, and a change's values before its actor, its
  // action, what it undoes and its hash. SQLite reads a row's columns in order and walks a long value's overflow pages
  // to reach what follows it, so listing a collection, counting it, finding a record by the search index or asking
  // whether a change was undone read every text or value too (on the owner's server, 27.5 s with the thread held for one
  // automation's search of a collection). Each keeps its rowid (A-48 orders by it) and each change its number; the
  // changes' counter goes on from where it was. A collection's index now holds the trash mark and the creation
  // instant too, so a collection is counted from the index alone and its records come in their order from it, never
  // sorted with their values. The runs' index by their start holds their id, so Boni's map finds a period's notices
  // without reading the runs; the proposals have an index by when they were decided («Mis datos», the map). Run again
  // over itself, it copies the tables as they are.
  (db) => {
    const counter = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'ops'").get() as
      | { seq: number }
      | undefined;
    db.exec(`DROP TABLE IF EXISTS entities_lean;
      CREATE TABLE entities_lean (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        created INTEGER NOT NULL,
        updated INTEGER NOT NULL,
        version INTEGER NOT NULL,
        deleted INTEGER,
        vals TEXT NOT NULL,
        body TEXT
      );
      INSERT INTO entities_lean (rowid, id, type, created, updated, version, deleted, vals, body)
        SELECT rowid, id, type, created, updated, version, deleted, vals, body FROM entities;
      DROP TABLE entities;
      ALTER TABLE entities_lean RENAME TO entities;
      CREATE INDEX entities_type ON entities(type, deleted, created);
      DROP TABLE IF EXISTS ops_lean;
      CREATE TABLE ops_lean (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        actor TEXT NOT NULL,
        device TEXT,
        run TEXT,
        by TEXT,
        action INTEGER,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        undoes INTEGER,
        hash TEXT,
        label TEXT,
        before TEXT,
        after TEXT
      );
      INSERT INTO ops_lean (seq, at, actor, device, run, by, action, kind, target, undoes, hash, label, before, after)
        SELECT seq, at, actor, device, run, by, action, kind, target, undoes, hash, label, before, after FROM ops;
      -- Every change copied, the old table set aside and dropped: no row of the history is lost (A-28; the store's
      -- test compares them all).
      DROP TABLE IF EXISTS ops_old;
      ALTER TABLE ops RENAME TO ops_old;
      ALTER TABLE ops_lean RENAME TO ops;
      DROP TABLE ops_old;
      CREATE INDEX ops_run ON ops(run);
      CREATE INDEX ops_target ON ops(target);
      CREATE UNIQUE INDEX ops_undoes ON ops(undoes) WHERE undoes IS NOT NULL;
      CREATE INDEX ops_at ON ops(at);
      DROP INDEX IF EXISTS runs_started;
      CREATE INDEX runs_started ON runs(started, origin, id);
      CREATE INDEX IF NOT EXISTS proposals_decided ON proposals(decided, run, status);`);
    if (counter) {
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'ops'").run();
      db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('ops', ?)").run(
        Math.max(
          counter.seq,
          (db.prepare("SELECT coalesce(max(seq), 0) AS n FROM ops").get() as { n: number }).n,
        ),
      );
    }
  },
  // The deletions among the operations and the model calls that failed among the actions, for Boni's «Actividad» and
  // «Llamadas a modelos» (task 225): few rows of tables that grow whole, read by an index of only them.
  `CREATE INDEX IF NOT EXISTS ops_erased ON ops(at) WHERE kind = 'delete';
   CREATE INDEX IF NOT EXISTS actions_failed ON actions(at)
     WHERE tool >= 'model.' AND tool < 'model/' AND json_extract(result, '$.error') IS NOT NULL;`,
  // A call answered by another model than the one chosen, whose provider refused the account (task 133): which one it
  // was and why, `{ of, why }`. None in the calls of before. Made only if it is not there: a test rewinds the version.
  (db) => {
    const has = (db.prepare("PRAGMA table_info(model_calls)").all() as { name: string }[]).some(
      (c) => c.name === "instead",
    );
    if (!has) db.exec("ALTER TABLE model_calls ADD COLUMN instead TEXT");
    // What a conversation reads of each of its turns when it opens: from here, never the calls with their texts (A-15).
    db.exec(
      "CREATE INDEX IF NOT EXISTS model_calls_instead ON model_calls(run, model, instead) WHERE instead IS NOT NULL",
    );
  },
  // What automations show in his pages' blocks, and the button of a page a run was started by (task 087, F17).
  pageShownMigration,
  // The history as facts (docs/datos.md §4.3, phase D2): the tables only; the store moves its own while it serves.
  historyMigration,
  // «Funciones»: the code with a name his automations call (task 089, F19).
  SAVED_FUNCTIONS_MIGRATION,
  // The packages installed in «Automatizaciones» (task 089, F19).
  AUTOMATION_PACKAGES_MIGRATION,
  // Who reaches what: the actors and their permissions (docs/datos.md §4.5, phase D4).
  accessMigration,
  // What «Buscar» finds of a record by the rule of task 274: since task 310 every record is indexed again while the
  // server answers (the last one below), so there is nothing left to do here.
  "",
  // What Boni records by itself, in series (docs/datos.md §4.6, phase D5).
  OBSERVATIONS_MIGRATION,
  // The parts of a collection with a level of their own for an actor (docs/datos.md §6.6, task 283).
  partsMigration,
  // The kinds a rule's columns had when it was set (docs/datos.md §6.6, task 298): `openUserStore` fills those of before.
  // It may run again on a database that has it: a test rewinds the version.
  (db) => {
    const has = db
      .prepare("SELECT 1 FROM pragma_table_info('ai_rules') WHERE name = 'kinds'")
      .get();
    if (!has) db.exec("ALTER TABLE ai_rules ADD COLUMN kinds TEXT");
  },
  // For which version of its record each entry of the search index was made (D-93, task 310).
  searchSaidMigration,
  // By which rule each was made, and the conversation of a turn's (D-93, task 333).
  searchRuleMigration,
  // The titles each record has had, made from the history as they are asked for (D-71, task 341).
  FORMER_TITLES_MIGRATION,
  // The writes of a device that are over, for one that comes late to do nothing (D-119, task 368).
  SETTLED_WRITES_MIGRATION,
  // When an automation was deleted, for «Papelera» (D-145, task 392).
  automationsDeletedAtMigration,
  // The fields a guest sees of a collection shared with them (docs/datos.md §12.3, D-139, task 385).
  shareMigration,
  // The places with a name out of the series and into a list of the account (D-179, task 425); `openObservations` takes them.
  placesMigration,
];

const versionOf = (db: DatabaseSync): number =>
  (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

/**
 * Whether a connection opened only to read, which migrates nothing, can read the database: at this code's version or a
 * newer one, which is what an earlier server finds after going back to it. The server itself opens that one the same.
 */
export const migrated = (db: DatabaseSync): boolean => versionOf(db) >= MIGRATIONS.length;

export function migrate(db: DatabaseSync): void {
  const version = versionOf(db);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      const m = MIGRATIONS[v] as string | ((db: DatabaseSync) => void);
      if (typeof m === "string") db.exec(m);
      else m(db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      if (db.isTransaction) db.exec("ROLLBACK"); // on a full disk SQLite has already gone back by itself
      throw e;
    }
  }
}
