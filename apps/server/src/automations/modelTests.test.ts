/**
 * What an assistant can find out by trying an automation (docs/nucleo.md §7.3, task 266): it writes the conditions and is
 * told how many rows each step gave, so a row the owner keeps from the models must not be there for the test, whichever step
 * reads it. The real server over HTTP and the MCP's own tools; invented data only.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bornParams, FORMAT, newConnection } from "@boni/automations";
import { label } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { startBox } from "@boni/sandbox-runner/src/server.ts";
import type { Level, UserStore } from "@boni/store";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { accessList } from "../accessList.ts";
import { AgentHost } from "../agent.ts";
import { addUser, login } from "../auth.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { forMcp } from "../mcpToken.test-util.ts";
import { ROUTES } from "../routes.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { wireBoni } from "./boni.ts";
import { publish } from "./publish.ts";
import { ok } from "./run.test-util.ts";
import { runView, settled, startRun } from "./runs.ts";
import { automationView, createAutomation, open, tryDocument } from "./service.ts";

const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:portatil" }]);
const PLAN = typeId("plan");
const PASO = typeId("paso");
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: Server;
let store: UserStore;
let base = "";
let token = "";
let closeBox: () => Promise<void>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-model-tests-"));
  const socket = join(dir, "box.sock");
  const box = await startBox(socket, { workers: 1 });
  closeBox = () => box.close();
  process.env.BONI_SANDBOX_SOCKET = socket;
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      { key: "plan", name: "Planes", folder: "planes/", fields: { horas: "number" } },
      {
        key: "paso",
        name: "Pasos",
        folder: "pasos/",
        fields: { de: { type: "relation", to: "plan" } },
      },
    ],
    { "planes/huerto.md": "---\nhoras: 3\n---\nPlantar tomates en marzo.\n" },
  );
  const t = store.schema().types[PASO];
  const de = t?.fields.find((f) => f.key === "de")?.id as string;
  store.create(
    PASO,
    {
      [t?.titleField as string]: { value: "Regar", label: HIS },
      [de]: { value: store.list(PLAN)[0]?.entity.id, label: HIS },
    },
    { actor: "user", device: "portatil" },
  );
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 500 }),
    agent: host,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  token = issueSession(db, "ana", "lector", { listener: "tailnet" })?.token as string;
  wireBoni({ reaches: () => true, agentOf: () => host.agent(1, true) });
});
afterAll(async () => {
  wireBoni(null);
  delete process.env.BONI_SANDBOX_SOCKET;
  await closeBox();
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  for (const g of store.access.grants()) store.access.setGrant(g.actor, g.type, null, "t");
  for (const r of store.aiRules()) store.removeAiRule(r.id, "portatil", { unlock: true });
  store.setAiAccess(PLAN, "visible", "portatil", { unlock: true });
});

async function tool(name: string, args: Record<string, unknown>) {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${forMcp(db, token)}`, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const { result } = (await r.json()) as {
    result: { content: { text: string }[]; isError: boolean };
  };
  return { error: result.isError, text: result.content[0]?.text ?? "" };
}

type Step = [type: string, params: Record<string, unknown>, extra?: Record<string, unknown>];
const doc = (...steps: Step[]) => ({
  format: FORMAT,
  id: "",
  version: 0,
  name: "Prueba",
  steps: steps.map(([type, params, extra], i) => ({
    id: `s_${i}aaaaaaa`,
    name: `Paso ${i}`,
    type,
    params: { ...bornParams(type, params.action as string), ...params },
    ...extra,
  })),
  arrows: steps.slice(1).map((_, i) => ({
    from: { step: `s_${i}aaaaaaa`, output: "main" },
    to: { step: `s_${i + 1}aaaaaaa`, input: "main" },
  })),
  settings: {},
});
const START: Step = ["manual", { fields: [] }];
const only = (field: string, op: string, value: unknown): Step => [
  "filter",
  { where: [{ field, op, value }] },
];
const action = (name: string, args: Record<string, unknown>): Step => [
  "boni.action",
  { action: name, args: Object.entries(args).map(([key, value]) => ({ key, value })) },
];
/** Each way a document has of asking «is there a plan of `h` hours?», answered by whether its last step gives a row. */
const WAYS: Record<string, (h: number) => unknown> = {
  "a search": (h) =>
    doc(START, [
      "collection",
      { collection: "plan", action: "find", where: [{ field: "horas", op: "is", value: h }] },
    ]),
  "a count": (h) =>
    doc(
      START,
      [
        "collection",
        {
          collection: "plan",
          action: "aggregate",
          measure: "count",
          where: [{ field: "horas", op: "is", value: h }],
        },
      ],
      only("count", "gt", 0),
    ),
  "the row a visible one points to": (h) =>
    doc(
      START,
      ["collection", { collection: "paso", action: "find", related: true }],
      ["edit", { fields: [{ field: "x", value: { expr: "{{ $json.de.horas }}" } }] }],
      only("x", "is", h),
    ),
  "the title of the row a visible one points to": (h) =>
    doc(START, [
      "collection",
      {
        collection: "paso",
        action: "find",
        where: [{ field: "de", op: "is", value: h === 3 ? "huerto" : "otro" }],
      },
    ]),
  "a code step": (h) =>
    doc(START, [
      "code",
      {
        mode: "all",
        source: `return $col('Planes').find().filter((r) => r.horas === ${h}).map(() => ({ n: 1 }))`,
      },
      { connections: [newConnection("plan")] },
    ]),
  "the row of the change that starts it": (h) =>
    doc(["change", { collection: "plan", on: ["created"] }], only("horas", "is", h)),
  "«Acción de Boni», a total": (h) =>
    doc(
      START,
      action("entities.aggregate", { type: "plan", op: "count", field: "horas", equals: h }),
      only("value", "gt", 0),
    ),
  "«Acción de Boni», a query": (h) =>
    doc(
      START,
      action("entities.query", { type: "plan", field: "horas", equals: h }),
      only("value", "not_empty", undefined),
    ),
};
/** What the assistant is told of a document it tries. */
const told = async (automation: unknown) => {
  const r = await tool("automations_test", { automation });
  expect([r.error, r.text]).toEqual([false, r.text]);
  const x = JSON.parse(r.text) as { state: string; problems: string[]; steps: { out: number }[] };
  return { state: x.state, problems: x.problems, out: x.steps.at(-1)?.out ?? null };
};

