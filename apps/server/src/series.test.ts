import {
  type CalEvent,
  diffRows,
  type EventChange,
  editSeries,
  makeModel,
  reconcileRows,
  rowToEvent,
  type Scope,
  setSeriesRule,
  shiftWhenByDays,
  systemTimeZone,
  todayIn,
  type When,
  whenStartDay,
} from "@boni/calendar";
import { openUserStore, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { StoreCalendar } from "./calendarStore.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/** The server keeps open-ended series going (phase 5 follow-up), so devices in server mode need not. */
let store: UserStore;
const iso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const weekly = (day: string) =>
  `---\ntitle: "Revisión semanal"\ndate: "${day}"\nstartTime: "09:00"\nendTime: "09:30"\nseries: "s-prueba"\nseries_rule: "FREQ=WEEKLY"\ncompleted:\n---\n`;
const entries = () =>
  store.list("t_docencia").filter((s) => s.entity.values.f_title === "Revisión semanal");

beforeAll(() => {
  store = openUserStore(":memory:");
  const today = todayIn(systemTimeZone());
  seed(
    store,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
    ],
    Object.fromEntries(
      [today - 14, today - 7].map((d) => [
        `agenda/docencia/${iso(d)} Revisión semanal.md`,
        weekly(iso(d)),
      ]),
    ),
  );
});

afterAll(() => store.close());

describe("series on the server", () => {
  it("get the entries they are missing, about a year ahead, once", async () => {
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    try {
      expect(await cal.topUpSeries()).toBeGreaterThan(50);
      const n = entries().length;
      expect(n).toBeGreaterThan(50);
      expect(await cal.topUpSeries()).toBe(0); // nothing more to do
      expect(entries().length).toBe(n);
    } finally {
      cal.close();
    }
  });

  it("are looked at again every six hours, not only once after the server starts", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
    const cal = new StoreCalendar(store, { write: true, pollMs: 3_600_000 });
    try {
      const top = vi.spyOn(cal, "topUpSeries");
      await vi.advanceTimersByTimeAsync(6 * 3_600_000 + 5_000);
      const once = top.mock.calls.length;
      expect(once).toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(6 * 3_600_000);
      expect(top.mock.calls.length).toBeGreaterThan(once);
    } finally {
      cal.close();
      vi.useRealTimers();
    }
  });

  it("an entry deleted in Boni at the end of a series stays in the trash, also after a restart", async () => {
    const last = () =>
      entries()
        .sort((a, b) =>
          String(a.entity.values.f_date).localeCompare(String(b.entity.values.f_date)),
        )
        .at(-1);
    const id = last()?.entity.id as string;
    const n = entries().length;
    store.remove(id, { actor: "user", device: "boni" });
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    try {
      expect(await cal.topUpSeries()).toBe(0);
      expect(entries()).toHaveLength(n - 1);
    } finally {
      cal.close();
    }
  });

  it("D-116 · one that Boni writes as iCalendar does, on the 1st and the 15th, gets each of its days", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 10, 11) });
    const own = openUserStore(":memory:");
    const calendar = calendarDef("docencia", "Docencia", "agenda/docencia");
    seed(own, [{ key: "docencia", name: "Docencia", folder: "agenda/docencia/", calendar }], {
      "agenda/docencia/a.md": weekly("2026-12-15").replace(
        "FREQ=WEEKLY",
        "FREQ=MONTHLY;BYMONTHDAY=1,15",
      ),
    });
    const cal = new StoreCalendar(own, { write: true, pollMs: 60_000 });
    try {
      expect(await cal.topUpSeries()).toBe(23);
      const days = own.list("t_docencia").map((s) => String(s.entity.values.f_date));
      expect(days.sort().slice(0, 4)).toEqual([
        "2026-12-15",
        "2027-01-01",
        "2027-01-15",
        "2027-02-01",
      ]);
      expect(days.every((d) => ["01", "15"].includes(d.slice(8)))).toBe(true);
    } finally {
      cal.close();
      own.close();
      vi.useRealTimers();
    }
  });

  it("a read-only server never writes", async () => {
    const ro = new StoreCalendar(store, { pollMs: 60_000 });
    expect(await ro.topUpSeries()).toBe(0);
    ro.close();
  });
});

