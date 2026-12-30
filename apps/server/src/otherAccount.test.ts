/**
 * Two accounts on one server (docs/datos.md §12, D-125): the second is somebody else's. Whatever route or tool it asks,
 * with the ids and names of the first one's things in hand, it is answered as for a thing that does not exist, and the
 * first's data stay as they were; and of the machine it gets nothing: no update, no measures of everybody's work, none
 * of the server's paid keys. Every route of the list is walked, so a new one is in here without asking. Invented data.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelProvider } from "@boni/agent";
import { FORMAT } from "@boni/automations";
import { issueSession, setKeepsServer } from "@boni/identity";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { Mails } from "./mail.ts";
import { AccountModels } from "./models.ts";
import { ROUTES } from "./routes.ts";
import { calendarDef, seed } from "./seed.test-util.ts";
import { ServerUpdate } from "./update.ts";

const PASSWORD = "una contraseña larga de ejemplo";
/** In every text of the first account, and in none of the second's. */
const MARK = "zafirino";
/** Also in the texts of his that give no id, and never in what the second account asks: seen there, it came from him. */
const SECRET = "turquesino";
const SERVER_KEY = "sk-inventada-del-servidor";

let dir: string;
let db: Db;
let host: AgentHost;
let models: AccountModels;
let app: ReturnType<typeof makeApp>;
let http: ReturnType<typeof serve>;
let base: string;
/** The keys the calls to a model went with, and what happens as one goes. */
const paid: string[] = [];
let asCalled: (() => void) | null = null;
const tokens: Record<string, string> = {};

async function call(who: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[who]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  const text = Buffer.from(await r.arrayBuffer()).toString("latin1");
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(Buffer.from(text, "latin1").toString("utf8")) as Record<string, unknown>;
  } catch {}
  return { status: r.status, text, body: json };
}
const tool = async (who: string, name: string, args: unknown) => {
  const params = { name, arguments: args };
  const r = await call(who, "POST", "/api/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params,
  });
  return (r.body.result as { content: { text: string }[] } | undefined)?.content[0]?.text ?? r.text;
};

