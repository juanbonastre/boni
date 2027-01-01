import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Transport } from "@boni/banks";
import type { Label } from "@boni/entities";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser, listUsers } from "./auth.ts";
import { CALLBACK, LABEL_MAX } from "./bankLimits.ts";
import { BANKS, Banks, type BanksView } from "./banks.ts";
import { backPage } from "./bankWords.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { HEALTH } from "./health.ts";
import { makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { moneyStore, movementsIn } from "./money/bank.test-util.ts";
import { storeNotes } from "./money/book.ts";
import { APP, PEM, StandInBank } from "./standInBank.test-util.ts";

/** A bank connected, read and renewed through the server, against a stand-in. All invented. */
const PASSWORD = "contraseña de prueba larga";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Noon in Madrid. */
const START = Date.UTC(2026, 9, 12, 10);
const ADDRESS = `https://boni.example.com${CALLBACK}`;

let dir: string;
let now: number;
let bank: StandInBank;
/** What the bank answers with: the stand-in, or what a test puts before it. */
let answer: Transport;
let host: AgentHost;
let banks: Banks;
let http: Server;
let base: string;
let id: number;
let token: string;
let told: string[];
/** Which of them never wait for him to be free (D-171). */
let hows: (string | null)[];
let log: string[];
let close: () => Promise<void>;

beforeEach(async () => {
  now = START;
  told = [];
  log = [];
  bank = new StandInBank();
  answer = bank.transport;
  bank.accounts = [
    {
      hash: "cuenta-1",
      iban: "ES0000000000000000001234",
      name: "Cuenta",
      moved: [
        { id: "m1", date: "2026-08-20", amount: "-7.00", text: "COSA VIEJA" },
        { id: "m2", date: "2026-10-05", amount: "-10.99", text: "MUSICA EJEMPLO" },
        { id: "m3", date: "2026-10-06", amount: "-60.00", text: "Pago", party: "La Tasca Ejemplo" },
      ],
    },
    { hash: "tarjeta-1", iban: null, name: "Tarjeta", moved: [] },
  ];
  dir = mkdtempSync(join(tmpdir(), "boni-banks-"));
  const db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  id = listUsers(db)[0]?.id as number;
  const key = randomBytes(32);
  host = new AgentHost({ dataDir: dir, providers: null });
  moneyStore([{ title: "Cena", date: "2026-10-06", amount: -60 }], {}, host.store(id));
  hows = [];
  host.notifyOne = async (_a, text, _opens, _one, _about, how) => {
    hows.push(how ?? null);
    told.push(text);
    return true;
  };
  banks = new Banks({
    db,
    key,
    host,
    tz: "Europe/Madrid",
    now: () => now,
    transport: (r) => answer(r),
    wait: async () => {},
    log: (l) => log.push(l),
  });
  const app = makeApp({
    db,
    key,
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    banks,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  token = await login("personal");
  close = async () => {
    http.closeAllConnections();
    await new Promise((r) => http.close(r));
    await banks.close();
    app.close();
    host.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  };
});
afterEach(() => close());

async function login(kind: string) {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: `equipo-${kind}` }),
  });
  return ((await r.json()) as { token: string }).token;
}
async function ask(method: string, path: string, body?: unknown, as = token) {
  const r = await fetch(`${base}/api/agent/banks${path}`, {
    method,
    headers: { authorization: `Bearer ${as}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, text, json: JSON.parse(text) as Record<string, unknown> };
}
const view = async () => (await ask("GET", "")).json.banks as BanksView;
const setUp = () => ask("PUT", "/app", { id: APP, key: PEM, redirect: ADDRESS });
const start = () => ask("POST", "/link", { bank: "Banco Ejemplo", country: "ES", language: "es" });
const comeBack = (q: Record<string, string>) =>
  fetch(`${base}${CALLBACK}?${new URLSearchParams(q)}`);
/** The bank connected and its first reading done. */
async function connect() {
  await setUp();
  await start();
  const r = await comeBack({ state: bank.auth?.state ?? "", code: bank.yes() });
  expect(r.status).toBe(200);
  await banks.read(id);
}
const store = () => host.store(id);
const account = async () => (await view()).connections[0]?.accounts[0];

describe("connecting a bank", () => {
  it("D-123: keeps the application's key sealed, and gives neither it nor the consent back", async () => {
    await connect();
    const r = await ask("GET", "");
    expect(r.json.banks).toMatchObject({
      configured: true,
      redirect: ADDRESS,
      money: true,
      closes: true,
    });
    for (const secret of [APP, "PRIVATE KEY", "session-", "uid-", "cuenta-1", "0000000001234"])
      expect(r.text).not.toContain(secret);
    const kept = ["ext/bancos/settings", "ext/bancos/state"].map((k) => store().setting(k));
    for (const secret of [APP, "PRIVATE KEY", "session-", "uid-"])
      expect(kept.join()).not.toContain(secret);
    expect(log.join()).not.toMatch(/Ejemplo|EXAMPLE|MUSICA|session-|uid-/i);
  });

  it("refuses what is no application, no key or no address of its own, and an application that does not work", async () => {
    const say = async (o: object) =>
      (await ask("PUT", "/app", { id: APP, key: PEM, redirect: ADDRESS, ...o })).json.error;
    expect(await say({ id: "x" })).toBe("bad-app");
    expect(await say({ key: PEM.slice(0, 27) })).toBe("bad-key");
    expect(await say({ redirect: ADDRESS.replace("https", "http") })).toBe("bad-address");
    expect(await say({ redirect: "https://boni.example.com/otra" })).toBe("bad-address");
    bank.fails.set("*", { status: 401 });
    expect(await say({})).toBe("setup");
    expect((await view()).configured).toBe(false);
    expect((await start()).json.error).toBe("not-configured");
  });

  it("D-148 · the key a device was giving is not kept if its session is closed while the bank's service answers", async () => {
    const phone = await login("movil");
    answer = async (r) => {
      const headers = { authorization: `Bearer ${phone}` };
      expect((await fetch(`${base}/api/logout`, { method: "POST", headers })).status).toBe(200);
      answer = bank.transport;
      return bank.transport(r);
    };
    const r = await ask("PUT", "/app", { id: APP, key: PEM, redirect: ADDRESS }, phone);
    expect([r.status, r.json.error]).toEqual([401, "unauthorized"]);
    expect((await view()).configured).toBe(false);
  });

  it("the way back works once, for fifteen minutes, and for whoever asked", async () => {
    await setUp();
    expect((await start()).json.url).toBe("https://banco.example.com/permiso");
    const state = bank.auth?.state ?? "";
    expect((await comeBack({ state: "otro", code: bank.yes() })).status).toBe(400);
    now += BANKS.linkMs + 1;
    expect((await comeBack({ state, code: bank.yes() })).status).toBe(400);
    expect((await view()).connections).toEqual([]);
    await start();
    const q = { state: bank.auth?.state ?? "", code: bank.yes() };
    const page = await comeBack(q);
    expect(await page.text()).toBe(backPage(null, "es"));
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await comeBack(q)).status).toBe(400);
    expect((await view()).connections).toHaveLength(1);
  });

  it("said no at the bank: nothing is connected, and the page says so", async () => {
    await setUp();
    await start();
    const r = await comeBack({ state: bank.auth?.state ?? "", error: "access_denied" });
    expect(await r.text()).toBe(backPage("cancelled", "es"));
    expect((await view()).connections).toEqual([]);
  });

  it("only from a personal device, and never on the public entry", async () => {
    expect((await ask("GET", "", undefined, "nada")).status).toBe(401);
    host.store(id);
    const db = (banks as unknown as { o: { db: ReturnType<typeof openDb> } }).o.db;
    db.prepare("UPDATE devices SET trust = 'shared'").run();
    for (const [m, p] of [
      ["GET", ""],
      ["PUT", "/app"],
      ["POST", "/enter"],
    ] as const)
      expect((await ask(m, p, m === "GET" ? undefined : {})).json.error).toBe(
        "personal-device-only",
      );
  });
});

describe("reading it", () => {
  it("D-123: the first reading keeps everything, and enters nothing until he says so", async () => {
    await connect();
    const v = await view();
    expect(v.connections[0]?.accounts).toEqual([
      expect.objectContaining({ iban4: "1234", on: true, from: "2026-10-01", upTo: "2026-10-12" }),
      expect.objectContaining({ iban4: null, on: false, upTo: null }),
    ]);
    expect(v.waiting.count).toEqual({ join: 1, create: 1, doubtful: 0, repeated: 0 });
    expect(v.waiting.join[0]).toMatchObject({
      text: "La Tasca Ejemplo",
      amount: -60,
      candidates: [{ title: "Cena" }],
    });
    expect(store().list(v.type as string)).toHaveLength(3);
    expect(movementsIn(store())).toHaveLength(1);
    const r = await ask("POST", "/enter");
    expect(r.json.done).toMatchObject({ created: 1, joined: 1 });
    expect(movementsIn(store()).map((m) => [m.title, m.amount, m.category])).toEqual([
      ["Cena", -60, null],
      [expect.stringContaining("Música Ejemplo"), -10.99, "suscripciones"],
    ]);
    expect((await view()).waiting.count).toEqual({ join: 0, create: 0, doubtful: 0, repeated: 0 });
    const run = (r.json.done as { run: string }).run;
    expect((await ask("POST", "/undo", { run })).status).toBe(200);
    expect((await ask("POST", "/undo", { run })).json.error).toBe("settled");
    expect((await ask("POST", "/undo", { run: "mcp-otro" })).json.error).toBe("not-found");
    expect((await view()).waiting.count).toMatchObject({ join: 1, create: 1 });
  });

  it("D-123: an account in euros and one in dollars of the same IBAN are two, and each movement keeps its currency", async () => {
    const euros = { hash: "una", iban: "ES0000000000000000001234", name: "Principal" };
    bank.accounts = [
      {
        ...euros,
        moved: [
          { id: "a", date: "2026-10-05", amount: "-20.00", text: "Cambio a USD" },
          { id: "b", date: "2026-10-06", amount: "-60.00", text: "La Tasca Ejemplo" },
        ],
      },
      {
        ...euros,
        currency: "USD",
        moved: [
          { id: "a", date: "2026-10-05", amount: "22.00", text: "Cambio desde EUR" },
          { id: "b", date: "2026-10-06", amount: "-60.00", text: "Hotel Ejemplo" },
        ],
      },
    ];
    await connect();
    const v = await view();
    expect(v.connections[0]?.accounts).toEqual([
      expect.objectContaining({ iban4: "1234", currency: "EUR", on: true, upTo: "2026-10-12" }),
      expect.objectContaining({ iban4: "1234", currency: "USD", on: true, upTo: "2026-10-12" }),
    ]);
    // The dinner of 60 € he noted is the euros' line, never the 60 dollars' of the same day.
    expect(v.waiting.join.map((l) => [l.text, l.currency])).toEqual([["La Tasca Ejemplo", "EUR"]]);
    expect(v.waiting.count).toEqual({ join: 1, create: 3, doubtful: 0, repeated: 0 });
    await ask("POST", "/enter");
    const entered = storeNotes(store())("t_movimiento").filter((n) => n.fm.bank_ref);
    expect(entered.map((n) => [n.fm.amount, n.fm.currency]).sort()).toEqual([
      [-20, "EUR"],
      [-60, "EUR"],
      [-60, "USD"],
      [22, "USD"],
    ]);
    // Renewed, they are the same two, and nothing comes twice.
    bank.accounts.reverse();
    await connect();
    expect((await view()).connections[0]?.accounts).toHaveLength(2);
    expect((await view()).waiting.count).toEqual({ join: 0, create: 0, doubtful: 0, repeated: 0 });
  });

  it("twice a day, from ten days before, and nothing twice", async () => {
    await connect();
    const n = bank.readings.length;
    expect(bank.readings[0]?.get("strategy")).toBe("longest");
    await banks.tick([id]);
    expect(bank.readings).toHaveLength(n);
    now = Date.UTC(2026, 9, 12, 17, 31); // 19:31
    bank.accounts[0]?.moved.push({ id: "m4", date: "2026-10-11", amount: "2.00", text: "Bizum" });
    await banks.tick([id]);
    await banks.tick([id]);
    expect(bank.readings.slice(n).map((q) => q.get("date_from"))).toEqual(
      bank.readings.slice(n).map(() => "2026-10-02"),
    );
    expect(store().list((await view()).type as string)).toHaveLength(4);
  });

  it("no more today: waits six hours, says so in Ajustes, and tells no failure", async () => {
    await connect();
    bank.fails.set("cuenta-1", { status: 429, error: "ASPSP_RATE_LIMIT_EXCEEDED" });
    now += 8 * HOUR;
    await banks.tick([id]);
    const asked = bank.asked.length;
    expect(await account()).toMatchObject({ error: "rate-limit", retryAt: now + 6 * HOUR });
    expect(Object.keys(host.health.failing(id))).toEqual([]);
    bank.fails.clear();
    now += 5 * HOUR;
    await banks.tick([id]);
    await ask("POST", "/sync");
    expect(bank.asked).toHaveLength(asked);
    now += HOUR;
    await banks.tick([id]);
    expect((await account())?.error).toBeNull();
  });

  it("four readings a day at most with nobody there, two for each of its hours, however it fails", async () => {
    await connect();
    bank.fails.set("cuenta-1", "no answer");
    now = Date.UTC(2026, 9, 13, 5, 31); // 07:31
    // Each of them three tries of the same request.
    const day = async () => {
      const n = bank.asked.length;
      for (let i = 0; i < 24 * 4; i++, now += HOUR / 4) await banks.tick([id]);
      return (bank.asked.length - n) / 3;
    };
    expect(await day()).toBe(4);
    expect(await day()).toBe(4);
    // What he asks takes none of them.
    const n = bank.asked.length;
    await ask("POST", "/sync");
    await ask("POST", "/sync");
    await ask("POST", "/sync");
    expect(bank.asked.length - n).toBe(9);
    bank.fails.clear();
    now += HOUR / 4;
    await banks.tick([id]);
    expect((await account())?.error).not.toBeNull();
    now = Date.UTC(2026, 9, 15, 17, 31);
    bank.fails.set("cuenta-1", "no answer");
    await banks.tick([id]);
    expect(host.health.failing(id)[`bank:${(await view()).connections[0]?.id}`]?.code).toBe(
      "network",
    );
  });

  it("a page that fails keeps the ones before, and the next reading ends it with none twice", async () => {
    await setUp();
    await start();
    let n = 0;
    answer = async (r) => {
      if (r.url.includes("continuation_key") && n++ < 3) throw new Error("cut");
      return bank.transport(r);
    };
    await comeBack({ state: bank.auth?.state ?? "", code: bank.yes() });
    await banks.read(id);
    const type = (await view()).type as string;
    expect(store().list(type)).toHaveLength(2);
    expect(await account()).toMatchObject({ error: "network", upTo: null });
    // Not all of them are here: nothing is matched with half of them.
    expect((await view()).waiting.count).toMatchObject({ join: 0, create: 0 });
    await banks.read(id, true);
    expect(store().list(type)).toHaveLength(3);
  });

  it("turned off or disconnected halfway, nothing more of it is kept", async () => {
    await connect();
    const c = (await view()).connections[0];
    bank.accounts[0]?.moved.push({ id: "m9", date: "2026-10-12", amount: "-1.00", text: "Tarde" });
    answer = async (r) => {
      const said = await bank.transport(r);
      if (r.method === "GET") await banks.disconnect(id, c?.id as string);
      return said;
    };
    const type = (await view()).type as string;
    await banks.read(id, true);
    expect(store().list(type)).toHaveLength(3);
    expect((await view()).connections).toEqual([]);
    expect(host.health.failing(id)).toEqual({});
  });
});

describe("«Banco», however he leaves it", () => {
  it("deleted, it comes back from the trash with what he had said of its lines", async () => {
    await connect();
    const type = (await view()).type as string;
    const [l] = (await view()).waiting.create;
    await ask("POST", `/lines/${l?.id}`, { skip: true });
    store().applySchema({ op: "archive_type", type, archived: true }, { actor: "user" });
    expect((await view()).type).toBeNull();
    await ask("POST", "/sync");
    const v = await view();
    expect(v.type).toBe(type);
    expect(store().list(type)).toHaveLength(3);
    expect(v.waiting.count.create).toBe(0);
  });

  it("with no Movimiento, what the bank gives is kept and nothing is entered", async () => {
    store().applySchema(
      { op: "archive_type", type: "t_movimiento", archived: true },
      { actor: "user" },
    );
    await connect();
    const v = await view();
    expect(v.money).toBe(false);
    expect(store().list(v.type as string)).toHaveLength(3);
    expect((await ask("POST", "/enter")).json.error).toBe("no-money");
  });

  it("shows fifty of what waits and says how many there are, in good time with a year of both", async () => {
    const one = bank.accounts[0] as { moved: object[] };
    one.moved = Array.from({ length: 2000 }, (_, i) => ({
      id: `n${i}`,
      date: `2026-${String(1 + (i % 9)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
      amount: `-${i + 1}.00`,
      text: `Cosa ${i}`,
    }));
    bank.pageSize = 500;
    await connect();
    await ask("PUT", `/accounts/${(await account())?.key}`, { from: "2025-01-01" });
    const v = await view();
    expect(v.waiting.create).toHaveLength(BANKS.shown);
    expect(v.waiting.count.create).toBe(2000);
  });
});

