import { describe, expect, it } from "vitest";
import {
  addMonths,
  type CalEvent,
  daysFromCivil,
  editSeries,
  extendSeries,
  fromLocal,
  inSeries,
  makeSeries,
  type Recurrence,
  type SeriesContext,
  seriesGroups,
  seriesMade,
  setSeriesRule,
  shiftWhenByDays,
  toLocal,
  whenStartDay,
} from "./index.ts";

const tz = "Europe/Madrid";
const D = (y: number, m: number, d: number) => daysFromCivil(y, m, d);
const today = D(2026, 10, 16);
let n = 0;
const ctx = (over: Partial<SeriesContext> = {}): SeriesContext => ({
  newId: () => `n${++n}`,
  now: 1_800_000_000_000,
  today,
  ...over,
});

const monday = D(2026, 10, 19);
const base = (over: Partial<CalEvent> = {}): CalEvent => ({
  id: "a0",
  calendarId: "c",
  title: "Clase",
  when: {
    kind: "timed",
    start: fromLocal(monday, 9 * 60, tz),
    end: fromLocal(monday, 10 * 60, tz),
    tz,
  },
  location: "Aula 8",
  description: "",
  props: { room: "A" },
  isTask: true,
  done: true,
  created: 1,
  updated: 1,
  ...over,
});

const weekly: Recurrence = { freq: "weekly", interval: 1 };
const dayOf = (e: CalEvent) => whenStartDay(e.when);
const days = (events: CalEvent[]) => events.map(dayOf);
const minutes = (e: CalEvent) =>
  e.when.kind === "timed" ? toLocal(e.when.start, e.when.tz).minute : -1;

describe("makeSeries", () => {
  it("returns the base note and one copy per occurrence up to twelve months ahead", () => {
    const made = makeSeries(base(), weekly, "s1", ctx());
    expect(made[0]?.id).toBe("a0");
    expect(made[0]?.series).toEqual({ id: "s1", rule: weekly });
    expect(days(made).slice(0, 3)).toEqual([monday, monday + 7, monday + 14]);
    const last = days(made).at(-1) as number;
    expect(last).toBeLessThanOrEqual(addMonths(today, 12));
    expect(last).toBeGreaterThan(addMonths(today, 12) - 7);
    expect(made.every((e) => e.series?.id === "s1")).toBe(true);
    expect(new Set(made.map((e) => e.id)).size).toBe(made.length);
  });

  it("copies the note with the same hours and properties, as an open task", () => {
    const [, second] = makeSeries(base(), weekly, "s1", ctx());
    expect(second).toMatchObject({
      title: "Clase",
      location: "Aula 8",
      props: { room: "A" },
      isTask: true,
      done: false,
    });
    expect(minutes(second as CalEvent)).toBe(9 * 60);
  });

  it("stops at the end of the rule", () => {
    const counted = makeSeries(base(), { ...weekly, count: 4 }, "s", ctx());
    expect(days(counted)).toEqual([monday, monday + 7, monday + 14, monday + 21]);
    const until = makeSeries(base(), { ...weekly, until: monday + 15 }, "s", ctx());
    expect(days(until)).toEqual([monday, monday + 7, monday + 14]);
  });

  it("keeps the wall-clock time across a daylight-saving change", () => {
    const made = makeSeries(base(), weekly, "s", ctx());
    for (const e of made) expect(minutes(e)).toBe(9 * 60);
  });

  it("includes the base even when its day is not one the rule picks", () => {
    const tuesdayOnly: Recurrence = { freq: "weekly", interval: 1, byWeekday: [2], count: 3 };
    const made = makeSeries(base(), tuesdayOnly, "s", ctx());
    expect(days(made)[0]).toBe(monday);
    expect(days(made).slice(1)).toEqual([monday + 1, monday + 8, monday + 15]);
  });
});

