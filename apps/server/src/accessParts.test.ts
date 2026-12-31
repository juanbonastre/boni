/**
 * What an owner hides of a collection, a field or the records a filter matches, over the server (docs/datos.md §6.6,
 * D-100): two copies of an account that differ only in what is hidden from a connected assistant answer it the same,
 * whatever it calls. Then the list of Ajustes → Privacidad and the actors that are not assistants. Invented data only.
 */
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { label } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { startBox } from "@boni/sandbox-runner/src/server.ts";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { wireBoni } from "./automations/boni.ts";
import { heldWords } from "./automations/controls.ts";
import { docOf, made, ok, ran, START } from "./automations/run.test-util.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { createPage, getPage } from "./pages.ts";
import { activate, propose } from "./proposals.ts";
import { codeHash } from "./sandbox.ts";
import { blockFigures } from "./screen.ts";
import { seed, typeId } from "./seed.test-util.ts";

const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:portatil" }]);
const BY = { actor: "user" as const, device: "portatil" };
const PLAN = typeId("plan");
const PASO = typeId("paso");
const LECTOR = "mcp:lector";
/** The day of what is proposed and, in one copy, of a hidden record of the same name. */
const SAME = "2099-12-30";

const fieldId = (s: UserStore, type: string, key: string): string => {
  const t = s.schema().types[type];
  if (key === "$title") return t?.titleField as string;
  return key.startsWith("$") ? key : (t?.fields.find((f) => f.key === key)?.id as string);
};
const writes = (s: UserStore, type: string, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, value]) => [fieldId(s, type, k), { value, label: HIS }]),
  );
const make = (s: UserStore, type: string, values: Record<string, unknown>) =>
  s.create(type, writes(s, type, values), BY).entity.id;

// No two moments are the same one: two records written within a millisecond in one copy and not in the other would be
// listed in another order, which tells nothing of what is hidden.
const realNow = Date.now.bind(Date);
let last = 0;
vi.spyOn(Date, "now").mockImplementation(() => {
  last = Math.max(realNow(), last + 1);
  return last;
});
afterAll(() => {
  vi.restoreAllMocks();
});

/** The account's server over a folder, and what a device calls in it. */
async function boot(dir: string) {
  const db = openDb(join(dir, "system.db"));
  const host = new AgentHost({
    dataDir: dir,
    providers: { planner: fakePlanner([]), reader: fakePlanner([]) },
  });
  const app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({
      perUser: 5000,
      perAddress: 5000,
      windowMs: 60_000,
      perMinute: 50_000,
    }),
    agent: host,
  });
  wireBoni({
    reaches: () => true,
    agentOf: () => (host as unknown as { agent(n: number): unknown }).agent(1),
  } as never);
  const http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const tokens = new Map(
    ["lector", "otro", "portatil"].map((d) => [
      d,
      issueSession(db, "ana", d, { listener: "tailnet" })?.token as string,
    ]),
  );
  const call = async (method: string, path: string, body?: unknown, device = "portatil") => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${tokens.get(device)}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  const tool = async (name: string, args: unknown, device = "lector") => {
    const params = { name, arguments: args };
    const rpc = { jsonrpc: "2.0", id: 1, method: "tools/call", params };
    const { result } = (await call("POST", "/api/mcp", rpc, device)).body as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    return `${result.isError ? "ERROR " : ""}${result.content[0]?.text ?? ""}`;
  };
  const close = async () => {
    http.closeAllConnections();
    await new Promise((r) => http.close(r));
    app.close();
    host.close();
    db.close();
  };
  return { store: host.store(1), call, tool, close };
}

const CODE =
  'function mirar(input) { return { summary: "n" + input.rows.plan.length, changes: input.rows.plan.map((r) => ({ op: "ask", question: "veo " + JSON.stringify(r) })) }; }';
const manifest = (id: string, fields: string[]) => ({
  id,
  name: id,
  version: 1,
  description: "De ejemplo",
  functions: [
    {
      name: "mirar",
      code: CODE,
      hash: codeHash(CODE),
      reads: [{ collection: "plan", fields }],
      writes: [],
      asks: true,
    },
  ],
  tests: [
    {
      function: "mirar",
      name: "sin filas",
      input: { rows: { plan: [] } },
      expect: { summary: "n0", changes: [] },
    },
  ],
  needs: { reads: ["plan"], proposes: false },
});

