import { describe, expect, it } from "vitest";
import {
  backInPlace,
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

  it("a row that was not here goes by its date among those here, first, between two or last (task 329)", () => {
    const here = [row("a", 9), row("c", 6), row("d", 5), row("f", 3)];
    const part = "nabxcdef".split("").map((id, i) => row(id, 10 - i));
    const ids = (r: Row[]) => r.map((x) => x.id).join("");
    expect(ids(withPart(here, part, newReading(here)))).toBe("nabxcdef");
    // In two parts, the new one where they meet.
    const reading = newReading(here);
    const first = withPart(here, part.slice(0, 3), reading);
    expect(ids(first)).toBe("nabcdf");
    expect(ids(withPart(first, part.slice(3), reading))).toBe("nabxcdef");
    // One edited here stays where it is on the screen, and is no guide to where the others go.
    const edited = [row("b", 8), row("c", 7), row("d", 6), row("e", 11)];
    const server = [row("n", 12), row("e", 11), row("a", 9), row("b", 8), row("c", 7), row("d", 6)];
    expect(ids(withPart(edited, server, newReading(edited)))).toBe("nabcde");
  });

  it("a row brought back goes where it was on the screen, whatever was edited, added or deleted since (task 329)", () => {
    const was = "abcdef".split("").map((id) => row(id, 5));
    const back = (now: string, ...gone: string[]) =>
      backInPlace(
        now.split("").map((id) => row(id, id === "c" ? 9 : 5)),
        was,
        gone,
      )
        .map((r) => r.id)
        .join("");
    expect(back("acdef", "b")).toBe("abcdef");
    expect(back("bcdef", "a")).toBe("abcdef");
    expect(back("cd", "a", "b", "e", "f")).toBe("abcdef");
    // One added on top stays there; one that did not come back is not shown; none left, those that came.
    expect(back("nbcdef", "a")).toBe("nabcdef");
    expect(back("def", "c")).toBe("cdef");
    expect(back("", "a", "f")).toBe("af");
    // Here already, read again meanwhile: once.
    expect(back("abcdef", "b")).toBe("abcdef");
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
