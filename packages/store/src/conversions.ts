import type { DatabaseSync } from "node:sqlite";

/**
 * Flows of before made automations (docs/automatizaciones.md AU-150, AU-225 to AU-228; phase F16 S1). What is kept of
 * each conversion, beside the automation it made: one row per flow the conversion reached, with its state, which
 * automation version came from which flow version, how many versions could not be converted, «Lo que cambia» and,
 * for a flow that cannot be converted, why (off since, AU-150). Nothing of the flow is deleted or changed: `flows`, its drafts,
 * `runs` and `run_steps` stay as they are, an archive that `flows()` no longer lists once its flow is converted, and nothing
 * runs (the engine of before is gone, AU-152).
 *
 * The migration (`conversionsMigration`, entry 35 of `MIGRATIONS`; it may run again over itself):
 *
 *   CREATE TABLE flow_conversions (
 *     id TEXT PRIMARY KEY,                -- the flow's id, which is also its automation's (AU-225)
 *     at INTEGER NOT NULL,                -- when it was converted (or last found not convertible)
 *     state TEXT NOT NULL CHECK (state IN ('converted', 'reverted', 'kept')),
 *     changed INTEGER NOT NULL,           -- when the state last changed
 *     versions TEXT NOT NULL,             -- JSON [{ n, flow }]: each automation version and its flow version
 *     skipped INTEGER NOT NULL,           -- versions of before that could not be converted
 *     changes TEXT NOT NULL,              -- JSON: the keys of «Lo que cambia» (`CHANGES` of @boni/agent)
 *     reasons TEXT NOT NULL,              -- JSON: why the version that runs was not converted (state `kept`)
 *     copied INTEGER                      -- when every finished run of before was copied, or null while not yet
 *   ) WITHOUT ROWID;
 *   ALTER TABLE automation_versions ADD COLUMN flow INTEGER;   -- «Convertida»: the flow version it came from
 *   ALTER TABLE automation_runs ADD COLUMN before INTEGER;     -- «De antes»: a run of the flow, as a summary row
 *
 * Entry 36 (`conversionsWasOn`, F16 P1) adds one column:
 *
 *   ALTER TABLE flow_conversions ADD COLUMN was_on INTEGER;   -- while reverted: its switch when it went back
 *
 * States: `converted`, its automation runs; `kept`, the flow's running version could not be converted (its `reasons`):
 * it is off while so (`flowOff`, AU-150), the conversion tries again at the next opening, with a translator that may
 * know more, and it converts born off (AU-225); `reverted`, one that had gone back to the engine of before while there
 * was one: the next opening brings it back to its automation (`reconvertFlow`, AU-152).
 */

export type FlowConversionState = "converted" | "reverted" | "kept";

/** Why a step of a flow's running version has no step yet (`untranslated` of `planToAutomation`). */
export interface ConversionReason {
  step: string;
  what: string;
  reason: string;
}

export interface FlowConversionRow {
  id: string;
  at: number;
  state: FlowConversionState;
  changed: number;
  versions: { n: number; flow: number }[];
  skipped: number;
  changes: string[];
  reasons: ConversionReason[];
  copied: number | null;
}

/** One version of the flow converted: its document as it runs (its `version` is its number), and whose it was. */
export interface AdoptedVersion {
  /** The flow version it came from; null for one of Boni's drawn with no flow of before (AU-152). */
  flow: number | null;
  doc: string;
  hash: string;
  /** The flow version's date and author: «Versiones» shows them as they were (AU-225). */
  at: number;
  by: string;
  names: string;
}

/** What `adoptFlow` writes in one transaction: the automation, its draft, its versions and the conversion's row. */
export interface FlowAdoption {
  id: string;
  /** The flow's author (`user`), and when it was first saved. */
  by: string;
  created: number;
  /** Now. */
  at: number;
  draft: {
    name: string;
    trigger: string | null;
    doc: string;
    device: string | null;
    updated: number;
  };
  /** The versions that could be converted, oldest first; the last is the one that runs. */
  versions: AdoptedVersion[];
  /** On or off, as the flow was. */
  enabled: boolean;
  /** The published version's «Programada» hours (`scheduleColumn`), or null. */
  schedule: string | null;
  /**
   * Where its hours count from (AU-226): when the flow last ran, or when it was saved if it never ran, so the
   * scheduler neither repeats the hour the flow already ran nor skips the next one.
   */
  since: number;
  skipped: number;
  changes: string[];
}

