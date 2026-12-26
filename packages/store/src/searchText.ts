/**
 * The search index of the store (the owner's «Buscar», an assistant's search): what it keeps of a record, how it is
 * asked, and how the records kept from before a change of the rule are indexed again beside the server (`indexing`).
 * The rule, which a device's copy shares, is `searchText` and `soughtIn` in packages/entities (D-93).
 */
import { DatabaseSync } from "node:sqlite";
import {
  conversationOf,
  type Entity,
  foldedText,
  isTurn,
  matching,
  optionsNamed,
  optionWord,
  searchText,
  soughtIn,
  type TypeDef,
  type Value,
} from "@boni/entities";

/** What of a record its entry is made from. */
type SaidOf = Pick<Entity, "id" | "type" | "version" | "values" | "body" | "deleted">;

const titleOf = (def: TypeDef, e: SaidOf) => {
  const title = e.values[def.titleField];
  return typeof title === "string" ? title : "";
};
/** What the index keeps of a record besides its title: its options by their ids (`optionWord`), never by a name. */
const indexed = (def: TypeDef, e: SaidOf) =>
  searchText(def, e.values, e.body, (f, id) => optionWord(f.id, id));

/**
 * What a text sought asks of the index, every word quoted (never FTS syntax). Null when it has no word. `types`: those
 * looked among; a word that starts one in an option's name asks for that option too, by the name it has now.
 */
export function searchTerms(text: string, types: readonly TypeDef[]): string | null {
  const start = (word: string) => `"${word}"*`;
  const named = optionsNamed(types);
  const any = (starts: readonly string[], options: readonly string[]) => {
    const all = [...starts.map(start), ...options.map((o) => `"${o}"`)];
    return all.length > 1 ? `(${all.join(" OR ")})` : all.join("");
  };
  const terms = soughtIn(text).map(({ each, ways }) => {
    const all = each.map((w) => any([w.word, ...w.also], named([w.word, ...w.also]))).join(" AND ");
    return ways.length ? `((${all}) OR ${any(ways, named(ways))})` : all;
  });
  return terms.length ? terms.join(" AND ") : null;
}

/** Whether a text has what is sought, as the index would say: for one the index does not keep apart. */
export const saysIt = (asked: string, text: string): boolean =>
  matching(asked)?.(foldedText(text)) ?? true;

/**
 * Every record's entry says for which version of the record it was made (`fts_rows.said`); none, it is to be made again
 * (`indexing`). A server from before writes a record's entry by its own rule and says nothing: the trigger sees the
 * version go on without it, so after going back to one and coming forward again only what it wrote is indexed again.
 * It may run again on a database that has it: a test rewinds the version.
 */
export function searchSaidMigration(db: DatabaseSync): void {
  const has = db.prepare("SELECT 1 FROM pragma_table_info('fts_rows') WHERE name = 'said'").get();
  if (!has) db.exec("ALTER TABLE fts_rows ADD COLUMN said INTEGER");
  db.exec(`CREATE INDEX IF NOT EXISTS fts_rows_old ON fts_rows(entity) WHERE said IS NULL;
    CREATE TRIGGER IF NOT EXISTS entities_said AFTER UPDATE ON entities
      WHEN NEW.version IS NOT (SELECT said FROM fts_rows WHERE entity = NEW.id)
      BEGIN UPDATE fts_rows SET said = NULL WHERE entity = NEW.id; END;`);
}

/**
 * The rule the entries are made by. A change of what `searchText` says is a new number here and a migration that runs
 * `searchRuleMigration` again.
 */
const RULE = 2;
/** An entry of another rule, or of another version of its record: its index (`fts_rows_stale`) is asked by these words. */
const STALE = `made IS NOT '${RULE}:' || coalesce(said, '')`;

