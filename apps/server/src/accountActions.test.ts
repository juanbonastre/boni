import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decide, fakePlanner, leaf, toolsFor } from "@boni/agent";
import { label } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { ACTION_MCP, serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { flowCatalog } from "./flows.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { MCP_READS, mcpTools } from "./mcp.ts";
import { createPage } from "./pages.ts";
import { applyRoles, rolesToSet } from "./roles.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/**
 * What the owner asks of his whole account in the conversation (docs/sistema.md §4.7, D-111): some days, the last changes, a
 * page that is not open, and a query with several conditions; over HTTP with a scripted planner (no model, no network)
 * and beside what an assistant is told by the MCP.
 */
const PASSWORD = "una contraseña larga de ejemplo";
const NOW = Date.UTC(2026, 10, 3, 9, 0);
const BY = { actor: "user" as const, device: "portatil-ejemplo" };
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let http: Server;
let base: string;
let ids = new Map<string, string>();
const tokens: Record<string, string> = {};
const plans: unknown[] = [];

type Painted = { t: string; value?: unknown; items?: Painted[]; fields?: Record<string, Painted> };
type Turn = {
  status: string;
  error: string | null;
  notices?: { code: string; rule?: string }[];
  replies: { component: string; data: Record<string, Painted> }[];
};
const flat = (v: Painted | undefined): unknown =>
  v?.t === "list"
    ? (v.items ?? []).map(flat)
    : v?.t === "rec"
      ? Object.fromEntries(Object.entries(v.fields ?? {}).map(([k, x]) => [k, flat(x)]))
      : v?.value;

const send = async (as: string, path: string, body: unknown) =>
  (await (
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokens[as]}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json()) as Record<string, unknown>;
/** One call of a tool in a turn of his, and what it gave, as a list of the conversation shows it. */
async function asked(tool: string, args: Record<string, unknown>, as = "personal") {
  plans.push({
    version: 1,
    steps: [
      {
        id: "s1",
        op: "call",
        tool,
        args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, lit(v)])),
      },
      {
        id: "s2",
        op: "reply",
        component: "list",
        data: {
          items: ref(tool === "pages.read" ? "$s1.blocks" : "$s1"),
          fields: lit("title,start,end,change,by,who,text,kind"),
        },
      },
    ],
  });
  const turn = (await send(as, "/api/agent/turn", { text: "¿qué hay?" })) as unknown as Turn;
  const items = flat(turn.replies.at(-1)?.data.items) as Record<string, unknown>[] | undefined;
  return { turn, items: items ?? [] };
}
async function told(tool: string, args: unknown) {
  const r = (await send("claude", "/api/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: tool, arguments: args },
  })) as { result: { content: { text: string }[] } };
  return JSON.parse(r.result.content[0]?.text ?? "null");
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-cuenta-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const planner = fakePlanner([]);
  planner.complete = async () => ({
    json: plans.shift(),
    usage: { input: 1, output: 1 },
    model: "fake",
  });
  host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    now: () => NOW,
    tz: "Europe/Madrid",
  });
  host.turnBox = jsBox();
  const store = host.store(1);
  const { mapping: own, ...def } = calendarDef("agenda", "Agenda", "agenda");
  const { series: _s, ...mapping } = own;
  ids = seed(
    store,
    [
      {
        key: "agenda",
        name: "Agenda",
        folder: "agenda/",
        calendar: {
          ...def,
          columns: [
            ...def.columns,
            { id: "recurrence", name: "Repetición", type: "text" },
            { id: "exdates", name: "Excepciones", type: "dates" },
          ],
          mapping: { ...mapping, recurrence: "recurrence", exdates: "exdates" },
        },
      },
      { key: "tarea", name: "Tarea", folder: "tareas/", fields: { dia: "date", horas: "number" } },
      { key: "diario", name: "Diario", folder: "d/", ai: "restricted", fields: { dia: "date" } },
      { key: "salud", name: "Salud", folder: "s/", ai: "opaque", fields: { dia: "date" } },
    ],
    {
      "agenda/clase.md":
        '---\ntitle: "Clase inventada"\ndate: "2026-10-20"\nstartTime: "10:00"\nendTime: "11:30"\nrecurrence: "FREQ=WEEKLY"\n---\n',
      "tareas/pan.md": '---\ntitle: "Comprar pan"\ndia: "2026-11-03"\nhoras: 1\n---\n',
      "tareas/luz.md": '---\ntitle: "Mirar la luz"\ndia: "2026-11-05"\nhoras: 3\n---\n',
      "tareas/gas.md": '---\ntitle: "Mirar el gas"\ndia: "2026-12-01"\nhoras: 8\n---\n',
      "d/hoy.md": '---\ntitle: "Secreto del diario"\ndia: "2026-11-03"\n---\n',
      "s/cita.md": '---\ntitle: "Secreto de salud"\ndia: "2026-11-03"\n---\n',
    },
  );
  applyRoles(store, rolesToSet(store).found, "prueba");
  for (const key of ["tarea", "diario", "salud"]) {
    const t = Object.values(store.schema().types).find((x) => x.key === key);
    const f = t?.fields.find((x) => x.key === "dia");
    if (!t || !f) throw new Error(`no ${key}`);
    store.applySchema({ op: "set_roles", type: t.id, roles: { date: f.id } }, BY);
  }
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
    now: () => NOW,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const session = (as: string, o: Record<string, unknown> = {}) => {
    tokens[as] = issueSession(db, "elena", as, { listener: "tailnet", ...o })?.token as string;
  };
  session("personal", { kind: "android" });
  session("claude", { scope: ["read"] });
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the general chat reaches what an assistant does (D-111)", () => {
  it("D-111: every tool of the MCP that only reads is one of the chat's actions, or says why it is not", () => {
    /** What an assistant reads (`guide` is the memories and the collections, which each turn has) and Boni's own chat does not, each with its reason. */
    const NOT_THE_CHATS: Readonly<Record<string, string>> = {
      server_status: "the server's version and its updates: «Ajustes» says them, on a screen",
      server_measures: "the server's own numbers, for whoever looks after it",
      extensions_describe: "the catalogue of packages, for writing one",
    };
    const registry = serverRegistry();
    const chat = new Set(
      toolsFor(registry, { kind: "turn", trust: "personal" }).map((t) => t.name),
    );
    const lacking = mcpTools()
      .filter((t) => MCP_READS.has(t.name))
      .filter((t) => !(t.actions ?? []).some((a) => chat.has(a)))
      .map((t) => t.name);
    expect(lacking.filter((n) => !NOT_THE_CHATS[n])).toEqual([]);
    // Nothing waits here with a reason it no longer needs.
    expect(Object.keys(NOT_THE_CHATS).filter((n) => !lacking.includes(n))).toEqual([]);
    expect([ACTION_MCP["entities.dated"], ACTION_MCP["entities.changes"]]).toEqual([
      "timeline",
      "recent_changes",
    ]);
  });

  it("«¿qué tengo hoy y mañana?»: a repeated event on its day and a task of another collection, the same as the MCP says, and nothing closed", async () => {
    const { turn, items } = await asked("entities.dated", { from: "2026-11-03", to: "2026-11-05" });
    expect(turn.error).toBeNull();
    const chat = items.map((x) => [x.title, x.start, x.end]);
    expect(chat).toEqual([
      ["Comprar pan", "2026-11-03", null],
      ["Clase inventada", "2026-11-03T10:00", "2026-11-03T11:30"],
      ["Mirar la luz", "2026-11-05", null],
    ]);
    const mcp = await told("timeline", { from: "2026-11-03", to: "2026-11-05" });
    expect(
      mcp.notes.map((n: Record<string, unknown>) => [n.title, n.start, n.end ?? null]),
    ).toEqual(chat);
    expect(JSON.stringify(turn)).not.toContain("Secreto");
    // One collection of them, and days that are not days.
    const tasks = await asked("entities.dated", { from: "today", to: "2026-11-05", type: "tarea" });
    expect(tasks.items.map((x) => x.title)).toEqual(["Comprar pan", "Mirar la luz"]);
    expect(
      (await asked("entities.dated", { from: "2026-11-05", to: "2026-11-03" })).turn.error,
    ).toBe("tool-bad-days");
    expect(
      (await asked("entities.dated", { from: "2026-01-01", to: "2026-12-31" })).turn.error,
    ).toBe("tool-too-many-days");
  });

  it("«¿qué ha cambiado?»: each record once, who did it, and nothing of what is closed to the models", async () => {
    const store = host.store(1);
    const horas = store
      .schema()
      .types[store.get(ids.get("tareas/pan.md") as string)?.entity.type as string]?.fields.find(
        (f) => f.key === "horas",
      )?.id as string;
    const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
    for (const path of ["d/hoy.md", "s/cita.md", "tareas/pan.md"]) {
      const id = ids.get(path) as string;
      const def = store.schema().types[store.get(id)?.entity.type as string];
      store.update(
        id,
        {
          [def?.titleField as string]: {
            value: store.get(id)?.entity.values[def?.titleField as string],
            label: own,
          },
        },
        BY,
      );
    }
    store.update(ids.get("tareas/pan.md") as string, { [horas]: { value: 2, label: own } }, BY);
    const { turn, items } = await asked("entities.changes", { limit: 2 });
    expect(turn.error).toBeNull();
    expect(items[0]).toMatchObject({
      title: "Comprar pan",
      change: "changed",
      by: "user",
      who: BY.device,
    });
    // Its two changes by the same hand are one; what made it, by another, is its own.
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ change: "made" });
    expect(JSON.stringify(turn)).not.toContain("Secreto");
  });

  it("a page that is not open is read as the screen says it, in parts, and one closed to the models is not there", async () => {
    const store = host.store(1);
    const blocks = [
      { id: "t0", type: "text", text: "La página del pan" },
      {
        id: "n0",
        type: "number",
        title: "Horas",
        collection: idOf("tarea"),
        measure: "count",
        period: "all",
      },
      {
        id: "x0",
        type: "number",
        title: "Citas",
        collection: idOf("salud"),
        measure: "count",
        period: "all",
      },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, type: "text", text: `Línea ${i}` })),
    ];
    const page = createPage(store, { title: "Casa", spec: { version: 1, blocks } }, BY.device);
    const first = await asked("pages.read", { page: page.id });
    expect(first.turn.error).toBeNull();
    // The number over a closed collection is not said.
    expect(first.items).toHaveLength(29);
    expect(first.items.slice(0, 2)).toMatchObject([
      { kind: "text", text: "La página del pan" },
      { kind: "number", title: "Horas" },
    ]);
    const rest = await asked("pages.read", { page: page.id, from: 31 });
    expect(rest.items.map((x) => x.text)).toEqual(["Línea 27", "Línea 28", "Línea 29"]);
    expect((await asked("pages.read", { page: "e_ninguna" })).turn.error).toBe("tool-no-such-page");
  });

  it("«¿cuántas horas desde el 4 de noviembre?», «la más larga»: several conditions, days between two and the order, counted and summed by the code", async () => {
    const run = async (steps: unknown[]) => {
      plans.push({ version: 1, steps });
      return (await send("personal", "/api/agent/turn", { text: "horas" })) as unknown as Turn;
    };
    const call = (id: string, tool: string, args: Record<string, unknown>) => ({
      id,
      op: "call",
      tool,
      args: Object.fromEntries(
        Object.entries({ type: "tarea", ...args }).map(([k, v]) => [k, lit(v)]),
      ),
    });
    const where = { dia: { on_or_after: "2026-11-04", before: "2026-12-31" }, horas: { gt: 2 } };
    const sum = await run([
      call("s", "entities.aggregate", { op: "sum", of: "horas", where }),
      call("n", "entities.aggregate", {
        op: "count",
        where: { or: [{ horas: { gt: 7 } }, { title: "luz" }] },
      }),
      {
        id: "r",
        op: "reply",
        component: "text",
        data: { template: lit("{a} y {b}"), a: ref("$s"), b: ref("$n") },
      },
    ]);
    expect(sum.error).toBeNull();
    expect([flat(sum.replies[0]?.data.a), flat(sum.replies[0]?.data.b)]).toEqual([11, 2]);
    // The longest: ordered before it is cut; and a list walked, each item decided by the whole filter.
    const most = await run([
      call("q", "entities.query", {
        sort: "horas",
        order: "desc",
        limit: 2,
        where: { dia: { after: "2026-11-01" } },
      }),
      { id: "e", op: "call", tool: "entities.get", args: { id: ref("$item.id") }, each: ref("$q") },
      { id: "r", op: "reply", component: "list", data: { items: ref("$e"), fields: lit("title") } },
    ]);
    expect(most.error).toBeNull();
    expect((flat(most.replies[0]?.data.items) as { title: string }[]).map((x) => x.title)).toEqual([
      "Mirar el gas",
      "Mirar la luz",
    ]);
    for (const [args, error] of [
      [{ where: { nada: 1 } }, "tool-unknown-field"],
      [{ where: { dia: { before: "octubre" } } }, "tool-bad-value"],
      [{ where: {} }, "tool-bad-argument"],
      [{ sort: "nada" }, "tool-unknown-field"],
    ] as const)
      expect((await run([call("q", "entities.query", args)])).error, JSON.stringify(args)).toBe(
        error,
      );
  });

  it("P30: the whole account is read only in his own turn on a personal device, or by his assistant: no flow, no automation and nothing on its own", () => {
    const registry = serverRegistry();
    const wide = registry.all().filter((t) => t.wide);
    expect(wide.map((t) => t.name).sort()).toEqual([
      "entities.changes",
      "entities.dated",
      "pages.read",
    ]);
    const counters = { writes: 0, sensitiveReads: 0 };
    const code = label("own", "public", [{ kind: "code", id: "prueba" }]);
    for (const tool of wide) {
      const args = Object.fromEntries(
        Object.keys(tool.args).map((k) => [k, leaf("2026-11-03", code)]),
      );
      const by = (kind: string, trust = "personal", more = {}) =>
        decide({ tool, args, control: null, ...more }, { kind, trust } as never, counters).kind;
      expect([by("turn"), by("assistant")]).toEqual(["allow", "allow"]);
      expect(by("turn", "shared")).toBe("deny");
      expect(by("turn", "personal", { flow: true })).toBe("deny");
      for (const kind of ["background", "miniapp", "accepted", "automation"])
        expect(by(kind), kind).toBe("deny");
      expect(toolsFor(registry, { kind: "turn", trust: "personal" }, true)).not.toContain(tool);
      expect(toolsFor(registry, { kind: "background", trust: "personal" })).not.toContain(tool);
    }
    expect(
      flowCatalog(registry, host.store(1), []).tools.filter((t) =>
        wide.some((w) => w.name === t.name),
      ),
    ).toEqual([]);
  });
});

/** A seeded collection's id, by its key. */
function idOf(key: string): string {
  const t = Object.values(host.store(1).schema().types).find((x) => x.key === key);
  if (!t) throw new Error(`no ${key}`);
  return t.id;
}
