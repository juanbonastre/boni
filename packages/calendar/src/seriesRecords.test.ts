/** A repeated event changed or deleted where it is a record, with the scope that was answered (task 390, D-143). */
import { describe, expect, it } from "vitest";
import { isoToDay } from "./codec.ts";
import {
  type Columns,
  changeRecords,
  inColumns,
  type Repeats,
  recordDay,
  repeatsAs,
  type SeriesAsk,
  type SeriesRecord,
  sharedChange,
} from "./seriesRecords.ts";
import type { CivilDay } from "./time.ts";

const TZ = "Europe/Madrid";
const when = {
  kind: "split",
  date: "day",
  startTime: "from",
  endTime: "to",
  endDate: "last",
} as const;
const kinds: Record<string, Repeats> = {
  each: { when, tz: TZ, series: { id: "sid", rule: "srule" } },
  one: { when, tz: TZ, master: { rule: "rule", out: "out" } },
  range: {
    when: { kind: "range", start: "start", end: "end" },
    tz: TZ,
    master: { rule: "rule", out: "out" },
  },
};
const day = (iso: string) => isoToDay(iso) as CivilDay;
const TODAY = "2026-10-20";
function change(rows: SeriesRecord[], ask: SeriesAsk) {
  let n = 0;
  return changeRecords(kinds, rows, ask, {
    newId: () => `new${++n}`,
    now: 1,
    today: day(TODAY),
    tz: TZ,
  });
}

type Said = Record<string, unknown>;
const thursdays = ["2026-10-08", "2026-10-15", "2026-10-22", "2026-10-29"];
const klass = (more: Record<string, unknown> = {}): SeriesRecord[] =>
  thursdays.map((d, i) => ({
    id: `c${i}`,
    type: "each",
    values: {
      name: "Clase",
      day: d,
      from: "10:00",
      to: "11:00",
      sid: "s1",
      srule: "FREQ=WEEKLY;BYDAY=TH",
      ...more,
    },
  }));
const weekly = (more: Record<string, unknown> = {}, type = "one"): SeriesRecord => ({
  id: "m",
  type,
  values: {
    name: "Clase",
    day: thursdays[0],
    from: "10:00",
    to: "11:00",
    rule: "FREQ=WEEKLY;BYDAY=TH",
    ...more,
  },
});

