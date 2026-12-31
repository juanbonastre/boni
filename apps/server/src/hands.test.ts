/**
 * Whether a write was his (hands.ts, D-180), over HTTP and a real calendar: an event that a shared device, a mail's
 * automation or an assistant puts there begins no situation as his would, and a page starts none by itself. Invented data.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import type { CalEvent } from "@boni/calendar";
import { label } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { type OpMeta, openUserStore } from "@boni/store";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { AUTO_AREA } from "./autoAccept.ts";
import { lookAtChanges } from "./automations/changes.ts";
import { startEvent } from "./automations/pageEvents.ts";
import { made, ok, type StepSpec } from "./automations/run.test-util.ts";
import { runsOf, settled } from "./automations/runs.ts";
import { StoreCalendar, saveCalendarDefs } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { othersWrote } from "./hands.ts";
import { happening } from "./happening.ts";
import { type App, makeApp, serve } from "./http.ts";
import { createPage } from "./pages.ts";
import { applyRoles, rolesToSet } from "./roles.ts";
import { calendarDef, seed } from "./seed.test-util.ts";
import { addSituation, SITUATIONS, situationsView } from "./situations.ts";

/** Friday 1 January 2027, noon in Madrid. */
const NOW = Date.UTC(2027, 0, 1, 11);
const ZONE = "Europe/Madrid";
const PHONE = { id: "d_movil", name: "Móvil de ejemplo" };
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let http: Server;
let base: string;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-hands-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", "una contraseña larga de ejemplo");
  const planner = fakePlanner([]);
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    now: () => NOW,
    tz: ZONE,
  });
  seed(
    host.store(1),
    [
      {
        key: "agenda",
        name: "Agenda",
        folder: "agenda/",
        calendar: calendarDef("agenda", "Agenda", "agenda"),
      },
    ],
    {
      "agenda/a.md":
        '---\ntitle: "Tutoría inventada"\ndate: "2027-01-04"\nstartTime: "12:00"\nendTime: "14:00"\nsala: "Aula 1"\n---\n',
    },
  );
  applyRoles(host.store(1), rolesToSet(host.store(1)).found, "prueba");
  const feeds = new Feeds(async () => "");
  app = makeApp({ db, key: randomBytes(32), feeds, agent: host, write: true, now: () => NOW });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const as of ["portatil", "tele"])
    tokens[as] = issueSession(db, "elena", as, { listener: "tailnet" })?.token as string;
  db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele'").run();
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  SITUATIONS.on = true;
});
afterEach(() => {
  SITUATIONS.on = false;
});

async function call(method: string, path: string, as: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: await r.json() };
}
interface Snap {
  version: number;
  views: { id: string }[];
  rows: { id: string; values: Record<string, unknown> }[];
}
const snapshot = async (as: string) => (await call("GET", "/api/snapshot", as)).body as Snap;
/** A situation begun by a published automation with this trigger. */
function begunBy(name: string, trigger: StepSpec) {
  const store = host.store(1);
  const { id } = addSituation(store, PHONE, { name }) as { id: string };
  const a = made(store, [trigger, ["Situación", "situationSet", { situation: id }]], {
    at: Date.now() - 1000,
  });
  ok(a.publish());
  const on = () =>
    situationsView(store, {
      me: PHONE,
      now: Date.now(),
      signedIn: () => true,
      starts: () => [],
    }).situations.find((x) => x.id === id)?.on;
  return { store, a, on, runs: () => ok(runsOf(store, a.id, {})).runs.map((x) => x.state) };
}

it("D-180 · an event that a shared device writes begins no situation; the same from a personal one does", async () => {
  const w = begunBy("En la tele", ["Cambia", "change", { collection: "agenda", on: ["created"] }]);
  let t = Date.now();
  const look = async () => {
    for (let i = 0; i < 40; i++) {
      t += 1000;
      await Promise.all(lookAtChanges(w.store, { now: t, zone: ZONE }));
      await settled(w.store);
    }
  };
  await look();
  for (const [as, on, runs] of [
    ["tele", false, ["failed"]],
    ["portatil", true, ["done", "failed"]],
  ] as const) {
    const has = await snapshot(as);
    const like = has.rows.find((r) => r.values.title === "Tutoría inventada");
    const row = { ...structuredClone(like), id: `tmp_${as}` } as Snap["rows"][number];
    row.values.title = `De ${as}`;
    const changes = [{ op: "upsert", row }];
    const sent = await call("POST", "/api/apply", as, { base: has.version, by: as, changes });
    expect(sent.status).toBe(200);
    await look();
    expect([w.on(), w.runs()]).toEqual([on, runs]);
  }
});

