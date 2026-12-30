import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueSession } from "@boni/identity";
import { timeouts } from "@boni/pace";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { ServerUpdate } from "./update.ts";

/** How long a wait lasts before it fails: as long as this machine's load asks for, never a fixed 5 s (T-11). */
const WAIT = timeouts().testTimeout / 2;

/** A-51, the server's side: what it shows of its update and how it asks for one; it can install nothing. */
const PASSWORD = "una contraseña larga de ejemplo";
const COMMIT = "a".repeat(40);
const RELEASE = {
  version: "0.8.10",
  commit: COMMIT,
  date: "2026-12-23",
  needs: "- X",
  ci: "green",
};
const GOOD = { version: "0.8.10", commit: COMMIT, code: "123456" };
let dir: string;
let shared: string;
let db: Db;
let base: string;
let token: string;
let servers: ReturnType<typeof makeServer>[];

const tell = (name: string, v: unknown) =>
  writeFileSync(join(shared, "out", `${name}.json`), JSON.stringify(v));
const asked = () => join(shared, "in", "request.json");
/** The piece outside, for one request: it reads it and takes it away. */
const taken = async (): Promise<Record<string, string>> => {
  await vi.waitFor(() => expect(existsSync(asked())).toBe(true), { timeout: WAIT, interval: 10 });
  const mode = statSync(asked()).mode & 0o777;
  const q = JSON.parse(readFileSync(asked(), "utf8"));
  rmSync(asked());
  return { ...q, mode: mode.toString(8) };
};
const call = async (method: string, path: string, body?: unknown, t = token, at = base) => {
  const r = await fetch(`${at}/api/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${path === "mcp" ? forMcp(db, t) : t}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: await r.json() };
};
const listen = async (opts: Partial<Parameters<typeof makeServer>[0]>) => {
  const s = makeServer({ db, key: randomBytes(32), feeds: new Feeds(async () => ""), ...opts });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};

beforeAll(async () => {
  servers = [];
  dir = mkdtempSync(join(tmpdir(), "boni-server-update-"));
  shared = join(dir, "update");
  for (const d of ["in", "out"]) mkdirSync(join(shared, d), { recursive: true });
  db = openDb(join(dir, "db.sqlite"));
  addUser(db, "elena", PASSWORD);
  base = await listen({ update: new ServerUpdate(shared, 400) });
  const r = await call("POST", "login", { user: "elena", password: PASSWORD, device: "movil" }, "");
  token = r.body.token;
});
afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  for (const f of readdirSync(join(shared, "out"))) rmSync(join(shared, "out", f));
  tell("available", { at: 5, current: "0.8.9", release: RELEASE, error: null });
});

describe("A-51 · the server asks for its update and installs nothing", () => {
  it("says the version running, the newer one published, and how the last update went, never its log", async () => {
    tell("run", {
      id: "x",
      version: "0.8.9",
      previous: "0.8.8",
      phase: "done",
      outcome: "installed",
      reason: null,
      detail: "line of the log",
      startedAt: 1,
      endedAt: 2,
    });
    const r = await call("GET", "data/server");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ on: true, current: "0.8.9", release: RELEASE, lookedAt: 5 });
    expect(r.body.run).toMatchObject({ outcome: "installed", previous: "0.8.8" });
    expect(JSON.stringify(r.body)).not.toContain("line of the log");
    // 0.8.10 is newer than 0.8.9 (numbers, not text), and never offered over itself or a newer one.
    for (const current of ["0.8.10", "0.9.0", "1.0.0"]) {
      tell("available", { at: 5, current, release: RELEASE, error: null });
      expect((await call("GET", "data/server")).body.release).toBe(null);
    }
  });

  it("A-52 · says the desktop apps' versions of its own release, also where the server is updated by hand", async () => {
    const version = (app: string) =>
      JSON.parse(readFileSync(new URL(`../../${app}/package.json`, import.meta.url), "utf8"))
        .version;
    const desktop = { boni: version("boni-desktop"), calendar: version("calendar-desktop") };
    expect(new ServerUpdate(null).view()).toMatchObject({ on: false, desktop });
  });

  it("leaves the version he saw and his code for the piece outside, for its owner's eyes, and gives its id", async () => {
    const [q, r] = await Promise.all([taken(), call("POST", "data/server/install", GOOD)]);
    expect(q).toMatchObject({ ask: "install", ...GOOD, mode: "600" });
    expect(r).toMatchObject({ status: 200, body: { id: q.id } });
    const [look] = await Promise.all([taken(), call("POST", "data/server/look", {})]);
    expect(look).toMatchObject({ ask: "look" });
    expect(look.code).toBeUndefined();
  });

  it("a request nobody takes goes away and is said: a code is never left to be used later", async () => {
    expect(await call("POST", "data/server/install", GOOD)).toMatchObject({
      status: 409,
      body: { error: "update-nobody" },
    });
    expect(readdirSync(join(shared, "in"))).toEqual([]);
  });

  it("refuses another version than the one published, a bad code, and a second one while one goes on", async () => {
    const error = async (b: unknown) => (await call("POST", "data/server/install", b)).body.error;
    expect(await error({ ...GOOD, commit: "b".repeat(40) })).toBe("update-changed");
    expect(await error({ ...GOOD, version: "0.8.10 && reboot" })).toBe("bad-request");
    expect(await error({ ...GOOD, code: "12345" })).toBe("update-code");
    expect(await error({})).toBe("bad-request");
    tell("run", {
      id: "x",
      version: "0.8.10",
      previous: "0.8.9",
      phase: "building",
      outcome: null,
      startedAt: 1,
    });
    expect(await error(GOOD)).toBe("update-running");
    expect(readdirSync(join(shared, "in"))).toEqual([]);
  });

  it("is only for a personal device with a session, only on the tailnet, and off where there is no such piece", async () => {
    expect((await call("GET", "data/server", undefined, "nobody")).status).toBe(401);
    expect((await call("POST", "data/server/install", GOOD, "nobody")).status).toBe(401);
    db.prepare("UPDATE devices SET trust = 'shared'").run();
    expect(await call("GET", "data/server")).toMatchObject({ status: 403 });
    expect(await call("POST", "data/server/install", GOOD)).toMatchObject({ status: 403 });
    db.prepare("UPDATE devices SET trust = 'personal'").run();
    const open = await listen({ update: new ServerUpdate(shared, 400), listener: "public" });
    for (const [m, p] of [
      ["GET", "data/server"],
      ["POST", "data/server/look"],
      ["POST", "data/server/install"],
    ] as const)
      expect((await call(m, p, m === "GET" ? undefined : GOOD, token, open)).status).toBe(404);
    const byHand = await listen({});
    expect((await call("GET", "data/server", undefined, token, byHand)).body).toMatchObject({
      on: false,
      release: null,
    });
    expect((await call("POST", "data/server/install", GOOD, token, byHand)).body.error).toBe(
      "update-off",
    );
  });
});

describe("A-51 · an assistant asks for the update through the MCP, with the owner's code of that moment", () => {
  let host: AgentHost;
  let mcp: string;
  let seen: string;
  const NOW = { id: "x", version: "0.8.10", previous: "0.8.9", startedAt: 1, endedAt: null };
  const tool = async (name: string, args: unknown = {}, t = token, at = mcp) => {
    const r = await call(
      "POST",
      "mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      t,
      at,
    );
    const { content, isError } = r.body.result;
    seen += content[0].text;
    return isError ? { error: content[0].text } : JSON.parse(content[0].text);
  };
  const ASK = { version: "0.8.10", code: "123456" };
  /** The piece outside: takes the request and says how it goes, as agent-sudo answers. */
  const piece = async (said: Record<string, unknown>) => {
    const q = await taken();
    tell("run", { ...NOW, id: q.id, phase: "code", outcome: null, reason: null });
    tell("run", { ...NOW, id: q.id, reason: null, ...said });
    return q;
  };
  const refused = { phase: "done", outcome: "refused", reason: "code", endedAt: 2 };

  beforeEach(async () => {
    seen = "";
    host ??= new AgentHost({ dataDir: join(dir, "agent"), providers: null });
    mcp = await listen({ agent: host, update: new ServerUpdate(shared, 400) });
  });
  afterAll(() => host.close());

  it("says what runs, what is published and how the last one ended, also asked again after the server stopped", async () => {
    tell("run", {
      ...NOW,
      phase: "done",
      outcome: "rolled-back",
      reason: "did-not-start",
      endedAt: 2,
    });
    const now = await tool("server_status");
    expect(now).toMatchObject({
      running: "0.8.9",
      newer: RELEASE,
      last_update: { version: "0.8.10", outcome: "rolled-back", reason: "did-not-start" },
    });
    const after = await listen({ agent: host, update: new ServerUpdate(shared, 400) });
    expect(await tool("server_status", {}, token, after)).toEqual(now);
    const [asked, looked] = await Promise.all([
      taken().then((q) => {
        tell("available", { at: 9, current: "0.8.9", release: RELEASE, error: null });
        return q;
      }),
      tool("server_status", { look: true }),
    ]);
    expect(asked).toMatchObject({ ask: "look" });
    expect(looked.looked).toBe(new Date(9).toISOString());
  });

  it("asks for the published version with the code, says once it is good that it goes on, and keeps the code nowhere", async () => {
    const [q, r] = await Promise.all([
      piece({ phase: "checking", outcome: null }),
      tool("server_update", ASK),
    ]);
    expect(q).toMatchObject({ ask: "install", ...GOOD, mode: "600" });
    expect(r).toMatchObject({ asked: "0.8.10", last_update: { phase: "checking", outcome: null } });
    // Not in the audit nor in any file of the server's: the only copy was the request, taken away.
    const audit = host.store(1).audit.actions({ limit: 50 });
    expect(audit.some((a) => a.tool === "mcp.server_update")).toBe(true);
    expect(JSON.stringify(audit) + seen).not.toContain("123456");
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    );
    expect(files.length).toBeGreaterThan(3);
    for (const f of files)
      expect(readFileSync(join(f.parentPath, f.name)).includes("123456"), f.name).toBe(false);
  });

  it("without a good code nothing is installed, and an assistant has two tries an hour, not the owner's five", async () => {
    for (const code of ["", "12345", "ninguno"])
      expect((await tool("server_update", { ...ASK, code })).error).toMatch(/^code/);
    expect((await tool("server_update", { version: "0.8.10" })).error).toMatch(/^code/);
    expect(existsSync(asked())).toBe(false);
    for (let i = 0; i < 2; i++) {
      const [, r] = await Promise.all([piece(refused), tool("server_update", ASK)]);
      expect(r.error).toMatch(/^the code was not good: nothing was installed/);
    }
    expect((await tool("server_update", ASK)).error).toMatch(/^too many codes were not good/);
    expect(existsSync(asked())).toBe(false);
    // His own way goes on.
    const [q, own] = await Promise.all([taken(), call("POST", "data/server/install", GOOD)]);
    expect([own.status, own.body.id]).toEqual([200, q.id]);
  });

  it("a code given in another's place or under another name is not in the audit either", async () => {
    await tool("server_update", { version: "123456", code: "0.8.10" });
    await tool("server_update", { version: "0.8.10", otp: "123456", codigo: 123456 });
    const audit = host.store(1).audit.actions({ limit: 50 });
    expect(audit.filter((a) => a.tool === "mcp.server_update").length).toBeGreaterThan(1);
    expect(JSON.stringify(audit) + seen).not.toContain("123456");
  });

  it("an update that did not begin is an error, and one not known yet is not said to go on", async () => {
    for (const [said, why] of [
      [{ outcome: "nothing-changed", reason: "too-many-codes" }, /^too many codes were not good/],
      [{ outcome: "nothing-changed", reason: "busy" }, /^another update is under way/],
      [{ outcome: "nothing-changed", reason: "failed" }, /^nothing was installed.*\(failed\)$/],
      [{ outcome: "broken", reason: "did-not-start" }, /ended as broken.*on its machine first$/],
    ] as const) {
      const [, r] = await Promise.all([
        piece({ phase: "done", endedAt: 2, ...said }),
        tool("server_update", ASK),
      ]);
      expect(r.error).toMatch(why);
    }
    // None of them was a code that was not good, so the two tries are still there; one with no answer counts.
    const update = new ServerUpdate(shared, 400);
    const quiet = async () => {
      const [, r] = await Promise.all([
        piece({ phase: "code", outcome: null }),
        update.installFor("0.8.10", "123456", 300),
      ]);
      expect(r).toMatchObject({ phase: "code", outcome: null });
      tell("run", { ...NOW, phase: "done", outcome: "nothing-changed", reason: "failed" });
    };
    await quiet();
    await quiet();
    await expect(update.installFor("0.8.10", "123456")).rejects.toThrow("too-many-codes");
  });

  it("only the published version with its tests passed: another, an older one, one with red tests or none is never asked for", async () => {
    for (const [release, version, why] of [
      [RELEASE, "0.8.11", /^that is not the version published now/],
      [RELEASE, "0.8.8", /^that is not the version published now/],
      [{ ...RELEASE, ci: "red" }, "0.8.10", /tests of that version failed/],
      [{ ...RELEASE, ci: "running" }, "0.8.10", /have not finished/],
      [null, "0.8.10", /^there is no published version newer/],
    ] as const) {
      tell("available", { at: 5, current: "0.8.9", release, error: null });
      expect((await tool("server_update", { ...ASK, version })).error).toMatch(why);
    }
    tell("available", { at: 5, current: "0.8.9", release: RELEASE, error: null });
    tell("run", { ...NOW, phase: "building", outcome: null });
    expect((await tool("server_update", ASK)).error).toMatch(/^another update is under way/);
    expect(existsSync(asked())).toBe(false);
    const byHand = await listen({ agent: host });
    for (const [name, args] of [
      ["server_status", {}],
      ["server_update", ASK],
    ] as const)
      expect((await tool(name, args, token, byHand)).error).toMatch(/no updater beside it/);
  });

  it("an assistant that may only read sees how it goes and cannot ask for it", async () => {
    const reader = issueSession(db, "elena", "lector", { listener: "tailnet", scope: ["read"] })
      ?.token as string;
    expect(await tool("server_status", {}, reader)).toMatchObject({ running: "0.8.9" });
    expect((await tool("server_update", ASK, reader)).error).toBe("this session may not write");
    const look = await tool("server_status", { look: true }, reader);
    expect(look.error).toBe("look: this session may not write");
    expect(existsSync(asked())).toBe(false);
  });
});
