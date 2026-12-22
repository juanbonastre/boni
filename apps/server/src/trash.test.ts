import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, recordTurn } from "@boni/agent";
import { label } from "@boni/entities";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  for (const u of ["elena", "ana", "eva", "ines"]) addUser(db, u, PASSWORD);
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
    expect((await call("GET", `agent/conversations/${id}`)).body).toEqual(was);
    expect(kinds(await trash(call))).toEqual(["conversation Recetas", "row Llamar al taller"]);
    expect((await call("POST", `agent/conversations/${id}/restore`)).status).toBe(404);
  });
});
