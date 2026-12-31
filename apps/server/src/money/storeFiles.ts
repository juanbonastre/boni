import type { UserStore } from "@boni/store";
import { freeFileName } from "../data.ts";
import { FILE_FIELD, FOLDER_FIELD } from "../paths.ts";
import { type MoneyFiles, STATEMENTS } from "./service.ts";

/** The account's files: a row each, with the file, its name (its title) and the folder it is in. */
export const FILES = "t_archivo";

/**
 * The reconciliation's statements from Boni itself: rows of "Archivos", each a file with its name (its title) and
 * the folder it is in, read here by folder and name. A new statement becomes such a row (MCP `upload_file`).
 * `more`: one of his files, by its row, read as if it were in the statements' folder already (`keepStatement`).
 */
export function storeFiles(store: UserStore, more?: string): MoneyFiles {
  const extra = more === undefined ? null : statementRow(store, more);
  const inside = (dir: string): { name: string; sha: unknown }[] => {
    const rows = store
      .entities(FILES)
      .filter((e) => e.values[FOLDER_FIELD] === dir)
      .map((e) => {
        const t = store.schema().types[e.type];
        return { name: t ? String(e.values[t.titleField] ?? "") : "", sha: e.values[FILE_FIELD] };
      });
    return extra && dir === STATEMENTS ? [...rows, extra] : rows;
  };
  return {
    files(dir, exts) {
      return inside(dir)
        .map((f) => f.name)
        .filter((n) => n && exts.some((x) => n.toLowerCase().endsWith(x)))
        .sort();
    },
    readBytes(rel) {
      const name = rel.slice(rel.lastIndexOf("/") + 1);
      const sha = inside(rel.slice(0, rel.lastIndexOf("/"))).find((f) => f.name === name)?.sha;
      const file = typeof sha === "string" ? store.getFile(sha) : null;
      if (!file) throw new Error(`${rel}: not in Boni`);
      return Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);
    },
  };
}

/**
 * A file of his as the statement it would be kept as, with a name no other there has; null when it is there already, or
 * the same statement is.
 */
export function statementRow(
  store: UserStore,
  id: string,
): { name: string; sha: string; title: string } | null {
  const e = store.get(id, { body: false })?.entity;
  const def = e && store.schema().types[e.type];
  const sha = e?.values[FILE_FIELD];
  if (!e || !def || typeof sha !== "string" || e.values[FOLDER_FIELD] === STATEMENTS) return null;
  const same = (x: typeof e) =>
    x.values[FOLDER_FIELD] === STATEMENTS && x.values[FILE_FIELD] === sha;
  if (store.entities(FILES).some(same)) return null;
  const name = freeFileName(store, def, String(e.values[def.titleField] ?? ""), STATEMENTS);
  return { name, sha, title: def.titleField };
}