/** Ids and times are each copy's own: the same names for both, by the order they appear in. */
const plainly = () => {
  const ids = new Map<string, string>();
  const named = (id: string) => {
    if (!ids.has(id)) ids.set(id, `ID${ids.size}`);
    return ids.get(id) as string;
  };
  return (text: string) =>
    text
      // First: the end of one may look like one of the others.
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "UUID")
      .replace(/\b[a-z]{1,4}[_-][0-9a-zA-Z-]{12,}\b/g, (id) => named(id))
      .replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "TIME")
      .replace(/\b1[78]\d{11}\b/g, "MS")
      // How much is written in the whole account is known, whoever wrote it and wherever (§6.6).
      .replace(/"(change|changes|converted|total|storage|turns)": ?[\d.]+/g, "$1")
      .replace(/"(took|worst|bytes|rest|ms|slow|db|disk)": ?[\d.]+/g, "$1");
};

let root: string;
let base: string;
let box: { close(): Promise<void> };
const ids: Record<string, string> = {};
const autos: string[] = [];
const before = process.env.BONI_SANDBOX_SOCKET;

const find = (where: unknown[]) => [
  START,
  ["Buscar", "collection", { collection: "plan", action: "find", where }],
];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "boni-parts-"));
  process.env.BONI_SANDBOX_SOCKET = join(root, "box.sock");
  box = await startBox(join(root, "box.sock"), { workers: 1 });
  base = join(root, "base");
  mkdirSync(base);
  const db = openDb(join(base, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  db.close();
  const { store: s, tool, close } = await boot(base);
  seed(
    s,
    [
      {
        key: "plan",
        name: "Planes",
        folder: "planes/",
        fields: {
          horas: "number",
          dia: "date",
          hecho: "checkbox",
          estado: { type: "select", options: ["Abierto", "Hecho"] },
        },
      },
      {
        key: "paso",
        name: "Pasos",
        folder: "pasos/",
        fields: {
          de: { type: "relation", to: "plan" },
          orden: "number",
          cuando: "date",
          luego: { type: "relation", to: "plan" },
        },
      },
    ] as never,
    {},
  );
  const option = (name: string) =>
    s
      .schema()
      .types[PLAN]?.fields.find((f) => f.key === "estado")
      ?.options?.find((o) => o.name === name)?.id;
  ids.horas = fieldId(s, PLAN, "horas");
  Object.assign(ids, { open: option("Abierto"), done: option("Hecho") });
  ids.kept = make(s, PLAN, {
    $title: "Alfa oculto",
    horas: 3,
    dia: "2026-12-24",
    estado: ids.done,
    $body: "texto alfa huerto",
  });
  ids.seen = make(s, PLAN, {
    $title: "Alfa visible",
    horas: 5,
    dia: "2026-12-25",
    estado: ids.open,
    $body: "texto alfa a la vista",
  });
  ids.ofKept = make(s, PASO, {
    $title: "Regar",
    de: ids.kept,
    orden: 1,
    $body: "ver [[Alfa oculto]]",
  });
  make(s, PASO, { $title: "Podar", de: ids.seen, orden: 2 });
  const page = createPage(s, { title: "Resumen" } as never, "portatil" as never) as { id: string };
  ids.page = page.id;
  const setup = async (name: string, args: unknown) => {
    const r = await tool(name, args, "otro");
    expect([name, r.startsWith("ERROR") ? r : ""]).toEqual([name, ""]);
    return r;
  };
  for (const block of [
    { type: "number", title: "N", period: "all", collection: "plan", measure: "count" },
    {
      type: "number",
      title: "N",
      period: "all",
      collection: "plan",
      measure: "sum",
      field: "horas",
    },
    {
      type: "database",
      collection: "plan",
      view: { layout: "table", filter: [{ field: "horas", op: "is", value: 3 }] },
    },
    { type: "control", name: "c", kind: "option", collection: "paso", field: "de" },
  ])
    ids.table = /"block":\s*"([^"]+)"/.exec(
      await setup("pages_add_block", { page: ids.page, block }),
    )?.[1] as string;
  await setup("set_roles", { type: "plan", roles: { date: "dia" } });
  ids.plans = JSON.parse(await setup("calendars_add", { type: "plan" })).id;
  await setup("set_roles", { type: "paso", roles: { date: "cuando" } });
  ids.steps = JSON.parse(await setup("calendars_add", { type: "paso" })).id;
  // One calendar for each plan, by its title.
  await setup("calendars_split", { calendar: ids.steps, field: "de" });
  s.journal.saveFlow({
    id: "de-antes",
    name: "De antes",
    trigger: { manual: true, inputs: [] },
    inputs: [],
    plan: {
      version: 1,
      steps: [{ id: "a", op: "call", tool: "entities.search", args: { text: { lit: "horas" } } }],
    },
    layout: null,
    by: "user",
    enabled: false,
    created: 1,
  } as never);
  // Boni's own records tell of what is hidden: what it answered him, a page's block, an extension's manifest.
  const system = { actor: "system" as const };
  const boni = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, label: HIS }]));
  const talk = s.create("conversation", boni({ f_title: "horas de Alfa oculto" }), system).entity
    .id;
  const replies = JSON.stringify([{ text: "Alfa oculto: 3 horas; huerto, a la vista" }]);
  const turn = { f_request: "¿Y el huerto?", f_conversation: talk, f_replies: replies };
  ids.turn = s.create("turn", boni(turn), system).entity.id;
  ids.talk = talk;
  // What waits in the Bandeja: about the one hidden, about the other one, and one that would be hidden.
  s.access.setGrant("mcp:otro", PLAN, "propose", "user:portatil");
  await setup("create", {
    collection: "Planes",
    title: "Alfa propuesta",
    properties: { estado: "Hecho" },
  });
  await setup("create", { collection: "Planes", title: "Alfa abierta", properties: { dia: SAME } });
  await setup("set_properties", { id: ids.kept, properties: { horas: 9 } });
  await setup("set_properties", { id: ids.seen, properties: { dia: "2026-12-26" } });
  s.access.setGrant("mcp:otro", PLAN, null, "user:portatil");
  ids.run = JSON.parse(
    await setup("set_properties", { id: ids.kept, properties: { horas: 6 } }),
  ).run;
  for (const [id, fields] of [
    ["mira-todo", ["horas", "$title", "$text"]],
    ["mira-titulo", ["$title"]],
  ] as const) {
    await propose(s, manifest(id, [...fields]) as never, "mcp:otro", {} as never);
    expect(activate(s, id, "portatil")).toBe(true);
  }
  ids.extension = s.list("extension")[0]?.entity.id as string;
  for (const steps of [
    find([]),
    find([{ field: "horas", op: "is", value: 3 }]),
    [
      START,
      [
        "Buscar en Boni",
        "boni.action",
        { action: "entities.search", args: [{ key: "text", value: "alfa" }] },
      ],
    ],
    [START, ["Pasos", "collection", { collection: "paso", action: "find", related: true }]],
  ]) {
    const a = made(s, steps as never);
    ok(a.publish());
    await ran(s, a.id, a.step(START[0]));
    autos.push(a.id);
  }
  const each = made(s, [
    START,
    ["Buscar", "collection", { collection: "plan", action: "find" }],
    [
      "Apuntar",
      "collection",
      {
        collection: "paso",
        action: "create",
        fields: [{ field: "orden", value: 1 }],
        permission: "ask",
      },
    ],
  ] as never);
  ok(each.publish());
  Object.assign(ids, { each: each.id, eachStart: each.step(START[0]) });
  await close();
});
afterAll(async () => {
  await box.close();
  if (before === undefined) delete process.env.BONI_SANDBOX_SOCKET;
  else process.env.BONI_SANDBOX_SOCKET = before;
  rmSync(root, { recursive: true, force: true });
});

