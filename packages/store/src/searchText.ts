/**
 * The search index of the store (the owner's «Buscar», an assistant's search): what it keeps of a record and how it is
 * asked. The rule, which a device's copy shares, is `searchText` and `soughtIn` in packages/entities (D-93).
 */
import type { DatabaseSync } from "node:sqlite";
import { saysPage, searchText, soughtIn, type TypeDef } from "@boni/entities";

/** What a text sought asks of the index, every word quoted (never FTS syntax). Null when it has no word. */
export function searchTerms(text: string): string | null {
  const start = (word: string) => `"${word}"*`;
  const terms = soughtIn(text).map(({ each, ways }) => {
    const all = each.map(start).join(" AND ");
    return ways.length ? `((${all}) OR ${ways.map(start).join(" OR ")})` : all;
  });
  return terms.length ? terms.join(" AND ") : null;
}

/** Words as the index folds them (unicode61): without accents or case. */
const wordsOf = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether a text has what is sought, as the index would say: for one the index does not keep apart. */
export function saysIt(asked: string, text: string): boolean {
  const words = wordsOf(text);
  const has = (w: string) => wordsOf(w).every((a) => words.some((x) => x.startsWith(a)));
  return soughtIn(asked).every(({ each, ways }) => each.every(has) || ways.some(has));
}

/** The records kept from before D-93, indexed as they are now: only those of the types whose words it changes. */
export function searchTextMigration(db: DatabaseSync): void {
  const types = (db.prepare("SELECT def FROM types").all() as { def: string }[]).map(
    (r) => JSON.parse(r.def) as TypeDef,
  );
  const put = db.prepare("UPDATE entities_fts SET text = ? WHERE rowid = ?");
  for (const def of types) {
    const changed = def.fields.some(
      (f) =>
        f.id !== def.titleField &&
        (["url", "email", "phone"].includes(f.type) || saysPage(def, f.type)),
    );
    if (!changed) continue;
    const rows = db
      .prepare(
        "SELECT f.rid, e.vals, e.body FROM entities e JOIN fts_rows f ON f.entity = e.id WHERE e.type = ? AND e.deleted IS NULL",
      )
      .iterate(def.id) as Iterable<{ rid: number; vals: string; body: string | null }>;
    for (const r of rows) put.run(searchText(def, JSON.parse(r.vals), r.body), r.rid);
  }
}
