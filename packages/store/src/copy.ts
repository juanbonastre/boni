/**
 * What a device's copy of the collections is made of and kept up to date with (docs/datos.md §11.4, DT-43): whole
 * records, a collection from its first to its last, and after that each record that changed, once and as it is now,
 * however many times it changed. By records and not by changes, a month without network asks at most for what there is.
 */
import type { DatabaseSync } from "node:sqlite";
import type { EntityId, TypeId, Value } from "@boni/entities";

/** A record as a copy keeps it. */
export interface CopyRecord {
  id: EntityId;
  type: TypeId;
  values: Record<string, Value>;
  body?: string;
  created: number;
  updated: number;
  version: number;
}

/** At most so many records and so many characters in one answer; a record larger than that goes alone. */
export interface CopyLimit {
  records: number;
  chars: number;
}

/** A record that changed: as it is, in the trash (its values say how it is called), or deleted for good. */
export type Touched =
  | { id: EntityId; record: CopyRecord; trashed?: true }
  | { id: EntityId; purged: true };

export interface CopyStore {
  /** The print of a change, by its number: whether that number is of this history (null: there is no such change). */
  changeMark(seq: number): string | null;
  /**
   * The records that changed after `after`, each once, in the order of their last change. `upto`: the number to go on
   * from, which is `version` when there are no more.
   */
  touched(after: number, limit: CopyLimit): { touched: Touched[]; upto: number; version: number };
  /** A collection's own records (no daughters', none in the trash) by their ids, after one of them. */
  wholeOf(
    type: TypeId,
    after: EntityId | null,
    limit: CopyLimit,
  ): { records: CopyRecord[]; next: EntityId | null };
  /** How much of a collection a copy would hold. */
  sizeOf(type: TypeId): { records: number; bytes: number };
  /**
   * For each of these collections, the last change of its columns that also changed what its records hold (a column of
   * another type, an option taken out): those records have no change of their own to follow. 0: none.
   */
  recast(types: readonly { id: TypeId; above: readonly TypeId[] }[]): Record<TypeId, number>;
}

interface Row {
  id: string;
  type: string;
  created: number;
  updated: number;
  version: number;
  deleted: number | null;
  vals: string;
  body: string | null;
}
const toRecord = (r: Row): CopyRecord => ({
  id: r.id,
  type: r.type,
  values: JSON.parse(r.vals) as Record<string, Value>,
  ...(r.body !== null ? { body: r.body } : {}),
  created: r.created,
  updated: r.updated,
  version: r.version,
});
const charsOf = (r: Row) => r.vals.length + (r.body?.length ?? 0);
const COLUMNS = "id, type, created, updated, version, deleted, vals, body";

export function copyOf(db: DatabaseSync, version: () => number): CopyStore {
  return {
    changeMark: (seq) =>
      (
        db.prepare("SELECT hash FROM ops WHERE seq = ?").get(seq) as
          | { hash: string | null }
          | undefined
      )?.hash ?? null,
    touched(after, limit) {
      const now = version();
      if (after >= now) return { touched: [], upto: now, version: now };
      const last = db
        .prepare(
          `SELECT target, max(seq) AS seq FROM ops WHERE seq > ? AND seq <= ? AND kind <> 'schema'
           GROUP BY target ORDER BY seq LIMIT ?`,
        )
        .all(after, now, limit.records + 1) as { target: string; seq: number }[];
      const one = db.prepare(`SELECT ${COLUMNS} FROM entities WHERE id = ?`);
      const touched: Touched[] = [];
      let chars = 0;
      let upto = after;
      for (const { target, seq } of last) {
        const row = one.get(target) as unknown as Row | undefined;
        chars += row ? charsOf(row) : 0;
        if (touched.length && (touched.length >= limit.records || chars > limit.chars))
          return { touched, upto, version: now };
        touched.push(
          row
            ? {
                id: target,
                record: toRecord(row),
                ...(row.deleted !== null ? { trashed: true as const } : {}),
              }
            : { id: target, purged: true },
        );
        upto = Number(seq);
      }
      return { touched, upto: now, version: now };
    },
    wholeOf(type, after, limit) {
      // The ids first, by the collection's index, and then each record by its own: put in order with their texts, every
      // answer would read the collection whole.
      const ids = db
        .prepare(
          "SELECT id FROM entities WHERE type = ? AND deleted IS NULL AND id > ? ORDER BY id LIMIT ?",
        )
        .all(type, after ?? "", limit.records + 1) as { id: string }[];
      const one = db.prepare(`SELECT ${COLUMNS} FROM entities WHERE id = ?`);
      const records: CopyRecord[] = [];
      let chars = 0;
      for (const { id } of ids) {
        const row = one.get(id) as unknown as Row;
        chars += charsOf(row);
        if (records.length && (records.length >= limit.records || chars > limit.chars))
          return { records, next: records.at(-1)?.id ?? null };
        records.push(toRecord(row));
      }
      return { records, next: null };
    },
    sizeOf(type) {
      // `octet_length` is known without reading the text it measures.
      const r = db
        .prepare(
          `SELECT count(*) AS n, coalesce(sum(octet_length(vals) + coalesce(octet_length(body), 0)), 0) AS bytes
           FROM entities WHERE type = ? AND deleted IS NULL`,
        )
        .get(type) as { n: number; bytes: number };
      return { records: Number(r.n), bytes: Number(r.bytes) };
    },
    recast(types) {
      const last = db.prepare(
        `SELECT coalesce(max(seq), 0) AS seq FROM ops
         WHERE target = ? AND kind = 'schema' AND before LIKE '%"values":{"%'`,
      );
      const of = new Map<TypeId, number>();
      const at = (id: TypeId) => {
        const known = of.get(id) ?? Number((last.get(id) as { seq: number }).seq);
        of.set(id, known);
        return known;
      };
      return Object.fromEntries(
        types.map(({ id, above }) => [id, Math.max(at(id), ...above.map(at))]),
      );
    },
  };
}
