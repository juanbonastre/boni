import { describe, expect, it } from "vitest";
import {
  addMonths,
  type CalEvent,
  type CivilDay,
  daysFromCivil,
  editOccurrence,
  editSeries,
  extendSeries,
  formatRule,
  isMonthDay,
  isoToDay,
  type MonthDay,
  makeSeries,
  monthDaysRule,
  moveRule,
  nthOf,
  occurrenceDays,
  occurrenceId,
  parseRule,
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
    expect(days(made).every((d) => isMonthDay(second, d))).toBe(true);
    const when = { kind: "allday", startDay: TUESDAY + 1, endDay: TUESDAY + 1 } as const;
    const moved = editSeries(made, "a", "all", { patch: { when } }, ctx);
    const wednesday = { ...second, byWeekday: [3] };
    expect(moved.every((e) => isMonthDay(wednesday, whenStartDay(e.when)))).toBe(true);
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

describe("a repetition on several days of the month (task 365)", () => {
  const tu = (n: number): MonthDay => ({ n, wd: 2 });
  const date = (n: number): MonthDay => ({ n, wd: null });
  const on = (...days: MonthDay[]): Recurrence => ({ freq: "monthly", interval: 1, on: days });
  const twice = on(tu(2), tu(4));

  it("D-116 · falls on each of them in every month, from its start on, and counts each one", () => {
    const days = [TUESDAY, D(2026, 12, 22), D(2027, 1, 12), D(2027, 1, 26)];
    expect(first(master(TUESDAY, twice))).toEqual(days);
    // Begun in the second of them, and ended after some times.
    expect(first(master(days[1] as CivilDay, { ...twice, count: 2 }))).toEqual(days.slice(1, 3));
    const every2 = { ...twice, interval: 2, until: D(2027, 2, 9) };
    expect(first(master(TUESDAY, every2))).toEqual([...days.slice(0, 2), D(2027, 2, 9)]);
    // A month with four has its fourth and last one once.
    const late = first(master(D(2026, 12, 22), on(tu(4), tu(-1))), 4);
    expect(late).toEqual([D(2026, 12, 22), D(2026, 12, 29), D(2027, 1, 26), D(2027, 2, 23)]);
    // The 1st and the 30th: February has no 30th, and its last day is always there.
    const february = (r: Recurrence) =>
      occurrenceDays(master(D(2027, 1, 1), r), D(2027, 2, 1), D(2027, 2, 28));
    expect(february(on(date(1), date(30)))).toEqual([D(2027, 2, 1)]);
    expect(february(on(date(1), date(-1)))).toEqual([D(2027, 2, 1), D(2027, 2, 28)]);
    // Asked for a day years later, the same as walked to it.
    const old = master(D(1996, 1, 9), twice);
    expect(occurrenceDays(old, D(2027, 1, 13), D(2027, 2, 9))).toEqual([
      D(2027, 1, 26),
      D(2027, 2, 9),
    ]);
  });

  it("told by another clock is the day before or after each", () => {
    const madrid = shiftRule(twice, -1, -1);
    expect(madrid).toEqual({ ...twice, offset: -1 });
    const own = first(master(TUESDAY, twice), 40);
    expect(first(master(TUESDAY - 1, madrid), 40)).toEqual(own.map((d) => d - 1));
    expect(shiftRule(madrid, 1, 1)).toEqual(twice);
  });

  it("one of its days put on another puts the others on theirs", () => {
    const go = (r: Recurrence, from: CivilDay, by: number) => moveRule(r, from, from + by).rule;
    const we = (n: number): MonthDay => ({ n, wd: 3 });
    expect(go(twice, TUESDAY, 1)).toEqual(on(we(2), we(4)));
    expect(go(twice, D(2026, 12, 22), -7)).toEqual(on(tu(1), tu(3)));
    expect(go(twice, TUESDAY, 7)).toEqual(on(tu(3), tu(-1)));
    // On another month's: the same rule.
    expect(go(twice, TUESDAY, 35)).toEqual(twice);
    expect(go(on(date(1), date(15)), D(2027, 1, 15), 5)).toEqual(on(date(6), date(20)));
    // Where not every month has both, or in that order, they stay so many days from the ones they were.
    expect(go(on(date(1), date(15)), D(2027, 1, 15), 15)).toEqual({
      ...on(date(1), date(15)),
      offset: 15,
    });
    expect(go(on(tu(2), { n: 2, wd: 4 }), TUESDAY, 1)).toEqual({
      ...on(tu(2), { n: 2, wd: 4 }),
      offset: 1,
    });
    expect(go(on(date(15), date(-1)), D(2027, 1, 15), 1)).toEqual({
      ...on(date(15), date(-1)),
      offset: 1,
    });
  });

  it("moved any way, its days are the new rule's and as many as they were, in one record or in one each", () => {
    let seed = 365;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const NTH = [1, 2, 3, 4, 5, -1];
    for (let i = 0; i < 3000; i++) {
      const dates = rnd(2) === 0;
      const wd = rnd(7);
      const one = (): MonthDay =>
        dates
          ? date(rnd(8) ? 1 + rnd(31) : -1)
          : { n: NTH[rnd(6)] as number, wd: rnd(4) ? wd : rnd(7) };
      const days = monthDaysRule(Array.from({ length: 2 + rnd(2) }, one));
      // Said twice: only one, as in the test above.
      if (!days.on) continue;
      const r: Recurrence = {
        freq: "monthly",
        ...days,
        interval: 1 + rnd(3),
        ...(rnd(2) ? { until: D(2026, 6, 1) + rnd(500) } : {}),
        ...(rnd(4) ? {} : { offset: rnd(5) - 2 || 1 }),
      };
      expect(parseRule(formatRule(r))).toEqual(r);
      const open = { ...r, until: null };
      const start = first(master(D(2026, 1, 1), open), 5)[rnd(5)] as CivilDay;
      const e = master(start, r);
      const was = first(e, 14);
      if (!was.length) continue;
      const at = rnd(was.length);
      const from = was[at] as CivilDay;
      const to = from + rnd(80) - 40;
      const when = { kind: "allday", startDay: to, endDay: to } as const;
      const ctx = { newId: () => "n", now: 1 };
      const said = JSON.stringify([r, start, from, to]);
      const [moved] = editOccurrence([e], occurrenceId("a", from), "all", { patch: { when } }, ctx);
      const now = first(moved as CalEvent, 14);
      expect(now, said).toEqual(was.map(moveRule(r, from, to).day));
      expect(now[at], said).toBe(to);
      expect(whenStartDay((moved as CalEvent).when), said).toBe(now[0]);
      expect(now.every((d) => isMonthDay((moved as CalEvent).recurrence as Recurrence, d))).toBe(
        true,
      );
      // One record each, the same days.
      const notes = was.map((d, k) => event(d, { id: `n${k}`, series: { id: "s", rule: r } }));
      const edited = editSeries(
        notes,
        `n${at}`,
        "all",
        { patch: { when } },
        { ...ctx, today: start },
      );
      expect(
        edited.map((x) => whenStartDay(x.when)),
        said,
      ).toEqual(now);
    }
  });

  it("D-116 · put a day before and back, across the end of a month too, is as it was", () => {
    for (const text of ["BYDAY=1TU,3TU", "BYMONTHDAY=1,15;X-DAYS", "BYDAY=1TU,-1TU"]) {
      const r = parseRule(`FREQ=MONTHLY;${text};UNTIL=2027-09-30`) as Recurrence;
      const first = isoToDay("2026-12-01") as number;
      const there = moveRule(r, first, first - 1);
      const back = moveRule(there.rule, first - 1, first);
      expect(back.rule.on).toEqual(r.on);
      expect(back.rule.offset ?? 0).toBe(0);
      const e = event(first, { recurrence: r });
      const days = occurrenceDays(e, first, isoToDay("2028-01-01") as number);
      expect(days.map((d) => back.day(there.day(d)))).toEqual(days);
    }
  });

  it("D-116 · kept as separate notes: made, cut, ended and gone on with, always on its days", () => {
    let n = 0;
    const ctx = { newId: () => `n${++n}`, now: 1, today: D(2026, 12, 1) };
    const days = (l: readonly CalEvent[]) =>
      l.map((e) => whenStartDay(e.when)).sort((a, b) => a - b);
    const made = makeSeries(event(TUESDAY), twice, "s", ctx);
    expect(days(made)).toEqual(
      first(master(TUESDAY, twice), 24).filter((d) => d <= D(2027, 12, 1)),
    );
    // Three months later, the ones that follow, also with its last one moved on its own.
    const later = { ...ctx, today: addMonths(ctx.today, 3) };
    const next = [
      D(2027, 12, 14),
      D(2027, 12, 28),
      D(2028, 1, 11),
      D(2028, 1, 25),
      D(2028, 2, 8),
      D(2028, 2, 22),
    ];
    expect(days(extendSeries(made, later, seriesMade(made, ctx)))).toEqual(next);
    const when = { kind: "allday", startDay: D(2027, 11, 24), endDay: D(2027, 11, 24) } as const;
    const alone = editSeries(made, made.at(-1)?.id ?? "", "this", { patch: { when } }, ctx);
    expect(days(extendSeries(alone, later, seriesMade(alone, ctx)))).toEqual(next);
    // One day of the month less is another rule; the same days with an end keep their notes.
    const second1 = setSeriesRule(made, "a", second, "s", ctx);
    expect(days(second1).slice(0, 2)).toEqual([TUESDAY, D(2027, 1, 12)]);
    const ended = setSeriesRule(made, "a", { ...twice, until: D(2027, 1, 20) }, "s", ctx);
    expect(ended.map((e) => e.id)).toEqual(made.slice(0, 3).map((e) => e.id));
  });
});
