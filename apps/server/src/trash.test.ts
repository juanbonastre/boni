import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, recordTurn } from "@boni/agent";
import { FORMAT } from "@boni/automations";
import { label } from "@boni/entities";
import { SYS } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACTIONS, OWNER_ONLY, ROUTE_ACTIONS } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { FILE_FIELD } from "./paths.ts";
import { seed, type TypeSpec } from "./seed.test-util.ts";
import { TRASH_PAGE, type TrashItem } from "./trash.ts";

/**
 * «Papelera» with everything that is deleted (task 211, problems 9 and 15), over HTTP as the apps ask it: each kind
 * is listed with where it was and when it went, and comes back as it was by its own route.
 */
const PASSWORD = "una contraseña larga de ejemplo";
const TYPES: TypeSpec[] = [
  { key: "nota", name: "Notas", folder: "" },
  {
    key: "tarea",
    name: "Tareas",
    folder: "tareas/",
    fields: { Estado: { type: "select", options: ["Pendiente"] }, Horas: "number" },
  },
  { key: "archivos", name: "Archivos", folder: "", files: true },
];
const NOTES: Record<string, string | Uint8Array> = {
  "receta.md": "# Receta de otoño\n\nCalabaza y castañas.\n",
  "tareas/a.md": "---\nEstado: Pendiente\nHoras: 3\n---\n# Llamar al taller\n",
  "tareas/b.md": "---\nEstado: Pendiente\n---\n# Pedir cita\n",
  "adjuntos/plano.png": new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
  "adjuntos/suelto.pdf": "%PDF-1.4 inventado",
};
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-trash-"));
  db = openDb(join(dir, "system.db"));
  for (const u of ["elena", "ana", "eva", "ines", "olga", "pilar", "rosa", "vera", "nora", "sara"])
    addUser(db, u, PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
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
});
afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A device of `user` over the account's data: what the apps ask with. */
async function device(user: string, name = "portatil-ejemplo") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device: name }),
  });
  const { token } = (await r.json()) as { token: string };
  return async (method: string, path: string, body?: unknown) => {
    const x = await fetch(`${base}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: x.status, body: (await x.json()) as Record<string, unknown> };
  };
}
type Call = Awaited<ReturnType<typeof device>>;
const trash = async (call: Call, before?: string) => {
  const r = await call("GET", `pages-trash/all${before ? `?before=${before}` : ""}`);
  expect(r.status).toBe(200);
  return r.body as unknown as { items: TrashItem[]; next: string | null };
};

describe("«Papelera»: what is deleted waits there and comes back as it was", () => {
  it("problem 9 · a deleted row, note and file are listed with their collection and when, and restored as they were", async () => {
    const call = await device("elena");
    const store = host.store(1);
    const ids = seed(store, TYPES, NOTES);
    const from = Date.now();
    const shown = async (type: string) =>
      ((await call("GET", `data/types/${type}/rows`)).body.rows as { id: string }[]).map(
        (x) => x.id,
      );
    for (const [path, type, collection, title] of [
      ["tareas/a.md", "t_tarea", "Tareas", "Llamar al taller"],
      ["receta.md", "t_nota", "Notas", "Receta de otoño"],
      ["adjuntos/plano.png", "t_archivos", "Archivos", "plano.png"],
    ] as const) {
      const id = ids.get(path) as string;
      const was = store.get(id);
      expect((await call("DELETE", `data/rows/${id}`)).status).toBe(200);
      expect(await shown(type)).not.toContain(id);
      const [first] = (await trash(call)).items;
      expect(first).toEqual({
        kind: "row",
        id,
        title,
        type,
        collection,
        deleted: expect.any(Number),
      });
      expect(first?.deleted).toBeGreaterThanOrEqual(from);
      expect((await call("POST", `data/rows/${id}/restore`)).status).toBe(200);
      expect((await trash(call)).items).toEqual([]);
      expect(await shown(type)).toContain(id);
      const now = store.get(id);
      expect(now?.entity.values).toEqual(was?.entity.values);
      expect(now?.entity.body).toEqual(was?.entity.body);
      expect(now?.entity.type).toBe(type);
    }
  });

  it("problem 9 · the pages stay in it, the latest first with the rest; a file whose contents are no longer kept says so", async () => {
    const call = await device("elena");
    const store = host.store(1);
    const made = (await call("POST", "pages", { title: "Viaje" })).body.page as { id: string };
    await call("DELETE", `pages/${made.id}`);
    // A row that names a file the store has no more (thirty days in the trash, files.ts `sweep`).
    const l = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
    const row = store.create(
      "t_archivos",
      {
        f_title: { value: "viejo.pdf", label: l },
        [FILE_FIELD]: { value: "a".repeat(64), label: l },
      },
      { actor: "user" },
    ).entity.id;
    await call("DELETE", `data/rows/${row}`);
    const { items } = await trash(call);
    expect(new Set(items.map((x) => [x.kind, x.title, x.lost ?? false].join()))).toEqual(
      new Set(["row,viejo.pdf,true", "page,Viaje,false"]),
    );
    expect(items.map((x) => x.deleted)).toEqual(items.map((x) => x.deleted).sort((a, b) => b - a));
    // An app of before asks the pages alone, as it always did.
    expect((await call("GET", "pages-trash")).body.pages).toMatchObject([{ title: "Viaje" }]);
  });

  it("problem 9 · thousands of deleted rows come a page at a time, each once, also those of one instant", async () => {
    const call = await device("ana");
    const store = host.store(2);
    seed(store, TYPES, NOTES);
    const l = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
    const N = 1230;
    const gone: string[] = [];
    store.batch(() => {
      for (let i = 0; i < N; i++) {
        const id = store.create(
          i % 3 ? "t_tarea" : "t_nota",
          { f_title: { value: `Elemento ${i}`, label: l } },
          { actor: "user" },
        ).entity.id;
        store.remove(id, { actor: "user" });
        gone.push(id);
      }
    });
    const seen: TrashItem[] = [];
    let next: string | null = null;
    do {
      const p: Awaited<ReturnType<typeof trash>> = await trash(call, next ?? undefined);
      expect(p.items.length).toBeLessThanOrEqual(TRASH_PAGE);
      seen.push(...p.items);
      next = p.next;
    } while (next);
    expect(seen).toHaveLength(N);
    expect(new Set(seen.map((x) => x.id))).toEqual(new Set(gone));
    expect(seen.every((x, i) => !i || (seen[i - 1] as TrashItem).deleted >= x.deleted)).toBe(true);
    expect((await call("GET", "pages-trash/all?before=nada")).status).toBe(400);
  });

  it("problem 9 · in how many pages a file is used, the user's pages and his notes, deleted ones aside", async () => {
    const call = await device("eva");
    const store = host.store(3);
    const ids = seed(store, TYPES, NOTES);
    const file = ids.get("adjuntos/plano.png") as string;
    const loose = ids.get("adjuntos/suelto.pdf") as string;
    const uses = async (...of: string[]) =>
      (await call("POST", "data/files/uses", { ids: of })).body;
    expect(await uses(file, loose)).toEqual({ pages: 0 });
    const page = async (title: string, blocks: unknown[]) => {
      const r = await call("POST", "pages", { title, spec: { version: 1, blocks } });
      expect(r.status).toBe(200);
      return (r.body.page as { id: string }).id;
    };
    const one = await page("Obra", [{ id: "b1", type: "file", file, name: "plano.png" }]);
    await page("Fotos", [
      {
        id: "b1",
        type: "files",
        files: [
          { file, name: "plano.png" },
          { file: loose, name: "suelto.pdf" },
        ],
      },
    ]);
    // One that only writes the file's id uses nothing.
    await page("Texto", [{ id: "b1", type: "text", text: `sobre ${file}` }]);
    const note = ids.get("receta.md") as string;
    await call("PUT", `data/rows/${note}`, { body: `Así:\n\n![plano.png](boni:${file})\n` });
    expect(await uses(file)).toEqual({ pages: 3 });
    expect(await uses(file, loose)).toEqual({ pages: 3 });
    expect(await uses(loose)).toEqual({ pages: 1 });
    await call("DELETE", `pages/${one}`);
    expect(await uses(file)).toEqual({ pages: 2 });
    expect((await call("POST", "data/files/uses", { ids: "x" })).status).toBe(400);
  });

  it("problem 15 · a deleted conversation is listed and comes back with its turns; a shared device sees no rows", async () => {
    const call = await device("ines");
    const store = host.store(4);
    const ids = seed(store, TYPES, NOTES);
    const id = createConversation(store, { title: "Viaje a Lisboa", now: 1 });
    const other = createConversation(store, { title: "Recetas", now: 2 });
    for (const [c, request] of [
      [id, "¿qué llevo?"],
      [id, "¿y si llueve?"],
      [other, "algo con calabaza"],
    ] as const)
      recordTurn(store, {
        id: null,
        conversation: c,
        request,
        run: `r_${request.length}`,
        status: "done",
        replies: [],
        pending: null,
        error: null,
        at: 5,
      });
    const was = (await call("GET", `agent/conversations/${id}`)).body;
    expect(was.turns).toHaveLength(2);
    // Another one deleted too: its turns are its own.
    await call("DELETE", `agent/conversations/${other}`);
    expect((await call("DELETE", `agent/conversations/${id}`)).status).toBe(200);
    expect((await call("GET", `agent/conversations/${id}`)).status).toBe(404);
    await call("DELETE", `data/rows/${ids.get("tareas/a.md")}`);

    const kinds = (t: { items: TrashItem[] }) => t.items.map((x) => `${x.kind} ${x.title}`).sort();
    expect(kinds(await trash(call))).toEqual([
      "conversation Recetas",
      "conversation Viaje a Lisboa",
      "row Llamar al taller",
    ]);
    const tele = await device("ines", "tele-ejemplo");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-ejemplo'").run();
    expect(kinds(await trash(tele))).toEqual([
      "conversation Recetas",
      "conversation Viaje a Lisboa",
    ]);

    const back = await call("POST", `agent/conversations/${id}/restore`);
    expect(back.body.conversation).toEqual(was.conversation);
    // The version is the store's, which has written since.
    expect((await call("GET", `agent/conversations/${id}`)).body).toEqual({
      ...was,
      version: expect.any(Number),
    });
    expect(kinds(await trash(call))).toEqual(["conversation Recetas", "row Llamar al taller"]);
    expect((await call("POST", `agent/conversations/${id}/restore`)).status).toBe(404);
  });
});

describe("D-145 · «Papelera» has all that was deleted: the automations and the collections too", () => {
  it("D-145 · a deleted automation and an empty deleted collection are listed among the rest, the latest first, and each comes back by its own route; neither goes for good", async () => {
    const call = await device("nora");
    const store = host.store(9);
    const make = async (name: string, parent?: string) =>
      (
        (await call("POST", "data/types", { name, ...(parent ? { parent } : {}) })).body as {
          id: string;
        }
      ).id;
    const mother = await make("Cocina");
    const empty = await make("Recetas", mother);
    const doc = { format: FORMAT, id: "", version: 0, name: "Avisar", steps: [], arrows: [] };
    const made = await call("POST", "agent/automations", { automation: { ...doc, settings: {} } });
    expect(made.status).toBe(200);
    const flow = store.journal.automations()[0]?.id as string;
    const page = ((await call("POST", "pages", { title: "Viaje" })).body.page as { id: string }).id;
    const later = async (path: string) => {
      const last = Date.now();
      while (Date.now() <= last) await new Promise((r) => setTimeout(r, 2));
      expect((await call("DELETE", path)).status).toBe(200);
    };
    await later(`agent/automations/${flow}`);
    await later(`pages/${page}`);
    await later(`data/types/${empty}`);
    await later(`data/types/${mother}`);
    const { items } = await trash(call);
    expect(items.map((x) => [x.kind, x.id, x.title])).toEqual([
      ["collection", mother, "Cocina"],
      ["collection", empty, "Recetas"],
      ["page", page, "Viaje"],
      ["automation", flow, "Avisar"],
    ]);
    // Neither is a record: it is not deleted for good one by one, and «Vaciar» leaves them.
    for (const id of [flow, empty])
      expect((await call("DELETE", `pages-trash/${id}`)).status).toBe(404);
    expect((await call("DELETE", `pages-trash?until=${items[0]?.deleted}`)).body).toEqual({
      purged: 1,
    });
    // A shared device has no data of the account: it is told of neither.
    const tele = await device("nora", "tele-de-nora");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-de-nora'").run();
    expect((await trash(tele)).items).toEqual([]);

    expect((await call("POST", `agent/automations/${flow}/restore`)).status).toBe(200);
    // Its name was given to another meanwhile, and the one it was in is deleted: it comes back, with it.
    await make("Recetas");
    expect((await call("POST", `data/rows/${SYS.data.row}${empty}/restore`)).status).toBe(200);
    expect((await trash(call)).items).toEqual([]);
    const types = store.schema().types;
    expect(types[empty]).toMatchObject({ name: "Recetas 2" });
    for (const id of [empty, mother]) expect(types[id]?.archived).toBeFalsy();
    expect(store.journal.automations().map((x) => x.id)).toEqual([flow]);
  });

  it("D-145 · they come a page at a time with the rest, each once, also one deleted before its instant was kept", async () => {
    const call = await device("sara");
    const store = host.store(10);
    const l = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
    seed(store, TYPES, NOTES);
    for (let i = 0; i < 120; i++) {
      if (i % 2)
        store.remove(
          store.create("t_nota", { f_title: { value: `N ${i}`, label: l } }, { actor: "user" })
            .entity.id,
          { actor: "user" },
        );
      else {
        const { id } = (await call("POST", "data/types", { name: `C ${i}` })).body as {
          id: string;
        };
        await call("DELETE", `data/types/${id}`);
      }
    }
    const doc = { format: FORMAT, id: "", version: 0, name: "De antes", steps: [], arrows: [] };
    await call("POST", "agent/automations", { automation: { ...doc, settings: {} } });
    const flow = store.journal.automations()[0]?.id as string;
    store.journal.setAutomationDeleted(flow, true, 0);
    const seen: TrashItem[] = [];
    let next: string | null = null;
    do {
      const p: Awaited<ReturnType<typeof trash>> = await trash(call, next ?? undefined);
      seen.push(...p.items);
      next = p.next;
    } while (next);
    expect(seen).toHaveLength(121);
    expect(new Set(seen.map((x) => x.id)).size).toBe(121);
    expect(seen.at(-1)).toMatchObject({ kind: "automation", id: flow, deleted: 0 });
  });
});

describe("D-73 · «Borrar para siempre» and «Vaciar» leave nothing of it, only by hand and on a personal device", () => {
  it("a row, a page and a conversation with its turns go with their history, one by one; the rest stays, and Undo is refused", async () => {
    const call = await device("olga");
    const store = host.store(5);
    const ids = seed(store, TYPES, NOTES);
    const row = ids.get("tareas/a.md") as string;
    const kept = ids.get("tareas/b.md") as string;
    const page = (
      (await call("POST", "pages", { title: "Viaje secreto" })).body.page as { id: string }
    ).id;
    const under = (
      (await call("POST", "pages", { title: "Debajo", parent: page })).body.page as { id: string }
    ).id;
    const chat = createConversation(store, { title: "Charla secreta", now: 1 });
    recordTurn(store, {
      id: null,
      conversation: chat,
      request: "¿qué digo de lo secreto?",
      run: "r_1",
      status: "done",
      replies: [],
      pending: null,
      error: null,
      at: 5,
    });
    // What is not in the trash is not deleted for good, nor what Boni keeps for itself, nor what never was.
    expect((await call("DELETE", `pages-trash/${row}`)).status).toBe(409);
    expect((await call("DELETE", "pages-trash/e_nada")).status).toBe(404);
    const turn = store.readQuery("SELECT id FROM entities WHERE type = 'turn'")[0]?.id as string;
    await call("DELETE", `data/rows/${row}`);
    await call("DELETE", `data/rows/${kept}`);
    await call("DELETE", `pages/${page}`);
    await call("DELETE", `agent/conversations/${chat}`);
    expect((await call("DELETE", `pages-trash/${turn}`)).status).toBe(404);
    const seq = store.version();
    for (const id of [row, page, chat]) {
      expect(await call("DELETE", `pages-trash/${id}`)).toEqual({
        status: 200,
        body: { purged: 1 },
      });
      expect((await call("DELETE", `pages-trash/${id}`)).status).toBe(404);
    }
    expect((await trash(call)).items.map((x) => x.id)).toEqual([kept]);
    // Said so: it is not that another device restored it.
    const goneForGood = { status: 404, body: { error: "purged" } };
    expect(await call("POST", `data/rows/${row}/restore`)).toEqual(goneForGood);
    expect(await call("POST", `pages/${page}/restore`)).toEqual(goneForGood);
    expect(await call("POST", `agent/conversations/${chat}/restore`)).toEqual(goneForGood);
    // A read or a write of it says so too, with the word the apps of before know (t01-01).
    const missing = { status: 404, body: { error: "not-found", purged: true } };
    expect(await call("GET", `data/rows/${row}`)).toEqual(missing);
    expect(await call("PUT", `data/rows/${row}`, { values: {} })).toEqual(missing);
    expect(await call("GET", `pages/${page}`)).toEqual(missing);
    expect(await call("PUT", `pages/${page}`, { title: "Otro" })).toEqual(missing);
    const never = { status: 404, body: { error: "not-found" } };
    expect(await call("PUT", "data/rows/e_nada", { values: {} })).toEqual(never);
    expect(await call("PUT", "pages/e_nada", { title: "Otro" })).toEqual(never);
    expect(store.get(turn)).toBeNull();
    const log = JSON.stringify(store.log());
    for (const word of ["Llamar al taller", "secret"]) expect(log).not.toContain(word);
    // Its subpage is where the deletion left it.
    expect((await call("GET", `pages/${under}`)).status).toBe(200);
    expect(store.audit.verify().ok).toBe(true);
    // Who had the table open is told; «Auditoría» says it once and offers no Undo.
    const changed = (await call("GET", `data/changes?types=t_tarea&since=${seq}`)).body;
    expect(JSON.stringify(changed)).toContain(row);
    const audit = (await call("GET", "data/audit/actions?changes=1&type=t_tarea")).body as {
      changes: { kind: string; target: string; undoable: boolean }[];
    };
    expect(audit.changes.filter((c) => c.target === row)).toMatchObject([
      { kind: "purge", undoable: false },
    ]);
  });

  it("«Vaciar» takes all there was up to what was seen, thousands with their history, and leaves what went after", async () => {
    const call = await device("pilar");
    const store = host.store(6);
    seed(store, TYPES, NOTES);
    const l = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
    store.batch(() => {
      for (let i = 0; i < 1230; i++) {
        const id = store.create(
          i % 3 ? "t_tarea" : "t_nota",
          { f_title: { value: `Elemento ${i}`, label: l } },
          { actor: "user" },
        ).entity.id;
        store.remove(id, { actor: "user" });
      }
    });
    const [first] = (await trash(call)).items;
    const until = first?.deleted as number;
    while (Date.now() <= until) await new Promise((r) => setTimeout(r, 2));
    const late = (await call("POST", "pages", { title: "Después" })).body.page as { id: string };
    await call("DELETE", `pages/${late.id}`);
    for (const bad of ["pages-trash", "pages-trash?until=", "pages-trash?until=-1"])
      expect((await call("DELETE", bad)).status).toBe(400);
    expect((await call("DELETE", `pages-trash?until=${until}`)).body).toEqual({ purged: 1230 });
    expect((await trash(call)).items.map((x) => x.title)).toEqual(["Después"]);
    expect(JSON.stringify(store.log())).not.toContain("Elemento ");
    expect(store.audit.verify().ok).toBe(true);
    expect((await call("DELETE", `pages-trash?until=${until}`)).body).toEqual({ purged: 0 });
  });

  it("t04-09 · the rows a deleted collection had in the trash stay listed: one restored brings the collection back, with those it was in, the others go for good", async () => {
    const call = await device("vera");
    const store = host.store(8);
    const collection = async (name: string, parent?: string) => {
      const r = await call("POST", "data/types", { name, ...(parent ? { parent } : {}) });
      expect(r.status).toBe(200);
      return (r.body as { id: string }).id;
    };
    const mother = await collection("Cocina");
    const type = await collection("Recetas", mother);
    const title = store.schema().types[type]?.titleField as string;
    const add = async (name: string) => {
      const r = await call("POST", `data/types/${type}/rows`, { values: { [title]: name } });
      return (r.body.row as { id: string }).id;
    };
    const ids = [await add("Lentejas"), await add("Gazpacho"), await add("Pisto")] as const;
    for (const id of ids) await call("DELETE", `data/rows/${id}`);
    for (const t of [type, mother])
      expect((await call("DELETE", `data/types/${t}`)).status).toBe(200);
    const listed = (await trash(call)).items.filter((x) => x.kind === "row");
    expect(listed).toMatchObject(
      ["Pisto", "Gazpacho", "Lentejas"].map((x) => ({ title: x, collection: "Recetas" })),
    );
    expect((await call("DELETE", `pages-trash/${ids[1]}`)).status).toBe(200);
    // Its name was given to another meanwhile.
    await collection("Recetas");
    expect(await call("POST", `data/rows/${ids[0]}/restore`)).toEqual({
      status: 200,
      // The row and the number of its change are for the device's copy (DT-45).
      body: {
        collection: "Recetas 2",
        row: expect.objectContaining({ id: ids[0] }),
        seq: expect.any(Number),
        own: expect.any(Array),
      },
    });
    const rows = (await call("GET", `data/types/${type}/rows`)).body.rows as { id: string }[];
    expect(rows.map((x) => x.id)).toEqual([ids[0]]);
    const names = Object.values(store.schema().types).flatMap((t) =>
      t.system || t.archived ? [] : [t.name],
    );
    expect(names.sort()).toEqual(["Cocina", "Recetas", "Recetas 2"]);
    // One whose collection is there comes back alone; «Vaciar» leaves none of a deleted collection.
    await call("DELETE", `data/rows/${ids[0]}`);
    await call("DELETE", `data/types/${type}`);
    const until = (await trash(call)).items[0]?.deleted as number;
    expect((await call("DELETE", `pages-trash?until=${until}`)).body).toEqual({ purged: 2 });
    expect(ids.map((id) => store.get(id))).toEqual([null, null, null]);
  });

  it("a shared device can neither delete for good nor is told that it could; no assistant has a tool for it", async () => {
    const mine = await device("pilar");
    expect((await mine("GET", "pages-trash/all")).body.purge).toBe(true);
    const tele = await device("pilar", "tele-de-pilar");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-de-pilar'").run();
    const t = (await tele("GET", "pages-trash/all")).body as { purge?: true; items: TrashItem[] };
    expect(t.purge).toBeUndefined();
    const [item] = t.items;
    expect((await tele("DELETE", `pages-trash/${item?.id}`)).status).toBe(403);
    expect((await tele("DELETE", `pages-trash?until=${Date.now()}`)).status).toBe(403);
    // Nor a token an assistant was given for some tools.
    db.prepare("UPDATE sessions SET scope = ? WHERE device_id = ?").run(
      '["read"]',
      (db.prepare("SELECT id FROM devices WHERE name = 'tele-de-pilar'").get() as { id: number })
        .id,
    );
    db.prepare("UPDATE devices SET trust = 'personal' WHERE name = 'tele-de-pilar'").run();
    expect((await tele("GET", "pages-trash/all")).body.purge).toBeUndefined();
    expect((await tele("DELETE", `pages-trash/${item?.id}`)).status).toBe(403);
    expect((await tele("DELETE", `pages-trash?until=${Date.now()}`)).status).toBe(403);
    expect((await trash(mine)).items).toHaveLength(1);
    // Neither an action (the planner's, an automation's, the MCP's) nor a tool of the MCP.
    for (const route of ["DELETE /api/pages-trash", "DELETE /api/pages-trash/:id"]) {
      expect(OWNER_ONLY[route]).toBeTruthy();
      expect(ROUTE_ACTIONS[route]).toBeUndefined();
    }
    expect(ACTIONS.all().filter((a) => a.effect === "write_irreversible")).toEqual([]);
  });

  it("a page over one deleted for good still takes back the subpages that went up when both were deleted", async () => {
    const call = await device("rosa");
    const make = async (title: string, parent?: string) =>
      ((await call("POST", "pages", { title, parent })).body.page as { id: string }).id;
    const b = await make("B");
    const a = await make("A", b);
    const c = await make("C", a);
    for (const id of [a, b]) expect((await call("DELETE", `pages/${id}`)).status).toBe(200);
    expect((await call("DELETE", `pages-trash/${b}`)).status).toBe(200);
    expect((await call("POST", `pages/${a}/restore`)).status).toBe(200);
    expect((await call("GET", `pages/${c}`)).body.page).toMatchObject({ parent: a });
  });
});