export interface ConversionsJournal {
  /** Every flow the conversion reached, the newest first. */
  flowConversions(): FlowConversionRow[];
  flowConversion(id: string): FlowConversionRow | null;
  /**
   * The flow made an automation, in one transaction (AU-225, AU-228): from the next read `flows()` leaves it out and
   * its automation runs. False, and nothing written, when it was converted before (repeatable: a second opening
   * adds nothing) or when an automation already has its id. One of Boni's with no flow of before (no version of it
   * names one) is made the same way, with no row of conversion.
   */
  adoptFlow(a: FlowAdoption): boolean;
  /**
   * Why a flow of the person's is off while it cannot be converted (AU-150; decided 2026-12-03: off at once): the
   * reasons of its `kept` row when every version of it is the person's, or null when it is not kept. Nothing stored
   * changes for it: its switch stays as he left it. Boni's own flows (a version not the person's) are never off here:
   * their code draws their automations (AU-221).
   */
  flowOff(id: string): ConversionReason[] | null;
  /** The flow's running version could not be converted: its row says why, and it is off while so (`flowOff`). */
  keepFlow(
    id: string,
    at: number,
    k: { reasons: ConversionReason[]; skipped: number; changes: string[] },
  ): void;
  /**
   * A flow that had gone back to the engine of before («Volver al formato anterior», gone with that engine, AU-152)
   * comes back to its automation: its switch as the owner left it when it went back, its hours counting from now. One
   * whose flow got a version meanwhile that its automation does not have comes back off (that version stays in the
   * archive). False when it was not reverted.
   */
  reconvertFlow(id: string, at: number): boolean;
  /**
   * Up to `limit` finished runs of the flow not copied yet, copied as «De antes» rows of its automation (AU-227), with
   * their ids (so «Deshacer lo que hizo» still undoes them); the count copied. At 0 the copy is marked done, unless a
   * run of before has not ended yet (it waits on a question): that one is copied when it has.
   */
  copyBeforeRuns(id: string, limit: number, at: number): number;
}

const j = JSON.stringify;