describe("its consent", () => {
  it("is told of a week and a day before it ends, once each, by day", async () => {
    await connect();
    const until = (await view()).connections[0]?.validUntil as number;
    expect(until).toBeLessThanOrEqual(START + 180 * DAY);
    const about = () => told.filter((x) => x.includes("Renuévalo"));
    now = until - 8 * DAY;
    await banks.tick([id]);
    expect(about()).toEqual([]);
    // At night (01:59) it waits for the morning.
    now = until - 7 * DAY + 14 * HOUR;
    await banks.tick([id]);
    expect(about()).toEqual([]);
    now += 9 * HOUR;
    await banks.tick([id]);
    await banks.tick([id]);
    expect(about()).toHaveLength(1);
    now = until - 20 * HOUR;
    await banks.tick([id]);
    expect(about()).toHaveLength(2);
    expect(about()[1]).toContain("Mañana");
    // Whatever he is doing (D-171); that more lines wait is not one of those.
    expect(hows.map((h, i) => [h, told[i]?.includes("Renuévalo")])).toEqual(
      hows.map((_, i) => (told[i]?.includes("Renuévalo") ? ["must", true] : [null, false])),
    );
  });

  it("over, it is told at once and read no more; renewed, each account goes on as he left it", async () => {
    await connect();
    const a = await account();
    await ask("PUT", `/accounts/${a?.key}`, { label: "nómina", from: "2026-10-03" });
    bank.fails.set("cuenta-1", { status: 401, error: "EXPIRED_SESSION" });
    now += DAY;
    await banks.tick([id]);
    expect((await view()).connections[0]).toMatchObject({ expired: true });
    expect(Object.values(host.health.failing(id))).toEqual([
      expect.objectContaining({ kind: "bank", code: "expired", told: expect.any(String) }),
    ]);
    const n = bank.asked.length;
    now += DAY;
    await banks.tick([id]);
    expect(bank.asked).toHaveLength(n);
    bank.fails.clear();
    bank.accounts[0]?.moved.push({ id: "m5", date: "2026-10-12", amount: "-3.00", text: "Pan" });
    await start();
    await comeBack({ state: bank.auth?.state ?? "", code: bank.yes() });
    await banks.read(id);
    const v = await view();
    expect(v.connections).toHaveLength(1);
    expect(v.connections[0]).toMatchObject({ expired: false });
    expect(v.connections[0]?.accounts[0]).toMatchObject({ label: "nómina", from: "2026-10-03" });
    expect(store().list(v.type as string)).toHaveLength(4);
    expect(host.health.failing(id)).toEqual({});
  });

  it("connected again after disconnecting it, each account is as he had it", async () => {
    await connect();
    const a = await account();
    await ask("PUT", `/accounts/${a?.key}`, { label: "nómina", from: "2026-10-03" });
    await ask("POST", "/enter");
    await ask("DELETE", `/${(await view()).connections[0]?.id}`);
    await connect();
    expect(await account()).toMatchObject({ label: "nómina", from: "2026-10-03", on: true });
  });

  it("two of the same bank that come back as one: the one left is taken back at the bank, with its trouble", async () => {
    const all = bank.accounts;
    const [first, second] = all;
    bank.accounts = [first as (typeof all)[0]];
    await connect();
    bank.accounts = [second as (typeof all)[0]];
    await connect();
    expect((await view()).connections).toHaveLength(2);
    bank.accounts = all;
    await connect();
    expect((await view()).connections).toHaveLength(1);
    // The one it renews, and the one left with nothing.
    expect(new Set(bank.revoked).size).toBe(2);
  });

  it("another application: the consents of the one before are taken back with its own key first", async () => {
    await connect();
    const other = APP.replace("0000", "9999");
    await ask("PUT", "/app", { id: other, key: PEM, redirect: ADDRESS });
    expect(bank.revoked).toHaveLength(1);
    expect((await view()).connections[0]?.expired).toBe(true);
    // The same one with another key keeps them.
    await connect();
    await ask("PUT", "/app", { id: APP, key: PEM, redirect: ADDRESS });
  });

  it("renewed while the one before is being read: what that one said is nothing, and it is read anew", async () => {
    await connect();
    let open = () => {};
    const gate = new Promise<void>((r) => {
      open = r;
    });
    let held = false;
    answer = async (r) => {
      if (r.method === "GET" && r.url.includes("/transactions") && !held) {
        held = true;
        await gate;
        return { status: 401, json: { error: "EXPIRED_SESSION" } };
      }
      return bank.transport(r);
    };
    const reading = banks.read(id, true);
    await start();
    await comeBack({ state: bank.auth?.state ?? "", code: bank.yes() });
    bank.accounts[0]?.moved.push({ id: "m7", date: "2026-10-12", amount: "-3.00", text: "Pan" });
    open();
    await reading;
    await banks.read(id);
    const v = await view();
    expect(v.connections[0]).toMatchObject({ expired: false });
    expect(v.connections[0]?.accounts[0]?.error).toBeNull();
    expect(store().list(v.type as string)).toHaveLength(4);
    expect(host.health.failing(id)).toEqual({});
  });

  it("a cause of his is told at the second equal failure, not at the first", async () => {
    await connect();
    bank.fails.set("cuenta-1", { status: 401 });
    const failing = () => Object.values(host.health.failing(id))[0];
    await ask("POST", "/sync");
    expect(failing()?.told).toBeFalsy();
    // The same answer some minutes later.
    const health = HEALTH as { sureMs: number };
    const { sureMs } = health;
    health.sureMs = 1;
    try {
      await ask("POST", "/sync");
    } finally {
      health.sureMs = sureMs;
    }
    expect(failing()).toMatchObject({ code: "setup", told: expect.any(String) });
  });

  it("disconnected: the consent is taken back at the bank, and what it gave stays", async () => {
    await connect();
    await ask("POST", "/enter");
    const type = (await view()).type as string;
    const r = await ask("DELETE", `/${(await view()).connections[0]?.id}`);
    expect(r.json.revoked).toBe(true);
    expect(bank.revoked).toHaveLength(1);
    expect(store().list(type)).toHaveLength(3);
    expect(movementsIn(store())).toHaveLength(2);
    await connect();
    expect((await view()).waiting.count).toMatchObject({ join: 0, create: 0 });
    bank.fails.set("*", "no answer");
    const f = await ask("DELETE", "/app");
    expect(f.json).toMatchObject({ revoked: false, banks: { configured: false, connections: [] } });
    expect(store().setting("ext/bancos/settings")).toBeNull();
  });
});

