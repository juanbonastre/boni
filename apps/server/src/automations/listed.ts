/**
 * The records of a collection as a run reads them time and again (A-15): «Crear o modificar» looks for each row that
 * comes, and reading the collection for each of 1,440 held the server 27 s. Read whole once, and then only what has
 * changed since, by the store's list of changes; whatever that list does not tell whole is read again.
 */
import type { TypeId } from "@boni/entities";
import type { StoredEntity, UserStore } from "@boni/store";

/** How long it goes without reading it whole: for what no list tells, as a part of it that goes by the day. */
const FRESH_MS = 2_000;
/** With more changes than these since the last time, reading it whole costs no more. */
const FEW = 100;

/** The records of a type out of the trash, without their text, as `store.list` gives them. Of one run: it keeps them. */
export function listed(
  store: UserStore,
  now: () => number = () => performance.now(),
): (type: TypeId) => StoredEntity[] {
  const kept = new Map<
    TypeId,
    { at: number; version: number; limits: string; rows: Map<string, StoredEntity> }
  >();
  /** What may be read of it now: the owner may close a part while the run goes on, which is no change of a record. */
  const limits = () => JSON.stringify([store.access.parts(), store.access.grants()]);
  /** Brings what is kept up to date; false when it has to be read whole. */
  const followed = (type: TypeId, had: { version: number; rows: Map<string, StoredEntity> }) => {
    const version = store.version();
    const behind = version - had.version;
    if (!behind) return true;
    if (behind > FEW) return false;
    const { changes } = store.changes({ after: had.version, limit: FEW });
    // A change of the schema, one deleted for good or one this reader may not know of is not among them.
    if (changes.length !== behind) return false;
    for (const id of new Set(changes.map((c) => c.target))) {
      const e = store.get(id, { body: false });
      if (!e || e.entity.deleted !== undefined || e.entity.type !== type) had.rows.delete(id);
      else if (had.rows.has(id) || changes.some((c) => c.target === id && c.kind === "create"))
        had.rows.set(id, e);
      // Back from the trash or from another collection: its place is among the others, by when it was made.
      else return false;
    }
    had.version = version;
    return true;
  };
  return (type) => {
    const had = kept.get(type);
    const may = limits();
    if (had && had.limits === may && now() - had.at < FRESH_MS && followed(type, had))
      return [...had.rows.values()];
    const version = store.version();
    const rows = store.list(type, { body: false });
    kept.set(type, {
      at: now(),
      version,
      limits: may,
      rows: new Map(rows.map((e) => [e.entity.id, e])),
    });
    return rows;
  };
}
