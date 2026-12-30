/** The collections a page's chat may read (docs/sistema.md §4.6 point 6, D-61, P26). */
import type { UserStore } from "@boni/store";
import type { PageBlock } from "@boni/views";

/**
 * The collections a page shows (P26): what its numbers, lists, charts and tables read, what its controls choose from,
 * and the collection an option control's relation names (Gastos' «Categoría» names «Categorías»).
 */
export function pageTypes(store: UserStore, blocks: readonly PageBlock[]): string[] {
  const types = store.schema().types;
  const out = new Set<string>();
  for (const b of blocks) {
    if (b.type === "number" || b.type === "bars" || b.type === "graph") out.add(b.collection);
    if (b.type === "database") {
      out.add(b.source);
      for (const a of b.view.also ?? []) out.add(a);
    }
    if (b.type === "control" && b.collection) {
      out.add(b.collection);
      const f = types[b.collection]?.fields.find((x) => x.id === b.field);
      if (f?.relation?.target) out.add(f.relation.target);
    }
  }
  return [...out].filter((id) => types[id]);
}
