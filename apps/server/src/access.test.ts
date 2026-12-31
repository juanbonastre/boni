/**
 * Who reaches each collection, over the server (docs/datos.md §4.5 and §6.4, D4): what a connected assistant finds and may
 * do at each level, its proposals in the Bandeja, and the list of Ajustes → Privacidad. Invented data only.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label, newId } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { LEVELS, type Level, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Reached } from "./accessList.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { made, ok, START } from "./automations/run.test-util.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { keep } from "./runUndo.ts";
import { seed, typeId } from "./seed.test-util.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:portatil" }]);
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let store: UserStore;
let base = "";
const tokens: Record<string, string> = {};
const PLAN = typeId("plan");
const PASO = typeId("paso");
const LIBRO = typeId("libro");

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-access-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  // The models off: a connected assistant is not one of Boni's.
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      {
        key: "plan",
        name: "Planes",
        folder: "planes/",
        fields: { horas: "number", estado: { type: "select", options: ["Abierto", "Hecho"] } },
      },
      {
        key: "paso",
        name: "Pasos",
        folder: "pasos/",
        fields: { de: { type: "relation", to: "plan" } },
      },
      { key: "libro", name: "Libros", folder: "libros/", fields: { autor: "text" } },
    ] as never,
    {
      "planes/huerto.md": "---\nhoras: 3\nestado: Abierto\n---\nPlantar tomates en marzo.\n",
      "libros/una.md": "---\nautor: Inventado\n---\nUna historia.\n",
    },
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
  for (const d of ["portatil", "lector", "otro"])
    tokens[d] = issueSession(db, "ana", d, { listener: "tailnet" })?.token as string;
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  for (const g of store.access.grants()) store.access.setGrant(g.actor, g.type, null, "t");
  for (const t of [PLAN, PASO, LIBRO]) store.setAiAccess(t, "visible", "t", { unlock: true });
});

async function call(method: string, path: string, body?: unknown, device = "portatil") {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${tokens[device]}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}
async function mcp(name: string, args: Record<string, unknown>, device = "lector") {
  const params = { name, arguments: args };
  const r = await call(
    "POST",
    "/api/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params },
    device,
  );
  const res = r.body.result as { content: { text: string }[]; isError: boolean };
  return { error: res.isError, text: res.content[0]?.text ?? "" };
}
const json = async (name: string, args: Record<string, unknown>, device?: string) => {
  const r = await mcp(name, args, device);
  expect([name, r.error ? r.text : null]).toEqual([name, null]);
  return JSON.parse(r.text);
};
const give = (level: Level | null, type = PLAN, actor = "mcp:lector") =>
  store.access.setGrant(actor, type, level, "user:portatil");
let n = 0;
const plan = () =>
  store.create(
    PLAN,
    {
      [store.schema().types[PLAN]?.titleField as string]: { value: `Plan ${++n}`, label: HIS },
      $body: { value: "Regar los lunes.", label: HIS },
    },
    { actor: "user", device: "portatil" },
  ).entity;
interface Waiting {
  id: string;
  tool: string;
  card: { by: string | null; action: string; title: string | null } | null;
}
const waiting = async () => (await call("GET", "/api/agent/proposals")).body.proposals as Waiting[];
const lists = async () =>
  new Map(
    (
      (await call("GET", "/api/agent/access")).body.types as { id: string; actors: Reached[] }[]
    ).map((t) => [t.id, t.actors]),
  );

describe("a connected assistant, at each level", () => {
  it("DT-22: below «lee» nothing it asks tells what is inside, by any tool that reads; the other one still finds it", async () => {
    const e = plan();
    const paso = store.create(
      PASO,
      {
        [store.schema().types[PASO]?.titleField as string]: { value: "Cavar", label: HIS },
        [store.schema().types[PASO]?.fields.find((f) => f.key === "de")?.id as string]: {
          value: e.id,
          label: HIS,
        },
      },
      { actor: "user", device: "portatil" },
    ).entity;
    const title = String(e.values[store.schema().types[PLAN]?.titleField as string]);
    const asked: [string, Record<string, unknown>][] = [
      ["search", { query: "Regar" }],
      ["search", { query: title }],
      ["query", { collection: "Planes" }],
      ["read", { id: e.id }],
      ["read", { collection: "Planes", title }],
      ["read", { id: paso.id }],
      ["query", { collection: "Pasos" }],
      ["query", { collection: "Pasos", filter: [{ property: "de", op: "is", value: title }] }],
      ["guide", {}],
      ["collections", {}],
      ["collections", { collection: "Planes" }],
      ["origin", { id: e.id }],
      ["inbox", {}],
      ["recent_changes", {}],
      ["automations_runs", {}],
    ];
    const answers = async (device: string) => {
      const out: string[] = [];
      for (const [tool, args] of asked) out.push((await mcp(tool, args, device)).text);
      return out.join("\n");
    };
    expect(await answers("lector")).toContain("Regar los lunes");
    for (const level of ["none", "know"] as const) {
      give(level);
      const all = await answers("lector");
      expect([level, all.includes("Regar los lunes"), all.includes(title)]).toEqual([
        level,
        false,
        false,
      ]);
      // «Sabe que existe» says the collection's name; «nada», not even that.
      const names = (await mcp("collections", {})).text;
      expect([level, names.includes("Planes")]).toEqual([level, level === "know"]);
      expect(await answers("otro")).toContain(title);
    }
    // Nor by asking which ones match, which would tell a value guess by guess; nor how many there are.
    const horas = { property: "horas", op: "is", value: 3 };
    expect(await json("query", { collection: "Planes", filter: [horas] })).toEqual([]);
    expect(await json("query", { collection: "Planes" })).toEqual([]);
    expect(await json("search", { query: "tomates" })).toEqual([]);
    expect(await json("query", { collection: "Planes", filter: [horas] }, "otro")).toHaveLength(1);
    const planes = async (device?: string) =>
      (await json("collections", {}, device)).find((t: { name: string }) => t.name === "Planes");
    expect("notes" in (await planes())).toBe(false);
    expect((await planes("otro")).notes).toBeGreaterThan(1);
    give("read");
    expect(await answers("lector")).toContain("Regar los lunes");
  });

  it("DT-22: at «sabe que existe» none of its records is told, by its id nor among the latest changes", async () => {
    const e = plan();
    expect((await mcp("recent_changes", {})).text).toContain(e.id);
    give("know");
    expect((await mcp("recent_changes", {})).text).not.toContain(e.id);
    // As one that never was.
    for (const tool of ["read", "origin"])
      expect(await mcp(tool, { id: e.id })).toEqual(await mcp(tool, { id: "e_nadie" }));
  });

  it("D-170: a view made for a collection it may not read is not there for it, by any tool", async () => {
    const id = newId("e");
    const spec = {
      version: 1,
      shape: "cards",
      slots: [{ id: "horas", name: "Horas de riego", kind: "number" }],
      pieces: [{ type: "title" }, { type: "value", slot: "horas" }],
    };
    const made = { id, name: "Ficha del huerto", spec, type: PLAN, slots: {} };
    expect((await call("POST", "/api/views", made)).body.error).toBeUndefined();
    const asked: [string, Record<string, unknown>][] = [
      ["views_list", {}],
      ["read", { id }],
      ["origin", { id }],
      ["search", { query: "Ficha del huerto" }],
      ["search", { query: "Ficha del huerto", type: "boni_view" }],
      ["recent_changes", {}],
      ["collection_view", { type: "libro", name: "F", view: { layout: "own", own: { view: id } } }],
    ];
    expect((await mcp("views_list", {})).text).toContain("Horas de riego");
    for (const level of ["know", "none"] as const) {
      give(level);
      for (const [tool, args] of asked) {
        const { text } = await mcp(tool, args);
        expect(text, `${tool} at ${level}`).not.toMatch(/Ficha del huerto|Horas de riego/);
      }
      expect((await mcp("collection_view", asked[6]?.[1] ?? {})).text).toContain("no-such-view");
    }
    // A page that uses it over another collection says neither which one nor what its slots are called.
    const own = { view: id, slots: { horas: "f_titulo" } };
    const table = { id: "b_t", type: "database", source: LIBRO, view: { layout: "own", own } };
    const page = { title: "Portada de casa", spec: { version: 1, blocks: [table] } };
    const at = ((await call("POST", "/api/pages", page)).body.page as { id: string }).id;
    const pages: [string, Record<string, unknown>][] = [
      ["read", { id: at }],
      ["search", { query: "Portada de casa" }],
    ];
    for (const [tool, args] of pages) {
      const { text } = await mcp(tool, args);
      expect(text, tool).toContain("Portada de casa");
      expect(text, tool).not.toMatch(new RegExp(`horas|${id}`));
    }
    give("read");
    expect((await mcp("read", { id: at })).text).toContain("horas");
  });

  it("D-103: an automation whose Boni step names the collection by its name is in its list, as one that says its key", async () => {
    for (const type of ["plan", "Planes", "planes"]) {
      const action = "entities.create";
      const args = [{ key: "type", value: type }];
      const asks = made(store, [START, ["Crear", "boni.action", { action, args }]] as never, {
        at: Date.now(),
      });
      const mine = (await lists()).get(PLAN)?.find((a) => a.actor === `automation:${asks.id}`);
      expect([type, mine?.most]).toEqual([type, "propose"]);
    }
  });

  it("DT-22: what the models do not see is not named by what lists automations and extensions either", async () => {
    const find = { collection: "plan", action: "find" };
    const uses = made(store, [START, ["Buscar", "collection", find]], { at: Date.now() });
    ok(uses.publish(Date.now()));
    const said = async () => (await mcp("automations_describe", {})).text;
    expect(await said()).toContain('"collection": "plan"');
    for (const close of [
      () => give("none"),
      () => store.setAiAccess(PLAN, "restricted", "portatil"),
    ]) {
      close();
      const all = await said();
      expect(all).toContain(uses.id);
      expect(all).not.toContain('"collection": "plan"');
      give(null);
    }
  });

  it("DT-22: a closed collection where a rule opens some records is there for it, as it is listed, and at «nada» it is not", async () => {
    const find = { collection: "plan", action: "find" };
    const uses = made(store, [START, ["Buscar", "collection", find]], { at: Date.now() });
    ok(uses.publish(Date.now()));
    const horas = store.schema().types[PLAN]?.fields.find((f) => f.key === "horas")?.id as string;
    store.setAiAccess(PLAN, "restricted", "portatil");
    const rename = () => mcp("rename_collection", { type: "plan", name: "Otro" });
    const named = async () =>
      (await mcp("automations_describe", {})).text.includes('"collection": "plan"');
    const nowhere = (await mcp("rename_collection", { type: "nohay", name: "Otro" })).text;
    expect([await named(), (await rename()).text]).toEqual([false, nowhere]);
    const rule = { type: PLAN, filter: [{ field: horas, op: "is", value: 3 }] };
    const id = store.setAiRule({ ...rule, level: "visible" }, "portatil", { unlock: true });
    try {
      expect((await mcp("query", { collection: "Planes" })).text).toContain("huerto");
      expect(await named()).toBe(true);
      expect((await rename()).text).toContain("not writable for a model");
      give("none");
      expect([await named(), (await rename()).text]).toEqual([false, nowhere]);
    } finally {
      store.removeAiRule(id, "portatil", { unlock: true });
    }
  });

  it("DT-20: with «lee» it changes nothing, and is told what it may do", async () => {
    const e = plan();
    give("read");
    const before = store.version();
    for (const [tool, args] of [
      ["create", { collection: "Planes", title: "Nuevo" }],
      ["edit", { id: e.id, old_text: "lunes", new_text: "martes" }],
      ["append", { id: e.id, text: "Más." }],
      ["set_properties", { id: e.id, properties: { horas: 4 } }],
      ["trash", { id: e.id }],
      ["set_description", { collection: "Planes", description: "Otra" }],
    ] as const) {
      const r = await mcp(tool, args);
      expect([tool, r.error, /lets this assistant read there/.test(r.text)]).toEqual([
        tool,
        true,
        true,
      ]);
    }
    expect(store.version()).toBe(before);
    expect(await waiting()).toEqual([]);
  });

  it("DT-20: with «propone» each change waits in the Bandeja with who asks it, and only his «Sí» writes it", async () => {
    const e = plan();
    give("propose");
    const said = await json("read", { id: e.id });
    expect(said.version).toBe(1);
    const before = store.version();
    const made = await json("create", {
      collection: "Planes",
      title: "Otro plan",
      properties: { horas: 2, estado: "Abierto" },
    });
    const changed = await json("set_properties", { id: e.id, properties: { horas: 5 } });
    // Sent again, it is the same card.
    expect((await json("set_properties", { id: e.id, properties: { horas: 5 } })).proposed).toBe(
      changed.proposed,
    );
    const more = await json("append", { id: e.id, text: "Y podar." });
    const gone = await json("trash", { id: e.id });
    expect(store.version()).toBe(before);
    const cards = await waiting();
    expect(cards.map((p) => [p.id, p.tool, p.card?.by]).sort()).toEqual(
      [
        [made.proposed, "entities.create", "lector"],
        [changed.proposed, "entities.update", "lector"],
        [more.proposed, "entities.update", "lector"],
        [gone.proposed, "entities.delete", "lector"],
      ].sort(),
    );
    const accept = (id: string) => call("POST", `/api/agent/proposals/${id}/accept`, {});
    expect((await accept(made.proposed)).status).toBe(200);
    expect((await accept(changed.proposed)).status).toBe(200);
    const horas = store.schema().types[PLAN]?.fields.find((f) => f.key === "horas")?.id as string;
    expect(store.get(e.id)?.entity.values[horas]).toBe(5);
    expect(store.list(PLAN).some((x) => x.entity.values[horas] === 2)).toBe(true);
    expect((await call("POST", `/api/agent/proposals/${gone.proposed}/reject`, {})).status).toBe(
      200,
    );
    expect(store.get(e.id)?.entity.deleted ?? null).toBe(null);
    await call("POST", `/api/agent/proposals/${more.proposed}/reject`, {});
    expect(await waiting()).toEqual([]);
    await json("read", { id: e.id });
    // His «Sí» is his: what waited is written though the level went down since.
    const late = await json("set_properties", { id: e.id, properties: { horas: 8 } });
    give("read");
    expect((await accept(late.proposed)).status).toBe(200);
    expect(store.get(e.id)?.entity.values[horas]).toBe(8);
    give("propose");
    // Twenty cards at a time at most, and none of a longer list.
    const many = Array.from({ length: 21 }, () => plan().id);
    const refused = await mcp("trash", { ids: many });
    expect([refused.error, /at most 20/.test(refused.text)]).toEqual([true, true]);
    expect(await waiting()).toEqual([]);
    // A value that does not fit is said now, not when he says yes; and an option is not made on the way.
    for (const properties of [{ horas: "muchas" }, { estado: "Inventado" }])
      expect((await mcp("set_properties", { id: e.id, properties })).error).toBe(true);
  });

  it("DT-20: with «escribe» it writes its notes and not the collection, and «administra» is what it could do before", async () => {
    const e = plan();
    give("write");
    await json("set_properties", { id: e.id, properties: { horas: 6 } });
    expect(
      (await mcp("set_description", { collection: "Planes", description: "Otra" })).error,
    ).toBe(true);
    // One more option is part of writing, and so is taking it back.
    const estado = () => store.schema().types[PLAN]?.fields.find((f) => f.key === "estado");
    const { run } = await json("set_properties", { id: e.id, properties: { estado: "Aplazado" } });
    expect(estado()?.options?.map((o) => o.name)).toContain("Aplazado");
    await json("undo", { run });
    expect(estado()?.options?.map((o) => o.name)).not.toContain("Aplazado");
    give(null);
    await json("set_description", { collection: "Planes", description: "Lo que se planea" });
    expect(store.access.actorsOf([store.version()]).get(store.version())).toBe("mcp:lector");
  });

  it("DT-21: what it did before he lowered it, it does not take back by itself; he does", async () => {
    const e = plan();
    await json("set_properties", { id: e.id, properties: { horas: 7 } });
    const run = store.log().at(-1)?.run as string;
    give("read");
    expect((await mcp("undo", { run })).error).toBe(true);
    expect(store.undoRun(run, { actor: "user", device: "portatil" }).length).toBe(1);
    // Nor a tab of the collection, which is kept beside the log.
    give(null);
    const view = { layout: "table" };
    const tab = await json("collection_view", { type: "plan", name: "Mía", view });
    give("write");
    expect((await mcp("undo", { run: tab.run })).error).toBe(true);
    give(null);
    expect((await json("undo", { run: tab.run })).undone).toBe(1);
    // Nor a calendar, whose definition is kept with those of the others.
    const def = (key: string, color: string) => ({ id: key, name: key, color });
    const kept = (color: string) => JSON.stringify([def("plan", color), def("libro", "#111111")]);
    store.setSetting("calendar/defs", kept("#222222"));
    keep(store, "mcp-ejemplo", {
      setting: "calendar/defs",
      before: kept("#333333"),
      after: kept("#222222"),
    });
    give("write");
    expect((await mcp("undo", { run: "mcp-ejemplo" })).error).toBe(true);
    give(null);
    give("read", LIBRO);
    expect((await json("undo", { run: "mcp-ejemplo" })).undone).toBe(1);
    store.setSetting("calendar/defs", null);
  });

  it("DT-20: what waits in the Bandeja about something that is not a record is still told to whoever has no level", async () => {
    store.journal.addProposal({
      id: "p_cambio",
      run: "r_ejemplo",
      tool: "automations.edit",
      args: { op: "automations.edit", values: { id: { value: "a_ejemplo" } } },
      view: { rows: [] },
      reason: "",
      created: Date.now(),
    } as never);
    expect((await mcp("inbox", {})).text).toContain("p_cambio");
  });

  it("D-146 · the answer to a mail that waits is told only to who may read that mail, and never its words", async () => {
    const e = plan();
    const reply = { to: { name: "Ana", address: "ana@example.com" }, text: "El jueves, en casa." };
    store.journal.addProposal({
      id: "p_respuesta",
      run: "r_ejemplo",
      tool: "mail.reply",
      args: { values: { mail: { t: "v", value: e.id, label: HIS } }, origins: [], read: [e.id] },
      view: { title: "x", rows: [{ arg: "text", value: reply.text }], reply },
      sources: [],
      created: Date.now(),
    } as never);
    for (const [level, told] of [
      [null, true],
      ["none", false],
      ["know", false],
      ["read", true],
    ] as const) {
      give(level as Level | null);
      const { text } = await mcp("inbox", {});
      expect(text.includes("p_respuesta"), String(level)).toBe(told);
      expect(text).not.toContain("jueves");
      expect(text).not.toContain("ana@");
    }
    give(null);
  });
});

describe("Ajustes → Privacidad", () => {
  it("DT-20: lists for each collection who reaches it and with what level, and he changes it from a personal device", async () => {
    await mcp("guide", {});
    const mine = async () => (await lists()).get(PLAN)?.find((a) => a.actor === "mcp:lector");
    expect(await mine()).toEqual({
      actor: "mcp:lector",
      kind: "assistant",
      name: "lector",
      most: "admin",
      set: null,
      level: "admin",
      options: ["none", "know", "read", "propose", "write"],
      parts: [],
      above: 0,
      partOptions: ["none", "read", "propose"],
      needs: [store.schema().types[PLAN]?.titleField],
    });
    const put = (level: unknown, actor = "mcp:lector", type = PLAN, device?: string) =>
      call("PUT", `/api/agent/access/${type}`, { actor, level }, device);
    for (const level of LEVELS.slice(0, -1)) {
      expect((await put(level)).status).toBe(200);
      expect(await mine()).toMatchObject({ set: level, level });
    }
    // What the models see is its ceiling, said as what it can do now.
    store.setAiAccess(PLAN, "opaque", "t");
    expect(await mine()).toMatchObject({ set: "write", level: "know" });
    expect((await put("admin")).status).toBe(200);
    expect(await mine()).toMatchObject({ set: null, level: "know" });
    expect(store.access.grants()).toEqual([]);
    // Not a level, not one of those who reach it, not a collection, not a device of his alone.
    expect((await put("dueño")).status).toBe(400);
    expect((await put("read", "user")).status).toBe(404);
    expect((await put("read", "mcp:nadie")).status).toBe(404);
    expect((await put("read", "mcp:lector", "t_no")).status).toBe(404);
    tokens.tele = issueSession(db, "ana", "tele", { listener: "tailnet", kind: "tv" })
      ?.token as string;
    expect((await put("read", "mcp:lector", PLAN, "tele")).status).toBe(403);
    expect(store.access.grants()).toEqual([]);
  });

  it("D-100: he limits an assistant in a field and in what a filter matches, only from a personal device, and takes it away", async () => {
    await mcp("guide", {});
    const def = store.schema().types[PLAN];
    const title = def?.titleField as string;
    const field = def?.fields.find((f) => f.id !== title)?.id as string;
    const mine = async () => (await lists()).get(PLAN)?.find((a) => a.actor === "mcp:lector");
    const put = (part: unknown, actor = "mcp:lector", device?: string) =>
      call("PUT", `/api/agent/access/${PLAN}`, { actor, part }, device);
    const made = await put({ field, level: "none" });
    expect(made.status).toBe(200);
    const [part] = (await mine())?.parts ?? [];
    expect(part).toEqual({ id: expect.any(String), field, filter: null, level: "none" });
    // It cannot change the columns any more: what it would add or take away tells of the one it does not see.
    expect(await mine()).toMatchObject({ set: null, level: "write" });
    const filter = [{ field: title, op: "contains", value: "secreto" }];
    expect((await put({ filter, level: "read" })).status).toBe(200);
    // The same field again is the same part.
    expect((await put({ field, level: "read" })).status).toBe(200);
    expect((await mine())?.parts.map((p) => [p.field, p.level])).toEqual([
      [field, "read"],
      [null, "read"],
    ]);
    const ids = ((await mine())?.parts ?? []).map((p) => p.id);
    expect((await put({ id: ids[1], filter, level: "none" })).status).toBe(200);
    // Another level alone: the same part, whatever it is of.
    for (const id of ids) expect((await put({ id, level: "read" })).status).toBe(200);
    expect((await mine())?.parts).toEqual([
      { id: ids[0], field, filter: null, level: "read" },
      { id: ids[1], field: null, filter, level: "read" },
    ]);
    // One that asks for a field hidden from it holds for every record, and the list says so.
    const asks = [{ field, op: "not_empty" }];
    expect((await put({ id: ids[1], filter: asks, level: "read" })).status).toBe(200);
    expect((await put({ id: ids[0], level: "none" })).status).toBe(200);
    expect((await mine())?.parts[1]).toMatchObject({ filter: asks, all: "unseen" });
    expect((await put({ id: ids[1], filter, level: "none" })).status).toBe(200);
    expect((await mine())?.parts[1]).toEqual({ id: ids[1], field: null, filter, level: "none" });
    for (const [bad, status, error] of [
      ["todo", 400, "bad-part"],
      [{ level: "none" }, 400, "bad-part"],
      [{ field, filter, level: "none" }, 400, "bad-part"],
      [{ level: null }, 400, "bad-part"],
      [{ id: ids[0], field, filter, level: "none" }, 400, "bad-part"],
      [{ field, level: "write" }, 400, "bad-level"],
      [{ field: title, level: "none" }, 400, "bad-field"],
      [{ field: "f_no", level: "none" }, 400, "bad-field"],
      [{ filter: [], level: "none" }, 400, "bad-filter"],
      [{ filter: Array(21).fill(filter[0]), level: "none" }, 400, "bad-filter"],
      [{ filter: [{ field: "f_no", op: "empty" }], level: "none" }, 400, "bad-filter"],
      [{ id: "g_no", field, level: "none" }, 404, "not-found"],
      [{ id: "g_no", level: null }, 404, "not-found"],
    ] as const)
      expect([bad, await put(bad)]).toEqual([
        bad,
        expect.objectContaining({ status, body: { error } }),
      ]);
    expect((await put({ field, level: "none" }, "mcp:nadie")).status).toBe(404);
    tokens.tele ??= issueSession(db, "ana", "tele", { listener: "tailnet", kind: "tv" })
      ?.token as string;
    expect((await put({ id: ids[0], level: null }, "mcp:lector", "tele")).status).toBe(403);
    expect((await mine())?.parts.map((p) => p.id)).toEqual(ids);
    for (const id of ids) expect((await put({ id, level: null })).status).toBe(200);
    expect(await mine()).toMatchObject({ parts: [], level: "admin" });
  });

  it("DT-20: no tool of an assistant, and no action of Boni's, sets a permission", async () => {
    const r = await call(
      "POST",
      "/api/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      "lector",
    );
    const tools = (r.body.result as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(tools.length).toBeGreaterThan(10);
    expect(tools.filter((t) => /access|permission|grant/.test(t))).toEqual([]);
    expect([...host.tools.names()].filter((t) => /access|permission|grant/.test(t))).toEqual([]);
  });

  it("DT-20: one whose access was taken away is no longer listed, unless something is chosen for it", async () => {
    await mcp("guide", {}, "otro");
    host.devicesOf = () => new Set(["lector"]);
    try {
      const names = async () => (await lists()).get(PLAN)?.map((a) => a.name);
      expect(await names()).not.toContain("otro");
      give("read", PLAN, "mcp:otro");
      expect(await names()).toContain("otro");
    } finally {
      host.devicesOf = null;
    }
  });
});
