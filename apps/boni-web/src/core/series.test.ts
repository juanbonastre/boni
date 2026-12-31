// Which rows are one day of a repeated event, and that it is asked with Boni Calendar's words (task 390, D-143).
import { describe, expect, it } from "vitest";
import { t as calendarWord, type Key, setLocale } from "../../../calendar-web/src/i18n.ts";
import { translator } from "../i18n.ts";
import type { DataRow } from "./agent.ts";
import { lastKnown, repeating, repeatsFrom } from "./series.ts";

const when = { kind: "split", date: "f_d", startTime: "f_h" };
const each = { when, tz: "Europe/Madrid", series: { id: "f_s", rule: "f_r" }, alone: ["f_ok"] };
const one = { when, tz: "Europe/Madrid", master: { rule: "f_r", out: "f_out" } };
const WEEKLY = "FREQ=WEEKLY;BYDAY=TH";
const row = (id: string, values: object) => ({ id, type: "t_a", values }) as unknown as DataRow;

describe("D-143 · what repeats", () => {
  it("is what the server says, and nothing for an older one or what cannot be read", () => {
    expect(repeatsFrom(each)).toEqual(each);
    expect(repeatsFrom(one)).toEqual({ ...one, alone: [] });
    for (const bad of [
      undefined,
      null,
      "x",
      { ...each, tz: 1 },
      { ...each, when: { kind: "split" } },
      { when, tz: "UTC" },
      { ...each, series: { id: "f_s" } },
    ])
      expect(repeatsFrom(bad)).toBeUndefined();
  });

  it("a row of several, one with its rule, one alone of its series and one of none", () => {
    const kinds = { t_a: repeatsFrom(each) as never, t_b: repeatsFrom(one) as never };
    const [a, b] = [row("a", { f_s: "s1" }), row("b", { f_s: "s1" })];
    expect(repeating(kinds, "t_a", a)).toBe("each");
    expect(repeating(kinds, "t_a", a, [a, b])).toBe("each");
    expect(repeating(kinds, "t_a", a, [a, row("c", { f_s: "s2" })])).toBeNull();
    expect(repeating(kinds, "t_a", row("d", {}))).toBeNull();
    expect(repeating(kinds, "t_b", row("e", { f_r: WEEKLY }))).toBe("one");
    expect(repeating(kinds, "t_b", row("f", { f_r: "every now and then" }))).toBeNull();
    expect(repeating(kinds, "t_other", a)).toBeNull();
  });

  it("the last one known of a series is marked when the change reached it", () => {
    const kinds = { t_a: repeatsFrom(each) as never };
    const its = ["2031-01-02", "2031-01-09"].map((d, i) => ({
      id: `r${i}`,
      type: "t_a",
      values: { f_s: "s1", f_d: d },
    }));
    const done = { gone: ["r1"], set: [{ id: "r0", values: {} }], made: [] };
    expect([...lastKnown(kinds, its, done)]).toEqual(["r1"]);
    expect([...lastKnown(kinds, its, { ...done, gone: [] })]).toEqual([]);
  });

  it("is asked with the calendar's words, in Spanish and in English", () => {
    const keys = [
      ...["editTitle", "deleteTitle", "hint", "keepPast", "this", "following", "all"],
      ...["editMany", "deleteMany", "hintMany", "these", "followingMany", "allMany"],
    ].map((k) => `scope.${k}`);
    keys.push("series.deleted", "series.deletedFrom", "series.deletedSeveral");
    for (const lang of ["es", "en"] as const) {
      setLocale(lang);
      expect(keys.map((k) => translator(lang)(k))).toEqual(keys.map((k) => calendarWord(k as Key)));
    }
  });
});
