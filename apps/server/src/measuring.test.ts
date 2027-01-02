// The server measured by itself (task 247, A-56): what it says, to whom, and that asking neither writes nor stops it.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueSession } from "@boni/identity";
import { clock, TIMED, under } from "@boni/pace";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { CopiesSeen } from "./backups.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { type MeasuresView, type ModelMeasures, measureStore } from "./measures.ts";
import { ServerMeasures } from "./measuring.ts";
import { resetSlowness, SLOW_REQUEST_MS, takeMinute } from "./perf.ts";
import { seed, typeId } from "./seed.test-util.ts";
import { SLOW_DAYS, SlowDays } from "./slowDays.ts";

const ZONE = "Europe/Madrid";
const AT = Date.parse("2026-12-24T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
let dir: string;
let db: Db;
let host: AgentHost;
let days: SlowDays;
let server: Server;
let base: string;
let token: string;

const call = async (path: string, t = token, body?: unknown, at = base) => {
  const r = await fetch(`${at}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${path === "mcp" ? forMcp(db, t) : t}`,
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: await r.json() };
};
const ask = async (name: string, t = token) => {
  const r = await call("mcp", t, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: {} },
  });
  return r.body.result as { content: { text: string }[]; isError: boolean };
};
const listen = async (o: Partial<Parameters<typeof makeServer>[0]>) => {
  const s = makeServer({ db, key: randomBytes(32), feeds: new Feeds(async () => ""), ...o });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return { s, at: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
};
const stop = async (s: Server) => {
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
};
const plan = (tool: string) => ({
  steps: [{ id: "q", op: "call", tool, args: { type: { lit: "nota" } } }],
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-measures-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null, tz: ZONE });
  const store = host.store(1);
  seed(
    store,
    [
      { key: "nota", name: "Nota", folder: "" },
      { key: "consulta", name: "Consultas", folder: "consultas/", ai: "restricted" },
      { key: "sobre", name: "Sobres", folder: "sobres/", ai: "opaque" },
    ],
    {
      "una.md": "Una nota inventada.",
      "dos.md": "Otra nota inventada.",
      // Its size alone would give it away: larger than everything a model may see.
      "consultas/a.md": "x".repeat(400_000),
      "sobres/b.md": "Cerrado, pero dicho.",
    },
  );
  // An attachment, as a closed collection's would be: its size is told to nobody but the owner.
  store.putFile(randomBytes(123_457), "application/pdf");
  for (const [i, tool] of ["entities.query", "no.such.tool"].entries()) {
    store.journal.startRun({
      id: `r${i}`,
      turn: `t${i}`,
      origin: "turn",
      device: "d_portatil",
      started: Date.now() - DAY,
    });
    store.journal.setPlan(`r${i}`, plan(tool));
  }
  days = new SlowDays(null, ZONE);
  days.add({
    work: [{ name: "commit", count: 3, max: 731.4 }],
    held: { ms: 9400, by: "store.ts backupTo ← backups.ts backupStoresNow" },
  });
  mkdirSync(join(dir, "backups"));
  for (const n of ["1-2026-12-23", "1-2026-12-22", "2-2026-12-23"])
    writeFileSync(join(dir, "backups", `user-${n}.db.sealed`), "");
  const seen = new CopiesSeen(join(dir, "backups"));
  seen.put("user-1-2026-12-22.db.sealed", "incomplete", 7);
  const l = await listen({ agent: host, measures: new ServerMeasures(host, days, seen) });
  server = l.s;
  base = l.at;
  token = issueSession(db, "ana", "portatil", { listener: "tailnet" })?.token as string;
});
afterAll(async () => {
  await stop(server);
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("A-56 · the server says its own measures", () => {
  it("says what each thing takes, the turns by engine and what was slow, adding up to the store, and writes nothing", async () => {
    const store = host.store(1);
    const before = { version: store.version(), actions: store.audit.lastAction() };
    const r = await call("data/server/measures");
    expect(r.status).toBe(200);
    const v = r.body as MeasuresView;
    const here = measureStore(store, v.at, ZONE);
    // The person's own view: also what is closed to the models.
    const own = v.size.collections.filter((c) => c.name !== "Extensiones");
    expect(own.map((c) => [c.name, c.records])).toEqual([
      ["Consultas", 1],
      ["Nota", 2],
      ["Sobres", 1],
    ]);
    const s = v.size;
    expect(
      s.collections.reduce((n, c) => n + c.bytes + c.history, 0) +
        s.files.bytes +
        s.calls.bytes +
        s.audit.bytes +
        s.runs.bytes +
        s.rest,
    ).toBe(s.total);
    expect(v.turns).toMatchObject({
      days: 90,
      turns: 2,
      onNew: 2,
      bySteps: { tool: 1 },
      before: {},
    });
    expect(v.slow?.days).toMatchObject([
      {
        work: [{ name: "commit", count: 3, max: 731 }],
        held: [{ name: "store.ts backupTo ← backups.ts backupStoresNow", count: 1, max: 9400 }],
      },
    ]);
    // The account's copies and whether each would come back (A-58).
    expect(v.copies).toEqual([
      { day: "2026-12-23", before: false, state: null, lost: 0 },
      { day: "2026-12-22", before: false, state: "incomplete", lost: 7 },
    ]);
    expect(s.files).toEqual({ count: 1, bytes: here.storage.files.bytes });
    expect(s.files.bytes).toBeGreaterThan(123_000);
    // The thread read what the server's own connection reads.
    expect(v.turns).toMatchObject(here.turns);
    expect(s.total).toBe(here.storage.total);
    expect({ version: store.version(), actions: store.audit.lastAction() }).toEqual(before);
    // The app asks only a server that says it can.
    expect((await call("data/server")).body).toMatchObject({ on: false, measures: true });
  });

  it("an assistant gets nothing of a collection closed to the models: not its name, nor a number that gives it away", async () => {
    const said = await ask("server_measures");
    expect(said.isError).toBe(false);
    const text = said.content[0]?.text as string;
    const v = JSON.parse(text) as ModelMeasures;
    // Only one it may see whole: an opaque one's size says something of its texts, a closed one does not exist.
    expect(v.size.collections.map((c) => c.name)).toEqual(["Nota"]);
    const { storage } = measureStore(host.store(1), Date.now(), ZONE);
    const closed = storage.types.find((t) => t.type === typeId("consulta"));
    expect(closed?.bytes).toBeGreaterThan(400_000);
    // The files are nobody's in particular: how many there are would say one was attached to a closed one.
    for (const secret of ["onsulta", "Sobres", ...[closed?.bytes, storage.files.bytes].map(String)])
      expect(text).not.toContain(secret);
    // What is left over is one number for all that is not listed, said so in the tool's own words.
    expect(Object.keys(v.size).sort()).toEqual(
      ["audit", "calls", "collections", "rest", "runs", "total"].sort(),
    );
    expect(v.size.rest).toBeGreaterThan(400_000 + 123_457);
    // Where the history's move is (docs/datos.md §6.2), in counts.
    expect(v.history).toMatchObject({ phase: "facts", found: 0, bad: 0, stopped: false });
    // The copies, but not how many files one lacks.
    expect(v.copies).toEqual([
      { day: "2026-12-23", before: false, state: null },
      { day: "2026-12-22", before: false, state: "incomplete" },
    ]);
    expect(v.slow).toMatchObject({
      since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      days: [{ work: [{ name: "commit", last: expect.stringMatching(/Z$/) }] }],
    });
    // Nor that Boni records where he is (D-99): a slow request of it, or its code holding the server, is not said.
    days.add({
      work: [{ name: "GET /api/observations/segments", count: 2, max: 4100 }],
      held: { ms: 900, by: "observations.ts usage ← service.ts view ← http.ts api" },
    });
    expect(JSON.stringify((await call("data/server/measures")).body)).toContain("observations");
    const later = (await ask("server_measures")).content[0]?.text as string;
    expect(later).toContain("commit");
    expect(later).not.toContain("observations");
    // Closed while it was being measured, or between two askings within the minute: the levels are read at the end.
    host.store(1).setAiAccess(typeId("nota"), "restricted", "user:portatil");
    try {
      const after = (await ask("server_measures")).content[0]?.text as string;
      expect(JSON.parse(after).size.collections).toEqual([]);
      expect(after).not.toContain('"Nota"');
    } finally {
      host.store(1).setAiAccess(typeId("nota"), "visible", "user:portatil", { unlock: true });
    }
  });

  it("a session that may only read asks for it; a device that is not personal, nobody and the public entry do not", async () => {
    const reader = issueSession(db, "ana", "lector", { listener: "tailnet", scope: ["read"] })
      ?.token as string;
    expect((await ask("server_measures", reader)).isError).toBe(false);
    expect((await call("data/server/measures", "nada")).status).toBe(401);
    const shared = issueSession(db, "ana", "tele", { listener: "tailnet", kind: "tv" });
    expect(shared?.device.trust).toBe("shared");
    for (const path of ["data/server/measures", "mcp"])
      expect((await call(path, shared?.token, path === "mcp" ? {} : undefined)).status).toBe(403);
    const open = await listen({ agent: host, listener: "public" });
    expect((await call("data/server/measures", token, undefined, open.at)).status).toBe(404);
    await stop(open.s);
    // Without a store there is nothing to measure, and it says so before anyone asks.
    const bare = await listen({});
    expect((await call("data/server", token, undefined, bare.at)).body.measures).toBe(false);
    expect((await call("data/server/measures", token, undefined, bare.at)).status).toBe(503);
    await stop(bare.s);
  });

  it("one reading at a time whoever asks, the same for a minute; one that fails is tried again", async () => {
    const m = new ServerMeasures(host);
    const now = Date.now();
    const [a, b] = await Promise.all([m.of(1, now), m.of(1, now + 5)]);
    expect(b).toBe(a);
    expect(await m.of(1, now + 30_000)).toBe(a);
    expect((await m.of(1, now + 61_000)).at).toBe(now + 61_000);
    let path = join(dir, "users", "none.db");
    const lost = new ServerMeasures({
      store: (n) => host.store(n),
      storePath: () => path,
      tz: ZONE,
    });
    await expect(lost.of(1)).rejects.toThrow();
    // A file that is not there is not made by looking for it.
    expect(existsSync(path)).toBe(false);
    path = host.storePath(1);
    expect((await lost.of(1)).storage.total).toBeGreaterThan(0);
    await Promise.all([m.close(), lost.close()]);
  });

  it("waiting for the measures is not the server being slow, asked by the app or by an assistant", async () => {
    const measures = new ServerMeasures(host, days);
    const of = measures.of.bind(measures);
    measures.of = async (account, now) => {
      await new Promise((r) => setTimeout(r, SLOW_REQUEST_MS + 50));
      return of(account, now);
    };
    const l = await listen({ agent: host, measures });
    resetSlowness();
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "server_measures", arguments: {} },
    };
    const both = await Promise.all([
      call("data/server/measures", token, undefined, l.at),
      call("mcp", token, body, l.at),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    await stop(l.s);
    expect(
      (takeMinute(0)?.work ?? []).map((w) => w.name).filter((n) => /mcp|measures/.test(n)),
    ).toEqual([]);
  });

  it("answers others while it measures a year of turns", TIMED, async () => {
    const store = host.store(1);
    store.batch(() => {
      for (let i = 0; i < 7000; i++) {
        const id = `y${i}`;
        store.journal.startRun({
          id,
          turn: id,
          origin: "turn",
          device: "d_portatil",
          started: Date.now() - (i % 89) * DAY,
        });
        store.journal.setPlan(id, plan("entities.query"));
      }
    });
    let worst = 0;
    let last = clock();
    const beat = setInterval(() => {
      const t = clock();
      worst = Math.max(worst, t - last);
      last = t;
    }, 5);
    const m = new ServerMeasures(host);
    const got = await m.of(1);
    clearInterval(beat);
    expect(got.turns.turns).toBe(7002);
    // On the server's own thread it would be held for the whole reading.
    under(worst, 150, "clock", "the longest nobody was answered while measuring");
    await m.close();
  });
});

describe("A-56 · what was slow is kept some days, also across a restart", () => {
  const minute = (name: string, max: number) => ({
    work: [{ name, count: 1, max }],
    held: null,
  });
  it("adds up each day by name, forgets the oldest days and goes on after a restart", () => {
    const path = join(dir, "slow.json");
    const a = new SlowDays(path, ZONE, AT);
    expect(a.view(AT)).toEqual({ since: AT, days: [] });
    a.add(minute("GET /api/export", 2000), AT);
    a.add({ work: [{ name: "wal checkpoint", count: 1, max: 400, beside: true }], held: null }, AT);
    a.add({ ...minute("GET /api/export", 1500), held: { ms: 700, by: null } }, AT + 60_000);
    // A server started again reads the file, and midnight is the server's zone's.
    const b = new SlowDays(path, ZONE, AT + DAY);
    b.add(minute("commit", 300), Date.parse("2026-12-24T23:30:00Z"));
    expect(b.view(AT + DAY)).toEqual({
      since: AT,
      days: [
        {
          day: "2026-12-25",
          work: [{ name: "commit", count: 1, max: 300, last: Date.parse("2026-12-24T23:30:00Z") }],
          held: [],
        },
        {
          day: "2026-12-24",
          work: [
            { name: "GET /api/export", count: 2, max: 2000, last: AT + 60_000 },
            { name: "wal checkpoint", count: 1, max: 400, last: AT, beside: true },
          ],
          held: [{ name: "unknown", count: 1, max: 700, last: AT + 60_000 }],
        },
      ],
    });
    // The window passes with the days, also when nothing new is slow.
    const late = AT + SLOW_DAYS * DAY;
    expect(b.view(late).days.map((d) => d.day)).toEqual(["2026-12-25"]);
    b.add(minute("commit", 300), late);
    expect(JSON.parse(readFileSync(path, "utf8")).days).toHaveLength(2);
  });

  it("stays small whatever is slow, and starts again from a file it cannot read", () => {
    const path = join(dir, "broken.json");
    writeFileSync(path, '{"since": 1, "days": [{"day":');
    const said: string[] = [];
    const s = new SlowDays(path, ZONE, AT, (l) => said.push(l));
    expect(s.view(AT)).toEqual({ since: AT, days: [] });
    for (let i = 0; i < 60; i++) s.add(minute(`GET /api/${i}`, 1000 + i), AT);
    const work = s.view(AT).days[0]?.work ?? [];
    expect(work).toHaveLength(40);
    expect(work[0]?.name).toBe("GET /api/59");
    // Nowhere to write: said once, and it goes on in memory.
    const none = new SlowDays(join(dir, "no", "slow.json"), ZONE, AT, (l) => said.push(l));
    none.add(minute("commit", 300), AT);
    expect(none.view(AT).days).toHaveLength(1);
    expect(said).toHaveLength(1);
  });
});
