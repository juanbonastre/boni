/**
 * What the «/» menu and the «+» menu show of the blocks for what is typed (task 220, problem 95): those called that
 * before those whose group only is, the group with the best one first, so what is named whole is the one Enter takes.
 */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** How well a block is what was typed (less is better): its name whole, its start, a word of it, inside it, its group. */
function rank(label: string, group: string, q: string): number {
  const l = fold(label);
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  if (l.includes(` ${q}`)) return 2;
  if (l.includes(q)) return 3;
  return fold(group).includes(q) ? 4 : Number.POSITIVE_INFINITY;
}

/** The items for a query, best first, each group still together; with nothing typed, all as they come. */
export function blocksFor<I extends { label: string; group: string }>(
  items: readonly I[],
  query: string,
): I[] {
  const q = fold(query.trim());
  if (!q) return [...items];
  const groups = new Map<string, { best: number; items: { item: I; rank: number }[] }>();
  for (const item of items) {
    const r = rank(item.label, item.group, q);
    if (r === Number.POSITIVE_INFINITY) continue;
    const g = groups.get(item.group) ?? { best: r, items: [] };
    g.best = Math.min(g.best, r);
    g.items.push({ item, rank: r });
    groups.set(item.group, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.best - b.best)
    .flatMap((g) => g.items.sort((a, b) => a.rank - b.rank).map((x) => x.item));
}
