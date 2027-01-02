// How many times a day each part of Boni is used (D-199): what the apps send and what the store already knew, and that nothing else is ever kept or said.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueSession } from "@boni/identity";
import { cpu, TIMED, under } from "@boni/pace";
import type { UserStore } from "@boni/store";
import { USE_DAYS_LATE, USE_MOST } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import type { MeasuresView, ModelMeasures } from "./measures.ts";
import { type PartsUsed, partsToldToModels, partsUsed, takeUses, usedHere } from "./partsUsed.ts";
import { seed, typeId } from "./seed.test-util.ts";

const ZONE = "Europe/Madrid";
const DAY = 86_400_000;
const NOW = Date.parse("2027-01-10T10:00:00Z");
const SECRET = "turquesino";
let dir: string;
let db: Db;
let host: AgentHost;
let app: ReturnType<typeof makeApp>;
let http: ReturnType<typeof serve>;
let base: string;
const tokens: Record<string, string> = {};

/** A store of its own for each test that puts runs in it. */
let account = 10;
const fresh = (): UserStore => host.store(account++);
const times = (u: PartsUsed) => Object.fromEntries(u.parts.map((p) => [p.part, p.times]));
const call = async (who: string, method: string, path: string, body?: unknown) => {
  const mcp = path === "mcp";
  const token = tokens[who];
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${mcp ? forMcp(db, token) : token}` } : {}),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, text, body: text ? JSON.parse(text) : null };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-parts-used-"));
  db = openDb(join(dir, "system.db"));
  for (const who of ["ana", "berta"]) addUser(db, who, "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null, tz: ZONE });
  seed(host.store(1), [{ key: "nota", name: "Nota", folder: "" }], {
    "una.md": `Una nota ${SECRET}.`,
  });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    agent: host,
    now: () => NOW,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const who of ["ana", "berta"])
    tokens[who] = issueSession(db, who, `${who}-ejemplo`, { listener: "tailnet" })?.token as string;
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("D-199 · what the apps counted", () => {
  it("adds up by day and part, by the device's day, and says what nobody used", () => {
    const s = fresh();
    expect(partsUsed(s, NOW, ZONE)).toMatchObject({ since: null, parts: [], byDay: [] });
    takeUses(s, { days: { "2027-01-09": { "screen.today": 2 } } }, NOW, ZONE);
    takeUses(
      s,
      { days: { "2027-01-09": { "screen.today": 1 }, "2027-01-10": { "screen.today": 4 } } },
      NOW,
      ZONE,
    );
    usedHere(s, "voice.call", NOW, ZONE);
    // What only the server counted says nothing of the apps: they may be from before.
    expect(partsUsed(s, NOW, ZONE).since).toBeNull();
    const opened = fresh();
    takeUses(opened, { days: { "2027-01-09": { "app.phone": 1 } } }, NOW, ZONE);
    expect(partsUsed(opened, NOW, ZONE).since).toBe("2027-01-09");
    const u = partsUsed(s, NOW, ZONE);
    expect(u.parts).toEqual([
      { part: "screen.today", times: 7, days: 2, last: "2027-01-10" },
      { part: "voice.call", times: 1, days: 1, last: "2027-01-10" },
    ]);
    expect(u.byDay).toEqual([
      { day: "2027-01-10", parts: { "screen.today": 4, "voice.call": 1 } },
      { day: "2027-01-09", parts: { "screen.today": 3 } },
    ]);
    expect(u.never).toContain("screen.map");
    expect(u.never).not.toContain("screen.today");
  });

  it("a word that is not of the list is never written, and the rest of that sending is", () => {
    const s = fresh();
    const spend = vi.spyOn(s.journal, "spend");
    const of = { [SECRET]: 1, [`screen.${SECRET}`]: 2, __proto__x: 1, "screen.page": 1 };
    expect(takeUses(s, { days: { "2027-01-10": of }, title: SECRET }, NOW, ZONE)).toBe(true);
    expect(spend.mock.calls).toEqual([["2027-01-10", "use:screen.page", 1]]);
    spend.mockRestore();
  });

  it("what is no count is refused whole", () => {
    const s = fresh();
    const late = Object.fromEntries(
      Array.from({ length: USE_DAYS_LATE + 3 }, (_, i) => [
        new Date(NOW - i * DAY).toISOString().slice(0, 10),
        { "screen.page": 1 },
      ]),
    );
    for (const body of [
      null,
      "x",
      {},
      { days: null },
      { days: [] },
      { days: { ayer: { "screen.page": 1 } } },
      { days: { "2027-1-9": { "screen.page": 1 } } },
      { days: { "2027-02-30": { "screen.page": 1 } } },
      { days: { "2027-01-10": null } },
      { days: { "2027-01-10": ["screen.page"] } },
      ...[0, -1, 1.5, "3", null].map((n) => ({
        days: { "2027-01-09": { "screen.page": 1 }, "2027-01-10": { "screen.page": n } },
      })),
      { days: late },
    ])
      expect(takeUses(s, body, NOW, ZONE), JSON.stringify(body)).toBe(false);
    expect(partsUsed(s, NOW, ZONE).parts).toEqual([]);
  });

  it("a day out of reach is left out, one count has a most, and what happens by itself counts once a day", () => {
    const s = fresh();
    takeUses(
      s,
      {
        days: {
          "2026-12-10": { "screen.log": 1 },
          "2026-12-11": { "screen.log": 1 },
          "2027-01-11": { "screen.log": 1 },
          "2027-01-12": { "screen.log": 1 },
          "2027-01-10": { "screen.page": 9_000_000, "widget.desktop": 40 },
        },
      },
      NOW,
      ZONE,
    );
    takeUses(s, { days: { "2027-01-10": { "widget.desktop": 1 } } }, NOW, ZONE);
    usedHere(s, "widget.phone", NOW, ZONE);
    usedHere(s, "widget.phone", NOW, ZONE);
    expect(times(partsUsed(s, NOW + DAY, ZONE))).toEqual({
      "screen.log": 2,
      "screen.page": USE_MOST,
      "widget.desktop": 1,
      "widget.phone": 1,
    });
  });

  it("says ninety days and the last fourteen one by one", () => {
    const s = fresh();
    usedHere(s, "screen.map", NOW - 90 * DAY, ZONE);
    usedHere(s, "screen.page", NOW - 89 * DAY, ZONE);
    usedHere(s, "screen.page", NOW - 14 * DAY, ZONE);
    usedHere(s, "screen.page", NOW - 13 * DAY, ZONE);
    const u = partsUsed(s, NOW, ZONE);
    expect(times(u)).toEqual({ "screen.page": 3 });
    expect(u.never).toContain("screen.map");
    expect(u.byDay.map((d) => d.day)).toEqual(["2026-12-28"]);
  });
});

/** A turn's run, with what it asked of Boni's tools. */
function turn(s: UserStore, id: string, at: number, tools: string[], origin = "turn") {
  s.journal.startRun({ id, turn: id, origin, device: "d_portatil", started: at });
  for (const tool of tools)
    s.audit.record({ at, by: "agent", run: id, tool, decision: "allow", result: { rows: 1 } });
}
/** An automation of someone's and its runs, by what started each. */
function automation(s: UserStore, id: string, by: string, runs: [startedBy: string, n: number][]) {
  s.journal.createAutomation(
    { id, by, created: NOW } as Parameters<UserStore["journal"]["createAutomation"]>[0],
    {
      id,
      name: SECRET,
      trigger: null,
      doc: "{}",
      updated: NOW,
      device: null,
    } as unknown as Parameters<UserStore["journal"]["createAutomation"]>[1],
  );
  for (const [startedBy, n] of runs)
    for (let i = 0; i < n; i++)
      run(s, { id: `${id}-${startedBy}-${i}`, automation: id, startedBy });
}
const run = (
  s: UserStore,
  r: { id: string; automation: string; startedBy: string; test?: boolean; at?: number },
) =>
  s.journal.createAutomationRun({
    version: 1,
    test: false,
    state: "queued",
    trigger: "trigger",
    fields: "{}",
    device: null,
    retryOf: null,
    at: NOW,
    started: null,
    doc: null,
    ...r,
  } as Parameters<UserStore["journal"]["createAutomationRun"]>[0]);

describe("D-199 · what the store already knew", () => {
  it("the chat's turns and the tools they called, the accepted proposals and the connected assistants, from before any app counted", () => {
    const s = fresh();
    turn(s, "t1", NOW - 40 * DAY, ["entities.query", "entities.query", "entities.create"]);
    // A package's function has the name its person gave it.
    turn(s, "t2", NOW, ["entities.query", `${SECRET}.buscar`]);
    turn(s, "p1", NOW, ["entities.create"], "accepted");
    turn(s, "a1", NOW, ["entities.query"], "ambient");
    const assistant = { at: NOW, by: "external" as never, tool: "mcp.search" };
    s.audit.record({ ...assistant, decision: "allow" });
    s.audit.record({ ...assistant, decision: "deny" });
    const u = partsUsed(s, NOW, ZONE);
    expect(u.since).toBeNull();
    expect(times(u)).toEqual({
      "chat.turn": 2,
      "chat.entities.query": 3,
      "chat.entities.create": 1,
      "inbox.accepted": 1,
      "assistant.search": 1,
    });
    expect(JSON.stringify(u)).not.toContain(SECRET);
  });

  it("the automations' real runs by what started them, Boni's own apart, and never one's name", () => {
    const s = fresh();
    automation(s, "aut_1", "user", [
      ["schedule", 3],
      ["user", 1],
      ["situation", 2],
      [SECRET, 1],
    ]);
    automation(s, "aut_2", "preset", [["schedule", 5]]);
    run(s, { id: "prueba", automation: "aut_1", startedBy: "user", test: true });
    const u = partsUsed(s, NOW, ZONE);
    expect(times(u)).toEqual({
      "automation.schedule": 3,
      "automation.user": 1,
      "automation.situation": 2,
      "automation.boni": 5,
    });
    expect(JSON.stringify(u)).not.toMatch(new RegExp(`${SECRET}|aut_`));
    // D-99: an assistant is not told that Boni knows what he is doing.
    expect(JSON.stringify(partsToldToModels(u))).not.toContain("situation");
    expect(times(partsToldToModels(u))).toMatchObject({ "automation.schedule": 3 });
  });

  it("a year of turns, tools and runs is read in a moment", TIMED, () => {
    const s = fresh();
    s.batch(() => {
      for (let i = 0; i < 7000; i++)
        turn(s, `y${i}`, NOW - (i % 365) * DAY, Array(6).fill("entities.query"));
      automation(s, "aut_y", "user", []);
      for (let i = 0; i < 20_000; i++)
        run(s, {
          id: `r${i}`,
          automation: "aut_y",
          startedBy: "schedule",
          at: NOW - (i % 365) * DAY,
        });
      for (let d = 0; d < 365; d++)
        for (const part of ["screen.today", "screen.page", "over.search"] as const)
          usedHere(s, part, NOW - d * DAY, ZONE);
    });
    const t0 = cpu();
    const u = partsUsed(s, NOW, ZONE);
    under(cpu() - t0, 400, "cpu", "the use of a year");
    expect(times(u)["screen.today"]).toBe(90);
    expect(times(u)["chat.turn"]).toBeGreaterThan(1700);
  });
});

describe("D-199 · by the server's door", () => {
  const used = (of = 1) => times(partsUsed(host.store(of), NOW, ZONE));
  it("an app's counts go to its own account, and an assistant reads them with server_measures", async () => {
    const body = { days: { "2027-01-10": { "screen.chat": 2, [SECRET]: 1 } } };
    expect((await call("nadie", "POST", "data/uses", body)).status).toBe(401);
    expect((await call("ana", "POST", "data/uses", { days: 3 })).status).toBe(400);
    expect((await call("ana", "POST", "data/uses", body)).status).toBe(200);
    const said = await call("ana", "POST", "mcp", {
      ...{ jsonrpc: "2.0", id: 1, method: "tools/call" },
      params: { name: "server_measures", arguments: {} },
    });
    const text = said.body.result.content[0].text as string;
    expect(times((JSON.parse(text) as ModelMeasures).used)).toMatchObject({ "screen.chat": 2 });
    expect(text).not.toContain(SECRET);
    const his = (await call("ana", "GET", "data/server/measures")).body as MeasuresView;
    expect(times(his.used)).toMatchObject({ "screen.chat": 2 });
    expect(used(2)).toEqual({});
  });

  it("the phone's widgets and a guest are seen by the server alone, and only when answered", async () => {
    const day = "data/today?day=2027-01-10&tz=Europe%2FMadrid";
    expect((await call("ana", "GET", day)).status).toBe(200);
    expect(used()).not.toHaveProperty("widget.phone");
    for (let i = 0; i < 3; i++)
      expect((await call("ana", "GET", `${day}&widget=1`)).status).toBe(200);
    await call("nadie", "GET", `${day}&widget=1`);
    // Any other route that says so is no widget.
    await call("ana", "GET", "data/types?widget=1");
    const t = typeId("nota");
    expect((await call("berta", "GET", `shared/1/${t}/rows`)).status).toBe(404);
    expect(used()).toMatchObject({ "widget.phone": 1 });
    expect(used()).not.toHaveProperty("share.guest");
    const title = host.store(1).schema().types[t]?.titleField as string;
    expect(
      (await call("ana", "PUT", `shares/${t}/2`, { level: "read", fields: [title] })).status,
    ).toBe(200);
    for (let i = 0; i < 2; i++)
      expect((await call("berta", "GET", `shared/1/${t}/rows`)).status).toBe(200);
    // Counted for whose it is, never for who looked.
    expect(used()).toMatchObject({ "share.guest": 1 });
    expect(used(2)).toEqual({});
  });
});