/** An automation of the assistant's that asks Boni for one action, tried without saving. */
const boniDoes = (
  action: string,
  args: Record<string, unknown>,
): [string, Record<string, unknown>] => {
  const said = Object.entries(args).map(([key, value]) => ({ key, value }));
  const steps = [START, ["Hacer", "boni.action", { action, args: said }]];
  return ["automations_test", { automation: docOf(steps as never, new Map()) }];
};

/** Every tool, asked for what is there and for what is not, by one who may do anything else. */
function calls(): [string, Record<string, unknown>][] {
  const horas = (value: number, op = "is") => [{ property: "horas", op, value }];
  const cond = (value: number) =>
    docOf(find([{ field: "horas", op: "is", value }]) as never, new Map());
  const plan = { collection: "Planes" };
  const block = (x: object) => ({ page: ids.page, block: x });
  return [
    ["guide", {}],
    ["collections", {}],
    ["search", { query: "alfa" }],
    ["search", { query: "huerto" }],
    ["search", { query: "oculto", ...plan }],
    ["query", plan],
    ["query", { ...plan, filter: horas(3) }],
    ["query", { ...plan, filter: horas(77) }],
    ["query", { ...plan, filter: horas(4, "gt") }],
    ["query", { ...plan, filter: [{ property: "estado", op: "is", value: "Hecho" }] }],
    ["query", { ...plan, limit: 1 }],
    ["query", { collection: "Pasos" }],
    [
      "query",
      { collection: "Pasos", filter: [{ property: "de", op: "is", value: "Alfa oculto" }] },
    ],
    ["query", { collection: "Pasos", filter: [{ property: "de", op: "empty" }] }],
    ["read", { id: ids.kept }],
    // Said with a title that is not its own (D-108), a hidden one is still one that does not exist.
    ["read", { id: ids.kept, title: "Otro título" }],
    ["append", { id: ids.kept, title: "Otro título", text: "x" }],
    ["read", { id: ids.seen }],
    ["read", { id: ids.ofKept }],
    ["read", { ...plan, title: "Alfa oculto" }],
    ["read", { ...plan, title: "Alfa cambiado" }],
    ["origin", { id: ids.kept }],
    ["origin", { id: ids.seen }],
    ...[ids.page, ids.turn, ids.talk, ids.extension].flatMap(
      (id): [string, Record<string, unknown>][] => [
        ["read", { id }],
        ["origin", { id }],
      ],
    ),
    ["search", { query: "horas" }],
    boniDoes("entities.search", { text: "huerto" }),
    boniDoes("entities.get", { id: ids.kept }),
    boniDoes("entities.update", { id: ids.kept, values: { dia: "2026-03-03" } }),
    boniDoes("entities.update", { id: ids.seen, values: { horas: 3 } }),
    boniDoes("entities.update", { id: ids.seen, values: { sueldo: 3 } }),
    boniDoes("entities.update", { id: ids.ofKept, values: { de: ids.kept } }),
    boniDoes("entities.create", { type: "plan", values: { title: "x", horas: 3 } }),
    boniDoes("entities.create", { type: "plan", values: { title: "x", sueldo: 3 } }),
    boniDoes("entities.move", { id: ids.kept, type: "paso" }),
    boniDoes("entities.delete", { id: ids.kept }),
    ["inbox", {}],
    ["inbox", { text: "alfa" }],
    ["recent_changes", {}],
    ["recent_changes", { limit: 2 }],
    ["timeline", { from: "2026-12-01", to: "2026-12-31" }],
    ["free_time", { from: "2099-12-28", to: "2099-12-31" }],
    ["automations_describe", {}],
    ["automations_runs", {}],
    ["automations_propose", { automation: cond(3) }],
    ["automations_test", { automation: cond(3) }],
    ["automations_test", { automation: cond(77) }],
    ...autos.map((id): [string, Record<string, unknown>] => ["automations_test", { id }]),
    ["extensions_describe", {}],
    ["extensions_run", { extension: "mira-todo", function: "mirar" }],
    ["extensions_run", { extension: "mira-titulo", function: "mirar" }],
    ["extensions_propose", { manifest: manifest("nueva", ["horas"]) }],
    [
      "pages_add_block",
      block({ type: "number", title: "N", period: "all", collection: "plan", measure: "count" }),
    ],
    [
      "pages_add_block",
      block({
        type: "number",
        title: "N",
        period: "all",
        collection: "plan",
        measure: "sum",
        field: "horas",
      }),
    ],
    [
      "pages_add_block",
      block({
        type: "bars",
        title: "B",
        period: "all",
        collection: "paso",
        measure: "count",
        groupBy: "de",
      }),
    ],
    [
      "pages_add_block",
      block({
        type: "database",
        collection: "plan",
        view: { layout: "table", filter: [{ field: "horas", op: "is", value: 3 }] },
      }),
    ],
    [
      "pages_add_block",
      block({
        type: "control",
        name: "d",
        kind: "option",
        collection: "paso",
        field: "de",
        value: "Alfa oculto",
      }),
    ],
    ["pages_set_value", { page: ids.page, control: "c", value: "Alfa oculto" }],
    ["pages_set_value", { page: ids.page, control: "c", value: "Alfa visible" }],
    ["pages_update", { page: ids.page, title: "Otro resumen" }],
    ["calendars", {}],
    ["calendars_color", { calendar: "plan", color: "red" }],
    ["calendars_split", { calendar: ids.steps, field: "orden" }],
    ["calendars_split", { calendar: ids.steps, field: "de" }],
    ["calendars_split", { calendar: ids.plans, field: "horas" }],
    ["calendars_reminders", { calendar: ids.steps, timed: "10m" }],
    ["calendars", {}],
    ["pages_create", { title: "Nueva" }],
    [
      "pages_set_view",
      { page: ids.page, block: ids.table, view: { layout: "list", sort: { field: "horas" } } },
    ],
    ["pages_change_block", { page: ids.page, block: ids.table, set: { collection: "paso" } }],
    ["pages_change_block", { page: ids.page, block: "c", set: { name: "d" } }],
    ["pages_move_block", { page: ids.page, block: ids.table, where: "start" }],
    ["pages_remove_block", { page: ids.page, block: ids.table }],
    ["notes_in_tree", { type: "plan", on: "true" }],
    ["set_description", { collection: "Planes", description: "Lo de la huerta" }],
    ["upload_file", { path: "notas/plan.txt", content_base64: "aG9sYQ==" }],
    ["extensions_test", { manifest: manifest("nueva", ["horas"]) }],
    ["set_roles", { type: "plan", roles: { date: "dia" } }],
    [
      "collection_view",
      { type: "plan", name: "V", view: { layout: "table", sort: { field: "horas" } } },
    ],
    ["change_property", { type: "plan", field: "horas", kind: "text" }],
    ["change_property", { type: "plan", field: "estado", options: "Abierto" }],
    ["change_property", { type: "paso", field: "luego", kind: "text" }],
    ["rename_collection", { type: "plan", name: "Otros" }],
    ["move_collection", { type: "paso", parent: "plan" }],
    ["create_collection", { name: "Planes", description: "z" }],
    ["edit", { id: ids.kept, old_text: "texto alfa huerto", new_text: "x" }],
    ["edit", { id: ids.kept, body: "nuevo" }],
    ["append", { id: ids.kept, text: "más" }],
    ["append", { ...plan, title: "Alfa oculto", text: "más" }],
    ["set_properties", { id: ids.kept, properties: { dia: "2026-01-01" } }],
    ["set_properties", { id: ids.seen, properties: { horas: 5 } }],
    ["set_properties", { id: ids.seen, properties: { horas: "no es un número" } }],
    ["set_properties", { id: ids.ofKept, properties: { de: "Alfa oculto" } }],
    ["set_properties", { id: ids.ofKept, properties: { de: ids.kept } }],
    ["set_properties", { id: ids.ofKept, properties: { orden: 4 } }],
    ["move_note", { id: ids.kept, type: "paso" }],
    ["move_note", { id: ids.ofKept, type: "plan" }],
    ["trash", { id: ids.kept }],
    ["trash", { ids: [ids.kept, ids.ofKept] }],
    ["trash", { ...plan, title: "Alfa oculto" }],
    ["create", { ...plan, title: "Nuevo" }],
    ["create", { ...plan, title: "Con horas", properties: { horas: 1 } }],
    ["create", { collection: "Pasos", title: "Con", properties: { de: "Alfa oculto" } }],
    ["finanzas_close", { month: "2026-12" }],
    ["undo", { run: ids.run }],
    ["server_measures", {}],
    ["recent_changes", {}],
    ["collections", {}],
  ];
}

