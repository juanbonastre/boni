import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pendingVal, readStore, ToolRegistry } from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import { type Label, label, modelMaySee, type TypeDef } from "@boni/entities";
import { issueSession } from "@boni/identity";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { createByName } from "./byName.ts";
import { changedRows, treeNotes } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { pendingFacts } from "./origin.ts";
import { getPage } from "./pages.ts";
import { TIME_AREA } from "./proposalReading.ts";
import { seed } from "./seed.test-util.ts";

/** Invented notes (never real ones): the instructions, two projects, a journal entry kept from the AI. */
const NOTES: Record<string, string> = {
  "AGENTS.md": "# AGENTS.md\n\nInstrucciones inventadas: habla en español.\n",
  "proyectos/boni-plan.md":
    "---\ntype: project\nstatus: activo\nsummary: Plan inventado.\n---\n# Plan\n\n## Registro\n- 2026-10-01 - Empezado.\n",
  "proyectos/otro.md": "---\ntype: project\nstatus: pausado\n---\nOtro proyecto inventado.\n",
  "diario/2026-10-20.md": "---\ntype: journal\n---\nUn día inventado y privado.\n",
};

let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";
let token = "";
/** The record each invented note became. */
let ids = new Map<string, string>();
const idOf = (path: string) => ids.get(path) as string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-mcp-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", "una contraseña larga de ejemplo");
  host = new AgentHost({ dataDir: dir, providers: null });
  ids = seed(
    host.store(1),
    [
      { key: "nota", name: "Nota", folder: "" },
      { key: "proyecto", name: "Proyecto", folder: "proyectos/" },
      {
        key: "diario",
        name: "Diario",
        folder: "diario/",
        sensitivity: "sensitive",
        ai: "restricted",
      },
    ],
    NOTES,
  );
  // The note the owner keeps as instructions for assistants (Boni's setting names it).
  host.store(1).setSetting("mcp/instructions", idOf("AGENTS.md"));
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  http = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  token = issueSession(db, "ana", "claude-code", { listener: "tailnet" })?.token as string;
});

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let seq = 0;
async function rpc(method: string, params?: unknown, t = token) {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, ...(params ? { params } : {}) }),
  });
  return {
    status: r.status,
    body: r.status === 202 ? null : ((await r.json()) as Record<string, unknown>),
  };
}
async function tool(name: string, args: Record<string, unknown> = {}) {
  const r = await rpc("tools/call", { name, arguments: args });
  const res = r.body?.result as { content: { text: string }[]; isError: boolean };
  const text = res.content[0]?.text ?? "";
  return { error: res.isError, text, json: res.isError ? null : JSON.parse(text) };
}

