// What «Lo que Boni recoge» reads of the server's answer (docs/datos.md §6.5).
import { expect, it } from "vitest";
import { daysLeft, keepChoices, parseRecorded, withSeries } from "./observations.ts";

const SERIES = {
  id: "location",
  name: "Dónde has estado",
  on: true,
  ai: "restricted",
  device: "movil",
  keepMonths: null,
  rows: 12,
  bytes: 900,
  first: 5,
  last: 9,
  trash: [{ id: 3, from: 1, to: 2, at: 8, left: 10 }],
};

it("a series as the server says it, and nothing of what is not one", () => {
  const r = parseRecorded({ series: [SERIES, null, { name: "x" }], known: ["location", 3] });
  expect(r).toEqual({
    series: [
      {
        id: "location",
        name: "Dónde has estado",
        on: true,
        device: "movil",
        seen: false,
        keepMonths: null,
        rows: 12,
        bytes: 900,
        first: 5,
        last: 9,
        trash: [{ id: 3, from: 1, to: 2, left: 10 }],
      },
    ],
    known: ["location"],
  });
  for (const odd of [null, [], "x", { series: 3 }])
    expect(parseRecorded(odd)).toEqual({ series: [], known: [] });
  const [s] = r.series;
  if (!s) throw new Error("no series");
  expect(withSeries(r, { ...s, rows: 1 }).series.map((x) => x.rows)).toEqual([1]);
  expect(withSeries({ series: [], known: [] }, s).series).toEqual([s]);
});

it("a stretch with an hour left says a day, never none; what he keeps now is among the choices", () => {
  expect([daysLeft(1), daysLeft(86_400_000), daysLeft(86_400_001)]).toEqual([1, 1, 2]);
  expect(keepChoices(null)).toEqual([3, 12, 24]);
  expect(keepChoices(6)).toEqual([3, 6, 12, 24]);
});
