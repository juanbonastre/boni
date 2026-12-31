import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { todayIn } from "@boni/calendar";
import { timeouts } from "@boni/pace";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser, sessionUser } from "./auth.ts";
import { addCalendar, calendarDefs, removeCalendar } from "./calendarStore.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { Push } from "./reminders.ts";
import { ROUTES } from "./routes.ts";
import { seed } from "./seed.test-util.ts";
import { deviceKeys } from "./webpush.test-util.ts";

/** How long a wait lasts before it fails: as long as this machine's load asks for, never a fixed 5 s (T-11). */
const WAIT = timeouts().testTimeout / 2;

/**
 * An account that keeps no calendar in Boni (task 338): what is the account's own answers it as any other's (its
 * session ends when it signs out, its phones get their notices, it has external calendars, it adds its first one), and
 * only what is a calendar's says there is none.
 */
const SIGN_IN = "una contraseña larga de ejemplo";
const TZ = "Europe/Madrid";
const iso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const tomorrow = iso(todayIn(TZ) + 1);
let dir: string;
let db: Db;
let host: AgentHost;
let push: Push;
let app: App;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-no-calendar-"));
  db = openDb(":memory:");
  addUser(db, "elena", SIGN_IN);
  host = new AgentHost({ dataDir: dir, providers: null });
  seed(
    host.store(1),
    [{ key: "viajes", name: "Viajes", folder: "viajes/", fields: { salida: "date" } }],
    { "viajes/lisboa.md": `---\nsalida: ${tomorrow}\n---\n\n# Lisboa\n` },
  );
  host
    .store(1)
    .applySchema(
      { op: "set_roles", type: "t_viajes", roles: { date: "f_salida" } },
      { actor: "import" },
    );
  const feed = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:externo@example.com",
    `DTSTART:${tomorrow.replaceAll("-", "")}T150000Z`,
    `DTEND:${tomorrow.replaceAll("-", "")}T160000Z`,
    "SUMMARY:Reunión externa",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  push = new Push(db, { hosts: ["ntfy.example.com"], log: () => {} });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => feed),
    push,
    agent: host,
    write: true,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  push.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function signedIn(device: string) {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: SIGN_IN, device }),
  });
  const { token } = (await r.json()) as { token: string };
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // The stream lasts: that it opened is its answer.
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      await res.body?.cancel();
      return { status: res.status, body: {} };
    }
    // biome-ignore lint/suspicious/noExplicitAny: each route's answer
    return { status: res.status, body: (await res.json()) as any };
  };
  return { token, call };
}
/** What is a calendar's: with none there is nothing it could answer. A new route of the account's own is not here. */
const OF_A_CALENDAR = [
  "GET /api/snapshot",
  "GET /api/changes",
  "POST /api/apply",
  "PUT /api/collections/reminders",
  "POST /api/collections/remove",
  "POST /api/collections/split",
  "POST /api/collections/color",
  "POST /api/collections/definition",
  "POST /api/collections/link-column",
  "POST /api/collections/done",
  "POST /api/collections/zone-column",
];

