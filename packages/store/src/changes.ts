/**
 * «Los cambios desde N» (docs/datos.md DT-18): the changes of the records in the order the server made them, one list
 * for whoever has to follow the data, each reader with the number it had got to. What starts by a change of a collection
 * reads it (docs/automatizaciones.md AU-113, AU-117). A change says which record, which of its fields and who made it,
 * never a value: those are in the history (`UserStore.logPage`), read by whoever needs one.
 */

import type { DatabaseSync } from "node:sqlite";
import type { EntityId, TypeId } from "@boni/entities";
import type { RunAction } from "@boni/entities/shared";
import type { History } from "./history.ts";

/** One change of a record. */
export interface Change {
  /** Its number: the store's version once it was made. */
  seq: number;
  at: number;
  kind: RunAction;
  target: EntityId;
  /** The collection the record is in now. */
  type: TypeId;
  /** The ids of the fields it wrote (empty for `delete` and `restore`), and whether its text. */
  fields: string[];
  body: boolean;
  /** It moved the record from another collection to one of `type`. */
  moved: boolean;
  actor: string;
  by: string | null;
  run: string | null;
  device: string | null;
  /** The change it takes back, by its number: an undo, or the undo of an undo. */
  undoes: number | null;
}

export interface ChangesStore {
  /**
   * At most `limit` changes after number `after`, oldest first; with `types`, only of records in those collections now
   * (a mother does not bring her daughters). `upto`: the number to go on from, also when none of them was wanted;
   * `version`: the store's now, so there are more when `upto` is less. A record deleted for good gives none.
   */
  changes(q: { after: number; limit: number; types?: readonly TypeId[] }): {
    changes: Change[];
    upto: number;
    version: number;
  };
  /** The number of the last change made before an instant: from where to follow what comes after it. */
  versionAt(at: number): number;
}

export function changesOf(db: DatabaseSync, history: History, version: () => number): ChangesStore {
  return {
    changes({ after, limit, types }) {
      const now = version();
      if (after >= now) return { changes: [], upto: now, version: now };
      const most = Math.max(1, Math.min(10_000, Math.floor(limit)));
      const rows = db
        .prepare(
          `SELECT o.seq, o.at, o.kind, o.target, e.type, o.actor, o.by, o.run, o.device, o.undoes
           FROM ops o JOIN entities e ON e.id = o.target
           WHERE o.seq > ? AND o.seq <= ? AND o.kind IN ('create', 'update', 'delete', 'restore')
             ${types ? "AND e.type IN (SELECT value FROM json_each(?))" : ""}
           ORDER BY o.seq LIMIT ?`,
        )
        .all(after, now, ...(types ? [JSON.stringify(types)] : []), most) as Record<
        string,
        string | number | null
      >[];
      const changes = rows.map((r) => ({
        seq: Number(r.seq),
        at: Number(r.at),
        kind: r.kind as Change["kind"],
        target: r.target as EntityId,
        type: r.type as TypeId,
        ...history.fieldsOf(r),
        actor: r.actor as string,
        by: r.by as string | null,
        run: r.run as string | null,
        device: r.device as string | null,
        undoes: r.undoes === null ? null : Number(r.undoes),
      }));
      const last = changes.at(-1);
      return { changes, upto: last && changes.length === most ? last.seq : now, version: now };
    },
    versionAt: (at) =>
      Number(
        (
          db.prepare("SELECT coalesce(max(seq), 0) AS s FROM ops WHERE at < ?").get(at) as {
            s: number;
          }
        ).s,
      ),
  };
}