type Twin = {
  limit: (s: UserStore) => void;
  /**
   * What is hidden, in the first copy and in the second. That a record of its own changed, and when, is known (§6.6): a
   * hidden field is written as often in both.
   */
  differ: (s: UserStore, second: boolean) => void | Promise<unknown>;
  /** What the assistant is never told. */
  never: RegExp;
  /** Calls that say something else that is not hidden. */
  /** Whether the record `ids.kept` is one it does not know of. */
  gone?: boolean;
  skip?: (tool: string, args: Record<string, unknown>) => boolean;
};
const twins: Record<string, Twin> = {
  "a field: what it holds": {
    limit: (s) =>
      s.access.setPart(
        { actor: LECTOR, type: PLAN, field: ids.horas as string, level: "none" },
        "t",
      ),
    differ(s, second) {
      s.update(ids.kept as string, writes(s, PLAN, { horas: second ? 77 : 4 }), BY);
      s.update(ids.seen as string, writes(s, PLAN, { horas: second ? 3 : 88 }), BY);
    },
    never: /horas|\b(77|88)\b/,
  },
  "a field: that there is one": {
    limit: (s) =>
      s.access.setPart(
        { actor: LECTOR, type: PLAN, field: ids.horas as string, level: "none" },
        "t",
      ),
    differ(s, second) {
      if (!second) return;
      const field = fieldId(s, PLAN, "horas");
      s.applySchema(
        { op: "rename_field", type: PLAN, field, key: "sueldo", name: "sueldo", label: HIS },
        BY,
      );
    },
    never: /sueldo/,
    // The owner's own automations and extensions name it by its key: with another they are other ones.
    skip: (tool, args) =>
      tool === "automations_describe" ||
      tool === "extensions_describe" ||
      args.extension === "mira-todo" ||
      args.id === autos[1],
  },
  "a field: the text": {
    limit: (s) =>
      s.access.setPart({ actor: LECTOR, type: PLAN, field: "$body", level: "none" }, "t"),
    differ(s, second) {
      const $body = second ? "sin nada de eso" : "alfa sigue a la vista";
      s.update(ids.seen as string, writes(s, PLAN, { $body }), BY);
    },
    never: /a la vista|sin nada de eso|huerto/,
  },
  "the titles of a whole collection he keeps from it, which another one is split by": {
    limit: (s) => s.access.setGrant(LECTOR, PLAN, "none", "t"),
    differ(s, second) {
      s.update(
        ids.kept as string,
        writes(s, PLAN, { $title: second ? "Zeta otra" : "Zeta ocho" }),
        BY,
      );
    },
    never: /Zeta (ocho|otra)/,
  },
  "the same, closed to every model": {
    limit: (s) => s.setAiAccess(PLAN, "opaque", "t"),
    differ(s, second) {
      s.update(
        ids.kept as string,
        writes(s, PLAN, { $title: second ? "Zeta otra" : "Zeta ocho" }),
        BY,
      );
    },
    never: /Zeta (ocho|otra)/,
  },
  "the same, closed by a rule": {
    limit: (s) => void s.setAiRule({ type: PLAN, filter: DONE(s), level: "opaque" }, "t"),
    differ(s, second) {
      s.update(
        ids.kept as string,
        writes(s, PLAN, { $title: second ? "Zeta otra" : "Zeta ocho" }),
        BY,
      );
    },
    never: /Zeta (ocho|otra)/,
  },
  "the records a filter matches": {
    limit: (s) =>
      s.access.setPart(
        {
          actor: LECTOR,
          type: PLAN,
          filter: [{ field: fieldId(s, PLAN, "estado"), op: "is", value: ids.done }],
          level: "none",
        },
        "t",
      ),
    async differ(s, second) {
      if (second) {
        s.update(
          ids.kept as string,
          writes(s, PLAN, { $title: "Alfa cambiado", horas: 77, dia: "2026-01-01", $body: "otro" }),
          BY,
        );
        make(s, PLAN, { $title: "Alfa de más", horas: 3, estado: ids.done, $body: "alfa huerto" });
        make(s, PLAN, { $title: "Alfa abierta", dia: SAME, estado: ids.done });
      }
      // One of his asks for a step for each plan there is.
      s.access.setGrant(`automation:${ids.each}`, PASO, "propose", "t");
      await ran(s, ids.each as string, ids.eachStart as string);
    },
    gone: true,
    never: /Alfa (cambiado|de más|propuesta)|huerto/,
  },
};

