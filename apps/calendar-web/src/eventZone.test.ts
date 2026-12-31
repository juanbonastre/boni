// @vitest-environment-options { "url": "http://localhost/?sample" }
/**
 * An event's own time zone while its calendar gets the column for it (D-141): two choices at once, a refusal, and a
 * series where only some events have one.
 */
import { type CalEvent, fromLocal, type Row } from "@boni/calendar";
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

const MADRID = "Europe/Madrid";
const NY = "America/New_York";
const TOKYO = "Asia/Tokyo";
/** 2026-10-19, a Monday. */
const DAY = 20_745;

const row = (id: string, values: Row["values"]): Row => ({
  id,
  collectionId: "viajes",
  values: { title: id, date: "2026-10-19", from: "18:00", to: "19:00", ...values },
  created: 0,
  updated: 0,
});
const calendar = (id: string, timezone?: string) => ({
  collection: {
    id,
    name: id,
    columns: ["title", "date", "from", "to", "series", "rule", ...(timezone ? [timezone] : [])].map(
      (c) => ({ id: c, name: c, type: c === "date" ? "date" : "text" }),
    ),
  },
  view: {
    id,
    collectionId: id,
    accountId: "acc-boni",
    color: "#60a5fa",
    visible: true,
    tz: MADRID,
    mapping: {
      title: "title",
      when: { kind: "split", date: "date", startTime: "from", endTime: "to", timezone },
      series: { id: "series", rule: "rule" },
    },
  },
});

/** What the server was asked for the column, each answered by the test. */
let asked: { id: string; answer: (ok: boolean) => void }[] = [];
async function open(rows: Row[], zone?: string) {
  const cals = [calendar("viajes", zone), calendar("planes")];
  const answers: Record<string, unknown> = {
    "/api/login": { token: "t" },
    "/api/snapshot": {
      accounts: [{ id: "acc-boni", name: "Boni", email: "Boni" }],
      collections: cals.map((c) => c.collection),
      views: cals.map((c) => c.view),
      rows,
      version: 7,
      ignored: [],
      problems: [],
    },
    "/api/account": { prefs: {}, externals: [], updated: 1 },
    "/api/apply": { version: 7, aliases: {} },
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/api/stream") return new Response(new ReadableStream());
    if (path !== "/api/collections/zone-column")
      return new Response(JSON.stringify(answers[path] ?? {}));
    const id = JSON.parse(String(init?.body)).collectionId as string;
    return new Promise<Response>((done) => {
      const answer = (ok: boolean) =>
        done(new Response(JSON.stringify({ column: "zona-horaria" }), { status: ok ? 200 : 500 }));
      asked.push({ id, answer });
    });
  });
  await app().connectServer("http://server.example", "elena", "x");
  app().setSettings({ tz: MADRID });
}
beforeEach(() => {
  asked = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  await app().disconnectServer();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const event = (title: string) => app().data.events.find((e) => e.title === title) as CalEvent;
const at = (day: number, hour: number, tz: string) => fromLocal(day, hour * 60, tz);
const said = (title: string) => {
  const { zone, when } = event(title);
  return [zone, when.kind === "timed" && when.start];
};

describe("the zone of an event while its calendar gets where to keep it (task 388)", () => {
  it("D-141 · two choices for one event before the server answers: the last one counts", async () => {
    await open([row("Vuelo", {})]);
    const choices = [app().setEventZone("Vuelo", NY), app().setEventZone("Vuelo", TOKYO)];
    expect(asked.map((a) => a.id)).toEqual(["viajes"]);
    expect(said("Vuelo")).toEqual([undefined, at(DAY, 18, MADRID)]);
    asked[0]?.answer(true);
    await Promise.all(choices);
    expect(said("Vuelo")).toEqual([TOKYO, at(DAY, 18, TOKYO)]);
  });

  it("two events of one calendar wait for the same answer, and a refusal leaves both as they were", async () => {
    await open([row("Vuelo", {}), row("Hotel", {})]);
    const both = () => [app().setEventZone("Vuelo", NY), app().setEventZone("Hotel", TOKYO)];
    const refused = both();
    expect(asked).toHaveLength(1);
    asked[0]?.answer(false);
    await Promise.all(refused);
    expect([said("Vuelo")[0], said("Hotel")[0]]).toEqual([undefined, undefined]);
    expect(app().toast?.text).toBe("event.zoneFailed");
    const kept = both();
    asked[1]?.answer(true);
    await Promise.all(kept);
    expect(said("Vuelo")).toEqual([NY, at(DAY, 18, NY)]);
    expect(said("Hotel")).toEqual([TOKYO, at(DAY, 18, TOKYO)]);
  });

  it("a series with a zone in some of its events keeps it in another calendar, moved from one with none", async () => {
    const series = { series: "s-1", rule: "FREQ=WEEKLY;COUNT=2" };
    await open(
      [
        row("Primera", series),
        row("Segunda", { ...series, date: "2026-10-26", "zona-horaria": NY }),
      ],
      "zona-horaria",
    );
    app().editEvents(["Primera"], { calendarId: "planes" });
    expect(asked.map((a) => a.id)).toEqual(["planes"]);
    asked[0]?.answer(true);
    await vi.waitFor(() => expect(app().scopePrompt).not.toBeNull());
    app().scopePrompt?.onChoose("all");
    expect(["Primera", "Segunda"].map((t) => event(t).calendarId)).toEqual(["planes", "planes"]);
    expect(said("Primera")).toEqual([undefined, at(DAY, 18, MADRID)]);
    expect(said("Segunda")).toEqual([NY, at(DAY + 7, 18, NY)]);
  });
});
