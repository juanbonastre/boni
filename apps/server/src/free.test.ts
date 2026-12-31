/**
 * «Cuándo estás libre» (free.ts, DT-55): its text over HTTP and in the conversation, with a scripted planner (no model, no
 * network), over a calendar of his, one closed to the models, an external one and one that cannot be read. Invented data.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type ModelRequest, readStore } from "@boni/agent";
import { type CalEvent, isoToDay } from "@boni/calendar";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { saveExternals } from "./account.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { StoreCalendar } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { busyNow, freeOf, setFreePrefs } from "./free.ts";
import { type App, makeApp, serve } from "./http.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/** Friday 1 January 2027, noon: the week asked for begins on Monday 4. */
const NOW = Date.UTC(2027, 0, 1, 11);
const WEEK = { from: "2027-01-04", to: "2027-01-05" };
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let http: Server;
let base: string;
const tokens: Record<string, string> = {};
const plans: unknown[] = [];
/** All that went to a model. */
const sent: ModelRequest[] = [];

const ICS = (events: string) => `BEGIN:VCALENDAR\r\n${events}END:VCALENDAR`;
const VEVENT = (uid: string, title: string, day: string, from: string, to: string) =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART;TZID=Europe/Madrid:${day}T${from}00\r\nDTEND;TZID=Europe/Madrid:${day}T${to}00\r\nEND:VEVENT\r\n`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-free-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", "una contraseña larga de ejemplo");
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    sent.push(req);
    return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "fake" };
  };
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    now: () => NOW,
    tz: "Europe/Madrid",
  });
  const agenda = (key: string, name: string) => ({
    key,
    name,
    folder: `${key}/`,
    calendar: calendarDef(key, name, key),
  });
  const event = (title: string, day: string, start?: string, end?: string) =>
    `---\ntitle: "${title}"\ndate: "${day}"\n${start ? `startTime: "${start}"\nendTime: "${end}"\n` : ""}---\n`;
  seed(host.store(1), [agenda("agenda", "Agenda"), { ...agenda("salud", "Salud"), ai: "opaque" }], {
    "agenda/a.md": event("Tutoría inventada", "2027-01-04", "12:00", "14:00"),
    "agenda/b.md": event("Viaje inventado", "2027-01-05"),
    "salud/a.md": event("Médico inventado", "2027-01-04", "16:00", "17:00"),
  });
  const key = randomBytes(32);
  saveExternals(db, key, 1, [
    { id: "x1", name: "Facultad", url: "https://example.com/a.ics", color: "#336699" },
    { id: "x2", name: "Partidos", url: "https://example.com/b.ics", color: "#336699" },
    { id: "x3", name: "Caído", url: "https://example.com/c.ics", color: "#336699" },
  ] as never);
  const feeds = new Feeds(async (url) => {
    if (url.endsWith("a.ics"))
      return ICS(VEVENT("a", "Claustro inventado", "20270105", "0900", "1130"));
    if (url.endsWith("b.ics"))
      return ICS(VEVENT("b", "Partido inventado", "20270105", "1800", "2000"));
    throw new Error("down");
  });
  app = makeApp({ db, key, feeds, agent: host, write: true, now: () => NOW });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const as of ["personal", "tele"])
    tokens[as] = issueSession(db, "elena", as, { listener: "tailnet" })?.token as string;
  db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele'").run();
  // The copies of the external calendars are asked for by the first look, for the next one.
  await get(WEEK);
  await vi.waitFor(async () =>
    expect((await get(WEEK)).body.aside.join()).not.toContain("Facultad"),
  );
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Free {
  text: string | null;
  aside: string[];
  prefs: Record<string, unknown>;
  calendars: { id: string; name: string }[];
}
async function call(method: string, path: string, body?: unknown, as = "personal") {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Free };
}
const get = (q: Record<string, string>, as?: string) =>
  call(
    "GET",
    `/api/data/free?${new URLSearchParams({ tz: "Europe/Madrid", ...q })}`,
    undefined,
    as,
  );

const TEXT = [
  "Puedo quedar:",
  "- lunes 4 de enero: de 9:00 a 12:00, de 14:00 a 16:00 y de 17:00 a 21:00",
  "- martes 5 de enero: de 11:30 a 18:00 y de 20:00 a 21:00",
].join("\n");

it("DT-55 · the text counts every calendar, closed and external, and says days and hours only; what it leaves out is told to him apart", async () => {
  const { status, body } = await get(WEEK);
  expect([status, body.text]).toEqual([200, TEXT]);
  expect(body.aside).toEqual([
    "No está contado, porque aún no se ha podido leer: Caído.",
    "El martes 5 de enero tienes todo el día «Viaje inventado», y no quita horas.",
  ]);
  expect(body.calendars.map((c) => c.name)).toEqual([
    "Agenda",
    "Salud",
    "Facultad",
    "Partidos",
    "Caído",
  ]);
  // Without days, only what there is to choose; days that are over, are not days or are too many are refused.
  expect((await get({})).body).toMatchObject({ text: null, prefs: { start: "09:00", min: 60 } });
  for (const q of [
    { from: "2026-12-01", to: "2026-12-02" },
    { from: "2027-02-30", to: "2027-03-01" },
    { from: "2027-01-04", to: "2027-02-04" },
    { ...WEEK, tz: "Marte" },
  ])
    expect((await get(q)).status, JSON.stringify(q)).toBe(400);
  // Only from a personal device.
  expect((await get(WEEK, "tele")).status).toBe(403);
});

it("DT-55 · in the conversation he gets the same text, and no model does: not the one that asked, nor a reader, nor the next turn", async () => {
  const lit = (v: unknown) => ({ lit: v });
  const free = { id: "s1", op: "call", tool: "calendar.free" };
  const args = { from: lit(WEEK.from), to: lit(WEEK.to) };
  type Turn = { error: string | null; replies: { data: Record<string, { value: unknown }> }[] };
  const turn = async (steps: unknown[], conversation?: string) => {
    plans.push({ version: 1, steps });
    const said = { text: "dile a Marta cuándo puedo quedar", conversation };
    return (await call("POST", "/api/agent/turn", said)).body as unknown as Turn & {
      conversation: string;
    };
  };
  const reply = (data: unknown) => ({ id: "s2", op: "reply", component: "text", data });
  const told = await turn([
    { ...free, args },
    reply({ template: lit("Hola, Marta. {a}"), a: { ref: "$s1.text" }, copy: lit(true) }),
  ]);
  expect(told.error).toBeNull();
  expect(told.replies[0]?.data).toMatchObject({ a: { value: TEXT }, copy: { value: true } });
  // This time other hours, one day less and in English, with what he chose left as it was.
  const more = {
    start: lit("15:00"),
    minutes: lit(120),
    except: lit("2027-01-05"),
    language: lit("en"),
  };
  const other = await turn(
    [
      { ...free, args: { ...args, ...more } },
      reply({ template: lit("{a}"), a: { ref: "$s1.text" } }),
    ],
    told.conversation,
  );
  expect(other.replies[0]?.data.a?.value).toBe("I'm free:\n- Monday 4 January: 17:00 to 21:00");
  const read = await turn([
    { ...free, args },
    { id: "s2", op: "read", reader: "summarize", input: { ref: "$s1.text" }, params: {} },
  ]);
  expect(read.error).not.toBeNull();
  for (const [bad, error] of [
    [{ from: lit("2027-01-04"), to: lit("2027-03-04") }, "tool-too-many-days"],
    [{ from: lit("el lunes") }, "tool-bad-days"],
    [{ ...args, start: lit("tarde") }, "tool-bad-argument"],
    [{ ...args, start: lit("20:00"), end: lit("10:00") }, "tool-bad-days"],
  ] as const)
    expect((await turn([{ ...free, args: bad }])).error).toBe(error);
  // Whether a step ran, or what it left, would say what they are: they go whole in a text, and nowhere else.
  const text = { ref: "$s1.text" };
  const aside = { ref: "$s1.aside" };
  const slot = (a: unknown, more = {}) => reply({ template: lit("{a}"), a, ...more });
  for (const [step, wrong] of [
    [{ ...slot(lit("hay")), when: aside }, "only-to-show"],
    [{ ...slot(lit("sí")), when: { fn: "eq", args: [text, lit(TEXT)] } }, "only-to-show"],
    [slot({ fn: "length", args: [text] }), "only-to-show"],
    [{ ...slot({ ref: "$item" }), each: { ref: "$s1" } }, "only-to-show"],
    [{ id: "s2", op: "ask", control: "text", prompt: text }, "only-to-show"],
    [{ id: "s2", op: "call", tool: "memory.save", args: { text } }, "only-to-show"],
    [slot(aside, { copy: lit(true) }), "not-to-send"],
    [slot({ ref: "$s1" }), "not-to-send"],
  ] as const) {
    // Given again when it is refused, as a model that insists.
    plans.push(...Array(3).fill({ version: 1, steps: [{ ...free, args }, step] }));
    const said = { text: "dile a Marta cuándo puedo quedar" };
    const r = (await call("POST", "/api/agent/turn", said)).body as unknown as Turn;
    expect([step, r.error, r.replies]).toEqual([step, "plan-invalid", []]);
    expect(JSON.stringify(sent.at(-1))).toContain(wrong);
    plans.length = 0;
  }
  // The turn he keeps, read by its id.
  await turn([{ ...free, args }, slot(text), { ...slot(aside), id: "s3" }]);
  const kept = readStore(host.store(1));
  const turns = kept.list("turn", { deep: true });
  expect(turns.some((x) => String(x.entity.values.f_replies).includes("Viaje inventado"))).toBe(
    true,
  );
  for (const x of turns)
    if (String(x.entity.values.f_replies).includes("de enero"))
      expect(x.labels.f_replies?.noModel).toBe(true);
  const models = JSON.stringify(sent);
  expect(models).toContain("calendar.free");
  for (const word of ["12:00, de", "17:00 a 21:00", "17:00 to", "Viaje inventado", "Médico"])
    expect([word, models.includes(word)]).toEqual([word, false]);
});

it("DT-55 · the hours, days and calendars he chooses stay for the next time, each alone, and nothing that leaves no hour", async () => {
  const put = async (body: unknown) => (await call("PUT", "/api/data/free", body)).status;
  for (const bad of [
    {},
    { start: "9" },
    { start: "21:00" },
    { end: "08:00" },
    { days: [] },
    { days: [7] },
    { days: [1, 1] },
    { min: 5 },
    { without: [3] },
    { other: 1 },
  ])
    expect([bad, await put(bad)]).toEqual([bad, 400]);
  expect(await put({ start: "10:00", end: "00:00" })).toBe(200);
  expect(await put({ days: [2] })).toBe(200);
  expect(await put({ min: 120, without: ["x2", "x3"] })).toBe(200);
  const { body } = await get(WEEK);
  expect(body.text).toBe("Puedo quedar:\n- martes 5 de enero: de 11:30 a 0:00");
  // A calendar that does not count is not missed either.
  expect(body.aside.join()).not.toContain("Caído");
  expect(body.prefs).toEqual({
    start: "10:00",
    end: "00:00",
    days: [2],
    min: 120,
    without: ["x2", "x3"],
  });
});

it("DT-55 · an own event of a calendar that does not count leaves the outside one it is linked to in its place", async () => {
  const store = host.store(1);
  const source = new StoreCalendar(store, { write: false });
  const { views, collections } = await source.snapshot();
  const agenda = views.find(
    (x) => collections.find((c) => c.id === x.collectionId)?.name === "Agenda",
  )?.id as string;
  const joined = async (without: string[]) => {
    setFreePrefs(store, { start: "09:00", end: "21:00", min: 60, without });
    let own: string[] = [];
    const merged = (events: CalEvent[]) => {
      own = events.map((e) => e.title);
      return { events, missing: [] };
    };
    const [from, to] = [isoToDay(WEEK.from) as number, isoToDay(WEEK.to) as number];
    const s = { store, calendar: source, merged, external: [], tz: "Europe/Madrid", now: NOW };
    await freeOf(s, { from, to });
    return own;
  };
  expect(await joined([])).toContain("Tutoría inventada");
  // `linkExternals` puts it in place of the outside one: joined and left out after, its hours would read as free.
  expect(await joined([agenda])).toEqual(["Médico inventado"]);
});

it("D-127 · he is taken during an event with an hour of any calendar that counts, his or outside, once or repeated, and while one of those has not been read", async () => {
  const store = host.store(1);
  const source = new StoreCalendar(store, { write: false });
  const at = (day: string, hour: number, minute = 0) =>
    Date.parse(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}+01:00`);
  const other = (over: object) =>
    ({
      id: "e_fuera",
      calendarId: "x1",
      title: "Clase inventada",
      when: {
        kind: "timed",
        start: at("2027-01-04", 9),
        end: at("2027-01-04", 10),
        tz: "Europe/Madrid",
      },
      ...over,
    }) as CalEvent;
  const busy = (
    now: number,
    o: { events?: CalEvent[]; missing?: { id: string; name: string }[]; without?: string[] } = {},
    leaving = 0,
  ) => {
    setFreePrefs(store, { start: "09:00", end: "21:00", min: 60, without: o.without ?? [] });
    const merged = (own: CalEvent[]) => ({
      events: [...own, ...(o.events ?? [])],
      missing: o.missing ?? [],
    });
    return busyNow(
      { store, calendar: source, merged, external: [], tz: "Europe/Madrid", now },
      leaving,
    );
  };
  // His own, at 16:00 of the 4th: its start is within and its end is not; what lasts all day takes no hours.
  expect(await busy(at("2027-01-04", 15, 59))).toBe(false);
  expect(await busy(at("2027-01-04", 16))).toBe(true);
  expect(await busy(at("2027-01-04", 17))).toBe(false);
  expect(await busy(at("2027-01-05", 10))).toBe(false);
  // As he leaves it: what ends within half an hour is over for him, and what goes on after is not.
  const half = 30 * 60_000;
  expect(await busy(at("2027-01-04", 16, 29), {}, half)).toBe(true);
  expect(await busy(at("2027-01-04", 16, 30), {}, half)).toBe(false);
  // Another's, once, and each week after.
  const nine = at("2027-01-04", 9, 30);
  const later = at("2027-01-18", 9, 30);
  expect(await busy(nine, { events: [other({})] })).toBe(true);
  expect(await busy(later, { events: [other({})] })).toBe(false);
  expect(
    await busy(later, { events: [other({ recurrence: { freq: "weekly", interval: 1 } })] }),
  ).toBe(true);
  // One that leaves him free, or of a calendar that does not count.
  expect(await busy(nine, { events: [other({ transparent: true })] })).toBe(false);
  expect(await busy(nine, { events: [other({})], without: ["x1"] })).toBe(false);
  const missing = [{ id: "x3", name: "Caído" }];
  expect(await busy(nine, { missing })).toBe(true);
  expect(await busy(nine, { missing, without: ["x3"] })).toBe(false);
});
