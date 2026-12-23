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
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { ServerUpdate } from "./update.ts";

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
  await vi.waitFor(() => expect(existsSync(asked())).toBe(true), { timeout: 5000, interval: 10 });
  const mode = statSync(asked()).mode & 0o777;
  const q = JSON.parse(readFileSync(asked(), "utf8"));
  rmSync(asked());
  return { ...q, mode: mode.toString(8) };
};
const call = async (method: string, path: string, body?: unknown, t = token, at = base) => {
  const r = await fetch(`${at}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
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
