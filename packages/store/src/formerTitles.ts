/**
 * The titles each record has had (task 341, D-71), so that a mention `[[Título]]` of before a renaming finds the record
 * it named. Nothing is written in the notes: which record had a title is worked out from the history. `former_titles`
 * is made from the facts (history.ts) and from nothing else: whoever asks brings it up to date first (`learn`), so no
 * write of a record pays for it and what a server from before wrote in between is found too.
 *
 * A title is one as mentions compare them (`plainTitle`). One held for less than a minute names nothing: it is a title
 * on its way while it is typed («Ana» before «Ana García»), and nobody mentioned it.
 *
 * Which column is the title goes by the collection the record was in at each change, as that collection is now: the
 * titles of before one became the daughter of another with a title of its own are not known.
 */
import type { DatabaseSync } from "node:sqlite";
import { plainTitle, type Schema } from "@boni/entities";

/** A title held for less than this was being typed. */
export const HELD_MS = 60_000;
/** The changes of one step: some milliseconds. */
const AT_ONCE = 2000;
/** Of those that had one title, how many are looked at: with two, the person chooses. */
const MOST = 200;
const PAGE = "page";

/** `since`: when it last got it. `until`: when it went; null, it has it. `held`: the longest it kept it, once gone. */
export const FORMER_TITLES_MIGRATION = `CREATE TABLE IF NOT EXISTS former_titles (
     title TEXT NOT NULL, record TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER, held INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (title, record)
   ) WITHOUT ROWID;
   CREATE INDEX IF NOT EXISTS former_titles_of ON former_titles(record);
   CREATE TABLE IF NOT EXISTS former_titles_upto (one INTEGER PRIMARY KEY CHECK (one = 1), change INTEGER NOT NULL);
   INSERT OR IGNORE INTO former_titles_upto (one, change) VALUES (1, 0);`;

/** A record that had a title and has another now. */
export interface Renamed {
  id: string;
  type: string;
  /** What it is called now. */
  title: string;
  /** When the title stopped being its own (epoch ms). */
  until: number;
}

/** The records that had a title and have another now, the last to lose it first. */
export interface TitledBefore {
  renamed: Renamed[];
  /** One in the trash has or had it: a mention may name that one. */
  unsure: boolean;
  /** Part of the history is still to be made facts (history.ts): another may have had it. */
  partial: boolean;
}

export interface FormerTitles {
  /** Some of the changes not looked at yet; whether any is left. */
  learn(schema: Schema): boolean;
  /** Who had this title. */
  of(title: string, schema: Schema): TitledBefore;
  /** What was deleted for good leaves no title (D-73). Inside its transaction. */
  forget(id: string): void;
}