describe("an assistant's test says nothing of the rows kept from the models (task 266)", () => {
  for (const [way, ask] of Object.entries(WAYS))
    it(`by ${way}: what it holds is told while the models read it, and not once it is closed`, async () => {
      expect(await told(ask(3))).toEqual({ state: "done", problems: [], out: 1 });
      expect(await told(ask(99))).toEqual({ state: "done", problems: [], out: 0 });
      for (const level of ["opaque", "restricted", "private"] as const) {
        store.setAiAccess(PLAN, level, "portatil", { unlock: true });
        expect([level, await told(ask(3))]).toEqual([level, await told(ask(99))]);
      }
      store.setAiAccess(PLAN, "visible", "portatil", { unlock: true });
      const horas = store.schema().types[PLAN]?.fields.find((f) => f.key === "horas")?.id;
      for (const level of ["opaque", "restricted", "private"] as const) {
        store.setAiRule(
          { type: PLAN, filter: [{ field: horas as string, op: "is", value: 3 }], level },
          "portatil",
          { unlock: true },
        );
        // The rule is by the hours: a part of the collection is closed, the rest is there.
        expect([level, (await told(ask(3))).out]).toEqual([level, 0]);
        for (const r of store.aiRules()) store.removeAiRule(r.id, "portatil", { unlock: true });
      }
    });

  it("one of the owner's own, tried by an assistant with a value it chooses, finds none of them; his hand still does", async () => {
    const hand = { device: "portatil", now: Date.now() };
    const his = doc(
      ["manual", { fields: [{ key: "h", name: "Horas", type: "number" }] }],
      [
        "collection",
        {
          collection: "plan",
          action: "find",
          where: [{ field: "horas", op: "is", value: { expr: "{{ $json.h }}" } }],
        },
      ],
    );
    const { id } = ok(createAutomation(store, his as never, hand));
    const asked = async (h: number) => {
      const r = await tool("automations_test", { id, fields: { h } });
      return (JSON.parse(r.text) as { steps: { out: number }[] }).steps.at(-1)?.out;
    };
    expect([await asked(3), await asked(99)]).toEqual([1, 0]);
    store.setAiAccess(PLAN, "private", "portatil");
    expect([await asked(3), await asked(99)]).toEqual([0, 0]);
    const mine = WAYS["a search"]?.(3) as { steps: { id: string }[] };
    const kept = ok(createAutomation(store, mine as never, hand));
    const e = await tryDocument(
      store,
      (open(store, kept.id) as NonNullable<ReturnType<typeof open>>).automation,
      open(store, kept.id)?.automation.steps[0]?.id as string,
      { ...hand, trust: "personal", zone: "Europe/Madrid" },
      undefined as never,
    );
    expect(Object.values(e.steps).at(-1)?.out.main).toHaveLength(1);
  });

  it("a proposal is tried the same way", async () => {
    store.setAiAccess(PLAN, "opaque", "portatil");
    const tried = async (h: number) => {
      const r = await tool("automations_propose", { automation: WAYS["a search"]?.(h) });
      return (JSON.parse(r.text) as { tested: { steps: { out: number }[] } }).tested.steps.at(-1)
        ?.out;
    };
    expect([await tried(3), await tried(99)]).toEqual([0, 0]);
  });
});

