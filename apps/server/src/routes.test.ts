import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ToolRegistry } from "@boni/agent";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { allowed, knownRoute, ROUTES, routeOf } from "./routes.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/** The two entries of the server (routes.ts): the whole API on the tailnet, the allow-list in public. */
const PASSWORD = "una contraseña larga de ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
const servers: Server[] = [];
/** The apps behind them: `serve` does not close an app, so the teardown does, before the stores (task 123). */
const apps: { close(): void }[] = [];
/** An app made here, kept to be closed at the end (its calendars poll their stores every second). */
function app(o: Parameters<typeof makeApp>[0]): ReturnType<typeof makeApp> {
  const a = makeApp(o);
  apps.push(a);
  return a;
}
let tailnet: string;
let pub: string;
let pubWithPrivateMe: string;
/** The same app deciding its routes' actions against a list without any (A-26). */
let noActions: string;

async function listen(s: Server): Promise<string> {
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-server-routes-"));
  mkdirSync(join(dir, "web"));
  writeFileSync(join(dir, "web", "index.html"), "<!doctype html><title>Boni Calendar</title>");
  mkdirSync(join(dir, "boni-web", "assets"), { recursive: true });
  writeFileSync(join(dir, "boni-web", "index.html"), "<!doctype html><title>Boni</title>");
  writeFileSync(join(dir, "boni-web", "assets", "app.js"), "console.log(1)");
  db = openDb(join(dir, "db.sqlite"));
  addUser(db, "elena", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  seed(
    host.store(1),
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
    ],
    {},
  );
  const opts = {
    db,
    agent: host,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    webDir: join(dir, "web"),
    boniWebDir: join(dir, "boni-web"),
    guard: new LoginGuard({ perUser: 3, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
  };
  const main = app(opts);
  tailnet = await listen(serve(main, "tailnet"));
  pub = await listen(serve(main, "public"));
  // A second app whose allow-list leaves one route out, to see what the public entry does with it.
  const strict = app({
    ...opts,
    guard: new LoginGuard(),
    routes: { ...ROUTES, "GET /api/me": "tailnet" },
  });
  pubWithPrivateMe = await listen(serve(strict, "public"));
  noActions = await listen(
    serve(
      app({ ...opts, guard: new LoginGuard(), actions: new ToolRegistry().freeze() }),
      "tailnet",
    ),
  );
});

afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  // Their calendars before their stores, as the server stops (main.ts).
  for (const a of apps) a.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const login = (base: string, password = PASSWORD) =>
  fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password, device: "prueba" }),
  });

