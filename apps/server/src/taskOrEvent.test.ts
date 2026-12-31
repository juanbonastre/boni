// One rule for what is a task and what an event (D-140), and the events of his external calendars in «Hoy» and in
// «Buscar» (task 386), over HTTP as the apps ask.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayToIso, type Row, todayIn } from "@boni/calendar";
import type { UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { StoreCalendar, saveCalendarDefs } from "./calendarStore.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const TZ = "Europe/Madrid";
const today = todayIn(TZ);
const iso = (n: number) => dayToIso(today + n);
const compact = (n: number) => iso(n).replaceAll("-", "");

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Invented: an agenda with an end and tasks in a daughter of hers, and a collection of meetings with a done box. */
const { columns, mapping, ...REST } = calendarDef("reuniones", "Reuniones", "reuniones");
const REUNIONES = {
  ...REST,
  columns: [...columns, { id: "external", name: "Evento externo", type: "text" }],
  mapping: { ...mapping, external: "external" },
};
const { task: _box, ...AGENDA_MAPPING } = mapping;
const AGENDA = {
  ...calendarDef("agenda", "Agenda", "agenda"),
  columns: columns.filter((c) => c.id !== "completed"),
  mapping: AGENDA_MAPPING,
};
function seeded(store: UserStore, notes: Record<string, string>) {
  seed(
    store,
    [
      { key: "reuniones", name: "Reuniones", folder: "reuniones/", calendar: REUNIONES },
      {
        key: "agenda",
        name: "Agenda",
        folder: "agenda/",
        fields: { area: "text" },
        calendar: AGENDA,
      },
      {
        key: "tarea",
        name: "Tarea",
        folder: "agenda/tareas/",
        parent: "agenda",
        fields: { Hecha: "checkbox" },
      },
      { key: "evento", name: "Evento", folder: "agenda/eventos/", parent: "agenda" },
    ],
    notes,
  );
  // As an account with roles has it: the agenda gives the day and the hours, and the daughter has the box. One calendar
  // shows them all, those without an area too.
  const at = { date: "f_date", time: "f_starttime", endTime: "f_endtime" };
  const by = { actor: "user" } as const;
  store.applySchema({ op: "set_roles", type: "t_agenda", roles: at }, by);
  store.applySchema({ op: "set_roles", type: "t_tarea", roles: { done: "f_hecha" } }, by);
  store.applySchema(
    { op: "set_roles", type: "t_reuniones", roles: { ...at, done: "f_completed" } },
    by,
  );
  saveCalendarDefs(store, [
    { type: "t_reuniones", raw: REUNIONES },
    {
      ...{ type: "t_agenda", raw: AGENDA, make: { event: "t_evento", task: "t_tarea" } },
      where: { field: "f_area", value: "casa", orEmpty: true },
    },
  ]);
}
const note = (title: string, day: string, more = "") =>
  `---\ntitle: "${title}"\ndate: "${day}"\n${more}---\n`;

const event = (uid: string, title: string, when: readonly string[], more: string[] = []) => [
  ...["BEGIN:VEVENT", `UID:${uid}`, ...when, `SUMMARY:${title}`, ...more],
  "END:VEVENT",
];
const timed = (day: number, from: string, to: string) => [
  `DTSTART;TZID=${TZ}:${compact(day)}T${from}00`,
  `DTEND;TZID=${TZ}:${compact(day)}T${to}00`,
];
const feedOf = (...events: string[][]) =>
  ["BEGIN:VCALENDAR", ...events.flat(), "END:VCALENDAR"].join("\r\n");

type Any = Record<string, unknown>;
interface Today {
  items: Any[];
  total: number;
  missing?: string[];
  left: { items: Any[] };
}

/** An account signed in, with those notes and those external calendars: each its feed, or null for one that never comes. */
async function account(notes: Record<string, string>, feeds: Record<string, string | null> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "boni-task-or-event-"));
  const db = openDb(join(dir, "db.sqlite"));
  addUser(db, "elena", PASSWORD);
  const agent = new AgentHost({ dataDir: dir, providers: null });
  const store = agent.store(1);
  seeded(store, notes);
  const server: Server = makeServer({
    db,
    key: randomBytes(32),
    agent,
    write: true,
    tz: TZ,
    feeds: new Feeds((url) => {
      const text = feeds[new URL(url).pathname.slice(1, -4)];
      return text ? Promise.resolve(text) : new Promise(() => undefined);
    }),
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    agent.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: "movil" }),
  });
  const { token } = (await login.json()) as { token: string };
  const call = async <T = Any>(method: string, path: string, body?: unknown): Promise<T> => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect([path, r.status]).toEqual([path, 200]);
    return (await r.json()) as T;
  };
  const externals = Object.keys(feeds).map((id) => ({
    id: `ext-${id}`,
    name: id === "conciertos" ? "Conciertos" : `Calendario ${id}`,
    url: `https://example.com/${id}.ics`,
    color: "#3b82f6",
  }));
  await call("PUT", "/api/account/externals", { externals });
  const day = (can = "&can=external") => call<Today>("GET", `/api/data/today?tz=${TZ}${can}`);
  const found = (q: string, tz = `&tz=${TZ}`) =>
    call<{ rows: Any[]; external?: Any[]; missing?: string[] }>(
      "GET",
      `/api/data/search?q=${encodeURIComponent(q)}${tz}`,
    );
  // The first time asks for the feeds; they are here the next.
  if (externals.length) await day();
  await new Promise((r) => setImmediate(r));
  return { store, call, day, found };
}
const titles = (x: Any[]) => x.map((i) => i.title);