/** What the first account has, by the kind of its id: what the second asks for. */
const his: Record<string, string> = {};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-other-account-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "marta", PASSWORD);
  addUser(db, "luis", PASSWORD);
  const paying = (id: string, k: string, model = id): ModelProvider => ({
    id,
    privacy: "external-api",
    complete: async () => {
      paid.push(k);
      asCalled?.();
      return { json: { items: [] }, usage: { input: 1, output: 1 }, model };
    },
  });
  const own = paying("anthropic", SERVER_KEY);
  const key = randomBytes(32);
  host = new AgentHost({ dataDir: dir, providers: { planner: own, reader: own } });
  models = new AccountModels({
    db,
    key,
    host,
    defaults: {
      planner: { connection: "anthropic", model: "claude-opus-5-5" },
      reader: { connection: "anthropic", model: "claude-haiku-4-5" },
    },
    serverKeys: { anthropic: SERVER_KEY },
    makeProvider: (v, k) => paying(v.connection, k, v.model),
  });
  host.models = models;
  host.providersFor = (a) => models.providers(a);
  host.plannerChoices = (a) => models.plannerChoices(a);
  host.plannerFor = (a, id) => models.plannerProvider(a, id);
  // The piece that installs releases, with one waiting to be installed.
  mkdirSync(join(dir, "update", "out"), { recursive: true });
  mkdirSync(join(dir, "update", "in"));
  writeFileSync(
    join(dir, "update", "out", "available.json"),
    JSON.stringify({
      at: Date.now(),
      current: "0.8.1",
      release: {
        version: "0.8.2",
        commit: "a".repeat(40),
        date: "2026-12-30",
        needs: "",
        ci: "green",
      },
    }),
  );
  app = makeApp({
    db,
    key,
    mails: new Mails({ db, key, host }),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
    update: new ServerUpdate(join(dir, "update"), 50),
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  for (const [who, account] of [
    ["elena", "elena"],
    ["lector", "elena"],
    ["marta", "marta"],
    ["ayudante", "marta"],
    ["nadie", "luis"],
  ] as const)
    tokens[who] = issueSession(db, account, `${who}-ejemplo`, { listener: "tailnet" })
      ?.token as string;

  const ids = seed(
    host.store(1),
    [
      {
        key: "docencia",
        name: `Docencia ${MARK}`,
        folder: "agenda/",
        calendar: calendarDef("docencia", `Docencia ${MARK}`, "agenda"),
      },
    ],
    {
      "agenda/clase.md": `---\ntitle: Clase ${MARK}\ndate: 2026-12-30\n---\nTexto ${MARK} ${SECRET}\n`,
    },
  );
  const made = async (path: string, body: unknown) => {
    const r = await call("elena", "POST", path, body);
    expect([path, r.status < 300, r.text]).toEqual([path, true, r.text]);
    return r.body;
  };
  his.calendar = "docencia";
  his.event = [...ids.values()][0] as string;
  his.type = (await made("/api/data/types", { name: `Ideas ${MARK}` })).id as string;
  const row = await made(`/api/data/types/${his.type}/rows`, { title: `Idea ${MARK} ${SECRET}` });
  his.row = ((row.row ?? row) as { id: string }).id;
  his.page = (
    (await made("/api/pages", { title: `Página ${MARK} ${SECRET}` })).page as { id: string }
  ).id;
  his.flow = (await made("/api/agent/flows", { name: `Flujo ${MARK}` })).id as string;
  his.automation = (
    await made("/api/agent/automations", {
      automation: {
        format: FORMAT,
        id: "",
        name: `Automatización ${MARK}`,
        version: 0,
        settings: {},
        steps: [{ id: "s_inicio", name: "Disparado por el usuario", type: "manual", params: {} }],
        arrows: [],
      },
    })
  ).id as string;
  his.chart = (
    await made("/api/v1/charts", {
      title: `Gasto ${MARK}`,
      kind: "number",
      period: { kind: "this_month" },
    })
  ).id as string;
  his.widget = (await made("/api/v1/widgets", { chart_id: his.chart, size: "small" })).id as string;
  his.shortcut = (
    await made("/api/v1/shortcuts", {
      label: `Atajo ${MARK}`,
      screen: "capture-expense",
      prefill: {},
    })
  ).id as string;
  his.talk = (
    (await made("/api/agent/conversations", { title: `Charla ${MARK} ${SECRET}` }))
      .conversation as {
      id: string;
    }
  ).id;
  his.file = host
    .store(1)
    .putFile(Buffer.from(`Archivo ${MARK} ${SECRET}`), "text/plain") as string;
  for (const [what, id] of Object.entries(his)) expect([what, typeof id]).toEqual([what, "string"]);
  await call("elena", "PUT", "/api/account/prefs", { prefs: { idioma: MARK } });
});

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** An id of the same shape that nobody has. */
const never = (id: string) => `${id.slice(0, -1)}${id.endsWith("q") ? "w" : "q"}`;
/** What a request that names `id` everywhere it could says; what most routes read of their body, all at once. */
let times = 0;
const naming = (id: string) => ({
  id,
  type: id,
  page: id,
  block: id,
  parent: id,
  collection: id,
  chart_id: id,
  flow: id,
  automation: id,
  run: id,
  rows: [id],
  ids: [id],
  order: [id],
  // Another each time: a name it already used would be refused for that.
  name: `x${++times}`,
  title: `x${times}`,
  text: "x",
  value: "x",
  version: 1,
  rev: 1,
  enabled: true,
  on: true,
  values: { title: "x" },
});
/** Left out: they end the session, stay open, or are another test's here. */
const APART = new Set([
  "POST /api/login",
  "POST /api/logout",
  "POST /api/v1/login",
  "POST /api/v1/logout",
  "GET /api/stream",
  "GET /api/v1/events",
  "GET /api/agent/events",
  "POST /api/mcp",
  "GET /api/mcp",
]);

/** All that system.db keeps of the first account, and how far its own store's log goes. */
const kept = () => {
  const tables = (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  )
    .map((t) => t.name)
    .filter((t) => t !== "sessions" && t !== "devices");
  const of = (t: string) => {
    const columns = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map(
      (c) => c.name,
    );
    const whose = columns.includes("account_id")
      ? "account_id"
      : columns.includes("account")
        ? "account"
        : null;
    return whose ? db.prepare(`SELECT * FROM ${t} WHERE ${whose} = 1`).all() : [];
  };
  return {
    rows: Object.fromEntries(tables.map((t) => [t, of(t)])),
    log: host.store(1).recentOps(1),
  };
};