/** Migration 35 (see the top of this file). */
export function conversionsMigration(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS flow_conversions (
     id TEXT PRIMARY KEY, at INTEGER NOT NULL,
     state TEXT NOT NULL CHECK (state IN ('converted', 'reverted', 'kept')), changed INTEGER NOT NULL,
     versions TEXT NOT NULL, skipped INTEGER NOT NULL, changes TEXT NOT NULL, reasons TEXT NOT NULL, copied INTEGER
   ) WITHOUT ROWID`);
  if (!has(db, "automation_versions", "flow"))
    db.exec("ALTER TABLE automation_versions ADD COLUMN flow INTEGER");
  if (!has(db, "automation_runs", "before"))
    db.exec("ALTER TABLE automation_runs ADD COLUMN before INTEGER");
}

const has = (db: DatabaseSync, table: string, col: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some(
    (c) => c.name === col,
  );

/**
 * Migration 36: the switch of an automation as it was when it went back to its flow, so coming back leaves
 * it as the owner left it (null while converted or kept). Run again over a store that has it (a store set back to an older
 * `user_version`), it adds nothing.
 */
export function conversionsWasOn(db: DatabaseSync): void {
  if (!has(db, "flow_conversions", "was_on"))
    db.exec("ALTER TABLE flow_conversions ADD COLUMN was_on INTEGER");
}

/** Whether a flow id is not converted: `flows()` leaves the converted ones out (journal.ts). */
export const NOT_CONVERTED_SQL =
  "NOT EXISTS (SELECT 1 FROM flow_conversions c WHERE c.id = f.id AND c.state = 'converted')";

/**
 * A finished run of before as a summary row of its automation (AU-227): when, how it ended, how long, which version
 * (the automation version converted from the flow version it ran; null for one that could not be converted), and
 * marked `before`. No steps: those stay in «Registro». `pruned` is set, as a run let go (AU-103): it takes no place
 * among the 100 kept whole. A turn's or a page button's run was started by hand (`user`), one of the scheduler
 * (`background`) at its hour (`schedule`). How it ended is the old engine's fixed code, never data.
 */
const COPY_SQL = `INSERT OR IGNORE INTO automation_runs (id, automation, version, test, state, trigger, fields,
     started_by, device, retry_of, at, started, ended, ms, step, error, line, doc, undone, notice, pruned, slot,
     proposal, before)
   SELECT r.id, r.flow,
     (SELECT v.n FROM automation_versions v WHERE v.id = r.flow AND v.flow = r.flow_version),
     0,
     CASE WHEN r.status = 'done' OR r.status LIKE 'done:%' OR r.status = 'proposed' THEN 'done' ELSE 'failed' END,
     'trigger', '{}',
     CASE WHEN r.origin = 'background' THEN 'schedule' ELSE 'user' END,
     r.device, NULL, r.started, r.started, r.finished, max(0, r.finished - r.started), NULL,
     CASE WHEN r.status = 'done' OR r.status LIKE 'done:%' OR r.status = 'proposed' THEN NULL
       WHEN instr(r.status, ':') > 0 THEN json_object('message', substr(r.status, instr(r.status, ':') + 1))
       ELSE json_object('message', r.status) END,
     NULL, NULL, NULL, NULL, r.finished, NULL, NULL, 1
   FROM runs r
   WHERE r.flow = ? AND r.origin != 'test' AND r.finished IS NOT NULL AND r.status != 'running'
     AND NOT EXISTS (SELECT 1 FROM automation_runs a WHERE a.id = r.id)
   ORDER BY r.started
   LIMIT ?`;

/** A run of before of the flow that has not ended yet (one waiting on a question, AU-226). */
const UNFINISHED_SQL = `SELECT 1 FROM runs
   WHERE flow = ? AND origin != 'test' AND (finished IS NULL OR status = 'running') LIMIT 1`;

export function conversionsJournal(db: DatabaseSync): ConversionsJournal {
  let n = 0;
  const atomic = <T>(fn: () => T): T => {
    const name = `conversions_${++n}`;
    db.exec(`SAVEPOINT ${name}`);
    try {
      const out = fn();
      db.exec(`RELEASE ${name}`);
      return out;
    } catch (e) {
      db.exec(`ROLLBACK TO ${name}`);
      db.exec(`RELEASE ${name}`);
      throw e;
    }
  };
  const rowOf = (r: Record<string, unknown>): FlowConversionRow => ({
    id: r.id as string,
    at: Number(r.at),
    state: r.state as FlowConversionState,
    changed: Number(r.changed),
    versions: JSON.parse(r.versions as string),
    skipped: Number(r.skipped),
    changes: JSON.parse(r.changes as string),
    reasons: JSON.parse(r.reasons as string),
    copied: r.copied === null || r.copied === undefined ? null : Number(r.copied),
  });
  const get = (id: string) => {
    const r = db.prepare("SELECT * FROM flow_conversions WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? rowOf(r) : null;
  };
  return {
    flowConversions: () =>
      (
        db.prepare("SELECT * FROM flow_conversions ORDER BY at DESC, id").all() as Record<
          string,
          unknown
        >[]
      ).map(rowOf),
    flowConversion: get,
    flowOff: (id) => {
      const r = db
        .prepare(
          `SELECT reasons FROM flow_conversions c WHERE c.id = ? AND c.state = 'kept'
             AND NOT EXISTS (SELECT 1 FROM flows v WHERE v.id = c.id AND v.by <> 'user')`,
        )
        .get(id) as { reasons: string } | undefined;
      return r ? (JSON.parse(r.reasons) as ConversionReason[]) : null;
    },
    adoptFlow: (a) =>
      atomic(() => {
        const was = get(a.id);
        if (was && was.state !== "kept") return false;
        if (db.prepare("SELECT 1 FROM automations WHERE id = ?").get(a.id)) return false;
        if (!a.versions.length) throw new Error(`no version of ${a.id} to adopt`);
        db.prepare(
          `INSERT INTO automations (id, by, created, deleted, published, enabled, schedule, since)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?)`,
        ).run(a.id, a.by, a.created, a.versions.length, a.enabled ? 1 : 0, a.schedule, a.since);
        db.prepare(
          "INSERT INTO automation_drafts (id, rev, name, trigger, doc, device, updated) VALUES (?, 1, ?, ?, ?, ?, ?)",
        ).run(a.id, a.draft.name, a.draft.trigger, a.draft.doc, a.draft.device, a.draft.updated);
        const put = db.prepare(
          `INSERT INTO automation_versions (id, n, doc, hash, at, device, by, names, flow)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        );
        a.versions.forEach((v, i) => {
          put.run(a.id, i + 1, v.doc, v.hash, v.at, v.by, v.names, v.flow);
        });
        if (a.versions.every((v) => v.flow === null)) return true;
        db.prepare(
          `INSERT INTO flow_conversions (id, at, state, changed, versions, skipped, changes, reasons, copied)
           VALUES (?, ?, 'converted', ?, ?, ?, ?, '[]', NULL)
           ON CONFLICT (id) DO UPDATE SET at = excluded.at, state = 'converted', changed = excluded.changed,
             versions = excluded.versions, skipped = excluded.skipped, changes = excluded.changes, reasons = '[]',
             copied = NULL`,
        ).run(
          a.id,
          a.at,
          a.at,
          j(a.versions.map((v, i) => ({ n: i + 1, flow: v.flow }))),
          a.skipped,
          j(a.changes),
        );
        return true;
      }),
    keepFlow: (id, at, k) =>
      void db
        .prepare(
          `INSERT INTO flow_conversions (id, at, state, changed, versions, skipped, changes, reasons, copied)
           VALUES (?, ?, 'kept', ?, '[]', ?, ?, ?, NULL)
           ON CONFLICT (id) DO UPDATE SET at = excluded.at, skipped = excluded.skipped, changes = excluded.changes,
             reasons = excluded.reasons
           WHERE flow_conversions.state = 'kept'`,
        )
        .run(id, at, at, k.skipped, j(k.changes), j(k.reasons)),
    reconvertFlow: (id, at) =>
      atomic(() => {
        const c = get(id);
        if (c?.state !== "reverted") return false;
        // One reverted before `was_on` was kept comes back off: nothing is turned on that is not known to have been on.
        const { was_on } = db
          .prepare("SELECT was_on FROM flow_conversions WHERE id = ?")
          .get(id) as {
          was_on: number | null;
        };
        // The flow as it stands is what ran meanwhile: one he turned off, deleted or saved anew does not come back on.
        // A version Boni saved of one of its own (its collections changed) is no change of his.
        const from = Math.max(0, ...c.versions.map((v) => v.flow));
        const still = db
          .prepare(
            `SELECT enabled = 1 AND deleted = 0 AND NOT EXISTS (
               SELECT 1 FROM flows WHERE id = f.id AND version > ? AND by <> 'preset') AS on_
             FROM flows f WHERE id = ? ORDER BY version DESC LIMIT 1`,
          )
          .get(from, id) as { on_: number } | undefined;
        db.prepare(
          "UPDATE flow_conversions SET state = 'converted', changed = ?, copied = NULL, was_on = NULL WHERE id = ?",
        ).run(at, id);
        // Its hours count from now: what the flow ran while it was back is its own.
        db.prepare("UPDATE automations SET enabled = ?, since = ? WHERE id = ?").run(
          still?.on_ === 1 && was_on === 1 ? 1 : 0,
          at,
          id,
        );
        return true;
      }),
    copyBeforeRuns: (id, limit, at) =>
      atomic(() => {
        const copied = Number(db.prepare(COPY_SQL).run(id, limit).changes);
        // Done only when no run of before is still going: one that waited on a question at the conversion ends on
        // the engine that started it (AU-226) and is copied at a later opening.
        if (copied === 0 && !db.prepare(UNFINISHED_SQL).get(id))
          db.prepare("UPDATE flow_conversions SET copied = ? WHERE id = ?").run(at, id);
        return copied;
      }),
  };
}
