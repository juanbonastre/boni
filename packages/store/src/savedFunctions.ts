import type { DatabaseSync } from "node:sqlite";

/**
 * «Funciones» (docs/automatizaciones.md AU-147, phase F19): the owner's saved functions, code with a name that his
 * automations call. In the user's store (D-02), beside the automations and reached the same way, by `store.journal`:
 *
 *   CREATE TABLE automation_functions (
 *     id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER NOT NULL, doc TEXT NOT NULL, device TEXT,
 *     updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
 *   );
 *   CREATE UNIQUE INDEX automation_functions_name ON automation_functions(name) WHERE deleted = 0;
 *
 * It is not in the operation log, as no part of an automation is. What is undone and how: «Eliminar» sets `deleted`
 * and its notice's «Deshacer» clears it; a change is undone by saving again. What already runs never needs an undo:
 * a published version carries its own copy of the functions it calls.
 */
export interface SavedFunctionRow {
  id: string;
  /** Its name in the code, one per living function. */
  name: string;
  /** Grows by one with each save: a save says which it changed, so one of another window is not lost. */
  rev: number;
  /** JSON of `FunctionDoc` (`@boni/automations`). */
  doc: string;
  device: string | null;
  updated: number;
  deleted: boolean;
}

export interface SavedFunctionsJournal {
  /** Those not deleted, by name. */
  savedFunctions(): SavedFunctionRow[];
  /** One, deleted or not, or null. */
  savedFunction(id: string): SavedFunctionRow | null;
  /**
   * Keeps one: a new one with `over` null, else over that `rev` of it. False, writing nothing, when it is not at that
   * `rev` or is deleted. A name another living one has throws (the index): the caller looks first.
   */
  keepSavedFunction(f: Omit<SavedFunctionRow, "rev" | "deleted">, over: number | null): boolean;
  /** «Eliminar» and its «Deshacer». */
  setSavedFunctionDeleted(id: string, deleted: boolean): void;
}

/** Its migration (see above). It may run again on a database that has it: a test rewinds the version. */
export const SAVED_FUNCTIONS_MIGRATION = `CREATE TABLE IF NOT EXISTS automation_functions (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER NOT NULL, doc TEXT NOT NULL, device TEXT,
     updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
   );
   CREATE UNIQUE INDEX IF NOT EXISTS automation_functions_name ON automation_functions(name) WHERE deleted = 0;`;

export function savedFunctionsJournal(db: DatabaseSync): SavedFunctionsJournal {
  const row = (r: Record<string, unknown>): SavedFunctionRow => ({
    id: r.id as string,
    name: r.name as string,
    rev: Number(r.rev),
    doc: r.doc as string,
    device: (r.device as string | null) ?? null,
    updated: Number(r.updated),
    deleted: Number(r.deleted) === 1,
  });
  return {
    savedFunctions: () =>
      (
        db
          .prepare("SELECT * FROM automation_functions WHERE deleted = 0 ORDER BY name")
          .all() as Record<string, unknown>[]
      ).map(row),
    savedFunction: (id) => {
      const r = db.prepare("SELECT * FROM automation_functions WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      return r ? row(r) : null;
    },
    keepSavedFunction: (f, over) =>
      Number(
        over === null
          ? db
              .prepare(
                "INSERT INTO automation_functions (id, name, rev, doc, device, updated) VALUES (?, ?, 1, ?, ?, ?)",
              )
              .run(f.id, f.name, f.doc, f.device, f.updated).changes
          : db
              .prepare(
                `UPDATE automation_functions SET name = ?, rev = rev + 1, doc = ?, device = ?, updated = ?
                 WHERE id = ? AND rev = ? AND deleted = 0`,
              )
              .run(f.name, f.doc, f.device, f.updated, f.id, over).changes,
      ) === 1,
    setSavedFunctionDeleted: (id, deleted) =>
      void db
        .prepare("UPDATE automation_functions SET deleted = ? WHERE id = ?")
        .run(deleted ? 1 : 0, id),
  };
}