it("D-180 · an event of his own calendar is others' when a mail, an assistant, a shared device or Boni alone put it there; what he accepted is his", async () => {
  const store = host.store(1);
  const calendar = (await snapshot("portatil")).views[0]?.id ?? "";
  const type = Object.values(store.schema().types).find((t) => t.key === "agenda");
  const field = (k: string) => type?.fields.find((x) => x.key === k)?.id ?? k;
  const MAIL = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);
  const HIS = label("user", "personal", []);
  const like = store
    .list(type?.id ?? "")
    .find((e) => e.entity.values[field("title")] === "Tutoría inventada")?.entity.values;
  const put = (title: string, from: typeof MAIL, meta: OpMeta) =>
    store.create(
      type?.id ?? "",
      Object.fromEntries(
        Object.entries({ ...like, [field("title")]: title }).map(([k, value]) => [
          k,
          { value, label: from },
        ]),
      ) as Parameters<typeof store.create>[1],
      meta,
    ).entity.id;
  const accepted = (run: string) => {
    store.journal.startRun({ id: run, turn: null, origin: "accepted", device: null, started: NOW });
    return { actor: "agent" as const, run };
  };
  store.journal.addDecision({
    id: "d_sola",
    run: "acc_sola",
    area: AUTO_AREA,
    cost: "A",
    p: 1,
    outcome: "do",
    detail: { run: "acc_sola" },
    at: NOW,
  } as Parameters<typeof store.journal.addDecision>[0]);
  const auto = { actor: "agent" as const, by: "automation:a_ejemplo" };
  const cases: [string, typeof MAIL, OpMeta, boolean][] = [
    ["Correo", MAIL, auto, true],
    ["Cálculo", HIS, auto, false],
    ["Asistente", HIS, { actor: "agent", by: "mcp:d_ayudante", device: "d_ayudante" }, true],
    ["Compartido", HIS, { actor: "user", device: "tele" }, true],
    ["Mano", HIS, { actor: "user", device: "portatil" }, false],
    ["Aceptado", MAIL, accepted("acc_suya"), false],
    ["Solo", MAIL, accepted("acc_sola"), true],
    ["Cambiado", HIS, { actor: "user", device: "portatil" }, true],
    ["Anotado", HIS, { actor: "user", device: "portatil" }, false],
  ];
  const ids = new Map(cases.map(([title, from, meta]) => [title, put(title, from, meta)]));
  // A mail moved the hour of one of his; what it wrote beside it, in a column that no sign looks at, changes nothing.
  for (const [title, column, value] of [
    ["Cambiado", "starttime", "11:00"],
    ["Anotado", "sala", "Aula 2"],
  ] as const)
    store.update(ids.get(title) ?? "", { [field(column)]: { value, label: MAIL } }, auto);
  const signs = cases.map(([title]) => ({
    id: title,
    kind: "event" as const,
    calendars: [calendar],
    lasts: "both" as const,
    title: title.toLowerCase(),
  }));
  const day = Date.UTC(2027, 0, 3, 23);
  const got = await host.happening?.(1, signs, day, day + 24 * 3_600_000);
  for (const [title, , , others] of cases)
    expect(got?.get(title), title).toMatchObject([{ outside: others }]);
});

