/** What «Buscar» and «Mover a…» look for in the pages' titles, and where each page is. */
import type { PageInfo } from "../core/agent.ts";

export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** The words typed, folded: a page is found when its title has every one of them, anywhere and in any order. */
export const wordsOf = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** Where a page is: the names of the pages above it. */
export function pathOf(p: PageInfo, pages: readonly PageInfo[], untitled: string): string {
  const names: string[] = [];
  const seen = new Set([p.id]);
  for (let at = p.parent; at && !seen.has(at); ) {
    seen.add(at);
    const q = pages.find((x) => x.id === at);
    if (!q) break;
    names.unshift(q.title || untitled);
    at = q.parent;
  }
  return names.join(" / ");
}
