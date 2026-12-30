// What failed of what Boni does alone, kept some days with what was slow then, and asked about afterwards (task 355, A-53; failures.ts): over the real health.ts, the real store and HTTP, with a scripted planner and reader and the test's clock.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type ModelRequest } from "@boni/agent";
import { issueSession } from "@boni/identity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveExternals } from "./account.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { FAILURE_DAYS, type FailureFacts, type FailureShown, MAX_FAILURES } from "./failures.ts";
import { Feeds } from "./feeds.ts";
import type { HealthKind } from "./healthWords.ts";
import { makeServer } from "./http.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { ServerMeasures } from "./measuring.ts";
import { noteDisk, resetSlowness } from "./perf.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ZONE = "Europe/Madrid";
/** 30 December 2026, 16:32 in Madrid. */
const AT = Date.UTC(2026, 11, 30, 15, 32);
const key = randomBytes(32);
const PUSH = { key: "push", kind: "push" as const };
const MAIL = { key: "mail", kind: "mail" as const };

let dir: string;
let db: Db;
let now: number;
let host: AgentHost;
const servers: Server[] = [];
const planner = fakePlanner([]);
const plans: unknown[] = [];
const asked: ModelRequest[] = [];
const read: ModelRequest[] = [];
planner.complete = async (r) => {
  asked.push(r);
  return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "fake" };
};
const reader = {
  ...planner,
  complete: async (r: ModelRequest) => {
    read.push(r);
    const json = { text: "El disco del servidor iba muy lento." };
    return { json, usage: { input: 1, output: 1 }, model: "fake" };
  },
};