describe("A-03 · the server's two entries", () => {
  it("lists every route of http.ts, so none becomes public by accident", () => {
    const src = readFileSync(new URL("./http.ts", import.meta.url), "utf8");
    const routes = [
      ...src.matchAll(/(?:case |route === )"((?:GET|POST|PUT|DELETE) \/api\/[^"]*)"/g),
    ].map((m) => m[1]);
    expect(routes.length).toBeGreaterThan(10);
    for (const r of routes) expect(ROUTES[r as string], `${r} is not in routes.ts`).toBeDefined();
    // The Boni API v1, and none of it public.
    const v1 = readFileSync(new URL("./v1/http.ts", import.meta.url), "utf8");
    const v1Routes = [
      ...v1.matchAll(
        /(?:case |route === )"((?:GET|POST|PUT|DELETE) \/(?:api\/v1\/|healthz)[^"]*)"/g,
      ),
    ].map((m) => m[1] as string);
    expect(v1Routes.length).toBeGreaterThan(25);
    for (const r of v1Routes) expect(ROUTES[r], `${r} is not in routes.ts`).toBe("tailnet");
    for (const r of Object.keys(ROUTES).filter(
      (k) => k.includes("/api/v1/") || k.includes("/healthz"),
    ))
      expect(v1Routes, `${r} is listed but not served`).toContain(r);
    // The agent's, none of them public either.
    // The agent's and «Modelos»' (served under /api/agent/models from models.ts).
    // «Automatizaciones»' are served from http.ts, each as its action (automations/actions.ts).
    // The banks', from bankRoutes.ts.
    const ag = ["./agent.ts", "./models.ts", "./http.ts", "./bankRoutes.ts"]
      .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
      .join("\n");
    const agRoutes = [...ag.matchAll(/case "((?:GET|POST|PUT|DELETE) \/api\/agent\/[^"]*)"/g)].map(
      (m) => m[1] as string,
    );
    expect(agRoutes.length).toBeGreaterThanOrEqual(10);
    for (const r of agRoutes) expect(ROUTES[r], `${r} is not in routes.ts`).toBe("tailnet");
    for (const r of Object.keys(ROUTES).filter((k) => k.includes("/api/agent/")))
      expect(agRoutes, `${r} is listed but not served`).toContain(r);
  });

  it("finds the route of a path with parameters, fixed routes first", () => {
    expect(routeOf("GET", "/api/v1/charts/catalog")).toEqual({
      route: "GET /api/v1/charts/catalog",
      params: {},
    });
    expect(routeOf("GET", "/api/v1/charts/gasto%20mes")).toEqual({
      route: "GET /api/v1/charts/:id",
      params: { id: "gasto mes" },
    });
    expect(routeOf("GET", "/api/v1/charts/a/data").route).toBe("GET /api/v1/charts/:id/data");
    expect(routeOf("PUT", "/api/v1/charts/order").route).toBe("PUT /api/v1/charts/order");
    expect(routeOf("GET", "/api/v1/charts/%E0%A4%A")).toEqual({
      route: "GET /api/v1/charts/%E0%A4%A",
      params: {},
    });
    expect(routeOf("GET", "/api/v1/charts//data").route).toBe("GET /api/v1/charts//data");
    expect(routeOf("GET", "/api/v1/charts/a/b/data").route).toBe("GET /api/v1/charts/a/b/data");
    expect(allowed("GET /api/v1/charts/:id", "public")).toBe(false);
    expect(allowed("GET constructor", "public")).toBe(false);
    // What is counted as slow is kept and told (A-56): a path that is no route may be anyone's words.
    expect(knownRoute("GET", "/api/v1/charts/gasto%20mes")).toBe("GET /api/v1/charts/:id");
    expect(knownRoute("GET", "/api/una nota inventada")).toBeNull();
    expect(knownRoute("GET", "constructor")).toBeNull();
  });

  it("D-114 · the key that reads the notices is given on the tailnet alone", async () => {
    const { token } = (await (await login(tailnet)).json()) as { token: string };
    const headers = { authorization: `Bearer ${token}` };
    // This server has no notices server: on the tailnet the route says so; on the public entry there is no route.
    const own = await fetch(`${tailnet}/api/push`, { headers });
    expect([own.status, await own.json()]).toEqual([404, { error: "no-push" }]);
    expect(allowed("GET /api/push", "public")).toBe(false);
    const outside = await fetch(`${pub}/api/push`, { headers });
    expect(await outside.json()).not.toEqual({ error: "no-push" });
    expect(outside.status).toBeGreaterThanOrEqual(400);
  });

  it("serves the calendar's routes and the web app on both, as today", async () => {
    for (const base of [tailnet, pub]) {
      const r = await login(base);
      expect(r.status, base).toBe(200);
      const { token } = (await r.json()) as { token: string };
      const me = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } });
      expect(me.status).toBe(200);
      expect((await fetch(`${base}/`)).status).toBe(200);
    }
  });

  it("serves Boni's web app at /boni/ on the tailnet only, like its APIs", async () => {
    const page = await fetch(`${tailnet}/boni/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>Boni</title>");
    expect((await fetch(`${tailnet}/boni/assets/app.js`)).status).toBe(200);
    // Asked again, the page answers that it is the same one (problem 410), with its own headers.
    const etag = page.headers.get("etag") ?? "";
    const again = await fetch(`${tailnet}/boni/`, { headers: { "if-none-match": etag } });
    expect([again.status, again.headers.get("cache-control")]).toEqual([304, "no-cache"]);
    expect(again.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect((await fetch(`${tailnet}/boni`, { redirect: "manual" })).headers.get("location")).toBe(
      "/boni/",
    );
    expect((await fetch(`${tailnet}/boni/..%2f..%2fdb.sqlite`)).status).toBe(404);
    expect((await fetch(`${pub}/boni/`)).status).toBe(404);
    expect((await fetch(`${pub}/boni/assets/app.js`)).status).toBe(404);
    // The calendar's app is at the public entry's root; the tailnet's (Boni's address) opens Boni.
    expect(await (await fetch(`${pub}/`)).text()).toContain("Boni Calendar");
    const root = await fetch(`${tailnet}/`, { redirect: "manual" });
    expect([root.status, root.headers.get("location")]).toEqual([302, "/boni/"]);
    expect(await (await fetch(`${tailnet}/`)).text()).toContain("<title>Boni</title>");
  });

  it("problem 425 · serves the calendar's web app at /calendar/ too, where the root is Boni's", async () => {
    for (const base of [tailnet, pub]) {
      const page = await fetch(`${base}/calendar/`);
      expect([page.status, page.headers.get("cache-control")], base).toEqual([200, "no-cache"]);
      expect(await page.text()).toContain("Boni Calendar");
      const bare = await fetch(`${base}/calendar`, { redirect: "manual" });
      expect(bare.headers.get("location")).toBe("/calendar/");
      expect((await fetch(`${base}/calendar/..%2f..%2fdb.sqlite`)).status).toBe(404);
    }
  });

  it("answers 404 on the public entry for a route off the list, before asking who you are", async () => {
    const { token } = (await (await login(tailnet)).json()) as { token: string };
    const me = await fetch(`${pubWithPrivateMe}/api/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.status).toBe(404);
    expect((await fetch(`${pubWithPrivateMe}/api/me`)).status).toBe(404); // not 401: it does not exist there
    expect((await fetch(`${pub}/api/no-existe`)).status).toBe(404);
    expect((await fetch(`${pub}/api/agent/plan`, { method: "POST" })).status).toBe(404);
  });

  it("failed logins on the public entry lock that one, never the tailnet's: whoever fails there on purpose keeps nobody out of his own network (task 328)", async () => {
    for (let i = 0; i < 3; i++) expect((await login(pub, "contraseña mala")).status).toBe(401);
    expect((await login(pub)).status).toBe(429);
    expect((await login(tailnet)).status).toBe(200);
    // The tailnet's has the same limits for its own.
    for (let i = 0; i < 3; i++) expect((await login(tailnet, "contraseña mala")).status).toBe(401);
    expect((await login(tailnet)).status).toBe(429);
  });
});

describe("every route that changes something reaches its action through the policy (A-26, P25)", () => {
  it("a route whose action the list lacks is refused before it runs; reading, and asking who you are, are not", async () => {
    const t = issueSession(db, "elena", "portatil-ejemplo", { listener: "tailnet" })
      ?.token as string;
    const auth = { authorization: `Bearer ${t}`, "content-type": "application/json" };
    const make = (base: string) =>
      fetch(`${base}/api/pages`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ title: "Página inventada" }),
      });
    const refused = await make(noActions);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "policy", rule: "P0" });
    // The same call with the list of actions runs (P25: the owner's own hand).
    expect((await make(tailnet)).status).toBeLessThan(300);
    // A read has no action to decide; without a session, it is still who you are that is asked first.
    expect((await fetch(`${noActions}/api/pages`, { headers: auth })).status).toBe(200);
    expect((await fetch(`${noActions}/api/pages`, { method: "POST", body: "{}" })).status).toBe(
      401,
    );
  });
});