describe("extendSeries", () => {
  const series = () => makeSeries(base(), weekly, "s1", ctx({ today: D(2026, 6, 1) }));

  it("adds the notes missing after the last one, as time passes", () => {
    const old = series();
    const more = extendSeries(old, ctx());
    expect(more.length).toBeGreaterThan(0);
    expect(days(more)[0]).toBe((days(old).at(-1) as number) + 7);
    expect(more.every((e) => e.series?.id === "s1" && !e.done)).toBe(true);
    expect(extendSeries([...old, ...more], ctx())).toEqual([]);
  });

  it("never refills a gap in the middle (that note was deleted on purpose)", () => {
    const old = series();
    const hole = old.filter((e) => dayOf(e) !== monday + 14);
    const more = extendSeries(hole, ctx());
    expect(days(more).includes(monday + 14)).toBe(false);
  });

  it("does nothing for finished series, series without a rule, or plain events", () => {
    const counted = makeSeries(base(), { ...weekly, count: 3 }, "s", ctx());
    expect(extendSeries(counted, ctx())).toEqual([]);
    const noRule = counted.map((e) => ({ ...e, series: { id: "s", rule: null } }));
    expect(extendSeries(noRule, ctx())).toEqual([]);
    expect(extendSeries([base()], ctx())).toEqual([]);
  });

  it("an event into the next day, or of several days, is made once each time, and nothing more is ever due", () => {
    const night = {
      kind: "timed" as const,
      start: fromLocal(monday, 23 * 60 + 30, tz),
      end: fromLocal(monday + 1, 30, tz),
      tz,
    };
    const weekend = { kind: "allday" as const, startDay: monday, endDay: monday + 2 };
    for (const when of [night, weekend]) {
      const events = makeSeries(base({ when }), weekly, "s1", ctx());
      expect(days(events)).toEqual(events.map((_, i) => monday + 7 * i));
      expect(extendSeries(events, ctx())).toEqual([]);
      expect(days(extendSeries(events, ctx({ today: today + 7 })))).toEqual([
        monday + 7 * events.length,
      ]);
    }
  });

  it("does not make again what it made once: the last one moved earlier, or the last ones deleted elsewhere", () => {
    const events = makeSeries(base(), { ...weekly, count: 5 }, "s1", ctx());
    const made = seriesMade(events, ctx());
    const last = events.at(-1) as CalEvent;
    const moved = editSeries(
      events,
      last.id,
      "this",
      { patch: { when: shiftWhenByDays(last.when, -1) } },
      ctx(),
    );
    expect(extendSeries(moved, ctx(), made)).toEqual([]);
    expect(extendSeries(events.slice(0, 2), ctx(), made)).toEqual([]);
    // An open one goes on as time passes, from where it was, and another rule is made from its last note.
    const open = makeSeries(base(), weekly, "s2", ctx());
    const until = seriesMade(open, ctx());
    const later = extendSeries(open.slice(0, -3), ctx({ today: today + 14 }), until);
    expect(days(later)).toEqual([
      dayOf(open.at(-1) as CalEvent) + 7,
      dayOf(open.at(-1) as CalEvent) + 14,
    ]);
    const ruled = open
      .slice(0, 2)
      .map((e) => ({ ...e, series: { id: "s2", rule: { ...weekly, count: 4 } } }));
    expect(extendSeries(ruled, ctx(), until)).toHaveLength(2);
  });

  it("goes on without a gap after the whole series is moved to an earlier or a later day", () => {
    const moves = [
      [{ freq: "daily", interval: 1 }, -1, 1],
      [{ freq: "daily", interval: 1 }, 3, 1],
      [{ freq: "weekly", interval: 1 }, -6, 7],
      [{ freq: "monthly", interval: 1 }, -20, 31],
    ] as const;
    for (const [rule, by, most] of moves) {
      const open = makeSeries(base({ when: shiftWhenByDays(base().when, 21) }), rule, "s", ctx());
      const made = seriesMade(open, ctx());
      const first = open[0] as CalEvent;
      const patch = { when: shiftWhenByDays(first.when, by) };
      const moved = editSeries(open, first.id, "all", { patch }, ctx());
      const more = extendSeries(moved, ctx({ today: today + 70 }), made);
      const all = days([...moved, ...more]).sort((a, b) => a - b);
      expect(new Set(all).size).toBe(all.length);
      expect(Math.max(...all.slice(1).map((d, i) => d - (all[i] as number)))).toBeLessThanOrEqual(
        most,
      );
    }
  });

  it("respects a count that reaches beyond the horizon", () => {
    const long = makeSeries(
      base(),
      { freq: "weekly", interval: 1, count: 100 },
      "s",
      ctx({ today: D(2026, 10, 16) }),
    );
    expect(long.length).toBeLessThan(100);
    const later = extendSeries(long, ctx({ today: D(2027, 6, 1) }));
    expect(long.length + later.length).toBeLessThanOrEqual(100);
    expect(later.length).toBeGreaterThan(0);
  });
});

