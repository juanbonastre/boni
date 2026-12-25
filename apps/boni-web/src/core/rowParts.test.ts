import { describe, expect, it } from "vitest";
import {
  newReading,
  overKept,
  partGot,
  withPart as put,
  type Reading,
  someMoved,
  whenWhole,
} from "./rowParts.ts";

/** A collection read in parts while its rows change (task 213; `loadRows` in store.ts). */
type Row = { id: string; updated: number; title: string };
const withPart = (here: Row[], part: Row[], reading: Reading) => {
  partGot(part, reading);
  return put(here, part, reading);
};
const row = (id: string, updated: number, title = id) => ({ id, updated, title });

describe("a collection read in parts", () => {
  it("puts each part after what is here, a row given twice once", () => {
    const reading = newReading();
    const first = withPart([], [row("a", 9), row("b", 8)], reading);
    const all = withPart(first, [row("b", 8), row("c", 7)], reading);
    expect(all.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(whenWhole(all, reading)).toEqual(all);
  });

  it("a row changed here while they come stays as it is, and one deleted here does not come back", () => {
    const here = [row("a", 5), row("b", 5, "escrita")];
    const reading = newReading(here);
    // Written, its answer still to come (the same instant), and one the server already answered.
    reading.written.add("b");
    reading.gone.add("c");
    const part = [row("a", 5, "del servidor"), row("b", 5), row("c", 5), row("d", 5)];
    expect(withPart(here, part, reading).map((r) => r.title)).toEqual([
      "del servidor",
      "escrita",
      "d",
    ]);
    expect(withPart([row("a", 9, "nueva")], part, reading)[0]?.title).toBe("nueva");
  });

  it("read again, the rows from before stay until the last part, then the ones no part brought go", () => {
    const here = [row("a", 5), row("b", 4), row("borrada", 3)];
    const reading = newReading(here);
    const first = withPart(here, [row("a", 6)], reading);
    expect(first.map((r) => r.id)).toEqual(["a", "b", "borrada"]);
    // One made here meanwhile was in no part either: it stays.
    const all = withPart([row("nueva", 9), ...first], [row("b", 4)], reading);
    expect(whenWhole(all, reading).map((r) => r.id)).toEqual(["nueva", "a", "b"]);
  });

  it("one written while they come moved to the front, in no part: it stays, and the parts say one is missing", () => {
    const here = [row("a", 5), row("b", 4), row("c", 3)];
    const reading = newReading(here);
    const first = withPart(here, [row("a", 5)], reading);
    reading.written.add("c");
    const all = withPart(first, [row("b", 4)], reading);
    expect(someMoved(reading, 3)).toBe(true);
    expect(whenWhole(all, reading).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("one deleted after its part came does not hide that another moved", () => {
    const reading = newReading();
    withPart([], [row("a", 5), row("b", 4)], reading);
    expect(someMoved(reading, 2)).toBe(false);
    reading.gone.add("a");
    // Two are left there, «b» and one that no part brought.
    expect(someMoved(reading, 2)).toBe(true);
  });

  it("D-110 · DT-52 · shown from what is kept, the server's rows and order take its place, but for what was done here since", () => {
    const here = [row("nueva", 9), row("a", 5), row("b", 7), row("c", 3), row("vieja", 2)];
    const reading = newReading([row("a", 5), row("b", 4), row("c", 3), row("vieja", 2)]);
    for (const id of ["nueva", "b", "c"]) reading.written.add(id);
    reading.gone.add("d");
    const got = [row("d", 8), row("c", 6), row("b", 4), row("a", 5)];
    // «c» changed elsewhere after it was written here; «b» was read before it was; «vieja» is not there any more.
    expect(overKept(here, got, reading).map((r) => [r.id, r.updated])).toEqual([
      ["nueva", 9],
      ["c", 6],
      ["b", 7],
      ["a", 5],
    ]);
  });
});