/**
 * Each entry says too by which rule it was made (`made`, «rule:version»), and a turn's, its conversation (`talk`), so
 * those that say a word are known without reading a turn (task 333). A server from before writes `said` and not
 * `made`: after going back to one and coming forward again, what it wrote is indexed again, as `STALE` finds. Nothing
 * is written here but the column's name and an index of small rows: the entries are made again beside the server.
 * It may run again on a database that has it: a test rewinds the version.
 */
export function searchRuleMigration(db: DatabaseSync): void {
  const has = db.prepare("SELECT 1 FROM pragma_table_info('fts_rows') WHERE name = 'made'").get();
  if (!has)
    db.exec("ALTER TABLE fts_rows ADD COLUMN made TEXT; ALTER TABLE fts_rows ADD COLUMN talk TEXT");
  db.exec(`DROP INDEX IF EXISTS fts_rows_stale;
    CREATE INDEX fts_rows_stale ON fts_rows(entity) WHERE ${STALE};
    CREATE INDEX IF NOT EXISTS fts_rows_talk ON fts_rows(rid, talk, entity) WHERE talk IS NOT NULL;`);
}

/** The entries of the index, as the store writes them. */
export interface SearchIndex {
  /** Before a record's row is written: its entry will be of that version. */
  writing(e: SaidOf): void;
  /** Its title and what it says; of one in the trash, or with no collection, nothing. Inside a transaction. */
  put(e: SaidOf, def: TypeDef | undefined): void;
}

export function searchIndex(db: DatabaseSync): SearchIndex {
  // A record's entry is found by its rowid (`fts_rows`, migration 31): FTS5 does not key `entity`, so finding it by that
  // column read the whole index and a write cost more the more records the store had (task 137). The entry keeps its
  // rowid when it is rewritten.
  const at = (id: string) =>
    (db.prepare("SELECT rid FROM fts_rows WHERE entity = ?").get(id) as { rid: number } | undefined)
      ?.rid;
  const put: SearchIndex["put"] = (e, def) => {
    const rid = at(e.id);
    if (rid !== undefined) db.prepare("DELETE FROM entities_fts WHERE rowid = ?").run(rid);
    if (e.deleted !== undefined || !def) {
      if (rid !== undefined) db.prepare("DELETE FROM fts_rows WHERE entity = ?").run(e.id);
      return;
    }
    const made = db
      .prepare("INSERT INTO entities_fts (rowid, entity, title, text) VALUES (?, ?, ?, ?)")
      .run(rid ?? null, e.id, titleOf(def, e), indexed(def, e));
    if (rid === undefined)
      db.prepare("INSERT INTO fts_rows (entity, rid, said, made, talk) VALUES (?, ?, ?, ?, ?)").run(
        e.id,
        made.lastInsertRowid,
        e.version,
        `${RULE}:${e.version}`,
        talkOf(e),
      );
  };
  return {
    writing: (e) =>
      void db
        .prepare("UPDATE fts_rows SET said = ?, made = ?, talk = ? WHERE entity = ?")
        .run(e.version, `${RULE}:${e.version}`, talkOf(e), e.id),
    put,
  };
}
/** How much of an id says when it was made: its prefix and ten characters of time (`newId`). */
const ID_TIME = 12;

/** The conversation it is a turn of. */
const talkOf = (e: SaidOf) => (isTurn({ id: e.type }) ? conversationOf(e.values) : null);

/**
 * The conversations with a turn that says all that is sought, those said last first, each with the last such turn
 * (task 333). From the index, `fts_rows` and the index of the records' ids alone, so a word that every turn has reads
 * none of them (A-15).
 */