describe("an account with no calendar (task 338)", () => {
  it("is refused only what is a calendar's, in every route of Boni Calendar", async () => {
    const { call } = await signedIn("navegador");
    const refused: string[] = [];
    // The one that ends the session last.
    const all = Object.keys(ROUTES).filter(
      (r) => ROUTES[r] === "public" && !/log(in|out)$/.test(r),
    );
    for (const route of [...all, "POST /api/logout"]) {
      const [method = "", path = ""] = route.split(" ");
      const r = await call(method, path, method === "GET" ? undefined : {});
      if (r.body.error === "no-calendar") refused.push(route);
      else expect([200, 400, 404], route).toContain(r.status);
    }
    expect(refused.sort()).toEqual([...OF_A_CALENDAR].sort());
  });

  it("A-61 · signing out ends its session on the server, and its phone's address goes with it", async () => {
    const { token, call } = await signedIn("pixel de ejemplo");
    const keys = deviceKeys().keys;
    const endpoint = "https://ntfy.example.com/upInventado?up=1";
    // Boni's app on the phone: without this its notices never came.
    expect((await call("PUT", "/api/push", { endpoint, for: "notices", keys })).status).toBe(200);
    const addresses = () => db.prepare("SELECT endpoint FROM push").all();
    expect(addresses()).toHaveLength(1);
    expect(await call("GET", "/api/me")).toEqual({
      status: 200,
      body: { user: { name: "elena" }, write: true },
    });
    expect((await call("POST", "/api/logout", {})).status).toBe(200);
    expect(sessionUser(db, token)).toBeNull();
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect(addresses()).toEqual([]);
  });

  it("D-167 · «Hoy» has its tasks all the same, and one left undone is ticked", async () => {
    const store = host.store(1);
    const [today, yesterday] = [iso(todayIn(TZ)), iso(todayIn(TZ) - 1)];
    const notes = Object.fromEntries(
      [today, yesterday].map((d) => [`recados/${d}.md`, `---\ncuando: ${d}\nhecho: false\n---\n`]),
    );
    const fields = { cuando: "date", hecho: "checkbox" } as const;
    seed(store, [{ key: "recados", name: "Recados", folder: "recados/", fields }], notes);
    const roles = { date: "f_cuando", done: "f_hecho" };
    store.applySchema({ op: "set_roles", type: "t_recados", roles }, { actor: "import" });
    const { call } = await signedIn("navegador");
    const path = `/api/data/today?tz=${TZ}`;
    const said = (await call("GET", path)).body;
    expect(said).toMatchObject({
      day: today,
      items: [{ title: today, collection: "Recados" }],
      left: { items: [{ title: yesterday }], total: 1 },
    });
    const { id, day, time } = said.left.items[0];
    const done = await call("POST", path, { id, day, time, to: "done" });
    expect(done).toEqual({ status: 200, body: { undo: [expect.any(Number)] } });
    expect((await call("GET", path)).body.left.total).toBe(0);
    expect((await call("GET", "/api/snapshot")).body).toEqual({ error: "no-calendar" });
    // Its day and its box taken away, it is there no more, nor among what could be a calendar.
    const none = { date: null, done: null };
    store.applySchema({ op: "set_roles", type: "t_recados", roles: none }, { actor: "import" });
    expect((await call("GET", path)).body).toMatchObject({ day: today, items: [], total: 0 });
  });

  it("has its external calendars, downloaded and reminded of", async () => {
    const { call } = await signedIn("navegador");
    const ext = {
      id: "ext-trabajo",
      name: "Trabajo",
      url: "https://example.com/t.ics",
      color: "#f00",
      reminders: { timed: "1h", allDay: "none" },
    };
    expect((await call("PUT", "/api/account/externals", { externals: [ext] })).status).toBe(200);
    expect((await call("GET", "/api/account")).body.externals).toMatchObject([{ id: ext.id }]);
    expect((await call("GET", `/api/external?id=${ext.id}`)).body.text).toContain("externa");
    const { body } = await call("GET", `/api/reminders?tz=${TZ}&hours=72`);
    expect(body.notices.map((n: { title: string }) => n.title)).toEqual(["Reunión externa"]);
  });

  it("one whose data does not open is an error and not one with none: its phone keeps its reminders", async () => {
    const { call } = await signedIn("navegador");
    const real = host.store.bind(host);
    const store = vi.spyOn(host, "store").mockImplementation(() => {
      throw new Error("does not open");
    });
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const path of [`/api/reminders?tz=${TZ}`, "/api/stream"])
        expect((await call("GET", path)).status, path).toBe(500);
      // It fails once: what it has is not «none» either.
      expect(addCalendar(real(1), "t_viajes")).not.toBeNull();
      store.mockImplementationOnce(() => {
        throw new Error("does not open");
      });
      store.mockImplementation(real);
      expect((await call("GET", `/api/reminders?tz=${TZ}`)).status).toBe(503);
      removeCalendar(real(1), calendarDefs(real(1))[0]?.def.id as string);
    } finally {
      store.mockRestore();
      said.mockRestore();
    }
  });

  it("an open device hears of the external calendars another adds, and of the first calendar", async () => {
    const one = await signedIn("navegador");
    const other = await signedIn("portatil de ejemplo");
    const res = await fetch(`${base}/api/stream`, {
      headers: { authorization: `Bearer ${one.token}` },
    });
    let heard = "";
    const reading = (async () => {
      const decoder = new TextDecoder();
      for await (const x of res.body ?? []) heard += decoder.decode(x, { stream: true });
    })().catch(() => {});
    // Its phone too, by its own way.
    const told = vi.spyOn(push, "changed");
    await other.call("PUT", "/api/account/externals", { externals: [] });
    await expect.poll(() => heard).toContain("event: account");
    told.mockClear();
    expect(heard).not.toContain("event: changes");
    // Made in Boni, not by the calendar's route.
    const id = addCalendar(host.store(1), "t_viajes")?.id;
    await expect
      .poll(() => heard, { timeout: WAIT })
      .toMatch(/event: changes\ndata: .*"full":true/);
    expect(told).toHaveBeenCalledWith([1]);
    told.mockRestore();
    await other.call("POST", "/api/collections/remove", { id });
    await one.call("POST", "/api/logout", {});
    server.closeAllConnections();
    await reading;
  });

  it("D-23 · adds its first calendar, and from then on has the calendar's routes; the last one taken away, none", async () => {
    const { call } = await signedIn("navegador");
    const offered = await call("GET", "/api/collections/candidates");
    expect(offered.body.candidates).toMatchObject([{ type: "t_viajes", name: "Viajes", count: 1 }]);
    const added = await call("POST", "/api/collections/add", { type: "t_viajes" });
    expect(added.status).toBe(200);
    const snap = await call("GET", "/api/snapshot");
    expect(snap.body.rows).toHaveLength(1);
    const { id } = added.body;
    expect((await call("POST", "/api/collections/remove", { id })).status).toBe(200);
    expect((await call("GET", "/api/snapshot")).body).toEqual({ error: "no-calendar" });
    // «Deshacer» on the notice adds it again.
    expect((await call("POST", "/api/collections/add", { type: "t_viajes" })).status).toBe(200);
  });
});