describe("editSeries: changes", () => {
  const all = () => makeSeries(base(), { ...weekly, count: 5 }, "s1", ctx());
  const third = (events: CalEvent[]) => events[2] as CalEvent;

  it("this: only that note", () => {
    const events = all();
    const out = editSeries(events, third(events).id, "this", { patch: { title: "Otra" } }, ctx());
    expect(out.map((e) => e.title)).toEqual(["Clase", "Clase", "Otra", "Clase", "Clase"]);
  });

  it("following: it and the later notes; all: every note", () => {
    const events = all();
    const f = editSeries(events, third(events).id, "following", { patch: { title: "X" } }, ctx());
    expect(f.map((e) => e.title)).toEqual(["Clase", "Clase", "X", "X", "X"]);
    const a = editSeries(
      events,
      third(events).id,
      "all",
      { patch: { title: "X", location: "Aula 9" } },
      ctx(),
    );
    expect(a.every((e) => e.title === "X" && e.location === "Aula 9")).toBe(true);
  });

  it("moves the whole scope by the same offset and keeps each note's own day", () => {
    const events = all();
    const t = third(events);
    const moved = {
      kind: "timed" as const,
      tz,
      start: fromLocal(dayOf(t), 11 * 60, tz),
      end: fromLocal(dayOf(t), 12 * 60 + 30, tz),
    };
    const out = editSeries(events, t.id, "all", { patch: { when: moved } }, ctx());
    expect(out.map(minutes)).toEqual([660, 660, 660, 660, 660]);
    expect(days(out)).toEqual(days(events));
    const e = out[0] as CalEvent;
    expect(e.when.kind === "timed" && (e.when.end - e.when.start) / 60000).toBe(90);
  });

  it("made all-day from a later note, each keeps its own day", () => {
    const events = all();
    const day = dayOf(third(events));
    const when = { kind: "allday" as const, startDay: day, endDay: day };
    const out = editSeries(events, third(events).id, "all", { patch: { when } }, ctx());
    expect(out.every((e) => e.when.kind === "allday")).toBe(true);
    expect(days(out)).toEqual(days(events));
  });

  it("a day move shifts every note in scope by the same number of days", () => {
    const events = all();
    const t = third(events);
    const out = editSeries(
      events,
      t.id,
      "following",
      {
        patch: {
          when: {
            ...(t.when as Extract<CalEvent["when"], { kind: "timed" }>),
            start: (t.when as { start: number }).start + 86_400_000,
            end: (t.when as { end: number }).end + 86_400_000,
          },
        },
      },
      ctx(),
    );
    expect(days(out)).toEqual([monday, monday + 7, monday + 15, monday + 22, monday + 29]);
  });

  it("following, to another calendar: the notes left behind end there, and none is made again after them", () => {
    const events = makeSeries(base(), weekly, "s1", ctx());
    const out = editSeries(
      events,
      third(events).id,
      "following",
      { patch: { calendarId: "otro" } },
      ctx(),
    );
    // The other calendar keeps no series: what it holds are loose events.
    const kept = out.map((e) => (e.calendarId === "otro" ? { ...e, series: undefined } : e));
    expect(kept.filter((e) => e.series)).toHaveLength(2);
    expect(extendSeries(kept, ctx({ today: today + 30 }))).toEqual([]);
  });

  it("changes only the properties that changed, and done stays on the note itself", () => {
    const events = all().map((e, i) => ({
      ...e,
      done: false,
      ...(i === 3 ? { props: { room: "Z", extra: "x" } } : {}),
    }));
    const t = third(events);
    const out = editSeries(
      events,
      t.id,
      "all",
      { patch: { props: { room: "B" }, done: true } },
      ctx(),
    );
    expect(out.map((e) => e.props.room)).toEqual(["B", "B", "B", "B", "B"]);
    expect(out[3]?.props.extra).toBe("x"); // untouched keys survive
    expect(out.map((e) => e.done)).toEqual([false, false, true, false, false]);
  });

  it("following and all change only notes of that series, never other series or loose events", () => {
    const other = makeSeries(
      base({ id: "b0", title: "Tutoría", location: "Aula 2" }),
      { ...weekly, count: 4 },
      "s2",
      ctx(),
    );
    const loose = [
      base({ id: "l1", title: "Dentista", location: "Centro" }),
      base({
        id: "l2",
        title: "Cena",
        location: "Casa",
        when: { kind: "allday", startDay: monday + 20, endDay: monday + 20 },
      }),
    ];
    const events = [...loose, ...all(), ...other];
    const target = events.filter((e) => e.series?.id === "s1")[2] as CalEvent;
    const moved = {
      kind: "timed" as const,
      tz,
      start: fromLocal(dayOf(target), 11 * 60, tz),
      end: fromLocal(dayOf(target), 12 * 60, tz),
    };
    for (const scope of ["following", "all"] as const) {
      const out = editSeries(
        events,
        target.id,
        scope,
        { patch: { title: "X", location: "Aula 9", when: moved, props: { room: "B" } } },
        ctx(),
      );
      const outside = out.filter((e) => e.series?.id !== "s1");
      expect(outside).toEqual(events.filter((e) => e.series?.id !== "s1"));
      const inSeries = out.filter((e) => e.series?.id === "s1");
      expect(inSeries.filter((e) => e.title === "X")).toHaveLength(scope === "all" ? 5 : 3);
    }
  });
});