describe("a note only known to exist is not found by what it holds (task 266)", () => {
  it("neither by a filter, nor by its words, nor by its title; listed without them, it is there", async () => {
    const ask = async () => {
      const by = async (name: string, args: Record<string, unknown>) =>
        (await tool(name, args)).text.includes('"collection": "Planes"');
      return {
        filter: await by("query", {
          collection: "Planes",
          filter: [{ property: "horas", op: "is", value: 3 }],
        }),
        words: await by("search", { query: "tomates" }),
        title: await by("read", { collection: "Planes", title: "huerto" }),
        list: await by("query", { collection: "Planes" }),
      };
    };
    expect(await ask()).toEqual({ filter: true, words: true, title: true, list: true });
    store.setAiAccess(PLAN, "opaque", "portatil");
    expect(await ask()).toEqual({ filter: false, words: false, title: false, list: true });
  });

  it("a relation written by title does not say that a row closed by a rule is there", async () => {
    const horas = store.schema().types[PLAN]?.fields.find((f) => f.key === "horas")?.id as string;
    const point = (title: string) =>
      tool("create", { collection: "Pasos", title: "Otro", properties: { de: title } });
    expect((await point("huerto")).error).toBe(false);
    store.setAiRule(
      { type: PLAN, filter: [{ field: horas, op: "is", value: 3 }], level: "private" },
      "portatil",
    );
    const said = await point("huerto");
    expect(said.error).toBe(true);
    expect(said.text).toBe((await point("nada")).text.replace("nada", "huerto"));
  });
});

