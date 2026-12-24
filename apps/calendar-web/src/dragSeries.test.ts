/**
 * Several events of one series dragged together, each with the ones after it (task 244): the whole series moves once,
 * whichever of them was dragged.
 */
import { dayToIso, type Row, whenStartDay } from "@boni/calendar";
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

/** A Tuesday, and three weeks of Tuesdays and Thursdays kept as separate records. */
const TUESDAY = 20_745;
const DAYS = [0, 2, 7, 9, 14, 16].map((d) => TUESDAY + d);
const row = (day: number, i: number): Row => ({
  id: `e_${i}`,
  collectionId: "docencia",
  values: {
    title: "Clase",
    date: dayToIso(day),
    series: "s-1",
    rule: "FREQ=WEEKLY;BYDAY=TU,TH;COUNT=6",
  },
  created: 0,
  updated: 0,
});

beforeEach(async () => {
  const columns = ["title", "series", "rule"].map((id) => ({ id, name: id, type: "text" }));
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

describe("events of one series dragged together, with the ones after them", () => {
  it.each([
    ["e_0", "e_1"],
    ["e_1", "e_0"],
  ])("move once, dragging %s", (dragged, other) => {
    expect(starts()).toEqual(DAYS);
    const to = (id: string) => {
      const day = (DAYS[Number(id.slice(2))] as number) + 1;
      return { kind: "allday", startDay: day, endDay: day } as const;
    };
    app().setDrag({ id: dragged, when: to(dragged), group: { [other]: to(other) } } as never);
    app().commitDrag("following");
    expect(starts()).toEqual(DAYS.map((d) => d + 1));
  });
});
