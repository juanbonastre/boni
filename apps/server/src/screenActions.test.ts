import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner } from "@boni/agent";
import { label, newId } from "@boni/entities";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { createPage } from "./pages.ts";
import { touchedBy } from "./runInfo.ts";

/**
 * Boni over the screen (docs/sistema.md §4.7, F9, part five): what the owner asks to see, opened, filtered, lit or scrolled
 * to by the actions of the list, over HTTP with a scripted planner (no model, no network), on collections shaped like
 * his (generated ids, fields named in Spanish with accents). Nothing is written, and only his own turn moves his
 * screen (P22).
 */
const PASSWORD = "una contraseña larga de ejemplo";
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
const servers: Server[] = [];
let base: string;
const plans: unknown[] = [];
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const MOV = newId("t");
const F = { concepto: newId("f"), categoria: newId("f"), fecha: newId("f") };
const RESTAURANTES = newId("o");
const COMIDA = newId("o");
const AGENDA = newId("t");
const A = { titulo: newId("f"), dia: newId("f") };
const NOW = Date.UTC(2026, 10, 12, 9, 0);

async function login() {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: "portatil-ejemplo" }),
  });
  return ((await r.json()) as { token: string }).token;
}
const post = async (token: string, path: string, body: unknown = {}) =>
  (await (
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  ).json()) as Record<string, unknown>;
type Turn = {
  run: string;
  status: string;
  error: string | null;
  changed?: boolean;
  touched?: string[];
  replies: { component: string; data: Record<string, unknown> }[];
  notices?: { code: string; rule?: string }[];
  pending: { kind: string; id: string; view: { rows: unknown[] } } | null;
};
const turnOf = async (token: string, text: string, steps: unknown[], screen?: unknown) => {
  plans.push({ version: 1, steps });
  return (await post(token, "/api/agent/turn", {
    text,
    ...(screen ? { screen } : {}),
  })) as unknown as Turn;
};
/** A reply's data as the app reads it: the painted values' plain contents. */
const flat = (v: unknown): unknown => {
  if (!v || typeof v !== "object") return v;
  const x = v as {
    t?: string;
    value?: unknown;
    items?: unknown[];
    fields?: Record<string, unknown>;
  };
  if (x.t === "v") return x.value;
  if (x.t === "list") return (x.items ?? []).map(flat);
  if (x.t === "rec")
    return Object.fromEntries(Object.entries(x.fields ?? {}).map(([k, f]) => [k, flat(f)]));
  return Object.fromEntries(Object.entries(v).map(([k, f]) => [k, flat(f)]));
};
const replyOf = (t: Turn, component: string) => {
  const r = t.replies.find((x) => x.component === component);
  return r && { component, data: flat(r.data) as Record<string, unknown> };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-screen-actions-"));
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
  // A turn's code runs in the box (AU-260: Boni's actions run on the new engine); here, in the process.
  host.turnBox = jsBox();
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  const s = serve(app, "tailnet");
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  const store = host.store(1);
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: MOV,
        key: "movimientos",
        name: "Movimientos",
        fields: [
          { id: F.concepto, key: "concepto", name: "Concepto", type: "text", label: own },
          {
            id: F.categoria,
            key: "categoria",
            name: "Categoría",
            type: "select",
            options: [
              { id: COMIDA, name: "Comida", label: own },
              { id: RESTAURANTES, name: "Restaurantes", label: own },
            ],
            label: own,
          },
          { id: F.fecha, key: "fecha", name: "Fecha", type: "date", label: own },
        ],
        titleField: F.concepto,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: AGENDA,
        key: "agenda",
        name: "Agenda",
        fields: [
          { id: A.titulo, key: "titulo", name: "Título", type: "text", label: own },
          { id: A.dia, key: "dia", name: "Día", type: "date", label: own },
        ],
        titleField: A.titulo,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  for (const [titulo, dia] of [
    ["Dentista", "2026-11-12"],
    ["Llamar al banco", "2026-11-12"],
    ["Cumpleaños de ejemplo", "2026-11-20"],
  ])
    store.create(
      AGENDA,
      { [A.titulo]: { value: titulo, label: own }, [A.dia]: { value: dia, label: own } },
      { actor: "user", device: "portatil-ejemplo" },
    );
});

afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("Boni over the screen: open, filter, light, scroll (docs/sistema.md §4.7, F9)", () => {
  it("«enséñame los movimientos de restaurantes de octubre»: the collection opened filtered, by ids, and nothing written", async () => {
    const token = await login();
    const t = await turnOf(token, "enséñame los movimientos de restaurantes de octubre", [
      {
        id: "f",
        op: "call",
        tool: "screen.filter",
        args: {
          collection: lit("movimientos"),
          where: lit({
            categoria: "Restaurantes",
            fecha: { after: "2026-09-30", before: "2026-11-01" },
          }),
          caption: lit("Restaurantes de octubre"),
        },
      },
    ]);
    expect([t.status, t.error]).toEqual(["done", null]);
    expect(replyOf(t, "filter")?.data).toEqual({
      collection: "movimientos",
      rules: [
        { field: F.categoria, op: "is", value: RESTAURANTES },
        { field: F.fecha, op: "after", value: "2026-09-30" },
        { field: F.fecha, op: "before", value: "2026-11-01" },
      ],
      caption: "Restaurantes de octubre",
    });
    // A screen act writes nothing: no operation, no «Deshacer».
    expect(host.store(1).log({ run: t.run })).toEqual([]);
    expect(t.changed).toBeFalsy();
    // «o» (task 75): a group of rules, one of which holds, beside the rules that all hold.
    const or = await turnOf(token, "los de comida o restaurantes de octubre", [
      {
        id: "f",
        op: "call",
        tool: "screen.filter",
        args: {
          collection: lit("movimientos"),
          where: lit({
            or: [{ categoria: "Comida" }, { categoria: "Restaurantes" }],
            fecha: { after: "2026-09-30" },
          }),
        },
      },
    ]);
    expect(replyOf(or, "filter")?.data).toEqual({
      collection: "movimientos",
      rules: [
        {
          join: "or",
          rules: [
            { field: F.categoria, op: "is", value: COMIDA },
            { field: F.categoria, op: "is", value: RESTAURANTES },
          ],
        },
        { field: F.fecha, op: "after", value: "2026-09-30" },
      ],
    });
    // A group of one rule, or a rule of the group with two ops, is refused: one level, one rule each.
    for (const where of [
      { or: [{ categoria: "Comida" }] },
      { or: [{ categoria: "Comida" }, { fecha: { after: "2026-09-30", before: "2026-11-01" } }] },
    ]) {
      const off = await turnOf(token, "los de comida", [
        {
          id: "f",
          op: "call",
          tool: "screen.filter",
          args: { collection: lit("movimientos"), where: lit(where) },
        },
      ]);
      expect(replyOf(off, "filter")).toBeUndefined();
    }
    // A value the collection does not have is refused, never guessed.
    const bad = await turnOf(token, "los de viajes", [
      {
        id: "f",
        op: "call",
        tool: "screen.filter",
        args: { collection: lit("movimientos"), where: lit({ categoria: "Viajes" }) },
      },
    ]);
    expect(replyOf(bad, "filter")).toBeUndefined();
    expect(JSON.stringify(bad)).toContain("unknown-value");
    // Days counted from today, and one's own day in (task 220, problem 314).
    const week = await turnOf(token, "los de esta semana, hasta hoy", [
      {
        id: "f",
        op: "call",
        tool: "screen.filter",
        args: {
          collection: lit("movimientos"),
          where: lit({ fecha: { is: "this_week", on_or_before: "today" } }),
        },
      },
    ]);
    expect(replyOf(week, "filter")?.data).toMatchObject({
      rules: [
        { field: F.fecha, op: "is", value: "this_week" },
        { field: F.fecha, op: "on_or_before", value: "today" },
      ],
    });
    // An operation that does not fit the field, or a day that is not one, is refused too.
    for (const where of [
      { fecha: { after: "octubre" } },
      { concepto: { before: "2026-10-01" } },
      { concepto: { on_or_after: "2026-10-01" } },
    ]) {
      const off = await turnOf(token, "los de octubre", [
        {
          id: "f",
          op: "call",
          tool: "screen.filter",
          args: { collection: lit("movimientos"), where: lit(where) },
        },
      ]);
      expect(replyOf(off, "filter")).toBeUndefined();
      expect(JSON.stringify(off)).toContain("bad-value");
    }
  });

  it("«ábreme Agenda»: opened, with today's lit by the rows a tool gave", async () => {
    const token = await login();
    const t = await turnOf(token, "ábreme Agenda", [
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("agenda"), field: lit("dia"), equals: lit("2026-11-12") },
      },
      { id: "o", op: "call", tool: "screen.open", args: { collection: lit("agenda") } },
      { id: "h", op: "call", tool: "screen.highlight", args: { target: ref("$q") } },
    ]);
    expect([t.status, t.error]).toEqual(["done", null]);
    expect(replyOf(t, "open")?.data).toEqual({ collection: "agenda" });
    const lit2 = replyOf(t, "highlight")?.data as { at: string[]; names: string[] };
    expect(lit2.at).toHaveLength(2);
    for (const k of lit2.at) expect(k).toMatch(/^row:e_/);
    expect([...lit2.names].sort()).toEqual(["Dentista", "Llamar al banco"]);
  });

  it("what is lit or scrolled to is what the screen or a tool gave, never a model's own key", async () => {
    const token = await login();
    const store = host.store(1);
    const id = store.list(AGENDA).find((e) => e.entity.values[A.titulo] === "Dentista")?.entity.id;
    const screen = { open: { kind: "collection", id: AGENDA }, pointed: [{ kind: "row", id }] };
    const t = await turnOf(
      token,
      "llévame a esta",
      [{ id: "s", op: "call", tool: "screen.scroll", args: { target: ref("$screen.pointed[0]") } }],
      screen,
    );
    expect(replyOf(t, "scroll")?.data).toMatchObject({ at: [`row:${id}`], names: ["Dentista"] });
    // A key the model wrote is refused by the plan's check, before anything runs.
    const made = await turnOf(token, "resalta la del dentista", [
      { id: "h", op: "call", tool: "screen.highlight", args: { target: lit(`row:${id}`) } },
    ]);
    expect(replyOf(made, "highlight")).toBeUndefined();
  });

  it("«¿por qué paró el flujo de ayer?»: its runs read, and the one that stopped opened over the map", async () => {
    const token = await login();
    const store = host.store(1);
    const made = (await post(token, "/api/agent/flows", { name: "Resumen de ejemplo" })) as {
      id: string;
    };
    const yesterday = NOW - 86_400_000;
    store.journal.startRun({
      id: "run-ayer",
      turn: null,
      origin: "background",
      device: null,
      started: yesterday,
      flow: made.id,
      flowVersion: 1,
    });
    store.journal.step({
      run: "run-ayer",
      step: "leer",
      kind: "read",
      decision: "allow",
      rule: "P1",
      detail: null,
      at: yesterday,
    });
    store.journal.step({
      run: "run-ayer",
      step: "aviso",
      kind: "call",
      decision: "deny",
      rule: "P7",
      detail: { reason: "background-egress" },
      at: yesterday,
    });
    store.journal.finishRun("run-ayer", "stopped", null, yesterday + 1000);
    const t = await turnOf(token, "¿por qué paró el flujo de ayer?", [
      { id: "r", op: "call", tool: "flows.runs", args: { flow: lit(made.id), limit: lit(3) } },
      {
        id: "o",
        op: "call",
        tool: "screen.open",
        args: { run: ref("$r[0].run"), map: lit(true), caption: lit("Paró en «aviso»") },
      },
    ]);
    expect([t.status, t.error]).toEqual(["done", null]);
    expect(replyOf(t, "open")?.data).toEqual({
      run: "run-ayer",
      map: true,
      caption: "Paró en «aviso»",
    });
    // What the model read: when, how it ended and where, in codes.
    const runs = store.journal.steps(t.run).find((s) => s.step === "r");
    expect(runs?.decision).toBe("allow");
    const facts = (await post(forMcp(db, token), "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "flows_runs", arguments: { flow: made.id } },
    })) as { result: { content: { text: string }[] } };
    expect(JSON.parse(facts.result.content[0]?.text ?? "{}")).toEqual({
      runs: [
        {
          run: "run-ayer",
          flow: { id: made.id, name: "Resumen de ejemplo" },
          day: "2026-11-11",
          time: "10:00",
          status: "stopped",
          stopped: { step: "aviso", decision: "deny", rule: "P7", code: "background-egress" },
        },
      ],
    });
    // A run's id the model wrote is not one a tool gave.
    const bad = await turnOf(token, "abre esa", [
      { id: "o", op: "call", tool: "screen.open", args: { run: lit("run-ayer"), map: lit(true) } },
    ]);
    expect(replyOf(bad, "open")).toBeUndefined();
  });

  it("a plan acts on a flow he points at, its trigger as its steps, through the list's actions", async () => {
    const token = await login();
    const store = host.store(1);
    const made = (await post(token, "/api/agent/flows", { name: "Avisar de ejemplo" })) as {
      id: string;
    };
    const screen = { pointed: [{ kind: "step", flow: made.id, step: "trigger" }] };
    const t = await turnOf(
      token,
      "enciende este",
      [
        {
          id: "e",
          op: "call",
          tool: "flows.enable",
          args: { flow: ref("$screen.pointed[0].flow.id"), on: lit(true) },
        },
      ],
      screen,
    );
    // His touch (P21): a card naming the flow he pointed at.
    expect(t.pending?.kind).toBe("confirm");
    expect(JSON.stringify(t.pending?.view.rows)).toContain("Avisar de ejemplo");
    expect(store.journal.flow(made.id)?.enabled).toBe(false);
    // And it is lit where he pointed (the trigger's key on the map and the canvas).
    const lit2 = await turnOf(
      token,
      "señálamelo",
      [{ id: "h", op: "call", tool: "screen.highlight", args: { target: ref("$screen.pointed") } }],
      screen,
    );
    expect(replyOf(lit2, "highlight")?.data).toMatchObject({ at: [`step:${made.id}/trigger`] });
  });

  it("an automation opens in its editor or on the map, and a plan acts on the one he points at (task 292)", async () => {
    const token = await login();
    const store = host.store(1);
    const id = "resumen-x1";
    const doc = JSON.stringify({
      format: 1,
      id,
      version: 0,
      name: "Resumen de ejemplo",
      steps: [{ id: "s_a", name: "Inicio", type: "manual", params: { fields: [] } }],
      arrows: [],
      settings: {},
    });
    store.journal.createAutomation(
      { id, by: "user", created: NOW },
      { id, name: "Resumen de ejemplo", trigger: "manual", doc, device: null, updated: NOW },
    );
    const screen = { pointed: [{ kind: "flow", id, automation: true }] };
    const it = ref("$screen.pointed[0].id");
    const open = (args: Record<string, unknown>) =>
      turnOf(token, "ábremela", [{ id: "o", op: "call", tool: "screen.open", args }], screen);
    const editor = await open({ automation: it });
    expect([editor.status, editor.error]).toEqual(["done", null]);
    expect(replyOf(editor, "open")?.data).toEqual({ automation: id });
    expect(replyOf(await open({ automation: it, map: lit(true) }), "open")?.data).toEqual({
      automation: id,
      map: true,
    });
    // One thing at a time, and an id that is none is refused.
    expect(replyOf(await open({ automation: it, flow: it }), "open")).toBeUndefined();
    expect(replyOf(await open({ automation: lit("../otro") }), "open")).toBeUndefined();
    // Lit where he pointed, by the app's own key.
    const lit2 = await turnOf(
      token,
      "señálamela",
      [{ id: "h", op: "call", tool: "screen.highlight", args: { target: ref("$screen.pointed") } }],
      screen,
    );
    expect(replyOf(lit2, "highlight")?.data).toMatchObject({
      at: [`automation:${id}`],
      names: ["Resumen de ejemplo"],
    });
  });

  it("only his own turn moves his screen: never what Boni does on its own (P22)", async () => {
    const bg = await host.agent(1).background({
      version: 1,
      steps: [{ id: "o", op: "call", tool: "screen.open", args: { collection: lit("agenda") } }],
    });
    // Its catalog has no screen at all, and the policy would deny it (P22, units.test.ts).
    expect(bg.status).toBe("stopped");
    expect(JSON.stringify(bg.replies)).not.toContain('"open"');
  });
});

