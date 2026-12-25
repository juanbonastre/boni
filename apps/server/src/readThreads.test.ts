// The long reads done by other threads while the server answers (docs/datos.md DT-36, A-59): the same answers, nothing of them read on the server's own connection, and what happens when a thread is not there, ends or is left halfway.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TypeDef } from "@boni/entities";
import { readZip } from "@boni/export";
import { issueSession } from "@boni/identity";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { resetSlowness } from "./perf.ts";
import { ReadThreads, TooHeavy } from "./readThreads.ts";
import { seed, typeId } from "./seed.test-util.ts";

let dir: string;
let db: Db;
let host: AgentHost;
let store: UserStore;
let reads: ReadThreads;
/** The server with the thread that stays, and one without it: what each says has to be the same. */
let withThread: { s: Server; at: string };
let alone: { s: Server; at: string };
let token: string;
const bytes = randomBytes(24_000_000);
let sha = "";
const said: string[] = [];

const listen = async (o: { reads?: ReadThreads }) => {
  const s = makeServer({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    agent: host,
    ...o,
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return { s, at: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
};
const headers = () => ({ authorization: `Bearer ${token}` });
const rows = async (at: string, type: string, more = "") => {
  const r = await fetch(`${at}/api/data/types/${type}/rows${more}`, { headers: headers() });
  return { status: r.status, body: await r.json() };
};
const mcp = async (at: string, name: string, args: Record<string, unknown>) => {
  const r = await fetch(`${at}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${forMcp(db, token)}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  return ((await r.json()) as { result: { content: { text: string }[]; isError: boolean } }).result;
};
/** The thread that stays has loaded its code. */
const ready = (r: ReadThreads) =>
  vi.waitFor(
    async () =>
      expect(await r.ask(1, { read: "rows", type: typeId("nota"), after: null })).toBeTruthy(),
    { timeout: 30_000, interval: 50 },
  );
/** What this server read of whole collections on its own connection. */
const watched = () => {
  const spies = [vi.spyOn(store, "list"), vi.spyOn(store, "entities")];
  return () => spies.reduce((n, s) => n + s.mock.calls.length, 0);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-reads-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      { key: "nota", name: "Nota", folder: "" },
      { key: "consulta", name: "Consultas", folder: "consultas/", ai: "restricted" },
      { key: "sobre", name: "Sobres", folder: "sobres/", ai: "opaque" },
    ],
    {
      "una.md": "Una nota inventada.",
      "dos.md": "Otra nota inventada, que nombra a [[una]].",
      "consultas/a.md": "Solo para su dueño.",
      "sobres/b.md": "Cerrado, pero dicho.",
    },
  );
  // An attachment larger than what the sockets of a download keep on their way.
  sha = store.putFile(bytes, "application/pdf");
  const t = store.schema().types[typeId("nota")] as TypeDef;
  const field = {
    id: "f_adjunto",
    key: "adjunto",
    name: "Adjunto",
    type: "file" as const,
    label: t.label,
  };
  store.applySchema({ op: "add_field", type: t.id, field }, { actor: "user" });
  const id = store.list(t.id)[0]?.entity.id as string;
  store.update(id, { f_adjunto: { value: sha, label: t.label } }, { actor: "user" });
  reads = new ReadThreads(host, (l) => said.push(l));
  reads.start();
  withThread = await listen({ reads });
  alone = await listen({});
  token = issueSession(db, "ana", "portatil", { listener: "tailnet" })?.token as string;
  await ready(reads);
}, 60_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  for (const { s } of [withThread, alone]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await reads.close();
  host.close();
  db.close();
  resetSlowness();
  rmSync(dir, { recursive: true, force: true });
});

describe("DT-36 · long reads beside the server", () => {
  it("DT-36, A-59 · a collection's rows and an assistant's query, search and read by title are what the server reads by itself, and it reads none of them", async () => {
    const here = await rows(alone.at, typeId("nota"));
    const asked: [string, Record<string, unknown>][] = [
      ["query", { collection: "Nota" }],
      ["query", { collection: "Nota", limit: 1, offset: 1 }],
      ["query", { collection: "Sobres" }],
      ["search", { query: "inventada" }],
      ["search", { query: "dueño" }],
      ["read", { collection: "Nota", title: "una" }],
      // Refused with the same words.
      ["query", { collection: "Consultas" }],
      ["query", { collection: "Nota", filter: [{ property: "No está", op: "empty" }] }],
      ["read", { collection: "Nota", title: "ninguna" }],
      ["search", {}],
    ];
    const byItself = [];
    for (const [tool, args] of asked) byItself.push(await mcp(alone.at, tool, args));
    const kept = () =>
      store.audit
        .actions({ limit: asked.length })
        .map(({ target, tool, result }) => ({ target, tool, result }));
    const audited = kept();
    const seen = [
      ...store.audit
        .accessOf(store.audit.actions({ limit: asked.length }).map((a) => a.seq))
        .values(),
    ];

    const reading = watched();
    const there = await rows(withThread.at, typeId("nota"));
    const byThread = [];
    for (const [tool, args] of asked) byThread.push(await mcp(withThread.at, tool, args));
    expect(reading()).toBe(0);
    // Who has seen a row, and when, is each reading's own.
    const same = (v: unknown) =>
      JSON.parse(JSON.stringify(v, (k, x) => (k === "seenAt" || k === "viewers" ? null : x)));
    expect(same(there)).toEqual(same(here));
    expect(there.body.rows).toHaveLength(2);
    expect(byThread).toEqual(byItself);
    expect(byItself.map((r) => r.isError)).toEqual([
      ...Array(6).fill(false),
      ...Array(4).fill(true),
    ]);
    // The audit says the same of both: the call, how it went and what of the owner's went to the model.
    expect(kept()).toEqual(audited);
    expect([
      ...store.audit
        .accessOf(store.audit.actions({ limit: asked.length }).map((a) => a.seq))
        .values(),
    ]).toEqual(seen);
    expect(seen.flat().length).toBeGreaterThan(3);
  });

  it("DT-36 · what was written a moment before is there, a collection made now too, and one closed now to the models is closed", async () => {
    const t = typeId("nota");
    for (let i = 0; i < 5; i++) {
      const made = await fetch(`${withThread.at}/api/data/types/${t}/rows`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          values: { [store.schema().types[t]?.titleField ?? ""]: `Nueva ${i}` },
        }),
      });
      const { row } = (await made.json()) as { row: { id: string } };
      const { body } = await rows(withThread.at, t);
      expect(body.rows.map((r: { id: string }) => r.id)).toContain(row.id);
      expect(body.version).toBe(store.version());
    }
    const type = store.schema().types[t];
    if (!type) throw new Error("no type");
    store.applySchema(
      { op: "create_type", type: { ...type, id: "t_recien", key: "recien", name: "Recién" } },
      { actor: "user" },
    );
    expect((await rows(withThread.at, "t_recien")).body.rows).toEqual([]);
    expect((await mcp(withThread.at, "query", { collection: "Recién" })).isError).toBe(false);
    store.setAiAccess("t_recien", "restricted", "portatil");
    expect((await mcp(withThread.at, "query", { collection: "Recién" })).content[0]?.text).toMatch(
      /no collection/,
    );
    // One that is not there is refused as ever.
    expect(await rows(withThread.at, "t_ninguna")).toEqual(await rows(alone.at, "t_ninguna"));
  });

  it("A-59 · until the thread is ready, and once it has ended or answers nothing, the server reads by itself and nobody gets an error", async () => {
    const lines: string[] = [];
    const own = new ReadThreads(host, (l) => lines.push(l));
    const l = await listen({ reads: own });
    try {
      // The first asking starts it: this one is answered without it.
      expect((await rows(l.at, typeId("nota"))).status).toBe(200);
      await ready(own);
      // Ended in the middle of a read: whoever waits is answered.
      const asked = own.ask(1, { read: "rows", type: typeId("nota"), after: null });
      const thread = (own as unknown as { worker: { terminate(): Promise<number> } }).worker;
      const going = rows(l.at, typeId("nota"));
      void thread.terminate();
      expect((await going).status).toBe(200);
      await asked;
      await vi.waitFor(() => expect(lines).toEqual([expect.stringMatching(/reads by itself/)]));
      // And after it, without starting another at once.
      const reading = watched();
      expect((await mcp(l.at, "query", { collection: "Nota" })).isError).toBe(false);
      expect(reading()).toBeGreaterThan(0);
      expect((own as unknown as { worker: unknown }).worker).toBeNull();
    } finally {
      l.s.closeAllConnections();
      await new Promise((r) => l.s.close(r));
      await own.close();
    }
  });

  it("DT-36 · the export is made by its thread, whole, as the store is at one moment; its files are kept meanwhile", async () => {
    const t = typeId("nota");
    const reading = watched();
    const r = await fetch(`${withThread.at}/api/export?log=1`, { headers: headers() });
    expect(store.files.held()).toBe(true);
    expect(r.headers.get("content-type")).toBe("application/zip");
    const zip = readZip(Buffer.from(await r.arrayBuffer()));
    expect(reading()).toBe(0);
    expect(Buffer.compare(zip.get(`files/${sha}`) as Buffer, bytes)).toBe(0);
    const lines = String(zip.get("json/nota.ndjson")).trim().split("\n");
    expect(lines).toHaveLength(store.count(t));
    expect(String(zip.get("log.ndjson")).trim().split("\n")).toHaveLength(store.version());
    await vi.waitFor(() => expect(store.files.held()).toBe(false));
  });

  it("A-59 · an export nobody goes on downloading ends its thread and lets the files go; one that cannot be made is an error, and one cut is not taken for whole", async () => {
    const threads = (reads as unknown as { long: Set<{ terminate(): Promise<number> }> }).long;
    const open = () =>
      new Promise<import("node:http").IncomingMessage>((ok, no) => {
        get(`${withThread.at}/api/export`, { headers: headers() }, ok).on("error", no);
      });
    // Paused after its first bytes, more than the sockets hold still to come: then closed.
    const left = await open();
    expect(threads.size).toBe(1);
    left.destroy();
    await vi.waitFor(() => expect([threads.size, store.files.held()]).toEqual([0, false]));

    const cut = await open();
    for (const w of threads) void w.terminate();
    const ended = await new Promise<string>((ok) => {
      cut.on("error", () => ok("cut"));
      cut.on("end", () => ok("whole"));
      cut.resume();
    });
    expect(ended).toBe("cut");
    await vi.waitFor(() => expect([threads.size, store.files.held()]).toEqual([0, false]));

    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(host, "storePath").mockReturnValue(join(dir, "users", "none.db"));
    const none = await fetch(`${withThread.at}/api/export`, { headers: headers() });
    expect([none.status, await none.json()]).toEqual([500, { error: "server" }]);
    expect(store.files.held()).toBe(false);
  });

  it("A-59 · while an export is halfway the server reads and writes as ever, and nothing written then is in it, nor in its log", async () => {
    const t = typeId("nota");
    const open = await new Promise<import("node:http").IncomingMessage>((ok, no) => {
      get(`${withThread.at}/api/export?log=1`, { headers: headers() }, ok).on("error", no);
    });
    const [version, count] = [store.version(), store.count(t)];
    const made = await fetch(`${withThread.at}/api/data/types/${t}/rows`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        values: { [store.schema().types[t]?.titleField ?? ""]: "Entretanto" },
      }),
    });
    expect(made.ok).toBe(true);
    expect((await rows(withThread.at, t)).body.rows).toHaveLength(count + 1);
    expect(store.files.held()).toBe(true);
    const got: Buffer[] = [];
    for await (const c of open) got.push(c as Buffer);
    const zip = readZip(Buffer.concat(got));
    const lines = (f: string) => String(zip.get(f)).trim().split("\n");
    expect(lines("json/nota.ndjson")).toHaveLength(count);
    expect(lines("log.ndjson")).toHaveLength(version);
  });

  it("A-59 · an export whose download stops without closing is cut, and its thread and its files let go", async () => {
    const own = new ReadThreads(host, () => {}, 300);
    const l = await listen({ reads: own });
    try {
      const stuck = await new Promise<import("node:http").IncomingMessage>((ok, no) => {
        get(`${l.at}/api/export`, { headers: headers() }, ok).on("error", no);
      });
      stuck.on("error", () => {});
      expect(store.files.held()).toBe(true);
      await vi.waitFor(() => expect(store.files.held()).toBe(false), { timeout: 10_000 });
      expect((own as unknown as { long: Set<unknown> }).long.size).toBe(0);
    } finally {
      l.s.closeAllConnections();
      await new Promise((r) => l.s.close(r));
      await own.close();
    }
  });

  it("A-59 · a read too large for the thread fails alone, said and audited, and is not tried on the server while there is no thread; the others are", async () => {
    const own = new ReadThreads(host, () => {});
    const l = await listen({ reads: own });
    const t = typeId("nota");
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await ready(own);
      const inside = own as unknown as { worker: object; end(w: object, e: Error): void };
      const first = own.ask(1, { read: "rows", type: t, after: null });
      const second = own.ask(1, {
        read: "mcp",
        tool: "query",
        args: { collection: "Nota" },
        now: 0,
        tz: "UTC",
        device: "lector",
      });
      const failed = expect(first).rejects.toBeInstanceOf(TooHeavy);
      const full = Object.assign(new Error("out of memory"), { code: "ERR_WORKER_OUT_OF_MEMORY" });
      inside.end(inside.worker, full);
      await failed;
      expect(await second).toBeNull();

      const reading = watched();
      expect((await rows(l.at, t)).status).toBe(500);
      expect(reading()).toBe(0);
      expect((await mcp(l.at, "query", { collection: "Nota" })).isError).toBe(false);
      (own as unknown as { heavy: Set<string> }).heavy.add(
        JSON.stringify([1, "query", "Nota", "portatil"]),
      );
      expect(await mcp(l.at, "query", { collection: "Nota" })).toMatchObject({
        isError: true,
        content: [{ text: expect.stringMatching(/too large/) }],
      });
      expect(store.audit.actions({ limit: 1 })[0]).toMatchObject({
        tool: "mcp.query",
        result: { error: expect.stringMatching(/too large/) },
      });
    } finally {
      l.s.closeAllConnections();
      await new Promise((r) => l.s.close(r));
      await own.close();
    }
  });

  it("DT-36 · «Comprobar registro» reads the whole log on its thread, and says what the server would", async () => {
    const own = store.audit.verify();
    const here = vi.spyOn(store.audit, "verify");
    const r = await fetch(`${withThread.at}/api/data/audit/verify`, { headers: headers() });
    const got = (await r.json()) as typeof own;
    expect(got).toMatchObject({ ok: true, ops: own.ops });
    expect(got.actions).toBeGreaterThanOrEqual(own.actions);
    expect(here).not.toHaveBeenCalled();
  });

  it("A-59 · on a store that a newer server has opened, the threads read as ever: «Comprobar registro» answers, and so does the one that stays", async () => {
    const file = new DatabaseSync(join(dir, "users", "1.db"));
    const { user_version: v } = file.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    const own = new ReadThreads(host, (l) => said.push(l));
    try {
      file.exec(`PRAGMA user_version = ${v + 1}`);
      const r = await fetch(`${withThread.at}/api/data/audit/verify`, { headers: headers() });
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ ok: true });
      own.start();
      await ready(own);
    } finally {
      await own.close();
      file.exec(`PRAGMA user_version = ${v}`);
      file.close();
    }
  });
});
