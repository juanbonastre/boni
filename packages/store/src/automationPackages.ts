import type { DatabaseSync } from "node:sqlite";

/**
 * The packages installed in «Automatizaciones» (docs/automatizaciones.md AU-145, phase F19): one row each, with what it
 * made and the templates it offers. In the user's store (D-02), reached by `store.journal`, as «Funciones» is:
 *
 *   CREATE TABLE automation_packages (
 *     id TEXT PRIMARY KEY, name TEXT NOT NULL, doc TEXT NOT NULL, device TEXT, installed INTEGER NOT NULL,
 *     deleted INTEGER NOT NULL DEFAULT 0
 *   );
 *
 * It is not in the operation log, as no part of an automation is. «Quitar» sets `deleted`, writing in `doc` what it took
 * away with it, and its notice's «Deshacer» clears it and brings that back.
 */
export interface AutomationPackageRow {
  id: string;
  name: string;
  /** JSON of what the server keeps of it (apps/server/src/automations/packages.ts). */
  doc: string;
  device: string | null;
  installed: number;
  deleted: boolean;
}

export interface AutomationPackagesJournal {
  /** Those installed now, the newest first. */
  automationPackages(): AutomationPackageRow[];
  /** One, taken away or not, or null. */
  automationPackage(id: string): AutomationPackageRow | null;
  keepAutomationPackage(p: Omit<AutomationPackageRow, "deleted">): void;
  /** «Quitar» and its «Deshacer», with what it took away. */
  setAutomationPackageDeleted(id: string, deleted: boolean, doc: string): void;
}

/** Its migration (see above). It may run again on a database that has it: a test rewinds the version. */
export const AUTOMATION_PACKAGES_MIGRATION = `CREATE TABLE IF NOT EXISTS automation_packages (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, doc TEXT NOT NULL, device TEXT, installed INTEGER NOT NULL,
     deleted INTEGER NOT NULL DEFAULT 0
   );`;

export function automationPackagesJournal(db: DatabaseSync): AutomationPackagesJournal {
  const row = (r: Record<string, unknown>): AutomationPackageRow => ({
    id: r.id as string,
    name: r.name as string,
    doc: r.doc as string,
    device: (r.device as string | null) ?? null,
    installed: Number(r.installed),
    deleted: Number(r.deleted) === 1,
  });
  return {
    automationPackages: () =>
      (
        db
          .prepare(
            "SELECT * FROM automation_packages WHERE deleted = 0 ORDER BY installed DESC, id DESC",
          )
          .all() as Record<string, unknown>[]
      ).map(row),
    automationPackage: (id) => {
      const r = db.prepare("SELECT * FROM automation_packages WHERE id = ?").get(id) as
        | Record<string, unknown>
        | undefined;
      return r ? row(r) : null;
    },
    keepAutomationPackage: (p) =>
      void db
        .prepare(
          "INSERT INTO automation_packages (id, name, doc, device, installed) VALUES (?, ?, ?, ?, ?)",
        )
        .run(p.id, p.name, p.doc, p.device, p.installed),
    setAutomationPackageDeleted: (id, deleted, doc) =>
      void db
        .prepare("UPDATE automation_packages SET deleted = ?, doc = ? WHERE id = ?")
        .run(deleted ? 1 : 0, doc, id),
  };
}
