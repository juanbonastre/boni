/** Which of the account's collections is his files' one («Archivos»). */
import type { TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { FILE_FIELD, FOLDER_FIELD } from "./paths.ts";

/**
 * The account's collection of files: the one with a file and the folder it is in (the import's «Archivos»), when
 * it has one. Another collection may hold files too (photos of a diary): never that one (2026-11-03, task 34: the
 * first collection with a file field was taken, a restricted one without folders, and every mail with attachments
 * failed to be kept from 0.8.70 on).
 */
export function filesType(store: UserStore): TypeDef | undefined {
  const has = (t: TypeDef, id: string) => t.fields.some((f) => f.id === id && !f.archived);
  return Object.values(store.schema().types).find(
    (t) => !t.archived && !t.system && has(t, FILE_FIELD) && has(t, FOLDER_FIELD),
  );
}
