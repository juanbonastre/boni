import { describe, expect, it } from "vitest";
import { type Box, crosses, placeLabels } from "./chartLabels.ts";

/** Where a chart's texts go (problems 404 and 460): only where they cover nothing. */
const AREA: Box = { left: 0, top: 0, right: 300, bottom: 200 };
/** A text 40 wide and 10 high with its middle at `x`, over `y`. */
const over = (x: number, y: number): Box => ({
  left: x - 20,
  right: x + 20,
  top: y - 14,
  bottom: y - 4,
});
/** The columns of `heights`, one every `band`, 20 wide. */
const columns = (heights: number[], band: number): Box[] =>
  heights.map((h, i) => ({
    left: band * (i + 0.5) - 10,
    right: band * (i + 0.5) + 10,
    top: 200 - h,
    bottom: 200,
  }));
const labelled = (heights: number[], band: number) => {
  const boxes = columns(heights, band);
  const wanted = heights.map((h, i) => ({
    id: String(i),
    spots: [over(band * (i + 0.5), 200 - h)],
  }));
  return [...placeLabels(wanted, { boxes }, AREA).keys()].map(Number).sort((a, b) => a - b);
};

describe("placeLabels", () => {
  it("problem 460 · writes every value where there is room, and none over a taller neighbour or another value", () => {
    expect(labelled([50, 100, 60, 90], 60)).toEqual([0, 1, 2, 3]);
    // Narrow columns, as on the phone: the peak has the air of its neighbours, they have none.
    expect(labelled([50, 100, 60], 27)).toEqual([1]);
    // As high as each other: only those whose texts leave room to one another.
    expect(labelled([80, 80, 80, 80], 27)).toEqual([1, 3]);
  });

  it("problem 404 · keeps a value off the line that would strike it through, and takes its next place", () => {
    const lines = [{ x1: 0, x2: 300, y1: 91, y2: 91 }];
    const first = over(50, 100);
    const next = over(50, 90);
    expect(placeLabels([{ id: "v", spots: [first] }], { lines }, AREA).has("v")).toBe(false);
    expect(placeLabels([{ id: "v", spots: [first, next] }], { lines }, AREA).get("v")).toEqual(
      next,
    );
  });

  it("problem 404 · the average's name may cover a column when nothing is free, never another text", () => {
    const boxes = columns([150, 150, 150, 150, 150], 60);
    const name = { id: "average", spots: [over(50, 120), over(250, 120)], over: true };
    expect(placeLabels([name], { boxes }, AREA).get("average")).toEqual(over(50, 120));
    const value = { id: "v", spots: [over(60, 118)] };
    expect(placeLabels([value, name], {}, AREA).get("average")).toEqual(over(250, 120));
    const both = [value, { id: "w", spots: [over(240, 118)] }, name];
    expect(placeLabels(both, {}, AREA).has("average")).toBe(false);
  });

  it("nothing is written outside the chart", () => {
    expect(placeLabels([{ id: "v", spots: [over(10, 50)] }], {}, AREA).size).toBe(0);
    expect(placeLabels([{ id: "v", spots: [over(20, 14)] }], {}, AREA).size).toBe(1);
  });
});

it("a line crosses a box only when it goes through it", () => {
  const box = over(50, 100);
  expect(crosses({ x1: 0, y1: 0, x2: 100, y2: 184 }, box)).toBe(true);
  expect(crosses({ x1: 40, y1: 90, x2: 45, y2: 92 }, box)).toBe(true);
  expect(crosses({ x1: 0, y1: 100, x2: 100, y2: 100 }, box)).toBe(false);
  expect(crosses({ x1: 0, y1: 40, x2: 20, y2: 200 }, box)).toBe(false);
});
