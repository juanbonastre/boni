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
import { label, rolesOf } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { saveExternals } from "./account.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { calendarDefs, StoreCalendar } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { busyNow, freeOf, setFreePrefs } from "./free.ts";
import { type App, makeApp, serve } from "./http.ts";
import { applyRoles, rolesToSet } from "./roles.ts";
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
  applyRoles(host.store(1), rolesToSet(host.store(1)).found, "prueba");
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

it("DT-55 · a connected assistant is told the hours by what it may read itself, always with the same warning, and no more", async () => {
  tokens.claude ??= issueSession(db, "elena", "claude", { listener: "tailnet", scope: ["read"] })
    ?.token as string;
  const store = host.store(1);
  const said = async (args: unknown) => {
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "free_time", arguments: args },
    };
    const r = (await call("POST", "/api/mcp", body, "claude")).body as unknown as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    return `${r.result.isError ? "ERROR " : ""}${r.result.content[0]?.text}`;
  };
  type Seen = { days: { day: string; free: string[] }[]; counted: string[]; beware: string };
  const days = async (args: object = {}) =>
    (JSON.parse(await said({ ...WEEK, ...args })) as Seen).days.map((d) => d.free.join(" "));
  const whole = await said(WEEK);
  const first = JSON.parse(whole) as Seen;
  // The visit to the doctor, in a collection closed to the models, and the two outside calendars are not in it.
  expect(first).toEqual({
    days: [
      { day: "2027-01-04", free: ["09:00-12:00", "14:00-21:00"] },
      { day: "2027-01-05", free: ["09:00-21:00"] },
    ],
    between: "09:00-21:00",
    minutes: 60,
    counted: ["Agenda"],
    beware: expect.stringContaining("he may be busy"),
  });
  for (const word of ["Salud", "Médico", "Tutoría", "Viaje", "Facultad", "Partidos", "Caído"])
    expect([word, whole.includes(word)]).toEqual([word, false]);

  // Whatever changes in what it may not read, its answer is the same, letter for letter.
  const types = Object.values(store.schema().types);
  const [agenda, salud] = ["agenda", "salud"].map((k) => types.find((t) => t.key === k));
  if (!agenda || !salud) throw new Error("no collections");
  const [doctor] = store.list(salud.id);
  const by = { actor: "user" as const, device: "portatil" };
  store.remove(doctor?.entity.id as string, by);
  expect(await said(WEEK)).toBe(whole);
  store.restore(doctor?.entity.id as string, by);

  // What he says this time, and what cannot be.
  expect(await days({ start: "10:00", end: "00:00", minutes: 180 })).toEqual([
    "14:00-24:00",
    "10:00-24:00",
  ]);
  for (const bad of [
    { from: "hoy", to: "2027-01-05" },
    { from: "2027-01-05", to: "2027-01-04" },
    { from: "2027-01-04", to: "2027-02-04" },
    { from: "2026-12-01", to: "2026-12-02" },
    { ...WEEK, start: "tarde" },
    { ...WEEK, start: "20:00", end: "10:00" },
    { ...WEEK, minutes: 5 },
    { ...WEEK, days: 2 },
  ])
    expect([bad, await said(bad)]).toEqual([bad, expect.stringMatching(/^ERROR /)]);

  // The days of the week and the calendars he chose count for it too.
  setFreePrefs(store, { days: [2] });
  expect(JSON.parse(await said(WEEK))).toMatchObject({
    days: [{ day: "2027-01-05" }],
    not_given: ["2027-01-04"],
  });
  setFreePrefs(store, { days: [0, 1, 2, 3, 4, 5, 6], without: ["agenda"] });
  expect(JSON.parse(await said(WEEK))).toMatchObject({ counted: [] });
  expect(await days()).toEqual(["09:00-21:00", "09:00-21:00"]);
  setFreePrefs(store, { without: [] });

  // With a field of the collection kept from it, it knows when a thing begins, and the rest of that day is not said free.
  const actor = "mcp:claude";
  const roles = rolesOf(store.schema(), agenda.id);
  const part = store.access.setPart(
    { actor, type: agenda.id, field: roles.endTime as string, level: "none" },
    "t",
  );
  expect(await days()).toEqual(["09:00-12:00", "09:00-21:00"]);
  store.access.removePart(part);
  // With one that says nothing of its hours, they are still the ones it reads.
  store.applySchema(
    {
      op: "add_field",
      type: agenda.id,
      field: { id: "f_otro", key: "otro", name: "Otro", type: "text" },
    } as never,
    by,
  );
  const aside = store.access.setPart(
    { actor, type: agenda.id, field: "f_otro", level: "none" },
    "t",
  );
  expect(await said(WEEK)).toBe(whole);
  store.access.removePart(aside);
  // With the whole collection kept from it, there is nothing to count, and its warning is the one it always has.
  store.access.setGrant(actor, agenda.id, "none", "t");
  const shut = JSON.parse(await said(WEEK)) as Seen;
  expect([shut.counted, shut.beware]).toEqual([[], first.beware]);
  store.access.setGrant(actor, agenda.id, "admin", "t");
  expect(await said(WEEK)).toBe(whole);
});