describe("editSeries: deletions", () => {
  const all = () =>
    makeSeries(
      base({ done: false }),
      { ...weekly, count: 5 },
      "s1",
      ctx({ today: D(2026, 10, 16) }),
    );

  it("this: removes one note and leaves the series going", () => {
    const events = all();
    const out = editSeries(events, (events[1] as CalEvent).id, "this", { remove: true }, ctx());
    expect(out).toHaveLength(4);
    expect(out.every((e) => e.series?.rule?.until === undefined)).toBe(true);
  });

  it("this on the last note ends the series (it must not come back at the next top-up)", () => {
    const events = all();
    const last = events.at(-1) as CalEvent;
    const out = editSeries(events, last.id, "this", { remove: true }, ctx());
    expect(out).toHaveLength(4);
    expect(out.every((e) => e.series?.rule?.until === monday + 21)).toBe(true);
    expect(extendSeries(out, ctx({ today: D(2027, 12, 1) }))).toEqual([]);
  });

  it("following: removes it and the later notes and ends the series before it", () => {
    const events = all();
    const out = editSeries(
      events,
      (events[2] as CalEvent).id,
      "following",
      { remove: true },
      ctx(),
    );
    expect(days(out)).toEqual([monday, monday + 7]);
    expect(
      out.every((e) => e.series?.rule?.until === monday + 7 && e.series.rule.count === null),
    ).toBe(true);
  });

  it("all: removes the notes from today on and keeps the past", () => {
    const events = makeSeries(base({ done: false }), weekly, "s1", ctx({ today: D(2026, 10, 16) }));
    const todayCtx = ctx({ today: monday + 15 }); // two notes lie in the past
    const out = editSeries(events, (events[3] as CalEvent).id, "all", { remove: true }, todayCtx);
    expect(days(out)).toEqual([monday, monday + 7, monday + 14]);
    expect(out.every((e) => e.series?.rule?.until === monday + 14)).toBe(true);
  });

  it("ignores events that are not in a series, and other series", () => {
    const loose = base({ id: "x" });
    const events = [...all(), loose];
    expect(editSeries(events, "x", "all", { remove: true }, ctx())).toEqual(events);
    const other = makeSeries(base({ id: "b0" }), { ...weekly, count: 2 }, "s2", ctx());
    const mixed = [...all(), ...other];
    const out = editSeries(mixed, (all()[0] as CalEvent).id, "all", { remove: true }, ctx());
    expect(out.filter((e) => e.series?.id === "s2")).toHaveLength(2);
  });
});

