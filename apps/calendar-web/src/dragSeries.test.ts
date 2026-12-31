// @vitest-environment-options { "url": "http://localhost/?sample" }
/**
 * Several events of one series dragged together, each with the ones after it (task 244) or with all (task 254): the whole series moves once,
 * whichever of them was dragged.
 */
import { type CalEvent, dayToIso, expandAll, type Row, whenStartDay } from "@boni/calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./idb.ts", () => ({
  kvStore: () => ({
    get: async () => null,
    put: async () => {},
    delete: async () => {},
    keys: async () => [],
    clear: async () => {},
  }),
}));
const { useApp } = await import("./store.ts");
const app = () => useApp.getState();

/** A Monday, and three weeks of Mondays and Wednesdays kept as separate records. */
const MONDAY = 20_745;
const DAYS = [0, 2, 7, 9, 14, 16].map((d) => MONDAY + d);
const row = (day: number, i: number): Row => ({
  id: `e_${i}`,
  collectionId: "docencia",
  values: {
    title: "Clase",
    date: dayToIso(day),
    series: "s-1",
    rule: "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6",
    link: i === 0 ? "ext:campus:u1" : null,
  },
  created: 0,
  updated: 0,
});

beforeEach(async () => {
  const columns = ["title", "series", "rule", "link"].map((id) => ({ id, name: id, type: "text" }));
  const snap = {
    accounts: [{ id: "acc-boni", name: "Boni", email: "Boni" }],
    collections: [
      {
        id: "docencia",
        name: "Docencia",
        columns: [...columns, { id: "date", name: "Fecha", type: "date" }],
      },
    ],
    views: [
      {
        id: "docencia",
        collectionId: "docencia",
        accountId: "acc-boni",
        color: "#60a5fa",
        visible: true,
        mapping: {
          title: "title",
          when: { kind: "split", date: "date" },
          series: { id: "series", rule: "rule" },
          external: "link",
        },
      },
    ],
    rows: DAYS.map(row),
    version: 7,
    ignored: [],
    problems: [],
  };
  const answers: Record<string, unknown> = {
    "/api/login": { token: "t" },
    "/api/snapshot": snap,
    "/api/account": { prefs: {}, externals: [], updated: 1 },
    "/api/apply": { version: 7, aliases: {} },
  };
  vi.stubGlobal("fetch", async (url: string) => {
    const path = new URL(url).pathname;
    return path === "/api/stream"
      ? new Response(new ReadableStream())
      : new Response(JSON.stringify(answers[path] ?? {}));
  });
  await app().connectServer("http://server.example", "elena", "x");
});
afterEach(async () => {
  await app().disconnectServer();
  vi.unstubAllGlobals();
});

const starts = () =>
  app()
    .data.events.map((e) => whenStartDay(e.when))
    .sort((a, b) => a - b);

describe("events of one series dragged together, with the ones after them or with all", () => {
  it.each([
    ["e_0", "e_1", "following"],
    ["e_1", "e_0", "following"],
    ["e_0", "e_1", "all"],
    ["e_3", "e_1", "all"],
  ] as const)("move once, dragging %s", (dragged, other, scope) => {
    expect(starts()).toEqual(DAYS);
    const to = (id: string) => {
      const day = (DAYS[Number(id.slice(2))] as number) + 1;
      return { kind: "allday", startDay: day, endDay: day } as const;
    };
    app().setDrag({ id: dragged, when: to(dragged), group: { [other]: to(other) } } as never);
    app().commitDrag(scope);
    expect(starts()).toEqual(DAYS.map((d) => d + 1));
  });
});

describe("days of one series kept as one event, dragged together (task 254)", () => {
  /** Every Monday, six times, where series are one event: the sample's calendars. */
  const WEEKS = [0, 1, 2, 3, 4, 5].map((w) => MONDAY + 7 * w);
  const master = (): CalEvent => ({
    ...(app().data.events.find((e) => !e.recurrence) as CalEvent),
    id: "m",
    title: "Serie de prueba",
    when: { kind: "allday", startDay: MONDAY, endDay: MONDAY },
    recurrence: { freq: "weekly", interval: 1, count: 6 },
  });
  const shown = () =>
    expandAll(app().data.events, MONDAY - 7, MONDAY + 60)
      .filter((e) => e.title === "Serie de prueba")
      .map((e) => whenStartDay(e.when))
      .sort((a, b) => a - b);

  it.each([
    [2, 0, "all", WEEKS.map((d) => d + 1)],
    [2, 1, "following", WEEKS.map((d, i) => (i ? d + 1 : d))],
  ] as const)("days %s and %s with «%s» move once", async (a, b, scope, after) => {
    await app().disconnectServer();
    useApp.setState({ data: { ...app().data, events: [...app().data.events, master()] } });
    expect(shown()).toEqual(WEEKS);
    const id = (i: number) => `m~${WEEKS[i]}`;
    const to = (i: number) => {
      const day = (WEEKS[i] as number) + 1;
      return { kind: "allday", startDay: day, endDay: day } as const;
    };
    app().setDrag({ id: id(a), when: to(a), group: { [id(b)]: to(b) } } as never);
    app().commitDrag(scope);
    expect(shown()).toEqual(after);
  });
});

