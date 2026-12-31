import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttp, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromLocal, todayIn } from "@boni/calendar";
import { label } from "@boni/entities";
import { setTrust } from "@boni/identity";
import { timeouts } from "@boni/pace";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser, tokenHash } from "./auth.ts";
import { made, ok, ran, SCHEDULE, START, scheduler } from "./automations/run.test-util.ts";
import { settled } from "./automations/runs.ts";
import { calendarDefs } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { LeftNotices } from "./leftNotice.ts";
import { NOTICES_PER_HOUR, ownPush, Push } from "./reminders.ts";
import { loadKey } from "./secret.ts";
import { calendarDef, seed } from "./seed.test-util.ts";
import { decrypt, deviceKeys } from "./webpush.test-util.ts";

/** How long a wait lasts before it fails: as long as this machine's load asks for, never a fixed 5 s (T-11). */
const WAIT = timeouts().testTimeout / 2;

/** Phase 5: the account's reminders for a device that is not running the calendar, and UnifiedPush. */
const PASSWORD = "una contraseña larga de ejemplo";
const TZ = "Europe/Madrid";
const tomorrow = todayIn(TZ) + 1;
const iso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const at = (h: number, m = 0) => fromLocal(tomorrow, h * 60 + m, TZ);

let dir: string;
let db: Db;
let agent: AgentHost;
let store: UserStore;
let push: Push;
let base: string;
let server: ReturnType<typeof makeServer>;
let distributor: HttpServer;
let distributorUrl: string;
let distributorHost: string;
const pushLog: string[] = [];
const posted: { url: string; auth: string; body: string }[] = [];
/** What the distributor took, as bytes and with the headers that say how it is sealed (Boni's notices, task 62). */
const raw: { url: string; body: Buffer; headers: Record<string, string | string[] | undefined> }[] =
  [];
let gone = false;

