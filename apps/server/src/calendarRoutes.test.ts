import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, ToolRegistry } from "@boni/agent";
import { label, newId } from "@boni/entities";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { addCalendar, CALENDAR_DEFS, calendarDefs } from "./calendarStore.ts";
import { notesInTree } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";

/**
 * The routes that run their action itself (`ROUTE_RUNS`, docs/sistema.md §4.1, task 95): Boni Calendar's «Añadir
 * calendario», «Separar por», its colour, its properties and «Quitar», and a collection's notes in the tree, over HTTP
 * as the apps call them (by ids), on a collection shaped like the owner's. Each answers what it always did, and without the list of
 * actions the policy refuses each one (P0).
 */
const SIGN_IN = "una contraseña larga de ejemplo";
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const VIAJE = newId("t");
const AGENDA = newId("t");
const OTRO_TIPO = newId("f");
const DIA = newId("f");
const F = { titulo: newId("f"), salida: newId("f"), tipo: newId("f") };
let dir: string;
let db: Db;
let host: AgentHost;
const apps: { app: App; server: Server; base: string }[] = [];

async function start(actions?: ToolRegistry, write = true): Promise<string> {
  const app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write,
    ...(actions ? { actions } : {}),
  });
  const server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  apps.push({ app, server, base });
  return base;
}
async function signedIn(base: string) {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: SIGN_IN, device: "portatil-ejemplo" }),
  });
  const token = ((await r.json()) as { token: string }).token;
  return async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
}
const mine = () => calendarDefs(host.store(1)).filter((p) => p.type === VIAJE);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-calendar-routes-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", SIGN_IN);
  const planner = fakePlanner([]);
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  const store = host.store(1);
  const opt = (name: string) => ({ id: newId("o"), name, label: own });
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: VIAJE,
        key: "viajes",
        name: "Viajes",
        fields: [
          { id: F.titulo, key: "titulo", name: "Título", type: "text", label: own },
          { id: F.salida, key: "salida", name: "Salida", type: "date", label: own },
          {
            id: F.tipo,
            key: "tipo",
            name: "Tipo",
            type: "select",
            options: [opt("Trabajo"), opt("Familia")],
            label: own,
          },
        ],
        titleField: F.titulo,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.applySchema(
    { op: "set_roles", type: VIAJE, roles: { date: F.salida } },
    { actor: "import" },
  );
  // An account keeps a calendar already (one with none has no calendar's routes): his «Agenda».
  const dia = DIA;
  const nombre = newId("f");
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: AGENDA,
        key: "agenda",
        name: "Agenda",
        fields: [
          { id: nombre, key: "nombre", name: "Nombre", type: "text", label: own },
          { id: dia, key: "dia", name: "Día", type: "date", label: own },
          {
            id: OTRO_TIPO,
            key: "tipo",
            name: "Tipo",
            type: "select",
            options: [opt("Clase")],
            label: own,
          },
        ],
        titleField: nombre,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.applySchema({ op: "set_roles", type: AGENDA, roles: { date: dia } }, { actor: "import" });
  expect(addCalendar(store, AGENDA)).not.toBeNull();
});
afterAll(async () => {
  for (const { app, server } of apps) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    app.close();
  }
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the routes that run their action itself (ROUTE_RUNS, task 95)", () => {
  it("Boni Calendar adds, splits, colours and takes away a calendar by its ids, with the answers it always had", async () => {
    const call = await signedIn(await start());
    expect(await call("POST", "/api/collections/add", { type: newId("t") })).toEqual({
      status: 409,
      body: { error: "not-a-candidate" },
    });
    const added = await call("POST", "/api/collections/add", { type: VIAJE });
    expect(added.status).toBe(200);
    const id = added.body.id as string;
    expect(added.body).toEqual({ id });
    expect(mine()[0]?.def.id).toBe(id);
    expect((await call("POST", "/api/collections/add", { type: VIAJE })).status).toBe(409);

    // By the field's id, as the calendar sends it: one calendar per «Tipo».
    expect(await call("POST", "/api/collections/split", { id, field: newId("f") })).toEqual({
      status: 400,
      body: { error: "bad-field" },
    });
    // A field of another collection, with the same name as the calendar's, is not the calendar's.
    expect(await call("POST", "/api/collections/split", { id, field: OTRO_TIPO })).toEqual({
      status: 400,
      body: { error: "bad-field" },
    });
    expect(await call("POST", "/api/collections/split", { id: "otro", field: F.tipo })).toEqual({
      status: 404,
      body: { error: "no-such-calendar" },
    });
    // With the version whose snapshot has the change: what the screen waits for, also when it came before the answer.
    const version = expect.any(Number);
    expect(await call("POST", "/api/collections/split", { id, field: F.tipo })).toEqual({
      status: 200,
      body: { version },
    });
    expect(mine().length).toBe(2);
    const first = mine()[0]?.def.id as string;
    const coloured = await call("POST", "/api/collections/color", { id: first, color: "#22aa55" });
    expect(coloured).toEqual({ status: 200, body: { version } });
    expect((await call("GET", "/api/snapshot", undefined)).body.version).toBe(
      coloured.body.version,
    );
    expect(mine()[0]?.def.color).toBe("#22aa55");
    expect(await call("POST", "/api/collections/color", { id: first, color: "verde" })).toEqual({
      status: 404,
      body: { error: "no-such-calendar" },
    });

    // Taken away by the definition's id (what «Quitar» sends for a split one): all of it goes.
    expect(await call("POST", "/api/collections/remove", { id })).toEqual({
      status: 200,
      body: { type: VIAJE },
    });
    expect(mine()).toEqual([]);
    expect(await call("POST", "/api/collections/remove", { id })).toEqual({
      status: 404,
      body: { error: "no-such-calendar" },
    });
  });

  it("the properties of a calendar are saved, or refused with the reason, over a server that writes (task 210)", async () => {
    const base = await start();
    const call = await signedIn(base);
    const path = "/api/collections/definition";
    const snapshot = async () =>
      (await call("GET", "/api/snapshot", undefined)).body as unknown as {
        version: number;
        collections: { id: string; name: string; columns: { id: string; field?: boolean }[] }[];
        rows: { id: string; collectionId: string; values: Record<string, unknown> }[];
      };
    const agenda = async () => {
      const s = await snapshot();
      return { version: s.version, ...s.collections.find((c) => c.id === "agenda") };
    };
    const store = host.store(1);
    const defs = store.setting(CALENDAR_DEFS);
    const id = "agenda";
    const was = await agenda();
    const saved = await call("POST", path, {
      id,
      name: "Mi agenda",
      set: [{ id: "p-mxxqx0v40t9", name: "Aula", type: "text" }],
    });
    // The version it answers is the one whose snapshot has the change.
    expect(saved.status).toBe(200);
    const now = await agenda();
    expect(saved.body).toEqual({ version: now.version });
    expect(now.version).toBeGreaterThan(was.version);
    expect(now.name).toBe("Mi agenda");
    expect(now.columns).toContainEqual({ id: "p-mxxqx0v40t9", name: "Aula", type: "text" });

    // An event with a value in it: the column Boni shows is called «Aula».
    const row = {
      id: "ev-nuevo",
      collectionId: id,
      values: { Nombre: "Clase inventada", Día: "2026-10-22", "p-mxxqx0v40t9": "B-12" },
      created: 0,
      updated: 0,
    };
    const wrote = await call("POST", "/api/apply", {
      base: now.version,
      changes: [{ op: "upsert", row }],
    });
    expect(wrote.status).toBe(200);
    const fields = () => store.schema().types[AGENDA]?.fields.map((f) => f.name);
    expect(fields()).toEqual(["Nombre", "Día", "Tipo", "Aula"]);
    // The column has its field now, and the devices know: it is changed in Boni.
    const aula = async () => (await agenda()).columns?.find((c) => c.id === "p-mxxqx0v40t9");
    expect(await aula()).toEqual({ id: "p-mxxqx0v40t9", name: "Aula", type: "text", field: true });
    expect(await call("POST", path, { id, set: [{ id: "p-mxxqx0v40t9", name: "Sala" }] })).toEqual({
      status: 400,
      body: { error: "of-collection" },
    });

    // Taken out: gone from the calendar; its column and its value are still Boni's.
    expect((await call("POST", path, { id, remove: ["p-mxxqx0v40t9"] })).status).toBe(200);
    expect((await agenda()).columns?.some((c) => c.id === "p-mxxqx0v40t9")).toBe(false);
    expect(fields()).toContain("Aula");
    expect(JSON.stringify(store.list(AGENDA))).toContain("B-12");

    const refused = async (body: unknown, status: number, error: string) =>
      expect(await call("POST", path, body)).toEqual({ status, body: { error } });
    await refused({ id, remove: ["Día"] }, 400, "in-use");
    await refused({ id, name: " " }, 400, "bad-name");
    await refused({ id }, 400, "bad-edit");
    await refused({ id: "nada", name: "Otra" }, 404, "no-such-calendar");
    await refused({ name: "Otra" }, 400, "bad-request");
    expect((await agenda()).name).toBe("Mi agenda");

    const reader = await signedIn(await start(undefined, false));
    expect(await reader("POST", path, { id, name: "Otra" })).toEqual({
      status: 403,
      body: { error: "read-only" },
    });
    expect((await agenda()).name).toBe("Mi agenda");
    store.setSetting(CALENDAR_DEFS, defs);
  });

  it("a collection's notes in the tree, by its id", async () => {
    const call = await signedIn(await start());
    expect(await call("PUT", `/api/data/types/${VIAJE}/tree`, { notes: true })).toEqual({
      status: 200,
      body: {},
    });
    expect(notesInTree(host.store(1), host.store(1).schema().types[VIAJE] as never)).toBe(true);
    expect(await call("PUT", `/api/data/types/${VIAJE}/tree`, { notes: false })).toEqual({
      status: 200,
      body: {},
    });
    expect(notesInTree(host.store(1), host.store(1).schema().types[VIAJE] as never)).toBe(false);
    expect(await call("PUT", `/api/data/types/${newId("t")}/tree`, { notes: true })).toEqual({
      status: 404,
      body: { error: "not-found" },
    });
  });

  it("a collection's roles from its page, by ids (docs/clases.md §6): its day taken away hides its calendar, given back it is as it was", async () => {
    const call = await signedIn(await start());
    const agenda = () => calendarDefs(host.store(1)).filter((p) => p.type === AGENDA);
    const was = agenda()[0]?.def;
    expect(was).toBeDefined();
    const types = async () =>
      (
        (await call("GET", "/api/data/types", undefined)).body.types as {
          id: string;
          roles?: Record<string, string>;
          calendar?: boolean;
        }[]
      ).find((t) => t.id === AGENDA);
    expect((await types())?.calendar).toBe(true);
    expect(await call("PUT", `/api/data/types/${AGENDA}/roles`, { roles: { date: null } })).toEqual(
      {
        status: 200,
        body: { roles: {} },
      },
    );
    expect(agenda()).toEqual([]);
    expect(await types()).toMatchObject({ roles: {} });
    expect((await types())?.calendar).toBeUndefined();
    expect(await call("PUT", `/api/data/types/${AGENDA}/roles`, { roles: { date: DIA } })).toEqual({
      status: 200,
      body: { roles: { date: DIA } },
    });
    expect(agenda()[0]?.def.id).toBe(was?.id);
    expect(agenda()[0]?.def.color).toBe(was?.color);
    // What does not fit is refused, and nothing changes.
    const bad = async (roles: unknown, error: string) =>
      expect(await call("PUT", `/api/data/types/${AGENDA}/roles`, { roles })).toEqual({
        status: 400,
        body: { error },
      });
    await bad({ done: DIA }, "bad-roles");
    await bad({ colour: DIA }, "bad-role");
    await bad({ date: F.salida }, "unknown-field");
    await bad({ date: 3 }, "bad-request");
    await bad([], "bad-request");
    expect(host.store(1).schema().types[AGENDA]?.roles).toEqual({ date: DIA });
    expect(
      await call("PUT", `/api/data/types/${newId("t")}/roles`, { roles: { date: null } }),
    ).toEqual({ status: 404, body: { error: "not-found" } });
  });

  it("without the list of actions, the policy refuses each one there, once, and nothing changes (P0)", async () => {
    const call = await signedIn(await start(new ToolRegistry().freeze()));
    const refused = { status: 403, body: { error: "policy", rule: "P0" } };
    expect(await call("POST", "/api/collections/add", { type: VIAJE })).toEqual(refused);
    expect(await call("POST", "/api/collections/split", { id: "x", field: null })).toEqual(refused);
    expect(await call("POST", "/api/collections/color", { id: "x", color: "#22aa55" })).toEqual(
      refused,
    );
    expect(await call("POST", "/api/collections/definition", { id: "x", name: "Y" })).toEqual(
      refused,
    );
    expect(await call("POST", "/api/collections/remove", { id: "x" })).toEqual(refused);
    expect(await call("PUT", `/api/data/types/${VIAJE}/tree`, { notes: true })).toEqual(refused);
    expect(await call("PUT", `/api/data/types/${VIAJE}/roles`, { roles: { date: null } })).toEqual(
      refused,
    );
    expect(host.store(1).schema().types[VIAJE]?.roles).toEqual({ date: F.salida });
    expect(mine()).toEqual([]);
  });
});