/** Another copy of the account, open. */
let copies = 0;
async function copy() {
  const dir = join(root, `copy-${++copies}`);
  cpSync(base, dir, { recursive: true });
  return boot(dir);
}
const DONE = (s: UserStore) => [{ field: fieldId(s, PLAN, "estado"), op: "is", value: ids.done }];

describe("what a limited assistant could work out", () => {
  it("D-100: a column that links to a collection with hidden records is said as one in use, whether or not one links somewhere", async () => {
    const at = await copy();
    const ask = () => at.tool("change_property", { type: "paso", field: "luego", kind: "text" });
    at.store.access.setPart(
      { actor: LECTOR, type: PLAN, filter: DONE(at.store), level: "none" },
      "t",
    );
    const nowhere = await ask();
    expect(nowhere).toContain("in-use");
    at.store.update(ids.ofKept as string, writes(at.store, PASO, { luego: ids.kept }), BY);
    expect(await ask()).toBe(nowhere);
    // With nothing of it hidden, whether one links somewhere is its to know, as before.
    const free = await copy();
    expect(
      await free.tool("change_property", { type: "paso", field: "luego", kind: "text" }),
    ).not.toContain("in-use");
    await free.close();
    await at.close();
  });

  it("D-100: the calendars of a split one, what a run asks and how many it did leave out the hidden records, and its owner still has them", async () => {
    const at = await copy();
    at.store.access.setPart(
      { actor: LECTOR, type: PLAN, filter: DONE(at.store), level: "none" },
      "t",
    );
    at.store.access.setGrant(`automation:${ids.each}`, PASO, "propose", "t");
    await ran(at.store, ids.each as string, ids.eachStart as string);
    const [its, whole] = [await at.tool("calendars", {}), await at.tool("calendars", {}, "otro")];
    expect([its.includes("Alfa visible"), its.includes("Alfa oculto")]).toEqual([true, false]);
    expect(whole).toContain("Alfa oculto");
    const runsOf = async (device: string) =>
      JSON.parse(await at.tool("automations_runs", { id: ids.each }, device)).runs[0];
    expect(JSON.stringify(await runsOf("otro"))).toContain('"n":2');
    expect(JSON.stringify(await runsOf("lector"))).not.toContain('"n":');
    const cards = async (device: string) =>
      (JSON.parse(await at.tool("inbox", {}, device)) as { collection: string }[]).filter(
        (x) => x.collection === "Pasos",
      ).length;
    // One for each plan there is.
    expect([await cards("otro"), await cards("lector")]).toEqual([2, 0]);
    await at.close();
  });

  it("D-100: a split calendar with none of its parts told is there by itself, and only who may change its collection joins it", async () => {
    const at = await copy();
    at.store.access.setGrant(LECTOR, PLAN, "none", "t");
    // The one step with no plan would be a part of its own.
    const steps = at.store
      .list(PASO)
      .filter((x) => !x.entity.values[fieldId(at.store, PASO, "de")]);
    expect(steps).toEqual([]);
    const its = async () =>
      (
        JSON.parse(await at.tool("calendars", {})).calendars as { id: string; split?: string }[]
      ).map((c) => [c.id, c.split]);
    expect(await its()).toEqual([[ids.steps, "de"]]);
    const join = () => at.tool("calendars_split", { calendar: ids.steps, field: null });
    at.store.access.setGrant(LECTOR, PASO, "write", "t");
    expect(await join()).toMatch(/^ERROR/);
    expect(await its()).toEqual([[ids.steps, "de"]]);
    at.store.access.setGrant(LECTOR, PASO, "admin", "t");
    expect(await join()).not.toMatch(/^ERROR/);
    expect(await its()).toEqual([[ids.steps, undefined]]);
    await at.close();
  });

  it("D-100: where his calendars place a record does not say a field hidden from who asks for some days", async () => {
    const at = await copy();
    const ask = async (from: string) => {
      const said = await at.tool("timeline", { from, to: "2026-12-31" });
      return (JSON.parse(said).notes as { start: string; end?: string; title: string }[]).filter(
        (n) => n.title === "Alfa visible",
      );
    };
    const hasta = { id: "f_hasta", key: "hasta", name: "hasta", type: "date", label: HIS } as const;
    at.store.applySchema({ op: "add_field", type: PLAN, field: hasta }, BY);
    await at.tool("set_roles", { type: "plan", roles: { endDate: "hasta" } }, "otro");
    at.store.update(ids.seen as string, writes(at.store, PLAN, { hasta: "2026-12-28" }), BY);
    expect(await ask("2026-12-27")).toMatchObject([{ start: "2026-12-25", end: "2026-12-28" }]);
    const part = { actor: LECTOR, type: PLAN, field: hasta.id, level: "none" } as const;
    at.store.access.setPart(part, "t");
    expect(await ask("2026-12-27")).toEqual([]);
    const [seen, ...more] = await ask("2026-12-01");
    expect([seen?.start, seen && "end" in seen, more]).toEqual(["2026-12-25", false, []]);
    await at.close();
  });
});

