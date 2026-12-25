import { describe, expect, it } from "vitest";
import {
  addMonths,
  type CalEvent,
  type CivilDay,
  daysFromCivil,
  editOccurrence,
  editSeries,
  extendSeries,
  isNthDay,
  makeSeries,
  moveRule,
  nthOf,
  occurrenceDays,
  occurrenceId,
  type Recurrence,
  seriesMade,
  setSeriesRule,
  shiftRule,
  weekday,
  whenStartDay,
} from "./index.ts";

const D = (y: number, m: number, d: number) => daysFromCivil(y, m, d);
const event = (day: CivilDay, over: Partial<CalEvent> = {}): CalEvent => ({
  id: "a",
  calendarId: "c",
  title: "Claustro",
  when: { kind: "allday", startDay: day, endDay: day },
  location: "",
  description: "",
  props: {},
  isTask: false,
  done: false,
  created: 0,
  updated: 0,
  ...over,
});
const master = (day: CivilDay, recurrence: Recurrence, exdates: CivilDay[] = []) =>
  event(day, { recurrence, exdates });
/** The first `n` days of a series from its start. */
const first = (e: CalEvent, n = 4) =>
  occurrenceDays(e, whenStartDay(e.when), whenStartDay(e.when) + 1500).slice(0, n);
const second: Recurrence = { freq: "monthly", interval: 1, byWeekday: [2], nth: 2 };
const TUESDAY = D(2026, 12, 8);