export function talkSaying(
  db: DatabaseSync,
  terms: string,
): { conversation: string; turn: string }[] {
  // An id begins by when it was made, so the last is the last said; of one instant, the last written, never by the
  // id's random tail (A-48). The order written is the record's row: its entry's is new when it is back from the trash.
  // With one max() and nothing else added up, SQLite gives the other columns from the row that has it.
  return (
    db
      .prepare(
        `SELECT r.talk AS conversation, r.entity AS turn,
                max(substr(r.entity, 1, ${ID_TIME}) || printf('%016d', e.rowid)) AS last
         FROM entities_fts f CROSS JOIN fts_rows r INDEXED BY fts_rows_talk CROSS JOIN entities e
         WHERE entities_fts MATCH ? AND r.rid = f.rowid AND r.talk IS NOT NULL AND e.id = r.entity
         GROUP BY r.talk ORDER BY last DESC`,
      )
      .all(terms) as { conversation: string; turn: string }[]
  ).map(({ conversation, turn }) => ({ conversation, turn }));
}

/** How many records wait to be indexed again. */
export const toIndexAgain = (db: DatabaseSync): number =>
  Number(
    (db.prepare(`SELECT count(*) AS n FROM fts_rows WHERE ${STALE}`).get() as { n: number }).n,
  );

/** The most records of one step of `indexing`, however short they are. */
const AT_ONCE = 200;

/**
 * The records of the store at `path` whose entry is of before a change of the rule, or of a server of before it, indexed
 * again through a connection of its own, for a thread that is not the server's: indexing a store whole writes as much as
 * thousands of saves, and each few of them wait for the disk (checkpoint.ts). `step`: some of them, the newest first, for
 * about `ms`, in one transaction; whether any is left. Between two of them whoever saves goes first. No record is
 * written, only its entry, so nothing is told to the devices or kept in the history.
 */
export function indexing(path: string): { step(ms: number): boolean; close(): void } {
  const db = new DatabaseSync(path);
  // Checkpoints are the server's (checkpoint.ts), as is how much of a save a power cut may lose.
  db.exec(
    "PRAGMA busy_timeout = 15000; PRAGMA synchronous = NORMAL; PRAGMA wal_autocheckpoint = 0",
  );
  const index = searchIndex(db);
  const some = (ms: number): boolean => {
    const until = performance.now() + ms;
    const ids = db
      .prepare(`SELECT entity, rid FROM fts_rows WHERE ${STALE} ORDER BY entity DESC LIMIT ?`)
      .all(AT_ONCE) as { entity: string; rid: number }[];
    const types = new Map(
      (db.prepare("SELECT def FROM types").all() as { def: string }[])
        .map((r) => JSON.parse(r.def) as TypeDef)
        .map((t) => [t.id, t]),
    );
    const record = db.prepare(
      "SELECT id, type, version, deleted, vals, body FROM entities WHERE id = ?",
    );
    const entry = db.prepare("SELECT title, text FROM entities_fts WHERE rowid = ?");
    for (const [i, { entity: id, rid }] of ids.entries()) {
      if (i && performance.now() > until) return true;
      const r = record.get(id) as
        | {
            type: string;
            version: number;
            deleted: number | null;
            vals: string;
            body: string | null;
          }
        | undefined;
      const def = r && r.deleted === null ? types.get(r.type) : undefined;
      if (!r || !def) {
        // None should be: an entry of what is not there goes.
        db.prepare("DELETE FROM entities_fts WHERE rowid = ?").run(rid);
        db.prepare("DELETE FROM fts_rows WHERE entity = ?").run(id);
        continue;
      }
      const e: SaidOf = {
        id,
        type: r.type,
        version: r.version,
        values: JSON.parse(r.vals) as Record<string, Value>,
        ...(r.body === null ? {} : { body: r.body }),
      };
      const is = entry.get(rid) as { title: string; text: string } | undefined;
      // One that says the same by the new rule is only read: writing it costs far more.
      if (is?.title !== titleOf(def, e) || is.text !== indexed(def, e)) index.put(e, def);
      index.writing(e);
    }
    return ids.length === AT_ONCE;
  };
  return {
    step(ms) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const more = some(ms);
        db.exec("COMMIT");
        return more;
      } catch (e) {
        if (db.isTransaction) db.exec("ROLLBACK"); // on a full disk SQLite has already gone back by itself
        throw e;
      }
    },
    close: () => db.close(),
  };
}