const open = () => {
  host = new AgentHost({ dataDir: dir, providers: { planner, reader }, now: () => now, tz: ZONE });
  return host.health;
};
beforeEach(() => {
  resetSlowness();
  dir = mkdtempSync(join(tmpdir(), "boni-failures-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", "una contraseña larga de ejemplo");
  now = AT;
  for (const k of ["log", "warn", "error"] as const)
    vi.spyOn(console, k).mockImplementation(() => {});
  open();
  host.store(1);
  host.health.past.view(1);
});
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  host.close();
  db.close();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const facts = (day: string | null = null, time: string | null = null) =>
  host.failures(1, day, time).failures;
/** The notices refused while the disk was stalled, and back 14 minutes later: what was reported as a bad key. */
function stalled() {
  noteDisk(28_400, now - MIN);
  host.health.failed(1, PUSH, "push-refused");
  host.health.past.measured({
    work: [{ name: "commit", count: 2, max: 28_400.4 }],
    held: { ms: 9300, by: "store.ts commit ← mail.ts keep" },
  });
  now += 14 * MIN;
  host.health.works(1, "push");
  now += 60 * MIN;
}
async function serve() {
  const s = makeServer({
    db,
    key,
    feeds: new Feeds(async () => ""),
    agent: host,
    measures: new ServerMeasures(host),
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const token = issueSession(db, "elena", "portatil-ejemplo", { listener: "tailnet" })
    ?.token as string;
  const call = async (path: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/api/${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${path === "mcp" ? forMcp(db, token) : token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return await r.json();
  };
  return { call };
}

describe("A-53 · what failed is kept some days, told or not, with what the server measured then", () => {
  it("a failure that passed before any notice: when, why, that it is not sure, and the slow disk and what held the server then", () => {
    stalled();
    expect(facts("2026-12-30", "16:32")).toEqual([
      {
        kind: "push",
        id: null,
        what: "Los avisos en el móvil",
        why: "El servidor de avisos (ntfy) no aceptó la clave de Boni. No es seguro que fuera por eso: pudo ser un fallo pasajero de ese servidor. A la vez, el disco del servidor iba muy lento (escribir en él tardó 28 s): pudo ser por eso.",
        from: "2026-12-30 16:32",
        until: "2026-12-30 16:46",
        state: "works",
        codes: ["push-refused"],
        sure: false,
        tries: 1,
        told: null,
        slowest_write_ms: 28_400,
        server_held_ms: 9300,
        held_by: "store.ts commit ← mail.ts keep",
        slow: [{ name: "commit", max: 28_400 }],
      },
    ]);
  });

  it("the slow minute measured just before a try that failed goes with it; one long before or after does not", () => {
    const { past } = host.health;
    past.measured({ work: [{ name: "too early", count: 1, max: 9000 }], held: null });
    now += 5 * MIN;
    past.measured({
      work: [{ name: "just before", count: 1, max: 3000, beside: true }],
      held: null,
    });
    now += MIN;
    host.health.failed(1, MAIL, "timeout");
    now += 10 * MIN;
    past.measured({ work: [{ name: "too late", count: 1, max: 9000 }], held: null });
    expect(facts()[0]?.slow).toEqual([{ name: "just before", max: 3000, beside: true }]);
  });

  it("one failure per stretch, whatever its tries, its codes in order and when he was told; and it outlasts a restart", () => {
    host.health.failed(1, MAIL, "network");
    for (let i = 0; i < 13; i++) {
      now += 5 * MIN;
      host.health.failed(1, MAIL, i < 12 ? "timeout" : "auth");
    }
    now += 5 * MIN;
    host.health.failed(1, MAIL, "auth");
    host.close();
    open();
    const [f, ...rest] = facts();
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      state: "failing",
      codes: ["network", "timeout", "auth"],
      sure: true,
      tries: 15,
      from: "2026-12-30 16:32",
      told: "2026-12-30 17:32",
      until: null,
    });
    // It fails again after it was back: another one, though the return of the first was not told yet.
    host.health.works(1, "mail");
    now += MIN;
    host.health.failed(1, MAIL, "network");
    expect(facts().map((x) => [x.from, x.state])).toEqual([
      ["2026-12-30 17:43", "failing"],
      ["2026-12-30 16:32", "works"],
    ]);
  });

  it("one he removed, or that was not tried again in hours, does not say it still fails", () => {
    host.health.failed(1, { key: "calendar:c1", kind: "calendar", name: "Trabajo" }, "http-500");
    host.health.failed(1, MAIL, "network");
    host.health.drop(1, "calendar:c1");
    now += 5 * 60 * MIN;
    host.health.failed(1, MAIL, "network");
    expect(facts().map((f) => [f.kind, f.state])).toEqual([
      ["mail", "failing"],
      ["calendar", "unknown"],
      ["mail", "unknown"],
    ]);
  });

  it("what nobody tried again in hours is not said to fail still, nor to have come back when it next worked; a daily one is", () => {
    host.health.failed(1, { key: "models:openrouter", kind: "models" }, "timeout");
    host.health.failed(1, { key: "copies", kind: "copies" }, "failed");
    now += 20 * 60 * MIN;
    const states = () => facts().map((f) => [f.kind, f.state, f.until]);
    expect(states()).toEqual([
      ["models", "unknown", null],
      ["copies", "failing", null],
    ]);
    // It answers what it failed at, and nothing after it.
    expect(facts("2026-12-30", "16:32")).toHaveLength(2);
    expect(facts("2026-12-31", "03:00").map((f) => f.kind)).toEqual(["copies"]);
    host.health.works(1, "models:openrouter");
    host.health.works(1, "copies");
    expect(states()).toEqual([
      ["models", "unknown", null],
      ["copies", "works", "2026-12-31 12:32"],
    ]);
  });

  it("when he was told is a notice's own time, never a later try's; one he saw work again himself did", () => {
    const both = () => {
      host.health.failed(1, MAIL, "network");
      host.health.failed(1, PUSH, "network");
    };
    both();
    for (let i = 0; i < 13; i++) {
      now += 5 * MIN;
      both();
    }
    host.health.works(1, "mail");
    // It fails again before its return was told: nothing is told of it anew.
    for (let i = 0; i < 3; i++) {
      now += 5 * MIN;
      host.health.failed(1, MAIL, "network");
    }
    expect(facts().map((f) => [f.kind, f.told])).toEqual([
      ["mail", null],
      ["mail", "2026-12-30 17:32"],
      ["push", "2026-12-30 17:32"],
    ]);
    host.health.drop(1, "mail", true);
    expect(facts()[0]).toMatchObject({ state: "works", until: "2026-12-30 17:52" });
  });

  it("a write that ends after the try it made fail goes with it; one an hour away from any try does not", () => {
    host.health.failed(1, MAIL, "timeout");
    now += MIN;
    noteDisk(28_400, now - 30_000);
    host.health.past.measured({ work: [], held: { ms: 700, by: null } });
    expect(facts()[0]).toMatchObject({ slowest_write_ms: 28_400, server_held_ms: 700 });
    host.health.works(1, "mail");
    now += 60 * MIN;
    host.health.failed(1, MAIL, "timeout");
    now += 60 * MIN;
    noteDisk(20_000, now);
    now += 60 * MIN;
    host.health.works(1, "mail");
    expect(facts()[0]).toMatchObject({ slowest_write_ms: null, why: "No respondía." });
  });

  it("a store that cannot be read or written for a moment loses nothing, and what tells him goes on", () => {
    stalled();
    host.close();
    open();
    const store = host.store(1);
    const setting = store.setting.bind(store);
    const broken = vi.spyOn(store, "setting").mockImplementation((k) => {
      if (k === "failures") throw new Error("disk I/O error");
      return setting(k);
    });
    host.health.failed(1, MAIL, "auth");
    broken.mockRestore();
    expect(Object.keys(host.health.failing(1))).toEqual(["mail"]);
    expect(facts().map((f) => f.kind)).toEqual(["push"]);
    // The end of one that could not be written is, a minute later.
    host.health.failed(1, MAIL, "auth");
    const full = vi.spyOn(store, "setSetting").mockImplementation(() => {
      throw new Error("database or disk is full");
    });
    host.health.works(1, "mail");
    full.mockRestore();
    host.health.tick(1);
    expect(JSON.parse(store.setting("failures") ?? "").list.at(-1)).toMatchObject({ until: now });
  });

  it("two codes that alternate are not a write each, and what fails still is never the one that goes", () => {
    host.health.failed(1, { key: "copies", kind: "copies" }, "failed");
    now += MIN;
    host.health.failed(1, MAIL, "network");
    const written = vi.spyOn(host.store(1), "setSetting");
    for (let i = 0; i < 100; i++) {
      now += 1000;
      host.health.failed(1, MAIL, i % 2 ? "network" : "timeout");
    }
    expect(written.mock.calls.filter(([k]) => k === "failures").length).toBeLessThan(5);
    host.health.works(1, "mail");
    for (let i = 0; i < MAX_FAILURES + 5; i++) {
      now += MIN;
      host.health.failed(1, MAIL, "network");
      host.health.works(1, "mail");
    }
    expect(host.health.past.view(1).list[0]).toMatchObject({ key: "copies" });
  });

  it("asked for a time: a little ahead of it, yesterday's; in the hour autumn repeats, both", () => {
    stalled();
    now = AT + DAY - 4 * MIN;
    expect(facts(null, "16:32")).toHaveLength(1);
    // 25 October 2026: at 01:00 UTC it is 02:00 in Madrid for the second time.
    now = Date.UTC(2026, 9, 25, 1, 30);
    host.health.failed(1, MAIL, "network");
    now += MIN;
    host.health.works(1, "mail");
    expect(facts("2026-10-25", "02:30").map((f) => f.kind)).toEqual(["mail"]);
    expect(facts("2026-10-25", "03:30")).toEqual([]);
  });

  it("no automation asks it, not even dry: it is a question of his", async () => {
    stalled();
    const plan = {
      version: 1,
      steps: [{ id: "a", op: "call", tool: "server.failures", args: {}, why: "x" }],
    };
    for (const dry of [true, false]) {
      const r = await host.agent(1).boniCall(plan, {}, dry);
      expect([r.status, r.error, r.value]).toEqual(["stopped", "tool-not-available", null]);
    }
  });

  it("asked for a day or a time: what was failing then, five minutes around; without a day, the last time it was that hour", () => {
    stalled();
    const at = (day: string | null, time: string | null) => facts(day, time).length;
    expect([at(null, "16:28"), at(null, "16:40"), at(null, "16:51")]).toEqual([1, 1, 1]);
    expect([at(null, "16:20"), at(null, "17:00")]).toEqual([0, 0]);
    expect([at("2026-12-30", null), at("2026-12-29", null), at("2026-12-29", "16:32")]).toEqual([
      1, 0, 0,
    ]);
    // The next morning «a las 16:32» is yesterday's.
    now = AT + 17 * 60 * MIN;
    expect(at(null, "16:32")).toBe(1);
    for (const [day, time] of [
      ["ayer", null],
      ["2026-02-30", null],
      [null, "las cuatro"],
      [null, "24:10"],
    ] as const)
      expect(() => facts(day, time)).toThrow("bad-argument");
  });

  it("they go after fourteen days, and never are more than so many: something that comes and goes does not fill the store", () => {
    for (let i = 0; i < MAX_FAILURES + 40; i++) {
      now += 10 * MIN;
      host.health.failed(1, MAIL, "network");
      now += MIN;
      host.health.works(1, "mail");
    }
    expect(host.health.past.view(1).list).toHaveLength(MAX_FAILURES);
    expect(host.failures(1, null, null)).toMatchObject({ more: MAX_FAILURES - 20 });
    expect((host.store(1).setting("failures") ?? "").length).toBeLessThan(60_000);
    now += (FAILURE_DAYS + 1) * DAY;
    expect(host.health.past.any(1)).toBe(false);
    expect(host.failures(1, null, null)).toMatchObject({ failures: [], more: 0 });
  });

  it("nothing of his is kept: no name of a calendar or an automation, only what each is and its id", () => {
    host.health.failed(1, { key: "calendar:c1", kind: "calendar", name: "Consultas" }, "http-404");
    host.health.failed(
      1,
      { key: "automation:a1:t1", kind: "automation", name: "Reservar mesa" },
      "failed",
      true,
    );
    const kept = host.store(1).setting("failures") ?? "";
    expect(kept).toContain("calendar:c1");
    expect(kept).not.toMatch(/Consultas|Reservar/);
    expect(facts().map((f) => [f.what, f.id])).toEqual([
      ["Un calendario externo", "c1"],
      ["Una automatización", "a1"],
    ]);
  });

  it("every code a source may fail with has its reason, in both languages, and none says what to do", () => {
    const all: [HealthKind, string[]][] = [
      ["mail", ["auth", "protocol", "fetch-stopped", "network", "timeout", "failed"]],
      ["reading", ["not-started"]],
      ["calendar", ["http-404", "network", "not-calendar", "failed"]],
      [
        "models",
        ["bad-key", "no-api-key", "no-credit", "spend-limit", "overloaded", "http-502-api"],
      ],
      ["model", ["no-model", "forbidden"]],
      ["budget", ["budget"]],
      ["copies", ["disk-full", "store-gone", "damaged", "incomplete", "failed"]],
      ["push", ["push-refused", "push-failed", "network"]],
      ["automation", ["failed"]],
    ];
    const seen: string[] = [];
    for (const [kind, codes] of all)
      for (const code of codes) {
        const id = `${kind}:x:y`;
        host.health.failed(1, { key: id, kind }, code);
        const why = facts()[0]?.why ?? "";
        expect(why, `${kind} ${code}`).toMatch(/^«?\p{Lu}.*\.$/u);
        if (code !== "failed") expect(why, `${kind} ${code}`).not.toContain("No se sabe");
        expect(why).not.toMatch(/Ajustes|Revisa|Crea |Ponla/);
        seen.push(why);
        host.health.works(1, id);
        now += MIN;
      }
    expect(new Set(seen).size).toBeGreaterThan(20);
  });
});

describe("A-53 · asked about what failed", () => {
  it("A-53 · «¿por qué falló a las 16:32?»: in his chat, what failed then and what the disk did reaches the reader; with nothing failed the planner is not offered it", async () => {
    const { call } = await serve();
    const offered = () =>
      ((asked.at(-1) as ModelRequest).input as { tools: { name: string }[] }).tools.some(
        (t) => t.name === "server.failures",
      );
    const lit = (v: unknown) => ({ lit: v });
    plans.push({
      version: 1,
      steps: [{ id: "r", op: "reply", component: "text", data: { template: lit("Hola") } }],
    });
    await call("agent/turn", { text: "hola" });
    expect(offered()).toBe(false);
    stalled();
    plans.push({
      version: 1,
      steps: [
        { id: "f", op: "call", tool: "server.failures", args: { time: lit("16:32") } },
        {
          id: "a",
          op: "read",
          reader: "answer_about",
          input: { ref: "$f.failures" },
          params: { question: lit("¿por qué falló a las 16:32?") },
        },
        {
          id: "r",
          op: "reply",
          component: "text",
          data: { template: lit("{a}"), a: { ref: "$a.text" } },
        },
      ],
    });
    const t = (await call("agent/turn", { text: "¿por qué falló a las 16:32?" })) as {
      status: string;
      replies: unknown[];
    };
    expect(offered()).toBe(true);
    expect(t.status).toBe("done");
    expect(JSON.stringify(t.replies)).toContain("El disco del servidor iba muy lento.");
    const given = JSON.stringify(read.at(-1));
    expect(given).toContain("escribir en él tardó 28 s");
    expect(given).toContain("2026-12-30 16:32");
  });

  it("an assistant asks the same with server_failures; what Boni records by itself is not named to it (D-99)", async () => {
    stalled();
    host.health.failed(1, MAIL, "timeout");
    host.health.past.measured({
      work: [{ name: "GET /api/observations/days", count: 1, max: 4000 }],
      held: { ms: 900, by: "keeper.ts keep" },
    });
    const { call } = await serve();
    const ask = async (args: unknown) => {
      const r = (await call("mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "server_failures", arguments: args },
      })) as { result: { isError: boolean; content: { text: string }[] } };
      return { error: r.result.isError, text: r.result.content[0]?.text ?? "" };
    };
    const all = await ask({});
    expect(all.text).not.toMatch(/observations|keeper/);
    const said = JSON.parse(all.text) as { kept_since: string; failures: FailureFacts[] };
    expect(said.kept_since).toBe("2026-12-30 16:32");
    expect(said.failures.map((f) => f.kind)).toEqual(["mail", "push"]);
    expect(said.failures[0]).toMatchObject({ server_held_ms: null, held_by: null, slow: [] });
    const one = JSON.parse((await ask({ day: "2026-12-30", time: "16:40" })).text) as typeof said;
    expect(one.failures.map((f) => f.kind)).toEqual(["push"]);
    expect((await ask({ time: "ayer" })).error).toBe(true);
  });

  it("the app gets them with his measures, each calendar by the name he gave it", async () => {
    saveExternals(db, key, 1, [
      { id: "c1", name: "Trabajo", url: "https://calendar.example.com/a.ics", color: "#336699" },
    ] as never);
    stalled();
    host.health.failed(1, { key: "calendar:c1", kind: "calendar", name: "Trabajo" }, "http-404");
    const { call } = await serve();
    const { failures } = (await call("data/server/measures")) as {
      failures: { since: number; list: FailureShown[] };
    };
    expect(failures.since).toBe(AT);
    expect(failures.list).toMatchObject([
      { what: "El calendario «Trabajo»", state: "failing", until: null, told: false },
      { what: "Los avisos en el móvil", state: "works", since: AT, until: AT + 14 * MIN },
    ]);
  });
});
