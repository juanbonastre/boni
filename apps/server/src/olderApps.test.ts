import {
  type CalEvent,
  diffRows,
  type EventChange,
  editSeries,
  isMonthDay,
  isoToDay,
  makeModel,
  parseRule,
  type Recurrence,
  type Row,
  reconcileRows,
  rowToEvent,
  type Scope,
  shiftWhenByDays,
  whenStartDay,
} from "@boni/calendar";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreCalendar } from "./calendarStore.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1, 11);
const SECOND = "FREQ=MONTHLY;BYDAY=2TU";
const second = parseRule(SECOND) as Recurrence;
/** Several days of the month, which an app that reads «the second Tuesday» does not (task 365). */
const TWICE = "FREQ=MONTHLY;BYDAY=2TU,4TU";

describe("an app older than the server, and a repetition it cannot read (task 306)", () => {
  const done: (() => void)[] = [];
  afterEach(() => {
    for (const f of done.splice(0)) f();
    vi.useRealTimers();
  });

  /** An agenda with a series of the second Tuesday, one record per event or (`one`) all in one record. */
  async function agenda(one = false, SECOND = "FREQ=MONTHLY;BYDAY=2TU") {
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    const store: UserStore = openUserStore(":memory:");
    const def = calendarDef("agenda", "Agenda", "agenda");
    const { series: _s, ...mapping } = def.mapping;
    const calendar = one
      ? {
          ...def,
          columns: [
            ...def.columns,
            { id: "repite", name: "Repite", type: "text" },
            { id: "quitados", name: "Quitados", type: "dates" },
          ],
          mapping: { ...mapping, recurrence: "repite", exdates: "quitados" },
        }
      : def;
    seed(store, [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar }], {
      "agenda/a.md": `---\ntitle: "Claustro"\ndate: "2026-12-08"\nstartTime: "09:00"\nendTime: "09:30"\n${
        one
          ? `repite: "${SECOND}"\nquitados: ["2027-01-12"]`
          : `series: "s-1"\nseries_rule: "${SECOND}"`
      }\n---\n`,
    });
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    done.push(() => {
      cal.close();
      store.close();
    });
    await cal.topUpSeries();
    const values = () =>
      store
        .list("t_agenda")
        .map((e) => e.entity.values as Record<string, unknown>)
        .sort((a, b) => String(a.f_date).localeCompare(String(b.f_date)));
    /** What the older app has: the same rows, whose events show no repetition. */
    const open = async () => {
      const copy = await cal.snapshot();
      const model = makeModel(copy.collections, copy.views, { defaultTz: store.zone });
      const events = copy.rows
        .flatMap((r) => rowToEvent(model, r) ?? [])
        .map(
          ({ recurrence: _r, exdates: _e, ...e }): CalEvent =>
            e.series ? { ...e, series: { ...e.series, rule: null } } : e,
        )
        .sort((a, b) => whenStartDay(a.when) - whenStartDay(b.when));
      return { copy, model, events };
    };
    type Open = Awaited<ReturnType<typeof open>>;
    const send = async (o: Open, after: CalEvent[], reads = 1) => {
      const was = new Map(o.copy.rows.map((r) => [r.id, r.values]));
      const rows = reconcileRows(o.model, o.copy.rows, o.events, after).map((r) => {
        // From 2 on it gives back as it was a repetition that it cannot read, and the days taken out.
        const had = was.get(r.id);
        const kept = Object.entries(had ?? {}).filter(([k]) => /rule|repite|quitados/.test(k));
        const several = kept.some(([, v]) => !!parseRule(v)?.on);
        return reads < 2 || !several
          ? r
          : { ...r, values: { ...r.values, ...Object.fromEntries(kept) } };
      });
      const r = await cal.apply(o.copy.version, diffRows(o.copy.rows, rows), "w", "m", [], reads);
      expect(r.ok).toBe(true);
      return rows;
    };
    const edit = async (
      at: number,
      scope: Scope,
      change: (e: CalEvent) => EventChange,
      reads = 1,
    ) => {
      const o = await open();
      const e = o.events[at] as CalEvent;
      const ctx = { newId: () => "x", now: START, today: isoToDay("2026-12-01") as number };
      return { o, rows: await send(o, editSeries(o.events, e.id, scope, change(e), ctx), reads) };
    };
    return { store, cal, values, open, send, edit };
  }
  const days = (l: Record<string, unknown>[]) => l.map((v) => isoToDay(v.f_date) as number);
  const rules = (l: Record<string, unknown>[]) => [...new Set(l.map((v) => v.f_series_rule))];

  it("D-107 · renamed, one event or all of them, the series goes on being what it was", async () => {
    const { cal, values, edit } = await agenda();
    expect(values()).toHaveLength(12);
    await edit(3, "this", () => ({ patch: { title: "Otro" } }));
    await edit(0, "all", () => ({ patch: { location: "Sala 2.3" } }));
    expect(rules(values())).toEqual([SECOND]);
    expect(values().filter((v) => v.f_title === "Otro")).toHaveLength(1);
    vi.setSystemTime(START + 62 * DAY);
    expect(await cal.topUpSeries()).toBe(2);
    expect(days(values()).every((d) => isMonthDay(second, d))).toBe(true);
    expect(new Set(values().map((v) => v.f_location ?? v.f_lugar)).size).toBe(1);
  });

  it("D-107 · moved whole, the events made later follow where it put them; one moved alone changes no other", async () => {
    const { cal, values, edit } = await agenda();
    await edit(2, "this", (e) => ({ patch: { when: shiftWhenByDays(e.when, 2) } }));
    expect(rules(values())).toEqual([SECOND]);
    await edit(0, "all", (e) => ({ patch: { when: shiftWhenByDays(e.when, 1) } }));
    expect(rules(values())).toEqual(["FREQ=MONTHLY;BYDAY=2WE;X-OFFSET=1"]);
    vi.setSystemTime(START + 62 * DAY);
    expect(await cal.topUpSeries()).toBe(2);
    expect(
      days(values())
        .slice(-2)
        .map((d) => d - 1)
        .every((d) => isMonthDay(second, d)),
    ).toBe(true);
  });

  it("D-107 · its last ones deleted, it ends there and none comes back; undone, it goes on", async () => {
    const { cal, values, edit } = await agenda();
    const { o, rows } = await edit(4, "following", () => ({ remove: true }));
    expect(values()).toHaveLength(4);
    expect(rules(values())).toEqual([`${SECOND};UNTIL=2027-03-09`]);
    vi.setSystemTime(START + 62 * DAY);
    expect(await cal.topUpSeries()).toBe(0);
    // «Deshacer» in that app: the ones it took away, as it shows them.
    const now = await cal.snapshot();
    const back = diffRows(rows as Row[], o.copy.rows).map((c) =>
      c.op === "upsert"
        ? { ...c, row: { ...c.row, values: { ...c.row.values, series_rule: null } } }
        : c,
    );
    expect(back.length).toBe(8);
    expect((await cal.apply(now.version, back, "w", "m", [], 1)).ok).toBe(true);
    expect(values()).toHaveLength(12);
    expect(values().at(-1)?.f_series_rule).toBe(SECOND);
    expect(await cal.topUpSeries()).toBe(2);
  });

  it("D-107 · another repetition chosen there is his change, and an app that reads them may take it away", async () => {
    const { values, open, send } = await agenda();
    const o = await open();
    const weekly = { freq: "weekly", interval: 1 } as const;
    const first = o.events[0] as CalEvent;
    const next = { ...first, series: { id: "s-1", rule: weekly } };
    await send(o, [next, ...o.events.slice(1)]);
    expect(values()[0]?.f_series_rule).toBe("FREQ=WEEKLY");
    const p = await open();
    const [, , third] = p.events as CalEvent[];
    await send(
      p,
      p.events.map((e) => (e === third ? { ...e, series: undefined } : e)),
      2,
    );
    expect(values()[2]?.f_series_rule ?? null).toBeNull();
  });

  it("D-107 · all in one record, it keeps its repetition and the days taken out, also moved", async () => {
    const { values, open, send } = await agenda(true);
    const change = async (f: (e: CalEvent) => CalEvent) => {
      const o = await open();
      await send(o, o.events.map(f));
      const [v] = values();
      return [v?.f_title, v?.f_date, v?.f_repite, v?.f_quitados];
    };
    expect(await change((e) => ({ ...e, title: "Otro" }))).toEqual([
      "Otro",
      "2026-12-08",
      SECOND,
      ["2027-01-12"],
    ]);
    expect(await change((e) => ({ ...e, when: shiftWhenByDays(e.when, 1) }))).toEqual([
      "Otro",
      "2026-12-09",
      "FREQ=MONTHLY;BYDAY=2WE",
      ["2027-01-13"],
    ]);
  });

  it("D-116 · several days of the month, in an app that reads only one: renamed, moved and cut it goes on with both", async () => {
    const { cal, values, edit } = await agenda(false, TWICE);
    expect(values()).toHaveLength(24);
    await edit(3, "this", () => ({ patch: { title: "Otro" } }), 2);
    expect(rules(values())).toEqual([TWICE]);
    await edit(0, "all", (e) => ({ patch: { when: shiftWhenByDays(e.when, 1) } }), 2);
    expect(rules(values())).toEqual([`${TWICE};X-OFFSET=1`]);
    vi.setSystemTime(START + 62 * DAY);
    expect(await cal.topUpSeries()).toBe(4);
    const twice = parseRule(TWICE) as Recurrence;
    expect(days(values()).every((d) => isMonthDay(twice, d - 1))).toBe(true);
    await edit(4, "following", () => ({ remove: true }), 2);
    expect(rules(values())).toEqual([`${TWICE};UNTIL=2027-01-27;X-OFFSET=1`]);
    expect(await cal.topUpSeries()).toBe(0);
    expect(values()).toHaveLength(4);
  });

  it("D-116 · the 8th and the 22nd, which that app gives back as they were, go with the series it moves", async () => {
    const dates = "FREQ=MONTHLY;BYMONTHDAY=8,22;X-DAYS";
    const { cal, values, edit } = await agenda(false, dates);
    await edit(0, "all", (e) => ({ patch: { when: shiftWhenByDays(e.when, 1) } }), 2);
    vi.setSystemTime(START + 62 * DAY);
    expect(await cal.topUpSeries()).toBe(4);
    expect(new Set(values().map((v) => String(v.f_date).slice(8)))).toEqual(new Set(["09", "23"]));
  });

  it("D-116 · in one record, moved by that app both go with it, and so do the days taken out", async () => {
    const { values, open, send } = await agenda(true, TWICE);
    const o = await open();
    await send(
      o,
      o.events.map((e) => ({ ...e, title: "Otro", when: shiftWhenByDays(e.when, 1) })),
      2,
    );
    const [v] = values();
    expect([v?.f_title, v?.f_date, v?.f_repite, v?.f_quitados]).toEqual([
      "Otro",
      "2026-12-09",
      "FREQ=MONTHLY;BYDAY=2WE,4WE",
      ["2027-01-13"],
    ]);
  });

  it("D-116 · days by their number written without the mark: an app that reads them as each month does not make them so", async () => {
    const plain = "FREQ=MONTHLY;BYMONTHDAY=8,22";
    for (const one of [false, true]) {
      const { values, open, cal } = await agenda(one, plain);
      const o = await open();
      const rows = o.copy.rows.map((r) => {
        const rule = one ? "f_repite" : "f_series_rule";
        const column = Object.keys(r.values).find((k) => rule.endsWith(k)) as string;
        return { ...r, values: { ...r.values, [column]: "FREQ=MONTHLY" } };
      });
      const r = await cal.apply(o.copy.version, diffRows(o.copy.rows, rows), "w", "m", [], 1);
      expect(r.ok).toBe(true);
      const now = values().map((v) => parseRule(String(v.f_repite ?? v.f_series_rule)));
      expect(new Set(now.map((x) => JSON.stringify(x?.on)))).toEqual(
        new Set([JSON.stringify(parseRule(plain)?.on)]),
      );
      expect(values()).toHaveLength(one ? 1 : 24);
      // Another repetition chosen there is its change.
      const again = await open();
      const weekly = rows.map((x) => ({
        ...x,
        values: Object.fromEntries(
          Object.entries(x.values).map(([k, v]) => [k, v === "FREQ=MONTHLY" ? "FREQ=WEEKLY" : v]),
        ),
      }));
      await cal.apply(again.copy.version, diffRows(again.copy.rows, weekly), "w", "m2", [], 1);
      expect(new Set(values().map((v) => v.f_repite ?? v.f_series_rule))).toEqual(
        new Set(["FREQ=WEEKLY"]),
      );
    }
  });
});