describe("a series changed on a device that did not know of its new events (task 254)", () => {
  const DAY = 86_400_000;
  /** 24 December 2026, at noon in Madrid. */
  const START = Date.UTC(2026, 11, 24, 11);
  const done: (() => void)[] = [];
  afterEach(() => {
    for (const f of done.splice(0)) f();
    vi.useRealTimers();
  });

  /**
   * A weekly series; a device that takes a copy and, without a connection for three weeks, changes its third
   * event (`at`) with a scope, sent once the server has given the series its events of those weeks.
   */
  async function changedOffline(
    scope: Scope,
    change: EventChange | ((when: When, events: CalEvent[]) => EventChange | CalEvent[]),
    { restart = false, at = 2, lastGone = false, rule = "FREQ=WEEKLY", from = 0, added = 3 } = {},
  ) {
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    const own = openUserStore(":memory:");
    const today = todayIn(own.zone, START);
    const def = calendarDef("docencia", "Docencia", "agenda/docencia");
    seed(own, [{ key: "docencia", name: "Docencia", folder: "agenda/docencia/", calendar: def }], {
      [`agenda/docencia/${iso(today)} Revisión semanal.md`]: weekly(iso(today + from)).replace(
        "FREQ=WEEKLY",
        () => rule,
      ),
    });
    let cal = new StoreCalendar(own, { write: true, pollMs: 60_000 });
    done.push(() => {
      cal.close();
      own.close();
    });
    await cal.topUpSeries();
    if (lastGone) {
      const dates = own
        .list("t_docencia")
        .map((e) => [String(e.entity.values.f_date), e.entity.id]);
      own.remove(dates.sort().at(-1)?.[1] as string, { actor: "user", device: "boni" });
      await cal.topUpSeries();
    }
    const copy = await cal.snapshot();
    const model = makeModel(copy.collections, copy.views, { defaultTz: own.zone });
    const events = copy.rows
      .flatMap((r) => rowToEvent(model, r) ?? [])
      .sort((a, b) => whenStartDay(a.when) - whenStartDay(b.when));
    vi.setSystemTime(START + 21 * DAY);
    expect(await cal.topUpSeries()).toBe(added);
    if (restart) {
      cal.close();
      cal = new StoreCalendar(own, { write: true, pollMs: 60_000 });
      await cal.snapshot();
    }
    const ctx = { newId: () => "x", now: START, today };
    const target = (events.at(at) ?? events[0]) as CalEvent;
    const edit = typeof change === "function" ? change(target.when, events) : change;
    const after = Array.isArray(edit) ? edit : editSeries(events, target.id, scope, edit, ctx);
    const rows = reconcileRows(model, copy.rows, events, after);
    const sent = await cal.apply(copy.version, diffRows(copy.rows, rows), "w1", "móvil");
    expect(sent.ok).toBe(true);
    await cal.topUpSeries();
    const left = own
      .list("t_docencia")
      .map((e) => e.entity.values)
      .sort((a, b) => String(a.f_date).localeCompare(String(b.f_date)));
    return { today, known: events.length, left };
  }

  it.each([false, true])(
    "D-82 · deleted, none comes back (the server started again: %s)",
    async (restart) => {
      expect((await changedOffline("all", { remove: true }, { restart })).left).toEqual([]);
      const { today, left } = await changedOffline("following", { remove: true }, { restart });
      expect(left.map((v) => v.f_date)).toEqual([iso(today), iso(today + 7)]);
    },
  );

  it("changed, the new ones are as the rest, and there are as many", async () => {
    const { known, left } = await changedOffline("all", { patch: { title: "Revisión nueva" } });
    expect(left).toHaveLength(known + 3);
    expect(new Set(left.map((v) => v.f_title))).toEqual(new Set(["Revisión nueva"]));
    expect(new Set(left.map((v) => v.f_date)).size).toBe(left.length);
  });

  it("moved, none is skipped or made twice", async () => {
    for (const by of [-2, 3]) {
      const { today, known, left } = await changedOffline("all", (when) => ({
        patch: { when: shiftWhenByDays(when, by) },
      }));
      // Moved later, the last of the year may be past it: the next week's.
      expect(left.length).toBeGreaterThanOrEqual(known + 2);
      expect(left.map((v) => v.f_date)).toEqual(left.map((_, i) => iso(today + 7 * i + by)));
    }
  });

  it("only its last known event changed, or moved far, the new ones stay as they are", async () => {
    const renamed = await changedOffline("this", { patch: { title: "Otra cosa" } }, { at: -1 });
    expect(renamed.left.filter((v) => v.f_title === "Otra cosa")).toHaveLength(1);
    expect(renamed.left).toHaveLength(renamed.known + 3);
    const { today, known, left } = await changedOffline(
      "this",
      (when) => ({ patch: { when: shiftWhenByDays(when, 10) } }),
      { at: -1 },
    );
    const days = Array.from({ length: known + 3 }, (_, i) => 7 * i + (i === known - 1 ? 10 : 0));
    expect(left.map((v) => v.f_date)).toEqual(
      days.sort((a, b) => a - b).map((d) => iso(today + d)),
    );
  });

  it("its only known event given another rule, the new ones follow it", async () => {
    const ctx = { newId: () => `ev-${Math.random()}`, now: START, today: 0 };
    const { today, left } = await changedOffline(
      "this",
      (_, events) => {
        const [first] = events as [CalEvent];
        const monthly = { freq: "monthly", interval: 1 } as const;
        const then = { ...ctx, today: whenStartDay(first.when) - 3 };
        return setSeriesRule(events, first.id, monthly, "s", then);
      },
      { rule: "FREQ=YEARLY", from: 3, added: 1 },
    );
    expect(left.slice(0, 2).map((v) => v.f_date)).toEqual([iso(today + 3), "2027-01-27"]);
    expect(new Set(left.map((v) => v.f_series_rule))).toEqual(new Set(["FREQ=MONTHLY"]));
    expect(new Set(left.map((v) => v.f_date)).size).toBe(left.length);
  });

  it("the last one, deleted before in Boni, does not come back with them", async () => {
    const change = { patch: { title: "Revisión nueva" } };
    const { today, known, left } = await changedOffline("all", change, { lastGone: true });
    const days = Array.from({ length: known + 4 }, (_, i) => 7 * i).filter((d) => d !== 7 * known);
    expect(left.map((v) => v.f_date)).toEqual(days.map((d) => iso(today + d)));
  });

  it("changed in one of its first events only, the new ones stay", async () => {
    const { known, left } = await changedOffline("this", { patch: { title: "Otra cosa" } });
    expect(left).toHaveLength(known + 3);
    expect(left.filter((v) => v.f_title === "Otra cosa")).toHaveLength(1);
  });
});