describe("a repetition by the weekday of the month (task 306)", () => {
  it("falls on that weekday of each month, from its start on, and counts only the days it has", () => {
    const days = [TUESDAY, D(2027, 1, 12), D(2027, 2, 9), D(2027, 3, 9)];
    expect(first(master(TUESDAY, second))).toEqual(days);
    // Begun on another day, its first is the next one.
    expect(first(master(TUESDAY + 1, { ...second, count: 2 }))).toEqual(days.slice(1, 3));
    const every2 = { ...second, interval: 2, until: D(2027, 4, 13) };
    expect(first(master(TUESDAY, every2))).toEqual([TUESDAY, D(2027, 2, 9), D(2027, 4, 13)]);
    const last = { ...second, nth: -1, byWeekday: [5] };
    expect(first(master(D(2026, 12, 25), last), 3)).toEqual([
      D(2026, 12, 25),
      D(2027, 1, 29),
      D(2027, 2, 26),
    ]);
    const fifth = { ...second, nth: 5, byWeekday: [4], count: 3 };
    expect(first(master(D(2026, 12, 31), fifth), 9)).toEqual([
      D(2026, 12, 31),
      D(2027, 4, 29),
      D(2027, 7, 29),
    ]);
    // Asked for a day years later, the same as walked to it.
    const e = master(D(1996, 1, 9), second);
    expect(occurrenceDays(e, D(2027, 1, 1), D(2027, 1, 31))).toEqual([D(2027, 1, 12)]);
  });

  it("told by another clock is the day before or after it, not that weekday", () => {
    // Every second Tuesday at 0:30 in Tokyo is, in Madrid, the Monday before, which may be the first Monday.
    const madrid = shiftRule(second, -1, -1);
    expect(madrid).toEqual({ ...second, byWeekday: [1], offset: -1 });
    const own = first(master(TUESDAY, second), 40);
    expect(first(master(TUESDAY - 1, madrid), 40)).toEqual(own.map((d) => d - 1));
    expect(shiftRule(madrid, 1, 1)).toEqual(second);
  });

  it("one of its days put on another puts each month's on its own", () => {
    const go = (from: CivilDay, to: CivilDay, r = second) => moveRule(r, from, to);
    // The second Tuesday of December on Wednesday: the second Wednesday, also where the 1st is one.
    const wed = go(TUESDAY, TUESDAY + 1);
    expect(wed.rule).toEqual({ ...second, byWeekday: [3] });
    expect(wed.day(D(2027, 9, 14))).toBe(D(2027, 9, 8));
    expect(go(TUESDAY, TUESDAY + 7).rule).toEqual({ ...second, nth: 3 });
    // On another month's second Tuesday the rule is the same, a month later.
    const later = go(TUESDAY, D(2027, 1, 12), { ...second, until: D(2027, 6, 10) });
    expect(later.rule).toEqual({ ...second, until: D(2027, 7, 13) });
    expect(later.day(D(2027, 1, 12))).toBe(D(2027, 2, 9));
    // The last one goes on being the last, and a fifth is too: every month has one.
    const friday = { ...second, nth: -1, byWeekday: [5] };
    expect(go(D(2026, 12, 25), D(2026, 12, 31), friday).rule.nth).toBe(-1);
    expect(go(TUESDAY, D(2026, 12, 29)).rule.nth).toBe(-1);
    expect(go(D(2026, 12, 25), D(2026, 12, 24), friday).rule.nth).toBe(4);
    // A day he had put elsewhere moves as many days as the one he moves.
    expect(wed.day(D(2027, 1, 14))).toBe(D(2027, 1, 15));
  });

  it("moved any way, its days are the new rule's and as many as they were", () => {
    let seed = 306;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    for (let i = 0; i < 3000; i++) {
      const day = D(2026, 1, 1) + rnd(700);
      const at = nthOf(day);
      const nth = at.last && (at.nth === 5 || rnd(2)) ? -1 : at.nth;
      const r: Recurrence = {
        ...second,
        byWeekday: [weekday(day)],
        nth,
        interval: 1 + rnd(3),
        ...(rnd(2) ? { until: day + rnd(500) } : {}),
      };
      const e = master(day, r);
      const days = first(e, 12);
      const from = days[rnd(days.length)] as CivilDay;
      const to = from + rnd(80) - 40;
      const [moved] = editOccurrence(
        [e],
        occurrenceId("a", from),
        "all",
        { patch: { when: { kind: "allday", startDay: to, endDay: to } } },
        { newId: () => "n", now: 1 },
      );
      const now = first(moved as CalEvent, 12);
      const said = JSON.stringify([r, day, from, to]);
      expect(now, said).toContain(to);
      expect(now.length, said).toBe(days.length);
      expect(now, said).toEqual(days.map(moveRule(r, from, to).day));
      expect(whenStartDay((moved as CalEvent).when), said).toBe(now[0]);
    }
  });

  it("a day taken out stays out when all of it moves, and «this and the following» begins there", () => {
    const e = master(TUESDAY, second, [D(2027, 9, 14)]);
    const put = (scope: "all" | "following", from: CivilDay) =>
      editOccurrence(
        [e],
        occurrenceId("a", from),
        scope,
        { patch: { when: { kind: "allday", startDay: from + 1, endDay: from + 1 } } },
        { newId: () => "b", now: 1 },
      );
    expect(put("all", TUESDAY)[0]?.exdates).toEqual([D(2027, 9, 8)]);
    const [head, tail] = put("following", D(2027, 2, 9)) as [CalEvent, CalEvent];
    expect(first(head)).toEqual([TUESDAY, D(2027, 1, 12)]);
    expect(first(tail, 2)).toEqual([D(2027, 2, 10), D(2027, 3, 10)]);
    expect(tail.exdates).toEqual([D(2027, 9, 8)]);
  });

  it("kept as separate notes: made, moved, cut and gone on with, always on its days", () => {
    let n = 0;
    const ctx = { newId: () => `n${++n}`, now: 1, today: D(2026, 12, 1) };
    const days = (l: readonly CalEvent[]) =>
      l.map((e) => whenStartDay(e.when)).sort((a, b) => a - b);
    const made = makeSeries(event(TUESDAY), second, "s", ctx);
    expect(days(made)).toHaveLength(12);
    expect(days(made).every((d) => isNthDay(second, d))).toBe(true);
    const when = { kind: "allday", startDay: TUESDAY + 1, endDay: TUESDAY + 1 } as const;
    const moved = editSeries(made, "a", "all", { patch: { when } }, ctx);
    const wednesday = { ...second, byWeekday: [3] };
    expect(moved.every((e) => isNthDay(wednesday, whenStartDay(e.when)))).toBe(true);
    expect(new Set(moved.map((e) => JSON.stringify(e.series?.rule))).size).toBe(1);
    expect(moved[0]?.series?.rule).toEqual(wednesday);
    // Three months later, the three that follow, on their days.
    const later = { ...ctx, today: addMonths(ctx.today, 3) };
    const more = extendSeries(moved, later, seriesMade(moved, ctx));
    expect(days(more)).toEqual([D(2027, 12, 8), D(2028, 1, 12), D(2028, 2, 9)]);
    // Another weekday of the month is another rule; the same one with an end keeps its notes.
    const third = setSeriesRule(made, "a", { ...second, nth: 1, byWeekday: [2] }, "s", ctx);
    expect(days(third).slice(1, 3)).toEqual([D(2027, 1, 5), D(2027, 2, 2)]);
    const ended = setSeriesRule(made, "a", { ...second, until: D(2027, 2, 28) }, "s", ctx);
    expect(ended.map((e) => e.id)).toEqual(made.slice(0, 3).map((e) => e.id));
  });
});