export function formerTitles(
  db: DatabaseSync,
  o: { now: () => number; tx: <T>(fn: () => T) => T },
): FormerTitles {
  const upto = db.prepare("SELECT change FROM former_titles_upto");
  // Only what is facts already: a store still moving from the form of before is looked at as it moves.
  const last = db.prepare("SELECT coalesce(max(seq), 0) AS n FROM changes");
  const written = db.prepare("SELECT coalesce(max(seq), 0) AS n FROM ops");
  const setUpto = db.prepare("UPDATE former_titles_upto SET change = ?");
  const news = db.prepare(
    // A text of 256 characters or more (kinds 2 and 3) is kept in parts: it is no title a mention says, and ends the last.
    `SELECT f.record AS record, f.field AS field, f.change AS change, f.kind AS kind, f.value AS value, o.at AS at,
       e.type AS type
     FROM facts f JOIN entities e ON e.id = f.record JOIN ops o ON o.seq = f.change
     WHERE f.change > ? AND f.change <= ? AND f.field IN (SELECT value FROM json_each(?)) AND f.kind IN (1, 2, 3)
     ORDER BY f.change`,
  );
  /** What a field held before the history tells of it: just before that change, or as it was found (change 0; kind 11, a whole short value). */
  const base = db.prepare(
    `SELECT value FROM facts_base WHERE record = ?1 AND field = ?2 AND change = ?3
     UNION ALL SELECT value FROM facts WHERE record = ?1 AND field = ?2 AND change = 0 AND kind = 11 AND ?3 > 0`,
  );
  /** The collection a record was in at a change: the last said until then, or what the next one says it was before. */
  const inType = db.prepare(
    `SELECT coalesce(
       (SELECT value FROM facts WHERE record = ?1 AND field = '$type' AND change <= ?2 ORDER BY change DESC LIMIT 1),
       (SELECT value FROM facts_base WHERE record = ?1 AND field = '$type' AND change > ?2 ORDER BY change LIMIT 1)
     ) AS type`,
  );
  const typeAt = (r: { record: string; change: number; type: string }): string => {
    const { type } = inType.get(r.record, r.change) as { type: string | null };
    return type === null ? r.type : (JSON.parse(type) as string);
  };
  const purges = db.prepare("SELECT target FROM ops WHERE seq > ? AND seq <= ? AND kind = 'purge'");
  const has = db.prepare(
    "SELECT title, since, held FROM former_titles WHERE record = ? AND until IS NULL",
  );
  const gone = db.prepare(
    "UPDATE former_titles SET until = ?, held = ? WHERE title = ? AND record = ?",
  );
  const drop = db.prepare("DELETE FROM former_titles WHERE title = ? AND record = ?");
  const put = db.prepare(
    `INSERT INTO former_titles (title, record, since) VALUES (?, ?, ?)
     ON CONFLICT (title, record) DO UPDATE SET since = excluded.since, until = NULL`,
  );
  const forget = db.prepare("DELETE FROM former_titles WHERE record = ?");
  const held = db.prepare(
    `SELECT f.record AS id, f.since AS since, f.until AS until, f.held AS held, e.type AS type, e.deleted AS deleted,
       e.vals AS vals
     FROM former_titles f JOIN entities e ON e.id = f.record WHERE f.title = ? ORDER BY f.until DESC, f.record LIMIT ${MOST}`,
  );
  const said = (json: unknown): string => {
    const v = typeof json === "string" ? JSON.parse(json) : null;
    return typeof v === "string" ? plainTitle(v) : "";
  };
  /** The collections whose records a mention may name: the person's, and the pages. */
  const named = (schema: Schema) =>
    Object.values(schema.types).filter((t) => !t.system || t.id === PAGE);

  const step = (schema: Schema): boolean => {
    const from = Number((upto.get() as { change: number }).change);
    const end = Number((last.get() as { n: number }).n);
    const to = Math.min(from + AT_ONCE, end);
    // A server gone back to a copy counts from an earlier change: what is there now is looked at from the start.
    if (end < from) {
      db.exec("DELETE FROM former_titles");
      setUpto.run(0);
      return true;
    }
    if (to === from) return false;
    const titleOf = new Map(named(schema).map((t) => [t.id, t.titleField]));
    const rows = news.all(from, to, JSON.stringify([...new Set(titleOf.values())])) as {
      record: string;
      field: string;
      change: number;
      kind: number;
      value: string | null;
      at: number;
      type: string;
    }[];
    for (const r of rows) {
      if (titleOf.get(typeAt(r)) !== r.field) continue;
      const title = r.kind === 1 ? said(r.value) : "";
      const was = has.get(r.record) as { title: string; since: number; held: number } | undefined;
      if (was?.title === title) continue;
      if (was) {
        const kept = Math.max(was.held, r.at - was.since);
        if (kept < HELD_MS) drop.run(was.title, r.record);
        else gone.run(r.at, kept, was.title, r.record);
      } else {
        // From before the history: since when is not known, and it was not typed a moment ago.
        const b = base.get(r.record, r.field, r.change) as { value: string | null } | undefined;
        const first = b ? said(b.value) : "";
        if (first && first !== title) {
          put.run(first, r.record, 0);
          gone.run(r.at, r.at, first, r.record);
        }
      }
      if (title) put.run(title, r.record, r.at);
    }
    for (const p of purges.all(from, to) as { target: string }[]) forget.run(p.target);
    setUpto.run(to);
    return to < end;
  };

  return {
    learn(schema) {
      // Most of the time there is nothing new: no transaction is opened to find that out.
      const from = Number((upto.get() as { change: number }).change);
      if (Number((last.get() as { n: number }).n) === from) return false;
      return o.tx(() => step(schema));
    },
    of(title, schema) {
      const want = plainTitle(title);
      const kinds = new Map(named(schema).map((t) => [t.id, t]));
      const renamed: Renamed[] = [];
      const partial =
        Number((written.get() as { n: number }).n) > Number((last.get() as { n: number }).n);
      let unsure = false;
      if (!want) return { renamed, unsure, partial };
      for (const r of held.all(want) as {
        id: string;
        since: number;
        until: number | null;
        held: number;
        type: string;
        deleted: number | null;
        vals: string;
      }[]) {
        const def = kinds.get(r.type);
        if (!def) continue;
        if (r.deleted !== null) {
          unsure = true;
          continue;
        }
        const now = JSON.parse(r.vals)[def.titleField];
        const title = typeof now === "string" ? now : "";
        // It has it (again), or its collection's title is another column since.
        if (plainTitle(title) === want) continue;
        if (Math.max(r.held, (r.until ?? o.now()) - r.since) < HELD_MS) continue;
        renamed.push({ id: r.id, type: r.type, title, until: r.until ?? o.now() });
      }
      return { renamed, unsure, partial };
    },
    forget: (id) => void forget.run(id),
  };
}
