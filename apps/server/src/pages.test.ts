import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import {
  DATA_BLOCKS,
  PAGE_TEMPLATES,
  type PageSpec,
  resolveTemplateLinks,
  SYS,
  templateChanges,
  templatePage,
} from "@boni/views";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { createPage, type Page } from "./pages.ts";
import { withFirstCharts } from "./v1/firstCharts.test-util.ts";
import { V1Store } from "./v1/store.ts";

const PASSWORD = "una contraseña larga de ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-pages-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "ana", PASSWORD);
  addUser(db, "old", PASSWORD);
  // The owner used the first Boni: a chart on its home and a shortcut. Ana has only the charts
  // she was born with, which is not using it.
  const v1 = new V1Store(db);
  withFirstCharts(v1, 1);
  withFirstCharts(v1, 2);
  v1.createShortcut(1, {
    id: "cafe",
    label: "Café",
    screen: "capture-expense",
    values: { concept: "Café" },
    mode: "save",
    color: null,
  });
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

async function token(user: string, device = "portatil-ejemplo") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
const call = async (t: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${t}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

describe("the user's pages (docs/extensiones.md 6)", () => {
  it("a new account has Boni's templates; what the first Boni's home showed becomes one page, once", async () => {
    const ana = await token("ana");
    const titles = async (t: string) =>
      ((await call(t, "GET", "/api/pages")).body.pages as { title: string }[]).map((p) => p.title);
    expect(await titles(ana)).toEqual(["Uso de la IA", "Actividad", "Registro"]);
    const seeded = (await call(ana, "GET", "/api/pages")).body.pages as {
      id: string;
      template?: (typeof PAGE_TEMPLATES)[number];
    }[];
    const activity = (await call(ana, "GET", `/api/pages/${seeded[1]?.id}`)).body.page as {
      spec: PageSpec;
    };
    expect(activity.spec.blocks.find((b) => b.id === "a7")).toEqual(
      expect.objectContaining({ to: seeded.find((p) => p.template === "registro")?.id }),
    );
    const owner = await token("elena");
    const first = (await call(owner, "GET", "/api/pages")).body.pages as {
      id: string;
      title: string;
    }[];
    expect(first.map((p) => p.title)).toEqual(["Gastos", "Uso de la IA", "Actividad", "Registro"]);
    const page = (await call(owner, "GET", `/api/pages/${first[0]?.id}`)).body.page as {
      spec: { blocks: { type: string; label?: string; chart?: string }[] };
    };
    const types = page.spec.blocks.map((b) => b.type);
    expect(types[0]).toBe("action");
    expect(page.spec.blocks[0]?.label).toBe("Apuntar gasto");
    expect(types).toContain("chart");
    // Deleted, it does not come back by itself; Undo restores it.
    expect((await call(owner, "DELETE", `/api/pages/${first[0]?.id}`)).status).toBe(200);
    expect(await titles(owner)).toEqual(["Uso de la IA", "Actividad", "Registro"]);
    expect((await call(owner, "POST", `/api/pages/${first[0]?.id}/restore`)).status).toBe(200);
    expect((await titles(owner)).length).toBe(4);
    expect((await call(owner, "DELETE", `/api/pages/${first[0]?.id}`)).status).toBe(200);
  });

  it("adds Registro to an existing account once and migrates only the retired template links", async () => {
    const store = host.store(3);
    // «Cambios de las IAs» and «Lecturas de las IAs» as they were stored: everybody's (problem 450, task 392).
    const A = SYS.activity;
    const old = templatePage("uso-ia").spec;
    const uso = createPage(store, {
      title: "Uso de la IA",
      spec: {
        ...old,
        blocks: old.blocks.map((b) =>
          b.id === "u4"
            ? ({ ...b, field: A.rows, filterField: A.what, filterValue: A.wrote } as typeof b)
            : b.id === "u3"
              ? ({ ...b, field: A.rows, filterField: A.what, filterValue: A.read } as typeof b)
              : b,
        ),
      },
    });
    const actividad = createPage(store, {
      title: "Actividad",
      spec: templatePage("actividad").spec,
    });
    store.setSetting("pages/templates", "1");
    const t = await token("old");
    const pages = (await call(t, "GET", "/api/pages")).body.pages as {
      id: string;
      title: string;
      template?: (typeof PAGE_TEMPLATES)[number];
    }[];
    expect(pages.map((p) => p.title)).toEqual(["Uso de la IA", "Actividad", "Registro"]);
    const registro = pages.find((p) => p.template === "registro")?.id ?? "";
    const activity = (await call(t, "GET", `/api/pages/${actividad.id}`)).body.page as {
      spec: PageSpec;
    };
    expect(activity.spec.blocks.filter((b) => b.type === "link")).toEqual([
      expect.objectContaining({ id: "a7", to: registro }),
    ]);
    const ai = (await call(t, "GET", `/api/pages/${uso.id}`)).body.page as { spec: PageSpec };
    expect(ai.spec.blocks.some((b) => b.id === "u8")).toBe(false);
    for (const id of ["u3", "u4"])
      expect(ai.spec.blocks.find((b) => b.id === id)).toEqual(old.blocks.find((b) => b.id === id));
    expect(ai.spec.blocks.find((b) => b.id === "u3")).toMatchObject({ field: A.readByAi });
    await call(t, "DELETE", `/api/pages/${registro}`);
    const again = (await call(t, "GET", "/api/pages")).body.pages as { title: string }[];
    expect(again.some((p) => p.title === "Registro")).toBe(false);
  });

  it("are made, renamed, nested and changed only with blocks of the catalogue, from a personal device", async () => {
    const t = await token("ana");
    const made = (await call(t, "POST", "/api/pages", { title: "Docencia" })).body.page as {
      id: string;
    };
    const sub = (await call(t, "POST", "/api/pages", { title: "Exámenes", parent: made.id })).body
      .page as {
      id: string;
      parent: string;
    };
    expect(sub.parent).toBe(made.id);
    const spec = {
      version: 1,
      blocks: [
        { id: "h", type: "heading", text: "Exámenes de noviembre" },
        { id: "t", type: "text", text: "Fechas y aulas." },
      ],
    };
    const changed = await call(t, "PUT", `/api/pages/${sub.id}`, { title: "Exámenes 2026", spec });
    expect(changed.body.page).toMatchObject({ title: "Exámenes 2026", spec });
    // Anything off the catalogue is refused, and nothing changes.
    for (const bad of [
      {
        spec: {
          version: 1,
          blocks: [{ id: "x", type: "html", html: "<script>alert(1)</script>" }],
        },
      },
      { title: "x".repeat(121) },
      { parent: sub.id },
    ])
      expect((await call(t, "PUT", `/api/pages/${sub.id}`, bad)).status).toBe(400);
    // Nor under its own subpage (no loops in the tree).
    expect((await call(t, "PUT", `/api/pages/${made.id}`, { parent: sub.id })).status).toBe(400);
    expect(
      ((await call(t, "GET", `/api/pages/${sub.id}`)).body.page as { title: string }).title,
    ).toBe("Exámenes 2026");
    // A shared device reads them but changes nothing; another account never sees them.
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-ejemplo'").run();
    const tv = await token("ana", "tele-ejemplo");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-ejemplo'").run();
    expect((await call(tv, "GET", "/api/pages")).status).toBe(200);
    expect((await call(tv, "POST", "/api/pages", { title: "x" })).status).toBe(403);
    const owner = await token("elena");
    expect((await call(owner, "GET", `/api/pages/${sub.id}`)).status).toBe(404);
    // Removing a page moves its subpages up.
    expect((await call(t, "DELETE", `/api/pages/${made.id}`)).status).toBe(200);
    const left = (await call(t, "GET", "/api/pages")).body.pages as {
      id: string;
      parent: string | null;
    }[];
    expect(left).toContainEqual(expect.objectContaining({ id: sub.id, parent: null }));
    expect(left.some((p) => p.id === made.id)).toBe(false);
    // The removed page waits in the trash.
    const trash = (await call(t, "GET", "/api/pages-trash")).body.pages as { id: string }[];
    expect(trash.map((p) => p.id)).toContain(made.id);
  });

  it("a save made on an older version is refused with the page as it is now, and nothing is written; one without a base writes as before (task 209)", async () => {
    const t = await token("ana");
    type P = { id: string; version: number; spec: PageSpec; title: string };
    const made = (await call(t, "POST", "/api/pages", { title: "Tutorías" })).body.page as P;
    expect(typeof made.version).toBe("number");
    const spec = (text: string): PageSpec => ({
      version: 1,
      blocks: [{ id: "a1b2c3d4", type: "text", text }],
    });
    // One window saves on the version it opened: accepted, with the next version.
    const first = await call(t, "PUT", `/api/pages/${made.id}`, {
      spec: spec("Lunes a las 10"),
      base: made.version,
    });
    expect(first.status).toBe(200);
    const now = first.body.page as P;
    expect(now.version).toBeGreaterThan(made.version);
    // The other, still on the version it opened: refused, told what the page is now, nothing written.
    const stale = await call(t, "PUT", `/api/pages/${made.id}`, {
      spec: spec("Martes a las 12"),
      title: "Tutorías 2026",
      base: made.version,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      error: "stale",
      page: { id: made.id, version: now.version, spec: spec("Lunes a las 10") },
    });
    const read = (await call(t, "GET", `/api/pages/${made.id}`)).body.page as P;
    expect(read).toMatchObject({ title: "Tutorías", version: now.version });
    expect(read.spec).toEqual(spec("Lunes a las 10"));
    // On the version it was told: accepted.
    expect(
      (
        await call(t, "PUT", `/api/pages/${made.id}`, {
          spec: spec("Martes a las 12"),
          base: now.version,
        })
      ).status,
    ).toBe(200);
    // A base that is not a version is refused; a save without one (the assistant, a move) writes as before.
    expect((await call(t, "PUT", `/api/pages/${made.id}`, { title: "x", base: "1" })).status).toBe(
      400,
    );
    expect((await call(t, "PUT", `/api/pages/${made.id}`, { title: "Tutorías" })).status).toBe(200);
    // The pages' list says no version: it is the page's own.
    const list = (await call(t, "GET", "/api/pages")).body.pages as Record<string, unknown>[];
    expect(list.find((p) => p.id === made.id)).not.toHaveProperty("version");
  });

  it("Boni's templates: blocks over Boni's own records that compute, changed and restored like any page", async () => {
    const t = await token("ana");
    const pages = (await call(t, "GET", "/api/pages")).body.pages as {
      id: string;
      title: string;
      template?: (typeof PAGE_TEMPLATES)[number];
    }[];
    for (const name of PAGE_TEMPLATES) {
      const made = templatePage(name);
      const expected = resolveTemplateLinks(made.spec, pages);
      const id = pages.find((p) => p.title === made.title)?.id ?? "";
      const page = (await call(t, "GET", `/api/pages/${id}`)).body.page as {
        icon: string;
        spec: PageSpec;
      };
      expect(page.icon).toBe(made.icon);
      expect(page.spec).toEqual(expected);
      // Every number and chart computes from Boni's collections (none comes back with problems).
      const blocks = page.spec.blocks.filter((b) =>
        (DATA_BLOCKS as readonly string[]).includes(b.type),
      );
      expect(blocks.length).toBeGreaterThan(3);
      const out = (await call(t, "POST", "/api/data/blocks", { blocks })).body.results as Record<
        string,
        { problems?: unknown }
      >;
      for (const b of blocks) expect(out[b.id]?.problems, `${name} ${b.id}`).toBeUndefined();
      // The database block lists one of them.
      const db = page.spec.blocks.find((b) => b.type === "database") as
        | { source: string }
        | undefined;
      if (db) expect((await call(t, "GET", `/api/data/types/${db.source}/rows`)).status).toBe(200);
      // Changed like any page; restored by putting Boni's version back.
      const mine = { ...page.spec, blocks: page.spec.blocks.slice(1) };
      expect((await call(t, "PUT", `/api/pages/${id}`, { spec: mine })).status).toBe(200);
      expect(templateChanges(name, mine).length).toBeGreaterThan(0);
      await call(t, "PUT", `/api/pages/${id}`, { spec: expected });
      const back = (await call(t, "GET", `/api/pages/${id}`)).body.page as { spec: PageSpec };
      expect(templateChanges(name, back.spec, pages)).toEqual([]);
    }
    // Removed, a template is not made again.
    const uso = pages.find((p) => p.title === "Uso de la IA")?.id ?? "";
    await call(t, "DELETE", `/api/pages/${uso}`);
    const now = (await call(t, "GET", "/api/pages")).body.pages as { title: string }[];
    expect(now.some((p) => p.title === "Uso de la IA")).toBe(false);
  });

  it("a page stored with a retired block keeps the rest (design audit, 2026-10-25)", async () => {
    const t = await token("ana");
    const made = (await call(t, "POST", "/api/pages", { title: "Antigua" })).body.page as {
      id: string;
    };
    host.store(2).update(
      made.id,
      {
        f_spec: {
          value: JSON.stringify({
            version: 1,
            blocks: [
              { id: "m", type: "models" },
              { id: "s", type: "number", from: "boni", source: "spend" },
              { id: "t", type: "text", text: "Lo que escribí" },
            ],
          }),
          label: label("own", "personal", [{ kind: "code", id: "pages" }]),
        },
      },
      { actor: "system" },
    );
    const page = (await call(t, "GET", `/api/pages/${made.id}`)).body.page as { spec: PageSpec };
    expect(page.spec.blocks).toEqual([{ id: "t", type: "text", text: "Lo que escribí" }]);
  });

  it("D-80 · a page a newer Boni wrote says it cannot be read, and nothing but its name is written over it (task 252)", async () => {
    const t = await token("ana");
    const id = ((await call(t, "POST", "/api/pages", { title: "De mañana" })).body.page as Page).id;
    const kept = JSON.stringify({
      version: 1,
      blocks: [
        { id: "a", type: "text", text: "Lo que escribí" },
        { id: "b", type: "de-otra-version" },
      ],
    });
    const own = label("own", "personal", [{ kind: "code", id: "pages" }]);
    const store = host.store(2);
    store.update(id, { f_spec: { value: kept, label: own } }, { actor: "system" });
    const { page } = (await call(t, "GET", `/api/pages/${id}`)).body as { page: Page };
    expect(page).toMatchObject({ unreadable: true, spec: { blocks: [] } });
    const spec = { version: 1, blocks: [{ id: "c", type: "text", text: "Encima" }] };
    // As an older app sends it, on the version it was given, and as the MCP does, on none.
    for (const base of [{ base: page.version }, {}])
      expect(await call(t, "PUT", `/api/pages/${id}`, { spec, ...base })).toEqual({
        status: 409,
        body: { error: "unreadable" },
      });
    const under = await call(t, "POST", "/api/pages", { title: "Encima de ella" });
    const above = (under.body.page as Page).id;
    await call(t, "PUT", `/api/pages/${id}`, { parent: above });
    // Its copy would be an empty page: neither it nor the one it is in is copied.
    for (const x of [id, above])
      expect(await call(t, "POST", `/api/pages/${x}/copy`)).toEqual({
        status: 409,
        body: { error: "unreadable" },
      });
    expect((await call(t, "PUT", `/api/pages/${id}`, { title: "Mañana" })).status).toBe(200);
    expect(store.get(id)?.entity.values).toMatchObject({ f_title: "Mañana", f_spec: kept });
    // The list says nothing of it, and what is read again after going forward is whole.
    const list = (await call(t, "GET", "/api/pages")).body.pages as object[];
    expect(list.some((p) => "unreadable" in p)).toBe(false);
  });
});
