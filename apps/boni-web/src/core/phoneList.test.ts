import { describe, expect, it } from "vitest";
import type { DataRow, DataType } from "./agent.ts";
import { firstRows, foundRows, phoneSections } from "./phoneList.ts";

const def = (roles?: Record<string, string>, more: object = {}): DataType =>
  ({
    id: "t",
    name: "T",
    titleField: "t",
    fields: [
      { id: "t", name: "Título", type: "text" },
      { id: "d", name: "Día", type: "date" },
      { id: "h", name: "Hora", type: "time" },
      { id: "s", name: "Estado", type: "select", options: [{ id: "o", name: "Leído" }] },
    ],
    ...(roles ? { roles } : {}),
    ...more,
  }) as unknown as DataType;
const row = (id: string, d?: string, h?: string, t = id): DataRow =>
  ({ id, values: { t, ...(d ? { d } : {}), ...(h ? { h } : {}) }, updated: 0 }) as DataRow;
const o = { lang: "es", now: "2026-12-21", zone: "Europe/Madrid" };
const ids = (s: ReturnType<typeof phoneSections>) => s.map((x) => [x.key, x.rows.map((r) => r.id)]);

describe("the order a phone's list opens in (task 221, 139)", () => {
  it("what has a day opens at today: what comes, soonest first, then what is past, the latest first", () => {
    const rows = [
      row("nov", "2026-11-07"),
      row("late", "2026-12-21", "18:00"),
      row("never"),
      row("next", "2027-01-03"),
      row("early", "2026-12-21", "09:00"),
      row("yesterday", "2026-12-20"),
    ];
    expect(ids(phoneSections(def({ date: "d", time: "h" }), rows, o))).toEqual([
      ["next", ["early", "late", "next"]],
      ["past", ["yesterday", "nov"]],
      ["undated", ["never"]],
    ]);
    // What is to do in one list, late or not.
    expect(ids(phoneSections(def({ date: "d", time: "h" }), rows, { ...o, todo: true }))).toEqual([
      ["all", ["nov", "yesterday", "early", "late", "next", "never"]],
    ]);
  });
  it("only what is past (the money's): one list, the latest first, with no heading", () => {
    const rows = [row("a", "2026-11-07"), row("b", "2026-12-20")];
    expect(ids(phoneSections(def({ date: "d" }), rows, o))).toEqual([["all", ["b", "a"]]]);
  });
  it("what lasts till today or later has not passed; an instant counts by the device's day", () => {
    const trip = {
      ...row("trip", "2026-12-19"),
      values: { t: "trip", d: "2026-12-19", e: "2026-12-22" },
    };
    const more = phoneSections(def({ date: "d", endDate: "e" }), [trip, row("x", "2026-12-19")], o);
    expect(ids(more)).toEqual([
      ["next", ["trip"]],
      ["past", ["x"]],
    ]);
    // 23:30 UTC of the 20th is the 21st in Madrid.
    const at = phoneSections(
      def({ start: "d" }),
      [row("night", "2026-12-20T23:30:00Z"), row("p", "2026-12-20T10:00:00Z")],
      o,
    );
    expect(ids(at)).toEqual([
      ["next", ["night"]],
      ["past", ["p"]],
    ]);
  });
  it("a date that is not the collection's day (a birthday) orders nothing: by title, as people read it", () => {
    const rows = [
      row("1", "1990-01-01", "", "Zoe"),
      row("2", "1970-01-01", "", "Álvaro"),
      row("3", undefined, "", ""),
      row("4", "1980-01-01", "", "berta"),
    ];
    expect(ids(phoneSections(def(), rows, o))).toEqual([["all", ["2", "4", "1", "3"]]]);
    // Boni's own records come as they are.
    expect(ids(phoneSections(def(undefined, { system: true }), rows, o))).toEqual([
      ["all", ["1", "2", "3", "4"]],
    ]);
  });
  it("its search reads the title, the options by name and the line; the first rows cut across headings", () => {
    const read = { ...row("a", undefined, undefined, "Rayuela"), values: { t: "Rayuela", s: "o" } };
    const rows = [read, row("b", undefined, undefined, "Otra")] as DataRow[];
    const find = (q: string) => foundRows(def(), rows, {}, q, "es").map((r) => r.id);
    expect(find("leido ray")).toEqual(["a"]);
    expect(find("OTRA")).toEqual(["b"]);
    expect(find(" ")).toEqual(["a", "b"]);
    const s = [
      { key: "next" as const, rows },
      { key: "past" as const, rows },
    ];
    expect(ids(firstRows(s, 3))).toEqual([
      ["next", ["a", "b"]],
      ["past", ["a"]],
    ]);
    expect(firstRows(s, 2)).toHaveLength(1);
  });
});