describe("«Acción de Boni» does no more than the owner lets those it is for (DT-21, D-92)", () => {
  const hand = () => ({ device: "portatil", now: Date.now() });
  const his = (automation: unknown) => {
    const { id } = ok(createAutomation(store, automation as never, hand()));
    const { rev } = ok(automationView(store, id));
    ok(publish(store, id, { rev }, { ...hand(), trust: "personal" }));
    return id;
  };
  /** Runs it for real: how it ended, why, and how many rows its last step gave. */
  const ran = async (id: string) => {
    const who = { ...hand(), trust: "personal" as const, zone: "Europe/Madrid" };
    const { run } = ok(await startRun(store, id, { trigger: "s_0aaaaaaa", fields: {} }, who));
    await settled(store);
    const v = ok(runView(store, id, run.id));
    const code = (v.run.error as { failure?: { code: string } } | null)?.failure?.code;
    return [v.run.state, code ?? null];
  };
  const lets = (actor: string, level: Level | null, type = PLAN) =>
    store.access.setGrant(actor, type, level, "user:portatil");

  it("an assistant at any level below «lee» learns nothing by it, and at «nada» not even that the collection is there", async () => {
    for (const way of ["«Acción de Boni», a total", "«Acción de Boni», a query"]) {
      const ask = WAYS[way] as (h: number) => unknown;
      for (const level of ["none", "know"] as const) {
        lets("mcp:lector", level);
        expect(await told(ask(3))).toEqual(await told(ask(99)));
        expect((await told(ask(3))).state).toBe("failed");
      }
      lets("mcp:lector", "read");
      expect([(await told(ask(3))).out, (await told(ask(99))).out]).toEqual([1, 0]);
    }
    lets("mcp:lector", "none");
    const total = (type: string) =>
      tool("automations_test", {
        automation: doc(START, action("entities.aggregate", { type, op: "count" })),
      });
    expect(await total("plan")).toEqual(await total("nohay"));
  });

  it("a real run of an automation he limited is refused, saying it is his permission, and by itself does what it did", async () => {
    const reads = his(doc(START, action("entities.query", { type: "plan" })));
    const row = store.list(PLAN)[0]?.entity.id as string;
    const byId = his(doc(START, action("entities.get", { id: row })));
    const writes = his(
      doc(START, action("entities.create", { type: "plan", values: { title: "Nuevo" } })),
    );
    const waiting = () => store.journal.proposals("pending").length;
    for (const id of [reads, byId, writes]) expect(await ran(id)).toEqual(["done", null]);
    const asked = waiting();
    for (const level of ["none", "know"] as const)
      for (const id of [reads, byId, writes]) {
        lets(`automation:${id}`, level);
        expect([level, await ran(id)]).toEqual([level, ["failed", "permission.denied"]]);
      }
    lets(`automation:${writes}`, "read");
    expect(await ran(writes)).toEqual(["failed", "permission.denied"]);
    expect(waiting()).toBe(asked);
    lets(`automation:${writes}`, "propose");
    expect(await ran(writes)).toEqual(["done", null]);
    expect(waiting()).toBe(asked + 1);
  });

  it("limited in one collection, a search in all finds nothing of it, and goes on finding the rest", async () => {
    const search = his(doc(START, action("entities.search", { text: "huerto" })));
    const names = async () => {
      expect((await ran(search))[0]).toBe("done");
      const run = store.journal.automationRuns(search, { filter: "all", limit: 1 })[0]?.id ?? "";
      const [row] = store.journal.automationRunRows(run, "s_1aaaaaaa", "main", 0, 1);
      return JSON.stringify(row);
    };
    const t = store.schema().types[PASO]?.titleField as string;
    store.create(PASO, { [t]: { value: "Abonar el huerto", label: HIS } }, { actor: "user" });
    expect(await names()).toContain("tomates");
    lets(`automation:${search}`, "none");
    const after = await names();
    expect(after).toContain("Abonar el huerto");
    expect(after).not.toContain("tomates");
  });

  it("what is of every collection (the Bandeja, his flows' runs) is not for one he limited", async () => {
    for (const all of ["inbox.pending", "flows.runs"]) {
      const id = his(doc(START, action(all, {})));
      expect([all, await ran(id)]).toEqual([all, ["done", null]]);
      lets(`automation:${id}`, "none");
      expect([all, (await ran(id))[0]]).toEqual([all, "failed"]);
    }
  });

  it("DT-20: Privacidad lists what it reaches, whichever way its step names it", () => {
    const row = store.list(PLAN)[0]?.entity.id as string;
    const most = (...steps: Step[]) => {
      const { id } = ok(createAutomation(store, doc(START, ...steps) as never, hand()));
      return Object.fromEntries(
        accessList(store, { devices: null, mailType: null }).flatMap((t) =>
          t.actors.filter((a) => a.actor === `automation:${id}`).map((a) => [t.id, a.most]),
        ),
      );
    };
    expect(most(action("entities.query", { type: "plan" }))).toEqual({ [PLAN]: "read" });
    expect(most(action("entities.create", { type: "plan" }))).toEqual({ [PLAN]: "propose" });
    expect(most(action("entities.update", { id: row }))).toEqual({ [PLAN]: "propose" });
    // One only known as it runs, or a search in no collection, may be any of his.
    const every = (level: string) => ({ [PLAN]: level, [PASO]: level });
    expect(most(action("entities.get", { id: { expr: "{{ $json.x }}" } }))).toEqual(every("read"));
    expect(most(action("entities.search", { text: "x" }))).toEqual(every("read"));
  });
});

