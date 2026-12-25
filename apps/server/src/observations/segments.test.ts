// Stays and trips out of a series of places (DT-29): what a day shows, and that going on gives the same as starting again.
import { describe, expect, it } from "vitest";
import {
  joined,
  metresBetween,
  type Point,
  type Segment,
  Segmenter,
  type Span,
  within,
  without,
} from "./segments.ts";
import { dice, life, PLACES } from "./test-util.ts";

const T0 = Date.UTC(2026, 2, 2, 8);
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (
  minute: number,
  p: { lat: number; lon: number },
  accuracy: number | null = 10,
): Point => ({
  at: T0 + minute * MIN,
  lat: p.lat,
  lon: p.lon,
  accuracy,
});
const [home, work] = PLACES;
const run = (points: Point[], cuts: Span[] = []): Segment[] => {
  const w = new Segmenter(cuts);
  for (const p of points) w.push(p);
  return w.end();
};
const told = (s: Segment[]) =>
  s.map((x) => `${x.kind} ${(x.from - T0) / MIN}-${(x.to - T0) / MIN}`);
const every = (from: number, to: number, p: { lat: number; lon: number }, step = 5) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => at(from + i * step, p));
const half = { lat: (home.lat + work.lat) / 2, lon: (home.lon + work.lon) / 2 };

describe("a day", () => {
  it("is where he was and how he went from one place to the other", () => {
    const day = run([...every(0, 60, home), at(70, half), ...every(80, 200, work)]);
    expect(told(day)).toEqual(["stay 0-60", "trip 60-80", "stay 80-200"]);
    expect(metresBetween(day[0] as never, home)).toBeLessThan(1);
    const straight = metresBetween(home, work);
    expect(day[1]?.metres).toBeGreaterThan(straight * 0.99);
    expect(day[1]?.metres).toBeLessThan(straight * 1.01);
  });

  it("one bad point does not end a stay, nor does one that does not know where it is", () => {
    const bad = [...every(0, 30, home), at(33, work), ...every(35, 60, home)];
    expect(told(run(bad))).toEqual(["stay 0-60"]);
    const vague = [...every(0, 30, home), ...[31, 32, 33, 34].map((m) => at(m, work, 900))];
    expect(told(run([...vague, ...every(35, 60, home)]))).toEqual(["stay 0-60"]);
  });

  it("a night with the phone quiet is a stay; half a day of silence is not told", () => {
    expect(told(run([at(0, home), at(9 * 60, home)]))).toEqual([`stay 0-${9 * 60}`]);
    const lost = [...every(0, 30, home), ...every(30 + 13 * 60, 13 * 60 + 60, home)];
    expect(told(run(lost))).toEqual(["stay 0-30", `stay ${30 + 13 * 60}-${13 * 60 + 60}`]);
  });

  it("nothing is joined across what was deleted", () => {
    const points = every(0, 120, home);
    const cut = { from: T0 + 41 * MIN, to: T0 + 69 * MIN };
    const left = points.filter((p) => p.at < cut.from || p.at >= cut.to);
    expect(told(run(left, [cut]))).toEqual(["stay 0-40", "stay 70-120"]);
    expect(told(joined(run(left, [cut])))).toEqual(["stay 0-40", "stay 70-120"]);
  });

  it("holds on the other side of the world", () => {
    const fiji = [
      every(0, 60, { lat: -17, lon: 179.9999 }),
      every(61, 120, { lat: -17, lon: -179.9999 }),
    ];
    const day = run(fiji.flat());
    expect(told(day)).toEqual(["stay 0-116"]);
    expect(Math.abs(day[0]?.lon as number)).toBeGreaterThan(179.99);
  });
});

describe("what is kept of a stretch", () => {
  const stay = (a: number, b: number): Segment => ({
    kind: "stay",
    from: a,
    to: b,
    ...home,
    metres: 0,
    points: 2,
    seen: b,
  });
  const trip: Segment = { ...stay(100, 200), kind: "trip", lat: null, lon: null };
  it("a stay keeps what is left of it on each side; a trip that lost a part is none", () => {
    const cut = [{ from: 40, to: 60 }];
    expect(without([stay(0, 100)], cut).map((s) => [s.from, s.to])).toEqual([
      [0, 40],
      [60, 100],
    ]);
    expect(without([trip], [{ from: 150, to: 160 }])).toEqual([]);
    expect(without([trip, stay(0, 30)], cut)).toEqual([trip, stay(0, 30)]);
  });
  it("two halves of a stay, one side of a month and the other, are told as one", () => {
    const whole = stay(0, 40 * HOUR);
    const halves = [
      ...within([whole], { from: 0, to: 20 * HOUR }),
      ...within([whole], { from: 20 * HOUR, to: 50 * HOUR }),
    ];
    expect(joined(halves)).toMatchObject([{ from: 0, to: 40 * HOUR }]);
  });
});

describe("going on from a stay (DT-29)", () => {
  it("gives the same as starting again, for any day and from any stay that was over by then", () => {
    let tried = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const rnd = dice(seed * 7);
      const points = life(T0, T0 + 4 * 24 * HOUR, seed).map((r) => ({
        at: r.at,
        lat: r.values.lat as number,
        lon: r.values.lon as number,
        accuracy: r.values.accuracy as number,
      }));
      const c = T0 + rnd() * 4 * 24 * HOUR;
      const cuts = rnd() < 0.5 ? [{ from: c, to: c + 3 * HOUR }] : [];
      const left = points.filter((p) => cuts.every((x) => p.at < x.from || p.at >= x.to));
      const whole = run(left, cuts);
      expect(whole.length).toBeGreaterThan(3);
      for (let i = 1; i < whole.length; i++)
        expect((whole[i] as Segment).from).toBeGreaterThanOrEqual((whole[i - 1] as Segment).to);
      for (const s of whole.filter((x) => x.kind === "stay" && x.seen < Number.MAX_SAFE_INTEGER)) {
        const on = new Segmenter(cuts, s);
        for (const p of left) if (p.at > s.to) on.push(p);
        expect(on.end(), `seed ${seed}, from ${s.to}`).toEqual(whole.filter((x) => x.from >= s.to));
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(100);
  });
});