describe("what a turn wrote, for the app to light by itself (task 104, §4.7)", () => {
  const titled = (titulo: string) => ({
    id: "c",
    op: "call",
    tool: "entities.create",
    args: {
      type: lit("agenda"),
      values: { fn: "obj", args: [lit("titulo"), lit(titulo), lit("dia"), lit("2026-11-13")] },
    },
  });

  it("I-46: the answer of a turn that wrote names what changed by the server's own keys, without the plan asking", async () => {
    const token = await login();
    const store = host.store(1);
    const t = await turnOf(token, "apunta que llamo a la biblioteca", [titled("Biblioteca")]);
    expect([t.status, t.error, t.changed]).toEqual(["done", null, true]);
    const id = store.list(AGENDA).find((e) => e.entity.values[A.titulo] === "Biblioteca")
      ?.entity.id;
    expect(t.touched).toEqual([`row:${id}`]);
    // The plan lit nothing: it is not one of its replies.
    expect(t.replies.map((r) => r.component)).not.toContain("highlight");
    // A turn that wrote nothing says nothing of it.
    const read = await turnOf(token, "¿qué tengo?", [
      { id: "q", op: "call", tool: "entities.query", args: { type: lit("agenda") } },
    ]);
    expect(read.changed).toBeFalsy();
    expect("touched" in read).toBe(false);
  });

  it("I-46: a run that goes on after its card names only what it wrote since, and never what it deleted", async () => {
    const token = await login();
    const store = host.store(1);
    const gone = store.create(
      AGENDA,
      { [A.titulo]: { value: "Sobra", label: own }, [A.dia]: { value: "2026-11-12", label: own } },
      { actor: "user", device: "portatil-ejemplo" },
    ).entity.id;
    const t = await turnOf(
      token,
      "apunta la revisión y borra esta",
      [
        titled("Revisión"),
        {
          id: "d",
          op: "call",
          tool: "entities.delete",
          args: { id: ref("$screen.pointed[0].id") },
        },
        { ...titled("Después"), id: "c2" },
      ],
      { pointed: [{ kind: "row", id: gone }] },
    );
    expect(t.pending?.kind).toBe("confirm");
    expect(t.touched).toHaveLength(1);
    const on = (await post(token, "/api/agent/confirm", {
      run: t.run,
      confirmation: t.pending?.id,
    })) as unknown as Turn;
    expect([on.status, on.error]).toEqual(["done", null]);
    expect(store.get(gone)?.entity.deleted).toBeDefined();
    const since = store.list(AGENDA).find((e) => e.entity.values[A.titulo] === "Después");
    expect(on.touched).toEqual([`row:${since?.entity.id}`]);
    expect(t.touched).not.toContain(on.touched?.[0]);
  });

  it("a page by its blocks that changed, a page left without one as the page, and a new collection", async () => {
    const store = host.store(1);
    const by = (run: string) => ({ actor: "system" as const, run });
    const at = (run: string) => touchedBy(store, run);
    const text = (id: string, t: string) => ({ id, type: "text" as const, text: t });
    const page = createPage(store, {
      title: "Lecturas",
      spec: { version: 1, blocks: [text("a", "uno"), text("b", "dos")] },
    });
    const spec = (blocks: unknown[]) => ({
      f_spec: { value: JSON.stringify({ version: 1, blocks }), label: own },
    });
    const write = (run: string, blocks: unknown[]) => store.update(page.id, spec(blocks), by(run));
    write("p1", [text("a", "uno"), text("b", "DOS"), text("c", "tres")]);
    expect(at("p1")).toEqual([`block:${page.id}/b`, `block:${page.id}/c`]);
    write("p2", [text("a", "uno"), text("b", "DOS")]);
    expect(at("p2")).toEqual([`row:${page.id}`]);
    // What was taken out since is not there to light.
    expect(at("p1")).toEqual([`block:${page.id}/b`]);
    const def = store.schema().types[AGENDA];
    if (!def) throw new Error("no type");
    store.applySchema(
      { op: "create_type", type: { ...def, id: "t_planta", key: "planta", name: "Plantas" } },
      by("p3"),
    );
    expect(at("p3")).toEqual(["collection:t_planta"]);
    store.undoRun("p3", { actor: "user" });
    expect(at("p3")).toEqual([]);
  });
});

