/**
 * Stays and trips, worked out of a series of places (docs/datos.md §4.7 and §6.5, DT-29): what a day shows instead of its
 * thousands of points. Pure, and left to right: what it says up to the end of a stay depends on nothing that comes after
 * the row that ended it (`seen`), so going on from there gives the same as starting again (`derived.ts`).
 */

/** A row with a place; `accuracy` in metres when the device said it. */
export interface Point {
  at: number;
  lat: number;
  lon: number;
  accuracy: number | null;
}
export interface Segment {
  kind: "stay" | "trip";
  from: number;
  to: number;
  /** A stay's place: the middle of its points. */
  lat: number | null;
  lon: number | null;
  /** A trip's length, in metres. */
  metres: number;
  /** How many points it comes from. */
  points: number;
  /** The instant of the last row looked at to end it; a stay or a trip not ended yet, `NOT_YET`. */
  seen: number;
}
export interface Span {
  from: number;
  to: number;
}

export const NOT_YET = Number.MAX_SAFE_INTEGER;
/** Up to this far from its middle a point is of the same stay. */
export const STAY_METRES = 150;
const STAY_MS = 10 * 60_000;
/** With nothing recorded for longer than this, nobody knows: a stay ends, and no trip crosses it. */
const SILENCE_MS = 12 * 3_600_000;
/** A point this vague says nothing. */
const VAGUE_METRES = 200;
/** One point off does not end a stay (a bad fix); this many in a row, or for this long, do. */
const AWAY_POINTS = 3;
const AWAY_MS = 5 * 60_000;