describe("what is a task and what an event (D-140)", () => {
  const NOTES = {
    "reuniones/pasada.md": note("Reunión de ayer", iso(-1), 'startTime: "10:00"\n'),
    "reuniones/acta.md": note("Enviar el acta", iso(-1), "completed: false\n"),
    "agenda/tareas/nueva.md": note("Comprar entradas", iso(0)),
    "agenda/tareas/vieja.md": note("Llamar al taller", iso(-2)),
    "agenda/eventos/cena.md": note("Cena", iso(0), 'startTime: "21:00"\n'),
  };
  it("D-140 · one made with «Nuevo», its box never touched, is a task with its box in «Hoy», and ticked there it is done; a past meeting is not left undone", async () => {
    const { store, call, day } = await account(NOTES);
    const before = JSON.stringify(store.list("t_agenda", { deep: true }).map((e) => e.entity));
    const now = await day();
    expect(now.items).toMatchObject([
      { title: "Comprar entradas", task: true, done: false, doneField: "f_hecha" },
      { title: "Cena", task: false, doneField: null, start: "21:00" },
    ]);
    // What was left undone goes by the same rule: the meeting is no task, the minutes of it are.
    expect(titles(now.left.items)).toEqual(["Enviar el acta", "Llamar al taller"]);
    // Nothing kept has changed by reading it.
    expect(JSON.stringify(store.list("t_agenda", { deep: true }).map((e) => e.entity))).toBe(
      before,
    );
    await call("PUT", `/api/data/rows/${now.items[0]?.id}`, { values: { f_hecha: true } });
    expect((await day()).items.at(-1)).toMatchObject({ title: "Comprar entradas", done: true });
  });

  it("D-140 · the phone's lists are told which collections keep events too, by the same rule", async () => {
    const { call } = await account(NOTES);
    const { types } = await call<{ types: Any[] }>("GET", "/api/data/types");
    const said = Object.fromEntries(types.map((t) => [t.id, [t.done, t.events]]));
    expect(said).toMatchObject({
      t_reuniones: ["f_completed", true],
      t_tarea: ["f_hecha", undefined],
      t_evento: [undefined, undefined],
    });
  });

  it("D-140 · Boni Calendar has it as a task; a device whose copy is of before changes its title and it stays one, and made an event it is one", async () => {
    const { store } = await account(NOTES);
    const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
    cleanups.push(() => cal.close());
    const snap = await cal.snapshot();
    const row = snap.rows.find((r) => r.values.title === "Comprar entradas") as Row;
    expect(row.values.Hecha).toBe(false);
    const send = async (values: Row["values"], since: number) => {
      const r = await cal.apply(
        since,
        [{ op: "upsert", row: { ...row, values } }],
        "token-a",
        "pc",
      );
      return r.ok ? r.version : -1;
    };
    const entity = () => store.get(row.id)?.entity;
    // As a device had it before this rule: with no word on the box.
    const { Hecha: _, ...old } = row.values;
    const version = await send({ ...old, title: "Comprar dos entradas" }, snap.version);
    expect(entity()).toMatchObject({
      type: "t_tarea",
      values: { f_title: "Comprar dos entradas" },
    });
    expect(entity()?.values.f_hecha ?? false).toBe(false);
    await send({ ...old, title: "Comprar dos entradas", Hecha: null }, version);
    expect(entity()?.type).toBe("t_evento");
  });

  it("D-173 · what he chooses in a calendar that keeps its tasks in another collection is that one's, and «Hoy» and the calendar follow it", async () => {
    const { store, call, day } = await account(NOTES);
    const views = async () =>
      (await call<{ views: { id: string; ticks?: Any }[] }>("GET", "/api/snapshot")).views;
    const ticks = async (id: string) => (await views()).find((v) => v.id === id)?.ticks;
    expect(await ticks("agenda")).toEqual({
      ...{ field: "f_hecha", choices: [{ id: "f_hecha", name: "Hecha" }], all: true },
      of: "Tarea",
    });
    await call("POST", "/api/collections/done", { id: "agenda", look: "plain" });
    expect(store.schema().types.t_tarea?.ticks).toEqual({ look: "plain" });
    expect(store.schema().types.t_agenda?.ticks).toBeUndefined();
    // The meetings have an end, so one with its box never touched was none of his tasks: now all are.
    expect(titles((await day()).left.items)).not.toContain("Reunión de ayer");
    expect(await ticks("reuniones")).toMatchObject({ all: false });
    await call("POST", "/api/collections/done", { id: "reuniones", all: true });
    expect(await ticks("reuniones")).toMatchObject({ all: true });
    expect(titles((await day()).left.items)).toContain("Reunión de ayer");
    // How its done ones look is said to «Hoy» and, as it is ticked, to what was left undone; another's is not.
    await call("POST", "/api/collections/done", { id: "reuniones", look: "dim" });
    const { items, left } = await day();
    const looks = (list: { type: string; look?: string }[]) =>
      Object.fromEntries(list.map((x) => [x.type, x.look]));
    expect(looks([...items, ...left.items] as never)).toMatchObject({
      t_tarea: "plain",
      t_reuniones: "dim",
    });
    // Given by a collection above it, it is said where it is chosen.
    const by = { actor: "user" } as const;
    store.applySchema({ op: "set_roles", type: "t_tarea", roles: { done: null } }, by);
    store.applySchema(
      {
        op: "add_field",
        type: "t_agenda",
        field: {
          ...{ id: "f_lista", key: "lista", name: "Lista", type: "checkbox" },
          label: store.schema().types.t_agenda?.label as never,
        },
      },
      by,
    );
    store.applySchema({ op: "set_roles", type: "t_agenda", roles: { done: "f_lista" } }, by);
    expect(await ticks("agenda")).toMatchObject({ field: "f_lista", from: "Agenda", of: "Tarea" });
    const { types } = await call<{ types: Any[] }>("GET", "/api/data/types");
    expect(types.find((t) => t.id === "t_tarea")).toMatchObject({
      givenRoles: expect.arrayContaining(["done"]),
    });
  });
});

