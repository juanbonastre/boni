/**
 * What the «/» menu and the «+» menu show of the blocks for what is typed (task 220, problem 95): those called that
 * before those whose group only is, the group with the best one first, so what is named whole is the one Enter takes.
 */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * How well a block is what was typed (less is better): its name whole, its start, a word of it, inside it, its group or
 * another word for what it is (`also`: a table is found by «colección» too, D-145).
 */
function rank({ label, group, also }: Searched, q: string): number {
  const l = fold(label);
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  if (l.includes(` ${q}`)) return 2;
  if (l.includes(q)) return 3;
  const too = also ? fold(also) : null;
  const found = fold(group).includes(q) || (too && (too.startsWith(q) || q.startsWith(too)));
  return found ? 4 : Number.POSITIVE_INFINITY;
}

interface Searched {
  label: string;
  group: string;
  also?: string;
}

/** The items for a query, best first, each group still together; with nothing typed, all as they come. */
export function blocksFor<I extends Searched>(items: readonly I[], query: string): I[] {
  const q = fold(query.trim());
  if (!q) return [...items];
  const groups = new Map<string, { best: number; items: { item: I; rank: number }[] }>();
  for (const item of items) {
    const r = rank(item, q);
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
