import { describe, expect, it } from "vitest";
import {
  accountZone,
  type CalEvent,
  type CalendarView,
  type Collection,
  daySegments,
  daysFromCivil,
  editOccurrence,
  editSeries,
  eventToRow,
  extendSeries,
  fromLocal,
  keptIn,
  keptZone,
  makeModel,
  makeOccurrence,
  makeSeries,
  occurrenceDays,
  parseRule,
  patchFrom,
  type Row,
  reconcileRows,
  rowToEvent,
  ruleFrom,
  seenIn,
  shiftWhenByDays,
  turnedBy,
  whenStartDay,
} from "./index.ts";

// Events seen from a time zone that is not theirs (task 239). Everything invented.
const MADRID = "Europe/Madrid";
const LONDON = "Europe/London";
const TOKYO = "Asia/Tokyo";
const THU = daysFromCivil(2025, 9, 18);
const at = (hour: number, tz = MADRID, day = THU) => fromLocal(day, hour * 60, tz);

const plans: Collection = {
  id: "plans",
  name: "Planes",
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "end", name: "Último día", type: "date" },
    { id: "from", name: "Inicio", type: "time" },
    { id: "to", name: "Fin", type: "time" },
    { id: "zone", name: "Zona", type: "text" },
    { id: "rule", name: "Repetición", type: "text" },
    { id: "out", name: "Excepciones", type: "dates" },
  ],
};
const view = (over: object = {}, more: Partial<CalendarView> = {}): CalendarView => ({
  id: "plans",
  collectionId: "plans",
  accountId: "a",
  color: "#7b8cff",
  visible: true,
  tz: MADRID,
  mapping: {
    title: "title",
    when: {
      kind: "split",
      date: "date",
      endDate: "end",
      startTime: "from",
      endTime: "to",
      ...over,
    },
    recurrence: "rule",
    exdates: "out",
  },
  ...more,
});
/** The calendar on a device in London, unless said: the hours it keeps are Madrid's. */
const model = (v = view(), defaultTz = LONDON) => makeModel([plans], [v], { defaultTz });
const row = (values: Row["values"]): Row => ({
  id: "r",
  collectionId: "plans",
  values: { title: "Comida", date: "2025-09-18", from: "11:00", to: "12:00", ...values },
  created: 0,
  updated: 0,
});
const read = (m: ReturnType<typeof model>, r: Row) => rowToEvent(m, r) as CalEvent;
const hours = (ev: CalEvent) => daySegments(ev).map((s) => [s.day - THU, s.start / 60, s.end / 60]);