describe("a collection at «nada» is told as one that does not exist (DT-22)", () => {
  it("by the actions on a collection and by the automations that name it", async () => {
    store.access.setGrant("mcp:lector", PLAN, "none", "user:portatil");
    const page = JSON.parse((await tool("pages_create", { title: "Una" })).text).id as string;
    const asks: [string, (key: string) => Record<string, unknown>][] = [
      ["rename_collection", (type) => ({ type, name: "Otro" })],
      ["move_collection", (type) => ({ type, parent: null })],
      ["move_note", (type) => ({ id: store.list(PASO)[0]?.entity.id, type })],
      ["calendars_add", (type) => ({ type })],
      ["notes_in_tree", (type) => ({ type, on: "true" })],
      [
        "pages_add_block",
        (collection) => ({ page, block: { type: "number", collection, measure: "count" } }),
      ],
      ["automations_test", (collection) => ({ automation: find(collection) })],
      ["automations_propose", (collection) => ({ automation: find(collection) })],
    ];
    const find = (collection: string) =>
      doc(START, [
        "collection",
        { collection, action: "find", where: [{ field: "horas", op: "is", value: 3 }] },
      ]);
    for (const [name, args] of asks) {
      const [there, nowhere] = [await tool(name, args("plan")), await tool(name, args("nohay"))];
      expect([name, there]).toEqual([name, nowhere]);
      expect(there.text).not.toContain("Planes");
    }
    expect(store.schema().types[PLAN]?.name).toBe("Planes");
  });
});

describe("an assistant's token, over the server's own routes", () => {
  it("one with a scope is good for the MCP and for no other route, reading or writing", async () => {
    const ask = async (route: string, bearer: string) => {
      const [method, path] = route.split(" ") as [string, string];
      const r = await fetch(`${base}${path.replace(/:\w+/g, "x")}`, {
        method,
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        ...(method === "GET" ? {} : { body: "{}" }),
      });
      return [route, r.status, ((await r.json()) as { error?: string }).error];
    };
    store.setAiAccess(PLAN, "private", "portatil");
    const his = (await fetch(`${base}/api/data/types/${PLAN}/rows`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((r) => r.json())) as { rows: unknown[] };
    expect(his.rows).toHaveLength(1);
    const rest = Object.keys(ROUTES).filter((r) => !r.endsWith(" /api/mcp"));
    expect(rest.length).toBeGreaterThan(200);
    for (const scope of [["read"], ["read", "write", "extensions:propose"]] as const) {
      const bearer = issueSession(db, "ana", "lector", { listener: "tailnet", scope })
        ?.token as string;
      for (const route of [...rest, "GET /healthz", "GET /api/no-existe"])
        expect(await ask(route, bearer)).toEqual([route, 403, "mcp-only"]);
      const r = await fetch(`${base}/api/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(r.status).toBe(200);
    }
  });

  it("one made without a scope is closed to every other route from its first call to the MCP, keeps all its tools, and closes no other session of that device", async () => {
    const made = () =>
      issueSession(db, "ana", "de-antes", { listener: "tailnet" })?.token as string;
    const [his, script] = [made(), made()];
    const app = login(db, "ana", "una contraseña larga de ejemplo", "de-antes")?.token as string;
    const levels = async (bearer: string) => {
      const r = await fetch(`${base}/api/agent/access`, {
        headers: { authorization: `Bearer ${bearer}` },
      });
      return [r.status, ((await r.json()) as { error?: string }).error];
    };
    const tools = async (bearer: string) => {
      const r = await fetch(`${base}/api/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      return ((await r.json()) as { result: { tools: { name: string }[] } }).result.tools.length;
    };
    // Until then nothing says whose it is: a script's goes on.
    for (const bearer of [his, script, app]) expect(await levels(bearer)).toEqual([200, undefined]);
    const all = await tools(his);
    expect(all).toBeGreaterThan(40);
    expect(await levels(his)).toEqual([403, "mcp-only"]);
    expect(await tools(his)).toBe(all);
    for (const bearer of [script, app]) expect(await levels(bearer)).toEqual([200, undefined]);
  });
});