describe("Boni's MCP (what vault-mcp did, over Boni's collections)", () => {
  it("speaks MCP: initialize, the tool list, notifications, only for a session", async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
    expect(init.body?.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "boni" },
    });
    const note = await fetch(`${base}/api/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(note.status).toBe(202);
    const listed = (await rpc("tools/list")).body as { result: { tools: { name: string }[] } };
    const names = listed.result.tools.map((t) => t.name);
    expect(names).toEqual([
      "guide",
      "collections",
      "search",
      "query",
      "read",
      "origin",
      "inbox",
      "create",
      "upload_file",
      "edit",
      "append",
      "set_properties",
      "recent_changes",
      "timeline",
      "free_time",
      "trash",
      "set_description",
      "create_collection",
      "finanzas_import",
      "finanzas_close",
      "extensions_describe",
      "extensions_propose",
      "extensions_test",
      "extensions_run",
      "automations_describe",
      "automations_propose",
      "views_list",
      "pages_create",
      "pages_add_block",
      "pages_change_block",
      "pages_move_block",
      "pages_remove_block",
      "pages_set_view",
      "pages_set_value",
      "pages_update",
      "rename_collection",
      "move_collection",
      "change_property",
      "move_note",
      "collection_view",
      "notes_in_tree",
      "quick_form",
      "set_roles",
      "server_failures",
      "calendars",
      "calendars_add",
      "calendars_split",
      "calendars_color",
      "calendars_reminders",
      "automations_test",
      "automations_runs",
      "server_status",
      "call_trials",
      "call_trial_sound",
      "server_measures",
      "server_update",
      "undo",
    ]);
    expect((await rpc("tools/list", undefined, "nada")).status).toBe(401);
    expect(
      (await fetch(`${base}/api/mcp`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(405);
  });

  it("reads as a model may: the guide, collections without what is kept from the AI, search, query, read", async () => {
    expect((await tool("guide")).json.instructions).toContain("habla en español");
    const cols = (await tool("collections")).json as { name: string }[];
    expect(cols.map((c) => c.name)).toContain("Proyecto");
    expect(cols.map((c) => c.name)).not.toContain("Diario"); // kept from the AI by the import
    const found = (await tool("search", { query: "plan inventado" })).json as { id: string }[];
    expect(found.map((f) => f.id)).toContain(idOf("proyectos/boni-plan.md"));
    expect((await tool("search", { query: "privado" })).json).toEqual([]);
    const active = (
      await tool("query", {
        collection: "Proyecto",
        filter: [{ property: "status", op: "is", value: "activo" }],
      })
    ).json as { id: string }[];
    expect(active.map((n) => n.id)).toEqual([idOf("proyectos/boni-plan.md")]);
    // A group, as Notion's API writes it (task 75): «activo» or «pausado», by the names notes show.
    const either = (
      await tool("query", {
        collection: "Proyecto",
        filter: [
          {
            or: [
              { property: "status", op: "is", value: "Activo" },
              { property: "status", op: "is", value: "pausado" },
            ],
          },
        ],
      })
    ).json as { id: string }[];
    expect(either.map((n) => n.id).sort()).toEqual(
      [idOf("proyectos/boni-plan.md"), idOf("proyectos/otro.md")].sort(),
    );
    const both = await tool("query", {
      collection: "Proyecto",
      filter: [
        {
          and: [
            { property: "status", op: "is", value: "activo" },
            { property: "status", op: "is", value: "pausado" },
          ],
        },
      ],
    });
    expect(both.json).toEqual([]);
    expect((await tool("query", { collection: "Proyecto", filter: [{ or: [] }] })).error).toBe(
      true,
    );
    const plan = (await tool("read", { id: idOf("proyectos/boni-plan.md") })).json;
    expect(plan).toMatchObject({ collection: "Proyecto", properties: { status: "activo" } });
    expect(plan.body).toContain("## Registro");
    expect((await tool("read", { id: idOf("diario/2026-10-20.md") })).error).toBe(true);
  });

  it("the guide is computed: the instructions, every collection with what goes in it, the tools from the code", async () => {
    const store = host.store(1);
    const proyecto = Object.values(store.schema().types).find((t) => t.name === "Proyecto");
    type Col = { name: string; description?: string; notes: number; level: string };
    const guide = (await tool("guide")).json as {
      instructions: string;
      collections: Col[];
      tools: { name: string }[];
    };
    expect(guide.instructions).toContain("habla en español");
    expect(guide.collections.map((c) => c.name)).toContain("Proyecto");
    expect(guide.collections.map((c) => c.name)).not.toContain("Diario");
    const listed = (await rpc("tools/list")).body as { result: { tools: { name: string }[] } };
    expect(guide.tools.map((t) => t.name)).toEqual(listed.result.tools.map((t) => t.name));
    // A collection's description reaches every assistant at once: there is no index to keep up to date by hand.
    const said = await tool("set_description", {
      collection: "Proyecto",
      description: "Proyectos inventados, uno por nota.",
    });
    expect(said.error).toBe(false);
    const described = ((await tool("guide")).json.collections as Col[]).find(
      (c) => c.name === "Proyecto",
    );
    expect(described).toMatchObject({ description: "Proyectos inventados, uno por nota." });
    expect(
      ((await tool("collections")).json as Col[]).find((c) => c.name === "Proyecto")?.description,
    ).toBe("Proyectos inventados, uno por nota.");
    // The text is a model's, and the change is one run undone like any other write.
    expect(store.schema().types[proyecto?.id as string]?.description?.label.integrity).toBe(
      "model",
    );
    expect((await tool("undo", { run: said.json.run })).json.undone).toBe(1);
    expect(
      ((await tool("guide")).json.collections as Col[]).find((c) => c.name === "Proyecto")
        ?.description,
    ).toBeUndefined();
    // From the first time on, the instructions are found by their id: the note may move.
    const id = store.setting("mcp/instructions");
    expect(store.get(id as string)?.entity.body).toContain("habla en español");
  });

  it("an option he wrote his way is the same one, and one of an inherited property is made where it comes from (task 287)", async () => {
    const store = host.store(1);
    await tool("create_collection", {
      name: "Madre inventada",
      description: "Una madre inventada.",
      properties: [{ name: "Medio", type: "select", options: ["Efectivo"] }],
    });
    const madre = Object.values(store.schema().types).find((t) => t.name === "Madre inventada");
    const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_hija_inventada",
          key: "hija-inventada",
          name: "Hija inventada",
          parent: madre?.id as string,
          fields: [],
          titleField: madre?.titleField as string,
          sensitivity: "personal",
          schemaVersion: 1,
          label: own,
        },
      },
      { actor: "user" },
    );
    const make = (title: string, medio: string) =>
      tool("create", { collection: "Hija inventada", title, properties: { Medio: medio } });
    expect((await make("Uno", "efectivo")).error).toBe(false);
    expect((await make("Dos", "Tarjeta")).error).toBe(false);
    expect((await make("Tres", "tarjeta")).error).toBe(false);
    const names = (id: string) =>
      store
        .schema()
        .types[id]?.fields.find((f) => f.name === "Medio")
        ?.options?.map((x) => x.name);
    expect(names(madre?.id as string)).toEqual(["Efectivo", "Tarjeta"]);
  });

  it("makes a collection, finds a note by its title, reads page by page, trashes several notes in one run", async () => {
    const made = await tool("create_collection", {
      name: "Cola inventada",
      description: "Lo pendiente de un proyecto inventado, una fila por paso.",
      properties: [
        { name: "Estado", type: "select", options: ["pendiente", "hecho"] },
        { name: "Orden", type: "number" },
      ],
    });
    expect(made.error).toBe(false);
    expect(made.json.properties).toEqual(["Título", "Estado", "Orden"]);
    const listed = ((await tool("guide")).json.collections as { name: string }[]).find(
      (c) => c.name === "Cola inventada",
    );
    expect(listed).toMatchObject({
      description: "Lo pendiente de un proyecto inventado, una fila por paso.",
      notes: 0,
      level: "visible",
    });
    expect(
      (await tool("create_collection", { name: "cola inventada", description: "x" })).text,
    ).toContain("already");
    expect(
      (
        await tool("create_collection", {
          name: "Otra inventada",
          description: "x",
          properties: [{ name: "Enlace", type: "relation" }],
        })
      ).error,
    ).toBe(true);
    // The app makes an empty list of values, filled as it is used; an assistant says its values (task 213, 49).
    const noValues = await tool("create_collection", {
      name: "Otra inventada",
      description: "x",
      properties: [{ name: "Fase", type: "select" }],
    });
    expect(noValues.error).toBe(true);
    expect(noValues.text).toContain("Fase: a select needs its options");
    // A collection made by mistake goes back with its run while it is empty.
    const spare = await tool("create_collection", { name: "Sobra inventada", description: "x" });
    expect((await tool("undo", { run: spare.json.run })).json.undone).toBe(1);
    expect(
      ((await tool("collections")).json as { name: string }[]).map((c) => c.name),
    ).not.toContain("Sobra inventada");

    const ids: string[] = [];
    for (let i = 1; i <= 3; i++)
      ids.push(
        (
          await tool("create", {
            collection: "Cola inventada",
            title: `Paso ${i}`,
            properties: { Estado: "pendiente", Orden: i },
          })
        ).json.id,
      );
    // Found by its collection and exact title, with no path.
    expect((await tool("read", { collection: "Cola inventada", title: "paso 2" })).json.id).toBe(
      ids[1],
    );
    const page = async (offset: number) =>
      (
        (await tool("query", { collection: "Cola inventada", limit: 2, offset })).json as {
          id: string;
        }[]
      ).map((n) => n.id);
    expect([...(await page(0)), ...(await page(2))].sort()).toEqual([...ids].sort());
    // Several notes in one call are one run, undone together.
    const gone = await tool("trash", { ids });
    expect(gone.json.trashed).toBe(3);
    expect((await tool("query", { collection: "Cola inventada" })).json).toEqual([]);
    expect((await tool("undo", { run: gone.json.run })).json.undone).toBe(3);
    expect((await tool("query", { collection: "Cola inventada" })).json).toHaveLength(3);
    // A filter names an option as notes show it (any case), never by its id.
    await tool("set_properties", { id: ids[2], properties: { Estado: "hecho" } });
    const done = await tool("query", {
      collection: "Cola inventada",
      filter: [{ property: "Estado", op: "is", value: "Hecho" }],
    });
    expect((done.json as { id: string }[]).map((n) => n.id)).toEqual([ids[2]]);
    // A call trashes everything it names or nothing: the private diary is not for a model.
    const diary = idOf("diario/2026-10-20.md");
    expect((await tool("trash", { ids: [ids[0], diary] })).error).toBe(true);
    expect((await tool("read", { id: ids[0] })).error).toBe(false);
  });

  it("writes new_text exactly as given: a dollar sign means nothing to edit (task 96)", async () => {
    const id = idOf("proyectos/boni-plan.md");
    const before = (await tool("read", { id })).json.body as string;
    // Each pair String.prototype.replace gives a meaning to, with a string as the replacement.
    const pairs = ["$`", "$&", "$'", "$$", "$1", "$<x>"];
    const text = `Precio: ${pairs.join(" ")} fin.`;
    expect((await tool("edit", { id, old_text: "Empezado.", new_text: text })).error).toBe(false);
    expect((await tool("read", { id })).json.body).toBe(before.replace("Empezado.", () => text));
    expect((await tool("edit", { id, old_text: text, new_text: "Empezado." })).error).toBe(false);
    expect((await tool("read", { id })).json.body).toBe(before);
  });

  it("writes as a model, each call one run that can be undone", async () => {
    const appended = await tool("append", {
      id: idOf("proyectos/boni-plan.md"),
      text: "- 2026-10-22 - Entrada escrita por el MCP.",
    });
    expect(appended.error).toBe(false);
    const plan = (await tool("read", { id: idOf("proyectos/boni-plan.md") })).json;
    expect(plan.body).toMatch(/Empezado\.\n- 2026-10-22 - Entrada escrita por el MCP\.$/);
    const e = host.store(1).get(plan.id);
    expect(e?.labels.$body).toMatchObject({ integrity: "model" });
    // Under a code block never closed, what is added is not more of its code (task 249).
    const idea = (
      await tool("create", { collection: "Nota", title: "Con código", body: "```js\nlet a;" })
    ).json;
    expect((await tool("append", { id: idea.id, text: "Una línea." })).error).toBe(false);
    expect((await tool("read", { id: idea.id })).json.body).toBe("```js\nlet a;\n```\nUna línea.");

    expect(
      (await tool("edit", { id: plan.id, old_text: "Empezado.", new_text: "Empezado de nuevo." }))
        .error,
    ).toBe(false);
    expect((await tool("edit", { id: plan.id, old_text: "no está", new_text: "x" })).text).toMatch(
      /^old_text not found/,
    );
    expect((await tool("edit", { id: plan.id, body: "todo nuevo", version: 1 })).text).toContain(
      "read again",
    );

    const set = await tool("set_properties", { id: plan.id, properties: { status: "terminado" } });
    expect(set.error).toBe(false);
    expect((await tool("read", { id: plan.id })).json.properties.status).toBe("terminado");
    expect((await tool("set_properties", { id: plan.id, properties: { nada: 1 } })).text).toContain(
      'no property "nada"',
    );

    const made = await tool("create", {
      collection: "Proyecto",
      title: "Nuevo inventado",
      properties: { status: "activo" },
      body: "Hecho por el MCP.",
    });
    // Known by its id: a new note has no path.
    const fresh = (await tool("read", { id: made.json.id })).json;
    expect(fresh.title).toBe("Nuevo inventado");
    expect(fresh.path).toBeUndefined();
    expect((await tool("create", { collection: "Diario", title: "x" })).error).toBe(true);

    const changes = (await tool("recent_changes", { limit: 5 })).json as {
      run: string;
      by: string;
    }[];
    expect(changes[0]).toMatchObject({ run: made.json.run, by: "claude-code" });
    expect((await tool("recent_changes", { since: "ayer" })).error).toBe(true);
    expect((await tool("undo", { run: made.json.run })).json.undone).toBe(1);
    expect((await tool("read", { id: made.json.id })).error).toBe(true);
    expect((await tool("undo", { run: "import-1" })).error).toBe(true);
  });

  it("DT-18 · gives the changes since the last one it knows, the same the apps ask for, without what the models may not see", async () => {
    type Since = {
      changes: { change: number; note: { id: string } }[];
      upto: number;
      more: boolean;
    };
    const since = async (n: number, limit?: number) =>
      (await tool("recent_changes", { since: n, limit })).json as Since;
    const store = host.store(1);
    const type = (key: string) =>
      Object.values(store.schema().types).find((t) => t.key === key) as TypeDef;
    const by = { actor: "user", device: "portatil" } as const;
    const start = ((await tool("recent_changes", { limit: 1 })).json as { change: number }[])[0]
      ?.change as number;
    const from = store.version();
    expect(start).toBeLessThanOrEqual(from);
    const titled = (key: string, title: string) =>
      store.create(
        type(key).id,
        { [type(key).titleField]: { value: title, label: label("user", "personal", []) } },
        by,
      ).entity.id;
    const a = titled("proyecto", "Uno inventado");
    const closed = titled("diario", "Lo que nadie lee");
    const b = titled("proyecto", "Otro inventado");
    const all = await since(from);
    expect(all.changes.map((x) => x.note.id)).toEqual([a, b]);
    expect(all).toMatchObject({ upto: store.version(), more: false });
    // The apps' own question reads the same list; theirs is the owner's, who sees it all.
    const app = changedRows(store, [type("proyecto").id, type("diario").id], from);
    expect(app.version).toBe(all.upto);
    expect(app.types[type("proyecto").id]?.rows.map((r) => r.id).sort()).toEqual([a, b].sort());
    expect(app.types[type("diario").id]?.rows.map((r) => r.id)).toEqual([closed]);
    // A part at a time: one that holds only what it may not see says nothing and still goes on.
    const parts: Since[] = [];
    for (let n = from; parts.length < 5; ) {
      const p = await since(n, 1);
      parts.push(p);
      n = p.upto;
      if (!p.more) break;
    }
    expect(parts.map((p) => p.changes.map((x) => x.note.id))).toEqual([[a], [], [b]]);
    // Nothing new: the same number, to ask with again.
    expect(await since(all.upto)).toEqual({ changes: [], upto: all.upto, more: false });
    // Sent to the trash, it is one more change.
    store.remove(a, by);
    expect((await since(all.upto)).changes).toMatchObject([{ kind: "delete", note: { id: a } }]);
    store.undo(store.version(), by);
  });

  it("makes a page with a table of a collection by its name, as the planner's actions do, each call undone apart (F10)", async () => {
    const made = await tool("pages_create", { title: "Proyectos en marcha" });
    expect(made.error).toBe(false);
    const id = made.json.id as string;
    const added = await tool("pages_add_block", {
      page: id,
      block: {
        type: "database",
        collection: "Proyecto",
        view: { layout: "list", sort: { field: "status" } },
      },
    });
    expect(added.error).toBe(false);
    const store = host.store(1);
    const page = getPage(store, id);
    const def = Object.values(store.schema().types).find((t) => t.key === "proyecto");
    expect(page?.spec.blocks[0]).toMatchObject({
      type: "database",
      source: def?.id,
      view: { layout: "list", sort: { field: def?.fields.find((f) => f.name === "status")?.id } },
    });
    // An assistant's words, as a model's; a collection kept from the models is not there.
    expect(store.get(id)?.labels.f_title).toMatchObject({ integrity: "model" });
    expect(
      (
        await tool("pages_add_block", {
          page: id,
          block: { type: "database", collection: "Diario" },
        })
      ).text,
    ).toMatch(/^unknown-type: /);
    const icon = await tool("pages_update", { page: id, icon: "🚧" });
    expect(getPage(store, id)?.icon).toBe("🚧");
    // Newest first: a change made after it keeps a call from being undone under it.
    expect((await tool("undo", { run: added.json.run })).error).toBe(true);
    expect((await tool("undo", { run: icon.json.run })).json.undone).toBe(1);
    expect((await tool("undo", { run: added.json.run })).json.undone).toBe(1);
    expect(getPage(store, id)?.spec.blocks).toEqual([]);
    expect((await tool("undo", { run: made.json.run })).json.undone).toBe(1);
    expect(getPage(store, id)).toBeNull();
  });

  it("leaves every call in the audit: what went back to the model (fields, the text or not) and what it wrote", async () => {
    const store = host.store(1);
    const before = store.audit.actions({ limit: 1 })[0]?.seq ?? 0;
    const found = (await tool("search", { query: "otro proyecto" })).json as { id: string }[];
    const otro = found[0]?.id as string;
    await tool("read", { id: otro });
    await tool("read", { id: idOf("diario/2026-10-20.md") });
    const made = await tool("create", { collection: "Proyecto", title: "Auditado inventado" });
    const actions = store.audit
      .actions()
      .filter((a) => a.seq > before)
      .reverse();
    expect(actions.map((a) => [a.by, a.tool])).toEqual([
      ["mcp:claude-code", "mcp.search"],
      ["mcp:claude-code", "mcp.read"],
      ["mcp:claude-code", "mcp.read"],
      ["mcp:claude-code", "mcp.create"],
    ]);
    const seen = store.audit.accessOf(actions.map((a) => a.seq));
    // The search gave its properties, not its text; the read gave the text too; the private diary nothing.
    expect(seen.get(actions[0]?.seq as number)?.find((x) => x.entity === otro)?.body).toBeNull();
    expect(seen.get(actions[1]?.seq as number)?.find((x) => x.entity === otro)?.body).toBe("text");
    expect(actions[2]?.result).toMatchObject({ error: expect.any(String) });
    expect(seen.get(actions[2]?.seq as number)).toEqual([]);
    // Its arguments are kept, without long texts; what it wrote is the operation log's, by the same run.
    expect(actions[0]?.target).toEqual({ query: "otro proyecto" });
    expect(actions[3]?.run).toBe(made.json.run);
    expect(store.audit.meta([made.json.id]).get(made.json.id)).toMatchObject({
      createdBy: "mcp:claude-code",
    });
    expect(store.audit.verify().ok).toBe(true);
    // «Todas las páginas» lists each note with the assistants that read it (the guide read AGENTS.md).
    const aiOf = (path: string) => {
      const at = store.get(idOf(path))?.entity;
      return at ? treeNotes(store, at.type).find((n) => n.id === at.id)?.ai : undefined;
    };
    expect(aiOf("AGENTS.md")).toEqual(["mcp:claude-code"]);
    expect(aiOf("proyectos/otro.md")).toEqual(["mcp:claude-code"]);
    expect(aiOf("diario/2026-10-20.md")).toEqual([]);
  });
});