describe("what he limited, seen from the rest of the server", () => {
  it("D-100: at «propone» in a field or in what a filter matches, what an assistant writes there waits in the Bandeja, and the rest is written", async () => {
    const at = await copy();
    const s = at.store;
    const limit = (part: object) =>
      s.access.setPart({ actor: LECTOR, type: PLAN, level: "propose", ...part } as never, "t");
    const waiting = () => s.journal.proposals("pending").length;
    const set = (id: string, properties: object) => at.tool("set_properties", { id, properties });
    const value = (id: string, key: string) => s.get(id)?.entity.values[fieldId(s, PLAN, key)];
    const was = waiting();
    const part = limit({ field: ids.horas });
    await set(ids.seen as string, { horas: 41 });
    expect([value(ids.seen as string, "horas"), waiting()]).toEqual([5, was + 1]);
    await set(ids.seen as string, { dia: "2026-12-28" });
    expect([value(ids.seen as string, "dia"), waiting()]).toEqual(["2026-12-28", was + 1]);
    s.access.removePart(part);
    limit({ filter: DONE(s) });
    await set(ids.kept as string, { horas: 41 });
    await set(ids.seen as string, { horas: 41 });
    expect([value(ids.kept as string, "horas"), value(ids.seen as string, "horas")]).toEqual([
      6, 41,
    ]);
    // Made one of those the filter matches, it is asked too.
    await set(ids.seen as string, { estado: "Hecho" });
    expect([value(ids.seen as string, "estado"), waiting()]).toEqual([ids.open, was + 3]);
    await at.close();
  });

  it("D-100: the mail's own id is not a field to hide from it, a figure over a hidden field gives none, and what a control holds of a hidden record is its id, as of one that never was", async () => {
    const at = await copy();
    const s = at.store;
    const blocks = getPage(s, ids.page as string)?.spec.blocks ?? [];
    const [count, sum] = blocks.map((b) => b.id) as [string, string];
    s.access.setPart({ actor: LECTOR, type: PLAN, field: ids.horas as string, level: "none" }, "t");
    s.access.setPart({ actor: LECTOR, type: PLAN, filter: DONE(s), level: "none" }, "t");
    const mine = s.access.as([LECTOR]);
    const figures = (of: UserStore, block: string) =>
      blockFigures(of, ids.page as string, block, { zone: "Europe/Madrid" });
    expect(figures(s, sum)).not.toBeNull();
    expect(figures(mine, sum)).toBeNull();
    expect(JSON.stringify(figures(s, count))).not.toBe(JSON.stringify(figures(mine, count)));
    const control = { type: "control", id: "c", name: "c", kind: "option", collection: PASO };
    const held = (v: string) =>
      heldWords(mine, { ...control, field: fieldId(s, PASO, "de") } as never, v).value;
    const never = "e_01aaaaaaaaaaaaaaaaaaaaaaaa";
    expect([held(ids.kept as string), held(never)]).toEqual([ids.kept, never]);
    expect(held(ids.seen as string)).toBe("Alfa visible");
    await at.close();
  });

  it("D-100: with one of his limited, a name taken by a collection it does not know of is not said to be", async () => {
    for (const [tool, args] of [
      ["create_collection", { name: "Planes", description: "z" }],
      ["rename_collection", { type: "paso", name: "Planes" }],
    ] as const) {
      const at = await copy();
      expect([tool, await at.tool(tool, args)]).toEqual([tool, expect.stringMatching(/^ERROR/)]);
      at.store.access.setGrant(LECTOR, PLAN, "none", "t");
      expect([tool, await at.tool(tool, args)]).toEqual([
        tool,
        expect.not.stringMatching(/^ERROR|taken/),
      ]);
      await at.close();
    }
  });
});

