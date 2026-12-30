/**
 * Where the timed events of one day sit side by side: clusters of overlapping events, a column each and the free
 * columns to the right they may span.
 */
import type { CivilDay } from "./time.ts";

export interface TimedItem {
  id: string;
  /** Minutes since the day's local midnight. */
  start: number;
  end: number;
}

export interface Placed {
  id: string;
  /** Column index inside its overlap cluster. */
  col: number;
  /** Number of columns of the cluster. */
  cols: number;
  /** Columns this item spans to the right (>= 1), using free space. */
  span: number;
}

/** Events of a cluster with more at once than fit: the last column holds one box in their place, «+N». */
export interface Crowd {
  ids: string[];
  /** From the first of them to the end of the last one. */
  start: number;
  end: number;
  /** The columns of its cluster: it takes the last one. */
  cols: number;
}

/** Events shorter than this are laid out as if they were this long (it is their minimum height). */
export const MIN_LAYOUT_MINUTES = 20;

/**
 * Side-by-side layout of overlapping timed items of one day. Items are grouped in clusters of
 * transitively overlapping events; inside a cluster each gets the first free column, and then
 * expands to the right while the next columns are free during its span. In a cluster of more than `maxCols`
 * columns, the items past the last but one are not placed: they go together in `crowds`, those that overlap in one.
 * The `first` ones have a column before the others, as many of them as fit.
 */
export function layoutColumns(
  items: TimedItem[],
  maxCols = Number.POSITIVE_INFINITY,
  first: readonly string[] = [],
): { placed: Placed[]; crowds: Crowd[] } {
  const crowds: Crowd[] = [];
  const sorted = [...items]
    .map((it) => ({ ...it, end: Math.max(it.end, it.start + MIN_LAYOUT_MINUTES) }))
    .sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));

  const out: Placed[] = [];
  let i = 0;
  while (i < sorted.length) {
    const cluster: (typeof sorted)[number][] = [];
    let clusterEnd = -Infinity;
    while (i < sorted.length) {
      const it = sorted[i];
      if (!it || (cluster.length > 0 && it.start >= clusterEnd)) break;
      cluster.push(it);
      clusterEnd = Math.max(clusterEnd, it.end);
      i++;
    }
    const colEnds: number[] = [];
    const cols: number[] = [];
    for (const it of cluster) {
      let c = colEnds.findIndex((e) => e <= it.start);
      if (c < 0) {
        c = colEnds.length;
        colEnds.push(it.end);
      } else {
        colEnds[c] = it.end;
      }
      cols.push(c);
    }
    const crowded = colEnds.length > maxCols;
    const total = crowded ? Math.max(1, Math.floor(maxCols)) : colEnds.length;
    const room = crowded ? total - 1 : total;
    const wanted = first.flatMap((id) => {
      const idx = cluster.findIndex((it) => it.id === id);
      return idx < 0 ? [] : [idx];
    });
    if (wanted.some((idx) => (cols[idx] ?? 0) >= room)) {
      // Laid out again, those first: each in the first column where nothing is at its time.
      const byCol: (typeof cluster)[] = [];
      const rest = cluster.map((_, idx) => idx).filter((idx) => !wanted.includes(idx));
      for (const idx of [...new Set(wanted), ...rest]) {
        const it = cluster[idx];
        if (!it) continue;
        let c = byCol.findIndex((col) => col.every((o) => o.end <= it.start || o.start >= it.end));
        if (c < 0) c = byCol.push([]) - 1;
        byCol[c]?.push(it);
        cols[idx] = c;
      }
    }
    let crowd: Crowd | undefined;
    for (const [idx, it] of cluster.entries()) {
      const col = cols[idx] ?? 0;
      if (col >= room) {
        if (crowd && it.start < crowd.end) {
          crowd.ids.push(it.id);
          crowd.end = Math.max(crowd.end, it.end);
        } else {
          crowd = { ids: [it.id], start: it.start, end: it.end, cols: total };
          crowds.push(crowd);
        }
        continue;
      }
      let span = 1;
      for (let c = col + 1; c < room; c++) {
        const blocked = cluster.some(
          (o, oi) => cols[oi] === c && o.start < it.end && o.end > it.start,
        );
        if (blocked) break;
        span++;
      }
      out.push({ id: it.id, col, cols: total, span });
    }
  }
  // One alone needs no box over it: it takes that column itself.
  for (const c of crowds)
    if (c.ids.length === 1)
      out.push({ id: c.ids[0] ?? "", col: c.cols - 1, cols: c.cols, span: 1 });
  return { placed: out, crowds: crowds.filter((c) => c.ids.length > 1) };
}

export interface SpanItem {
  id: string;
  startDay: CivilDay;
  endDay: CivilDay; // inclusive
  /** Placed before the others when negative (what is just made), and after them when positive (a done task). */
  rank?: number;
}

export interface PlacedSpan {
  id: string;
  lane: number;
  /** Clipped to the range. */
  startDay: CivilDay;
  endDay: CivilDay;
  clippedStart: boolean;
  clippedEnd: boolean;
}

/** Lane assignment for multi-day bars (all-day row, month rows) inside [rangeStart, rangeEnd]. */
export function layoutSpans(
  items: SpanItem[],
  rangeStart: CivilDay,
  rangeEnd: CivilDay,
): PlacedSpan[] {
  const inRange = items
    .filter((it) => it.endDay >= rangeStart && it.startDay <= rangeEnd)
    .sort(
      (a, b) =>
        (a.rank ?? 0) - (b.rank ?? 0) ||
        a.startDay - b.startDay ||
        b.endDay - b.startDay - (a.endDay - a.startDay) ||
        a.id.localeCompare(b.id),
    );
  const lanes: [CivilDay, CivilDay][][] = [];
  return inRange.map((it) => {
    const startDay = Math.max(it.startDay, rangeStart);
    const endDay = Math.min(it.endDay, rangeEnd);
    let lane = lanes.findIndex((l) => l.every(([from, to]) => to < startDay || from > endDay));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane]?.push([startDay, endDay]);
    return {
      id: it.id,
      lane,
      startDay,
      endDay,
      clippedStart: it.startDay < rangeStart,
      clippedEnd: it.endDay > rangeEnd,
    };
  });
}

/**
 * Of the spans placed in lanes, those seen in a row of `max` lines, and the ones left out of each day: a day with more
 * than `max` gives its last line to «+N más».
 */
export function fitSpans(
  placed: readonly PlacedSpan[],
  max: number,
): { shown: PlacedSpan[]; more: Map<CivilDay, string[]> } {
  const full = new Set<CivilDay>();
  const each = (s: PlacedSpan, on: (day: CivilDay) => void) => {
    for (let d = s.startDay; d <= s.endDay; d++) on(d);
  };
  for (const s of placed) if (s.lane >= max) each(s, (d) => full.add(d));
  const more = new Map<CivilDay, string[]>();
  const shown = placed.filter((s) => {
    let fits = s.lane < max - 1;
    if (s.lane === max - 1) {
      fits = true;
      each(s, (d) => {
        if (full.has(d)) fits = false;
      });
    }
    if (!fits) each(s, (d) => more.set(d, [...(more.get(d) ?? []), s.id]));
    return fits;
  });
  return { shown, more };
}