describe("each tool through its registered action and the policy (A-26, P24)", () => {
  /** The same server, deciding against a list of actions without trashing and updating notes. */
  async function limited(go: (call: typeof tool) => Promise<void>): Promise<void> {
    const list = new ToolRegistry();
    for (const t of ACTIONS.all())
      if (t.name !== "entities.delete" && t.name !== "entities.update") list.register(t);
    const other = makeApp({
      db,
      key: randomBytes(32),
      feeds: new Feeds(async () => ""),
      guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
      agent: host,
      actions: list.freeze(),
    });
    const server = serve(other, "tailnet");
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await fetch(`${at}/api/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: ++seq,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      const body = (await r.json()) as {
        result: { content: { text: string }[]; isError: boolean };
      };
      const text = body.result.content[0]?.text ?? "";
      return {
        error: body.result.isError,
        text,
        json: body.result.isError ? null : JSON.parse(text),
      };
    };
    try {
      await go(call);
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      other.close();
    }
  }

  it("a tool whose action the list lacks is refused before it runs, in the audit with its rule; the rest run", async () => {
    const store = host.store(1);
    const made = await tool("create", { collection: "Proyecto", title: "Decidido inventado" });
    const id = made.json.id as string;
    const before = store.audit.actions({ limit: 1 })[0]?.seq ?? 0;
    await limited(async (call) => {
      // Trashing and editing are entities.delete and entities.update: not on this list, so the policy says P0.
      const trashed = await call("trash", { id });
      expect(trashed.error).toBe(true);
      expect(trashed.text).toContain("P0");
      const edited = await call("set_properties", { id, properties: { status: "pausado" } });
      expect(edited.error).toBe(true);
      expect(store.get(id)?.entity.deleted).toBeUndefined();
      // Reading is entities.get, on the list; undo is no action, and still takes back a whole call.
      expect((await call("read", { id })).json.id).toBe(id);
      expect((await call("undo", { run: made.json.run })).json.undone).toBe(1);
    });
    const after = store.audit
      .actions()
      .filter((a) => a.seq > before)
      .reverse();
    expect(after.map((a) => [a.tool, a.decision, a.rule ?? null])).toEqual([
      ["mcp.trash", "deny", "P0"],
      ["mcp.set_properties", "deny", "P0"],
      ["mcp.read", "allow", null],
      ["mcp.undo", "allow", null],
    ]);
    expect(store.audit.verify().ok).toBe(true);
  });

  it("with the whole list the same tools run: a note to the trash is an assistant's, and undo brings it back", async () => {
    const made = await tool("create", { collection: "Proyecto", title: "Papelera inventada" });
    const gone = await tool("trash", { id: made.json.id });
    expect(gone.error).toBe(false);
    expect(host.store(1).get(made.json.id)?.entity.deleted).toBeDefined();
    expect((await tool("undo", { run: gone.json.run })).json.undone).toBeGreaterThan(0);
    expect(host.store(1).get(made.json.id)?.entity.deleted).toBeUndefined();
  });
});

describe("a related note only known to exist («solo sabe que existe»)", () => {
  it("is named by its id: its title is neither read nor found through the note that has it", async () => {
    const store = host.store(1);
    const own = store.schema().types.t_proyecto?.label as Label;
    store.applySchema(
      {
        op: "add_field",
        type: "t_proyecto",
        field: {
          id: "f_dia_ligado",
          key: "dia_ligado",
          name: "Día ligado",
          type: "relation",
          relation: { target: "t_diario", many: false },
          label: own,
        },
      },
      { actor: "user" },
    );
    const day = idOf("diario/2026-10-20.md");
    const title = "Consulta con el doctor inventado";
    const titled = store.schema().types.t_diario?.titleField as string;
    store.update(day, { [titled]: { value: title, label: own } }, { actor: "user" });
    const project = idOf("proyectos/otro.md");
    store.update(project, { f_dia_ligado: { value: day, label: own } }, { actor: "user" });
    const asked = async () => [
      (await tool("read", { id: project })).text,
      (
        await tool("query", {
          collection: "Proyecto",
          filter: [{ property: "Día ligado", op: "contains", value: "doctor" }],
        })
      ).text,
    ];
    try {
      store.setAiAccess("t_diario", "visible", "prueba", { unlock: true });
      for (const said of await asked()) expect(said).toContain(title);
      store.setAiAccess("t_diario", "opaque", "prueba");
      for (const said of await asked()) expect(said).not.toContain("doctor");
      expect((await asked())[0]).toContain(day);
    } finally {
      store.setAiAccess("t_diario", "restricted", "prueba");
    }
  });
});

describe("a record a rule leaves known only to exist", () => {
  it("D-100: the MCP does not change it, so the column its rule asks for never opens it", async () => {
    const store = host.store(1);
    const project = idOf("proyectos/otro.md");
    const type = store.get(project)?.entity.type as string;
    const status = store.schema().types[type]?.fields.find((f) => f.key === "status");
    const change = (value: string) =>
      tool("set_properties", { id: project, properties: { status: value } });
    const was = store.get(project)?.entity.values[status?.id as string];
    const filter = [{ field: status?.id, op: "not_empty" }];
    const rule = store.setAiRule({ type, filter, level: "opaque" }, "prueba");
    try {
      const refused = await tool("set_properties", { id: project, properties: { status: null } });
      expect(refused.error, refused.text).toBe(true);
      expect((await change("activo")).error).toBe(true);
      expect(store.get(project)?.entity.values[status?.id as string]).toBe(was);
    } finally {
      store.removeAiRule(rule, "prueba");
    }
    expect((await change("activo")).error).toBe(false);
  });
});

describe("collections as classes through the MCP (docs/clases.md)", () => {
  it("a collection made inside another: it has her properties, and her queries include its notes", async () => {
    const made = await tool("create_collection", {
      name: "Cursos",
      description: "Cursos inventados.",
      inside: "Proyecto",
      properties: [{ name: "Horas", type: "number" }],
    });
    expect(made.error, made.text).toBe(false);
    const cols = (await tool("collections")).json as {
      name: string;
      inside?: string;
      properties: { name: string }[];
    }[];
    const cursos = cols.find((x) => x.name === "Cursos");
    expect(cursos?.inside).toBe("Proyecto");
    expect(cursos?.properties.map((p) => p.name)).toEqual(
      expect.arrayContaining(["status", "Horas"]),
    );
    const note = await tool("create", {
      collection: "Cursos",
      title: "Curso inventado",
      properties: { status: "activo", Horas: 3 },
    });
    expect(note.error, note.text).toBe(false);
    const active = (
      await tool("query", {
        collection: "Proyecto",
        filter: [{ property: "status", op: "is", value: "activo" }],
      })
    ).json as { title: string; collection: string }[];
    expect(active.map((n) => [n.title, n.collection])).toContainEqual([
      "Curso inventado",
      "Cursos",
    ]);
  });

  it("a filter names a related note by its title, as notes show it", async () => {
    const store = host.store(1);
    const l = store.schema().types.t_proyecto?.label as never;
    const me = { actor: "user" as const, device: "prueba" };
    store.applySchema(
      {
        op: "add_field",
        type: "t_proyecto",
        field: {
          id: "f_madre",
          key: "madre",
          name: "Madre",
          type: "relation",
          relation: { target: "t_proyecto", many: false },
          label: l,
        },
      },
      me,
    );
    const at = idOf;
    store.update(
      at("proyectos/otro.md"),
      { f_madre: { value: at("proyectos/boni-plan.md"), label: l } },
      me,
    );
    const titled = String(
      (await tool("read", { id: at("proyectos/boni-plan.md") })).json.title,
    ).toUpperCase();
    for (const [op, value] of [
      ["is", titled],
      ["contains", titled.slice(0, 3)],
    ])
      expect(
        (
          (
            await tool("query", {
              collection: "Proyecto",
              filter: [{ property: "Madre", op, value }],
            })
          ).json as { id: string }[]
        ).map((n) => n.id),
      ).toEqual([at("proyectos/otro.md")]);
    // Every note names the same one: it is read once in the call, not once per note (task 43: a query of 2,805
    // tasks read their project 2,805 times, 1.9 s with the NAS held).
    const plan = at("proyectos/boni-plan.md");
    const titleField = store.schema().types.t_proyecto?.titleField as string;
    for (const n of ["Uno", "Dos", "Tres"])
      store.create("t_proyecto", { [titleField]: { value: `Proyecto ${n}`, label: l } }, me);
    const others = store
      .list("t_proyecto")
      .map((x) => x.entity.id)
      .filter((id) => id !== plan);
    expect(others.length).toBeGreaterThan(1);
    for (const id of others) store.update(id, { f_madre: { value: plan, label: l } }, me);
    const get = vi.spyOn(store, "get");
    const found = (
      await tool("query", {
        collection: "Proyecto",
        filter: [{ property: "Madre", op: "is", value: titled }],
      })
    ).json as unknown[];
    expect(found).toHaveLength(others.length);
    expect(get.mock.calls.filter(([id]) => id === plan)).toHaveLength(1);
    get.mockRestore();
    store.applySchema({ op: "remove_field", type: "t_proyecto", field: "f_madre" }, me);
  });

  it("a relation takes a note of its target's branch by id or title, never one of a closed collection (D-18)", async () => {
    const store = host.store(1);
    const l = store.schema().types.t_proyecto?.label as never;
    const me = { actor: "user" as const, device: "prueba" };
    store.applySchema(
      {
        op: "add_field",
        type: "t_proyecto",
        field: {
          id: "f_madre",
          key: "madre",
          name: "Madre",
          type: "relation",
          relation: { target: "t_proyecto", many: false },
          label: l,
        },
      },
      me,
    );
    for (const name of ["Talleres", "Becas"])
      expect(
        (await tool("create_collection", { name, description: "Inventada.", inside: "Proyecto" }))
          .error,
      ).toBe(false);
    const typeOf = (name: string) =>
      Object.values(store.schema().types).find((t) => t.name === name)?.id as string;
    expect(
      (await tool("create", { collection: "Talleres", title: "Taller inventado" })).error,
    ).toBe(false);
    store.setAiAccess(typeOf("Becas"), "private", "prueba");
    const beca = createByName(
      store,
      typeOf("Becas"),
      { title: "Beca inventada", values: {} },
      "prueba",
    );
    const madre = async (value: string) => {
      const r = await tool("create", {
        collection: "Proyecto",
        title: `Hijo de ${value}`,
        properties: { Madre: value },
      });
      return r.error ? r.text : (await tool("read", { id: r.json.id })).json.properties.Madre;
    };
    const plan = String((await tool("read", { id: idOf("proyectos/boni-plan.md") })).json.title);
    expect(await madre(idOf("proyectos/boni-plan.md"))).toBe(plan);
    expect(await madre("taller INVENTADO")).toBe("Taller inventado");
    expect(await madre("Beca inventada")).toContain('no "Beca inventada" to point to');
    expect(await madre(beca)).toContain("to point to");
    store.applySchema({ op: "remove_field", type: "t_proyecto", field: "f_madre" }, me);
  });
});

// The flows_* tools of before are aliases of automations_* now (AU-144): automations/assistant.test.ts tests them.
describe("the inbox through Boni's MCP", () => {
  it("the inbox gives each card's day and its state checked now, as the Bandeja shows it (task 73)", async () => {
    const store = host.store(1);
    const L = label("user", "personal", []);
    const yesterday = dayToIso(todayIn(host.tz, host.now()) - 1);
    store.journal.startRun({
      id: "run-ayer",
      turn: null,
      origin: "background",
      device: null,
      started: 1,
    });
    store.journal.addProposal({
      id: "p-ayer",
      run: "run-ayer",
      tool: "entities.create",
      args: {
        values: { type: { t: "v", value: "nota", label: L, derived: false } },
        origins: [],
        why: { t: "v", value: "x", label: L, derived: false },
      },
      view: {
        tool: "entities.create",
        title: "Crear",
        rows: [
          { arg: "type", role: "type", value: "nota", detail: "Nota" },
          { arg: "values.title", value: "Reunión de ejemplo" },
          { arg: "values.date", value: yesterday },
          { arg: "values.startTime", value: "12:00" },
        ],
      },
      sources: [],
      created: Date.now(),
    });
    const r = (await tool("inbox", { text: "reunión de ejemplo" })) as {
      json: { id: string; day: string | null; state: string | null }[];
    };
    expect(r.json).toEqual([
      expect.objectContaining({ id: "p-ayer", day: yesterday, state: "past" }),
    ]);
    // Reading the inbox decides nothing: no time decision was recorded for it.
    expect(store.journal.decisions(TIME_AREA)).toEqual([]);
    store.journal.setProposal("p-ayer", "rejected", Date.now(), null);
  });

  it("a «¿Lo recuerdo?» with what the owner keeps from the models is not there for an assistant, and gives no model its words (A-11)", async () => {
    const store = host.store(1);
    const ask = (id: string, text: string, l: Label) => {
      store.journal.startRun({
        id: `run-${id}`,
        turn: "x",
        origin: "turn",
        device: null,
        started: 1,
      });
      store.journal.addProposal({
        id,
        run: `run-${id}`,
        tool: "memory.save",
        args: { values: { text: { t: "v", value: text, label: l, derived: false } }, origins: [] },
        view: { tool: "memory.save", title: "Recordar", rows: [{ arg: "text", value: text }] },
        sources: [],
        created: Date.now(),
      });
    };
    const L = label("model", "personal", []);
    ask("p-abierto", "Prefiere el té de ejemplo", L);
    ask("p-cerrado", "Cobra 1.234 de ejemplo", { ...L, noModel: true });
    const r = (await tool("inbox", { text: "de ejemplo" })) as { json: { id: string }[] };
    expect(r.json.map((x) => x.id)).toEqual(["p-abierto"]);
    // For Boni's own models it waits there, its words not for them.
    const mayRead = Object.fromEntries(
      pendingFacts(store, { mailAccount: null }).map((p) => {
        const v = pendingVal(p, readStore(store));
        const title = v?.t === "rec" ? v.fields.title : undefined;
        return [p.id, title && modelMaySee(title.label)];
      }),
    );
    expect(mayRead).toMatchObject({ "p-abierto": true, "p-cerrado": false });
    for (const id of ["p-abierto", "p-cerrado"])
      store.journal.setProposal(id, "rejected", Date.now(), null);
  });
});