describe("the controls on the screen: named, lit and prepared through the policy (task 167, §4.7)", () => {
  /** What the app sends of an open collection with its «Nuevo», his Bandeja's «Aceptar» and the sidebar's «+». */
  const SCREEN = {
    open: { kind: "collection", id: AGENDA },
    controls: [
      { action: "entities.create" },
      { action: "inbox.accept" },
      { action: "pages.create" },
      { action: "no.existe" },
    ],
  };
  const names = {
    id: "t",
    op: "reply",
    component: "list",
    data: { items: ref("$screen.controls"), fields: lit("name") },
  };

  it("A-57: «¿qué puedo hacer aquí?» names the controls there by the app's words, lights them and runs nothing", async () => {
    const token = await login();
    const store = host.store(1);
    const before = store.list(AGENDA).length;
    const t = await turnOf(
      token,
      "¿qué puedo hacer aquí?",
      [
        names,
        {
          id: "h",
          op: "call",
          tool: "screen.highlight",
          args: { target: ref("$screen.controls") },
        },
      ],
      SCREEN,
    );
    expect([t.status, t.error]).toEqual(["done", null]);
    expect(JSON.stringify(replyOf(t, "list")?.data)).toContain("Nueva página");
    expect(replyOf(t, "highlight")?.data).toEqual({
      at: ["control:entities.create", "control:inbox.accept", "control:pages.create"],
      names: ["Nuevo", "Aceptar", "Nueva página"],
    });
    expect(t.changed).toBeFalsy();
    expect(store.list(AGENDA)).toHaveLength(before);
  });

  it("A-57: «pulsa Nuevo» lights it, asks what is missing and makes the record by its action, lit when it is written", async () => {
    const token = await login();
    const store = host.store(1);
    const t = await turnOf(
      token,
      "pulsa Nuevo",
      [
        {
          id: "h",
          op: "call",
          tool: "screen.highlight",
          args: { target: ref("$screen.controls[0]") },
        },
        { id: "q", op: "ask", control: "text", prompt: lit("¿Qué título le pongo?") },
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: ref("$screen.open.collection"),
            values: { fn: "obj", args: [lit("titulo"), ref("$q")] },
          },
        },
      ],
      SCREEN,
    );
    // Lit as it asks, before anything is written.
    expect([t.status, t.pending?.kind]).toEqual(["waiting", "ask"]);
    expect(replyOf(t, "highlight")?.data).toEqual({
      at: ["control:entities.create"],
      names: ["Nuevo"],
    });
    expect("touched" in t).toBe(false);
    const on = (await post(token, "/api/agent/answer", {
      run: t.run,
      ask: t.pending?.id,
      text: "Pulsado",
    })) as unknown as Turn;
    expect([on.status, on.error]).toEqual(["done", null]);
    const id = store.list(AGENDA).find((e) => e.entity.values[A.titulo] === "Pulsado")?.entity.id;
    expect(on.touched).toEqual([`row:${id}`]);
  });

  it("A-57: a control never goes round the policy: his touch waits for his «Sí», and a key the model writes is refused", async () => {
    const token = await login();
    const store = host.store(1);
    const made = (await post(token, "/api/agent/flows", { name: "Ordenar de ejemplo" })) as {
      id: string;
    };
    const screen = {
      open: { kind: "flows", id: made.id },
      controls: [{ action: "flows.enable", on: { kind: "flow", id: made.id } }],
    };
    const t = await turnOf(
      token,
      "pulsa Encender",
      [
        {
          id: "h",
          op: "call",
          tool: "screen.highlight",
          args: { target: ref("$screen.controls[0]") },
        },
        {
          id: "e",
          op: "call",
          tool: "flows.enable",
          args: { flow: ref("$screen.controls[0].on.id"), on: lit(true) },
        },
      ],
      screen,
    );
    expect(replyOf(t, "highlight")?.data).toMatchObject({
      at: [`control:flows.enable@flow:${made.id}`],
    });
    expect(t.pending?.kind).toBe("confirm");
    expect(store.journal.flow(made.id)?.enabled).toBe(false);
    // The model names no control of its own.
    const bad = await turnOf(
      token,
      "pulsa Nuevo",
      [
        {
          id: "h",
          op: "call",
          tool: "screen.highlight",
          args: { target: lit("control:entities.create") },
        },
      ],
      SCREEN,
    );
    expect(replyOf(bad, "highlight")).toBeUndefined();
  });
});