describe("one record per day", () => {
  const other: SeriesRecord = {
    ...(klass()[0] as SeriesRecord),
    id: "x",
    values: { day: "2026-10-22", sid: "s2", srule: "FREQ=WEEKLY" },
  };
  const rows = [...klass(), other];

  it("D-143: deletes that one, it and the later ones, or all from today on, as the calendar does", () => {
    const of = [{ id: "c2" }];
    expect(change(rows, { of, scope: "this" })).toEqual({ gone: ["c2"], set: [], made: [] });
    const cut = change(rows, { of, scope: "following" });
    expect(cut.gone).toEqual(["c2", "c3"]);
    const ended = { srule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=2026-10-15" };
    expect(cut.set).toEqual([
      { id: "c0", values: ended },
      { id: "c1", values: ended },
    ]);
    // The past ones are kept, and the one asked for goes.
    expect(change(rows, { of, scope: "all" }).gone).toEqual(["c2", "c3"]);
    expect(change(rows, { of: [{ id: "c0" }], scope: "all" }).gone).toEqual(["c0", "c2", "c3"]);
  });

  it("D-143: a change goes to those its scope reaches, each on its own day", () => {
    const of = [{ id: "c2" }];
    const hour = change(rows, { of, scope: "following", values: { from: "09:00" } });
    expect(hour.set).toEqual([
      { id: "c2", values: { from: "09:00" } },
      { id: "c3", values: { from: "09:00" } },
    ]);
    const moved = change(rows, { of, scope: "all", values: { day: "2026-10-23" } });
    expect(moved.gone).toEqual([]);
    expect(moved.set.map((x) => x.values.day)).toEqual([
      "2026-10-09",
      "2026-10-16",
      "2026-10-23",
      "2026-10-30",
    ]);
    expect(new Set(moved.set.map((x) => x.values.srule))).toEqual(
      new Set(["FREQ=WEEKLY;BYDAY=FR"]),
    );
    // What the calendar does not know of is written as it is.
    const room = change(rows, { of, scope: "all", values: { room: "B2" } });
    expect(room.set).toEqual(
      ["c0", "c1", "c2", "c3"].map((id) => ({ id, values: { room: "B2" } })),
    );
  });

  it("D-143: a day or an hour written in one is never copied to the others: each keeps its own", () => {
    const of = [{ id: "c2" }];
    const cells = (own: Record<string, unknown>[], values: Record<string, unknown>) => {
      const its = klass().map((r, i) => ({ ...r, values: { ...r.values, ...own[i] } }));
      const { set } = change(its, { of, scope: "all", values });
      return its.map((r) => ({ ...r.values, ...set.find((s) => s.id === r.id)?.values }));
    };
    // The same day it had: the others stay on theirs.
    expect(cells([], { day: "2026-10-22" }).map((v: Said) => v.day)).toEqual(thursdays);
    // One of them ends at another hour, and the end written is the one this had.
    const ends = cells([{ to: "12:30" }], { to: "11:00" }).map((v: Said) => v.to);
    expect(ends).toEqual(["12:30", "11:00", "11:00", "11:00"]);
    // The last day of one, said: that of each is its own.
    expect(cells([], { last: "2026-10-23" }).map((v: Said) => v.last)).toEqual([
      "2026-10-09",
      "2026-10-16",
      "2026-10-23",
      "2026-10-30",
    ]);
    // Emptied in one, it is empty in all.
    expect(cells([], { to: null }).map((v: Said) => v.to)).toEqual([null, null, null, null]);
  });

  it("an event without an end goes on without one", () => {
    const open = klass({ to: null });
    const r = change(open, { of: [{ id: "c0" }], scope: "all", values: { from: "12:00" } });
    expect(r.set.map((x) => x.values)).toEqual(open.map(() => ({ from: "12:00" })));
  });

  it("several at once: of two series, and one that does not repeat", () => {
    const alone: SeriesRecord = { id: "a", type: "each", values: { day: "2026-10-22" } };
    const none: SeriesRecord = { id: "n", type: "notes", values: {} };
    const of = [{ id: "c2" }, { id: "c3" }, { id: "x" }, { id: "a" }, { id: "n" }];
    const r = change([...rows, alone, none], { of, scope: "following" });
    expect(r.gone.sort()).toEqual(["a", "c2", "c3", "n", "x"]);
    expect(r.set.map((x) => x.id)).toEqual(["c0", "c1"]);
  });
});

describe("one record for all of them", () => {
  const of = [{ id: "m" }];

  it("D-143: its first day deleted alone, the record begins at the next one", () => {
    expect(change([weekly()], { of, scope: "this" })).toEqual({
      gone: [],
      set: [{ id: "m", values: { day: "2026-10-15" } }],
      made: [],
    });
    const counted = weekly({ rule: "FREQ=WEEKLY;COUNT=2;BYDAY=TH" });
    const once = change([counted], { of, scope: "this" });
    expect(once.set[0]?.values).toEqual({
      day: "2026-10-15",
      rule: "FREQ=WEEKLY;BYDAY=TH;COUNT=1",
    });
    // The last there was: nothing is left of it.
    const last = weekly({ rule: "FREQ=WEEKLY;COUNT=1;BYDAY=TH" });
    expect(change([last], { of, scope: "this" }).gone).toEqual(["m"]);
  });

  it("where its days are counted from the first, that one is taken out and the others stay", () => {
    const month = weekly({ day: "2026-10-31", rule: "FREQ=MONTHLY" });
    expect(change([month], { of, scope: "this" }).set).toEqual([
      { id: "m", values: { out: ["2026-10-31"] } },
    ]);
  });

  it("D-143: a day in the middle: taken out, cut there, or all of it", () => {
    const mid = [{ id: "m", day: day("2026-10-22") }];
    expect(change([weekly()], { of: mid, scope: "this" }).set).toEqual([
      { id: "m", values: { out: ["2026-10-22"] } },
    ]);
    expect(change([weekly()], { of: mid, scope: "following" })).toEqual({
      gone: [],
      set: [{ id: "m", values: { rule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=2026-10-21" } }],
      made: [],
    });
    expect(change([weekly()], { of: mid, scope: "all" }).gone).toEqual(["m"]);
    // Taken out meanwhile: nothing else goes in its place.
    const without = weekly({ out: ["2026-10-22"] });
    expect(change([without], { of: mid, scope: "this" })).toEqual({ gone: [], set: [], made: [] });
  });

  it("D-143: a change of one day sets it apart; from it on, another record goes on", () => {
    const one = change([weekly()], { of, scope: "this", values: { name: "Examen" } });
    expect(one.set).toEqual([{ id: "m", values: { day: "2026-10-15" } }]);
    expect(one.made).toEqual([{ id: "new1", from: "m", values: { name: "Examen", rule: null } }]);
    const mid = [{ id: "m", day: day("2026-10-22") }];
    const on = change([weekly()], { of: mid, scope: "following", values: { from: "09:00" } });
    expect(on.set).toEqual([
      { id: "m", values: { rule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=2026-10-21" } },
    ]);
    expect(on.made).toEqual([
      { id: "new1", from: "m", values: { day: "2026-10-22", from: "09:00" } },
    ]);
    const all = change([weekly()], { of, scope: "all", values: { day: "2026-10-09" } });
    expect(all.set).toEqual([
      { id: "m", values: { day: "2026-10-09", rule: "FREQ=WEEKLY;BYDAY=FR" } },
    ]);
  });

  it("hours kept as moments keep the clock's when it changes", () => {
    const row = weekly({ start: "2026-10-22T08:00:00Z", end: "2026-10-22T09:00:00Z" }, "range");
    const r = change([row], { of, scope: "this" });
    expect(r.set[0]?.values).toEqual({
      start: "2026-10-29T09:00:00.000Z",
      end: "2026-10-29T10:00:00.000Z",
    });
  });
});

it("D-143: another zone alone is written as it is, and moves no event nor its hours", () => {
  const zoned = {
    ...kinds,
    each: { ...kinds.each, when: { ...when, timezone: "zone" } },
  } as Record<string, Repeats>;
  const ask = { of: [{ id: "c1" }], scope: "all", values: { zone: "America/New_York" } } as const;
  const ctx = { newId: () => "new", now: 1, today: day(TODAY), tz: TZ };
  expect(changeRecords(zoned, klass({ zone: TZ }), ask, ctx).set).toEqual(
    ["c0", "c1", "c2", "c3"].map((id) => ({ id, values: { zone: "America/New_York" } })),
  );
});

it("D-143: a zone given to a whole day is written where it was given too, alone or with its series (task 397)", () => {
  const zoned = {
    ...kinds,
    each: { ...kinds.each, when: { ...when, timezone: "zone" } },
  } as Record<string, Repeats>;
  const ctx = { newId: () => "new", now: 1, today: day(TODAY), tz: TZ };
  const values = { zone: "America/New_York" };
  const reached = (scope: SeriesAsk["scope"]) =>
    changeRecords(
      zoned,
      klass({ from: null, to: null }),
      { of: [{ id: "c1" }], scope, values },
      ctx,
    ).set;
  expect(reached("this")).toEqual([{ id: "c1", values }]);
  expect(reached("following")).toEqual(["c1", "c2", "c3"].map((id) => ({ id, values })));
});

describe("D-141: a series with a zone in some of its rows", () => {
  const zoned = {
    ...kinds,
    each: { ...kinds.each, when: { ...when, timezone: "zone" } },
    one: { ...kinds.one, when: { ...when, timezone: "zone" } },
  } as Record<string, Repeats>;
  const TOKYO = "Asia/Tokyo";
  const ctx = { newId: () => "new", now: 1, today: day(TODAY), tz: TZ };
  /** The third says a zone; the others are in the calendar's. */
  const some = (more: Record<string, unknown> = {}) =>
    klass(more).map((r) => (r.id === "c2" ? { ...r, values: { ...r.values, zone: TOKYO } } : r));
  const written = (rows: SeriesRecord[], values: Said, scope: SeriesAsk["scope"] = "all") =>
    changeRecords(zoned, rows, { of: [{ id: "c1" }], scope, values }, ctx).set;
  const each = (values: Said) => ["c0", "c1", "c2", "c3"].map((id) => ({ id, values }));

  it("an hour written in one is each one's by its own clock", () => {
    const hours = { from: "12:00", to: "13:00" };
    expect(written(some(), hours)).toEqual(each(hours));
  });
  it("hours given to a whole day are each one's by its own clock", () => {
    const hours = { from: "12:00", to: "13:00" };
    expect(written(some({ from: null, to: null }), hours)).toEqual(each(hours));
  });
  it("a zone written with its hours is that of them all, with those hours", () => {
    const both = { from: "12:00", to: "13:00", zone: "America/New_York" };
    expect(written(klass(), both)).toEqual(each(both));
  });
  it("a day set apart from one record keeps the zone of the series", () => {
    const rows = [weekly({ zone: TOKYO })];
    const of = [{ id: "m", day: day("2026-10-15") }];
    const hours = { from: "01:00", to: "02:00" };
    const done = changeRecords(zoned, rows, { of, scope: "this", values: hours }, ctx);
    // A copy of the record, its zone with it: only what is not the same is written.
    expect(done.made).toMatchObject([{ from: "m", values: { day: "2026-10-15", ...hours } }]);
    expect(done.made[0]?.values).not.toHaveProperty("zone");
    expect(done.set).toEqual([{ id: "m", values: { out: ["2026-10-15"] } }]);
  });
});

it("D-143: of what is written for a series, each collection takes what it has a column for", () => {
  const here: Columns = {
    id: "a",
    titleField: "name",
    fields: [
      { id: "name", type: "text" },
      { id: "room", type: "text" },
      { id: "level", type: "select", options: [{ id: "o1" }, { id: "o2" }] },
      { id: "with", type: "relation", relation: { target: "people" } },
      { id: "n", type: "number" },
    ],
  };
  const there: Columns = {
    id: "b",
    titleField: "what",
    fields: [
      { id: "what", type: "text" },
      { id: "level", type: "select", options: [{ id: "o1" }] },
      { id: "with", type: "relation", relation: { target: "places" } },
      { id: "n", type: "text" },
    ],
  };
  const values = { name: "Coro", room: "B2", level: "o1", with: ["p"], n: 3 };
  expect(inColumns(here, here, values)).toEqual(values);
  expect(inColumns(here, there, values)).toEqual({ what: "Coro", level: "o1" });
  expect(inColumns(here, there, { level: "o2" })).toEqual({});
});

it("a record repeats by its series' name or by a rule that can be read", () => {
  expect(repeatsAs(kinds.each, { sid: "s1" })).toBe("records");
  expect(repeatsAs(kinds.each, { sid: " " })).toBeNull();
  expect(repeatsAs(kinds.one, { rule: "FREQ=DAILY" })).toBe("rule");
  expect(repeatsAs(kinds.one, { rule: "every so often" })).toBeNull();
  expect(repeatsAs(undefined, {})).toBeNull();
});

it("its rule, its box and the days taken out are of that record alone", () => {
  const r: Repeats = { ...(kinds.one as Repeats), alone: ["done"] };
  expect(sharedChange(r, ["done"])).toBe(false);
  expect(sharedChange(r, ["rule", "out"])).toBe(false);
  expect(sharedChange(r, ["day", "done"])).toBe(true);
});

it("the day a record is on, the first there is of a whole series", () => {
  const one = kinds.one as Repeats;
  expect(recordDay(one, weekly({ out: ["2026-10-08"] }).values)).toBe(day("2026-10-15"));
  expect(recordDay(one, weekly({ rule: null }).values)).toBe(day("2026-10-08"));
  expect(recordDay(one, {})).toBeNull();
});