describe("another account on the same server (D-125)", () => {
  it("D-125, DT-53 · every route of the list answers it, with the first account's ids in hand, as for what does not exist, and changes nothing of his", async () => {
    // What was made is there for him: the walk below asks for things that are.
    for (const path of [
      `/api/data/rows/${his.row}`,
      `/api/pages/${his.page}`,
      `/api/v1/charts/${his.chart}`,
    ])
      expect((await call("elena", "GET", path)).text, path).toContain(MARK);
    const before = kept();
    for (const t of ["v1_charts", "v1_widgets", "v1_shortcuts", "account_data"])
      expect(before.rows[t]?.length, t).toBeGreaterThan(0);
    const wrong: unknown[] = [];
    let asked = 0;
    for (const route of Object.keys(ROUTES)) {
      if (APART.has(route)) continue;
      const [method = "", path = ""] = route.split(" ");
      const one = async (id: string) => {
        const ask = (which: string) =>
          call(
            "marta",
            method,
            path.replace(/:\w+/g, () => encodeURIComponent(which)),
            method === "GET" ? undefined : naming(which),
          );
        const said = async (which: string) => {
          const r = await ask(which);
          // An id asked for may come back in the refusal: it says nothing the one asking did not know.
          return { status: r.status, text: r.text.replaceAll(which, "ID"), error: r.body.error };
        };
        const none = await said(never(id));
        const real = await said(id);
        asked += 1;
        if (real.text.includes(MARK)) wrong.push([route, id, real.text]);
        if (real.status !== none.status || (real.error && real.text !== none.text))
          wrong.push([route, id, none, real]);
      };
      const ids = path.includes("/:") ? Object.values(his) : [his.row as string];
      if (method === "GET") await Promise.all(ids.map(one));
      else for (const id of ids) await one(id);
    }
    expect(wrong).toEqual([]);
    expect(asked).toBeGreaterThan(400);
    expect(kept()).toEqual(before);
  }, 60_000);

  // The walk's one body is refused by some before they look the thing up: here each says what its route takes.
  it("D-125, DT-53 · what one table of the server keeps for everybody, or its memory, is changed by its id only from its own account", async () => {
    const live = "turno-inventado-1";
    host.liveStart(1, live)({ type: "start", run: "run-inventado" } as never);
    // The same id from the other account's device is another turn, and hides nobody's.
    host.liveStart(2, live);
    expect(host.liveRun(1, live)).toBe("run-inventado");
    expect((await call("marta", "GET", `/api/agent/live/${live}`)).body).toMatchObject({
      events: [],
    });
    host.liveStart(1, `${live}2`);
    const chart = { title: `Gasto ${MARK} 2`, kind: "number", period: { kind: "this_month" } };
    const label = { label: `Atajo ${MARK} 2`, screen: "capture-expense", prefill: {} };
    const asks: [string, string, unknown?][] = [
      ["GET", `/api/agent/live/${live}2`],
      ["GET", `/api/v1/charts/${his.chart}/data`],
      ["GET", `/api/v1/charts/${his.chart}/rows`],
      ["PUT", `/api/v1/charts/${his.chart}`, chart],
      ["PUT", `/api/v1/shortcuts/${his.shortcut}`, label],
      ["PUT", `/api/v1/widgets/${his.widget}`, { chart_id: his.chart, size: "large" }],
    ];
    const hers = (await call("marta", "POST", "/api/v1/charts", { ...chart, title: "Suyo" })).body
      .id as string;
    const before = kept();
    // A widget of a chart she has: only whose the widget is can refuse it.
    for (const [method, path, body] of asks.map(([m, p, b]) =>
      p.includes("widgets")
        ? ([m, p, { chart_id: hers, size: "large" }] as const)
        : ([m, p, b] as const),
    ))
      expect([path, (await call("marta", method, path, body)).status]).toEqual([path, 404]);
    expect(kept()).toEqual(before);
    for (const [method, path, body] of asks) {
      const r = await call("elena", method, path, body);
      // For him it is there, though this account keeps no movements for a chart to add up.
      expect([path, /\/(data|rows)$/.test(path) ? 503 : 200, r.text]).toEqual([
        path,
        r.status,
        r.text,
      ]);
    }
  });

  it("D-125 · an assistant of its own finds nothing of his with any tool, by name, by id or by text", async () => {
    expect(await tool("lector", "search", { query: MARK })).toContain(SECRET);
    const before = kept();
    const listed = await call("ayudante", "POST", "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    const { tools } = listed.body.result as {
      tools: { name: string; inputSchema: { properties?: object; required?: string[] } }[];
    };
    expect(tools.length).toBeGreaterThan(40);
    // The plain ones, from an account that has written nothing (an id may be chosen by who makes a thing).
    for (const [name, key] of [
      ["read", "id"],
      ["origin", "id"],
      ["query", "collection"],
      ["collection_view", "collection"],
    ] as const)
      for (const id of [his.row, his.event, his.type, his.page, his.calendar] as string[]) {
        const none = (await tool("nadie", name, { [key]: never(id) })).replaceAll(never(id), "ID");
        expect((await tool("nadie", name, { [key]: id })).replaceAll(id, "ID")).toBe(none);
      }
    const asked = [...Object.values(his), `Ideas ${MARK}`, `Idea ${MARK}`, MARK];
    for (const { name, inputSchema } of tools)
      for (const word of asked) {
        const words = Object.entries(inputSchema.properties ?? {}).flatMap(([k, v]) =>
          (v as { type?: string }).type === "string" ? [[k, word] as const] : [],
        );
        // With every argument it takes, and with only those it cannot do without.
        for (const said of [words, words.filter(([k]) => inputSchema.required?.includes(k))]) {
          const told = await tool("ayudante", name, Object.fromEntries(said));
          // What it writes itself is its own, with those words.
          expect([name, word, told.includes(SECRET)]).toEqual([name, word, false]);
        }
      }
    expect(kept()).toEqual(before);
  }, 60_000);

  it("D-125 · what changes in his account is not told on its open streams", async () => {
    const at = async (path: string) => {
      const over = new AbortController();
      const r = await fetch(`${base}${path}`, {
        headers: { authorization: `Bearer ${tokens.marta}` },
        signal: over.signal,
      });
      expect([path, r.status]).toEqual([path, 200]);
      const reader = (r.body as ReadableStream<Uint8Array>).getReader();
      let said = "";
      const reading = (async () => {
        for (;;) {
          const { done, value } = await reader
            .read()
            .catch(() => ({ done: true, value: undefined }));
          if (done) return;
          said += Buffer.from(value as Uint8Array).toString("utf8");
        }
      })();
      return {
        said: () => said,
        close: () => {
          over.abort();
          return reading;
        },
      };
    };
    const streams = [await at("/api/v1/events"), await at("/api/agent/events")];
    const quiet = streams.map((s) => s.said());
    const rows = (type: string) => `/api/data/types/${type}/rows`;
    await call("elena", "POST", rows(his.type as string), { title: `Otra ${MARK}` });
    await call("elena", "POST", "/api/v1/shortcuts", {
      label: `Dos ${MARK}`,
      screen: "capture-expense",
      prefill: {},
    });
    host.notify(1, `Aviso ${MARK}`, "own");
    // Its own come, and they are the first thing that does.
    host.notify(2, "Aviso suyo", "own");
    await expect.poll(() => streams[1]?.said()).toContain("Aviso suyo");
    expect(streams.map((s) => s.said()).join()).not.toContain(MARK);
    expect(streams[0]?.said()).toBe(quiet[0]);
    for (const s of streams) await s.close();
  });

  it("D-125, DT-54 · it sees no update of the server and can start none, and is not told what the whole server took its time on", async () => {
    const view = async (who: string) => (await call(who, "GET", "/api/data/server")).body;
    expect(await view("elena")).toMatchObject({ on: true, release: { version: "0.8.2" } });
    expect(await view("marta")).toMatchObject({
      on: false,
      current: null,
      release: null,
      run: null,
    });
    for (const path of ["look", "install"]) {
      const r = await call("marta", "POST", `/api/data/server/${path}`, {
        version: "0.8.2",
        commit: "a".repeat(40),
        code: "123456",
      });
      expect([r.status, r.body.error]).toEqual([409, "update-off"]);
    }
    expect(await tool("lector", "server_status", {})).toContain("0.8.2");
    expect(await tool("ayudante", "server_status", {})).not.toContain("0.8.");
    expect(await tool("ayudante", "server_status", { look: true })).not.toContain("0.8.");
    expect(
      await tool("ayudante", "server_update", { version: "0.8.2", code: "123456" }),
    ).not.toContain("0.8.2");
    expect(readdirSync(join(dir, "update", "in"))).toEqual([]);
    // What its own data takes it does see, as anybody.
    expect((await call("marta", "GET", "/api/data/server/measures")).body).toMatchObject({
      slow: null,
    });
    // What failed of each is told to each, and what the server took its time on then, only to who keeps it.
    for (const account of [1, 2])
      host.health.report(account, { key: "mail", kind: "mail" }, "timeout");
    host.health.past.measured({
      work: [
        { name: "GET /api/data/export", count: 1, max: 61_234 },
        { name: "commit", count: 3, max: 9_000 },
      ],
      held: { ms: 4_200, by: null },
    });
    const failed = async (who: string) =>
      (JSON.parse(await tool(who, "server_failures", {})) as { failures: unknown[] }).failures;
    expect(await failed("lector")).toMatchObject([{ server_held_ms: 4_200, slow: [{}, {}] }]);
    expect(await failed("ayudante")).toMatchObject([
      { kind: "mail", slowest_write_ms: null, server_held_ms: null, held_by: null, slow: [] },
    ]);
  });

  it("D-125 · none of its calls goes with the server's keys: without one of its own it has no assistant, and with it only that one pays", async () => {
    const turn = (who: string) => call(who, "POST", "/api/agent/turn", { text: "hola" });
    const connections = async (who: string) =>
      (await call(who, "GET", "/api/agent/models")).body.connections as {
        connection: string;
        server: boolean;
      }[];
    expect((await connections("elena")).some((c) => c.server)).toBe(true);
    expect((await connections("marta")).some((c) => c.server)).toBe(false);
    expect(await turn("marta")).toMatchObject({ status: 503, body: { error: "agent-off" } });
    for (const role of ["planner", "reader", "reviewer"] as const)
      expect(models.serverChoice(2, role)).toBeNull();
    expect(paid).toEqual([]);
    const evaluate = { role: "planner", connection: "anthropic", model: "claude-opus-5-5" };
    await call("marta", "POST", "/api/agent/models/evaluate", evaluate);
    expect(paid).toEqual([]);
    models.setKey(2, "anthropic", "sk-inventada-de-marta");
    await call("marta", "POST", "/api/agent/models/evaluate", evaluate);
    await expect.poll(() => paid.length).toBeGreaterThan(0);
    expect(new Set(paid)).toEqual(new Set(["sk-inventada-de-marta"]));
  });

  it("D-125, DT-54 · an account that stops keeping the server spends nothing more of it, not even what was under way", async () => {
    const stops = async (start: () => Promise<unknown>) => {
      setKeepsServer(db, "luis", true);
      paid.length = 0;
      asCalled = () => setKeepsServer(db, "luis", false);
      await start();
      await models.idle();
      asCalled = null;
      return [...paid];
    };
    const evaluate = { connection: "anthropic", model: "claude-opus-5-5" } as const;
    // A turn whose first plan is no plan, so it is asked again; and an evaluation, which is many calls.
    expect(
      await stops(async () =>
        host
          .agent(3)
          .turn({ text: "hola", origin: { kind: "turn", trust: "personal", device: "nadie" } })
          .catch(() => null),
      ),
    ).toEqual([SERVER_KEY]);
    expect(await stops(async () => models.evaluate(3, "planner", evaluate))).toEqual([SERVER_KEY]);
  });

  it("D-125 · the administrator's command says who keeps the server, at once, and never leaves it with nobody", async () => {
    const on = async () => (await call("marta", "GET", "/api/data/server")).body.on;
    setKeepsServer(db, "marta", true);
    expect(await on()).toBe(true);
    setKeepsServer(db, "marta", false);
    expect(await on()).toBe(false);
    expect(() => setKeepsServer(db, "elena", false)).toThrow(/only account/);
  });
});