it("DT-55 D-100 · what is kept from an assistant changes no letter of its hours, and what it reads always takes them", async () => {
  const store = host.store(1);
  const by = { actor: "user" as const, device: "portatil" };
  const actor = "mcp:claude";
  const typeOf = (key: string) => {
    const t = Object.values(store.schema().types).find((x) => x.key === key);
    if (!t) throw new Error(`no ${key}`);
    return t;
  };
  const asked = async () => {
    const params = { name: "free_time", arguments: WEEK };
    const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params };
    const r = (await call("POST", "/api/mcp", body, "claude")).body as unknown as {
      result: { content: { text: string }[] };
    };
    return r.result.content[0]?.text as string;
  };
  const free = async () =>
    (JSON.parse(await asked()) as { days: { free: string[] }[] }).days.map((d) => d.free.join(" "));
  const agenda = typeOf("agenda");
  const id = (key: string) =>
    key === "title"
      ? agenda.titleField
      : (typeOf("agenda").fields.find((f) => f.key === key)?.id as string);
  const roles = rolesOf(store.schema(), agenda.id) as Record<string, string>;
  const values = (v: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(v).map(([k, value]) => [
        roles[k] ?? id(k),
        { value, label: label("user", "personal", []) },
      ]),
    );
  const add = (v: Record<string, unknown>) =>
    store.create(agenda.id, values({ title: "Inventado", ...v }), by).entity.id;
  const hide = (field: string) =>
    store.access.setPart({ actor, type: agenda.id, field, level: "none" }, "t");
  const option = (n: string) => ({ id: `o_${n}`, name: n });
  store.applySchema(
    {
      op: "add_field",
      type: agenda.id,
      field: {
        id: "f_estado",
        key: "estado",
        name: "Estado",
        type: "select",
        options: [option("a"), option("b")],
      },
    } as never,
    by,
  );
  const tutoria = store
    .list(agenda.id)
    .find((x) => x.entity.values[agenda.titleField] === "Tutoría inventada")?.entity.id as string;
  const [viaje] = store.list(agenda.id).filter((x) => x.entity.id !== tutoria);
  store.update(tutoria, values({ estado: "o_a" }), by);
  store.update(viaje?.entity.id as string, values({ estado: "o_a" }), by);

  // Split by a field kept from it, with the parts there are left out: a record with none makes one more calendar.
  const defs = store.setting("calendar/defs") as string;
  const list = JSON.parse(defs) as { type: string; split?: unknown }[];
  store.setSetting(
    "calendar/defs",
    JSON.stringify(
      list.map((d) => (d.type === agenda.id ? { ...d, split: { field: "f_estado" } } : d)),
    ),
  );
  const parts = calendarDefs(store).filter((p) => p.type === agenda.id);
  expect(parts.length).toBeGreaterThan(0);
  setFreePrefs(store, { without: parts.map((p) => p.def.id) });
  const part = hide("f_estado");
  const before = [await asked(), calendarDefs(store).length] as const;
  store.update(viaje?.entity.id as string, values({ estado: null }), by);
  expect(calendarDefs(store).length).toBeGreaterThan(before[1]);
  expect(await asked()).toBe(before[0]);
  store.access.removePart(part);
  setFreePrefs(store, { without: [] });
  store.setSetting("calendar/defs", defs);

  // A record kept from it by a condition, at an hour that would be taken.
  const secret = store.access.setPart(
    {
      actor,
      type: agenda.id,
      filter: [{ field: "f_estado", op: "is", value: "o_b" }],
      level: "none",
    } as never,
    "t",
  );
  const twin = await asked();
  const kept = add({ date: "2027-01-04", time: "18:00", endTime: "19:00", estado: "o_b" });
  expect(await asked()).toBe(twin);
  store.access.removePart(secret);
  expect(await free()).toEqual(["09:00-12:00 14:00-18:00 19:00-21:00", "09:00-21:00"]);
  store.remove(kept, by);

  // One in another zone is where it is here, also with a field that says nothing of it kept.
  const far = add({
    date: "2027-01-05",
    time: "05:00",
    endTime: "06:00",
    timezone: "America/New_York",
  });
  expect((await free())[1]).toBe("09:00-11:00 12:00-21:00");
  const other = hide("f_estado");
  expect((await free())[1]).toBe("09:00-11:00 12:00-21:00");
  store.access.removePart(other);
  store.remove(far, by);

  // A collection inside another is in its calendar only when that one is split, as in the app: it is not said to be counted.
  store.applySchema(
    {
      op: "create_type",
      type: { ...agenda, id: "t_hija", key: "hija", name: "Hija", parent: agenda.id, fields: [] },
    } as never,
    by,
  );
  expect(JSON.parse(await asked())).toMatchObject({ counted: ["Agenda"] });

  // Past midnight, with the day it ends kept from it: all it can know is that it had begun.
  const night = add({
    date: "2027-01-04",
    time: "19:00",
    endTime: "10:00",
    endDate: "2027-01-05",
  });
  expect(await free()).toEqual(["09:00-12:00 14:00-19:00", "10:00-21:00"]);
  const end = hide(roles.endDate as string);
  expect(await free()).toEqual(["09:00-12:00 14:00-19:00", "09:00-21:00"]);
  store.access.removePart(end);
  store.remove(night, by);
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