describe("where his money goes", () => {
  it("D-169 · with two collections of money he says which; what cannot be one is refused", async () => {
    await connect();
    expect(await view()).toMatchObject({
      places: [{ id: "t_movimiento", name: "Movimiento" }],
      place: "t_movimiento",
    });
    const label = store().schema().types.t_movimiento?.label as Label;
    const f = (key: string, type: "text" | "date" | "number") => ({
      ...{ id: `f_casa_${key}`, key, name: key, type, label },
    });
    const meta = { actor: "user" as const, device: "prueba" };
    store().applySchema(
      {
        op: "create_type",
        type: {
          ...{ id: "t_casa", key: "casa", name: "Casa", titleField: "f_casa_que", label },
          ...{ sensitivity: "personal", schemaVersion: 1 },
          fields: [f("que", "text"), f("dia", "date"), f("importe", "number")],
        },
      },
      meta,
    );
    const roles = { date: "f_casa_dia", amount: "f_casa_importe" };
    store().applySchema({ op: "set_roles", type: "t_casa", roles }, meta);
    expect((await view()).place).toBe("t_movimiento");
    for (const type of ["t_categoria", "t_nada", 3, undefined])
      expect((await ask("PUT", "/money", { type })).json.error).toBe("not-found");
    const r = await ask("PUT", "/money", { type: "t_casa" });
    expect(r.json.banks).toMatchObject({ place: "t_casa", money: true });
    expect((await ask("POST", "/enter")).json.done).toMatchObject({ joined: 0, created: 2 });
    expect(store().entities("t_casa")).toHaveLength(2);
  });
});