describe("setSeriesRule", () => {
  it("starts a series on a plain note", () => {
    const events = [base()];
    const out = setSeriesRule(events, "a0", { ...weekly, count: 3 }, "s9", ctx());
    expect(out).toHaveLength(3);
    expect(out[0]?.series?.id).toBe("s9");
  });

  it("replaces the later notes with the ones of the new rule and keeps the earlier ones", () => {
    const events = makeSeries(base(), { ...weekly, count: 6 }, "s1", ctx());
    const t = events[2] as CalEvent;
    const out = setSeriesRule(
      events,
      t.id,
      { freq: "daily", interval: 1, count: 3 },
      "ignored",
      ctx(),
    );
    expect(days(out)).toEqual([monday, monday + 7, monday + 14, monday + 15, monday + 16]);
    expect(out.filter((e) => e.series?.id === "s1")).toHaveLength(5);
  });

  it("no rule ends the series at that note and makes it a plain event", () => {
    const events = makeSeries(base(), { ...weekly, count: 4 }, "s1", ctx());
    const t = events[1] as CalEvent;
    const out = setSeriesRule(events, t.id, null, "s", ctx());
    expect(days(out)).toEqual([monday, monday + 7]);
    expect(out[1]?.series).toBeUndefined();
    expect(inSeries(out, "a0")).toBe(false);
  });
});

describe("seriesGroups and inSeries", () => {
  it("groups notes by series, earliest first, and asks about scope only for real series", () => {
    const events = makeSeries(base(), { ...weekly, count: 3 }, "s1", ctx());
    const g = seriesGroups([...events].reverse());
    expect(days(g.get("s1") as CalEvent[])).toEqual(days(events));
    expect(inSeries(events, "a0")).toBe(true);
    expect(inSeries([events[0] as CalEvent], "a0")).toBe(false);
    expect(inSeries([base()], "a0")).toBe(false);
  });
});