describe("a series that ends, or ends sooner, says what went (task 258)", () => {
  const rule = { freq: "weekly", interval: 1, byWeekday: [1, 3] } as const;
  const end = (over: Record<string, unknown> | null) =>
    app().editEvents(["e_2"], { recurrence: over && { ...rule, byWeekday: [1, 3], ...over } });

  it("«No se repite» says how many of the later events went, and its Undo brings them back", () => {
    end(null);
    expect(starts()).toEqual(DAYS.slice(0, 3));
    expect(app().toast).toMatchObject({ text: "events.deleted", params: { n: 3 } });
    app().undo(app().toast?.undo);
    expect(starts()).toEqual(DAYS);
  });

  it("an end put sooner says it too; other days for the later ones, which the calendar shows, say nothing", () => {
    end({ until: DAYS[4] });
    expect(starts()).toEqual(DAYS.slice(0, 5));
    expect(app().toast).toMatchObject({ text: "event.deleted" });
    app().clearToast();
    end({ byWeekday: [1, 4], count: 3 });
    expect(app().toast).toBeNull();
  });

  it("a series kept as one event says it when it ends sooner, and nothing when its days change (its id is the same)", async () => {
    await app().disconnectServer();
    const one: CalEvent = {
      ...(app().data.events.find((e) => !e.recurrence) as CalEvent),
      id: "e_una",
      when: { kind: "allday", startDay: MONDAY, endDay: MONDAY },
      recurrence: { freq: "weekly", interval: 1, count: 6 },
    };
    useApp.setState({ data: { ...app().data, events: [one] } });
    app().editEvents([`e_una~${MONDAY}`], {
      recurrence: { freq: "weekly", interval: 2, count: 3 },
    });
    expect(app().toast).toBeNull();
    app().editEvents([`e_una~${MONDAY}`], {
      recurrence: { freq: "weekly", interval: 2, count: 1 },
    });
    expect(app().toast).toMatchObject({ text: "events.deleted", params: { n: 2 } });
  });

  it("D-116 · in one record, from an event that is not its first: left with only its own day, it is that one each month", async () => {
    await app().disconnectServer();
    const [first, third] = [20_788, 20_802];
    expect([first, third].map(dayToIso)).toEqual(["2026-12-01", "2026-12-15"]);
    const one = {
      ...(app().data.events.find((e) => !e.recurrence) as CalEvent),
      id: "e_una",
      when: { kind: "allday" as const, startDay: first, endDay: first },
      series: undefined,
      recurrence: {
        freq: "monthly" as const,
        interval: 1,
        on: [
          { n: 1, wd: null },
          { n: 15, wd: null },
        ],
      },
    };
    const said = (id: string) => {
      useApp.setState({ data: { ...app().data, events: [one] } });
      app().editEvents([id], { recurrence: { freq: "monthly", interval: 1 } });
      return app().data.events.find((e) => e.id === "e_una")?.recurrence;
    };
    expect(said(`e_una~${third}`)).toEqual({
      freq: "monthly",
      interval: 1,
      on: [{ n: 15, wd: null }],
    });
    expect(said(`e_una~${first}`)).toEqual({ freq: "monthly", interval: 1 });
  });

  it("the last one of its series, with none after it, says nothing", () => {
    app().editEvents(["e_5"], { recurrence: null });
    expect(starts()).toEqual(DAYS);
    expect(app().toast).toBeNull();
  });
});

describe("a copy of an event linked to an outside one (task 254)", () => {
  it("is not linked: it is where it is put", () => {
    const link = (id: string) => app().data.events.find((e) => e.id === id)?.external ?? null;
    expect(link("e_0")).toBe("ext:campus:u1");
    const [copy] = app().duplicateEvents(["e_0"]);
    expect(app().data.events.some((e) => e.id === copy)).toBe(true);
    expect(link(copy as string)).toBeNull();
    expect(link("e_0")).toBe("ext:campus:u1");
  });
});
