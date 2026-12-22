/** «Padre» in «Mis datos»: which pages and collections a row can be put inside. */

import { dataRowTarget, SYS } from "@boni/views";
import type { DataRow, DataType } from "./agent.ts";

const D = SYS.data;

/**
 * Which rows of «Mis datos» a row can go inside («Padre»): the ones the server would take (apps/server/src/myData.ts),
 * so a page under a page and a collection under a collection, never itself or what is inside it, and never where a
 * field of its own is of another kind (task 219: every row was offered, and most were refused).
 */
export function mothersFor(
  row: string,
  rows: readonly DataRow[],
  types: readonly DataType[],
): Set<string> {
  const by = new Map(rows.map((r) => [r.id, r]));
  const kind = by.get(row)?.values[D.kind];
  const inside = (id: string): boolean => {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at && !seen.has(at); ) {
      if (at === row) return true;
      seen.add(at);
      const up: unknown = by.get(at)?.values[D.mother];
      at = typeof up === "string" ? up : Array.isArray(up) ? String(up[0]) : undefined;
    }
    return false;
  };
  const fieldsOf = (id: string) => types.find((x) => x.id === dataRowTarget(id))?.fields ?? [];
  const mine = new Map(fieldsOf(row).map((f) => [f.id, f.type]));
  const fits = (id: string) => fieldsOf(id).every((f) => (mine.get(f.id) ?? f.type) === f.type);
  return new Set(
    rows.filter((r) => r.values[D.kind] === kind && !inside(r.id) && fits(r.id)).map((r) => r.id),
  );
}