describe("the events of his external calendars (task 386)", () => {
  const CONCIERTOS = feedOf(
    event("concierto@example.com", "Concierto de Ánimas", timed(0, "2000", "2200"), [
      "LOCATION:Sala Ejemplo",
    ]),
    event("ensayo@example.com", "Ensayo abierto", timed(-14, "1800", "1900"), [
      "RRULE:FREQ=WEEKLY",
    ]),
    event("pasado@example.com", "Concierto de otoño", timed(-30, "2000", "2200")),
    event("proximo@example.com", "Concierto de Navidad", timed(9, "2000", "2200")),
  );

  it("are in «Hoy» among the rest by their hour, with their calendar's name and nothing to tick; an app of before gets only its own", async () => {
    const { day } = await account(
      {
        "agenda/eventos/cena.md": note("Cena", iso(0), 'startTime: "21:00"\n'),
        "agenda/tareas/a.md": note("Comprar entradas", iso(0), "Hecha: false\n"),
      },
      { conciertos: CONCIERTOS },
    );
    const now = await day();
    expect(now.items.map((x) => [x.title, x.start, x.external])).toEqual([
      ["Comprar entradas", null, undefined],
      ["Ensayo abierto", "18:00", true],
      ["Concierto de Ánimas", "20:00", true],
      ["Cena", "21:00", undefined],
    ]);
    expect(now.items[2]).toEqual({
      id: "ext:ext-conciertos:concierto@example.com",
      type: "",
      external: true,
      collection: "Conciertos",
      title: "Concierto de Ánimas",
      start: "20:00",
      task: false,
      done: false,
      doneField: null,
      time: null,
      day: null,
    });
    expect([now.total, now.missing]).toEqual([4, []]);
    const old = await day("");
    expect([titles(old.items), old.total, old.missing]).toEqual([
      ["Comprar entradas", "Cena"],
      2,
      undefined,
    ]);
  });

  it("one that is a record of his (D-36) is there once, as his record, in «Hoy» and in «Buscar»", async () => {
    const mine = 'startTime: "20:00"\nexternal: "ext:ext-conciertos:concierto@example.com"\n';
    const { day, found } = await account(
      { "reuniones/mio.md": note("Con Eva en la sala", iso(0), mine) },
      { conciertos: CONCIERTOS },
    );
    const now = await day();
    expect(now.items.map((x) => [x.title, x.external])).toEqual([
      ["Ensayo abierto", true],
      ["Con Eva en la sala", undefined],
    ]);
    // Found by what its calendar calls it, though his record says something else.
    const got = await found("animas");
    expect([titles(got.rows), got.external]).toEqual([["Con Eva en la sala"], []]);
  });

  it("«Buscar» finds them by name and place, what comes before what passed, a series once on its next day; an app of before, only records", async () => {
    const { found } = await account({}, { conciertos: CONCIERTOS });
    const got = await found("concierto");
    expect(got.external).toMatchObject([
      { title: "Concierto de Ánimas", day: iso(0), start: "20:00", calendar: "Conciertos" },
      { title: "Concierto de Navidad", day: iso(9) },
      { title: "Concierto de otoño", day: iso(-30) },
    ]);
    expect(got.missing).toEqual([]);
    expect((await found("sala ejemplo")).external).toMatchObject([
      { title: "Concierto de Ánimas", inTitle: false },
    ]);
    expect((await found("ensayo")).external).toEqual([
      {
        id: `ext:ext-conciertos:ensayo@example.com~${today}`,
        title: "Ensayo abierto",
        calendar: "Conciertos",
        day: iso(0),
        start: "18:00",
        inTitle: true,
      },
    ]);
    expect(await found("concierto", "")).toEqual({ rows: [] });
    expect((await found("nada de esto")).external).toEqual([]);
  });

  it("«Buscar» gives fifteen at most of them, the soonest first", async () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      event(`gira-${i}@example.com`, `Gira ${i}`, timed(40 - i, "2000", "2200")),
    );
    const { found } = await account({}, { gira: feedOf(...many) });
    const got = (await found("gira")).external as { day: string }[];
    expect(got.map((x) => x.day)).toEqual(Array.from({ length: 15 }, (_, i) => iso(i + 1)));
  });

  it("a calendar the server has no copy of yet is said by its name, and the rest shows", async () => {
    const { day, found } = await account({}, { conciertos: CONCIERTOS, lento: null });
    const now = await day();
    expect([titles(now.items), now.missing]).toEqual([
      ["Ensayo abierto", "Concierto de Ánimas"],
      ["Calendario lento"],
    ]);
    const got = await found("animas");
    expect([titles(got.external ?? []), got.missing]).toEqual([
      ["Concierto de Ánimas"],
      ["Calendario lento"],
    ]);
  });

  it("a device's copy says which external calendars it lacks, and nothing with none", async () => {
    const names = async (feeds: Record<string, string | null>) => {
      const { call } = await account({}, feeds);
      return (await call<{ names: Any }>("GET", "/api/data/copy")).names;
    };
    expect((await names({ conciertos: CONCIERTOS })).external).toEqual(["Conciertos"]);
    expect("external" in (await names({}))).toBe(false);
  });
});
