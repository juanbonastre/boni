/** Where a page goes in the tree, and which page is next to one that goes (task 221, problems 144 and 146). */
import type { PageInfo } from "./agent.ts";

type Pages = readonly PageInfo[];

/** The pages at the top or under `parent`, in their order; one whose parent is gone shows at the top. */
const under = (pages: Pages, parent: string | null) =>
  pages
    .filter((p) =>
      parent === null ? !p.parent || !pages.some((q) => q.id === p.parent) : p.parent === parent,
    )
    .sort((a, b) => a.position - b.position);
const topOf = (pages: Pages, p: PageInfo) =>
  p.parent && pages.some((q) => q.id === p.parent) ? p.parent : null;

/** Whether `id` is `root` or under it. */
export function within(pages: Pages, id: string | null, root: string): boolean {
  const seen = new Set<string>();
  for (let at = id; at && !seen.has(at); at = pages.find((p) => p.id === at)?.parent ?? null) {
    if (at === root) return true;
    seen.add(at);
  }
  return false;
}

/**
 * The page to show once `id` is deleted: the one above it, else the next at the top, else the one before; a subpage
 * of its own, which goes up, when it was alone. Never one of Boni's.
 */
export function neighbourOf(pages: Pages, id: string): string | null {
  const page = pages.find((p) => p.id === id);
  if (!page) return null;
  const top = topOf(pages, page);
  if (top) return top;
  const row = under(pages, null).filter((p) => !p.template || p.id === id);
  const i = row.findIndex((p) => p.id === id);
  return (row[i + 1] ?? row[i - 1] ?? under(pages, id)[0])?.id ?? null;
}

/** Where a page stands: what is written to put it there. */
export interface Stand {
  parent: string | null;
  position: number;
}

/** Page `id` put before or after `target`, or last inside it (null: last at the top); null when it cannot go there. */
export function placeAt(
  pages: Pages,
  id: string,
  target: string | null,
  where: "before" | "after" | "inside",
): Stand | null {
  const t = target === null ? null : pages.find((p) => p.id === target);
  if (id === target || (target !== null && !t)) return null;
  const parent = where === "inside" ? target : (t?.parent ?? null);
  // Never under itself.
  if (within(pages, parent, id)) return null;
  const siblings = pages
    .filter((p) => p.parent === parent && p.id !== id)
    .sort((a, b) => a.position - b.position);
  if (where === "inside") return { parent, position: (siblings.at(-1)?.position ?? 0) + 1 };
  const i = siblings.findIndex((p) => p.id === target);
  const [before, after] =
    where === "before" ? [siblings[i - 1], siblings[i]] : [siblings[i], siblings[i + 1]];
  return {
    parent,
    position:
      before && after
        ? (before.position + after.position) / 2
        : before
          ? before.position + 1
          : (after?.position ?? 1) - 1,
  };
}

/** How many levels under the first one the sidebar's tree draws. */
export const MAX_DEPTH = 6;
/** How many pages `p` is under. */
function depthOf(pages: Pages, p: PageInfo): number {
  const seen = new Set([p.id]);
  for (let at = topOf(pages, p); at && !seen.has(at); ) {
    seen.add(at);
    const above = pages.find((x) => x.id === at);
    at = above ? topOf(pages, above) : null;
  }
  return seen.size - 1;
}

/**
 * Where page `id` may be moved to by name: any page but itself, those under it, the one it is in, Boni's, and those so
 * deep that the tree would not draw it, or something under it, there.
 */
export function targetsOf(pages: Pages, id: string): PageInfo[] {
  const page = pages.find((p) => p.id === id);
  if (!page) return [];
  const branch = pages.filter((p) => within(pages, p.id, id));
  const tall = Math.max(...branch.map((p) => depthOf(pages, p))) - depthOf(pages, page);
  return pages.filter(
    (p) =>
      !p.template &&
      !branch.includes(p) &&
      p.id !== page.parent &&
      depthOf(pages, p) + 1 + tall <= MAX_DEPTH,
  );
}