describe("an event seen from another time zone (task 239)", () => {
  it("D-74 · is at its real moment, also over midnight, and is the same object where nothing changes", () => {
    const ev = read(model(), row({}));
    expect(ev.when).toEqual({ kind: "timed", start: at(11), end: at(12), tz: MADRID });
    expect(hours(seenIn(ev, LONDON))).toEqual([[0, 10, 11]]);
    expect(hours(seenIn(ev, "Asia/Kolkata"))).toEqual([[0, 14.5, 15.5]]);
    expect(hours(seenIn(read(model(), row({ from: "18:00", to: "20:00" })), TOKYO))).toEqual([
      [1, 1, 3],
    ]);
    expect(seenIn(ev, MADRID)).toBe(ev);
    // Painted again it is the same object: the grid caches on it.
    expect(seenIn(ev, LONDON)).toBe(seenIn(ev, LONDON));
    const day = read(model(), row({ from: null, to: null }));
    expect(seenIn(day, TOKYO)).toBe(day);
  });

  it("without a zone from the server, follows the device's, as before", () => {
    const m = model(view({}, { tz: undefined }));
    expect(hours(seenIn(read(m, row({})), LONDON))).toEqual([[0, 11, 12]]);
  });

  it("is kept in the calendar's zone, whatever zone the change came in", () => {
    const m = model();
    const r = row({});
    const ev = read(m, r);
    const to = { kind: "timed", start: at(14, LONDON), end: at(16, LONDON), tz: LONDON } as const;
    // Straight as it comes: the hours written are the calendar's all the same.
    expect(reconcileRows(m, [r], [ev], [{ ...ev, when: to }])[0]?.values).toMatchObject({
      date: "2025-09-18",
      from: "15:00",
      to: "17:00",
    });
    // Late in London it is the next day in Madrid.
    const late = { ...to, start: at(23, LONDON), end: at(23.5, LONDON) };
    expect(reconcileRows(m, [r], [ev], [{ ...ev, when: late }])[0]?.values).toMatchObject({
      date: "2025-09-19",
      from: "00:00",
      to: "00:30",
    });
    // Only its title changed: the hours are written as they were.
    expect(reconcileRows(m, [r], [ev], [{ ...ev, title: "Cena" }])[0]?.values).toEqual({
      ...r.values,
      title: "Cena",
    });
  });

  it("with a zone of its own, keeps it after a change made in another", () => {
    const m = model(view({ timezone: "zone" }));
    expect(keptZone(m, "plans")).toBeUndefined();
    expect(keptZone(model(), "plans")).toBe(MADRID);
    const r = row({ zone: TOKYO });
    const ev = read(m, r);
    expect(hours(seenIn(ev, LONDON))).toEqual([[0, 3, 4]]);
    const seen = { kind: "timed", start: at(5, LONDON), end: at(6, LONDON), tz: LONDON } as const;
    const patch = patchFrom(ev, { when: seen }, LONDON, undefined);
    expect(reconcileRows(m, [r], [ev], [{ ...ev, ...patch }])[0]?.values).toMatchObject({
      from: "13:00",
      to: "14:00",
      zone: TOKYO,
    });
    // Given hours again after a while all day: those of its calendar, or the ones it is told it had.
    const day = { ...ev, when: { kind: "allday", startDay: THU, endDay: THU } } as const;
    expect(patchFrom(day, { when: seen }, LONDON, TOKYO).when).toEqual({ ...seen, tz: TOKYO });
    expect(patchFrom(day, { when: seen }, LONDON, undefined).when).toEqual(seen);
  });

  it("a series goes by its own clock, and its days are told as they are seen", () => {
    const r = row({ from: "18:00", to: "19:00", rule: "FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=2025-10-30" });
    const ev = read(model(), r);
    const seen = seenIn(ev, TOKYO);
    // Tuesdays and Thursdays in Madrid are Wednesdays and Fridays, at one in the morning, in Tokyo.
    expect(seen.recurrence).toMatchObject({
      byWeekday: [3, 5],
      until: daysFromCivil(2025, 10, 31),
    });
    expect(ruleFrom(ev, seen.recurrence as NonNullable<CalEvent["recurrence"]>, TOKYO)).toEqual(
      ev.recurrence,
    );
    // Madrid leaves summer time on 26 October and Tokyo has none: an hour later there from then on.
    const after = makeOccurrence(ev, daysFromCivil(2025, 10, 28));
    expect(hours(seenIn(after, TOKYO))[0]?.slice(1)).toEqual([2, 3]);
    // One day of it moved there, an hour later: only that one, and it is an event in Madrid's hours.
    const m = model();
    const occ = seenIn(makeOccurrence(ev, THU), TOKYO);
    const when = { ...occ.when, start: at(19), end: at(20) } as CalEvent["when"];
    const next = editOccurrence(
      [ev],
      occ.id,
      "this",
      { patch: patchFrom(ev, { when }, TOKYO, MADRID) },
      {
        newId: () => "new",
        now: 1,
      },
    );
    const rows = reconcileRows(m, [r], [ev], next);
    expect(rows[0]?.values).toMatchObject({ from: "18:00", out: ["2025-09-18"] });
    expect(rows[1]?.values).toMatchObject({ date: "2025-09-18", from: "19:00", to: "20:00" });
  });

  it("a new one that repeats keeps the days it was made for", () => {
    const made: CalEvent = {
      ...read(model(), row({})),
      // One in the morning on Fridays, in Tokyo.
      when: { kind: "timed", start: at(1, TOKYO, THU + 1), end: at(2, TOKYO, THU + 1), tz: TOKYO },
      recurrence: { freq: "weekly", interval: 1, byWeekday: [5] },
    };
    const kept = keptIn(made, MADRID);
    expect(whenStartDay(kept.when)).toBe(THU);
    expect(kept.recurrence?.byWeekday).toEqual([4]);
    expect(keptIn(made, undefined)).toBe(made);
  });

  it("a whole series moved over midnight in its own zone keeps how many days it has, and those taken out stay out", () => {
    const D = (d: number, m = 9) => daysFromCivil(2025, m, d);
    // Thursdays at 23:00 in Madrid, Fridays at 6:00 in Tokyo; moved there to 8:00, they are Madrid's Fridays at 1:00.
    const ev: CalEvent = {
      ...read(
        model(),
        row({ from: "23:00", to: "23:30", rule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=2025-10-09" }),
      ),
      exdates: [D(25)],
    };
    const occ = seenIn(makeOccurrence(ev, THU), TOKYO);
    const when = {
      kind: "timed",
      start: at(8, TOKYO, THU + 1),
      end: at(9, TOKYO, THU + 1),
      tz: TOKYO,
    } as const;
    const patch = patchFrom(ev, { when }, TOKYO, MADRID);
    const ctx = { newId: () => "new", now: 1, today: THU };
    const [all] = editOccurrence([ev], occ.id, "all", { patch }, ctx);
    expect(occurrenceDays(all as CalEvent, D(1), D(31, 10))).toEqual([D(19), D(3, 10), D(10, 10)]);
    // Kept as a note a day, the ones made later fall on the new days too.
    const rule = { freq: "weekly", interval: 1, byWeekday: [4] } as const;
    const { recurrence: _, exdates: __, ...plain } = ev;
    const notes = makeSeries(plain as CalEvent, { ...rule, byWeekday: [4] }, "s", ctx).slice(0, 2);
    const moved = editSeries(notes, notes[0]?.id as string, "all", { patch }, ctx);
    expect(moved.map((e) => whenStartDay(e.when))).toEqual([D(19), D(26)]);
    expect(
      extendSeries(moved, ctx)
        .slice(0, 2)
        .map((e) => whenStartDay(e.when)),
    ).toEqual([D(3, 10), D(10, 10)]);
  });

  it("one that repeats, moved to a calendar of another zone, takes its days with it", () => {
    const own = model(view({ timezone: "zone" }));
    // Tuesdays at 1:00 in Tokyo are Mondays at 18:00 in Madrid.
    const r = row({
      date: "2025-09-16",
      from: "01:00",
      to: "02:00",
      zone: TOKYO,
      rule: "FREQ=WEEKLY;BYDAY=TU",
      out: ["2025-09-23"],
    });
    expect(eventToRow(model(), null, read(own, r)).values).toMatchObject({
      date: "2025-09-15",
      from: "18:00",
      rule: "FREQ=WEEKLY;BYDAY=MO",
      out: ["2025-09-22"],
    });
  });

  it("the account's zone is the one most of its calendars say", () => {
    const v = (tz?: string) => view({}, { tz });
    expect(accountZone([v(TOKYO), v(MADRID), v(MADRID)])).toBe(MADRID);
    expect(accountZone([v()])).toBeUndefined();
  });

  describe("chosen in one zone and kept in another (task 245)", () => {
    const D = (d: number, m: number, y = 2025) => daysFromCivil(y, m, d);
    /** Made where `tz` is the clock, starting that day at that hour. */
    const made = (day: number, hour: number, tz: string, recurrence: CalEvent["recurrence"]) =>
      ({
        ...read(model(), row({})),
        when: { kind: "timed", start: at(hour, tz, day), end: at(hour + 1, tz, day), tz },
        recurrence,
      }) as CalEvent;
    /** The days `tz` sees it on, once written in the calendar (Madrid's hours) and read back. */
    const days = (ev: CalEvent, tz: string, from: number, to: number) => {
      const back = read(model(), eventToRow(model(), null, ev));
      return occurrenceDays(back, from - 1, to + 1)
        .map((d) => whenStartDay(seenIn(makeOccurrence(back, d), tz).when))
        .filter((d) => d >= from && d <= to);
    };

    it("every two weeks on two days with a Sunday between them stays in its weeks", () => {
      // Sundays and Mondays at 1:00 in Tokyo are Saturdays and Sundays in Madrid.
      const rule = { freq: "weekly", interval: 2, byWeekday: [0, 1] } as const;
      const ev = made(D(22, 9), 1, TOKYO, { ...rule, byWeekday: [0, 1] });
      const inTokyo = [D(22, 9), D(28, 9), D(6, 10), D(12, 10), D(20, 10)];
      expect(occurrenceDays(ev, D(22, 9), D(20, 10))).toEqual(inTokyo);
      expect(days(ev, TOKYO, D(22, 9), D(20, 10))).toEqual(inTokyo);
      // Written the way calendars tell when a week begins, and told back as it was chosen.
      const kept = eventToRow(model(), null, ev);
      expect(kept.values.rule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU;WKST=SU");
      expect(seenIn(read(model(), kept), TOKYO).recurrence).toEqual(ev.recurrence);
    });

    it("every month on the 1st, or every year, stays on that day", () => {
      const monthly = made(D(1, 1), 5, TOKYO, { freq: "monthly", interval: 1 });
      const firsts = [1, 2, 3, 4, 5, 6].map((m) => D(1, m));
      expect(days(monthly, TOKYO, D(1, 1), D(30, 6))).toEqual(firsts);
      // Made in February it was on the 29th and the 31st.
      const feb = made(D(1, 3), 5, TOKYO, { freq: "monthly", interval: 1 });
      expect(days(feb, TOKYO, D(1, 1), D(30, 6))).toEqual(firsts.slice(2));
      const yearly = made(D(1, 3), 5, TOKYO, { freq: "yearly", interval: 1 });
      expect(days(yearly, TOKYO, D(1, 1), D(31, 12, 2028))).toEqual(
        [2025, 2026, 2027, 2028].map((y) => D(1, 3, y)),
      );
      // Its end is counted there too.
      const until = made(D(1, 1), 5, TOKYO, { freq: "monthly", interval: 1, until: D(1, 4) });
      expect(days(until, TOKYO, D(1, 1), D(30, 6))).toEqual(firsts.slice(0, 4));
      const four = made(D(1, 1), 5, TOKYO, { freq: "monthly", interval: 1, count: 4 });
      expect(days(four, TOKYO, D(1, 1), D(30, 6))).toEqual(firsts.slice(0, 4));
    });

    it("moved as one zone shows it, whole or from one day on, it stays on the days moved to", () => {
      const ctx = { newId: () => "new", now: 1, today: D(1, 1) };
      const kept = keptIn(made(D(30, 1), 6, TOKYO, { freq: "monthly", interval: 1 }), MADRID);
      // Kept on the 29th at 22:00; at 10:00 in Tokyo it is Madrid's 30th.
      const move = (occ: CalEvent, tz: string, hour: number, day: number) => {
        const seen = seenIn(occ, tz);
        const when = { kind: "timed", start: at(hour, tz, day), end: at(hour + 1, tz, day), tz };
        const patch = patchFrom(occ, { when: when as CalEvent["when"] }, tz, MADRID);
        expect(whenStartDay(seen.when)).toBe(day);
        return { patch, turned: turnedBy(occ.when, patch.when as CalEvent["when"], tz) };
      };
      const first = makeOccurrence(kept, whenStartDay(kept.when));
      const [all] = editOccurrence([kept], first.id, "all", move(first, TOKYO, 10, D(30, 1)), ctx);
      const want = [D(30, 1), D(28, 2), D(30, 3), D(30, 4), D(30, 5)];
      expect(days(all as CalEvent, TOKYO, D(1, 1), D(31, 5))).toEqual(want);
      const later = makeOccurrence(kept, D(29, 4));
      const next = editOccurrence(
        [kept],
        later.id,
        "following",
        move(later, TOKYO, 10, D(30, 4)),
        ctx,
      );
      expect(next.flatMap((e) => days(e, TOKYO, D(1, 1), D(31, 5)))).toEqual(want);
    });

    it("moved a day, one of every two weeks takes both its days the same", () => {
      const rule = { freq: "weekly", interval: 2, byWeekday: [0, 1] };
      const ev = made(D(22, 9), 10, MADRID, rule as CalEvent["recurrence"]);
      const occ = makeOccurrence(ev, D(22, 9));
      const when = shiftWhenByDays(occ.when, 1);
      const ctx = { newId: () => "new", now: 1, today: THU };
      const [all] = editOccurrence([ev], occ.id, "all", { patch: { when } }, ctx);
      expect(occurrenceDays(all as CalEvent, D(1, 9), D(20, 10))).toEqual(
        occurrenceDays(ev, D(1, 9), D(19, 10)).map((d) => d + 1),
      );
    });

    it("a rule from another calendar begins its weeks where it says", () => {
      const rule = parseRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;WKST=SU");
      const ev = made(D(21, 9), 10, MADRID, rule);
      expect(occurrenceDays(ev, D(21, 9), D(20, 10))).toEqual([
        D(21, 9),
        D(22, 9),
        D(5, 10),
        D(6, 10),
        D(19, 10),
        D(20, 10),
      ]);
      // Where it changes nothing it is not kept, nor written.
      expect(parseRule("FREQ=WEEKLY;BYDAY=SU,MO;WKST=SU")).toEqual(
        parseRule("FREQ=WEEKLY;BYDAY=SU,MO"),
      );
    });
  });
});
