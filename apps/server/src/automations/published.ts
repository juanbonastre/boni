/**
 * The version of an automation that runs now, as the store keeps it (docs/automatizaciones.md AU-96). In a file that
 * imports no other of the server's: what calls what (calls.ts) and the service both read it, and one through the other
 * would be a circle that stops the server as it starts.
 */
import { type Automation, type KeptNames, parseAutomation } from "@boni/automations";
import type { UserStore } from "@boni/store";

/**
 * The version that runs of an automation not deleted (AU-95), parsed, with the names its code cited when it was
 * published (AU-192), or null: never published, or deleted.
 */
export function publishedOf(
  store: UserStore,
  id: string,
): { n: number; automation: Automation; hash: string; names: KeptNames } | null {
  const row = store.journal.automation(id);
  if (!row || row.deleted || row.published === null) return null;
  const v = store.journal.automationVersion(id, row.published);
  if (!v) return null;
  return {
    n: v.n,
    automation: parseAutomation(JSON.parse(v.doc)),
    hash: v.hash,
    names: JSON.parse(v.names) as KeptNames,
  };
}