describe("a series changed from one of its notes on goes on where it was left (task 254)", () => {
  const open = (rule: Recurrence = weekly) => makeSeries(base(), rule, "s1", ctx());
  const edit = (events: CalEvent[], i: number, scope: "this" | "following" | "all", by: number) =>
    editSeries(
      events,
      (events[i] as CalEvent).id,
      scope,
      { patch: { when: shiftWhenByDays((events[i] as CalEvent).when, by) } },
      ctx(),
    );
  /** The days made for `events` five weeks later, by what the server remembers of them (`made`) or by nothing. */
  const later = (events: CalEvent[], made = {}) =>
    days(extendSeries(events, ctx({ today: today + 35 }), made));
  const lastOf = (events: CalEvent[]) => Math.max(...days(events));
  const next = (events: CalEvent[], every = 7) =>
    [1, 2, 3, 4, 5].map((k) => lastOf(events) + k * every);

  it("D-82 · on the days of a rule given midway, not on the first notes' ones", () => {
    const events = open();
    const third = events[2] as CalEvent;
    const fortnight = setSeriesRule(events, third.id, { ...weekly, interval: 2 }, "s1", ctx());
    expect(extendSeries(fortnight, ctx())).toEqual([]);
    // Moved a week by the note it was changed from: the weeks of the first notes are the others.
    const moved = edit(fortnight, 2, "following", 7);
    expect(extendSeries(moved, ctx())).toEqual([]);
    expect(later(moved).slice(0, 2)).toEqual([lastOf(moved) + 14, lastOf(moved) + 28]);
  });

  it("on the days «this and the following» was moved to, with nothing skipped or made twice", () => {
    const events = open();
    for (const by of [1, 3, -2]) {
      const moved = edit(events, 2, "following", by);
      expect(later(moved, seriesMade(events, ctx())).slice(0, 5)).toEqual(next(moved));
    }
  });

  it("on its own days when only its first note, or one of the last, was moved or taken out", () => {
    const events = open();
    const made = seriesMade(events, ctx());
    const all = next(events);
    expect(later(edit(events, 0, "this", 2), made)).toEqual(all);
    expect(later(events.slice(1), made)).toEqual(all);
    expect(later(edit(events, events.length - 1, "this", -2), made)).toEqual(all);
    expect(later(edit(events, events.length - 2, "this", 1), made)).toEqual(all);
  });

  it("what was deleted at its end is not made again, by itself or because its last note was moved earlier", () => {
    const events = open();
    const made = seriesMade(events, ctx());
    // The fourth taken out alone, and then the ones after it.
    const hole = editSeries(events, (events[3] as CalEvent).id, "this", { remove: true }, ctx());
    const cut = editSeries(hole, (hole[3] as CalEvent).id, "following", { remove: true }, ctx());
    expect(days(cut)).toEqual([monday, monday + 7, monday + 14]);
    expect(extendSeries(cut, ctx())).toEqual([]);
    // The third moved a day earlier, and then the ones after it deleted.
    const early = edit(events, 2, "this", -1);
    const ended = editSeries(
      early,
      (early[3] as CalEvent).id,
      "following",
      { remove: true },
      ctx(),
    );
    expect(extendSeries(ended, ctx(), made)).toEqual([]);
  });

  it("copies the note that follows the rule, never the link to an outside event", () => {
    const linked = base({ external: "ext:campus:u1" });
    const events = makeSeries(linked, weekly, "s1", ctx());
    expect(events[0]?.external).toBe("ext:campus:u1");
    expect(events.slice(1).every((e) => !e.external)).toBe(true);
  });
});

describe("a series that ends after some times has as many (task 254)", () => {
  const times = (count: number, n = 3) =>
    makeSeries(base(), { ...weekly, count }, "s1", ctx()).map((e, i) =>
      i === 0 ? { ...e, when: shiftWhenByDays(e.when, n) } : e,
    );

  it("also with its first one moved alone, beyond the year it is made for too", () => {
    expect(extendSeries(times(5, 1), ctx())).toEqual([]);
    expect(extendSeries(times(5, -1), ctx())).toEqual([]);
    const long = times(60, 1);
    const more = extendSeries(long, ctx({ today: today + 400 }), seriesMade(long, ctx()));
    expect(long.length + more.length).toBe(60);
  });

  it("also given to one whose later notes were moved with «this and the following»", () => {
    const monthly = makeSeries(base(), { freq: "monthly", interval: 1 }, "s1", ctx());
    const fourth = monthly[3] as CalEvent;
    const patch = { when: shiftWhenByDays(fourth.when, 2) };
    const moved = editSeries(monthly, fourth.id, "following", { patch }, ctx());
    const rule: Recurrence = { freq: "monthly", interval: 1, count: 4 };
    const out = setSeriesRule(moved, "a0", rule, "s1", ctx());
    expect(days(out)).toEqual(days(moved).slice(0, 4));
    expect(extendSeries(out, ctx({ today: today + 60 }))).toEqual([]);
  });
});

