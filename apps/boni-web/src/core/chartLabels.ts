/**
 * Where a chart's texts go (problems 404 and 460): the value over each column or point and the average's name are
 * written only where they fit, never over another text, a neighbour's bar or a line. Pure: the chart measures its texts
 * and its marks (components/Chart.tsx) and draws what this gives a place to.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
/** A text and the places it may take, best first. */
export interface Wanted {
  id: string;
  spots: Box[];
  /** It has a ground of its own: with no free place it may cover a mark, never another text. */
  over?: boolean;
}

/** The space left between two texts. */
const GAP = 3;

const apart = (a: Box, b: Box, gap = 0) =>
  a.right + gap <= b.left || b.right + gap <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/** Whether a line goes through a box (Liang and Barsky's clipping). */
export function crosses({ x1, y1, x2, y2 }: Line, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [step, room] of [
    [x1 - x2, x1 - box.left],
    [x2 - x1, box.right - x1],
    [y1 - y2, y1 - box.top],
    [y2 - y1, box.bottom - y1],
  ] as const) {
    if (step === 0) {
      if (room <= 0) return false;
    } else if (step < 0) from = Math.max(from, room / step);
    else to = Math.min(to, room / step);
  }
  return from < to;
}

/** Each text's place, in order (the first asked has the first choice), all inside `area`; one that fits nowhere has none. */
export function placeLabels(
  wanted: readonly Wanted[],
  marks: { boxes?: readonly Box[]; lines?: readonly Line[] },
  area: Box,
): Map<string, Box> {
  const placed = new Map<string, Box>();
  const inside = (b: Box) =>
    b.left >= area.left && b.right <= area.right && b.top >= area.top && b.bottom <= area.bottom;
  const amongTexts = (b: Box) => inside(b) && [...placed.values()].every((p) => apart(b, p, GAP));
  const clear = (b: Box) =>
    amongTexts(b) &&
    (marks.boxes ?? []).every((m) => apart(b, m)) &&
    !(marks.lines ?? []).some((l) => crosses(l, b));
  for (const w of wanted) {
    const spot = w.spots.find(clear) ?? (w.over ? w.spots.find(amongTexts) : undefined);
    if (spot) placed.set(w.id, spot);
  }
  return placed;
}