describe("two copies that differ only in what is hidden", () => {
  it.each(Object.keys(twins))(
    "D-100: a connected assistant cannot tell them apart by any tool · %s",
    async (name) => {
      const twin = twins[name] as Twin;
      const asks = calls().filter(([tool, args]) => !twin.skip?.(tool, args));
      const none = "e_01aaaaaaaaaaaaaaaaaaaaaaaa";
      const kept = ids.kept as string;
      /** What one copy answers, and to what is asked of the hidden record, the same of one that never was. */
      const answers = async (second: boolean) => {
        const dir = join(root, `${name.replace(/\W+/g, "-")}-${second}`);
        cpSync(base, dir, { recursive: true });
        const at = await boot(dir);
        await twin.differ(at.store, second);
        twin.limit(at.store);
        const say = plainly();
        const out: { asked: string; told: string; never: string | null }[] = [];
        for (const [tool, args] of asks) {
          const text = JSON.stringify(args);
          const told = say(await at.tool(tool, args));
          let never: string | null = null;
          if (twin.gone && text.includes(kept)) {
            const other = JSON.parse(text.replaceAll(kept, () => none));
            never = say((await at.tool(tool, other)).replaceAll(none, () => kept));
          }
          out.push({ asked: `${tool} ${text}`, told, never });
        }
        await at.close();
        return out;
      };
      // One after the other: what an automation asks of Boni goes to the server that is up.
      const [a, b] = [await answers(false), await answers(true)];
      expect(b).toEqual(a);
      for (const { asked, told, never } of a) {
        // A call refused for how it is written asks nothing of the data (D-108): it would prove nothing here.
        expect([asked, told]).not.toEqual([
          asked,
          expect.stringMatching(/: it takes |^ERROR bad filter/),
        ]);
        expect([asked, never ?? told]).toEqual([asked, told]);
        // What it said itself may come back to it in an error.
        const said = twin.never.exec(told)?.[0];
        if (said && !asked.includes(said)) expect([asked, told]).toEqual([asked, `no «${said}»`]);
      }
    },
    60_000,
  );
});
