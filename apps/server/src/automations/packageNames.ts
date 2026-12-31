/** Which package an automation, a collection, a page or a view came in, by what the store keeps of the installed ones (AU-145). */
import type { AutomationPackageRow, UserStore } from "@boni/store";
import type { PackageKept } from "./packages.ts";
import { PACKAGE_BY } from "./words.ts";

/** The package an automation came in, by its `by`. */
export const packageBy = (by: string): string | null =>
  by.startsWith(PACKAGE_BY) ? by.slice(PACKAGE_BY.length) : null;

/** The name of each package installed now, by its id: what the list's «De» and the map's groups say. */
export const packageNames = (store: UserStore): Map<string, string> =>
  new Map(store.journal.automationPackages().map((p) => [p.id, p.name]));

/** What is kept of one, read back; null for one the code of today does not read. */
export function keptOf(row: Pick<AutomationPackageRow, "doc">): PackageKept | null {
  const k = JSON.parse(row.doc) as Partial<PackageKept> | null;
  return k?.made && Array.isArray(k.templates) ? (k as PackageKept) : null;
}

/** By the id of a collection, a page or a view, the package that made it, while it is installed. */
export function packageOf(store: UserStore): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of store.journal.automationPackages()) {
    const made = keptOf(p)?.made;
    for (const id of [...(made?.collections ?? []), ...(made?.pages ?? []), ...(made?.views ?? [])])
      out.set(id, p.id);
  }
  return out;
}