const lesson = (title: string, start: string) =>
  `---\ntitle: "${title}"\ndate: "${iso(tomorrow)}"\nstartTime: "${start}"\nendTime: "11:00"\nlocation: "Aula 1"\ncompleted:\n---\n`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-server-reminders-"));
  db = openDb(join(dir, "db.sqlite"));
  addUser(db, "elena", PASSWORD);
  agent = new AgentHost({ dataDir: dir, providers: null });
  store = agent.store(1);
  seed(
    store,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        calendar: {
          ...calendarDef("docencia", "Docencia", "agenda/docencia"),
          reminders: { timed: "10m", allDay: "0d@09:00" },
        },
      },
    ],
    {
      [`agenda/docencia/${iso(tomorrow)} Clase de ejemplo.md`]: lesson("Clase de ejemplo", "10:00"),
      // A task of a month ago, never ticked: no reminder is left of it.
      "agenda/docencia/actas.md": `---\ntitle: "Firmar las actas"\ndate: "${iso(tomorrow - 30)}"\ncompleted: false\n---\n`,
    },
  );
  // The UnifiedPush distributor (the ntfy server) as a test double.
  distributor = createHttp((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      chunks.push(c);
    });
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      posted.push({
        url: req.url ?? "",
        auth: req.headers.authorization ?? "",
        body: body.toString(),
      });
      raw.push({ url: req.url ?? "", body, headers: req.headers });
      res.writeHead(gone ? 410 : 200).end();
    });
  });
  await new Promise<void>((r) => distributor.listen(0, "127.0.0.1", () => r()));
  const host = `127.0.0.1:${(distributor.address() as AddressInfo).port}`;
  distributorUrl = `http://${host}/upInventado123?up=1`;
  distributorHost = host;
  push = new Push(db, {
    hosts: [host],
    token: "tk_inventado",
    delayMs: 50,
    log: (l) => pushLog.push(l),
  });
  const feed = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:externo@example.com",
    `DTSTART:${iso(tomorrow).replaceAll("-", "")}T150000Z`,
    `DTEND:${iso(tomorrow).replaceAll("-", "")}T160000Z`,
    "SUMMARY:Reunión externa",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  server = makeServer({
    db,
    key: loadKey(join(dir, "db.sqlite")),
    feeds: new Feeds(async () => feed),
    push,
    agent,
    write: true,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  push.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  distributor.close();
  agent.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function session(user = "elena", device = "Android") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
type Notice = { title: string; body: string; at: number };
const notices = async (token: string, q = "") =>
  (
    (await (await call(token, "GET", `/api/reminders?tz=${TZ}&hours=72${q}`)).json()) as {
      notices: Notice[];
    }
  ).notices;

describe("the account's reminders", () => {
  it("are worded for the device, from the calendar's definition and the external calendars that remind", async () => {
    const t = await session();
    expect(await notices(t)).toEqual([
      expect.objectContaining({
        title: "Clase de ejemplo",
        body: "Mañana, 10:00–11:00 · Aula 1",
        at: at(9, 50),
      }),
    ]);
    expect((await notices(t, "&locale=en&h24=0"))[0]?.body).toBe(
      "Tomorrow, 10\u00a0AM–11\u00a0AM · Aula 1",
    );

    const ext = {
      id: "ext-trabajo",
      name: "Trabajo",
      url: "https://example.com/t.ics",
      color: "#f00",
    };
    await call(t, "PUT", "/api/account/externals", {
      externals: [{ ...ext, reminders: { timed: "1h", allDay: "none" } }],
    });
    const list = await notices(t);
    expect(list.map((n) => n.title)).toEqual(["Clase de ejemplo", "Reunión externa"]);
    expect((await call(t, "GET", "/api/reminders?tz=Nowhere/Nada")).status).toBe(400);
  });
});

describe("the reminders for all the calendars (D-134)", () => {
  const ext = { id: "ext-ocio", name: "Ocio", url: "https://example.com/o.ics", color: "#f00" };
  type Sent = { prefs: Record<string, unknown>; externals: Record<string, unknown>[] };
  const account = async (t: string) =>
    (await (await call(t, "GET", "/api/account")).json()) as Sent;
  const views = async (t: string) =>
    ((await (await call(t, "GET", "/api/snapshot")).json()) as { views: Record<string, unknown>[] })
      .views;
  const said = async (t: string) =>
    (await notices(t)).map((n) => `${n.title} ${(at(10) - n.at) / 60_000}`);
  const kept = () => calendarDefs(store)[0]?.raw.reminders;
  const own = (t: string, reminders: unknown) =>
    call(t, "PUT", "/api/collections/reminders", { collectionId: "docencia", reminders });

  it("each calendar follows them but in what it says for itself, also with the app closed", async () => {
    const t = await session();
    await call(t, "PUT", "/api/account/externals", { externals: [ext] });
    // Never chosen: nobody reminds of anything new.
    expect(await said(t)).toEqual(["Clase de ejemplo 10"]);
    expect(await account(t)).toMatchObject({
      prefs: { timedReminders: "none", allDayReminders: "none" },
      externals: [ext],
    });
    await call(t, "PUT", "/api/account/prefs", { prefs: { h24: true, timedReminders: "30m" } });
    const outside = (at(10) - Date.parse(`${iso(tomorrow)}T14:30:00Z`)) / 60_000;
    expect(await said(t)).toEqual(["Clase de ejemplo 10", `Reunión externa ${outside}`]);
    // Its own taken away, it is as the rest; «none» of its own is not.
    await own(t, {});
    expect(kept()).toBeUndefined();
    expect((await said(t))[0]).toBe("Clase de ejemplo 30");
    await own(t, { timed: "none" });
    expect(await said(t)).toEqual([`Reunión externa ${outside}`]);
  });

  it("an app from before them is given those in force, and sending its list back makes none a calendar's own", async () => {
    const t = await session();
    await call(t, "PUT", "/api/account/prefs", { prefs: { timedReminders: "30m" } });
    await call(t, "PUT", "/api/account/externals", {
      externals: [ext, { ...ext, id: "ext-otro", reminders: { timed: "1h" } }],
    });
    await own(t, {});
    const { externals } = await account(t);
    expect(externals.map((c) => c.reminders)).toEqual([
      { timed: "30m", allDay: "none" },
      { timed: "1h", allDay: "none" },
    ]);
    expect((await views(t))[0]?.reminders).toMatchObject({
      timed: [{ kind: "before", minutes: 30 }],
      follows: ["timed", "allDay"],
    });
    // It changes a name and, of the other, the reminder; its preferences go without the ones it does not know.
    await call(t, "PUT", "/api/account/externals", {
      externals: [
        { ...externals[0], name: "Tiempo libre" },
        { ...externals[1], reminders: { timed: "none", allDay: "none" } },
      ],
    });
    await call(t, "PUT", "/api/account/prefs", { prefs: { h24: false } });
    await call(t, "PUT", "/api/account/prefs", {
      prefs: { ...(await account(t)).prefs, timedReminders: "5m" },
    });
    const now = await account(t);
    expect(now.prefs).toEqual({ h24: false, timedReminders: "5m", allDayReminders: "none" });
    expect(now.externals.map((c) => c.reminders)).toEqual([
      { timed: "5m", allDay: "none" },
      { timed: "none", allDay: "none" },
    ]);
    // Of a calendar of Boni it changes one list and sends both: the other goes on following the rest.
    await own(t, { timed: "1h", allDay: "none" });
    expect(kept()).toEqual({ timed: "1h" });
    await own(t, { timed: "1h", allDay: "0d@09:00" });
    expect(kept()).toEqual({ timed: "1h", allDay: "0d@09:00" });
    // One that knows them says which follow, and may choose for itself what the rest have now.
    await own(t, { timed: "5m", follows: ["allDay"] });
    expect(kept()).toEqual({ timed: "5m" });
    // «Sin avisos» from the older one is none of its own, whatever the rest have after.
    await own(t, { follows: ["timed", "allDay"] });
    await own(t, null);
    expect(kept()).toEqual({ timed: "none" });
  });

  it("what is no reminder changes none, neither a calendar's own nor those for all", async () => {
    const t = await session();
    await call(t, "PUT", "/api/account/prefs", { prefs: { timedReminders: "30m" } });
    const before = kept();
    for (const wrong of [[], "10m", 5, true]) expect((await own(t, wrong)).status).toBe(400);
    expect(kept()).toEqual(before);
    for (const wrong of [5, true, "", "mañana", "0d@09:00", null])
      await call(t, "PUT", "/api/account/prefs", { prefs: { timedReminders: wrong } });
    expect((await account(t)).prefs.timedReminders).toBe("30m");
  });

  it("an external calendar given to an app from before while nobody chose any for all, follows them later", async () => {
    const t = await session();
    await call(t, "PUT", "/api/account/externals", {
      externals: [{ ...ext, reminders: { timed: "10m" } }],
    });
    const [given] = (await account(t)).externals;
    await call(t, "PUT", "/api/account/externals", {
      externals: [{ ...given, reminders: { timed: "5m", allDay: "none" } }],
    });
    await call(t, "PUT", "/api/account/prefs", { prefs: { allDayReminders: "0d@09:00" } });
    expect((await account(t)).externals[0]?.reminders).toEqual({
      timed: "5m",
      allDay: "0d@09:00",
    });
  });

  it("the open apps are told to take their calendars again, with nothing changed in their records", async () => {
    const t = await session();
    const before = (await (await call(t, "GET", "/api/snapshot")).json()) as { version: number };
    await call(t, "PUT", "/api/account/prefs", { prefs: { timedReminders: "15m" } });
    const c = await (await call(t, "GET", `/api/changes?since=${before.version}`)).json();
    expect(c).toMatchObject({ full: true, upserts: [], removes: [] });
    // One that says nothing new of them tells nobody.
    await call(t, "PUT", "/api/account/prefs", { prefs: { h24: true } });
    const { version } = c as { version: number };
    expect(await (await call(t, "GET", `/api/changes?since=${version}`)).json()).not.toHaveProperty(
      "full",
    );
  });
});

describe("UnifiedPush", () => {
  it("only accepts the distributor's addresses, and tells the device when something changes", async () => {
    const t = await session();
    expect(
      (await call(t, "PUT", "/api/push", { endpoint: "https://elsewhere.example.com/up" })).status,
    ).toBe(400);
    expect((await call(t, "PUT", "/api/push", { endpoint: distributorUrl })).status).toBe(200);
    posted.length = 0;
    // A new class, made in Boni (a page, the MCP): the calendar sees it and tells the device.
    const l = label("user", "personal", []);
    store.create(
      "t_docencia",
      {
        f_title: { value: "Otra clase", label: l },
        f_date: { value: iso(tomorrow), label: l },
        f_starttime: { value: "10:30", label: l },
      },
      { actor: "user", device: "boni" },
    );
    await expect.poll(() => posted.length, { timeout: WAIT }).toBeGreaterThan(0);
    expect(posted[0]).toEqual({
      url: "/upInventado123?up=1",
      auth: "Bearer tk_inventado",
      body: "reminders",
    });
    // The distributor forgot the address: the server stops posting there.
    gone = true;
    await call(t, "PUT", "/api/account/prefs", { prefs: { h24: true } });
    await expect
      .poll(() => (db.prepare("SELECT COUNT(*) AS n FROM push").get() as { n: number }).n, {
        timeout: WAIT,
      })
      .toBe(0);
  });
});

describe("D-114 · Boni's app receives its notices by itself", () => {
  it("the server gives it where to listen and a key that only reads; not set up, it says so and the rest goes on", async () => {
    const phone = await session("elena", "pixel-boni-propio");
    expect(await (await call(phone, "GET", "/api/push")).json()).toEqual({ own: null });
    const said: string[] = [];
    const log = (l: string) => void said.push(l);
    const hosts = ["avisos.example.com", "otro.example.com"];
    const own = ownPush(
      hosts,
      { key: " tk_lee ", alerts: "equipo, red ,", writes: "tk_escribe" },
      log,
    );
    expect(own).toEqual({
      server: "https://avisos.example.com",
      key: "tk_lee",
      alerts: ["equipo", "red"],
    });
    expect(ownPush([], { key: "tk_lee" }, log)).toBeNull();
    expect(ownPush(hosts, { key: " " }, log)).toBeNull();
    expect(said).toEqual([]);
    // The key that writes is never given, though it was set here by mistake.
    expect(ownPush(hosts, { key: "tk_escribe", writes: "tk_escribe" }, log)).toBeNull();
    expect(said).toHaveLength(1);
    // Six topics, or one that is none: the rest go on, and it is said.
    expect(ownPush(hosts, { key: "tk_lee", alerts: "a,b,no vale,c,d,e,f" }, log)?.alerts).toEqual([
      ..."abcde",
    ]);
    expect(said).toHaveLength(2);
    const before = push.own;
    push.own = () => own;
    try {
      expect(await (await call(phone, "GET", "/api/push")).json()).toEqual({ own });
      // Nobody without a session, and never the key the server writes with.
      const none = await call("nadie", "GET", "/api/push");
      expect(none.status).toBe(401);
      expect(await none.text()).not.toContain("tk_");
    } finally {
      push.own = before;
    }
  });
});

describe("Boni's notices by UnifiedPush (task 62, A-17)", () => {
  // The distributor knows every address again (the test above made it forget them).
  beforeEach(() => {
    gone = false;
  });
  /** What a device of `keys` reads from what the distributor took for `topic`. */
  const opened = (topic: string, keys: ReturnType<typeof deviceKeys>) =>
    raw
      .filter((r) => r.url.startsWith(`/${topic}`))
      .map((r) => JSON.parse(decrypt(r.body, keys.keys, keys.privateKey).toString()));

  it("a scheduled automation's «Avisar» reaches the phone with Boni closed, sealed for it alone; the calendar's address only hears «reminders»", async () => {
    const phone = deviceKeys();
    const boni = await session("elena", "pixel-boni");
    const calendarApp = await session("elena", "pixel-calendario");
    const url = (topic: string) => `http://${distributorHost}/${topic}?up=1`;
    // Boni's app gives its keys with its address; without them, or with keys no device makes, it is refused.
    expect(
      (await call(boni, "PUT", "/api/push", { endpoint: url("upBoni1"), for: "notices" })).status,
    ).toBe(400);
    expect(
      (
        await call(boni, "PUT", "/api/push", {
          endpoint: url("upBoni1"),
          for: "notices",
          keys: { p256dh: "corta", auth: phone.keys.auth },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(boni, "PUT", "/api/push", {
          endpoint: url("upBoni1"),
          for: "notices",
          keys: phone.keys,
        })
      ).status,
    ).toBe(200);
    expect((await call(calendarApp, "PUT", "/api/push", { endpoint: url("upCal1") })).status).toBe(
      200,
    );
    raw.length = 0;

    // The 08:00 summary, an automation: «Avisar», started at its hour.
    const a = made(store, [
      SCHEDULE([{ key: "r_dia", every: "day", at: "08:00" }]),
      ["Avisar", "notify", { text: "Hoy: Dentista" }],
    ]);
    ok(a.publish());
    await scheduler(store, TZ).at(Date.UTC(2026, 10, 18, 7, 0, 30));
    await expect.poll(() => raw.filter((r) => r.url.startsWith("/upBoni1")).length).toBe(1);
    const [notice] = opened("upBoni1", phone);
    expect(notice).toMatchObject({ kind: "notice", text: "Hoy: Dentista" });
    expect(typeof notice.id).toBe("string");
    const sent = raw.find((r) => r.url.startsWith("/upBoni1"));
    expect(sent?.headers).toMatchObject({
      authorization: "Bearer tk_inventado",
      "content-encoding": "aes128gcm",
      urgency: "high",
    });
    // The distributor holds bytes: not a word of the notice in the clear.
    expect(sent?.body.includes(Buffer.from("Dentista"))).toBe(false);
    expect(pushLog.at(-1)).toBe("push 1: notice sent to 1 of 1 devices");
    // Boni Calendar's address hears nothing of it.
    expect(raw.some((r) => r.url.startsWith("/upCal1"))).toBe(false);

    // A change of the calendar tells Boni Calendar, and never Boni's app.
    raw.length = 0;
    await call(calendarApp, "PUT", "/api/account/prefs", { prefs: { h24: false } });
    await expect.poll(() => raw.filter((r) => r.url.startsWith("/upCal1")).length).toBe(1);
    expect(raw.find((r) => r.url.startsWith("/upCal1"))?.body.toString()).toBe("reminders");
    await new Promise((r) => setTimeout(r, 120));
    expect(raw.some((r) => r.url.startsWith("/upBoni1"))).toBe(false);
  });

  it("AU-247 · a «Preguntar»'s notice carries the run it opens and its buttons, only for a device its step lets answer; one answered on the notice goes on, and a second touch finds it gone (task 148)", async () => {
    const phone = deviceKeys();
    const tablet = deviceKeys();
    const url = (topic: string) => `http://${distributorHost}/${topic}?up=1`;
    const mine = await session("elena", "pixel-pregunta");
    const kitchen = await session("elena", "tableta-cocina");
    const shared = db.prepare("SELECT id FROM devices WHERE name = 'tableta-cocina'").get();
    setTrust(db, (shared as { id: string }).id, "shared", { admin: true });
    for (const [token, topic, keys] of [
      [mine, "upPregunta", phone.keys],
      [kitchen, "upCocina", tablet.keys],
    ] as const)
      await call(token, "PUT", "/api/push", { endpoint: url(topic), for: "notices", keys });
    raw.length = 0;
    const asks = (more: Record<string, unknown>) => {
      const a = made(store, [START, ["Preguntar", "ask", { question: "¿Sigo?", ...more }]]);
      ok(a.publish());
      return a;
    };
    const a = asks({ answer: "one", options: ["Casa", "Trabajo"] });
    const w = await ran(store, a.id, a.step("Inicio"), {});
    expect(w.state).toBe("waiting");
    await expect.poll(() => raw.filter((r) => r.url.startsWith("/upCocina")).length).toBe(1);
    const about = { automation: a.id, run: w.id };
    const ask = { step: a.step("Preguntar"), i: 0, options: ["Casa", "Trabajo"] };
    const [notice] = opened("upPregunta", phone);
    expect(notice).toMatchObject({ kind: "notice", text: "¿Sigo?", about, ask });
    expect(opened("upCocina", tablet)[0]).toMatchObject({ about, ask });
    // What the phone's button sends (NoticesTest.kt, `aButtonAnswersItsQuestion`), by the session's own route.
    const path = `/api/agent/automations/${a.id}/runs/${w.id}/answer`;
    const body = { step: notice.ask.step, i: notice.ask.i, answer: { choice: 1 } };
    const first = await call(mine, "POST", path, body);
    expect([first.status, await first.json()]).toEqual([200, { run: w.id }]);
    await settled(store);
    expect(store.journal.automationRun(w.id)?.state).toBe("done");
    const second = await call(mine, "POST", path, body);
    expect([second.status, await second.json()]).toEqual([200, { gone: true }]);

    // «Solo desde un dispositivo personal»: the shared one gets the notice, which opens the run, and no buttons.
    raw.length = 0;
    const p = asks({ answer: "yesNo", personal: true });
    const v = await ran(store, p.id, p.step("Inicio"), {});
    await expect.poll(() => raw.filter((r) => r.url.startsWith("/upCocina")).length).toBe(1);
    const at = { automation: p.id, run: v.id };
    const buttons = opened("upPregunta", phone)[0];
    expect(buttons).toMatchObject({ about: at, ask: { step: p.step("Preguntar"), i: 0 } });
    expect(Object.keys(buttons.ask).sort()).toEqual(["from", "i", "step"]);
    const without = opened("upCocina", tablet)[0];
    expect(without).toMatchObject({ text: "¿Sigo?", about: at });
    expect(without.ask).toBeUndefined();
    const refused = await call(
      kitchen,
      "POST",
      `/api/agent/automations/${p.id}/runs/${v.id}/answer`,
      {
        step: p.step("Preguntar"),
        i: 0,
        answer: { yes: true },
      },
    );
    expect([refused.status, await refused.json()]).toEqual([
      403,
      { error: "personal-device-only" },
    ]);
    // Its automation deleted, the phone reads this answer as a closed question (NoticesTest.kt).
    expect((await call(mine, "DELETE", `/api/agent/automations/${p.id}`)).status).toBe(200);
    const left = { step: p.step("Preguntar"), i: 0, answer: { yes: true } };
    const none = await call(
      mine,
      "POST",
      `/api/agent/automations/${p.id}/runs/${v.id}/answer`,
      left,
    );
    expect([none.status, await none.json()]).toEqual([404, { error: "not-found" }]);
  });

  it("only to the account's own devices, cut as `notify` cuts it, and at most ten an hour", async () => {
    addUser(db, "ana", PASSWORD);
    const mine = deviceKeys();
    const hers = deviceKeys();
    const url = (topic: string) => `http://${distributorHost}/${topic}?up=1`;
    await call(await session("elena", "pixel-boni-2"), "PUT", "/api/push", {
      endpoint: url("upJuan2"),
      for: "notices",
      keys: mine.keys,
    });
    await call(await session("ana", "movil-de-ana"), "PUT", "/api/push", {
      endpoint: url("upAna1"),
      for: "notices",
      keys: hers.keys,
    });
    raw.length = 0;
    const long = `Resumen: ${"x".repeat(600)}`;
    const p = new Push(db, { hosts: [distributorHost], token: "tk_inventado", log: () => {} });
    expect(await p.notice(1, long)).toBeGreaterThanOrEqual(1);
    const [notice] = opened("upJuan2", mine);
    expect(notice.text).toBe(long.slice(0, 500));
    expect(raw.some((r) => r.url.startsWith("/upAna1"))).toBe(false);
    // Past the cap, nothing more goes out within the hour (a flow that notifies in a loop).
    for (let i = 1; i < NOTICES_PER_HOUR; i++) await p.notice(1, `aviso ${i}`);
    const before = raw.length;
    expect(await p.notice(1, "uno de más")).toBe(0);
    expect(raw.length).toBe(before);
    p.close();
  });

  it("what was left undone goes to one device of the account, once a day: the phone last used, else another, else the computer; none with its session closed (task 331)", async () => {
    db.prepare("DELETE FROM push").run();
    const [pixel, tablet] = [deviceKeys(), deviceKeys()];
    const mine = await session("elena", "pixel-tareas");
    const other = await session("elena", "tableta-tareas");
    const address = (token: string, topic: string, keys: typeof pixel) =>
      call(token, "PUT", "/api/push", {
        endpoint: `http://${distributorHost}/${topic}?up=1`,
        for: "notices",
        keys: keys.keys,
      });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 });
    try {
      await address(other, "upTableta", tablet);
      vi.setSystemTime(Date.now() + 1000);
      await address(mine, "upPixel", pixel);
    } finally {
      vi.useRealTimers();
    }
    // Its setting, by the app's route.
    expect((await call("nadie", "GET", "/api/data/left-notice")).status).toBe(401);
    expect(await (await call(mine, "GET", "/api/data/left-notice")).json()).toMatchObject({
      on: false,
      at: "09:00",
      zone: TZ,
    });
    expect((await call(mine, "PUT", "/api/data/left-notice", { at: "nueve" })).status).toBe(400);
    const set = await call(mine, "PUT", "/api/data/left-notice", { on: true });
    expect([set.status, await set.json()]).toEqual([200, expect.objectContaining({ on: true })]);

    // The list is the one «Hoy» gives, asked of the account's calendar.
    let now = fromLocal(tomorrow + 1, 9 * 60, TZ);
    const today = await (await call(mine, "GET", `/api/data/today?tz=${TZ}`)).json();
    expect((today as { left: unknown }).left).toEqual(await agent.leftUndone?.(1));
    const notices = new LeftNotices({
      host: agent,
      accounts: () => [1],
      tz: TZ,
      now: () => now,
    });
    const heard: unknown[] = [];
    const leave = agent.subscribe(1, (event, data) => heard.push([event, data]));
    raw.length = 0;
    const text = "Quedó 1 tarea sin hacer: «Firmar las actas».";
    await notices.tick();
    await notices.tick();
    expect(opened("upPixel", pixel)).toEqual([expect.objectContaining({ text, opens: "today" })]);
    expect([opened("upTableta", tablet).length, heard.length]).toEqual([0, 0]);
    // Off all day, that phone does not show it the next morning; sent twice, it is one.
    expect(raw[0]?.headers.ttl).toBe(String((fromLocal(tomorrow + 2, 0, TZ) - now) / 1000));
    expect(opened("upPixel", pixel)[0]).toMatchObject({ id: `left-${iso(tomorrow + 1)}` });

    // The next day that phone's session is closed: the tablet hears it.
    now += 86_400_000;
    await call(mine, "POST", "/api/logout");
    await notices.tick();
    expect([opened("upPixel", pixel).length, opened("upTableta", tablet).length]).toEqual([1, 1]);
    // Boni's app was removed from the tablet, the last one: that same day, the computer, connected.
    now += 86_400_000;
    gone = true;
    await notices.tick();
    gone = false;
    await notices.tick();
    expect(raw).toHaveLength(3);
    expect(heard).toEqual([["notify", { text, integrity: "own", opens: "today" }]]);
    // With nobody in, nothing is said, and it is still to be told when somebody is.
    leave();
    now += 86_400_000;
    await notices.tick();
    expect(raw).toHaveLength(3);
    // A stream whose session ended a moment ago hears nothing (streams.ts): the next one does.
    const back: unknown[] = [];
    const heardBy = [
      agent.subscribe(1, (_, data) => back.push(data)),
      agent.subscribe(1, () => false),
    ];
    await notices.tick();
    for (const l of heardBy) l();
    expect(back).toHaveLength(1);
  });

  it("those the hourly cap left out are counted in one notice as soon as the hour lets it (task 253)", async () => {
    const mine = deviceKeys();
    await call(await session("elena", "pixel-boni-3"), "PUT", "/api/push", {
      endpoint: `http://${distributorHost}/upCuenta?up=1`,
      for: "notices",
      keys: mine.keys,
    });
    let now = 1_800_000_000_000;
    const opts = { hosts: [distributorHost], log: () => {}, now: () => now };
    const p = new Push(db, opts);
    raw.length = 0;
    await p.notice(1, "aviso 0");
    // The rest almost an hour after: the first leaves its place in 50 ms.
    now += 3_600_000 - 50;
    for (let i = 1; i < NOTICES_PER_HOUR; i++) await p.notice(1, `aviso ${i}`);
    for (const text of ["uno", "dos", "tres"]) expect(await p.notice(1, text)).toBe(0);
    // One that is sent again by whoever sends it is not lost.
    expect(await p.notice(1, "se repite", { again: true })).toBe(0);
    now += 50;
    await vi.waitFor(() => expect(opened("upCuenta", mine)).toHaveLength(NOTICES_PER_HOUR + 1));
    expect(opened("upCuenta", mine).at(-1)?.text).toBe(
      "3 avisos más no llegaron al móvil: hubo demasiados en una hora.",
    );
    p.close();
  });

  describe("a distributor that refuses Boni (task 352)", () => {
    /** One that answers these statuses in order, then 200; `waits`, before each new try. */
    async function refusing(statuses: number[], waits = [1, 1, 1]) {
      const got: string[] = [];
      const srv = createHttp((req, res) => {
        got.push(req.url ?? "");
        const status = statuses.shift() ?? 200;
        // 0: it hangs up without an answer.
        if (!status) return void req.socket.destroy();
        req.resume().on("end", () => res.writeHead(status).end());
      });
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
      const host = `127.0.0.1:${(srv.address() as AddressInfo).port}`;
      db.prepare("DELETE FROM push").run();
      const p = new Push(db, {
        hosts: [host],
        token: "tk_inventado",
        log: () => {},
        refusedWaits: waits,
      });
      const codes: (string | null)[] = [];
      p.onPost = (_a, code) => codes.push(code);
      const token = tokenHash(await session("elena", "pixel-rechazado"));
      p.register(token, 1, `http://${host}/upRechazo`, deviceKeys().keys);
      const close = () => {
        p.close();
        srv.close();
      };
      return { p, got, codes, token, close };
    }

    it("refused twice and then taken: the notice arrives once, and each try is said to health", async () => {
      const t = await refusing([401, 403]);
      expect(await t.p.notice(1, "Un aviso de ejemplo")).toBe(1);
      expect([t.got.length, t.codes]).toEqual([3, ["push-refused", "push-refused", null]]);
      t.close();
    });

    it("refused, then no answer, then taken: it is the same trouble, and the notice is not lost", async () => {
      const t = await refusing([401, 0]);
      expect(await t.p.notice(1, "Un aviso de ejemplo")).toBe(1);
      expect(t.codes).toEqual(["push-refused", "network", null]);
      t.close();
    });

    it("any other failure is not tried again: ntfy may have passed it on before failing", async () => {
      const t = await refusing([500]);
      expect(await t.p.notice(1, "Un aviso de ejemplo")).toBe(0);
      expect([t.got.length, t.codes]).toEqual([1, ["push-failed"]]);
      t.close();
    });

    it("a key that is really bad: few tries, and once each time after that, until one is taken", async () => {
      const t = await refusing(Array(5).fill(401));
      expect(await t.p.notice(1, "uno")).toBe(0);
      expect(t.got).toHaveLength(4);
      expect(await t.p.notice(1, "dos")).toBe(0);
      expect(t.got).toHaveLength(5);
      await t.p.probe(1);
      expect(t.codes.at(-1)).toBeNull();
      expect(await t.p.notice(1, "tres")).toBe(1);
      t.close();
    });

    it("several at once: one tries again and the rest wait for it, so ntfy does not ban Boni; all arrive once", async () => {
      const t = await refusing(Array(6).fill(401));
      const all = ["uno", "dos", "tres", "cuatro", "cinco"].map((x) => t.p.notice(1, x));
      expect(await Promise.all(all)).toEqual([1, 1, 1, 1, 1]);
      // Five refused, one more try refused, and then each of the five taken.
      expect(t.got).toHaveLength(11);
      t.close();
    });

    it("the one that tries again goes away: another takes its place, and the rest are not lost", async () => {
      const t = await refusing([401, 401, 401, 500, 401]);
      const all = ["uno", "dos", "tres"].map((x) => t.p.notice(1, x));
      expect((await Promise.all(all)).sort()).toEqual([0, 1, 1]);
      t.close();
    });

    it("one that its sender sends again is tried once: it would arrive after what is said later", async () => {
      const t = await refusing([401]);
      expect(await t.p.notice(1, "Un aviso de ejemplo", { again: true })).toBe(0);
      expect(t.got).toHaveLength(1);
      t.close();
    });

    it("a device that signs out while its notice waits is not sent it; nor is anything once the server stops", async () => {
      const t = await refusing([401]);
      t.p.onPost = () => t.p.unregister(t.token);
      expect(await t.p.notice(1, "Un aviso de ejemplo")).toBe(0);
      expect(t.got).toHaveLength(1);
      t.close();
      const u = await refusing([401], [60_000]);
      const cut = u.p.notice(1, "Un aviso de ejemplo");
      await vi.waitFor(() => expect(u.codes).toHaveLength(1));
      u.close();
      expect(await cut).toBe(0);
    });
  });
});