describe("a series that only ends at another time keeps its notes (task 254)", () => {
  const written = () =>
    makeSeries(base(), weekly, "s1", ctx()).map((e, i) =>
      i === 3 ? { ...e, title: "Clase con examen", description: "Temas 1 y 2" } : e,
    );
  const third = (events: CalEvent[]) => (events[2] as CalEvent).id;

  it("D-82 · an end by day or by times takes out only the later ones, and the others are the same notes", () => {
    const events = written();
    for (const end of [{ until: monday + 28 }, { count: 3 }]) {
      const out = setSeriesRule(events, third(events), { ...weekly, ...end }, "s1", ctx());
      expect(out.map((e) => e.id)).toEqual(events.slice(0, 5).map((e) => e.id));
      expect(out[3]).toMatchObject({ title: "Clase con examen", description: "Temas 1 y 2" });
      expect(extendSeries(out, ctx({ today: today + 60 }))).toEqual([]);
    }
  });

  it("without an end again, only the missing ones are made", () => {
    const events = written();
    const short = setSeriesRule(
      events,
      third(events),
      { ...weekly, until: monday + 28 },
      "s1",
      ctx(),
    );
    const out = setSeriesRule(short, third(short), weekly, "s1", ctx());
    expect(days(out)).toEqual(days(events));
    expect(out.slice(0, 5).map((e) => e.id)).toEqual(short.map((e) => e.id));
    expect(out[3]?.title).toBe("Clase con examen");
  });

  it("those moved to another day with «this and the following» stay on it, before and after the end", () => {
    const events = makeSeries(base(), { ...weekly, byWeekday: [1] }, "s1", ctx());
    const fourth = events[3] as CalEvent;
    const patch = { when: shiftWhenByDays(fourth.when, 1) };
    const moved = editSeries(events, fourth.id, "following", { patch }, ctx()).map((e) =>
      e.id === fourth.id ? { ...e, title: "Clase con examen" } : e,
    );
    const second = (moved[1] as CalEvent).id;
    const rule: Recurrence = { ...weekly, byWeekday: [1], until: monday + 40 };
    const out = setSeriesRule(moved, second, rule, "s1", ctx());
    expect(out.map((e) => e.id)).toEqual(moved.slice(0, 6).map((e) => e.id));
    expect([days(out), out[3]?.title]).toEqual([days(moved).slice(0, 6), "Clase con examen"]);
    const open = setSeriesRule(out, second, { ...weekly, byWeekday: [1] }, "s1", ctx());
    expect(days(open)).toEqual(days(moved));
  });

  it("a weekday chosen on a note that was moved to it alone is another rule", () => {
    const events = makeSeries(base(), weekly, "s1", ctx());
    const third = events[2] as CalEvent;
    const patch = { when: shiftWhenByDays(third.when, 2) };
    const moved = editSeries(events, third.id, "this", { patch }, ctx());
    const out = setSeriesRule(moved, third.id, { ...weekly, byWeekday: [3] }, "s1", ctx());
    expect(days(out).slice(0, 5)).toEqual([0, 7, 16, 23, 30].map((d) => monday + d));
  });

  it("the same rule again changes nothing, and another one remakes them as before", () => {
    const events = written();
    expect(
      setSeriesRule(events, third(events), { ...weekly, byWeekday: [1] }, "s1", ctx()),
    ).toEqual(events);
    const out = setSeriesRule(events, third(events), { ...weekly, interval: 2 }, "s1", ctx());
    expect(days(out).slice(0, 5)).toEqual([0, 7, 14, 28, 42].map((d) => monday + d));
    expect(out.some((e) => e.title === "Clase con examen")).toBe(false);
  });
});