describe("what waits", () => {
  it("entered by itself only when he turns it on; undone, it does not come back alone", async () => {
    await connect();
    await ask("PUT", "/alone", { on: true });
    expect(movementsIn(store())).toHaveLength(2);
    bank.accounts[0]?.moved.push({ id: "m4", date: "2026-10-11", amount: "-4.00", text: "Kiosco" });
    now = Date.UTC(2026, 9, 12, 17, 31);
    await banks.tick([id]);
    expect(movementsIn(store())).toHaveLength(3);
    const run = store()
      .recentOps(20)
      .find((o) => o.run?.startsWith("bancos-"))?.run as string;
    store().undoRun(run, { actor: "user" });
    now += DAY;
    await banks.tick([id]);
    expect(movementsIn(store())).toHaveLength(2);
    expect((await view()).waiting.count.create).toBe(1);
    expect(told).toEqual([]);
  });

  it("is told once a day at most, with how many and no more, and not what he already saw", async () => {
    await connect();
    now += DAY;
    await banks.tick([id]);
    expect(told).toEqual([]);
    bank.accounts[0]?.moved.push({ id: "m4", date: "2026-10-12", amount: "-4.00", text: "Kiosco" });
    now = Date.UTC(2026, 9, 13, 17, 31);
    await banks.tick([id]);
    expect(told).toEqual(["Hay 3 movimientos del banco esperándote en Ajustes → Bancos."]);
    now += DAY;
    await banks.tick([id]);
    expect(told).toHaveLength(1);
  });

  it("what he has before him in Ajustes is not told afterwards", async () => {
    await connect();
    bank.accounts[0]?.moved.push({ id: "m4", date: "2026-10-12", amount: "-4.00", text: "Kiosco" });
    host.notifyOne = async () => false;
    now = Date.UTC(2026, 9, 13, 17, 31);
    await banks.tick([id]);
    expect((await view()).waiting.count.create).toBe(2);
    host.notifyOne = async (_a, text) => {
      told.push(text);
      return true;
    };
    now += 13 * HOUR;
    await banks.tick([id]);
    expect(told).toEqual([]);
  });

  it("one he settles: another's choice made meanwhile is said, never written over", async () => {
    await connect();
    const [l] = (await view()).waiting.create;
    expect((await ask("POST", `/lines/${l?.id}`, { skip: true })).status).toBe(200);
    expect((await view()).waiting.count.create).toBe(0);
    const [j] = (await view()).waiting.join;
    const say = { movement: j?.candidates[0]?.id };
    expect((await ask("POST", `/lines/${j?.id}`, say)).status).toBe(200);
    const again = await ask("POST", `/lines/${j?.id}`, { new: true });
    expect([again.status, again.json.error]).toEqual([409, "settled"]);
  });

  it("limits: how he calls an account, its first day, and how many ways back wait at once", async () => {
    await connect();
    const a = await account();
    const put = async (b: object) => (await ask("PUT", `/accounts/${a?.key}`, b)).json.error;
    expect(await put({ label: "x".repeat(LABEL_MAX + 1) })).toBe("bad-label");
    expect(await put({ label: "x".repeat(LABEL_MAX) })).toBeUndefined();
    // One his movements have is written as they do.
    await put({ label: "ReVoLuT" });
    expect((await account())?.label).toBe("revolut");
    expect(await put({ from: "2026-10-13" })).toBe("bad-day");
    expect(await put({ from: "ayer" })).toBe("bad-day");
    expect((await ask("PUT", "/accounts/nada", { on: true })).status).toBe(404);
    for (let i = 0; i < BANKS.links; i++) await start();
    expect((await start()).json.error).toBe("busy");
  });

  it("«Banco» is read only in the app", async () => {
    await connect();
    const r = await fetch(`${base}/api/data/types`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const { types } = (await r.json()) as { types: { name: string; readOnly?: boolean }[] };
    expect(types.find((t) => t.name === "Banco")?.readOnly).toBe(true);
  });
});

it("D-123: no request of the banks' own code can move money: only the client in @boni/banks makes any", () => {
  for (const file of ["./banks.ts", "./bankRoutes.ts"])
    expect(readFileSync(new URL(file, import.meta.url), "utf8")).not.toMatch(
      /fetch\(|\/payments|\/balances/,
    );
});
