/** (test) What a change by hand in a record's when writes, and how a card says one (core/when.ts). */
import { describe, expect, it } from "vitest";
import type { DataType, DataValue } from "./agent.ts";
import { coincide, saidWhen, seenWhen, withItsEnd, withTheirEnds } from "./when.ts";

const TZ = "Europe/Madrid";
const type = (roles: Record<string, string>) =>
  ({ id: "t_x", name: "X", fields: [], roles }) as unknown as DataType;
/** A day and its hours apart, as the owner's agenda keeps them. */
const SPLIT = type({ date: "f_dia", time: "f_de", endTime: "f_a" });
const at = (dia: string, de: DataValue, a: DataValue) => ({ f_dia: dia, f_de: de, f_a: a });
/** Two instants. */
const INSTANTS = type({ start: "f_i", end: "f_f" });

describe("a record's when changed by hand", () => {
  it("problems 116 and 302 · a start that moves takes its end, so it lasts the same", () => {
    const before = at("2026-12-22", "10:00", "11:30");
    expect(withItsEnd(SPLIT, before, "f_de", "12:00", TZ)).toEqual({ f_de: "12:00", f_a: "13:30" });
    const two = { f_i: "2026-12-22T09:00:00.000Z", f_f: "2026-12-22T10:00:00.000Z" };
    const moved = withItsEnd(INSTANTS, two, "f_i", "2026-12-23T12:00:00.000Z", TZ);
    expect(Date.parse(moved?.f_f as string)).toBe(Date.parse("2026-12-23T13:00:00.000Z"));
    // No end, or a field that is not of its when: only what was changed.
    expect(withItsEnd(SPLIT, at("2026-12-22", "10:00", null), "f_de", "12:00", TZ)).toEqual({
      f_de: "12:00",
    });
    expect(withItsEnd(SPLIT, before, "f_titulo", "Otro", TZ)).toEqual({ f_titulo: "Otro" });
  });

  it("problems 132 and 137 · an end before its start is not taken; a record already so can have its start put right", () => {
    const before = at("2026-12-22", "10:00", "11:00");
    expect(withItsEnd(SPLIT, before, "f_a", "09:00", TZ)).toBeNull();
    expect(withItsEnd(SPLIT, before, "f_a", "12:00", TZ)).toEqual({ f_a: "12:00" });
    const wrong = at("2026-12-22", "12:00", "11:00");
    expect(withItsEnd(SPLIT, wrong, "f_de", "10:00", TZ)).toMatchObject({ f_de: "10:00" });
  });

  it("D-170 · several changed at once: a start takes its end unless the end is among them, in any order, and none is taken when the end is before", () => {
    const before = at("2026-12-22", "10:00", "11:30");
    const all = (v: Record<string, DataValue>) => withTheirEnds(SPLIT, before, v, TZ);
    expect(all({ f_de: "12:00", f_x: 1 })).toEqual({ f_de: "12:00", f_a: "13:30", f_x: 1 });
    expect(all({ f_a: "09:00", f_de: "08:00" })).toEqual({ f_a: "09:00", f_de: "08:00" });
    expect(all({ f_de: "08:00", f_a: "09:00" })).toEqual({ f_a: "09:00", f_de: "08:00" });
    expect(all({ f_de: "12:00", f_a: "11:00" })).toBeNull();
    // Its day and its hour together, whichever comes first: it still lasts the same.
    for (const de of ["11:00", "12:00"]) {
      const both = { f_dia: "2026-12-23", f_de: de, f_a: de === "11:00" ? "12:30" : "13:30" };
      expect(all({ f_dia: "2026-12-23", f_de: de })).toEqual(both);
      expect(all({ f_de: de, f_dia: "2026-12-23" })).toEqual(both);
    }
  });

  it("problem 301 · a card says a when by its day and hours, whichever fields hold it, and which ones coincide", () => {
    expect(saidWhen({ date: "2026-12-22", time: "10:00", endTime: "11:00" }, TZ)).toEqual({
      day: "2026-12-22",
      start: "10:00",
      end: "11:00",
    });
    expect(
      saidWhen({ start: "2026-12-22T09:00:00.000Z", end: "2026-12-22T10:30:00.000Z" }, TZ),
    ).toEqual({ day: "2026-12-22", start: "10:00", end: "11:30" });
    const hours = (start: string | null, end: string | null) => ({ start, end });
    expect(coincide(hours("10:00", "11:00"), hours("10:30", null))).toBe(true);
    expect(coincide(hours("10:00", "11:00"), hours("11:00", "12:00"))).toBe(false);
    expect(coincide(hours(null, null), hours("10:00", "11:00"))).toBe(false);
    // One that ends past midnight goes on to the end of its day.
    expect(coincide(hours("22:00", "01:00"), hours("23:00", "23:30"))).toBe(true);
    expect(coincide(hours("22:00", "01:00"), hours("00:00", "00:30"))).toBe(false);
  });

  it("D-141 · one with its own zone is said by the clock of here; an instant is already (task 397)", () => {
    const NY = "America/New_York";
    const said = { date: "2026-12-22", time: "18:30", endTime: "20:00" };
    expect(seenWhen(said, NY, "Europe/Madrid")).toEqual({
      day: "2026-12-23",
      start: "00:30",
      end: "02:00",
    });
    const own = { day: "2026-12-22", start: "18:30", end: "20:00" };
    expect(seenWhen(said, null, "Europe/Madrid")).toEqual(own);
    expect(seenWhen(said, NY, "Europe/Madrid", true)).toEqual({ ...own, start: null, end: null });
    const instant = { start: "2026-12-22T17:30:00.000Z", end: "2026-12-22T19:00:00.000Z" };
    expect(seenWhen(instant, NY, "Europe/Madrid")).toEqual(own);
  });
});
