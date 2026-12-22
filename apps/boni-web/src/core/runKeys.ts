/**
 * The keys of a page's runs of text (components/PageView.tsx): a run keeps its key while any of its blocks stays, so
 * the editor that has the caret is not drawn anew when the run's first block is deleted or another comes before it.
 */
export interface KeyedRun {
  key: string;
  ids: readonly string[];
}

/**
 * The runs of `next` (the ids of their blocks, in the page's order) with their keys: the one of the run drawn before
 * (`before`) that shares most blocks with it, each key given once. A run whose blocks are all new (its whole text
 * written over) keeps the key of the run that was in its place, when none of that one's blocks is left. `caret`: the
 * block being written in; its run takes the key first, however few blocks it has, so the next letter goes where the
 * last one did. `page`: every block of the page; a run whose block is still there as another kind (a «/» line that
 * became a chart or a number) hands its key to no one, and the line after it gets an editor of its own.
 */
export function keyRuns(
  before: readonly KeyedRun[],
  next: readonly (readonly string[])[],
  caret?: string,
  page: ReadonlySet<string> = new Set(),
) {
  const was = new Map<string, number>();
  before.forEach((r, i) => {
    for (const id of r.ids) was.set(id, i);
  });
  const shares: { run: number; old: number; n: number }[] = [];
  const left = new Set<number>();
  next.forEach((ids, run) => {
    const count = new Map<number, number>();
    for (const id of ids) {
      const old = was.get(id);
      if (old !== undefined) count.set(old, (count.get(old) ?? 0) + 1);
    }
    for (const [old, n] of count) {
      shares.push({ run, old, n });
      left.add(old);
    }
  });
  shares.sort((a, b) => b.n - a.n || a.run - b.run || a.old - b.old);
  const writing = caret === undefined ? undefined : was.get(caret);
  const holds = next.findIndex((ids) => caret !== undefined && ids.includes(caret));
  const keys: (string | undefined)[] = next.map(() => undefined);
  const taken = new Set<string>();
  const give = (run: number, old: number) => {
    const key = before[old]?.key;
    if (key === undefined || keys[run] !== undefined || taken.has(key)) return;
    keys[run] = key;
    taken.add(key);
  };
  if (writing !== undefined && holds >= 0) give(holds, writing);
  for (const s of shares) give(s.run, s.old);
  if (before.length === next.length)
    next.forEach((_, i) => {
      if (!left.has(i) && !before[i]?.ids.some((id) => page.has(id))) give(i, i);
    });
  const used = new Set([...before.map((r) => r.key), ...taken]);
  return next.map((ids, i): KeyedRun => {
    let key = keys[i];
    if (key === undefined) {
      key = `run-${ids[0]}`;
      while (used.has(key)) key += "+";
      used.add(key);
    }
    return { key, ids };
  });
}