it("D-180 · one that the server adds to a series, one put in that calendar, brought back or not done any more: as whoever did it", async () => {
  // Two calendars by the value of a field, in a collection of its own.
  const store = openUserStore(join(dir, "partida.db"), { now: () => NOW });
  const def = calendarDef("clases", "Clases", "clases");
  const event = (title: string, more: string) =>
    `---\ntitle: "${title}"\ndate: "2027-01-04"\nstartTime: "10:00"\nendTime: "11:00"\narea: "aula"\n${more}---\n`;
  seed(
    store,
    [{ key: "clases", name: "Clases", folder: "clases/", fields: { area: "text" }, calendar: def }],
    {
      "clases/a.md": event("Pasada", "completed: false\n"),
      "clases/b.md": event("Vuelta", "completed: false\n"),
      "clases/c.md": event("Deshecha", "completed: true\n"),
      "clases/d.md": event("Quieta", "completed: false\n"),
    },
  );
  const field = (k: string) => {
    const f = store.schema().types.t_clases?.fields.find((x) => x.key === k);
    if (!f) throw new Error(k);
    return f.id;
  };
  const make = { event: "t_clases", task: "t_clases" };
  saveCalendarDefs(
    store,
    ["aula", "casa"].map((value) => ({
      type: "t_clases",
      raw: { ...def, id: value, name: value, folder: `clases/${value}` },
      where: { field: field("area"), value },
      make,
    })),
  );
  const cal = new StoreCalendar(store, { write: true, pollMs: 60_000 });
  const ASSISTANT: OpMeta = { actor: "agent", by: "mcp:d_ayudante", device: "d_ayudante" };
  const HAND: OpMeta = { actor: "user", device: "portatil" };
  const HIS = label("user", "personal", []);
  const id = (title: string) =>
    store.list("t_clases").find((e) => e.entity.values[field("title")] === title)?.entity.id ?? "";
  const write = (of: string, k: string, value: string | boolean, meta: OpMeta) =>
    store.update(of, { [field(k)]: { value, label: HIS } }, meta);
  const series = (title: string, meta: OpMeta) =>
    store.create(
      "t_clases",
      Object.fromEntries(
        Object.entries({
          title,
          date: "2027-01-04",
          starttime: "10:00",
          endtime: "11:00",
          area: "aula",
          series: `s-${title}`,
          "series-rule": "FREQ=DAILY",
        }).map(([k, value]) => [field(k), { value, label: HIS }]),
      ),
      meta,
    );
  series("Ajena", ASSISTANT);
  series("Suya", HAND);
  series("Movida", HAND);
  expect(await cal.topUpSeries()).toBeGreaterThan(100);
  // An assistant gives other hours to one of his: that one alone is not his any more, nor those copied of it since.
  const moved = store
    .list("t_clases")
    .find(
      (e) =>
        e.entity.values[field("title")] === "Movida" &&
        e.entity.values[field("date")] === "2027-01-05",
    );
  write(moved?.entity.id ?? "", "starttime", "10:30", ASSISTANT);
  write(id("Pasada"), "area", "casa", ASSISTANT);
  write(id("Pasada"), "area", "aula", ASSISTANT);
  const back = id("Vuelta");
  store.remove(back, ASSISTANT);
  store.restore(back, ASSISTANT);
  write(id("Deshecha"), "completed", false, ASSISTANT);
  const outside = async (title: string, day: number) => {
    const from = Date.UTC(2027, 0, day - 1, 23);
    const source = {
      calendar: cal,
      external: [],
      merged: (own: CalEvent[]) => ({ events: own, missing: [] }),
      shared: new Set<string>(),
      others: (e: string, c: readonly string[]) => othersWrote(store, e, cal.decides(e, c)),
      tz: ZONE,
    };
    const sign = { id: "g", kind: "event" as const, calendars: ["aula"], lasts: "both" as const };
    const got = await happening(source, [{ ...sign, title }], from, from + 24 * 3_600_000 - 1);
    return got.get("g")?.map((x) => x.outside);
  };
  const cases: [string, number, boolean][] = [
    ["ajena", 4, true],
    ["ajena", 6, true],
    ["suya", 4, false],
    ["suya", 6, false],
    ["movida", 5, true],
    ["movida", 6, false],
    ["pasada", 4, true],
    ["vuelta", 4, true],
    ["deshecha", 4, true],
    ["quieta", 4, false],
  ];
  for (const [title, day, others] of cases)
    expect(await outside(title, day), `${title} ${day}`).toEqual([others]);
  cal.close();
  store.close();
});

it("D-180 · a page that would begin one as it opens asks for his word, as for any that writes", async () => {
  const w = begunBy("Concentrado", ["Inicio", "manual", { fields: [], startFrom: ["page"] }]);
  const open = async (acts: boolean) => {
    const page = createPage(
      w.store,
      {
        title: "Ejemplo",
        spec: {
          version: 1,
          onOpen: { flow: w.a.id, ...(acts ? { acts: true } : {}) },
          blocks: [],
        },
      },
      "portatil",
    );
    const hand = { device: "portatil", trust: "personal" as const, now: Date.now(), zone: ZONE };
    const r = await startEvent(w.store, { page: page.id, event: "open" }, hand);
    await settled(w.store);
    return r;
  };
  expect(await open(false)).toMatchObject({
    status: 409,
    body: { error: "needs-word", does: ["writes"] },
  });
  expect(w.on()).toBe(false);
  await open(true);
  expect(w.on()).toBe(true);
});