const RAD = Math.PI / 180;
const EARTH = 6_371_000;
/** Degrees of longitude from one to another, the short way round. */
const turn = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;
export function metresBetween(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const s =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((turn(a.lon, b.lon) * RAD) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** The middle of some points, kept as they come. */
class Middle {
  private lat = 0;
  private lon = 0;
  n = 0;
  private readonly first: Point;
  constructor(points: readonly Point[]) {
    this.first = points[0] as Point;
    for (const p of points) this.add(p);
  }
  add(p: Point): void {
    this.lat += p.lat - this.first.lat;
    this.lon += turn(this.first.lon, p.lon);
    this.n++;
  }
  get at(): { lat: number; lon: number } {
    const lon = this.first.lon + this.lon / this.n;
    return { lat: this.first.lat + this.lat / this.n, lon: turn(0, lon) };
  }
}

export class Segmenter {
  private out: Segment[] = [];
  /** Where the last trip starts: the end of a stay, or the first point with nothing before. */
  private start: { at: number; lat: number; lon: number } | null;
  private moved = { metres: 0, points: 0, last: null as { lat: number; lon: number } | null };
  /** Points that may be the beginning of a stay. */
  private maybe: Point[] = [];
  private stay: { from: number; to: number; middle: Middle } | null = null;
  /** The points off the stay, not yet enough to end it. */
  private away: Point[] = [];
  private last: number | null;
  private readonly cuts: readonly Span[];

  /** `after`: the stay it goes on from. `cuts`: stretches with nothing: what is before and after is not joined. */
  constructor(cuts: readonly Span[], after: Segment | null = null) {
    this.cuts = cuts;
    this.last = after?.to ?? null;
    this.start =
      after && after.lat !== null && after.lon !== null
        ? { at: after.to, lat: after.lat, lon: after.lon }
        : null;
    this.moved.last = this.start;
  }

  push(p: Point): void {
    if (p.accuracy !== null && p.accuracy > VAGUE_METRES) return;
    const last = this.last;
    if (last !== null && p.at <= last) return; // two rows of one instant are one point
    if (
      last !== null &&
      (p.at - last > SILENCE_MS || this.cuts.some((c) => c.from <= p.at && c.to > last))
    )
      this.stop(p.at);
    this.last = p.at;
    this.take(p);
  }

  /** What has been worked out since the last time it was asked. */
  taken(): Segment[] {
    return this.out.splice(0);
  }

  /** The end of the rows: with what is not ended yet. */
  end(): Segment[] {
    this.stop(NOT_YET);
    return this.taken();
  }

  private take(p: Point): void {
    const s = this.stay;
    if (!s) {
      this.wonder(p);
      return;
    }
    if (metresBetween(s.middle.at, p) <= STAY_METRES) {
      s.middle.add(p);
      s.to = p.at;
      this.away = [];
      return;
    }
    this.away.push(p);
    const from = (this.away[0] as Point).at;
    if (this.away.length >= AWAY_POINTS || p.at - from >= AWAY_MS) this.leave(p.at);
  }

  /** The stay ends; the points off it are looked at again as if just come. */
  private leave(seen: number): void {
    const s = this.stay;
    if (!s) return;
    const { lat, lon } = s.middle.at;
    const { from, to } = s;
    this.out.push({ kind: "stay", from, to, lat, lon, metres: 0, points: s.middle.n, seen });
    this.stay = null;
    this.start = { at: to, lat, lon };
    this.moved = { metres: 0, points: 0, last: this.start };
    for (const p of this.away.splice(0)) this.take(p);
  }

  /** Not in a stay: the oldest points go into the trip until those left are together. */
  private wonder(p: Point): void {
    this.maybe.push(p);
    let middle = new Middle(this.maybe);
    while (this.maybe.some((x) => metresBetween(middle.at, x) > STAY_METRES)) {
      this.move(this.maybe.shift() as Point);
      middle = new Middle(this.maybe);
    }
    const from = (this.maybe[0] as Point).at;
    if (p.at - from < STAY_MS) return;
    this.arrive(from, middle.at, p.at);
    this.stay = { from, to: p.at, middle };
    this.maybe = [];
  }

  private move(p: Point): void {
    if (!this.start) this.start = p;
    if (this.moved.last) this.moved.metres += metresBetween(this.moved.last, p);
    this.moved.last = p;
    this.moved.points++;
  }

  /** The trip up to `at`, when there is one. */
  private arrive(at: number, where: { lat: number; lon: number }, seen: number): void {
    const from = this.start?.at;
    if (from !== undefined && from < at) {
      const { metres, points, last } = this.moved;
      this.out.push({
        kind: "trip",
        from,
        to: at,
        lat: null,
        lon: null,
        metres: Math.round(metres + (last ? metresBetween(last, where) : 0)),
        points,
        seen,
      });
    }
    this.start = null;
    this.moved = { metres: 0, points: 0, last: null };
  }

  /** Nothing joins what came before with what comes next. */
  private stop(seen: number): void {
    // Points off a stay may themselves be the beginning of another.
    while (this.stay) this.leave(seen);
    for (const p of this.maybe.splice(0)) this.move(p);
    const { last, points } = this.moved;
    // Up to the last point seen on the way; a stay with nothing after it is no trip.
    if (last && points && this.last !== null) this.arrive(this.last, last, seen);
    this.start = null;
    this.moved = { metres: 0, points: 0, last: null };
  }
}

/** Segments without what a cut took: a stay keeps what is left of it, a trip that lost a part is not one any more. */
export function without(segments: readonly Segment[], cuts: readonly Span[]): Segment[] {
  let out = [...segments];
  for (const c of cuts)
    out = out.flatMap((s) => {
      if (s.to < c.from || s.from >= c.to) return [s];
      if (s.kind === "trip") return [];
      return [
        ...(s.from < c.from ? [{ ...s, to: c.from }] : []),
        ...(s.to >= c.to ? [{ ...s, from: c.to }] : []),
      ].filter((x) => x.to > x.from);
    });
  return out;
}

/** Segments inside `[from, to)`: what crosses a side is cut there. */
export const within = (segments: readonly Segment[], span: Span): Segment[] =>
  segments
    .filter((s) => s.from < span.to && s.to > span.from)
    .map((s) => ({ ...s, from: Math.max(s.from, span.from), to: Math.min(s.to, span.to) }));

/** A break in one stay this short is not told: a bad minute, or the seam between a month summed up and the next. */
const SEAM_MS = 10 * 60_000;

/** As they are shown: two stays in one place with a moment between them are one. */
export function joined(segments: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of [...segments].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const between = out.at(-1)?.kind === "trip" ? out.at(-1) : null;
    const was = between ? out.at(-2) : out.at(-1);
    if (
      was?.kind === "stay" &&
      s.kind === "stay" &&
      s.from - was.to <= SEAM_MS &&
      metresBetween(was as { lat: number; lon: number }, s as { lat: number; lon: number }) <=
        STAY_METRES
    ) {
      if (between) out.pop();
      const n = was.points + s.points;
      const [a, b] = [was.points / n, s.points / n];
      out[out.length - 1] = {
        ...was,
        to: s.to,
        lat: (was.lat as number) * a + (s.lat as number) * b,
        lon: turn(0, (was.lon as number) + turn(was.lon as number, s.lon as number) * b),
        points: n,
        seen: s.seen,
      };
    } else out.push(s);
  }
  return out;
}
