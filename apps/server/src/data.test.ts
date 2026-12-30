import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import { cpu, TIMED, timeouts, under } from "@boni/pace";
import { BODY, openUserStore } from "@boni/store";
import { SYS, textMark } from "@boni/views";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { made as madeAutomation, ok } from "./automations/run.test-util.ts";
import { COLUMN_TYPES, listTypes } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { mcpAnswer } from "./mcp.ts";
import { seed } from "./seed.test-util.ts";
import { SYS_DATA, SYS_RUNS } from "./systemCollections.ts";

const PASSWORD = "una contraseña larga de ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let base = "";

const L = label("user", "personal", [{ kind: "user-edit", id: "test" }]);
/** A calendar of tasks as Boni Calendar defines one (invented): a title, a day, its box «Hecha». */
const AGENDA = {
  id: "agenda",
  name: "Agenda",
  folder: "agenda/",
  account: "Agenda",
  color: "#60a5fa",
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "completed", name: "Hecha", type: "checkbox" },
  ],
  mapping: { title: "title", when: { kind: "split", date: "date" }, task: { column: "completed" } },
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-data-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
  });
  http = serve(app, "tailnet");
  // On a busy machine the work between two requests can last past Node's 5 s of keep-alive, and the server closes the
  // connection as fetch sends on it (ECONNRESET, task 116). Its idle limit is not what these tests are about.
  http.keepAliveTimeout = 120_000;
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  // A collection of the user's: books with a status.
  const store = host.store(1);
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_libro",
        key: "libro",
        name: "Libros",
        titleField: "f_titulo",
        sensitivity: "personal",
        schemaVersion: 1,
        label: L,
        fields: [
          { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: L },
          {
            id: "f_estado",
            key: "estado",
            name: "Estado",
            type: "select",
            label: L,
            options: [
              { id: "o_leyendo", name: "Leyendo", label: L },
              { id: "o_leido", name: "Leído", label: L },
            ],
          },
          { id: "f_paginas", key: "paginas", name: "Páginas", type: "number", label: L },
        ],
      },
    },
    { actor: "user" },
  );
}, 120_000);

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function token(device = "portatil-ejemplo") {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ana", password: PASSWORD, device }),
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

describe("the export", () => {
  it("is named by the owner's day just past midnight, not UTC's", async () => {
    const t = await token();
    const named: (string | null)[] = [];
    // Madrid: 0:05 in winter, in summer, and of the days the clocks change.
    for (const now of [
      "2026-12-31T23:05:00Z",
      "2026-07-14T22:05:00Z",
      "2026-03-28T23:05:00Z",
      "2026-10-24T22:05:00Z",
    ]) {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(now) });
      try {
        const r = await fetch(`${base}/api/export`, { headers: { authorization: `Bearer ${t}` } });
        await r.arrayBuffer();
        named.push(r.headers.get("content-disposition"));
      } finally {
        vi.useRealTimers();
      }
    }
    expect(named).toEqual(
      ["2027-01-01", "2026-07-15", "2026-03-29", "2026-10-25"].map(
        (day) => `attachment; filename="boni-${day}.zip"`,
      ),
    );
  });
});

describe("collections as databases (plan PR 19)", () => {
  it("lists the user's types and rows; a view adds, edits, deletes and restores rows", async () => {
    const t = await token();
    const types = (await call(t, "GET", "/api/data/types")).body.types as {
      id: string;
      fields: { id: string; type: string }[];
    }[];
    const libros = types.find((x) => x.id === "t_libro");
    expect(libros?.fields.map((f) => f.type)).toEqual(["text", "select", "number"]);
    // Boni's own types are not data to edit.
    expect(types.some((x) => x.id === "page" || x.id === "extension")).toBe(false);

    const made = (
      await call(t, "POST", "/api/data/types/t_libro/rows", {
        values: { f_titulo: "Rayuela", f_estado: "o_leyendo" },
      })
    ).body.row as { id: string };
    const edited = await call(t, "PUT", `/api/data/rows/${made.id}`, {
      values: { f_estado: "o_leido", f_paginas: 600 },
    });
    expect(edited.body.row).toMatchObject({
      values: { f_titulo: "Rayuela", f_estado: "o_leido", f_paginas: 600 },
    });
    // A value the field does not take, or a field the type does not have, changes nothing.
    expect(
      (await call(t, "PUT", `/api/data/rows/${made.id}`, { values: { f_paginas: "mil" } })).status,
    ).toBe(400);
    expect((await call(t, "PUT", `/api/data/rows/${made.id}`, { values: { f_x: 1 } })).status).toBe(
      400,
    );
    // Opened as a page: its body is read and written as text.
    await call(t, "PUT", `/api/data/rows/${made.id}`, { body: "Notas de **lectura**." });
    expect(
      ((await call(t, "GET", `/api/data/rows/${made.id}`)).body.row as { body: string }).body,
    ).toBe("Notas de **lectura**.");
    const rows = (await call(t, "GET", "/api/data/types/t_libro/rows")).body.rows as {
      id: string;
    }[];
    expect(rows.map((r) => r.id)).toEqual([made.id]);
    expect((await call(t, "DELETE", `/api/data/rows/${made.id}`)).status).toBe(200);
    expect(
      ((await call(t, "GET", "/api/data/types/t_libro/rows")).body.rows as unknown[]).length,
    ).toBe(0);
    expect((await call(t, "POST", `/api/data/rows/${made.id}/restore`)).status).toBe(200);
    expect(
      ((await call(t, "GET", "/api/data/types/t_libro/rows")).body.rows as unknown[]).length,
    ).toBe(1);
    // A record without a title is listed and found by its id all the same (nothing is found by a path, D-17).
    const noTitle = host.store(1).create("t_libro", {}, { actor: "import" });
    const listed = (await call(t, "GET", "/api/data/types/t_libro/rows")).body.rows as {
      id: string;
      values: Record<string, unknown>;
    }[];
    expect(listed.find((r) => r.id === noTitle.entity.id)?.values.f_titulo).toBeUndefined();
    // Opened by its id, it says its collection (Boni Calendar's "Abrir en Boni"; notes have no paths).
    const at = await call(t, "GET", `/api/data/rows/${noTitle.entity.id}`);
    expect(at.body.row).toMatchObject({ id: noTitle.entity.id, type: "t_libro" });
    // Only a personal device sees or changes the data.
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-ejemplo'").run();
    const tv = await token("tele-ejemplo");
    db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-ejemplo'").run();
    expect((await call(tv, "GET", "/api/data/types")).status).toBe(403);
  });

  it("problem 387 · a row brought back from the trash is where it was among the rest, and so are two", async () => {
    const t = await token();
    const at = "/api/data/types/t_libro/rows";
    const ids = async () =>
      ((await call(t, "GET", at)).body.rows as { id: string }[]).map((r) => r.id);
    const mine: string[] = [];
    const start = Date.now();
    for (const [i, f_titulo] of ["Orden A", "Orden B", "Orden C", "Orden D"].entries()) {
      vi.spyOn(Date, "now").mockReturnValue(start + i);
      const made = await call(t, "POST", at, { values: { f_titulo } });
      vi.restoreAllMocks();
      mine.push((made.body.row as { id: string }).id);
    }
    const was = await ids();
    expect(was.slice(0, 4)).toEqual([...mine].reverse());
    const two = mine.slice(1, 3);
    for (const id of two) await call(t, "DELETE", `/api/data/rows/${id}`);
    expect((await ids()).slice(0, 2)).toEqual([mine[3], mine[0]]);
    for (const id of two) await call(t, "POST", `/api/data/rows/${id}/restore`);
    expect(await ids()).toEqual(was);
    for (const id of mine) await call(t, "DELETE", `/api/data/rows/${id}`);
  });

  it("problem 390 · a row is duplicated with its values and its text, each still saying where it came from", async () => {
    const t = await token();
    const at = "/api/data/types/t_libro/rows";
    const store = host.store(1);
    const mail = label("external", "personal", [{ kind: "mail", id: "m1" }], true);
    const from = store.create(
      "t_libro",
      {
        f_titulo: { value: "Rayuela", label: L },
        f_paginas: { value: 600, label: mail },
        [BODY]: { value: "Notas", label: mail },
      },
      { actor: "import" },
    ).entity.id;
    const made = await call(t, "POST", at, { copy: from, title: "Rayuela (copia)" });
    const { id, values } = made.body.row as { id: string; values: unknown };
    expect(values).toEqual({ f_titulo: "Rayuela (copia)", f_paginas: 600 });
    const copy = store.get(id);
    expect(copy?.entity.body).toBe("Notas");
    expect(copy?.labels.f_paginas?.thirdParty).toBe(true);
    expect(copy?.labels[BODY]?.thirdParty).toBe(true);
    // What it points to that is in the trash is left out: the duplicate is made all the same.
    const saga = (
      await call(t, "POST", "/api/data/types/t_libro/fields", {
        name: "Saga",
        type: "relation",
        target: "t_libro",
        many: true,
      })
    ).body.id as string;
    const other = (await call(t, "POST", at, { values: { f_titulo: "Libro ejemplo" } })).body
      .row as { id: string };
    const set = await call(t, "PUT", `/api/data/rows/${from}`, {
      values: { [saga]: [id, other.id] },
    });
    expect(set.status).toBe(200);
    await call(t, "DELETE", `/api/data/rows/${other.id}`);
    const again = await call(t, "POST", at, { copy: from });
    expect(again.status).toBe(200);
    const twin = again.body.row as { id: string; values: Record<string, unknown> };
    expect(twin.values[saga]).toEqual([id]);
    await call(t, "DELETE", `/api/data/rows/${twin.id}`);
    await call(t, "DELETE", `/api/data/types/t_libro/fields/${saga}`);
    // One in the trash, or of another collection, is not there to copy.
    await call(t, "DELETE", `/api/data/rows/${from}`);
    expect((await call(t, "POST", at, { copy: from })).status).toBe(404);
    await call(t, "DELETE", `/api/data/rows/${id}`);
  });

  it("D-100: a duplicated column is kept from whoever the one it copies was", async () => {
    const t = await token();
    const store = host.store(1);
    const about = { actor: "mcp:lector", type: "t_libro", field: "f_paginas" };
    const part = store.access.setPart({ ...about, level: "none" }, "user:portatil");
    const at = "/api/data/types/t_libro/fields";
    const id = (await call(t, "POST", at, { copy: "f_paginas", name: "Otra" })).body.id as string;
    expect(store.access.limits(["mcp:lector"], "t_libro")?.field(id)).toBe("none");
    for (const p of store.access.parts()) store.access.removePart(p.id);
    expect(part).toBeTruthy();
    await call(t, "DELETE", `${at}/${id}`);
  });

  it("how a collection's rows open: properties folded or not, some hidden one by one, for the account", async () => {
    const t = await token();
    const ui = async () =>
      (
        (await call(t, "GET", "/api/data/types")).body.types as {
          id: string;
          rowUi: { open: boolean; hidden: string[]; views?: unknown[] };
        }[]
      ).find((x) => x.id === "t_libro")?.rowUi;
    expect(await ui()).toEqual({
      open: true,
      hidden: [],
      related: false,
      folded: [],
      widths: {},
      views: [],
    });
    const r = await call(t, "PUT", "/api/data/types/t_libro/row-ui", {
      open: true,
      hidden: ["f_paginas"],
    });
    expect(r.body).toEqual({
      open: true,
      hidden: ["f_paginas"],
      related: false,
      folded: [],
      widths: {},
      views: [],
    });
    // Another device of the account sees the same.
    const other = await token("otro-equipo");
    const theirs = (await call(other, "GET", "/api/data/types")).body.types as {
      id: string;
      rowUi: unknown;
    }[];
    expect(theirs.find((x) => x.id === "t_libro")?.rowUi).toEqual({
      open: true,
      hidden: ["f_paginas"],
      related: false,
      folded: [],
      widths: {},
      views: [],
    });
    expect(
      (await call(t, "PUT", "/api/data/types/t_libro/row-ui", { hidden: ["f_nada"] })).status,
    ).toBe(400);
    expect((await call(t, "PUT", "/api/data/types/t_nada/row-ui", { open: true })).status).toBe(
      404,
    );
    // Its table's columns as wide as the user left them (decided 2026-10-30); a width out of reason is refused.
    expect(
      (
        await call(t, "PUT", "/api/data/types/t_libro/row-ui", {
          widths: { f_paginas: 96, "_sys.created": 180 },
        })
      ).body.widths,
    ).toEqual({ f_paginas: 96, "_sys.created": 180 });
    for (const widths of [{ f_paginas: 12 }, { f_paginas: 4000 }, { "<b>": 100 }, [100], "ancho"])
      expect((await call(t, "PUT", "/api/data/types/t_libro/row-ui", { widths })).status).toBe(400);
    // Boni's own tables keep their widths too, and nothing else (their rows neither open nor fold).
    const own = await call(t, "PUT", `/api/data/types/${SYS_RUNS}/row-ui`, {
      widths: { f_status: 120 },
    });
    expect(own.body.widths).toEqual({ f_status: 120 });
    expect(
      (await call(t, "PUT", `/api/data/types/${SYS_RUNS}/row-ui`, { open: true })).status,
    ).toBe(400);
    expect(
      (
        (await call(t, "GET", "/api/data/types")).body.types as {
          id: string;
          rowUi: { widths: Record<string, number> };
        }[]
      ).find((x) => x.id === SYS_RUNS)?.rowUi.widths,
    ).toEqual({ f_status: 120 });
    // Its views as tabs (task 69): kept whole, the same on every device; one that is not a view refuses them all. A
    // table's calculations, pinned column and wrapped columns (task 76) are kept with it.
    const views = [
      {
        id: "v_inicio",
        name: "Tabla",
        layout: "table",
        hide: ["f_paginas"],
        calc: { f_paginas: "sum", f_titulo: "count" },
        pin: "f_estado",
        wrap: ["f_titulo"],
      },
      {
        id: "v_m2k9ab12",
        name: "Por estado",
        layout: "board",
        group: "f_estado",
        sort: { field: "f_titulo", desc: true },
        filter: [
          { field: "f_estado", op: "is", value: "o_leido" },
          { field: "f_titulo", op: "contains" },
        ],
      },
    ];
    expect((await call(t, "PUT", "/api/data/types/t_libro/row-ui", { views })).body.views).toEqual(
      views,
    );
    expect(
      (
        (await call(other, "GET", "/api/data/types")).body.types as {
          id: string;
          rowUi: { views: unknown };
        }[]
      ).find((x) => x.id === "t_libro")?.rowUi.views,
    ).toEqual(views);
    for (const bad of [
      [{ id: "v_x", name: "Mapa", layout: "mapa" }],
      [{ id: "x", name: "Tabla", layout: "table" }],
      [{ id: "v_x", name: "  ", layout: "table" }],
      [{ id: "v_x", name: "Tabla", layout: "table", html: "<b>hola</b>" }],
      [{ id: "v_x", name: "Tabla", layout: "table", calc: { f_paginas: "eval" } }],
      [{ id: "v_x", name: "Tabla", layout: "table", wrap: "f_titulo" }],
      [{ id: "v_x", name: "Tabla", layout: "table", filter: [{ field: "f_estado", op: "drop" }] }],
      [views[0], views[0]],
      Array.from({ length: 21 }, (_, i) => ({ id: `v_${i}`, name: `Vista ${i}`, layout: "table" })),
      "tabla",
    ])
      expect((await call(t, "PUT", "/api/data/types/t_libro/row-ui", { views: bad })).status).toBe(
        400,
      );
    expect((await ui())?.views).toEqual(views);
    // «Mis datos» and Boni's own tables keep their views too.
    const mine = await call(t, "PUT", `/api/data/types/${SYS_DATA}/row-ui`, {
      views: [{ id: "v_dg", name: "Diagrama", layout: "diagram" }],
    });
    expect(mine.status).toBe(200);
    expect(
      (
        (await call(t, "GET", "/api/data/types")).body.types as {
          id: string;
          rowUi: { views: { name: string }[] };
        }[]
      )
        .find((x) => x.id === SYS_DATA)
        ?.rowUi.views.map((v) => v.name),
    ).toEqual(["Diagrama"]);
    await call(t, "PUT", "/api/data/types/t_libro/row-ui", { views: [] });
    await call(t, "PUT", "/api/data/types/t_libro/row-ui", { open: false, widths: {} });
    expect(await ui()).toEqual({
      open: false,
      hidden: ["f_paginas"],
      related: false,
      folded: [],
      widths: {},
      views: [],
    });
  });

  it("gives a zone's attachments only as a download, and keeps the zone's AI level locked", async () => {
    const t = await token();
    const store = host.store(1);
    const sha = store.putFile(new TextEncoder().encode("<svg onload=alert(1)/>"), "image/svg+xml");
    store.setZone("t_libro", "private", "import");
    const r = await fetch(`${base}/api/data/files/${sha}`, {
      headers: { authorization: `Bearer ${t}` },
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe("attachment");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(await r.text()).toBe("<svg onload=alert(1)/>");
    expect((await call(t, "GET", `/api/data/files/${"0".repeat(64)}`)).status).toBe(404);
    expect((await fetch(`${base}/api/data/files/${sha}`)).status).toBe(401);
    const types = (await call(t, "GET", "/api/data/types")).body.types as {
      zone?: string;
      level?: string;
    }[];
    expect(types[0]).toMatchObject({ zone: "private", level: "private" });
    // Its protection, from the collection: locked until unlocked.
    const protect = (body: unknown) => call(t, "PUT", "/api/data/types/t_libro/protection", body);
    expect((await protect({ level: "visible" })).status).toBe(409);
    expect((await protect({ level: "nada" })).status).toBe(400);
    expect((await protect({ level: "opaque", unlock: true })).body).toEqual({
      id: "t_libro",
      level: "opaque",
    });
    expect(
      (await call(t, "PUT", "/api/data/types/t_nada/protection", { level: "opaque" })).status,
    ).toBe(404);
  });

  it("a part of a collection with its own level: rules added, changed, listed and removed", async () => {
    const t = await token();
    const store = host.store(1);
    store.setAiAccess("t_libro", "opaque", "portatil", { unlock: true });
    const rule = {
      filter: [{ field: "f_estado", op: "is", value: "o_leido" }],
      level: "restricted",
    };
    const made = await call(t, "POST", "/api/data/types/t_libro/rules", rule);
    expect(made.status).toBe(200);
    const id = made.body.id as string;
    const listed = (await call(t, "GET", "/api/data/types")).body.types as {
      id: string;
      rules: { id: string; level: string }[];
    }[];
    expect(listed.find((x) => x.id === "t_libro")?.rules).toEqual([
      { id, filter: rule.filter, level: "restricted" },
    ]);
    // Only the collection's own fields, Notion's operators.
    const bad = (body: unknown) => call(t, "POST", "/api/data/types/t_libro/rules", body);
    expect((await bad({ ...rule, filter: [{ field: "f_nada", op: "is" }] })).status).toBe(400);
    expect((await bad({ ...rule, filter: [{ field: "f_estado", op: "drop" }] })).status).toBe(400);
    expect((await bad({ ...rule, filter: [] })).status).toBe(400);
    // A protection rule stays a plain rule: no advanced filter (D-58).
    expect((await bad({ ...rule, filter: [{ join: "or", rules: [rule.filter[0]] }] })).status).toBe(
      400,
    );
    expect((await bad({ ...rule, level: "nada" })).status).toBe(400);
    // Private: locked like a collection.
    expect(
      (await call(t, "PUT", `/api/data/rules/${id}`, { ...rule, level: "private" })).status,
    ).toBe(200);
    expect((await call(t, "DELETE", `/api/data/rules/${id}`)).status).toBe(409);
    expect((await call(t, "DELETE", `/api/data/rules/${id}`, { unlock: true })).status).toBe(200);
    expect(store.aiRules()).toEqual([]);
    expect((await call(t, "PUT", "/api/data/rules/r_nada", rule)).status).toBe(404);
  });

  it("D-100: a rule whose column changed says that it holds for every record, and only its level changes until its filter is set again", async () => {
    const t = await token();
    const at = "/api/data/types/t_libro";
    const was = host.store(1).aiAccess().t_libro ?? "visible";
    host.store(1).setAiAccess("t_libro", "visible", "portatil", { unlock: true });
    const made = await call(t, "POST", `${at}/fields`, { name: "Tema", type: "text" });
    const field = made.body.id as string;
    const filter = [{ field, op: "is", value: "Casa" }];
    const id = (await call(t, "POST", `${at}/rules`, { filter, level: "restricted" })).body.id;
    const rule = async () => {
      const { types } = (await call(t, "GET", "/api/data/types")).body as {
        types: { id: string; rules: { id: string; level: string; holds?: string }[] }[];
      };
      return types.find((x) => x.id === "t_libro")?.rules.find((r) => r.id === id);
    };
    expect(await rule()).toEqual({ id, filter, level: "restricted" });
    await call(t, "PUT", `${at}/fields/${field}`, { type: "number" });
    expect(await rule()).toEqual({ id, filter, level: "restricted", holds: "all" });
    // Gone, its filter names no column: it can be made more closed as it is, and not given another like it.
    expect((await call(t, "DELETE", `${at}/fields/${field}`)).status).toBe(200);
    const put = (body: unknown) => call(t, "PUT", `/api/data/rules/${id}`, body);
    expect((await put({ filter, level: "opaque" })).status).toBe(200);
    expect(await rule()).toEqual({ id, filter, level: "opaque", holds: "all" });
    host.store(1).applySchema({ op: "remove_field", type: "t_libro", field }, { actor: "user" });
    expect((await put({ filter, level: "restricted" })).status).toBe(200);
    expect((await put({ filter, level: "opaque" })).status).toBe(200);
    const other = [{ field, op: "is", value: "Otra" }];
    expect((await put({ filter: other, level: "opaque" })).status).toBe(400);
    const right = [{ field: "f_titulo", op: "is", value: "Casa" }];
    // Private, another condition is refused as another level is, until he unlocks it.
    expect((await put({ filter, level: "private" })).status).toBe(200);
    const locked = await put({ filter: right, level: "private" });
    expect([locked.status, locked.body.error]).toEqual([409, "locked"]);
    expect((await put({ filter: right, level: "private", unlock: true })).status).toBe(200);
    expect((await put({ filter: right, level: "opaque", unlock: true })).status).toBe(200);
    expect((await put({ filter: right, level: "opaque" })).status).toBe(200);
    expect(await rule()).toEqual({ id, filter: right, level: "opaque" });
    expect((await call(t, "DELETE", `/api/data/rules/${id}`)).status).toBe(200);
    host.store(1).setAiAccess("t_libro", was, "portatil");
  });

  it("a column that links and is empty becomes another kind, and back; with a link it is refused, saying so", async () => {
    const t = await token();
    const at = "/api/data/types/t_libro";
    const store = host.store(1);
    const saga = { name: "Saga vacía", type: "relation", target: "t_libro", many: true };
    const id = (await call(t, "POST", `${at}/fields`, saga)).body.id as string;
    const field = () => store.schema().types.t_libro?.fields.find((f) => f.id === id);
    const done = await call(t, "PUT", `${at}/fields/${id}`, { type: "text" });
    expect(done.status).toBe(200);
    expect([field()?.type, field()?.relation]).toEqual(["text", undefined]);
    const undo = { undo: done.body.undo };
    expect((await call(t, "POST", `${at}/fields/${id}/restore`, undo)).status).toBe(200);
    expect([field()?.type, field()?.relation]).toEqual([
      "relation",
      { target: "t_libro", many: true },
    ]);
    const row = (await call(t, "POST", `${at}/rows`, { values: { f_titulo: "Sola" } })).body
      .row as { id: string };
    await call(t, "PUT", `/api/data/rows/${row.id}`, { values: { [id]: [row.id] } });
    const refused = await call(t, "PUT", `${at}/fields/${id}`, { type: "text" });
    expect([refused.status, refused.body.error]).toEqual([409, "in-use"]);
    expect(field()?.type).toBe("relation");
    await call(t, "DELETE", `/api/data/rows/${row.id}`);
    await call(t, "DELETE", `${at}/fields/${id}`);
  });

  it("computes a page's numbers and charts from a collection, and says what is wrong with a block", async () => {
    const t = await token();
    for (const [titulo, estado, paginas] of [
      ["Niebla", "o_leido", 200],
      ["Ficciones", "o_leido", 180],
      ["Pedro Páramo", "o_leyendo", 120],
    ] as const)
      await call(t, "POST", "/api/data/types/t_libro/rows", {
        values: { f_titulo: titulo, f_estado: estado, f_paginas: paginas },
      });
    const base = { collection: "t_libro", period: "all", title: "Libros" };
    const r = await call(t, "POST", "/api/data/blocks", {
      blocks: [
        {
          ...base,
          id: "n",
          type: "number",
          measure: "count",
          filterField: "f_estado",
          filterValue: "o_leido",
        },
        { ...base, id: "b", type: "bars", measure: "sum", field: "f_paginas", groupBy: "f_estado" },
        // Books have no date: no time axis, no "this month"; a field that is not there; Boni's own pages.
        { ...base, id: "x", type: "graph", shape: "bar", measure: "count", groupBy: "@month" },
        { ...base, id: "y", type: "bars", measure: "count", groupBy: "f_nada" },
        { ...base, id: "z", type: "number", measure: "count", collection: "page" },
      ],
    });
    expect(r.status).toBe(200);
    const res = r.body.results as Record<
      string,
      { data?: Record<string, unknown>; problems?: unknown[] }
    >;
    // The book made by the first test (Rayuela, «Leído», deleted and restored) counts as well.
    expect(res.n?.data?.total).toBe(3);
    const series = (res.b?.data?.series ?? []) as { points: { label: string; value: number }[] }[];
    const bars = series[0]?.points;
    expect(bars?.map((p) => [p.label, p.value])).toEqual([
      ["Leído", 980],
      ["Leyendo", 120],
    ]);
    expect(res.x?.problems).toEqual([
      { block: "x", key: "groupBy", code: "not-in-data", value: "@month" },
    ]);
    expect(res.y?.problems).toEqual([
      { block: "y", key: "groupBy", code: "not-in-data", value: "f_nada" },
    ]);
    expect(res.z?.problems?.[0]).toMatchObject({ key: "collection", code: "not-in-data" });
    expect(
      (await call(t, "POST", "/api/data/blocks", { blocks: [{ id: "h", type: "heading" }] }))
        .status,
    ).toBe(400);
    expect((await call(t, "POST", "/api/data/blocks", { blocks: "todo" })).status).toBe(400);
  });
});

describe("a collection of more rows than an answer holds (task 213)", () => {
  it("comes in parts, each saying where the next goes on from, and every row is reached", async () => {
    const t = await token();
    const store = host.store(1);
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_apunte",
          key: "apunte",
          name: "Apuntes",
          titleField: "f_nombre",
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
          fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text", label: L }],
        },
      },
      { actor: "user" },
    );
    // Many share their instant, as an import's rows do: the order between them is the same in every answer.
    const ids: string[] = [];
    store.batch(() => {
      for (let i = 0; i < 2300; i++)
        ids.push(
          store.create(
            "t_apunte",
            { f_nombre: { value: `Apunte ${i}`, label: L } },
            { actor: "import" },
          ).entity.id,
        );
    });
    type Part = { rows: { id: string }[]; total: number; next: string | null };
    const part = async (after?: string | null) =>
      (
        await call(
          t,
          "GET",
          `/api/data/types/t_apunte/rows${after ? `?after=${encodeURIComponent(after)}` : ""}`,
        )
      ).body as unknown as Part;
    const first = await part();
    expect([first.rows.length, first.total]).toEqual([2000, 2300]);
    const second = await part(first.next);
    expect([second.rows.length, second.total, second.next]).toEqual([300, 2300, null]);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id))).toEqual(new Set(ids));
    // The row it goes on from is deleted meanwhile: the rest still comes whole, some of it perhaps twice.
    const last = first.rows.at(-1)?.id as string;
    store.remove(last, { actor: "user" });
    const got = new Set(first.rows.map((r) => r.id));
    let after = first.next;
    for (let i = 0; after && i < 5; i++) {
      const p = await part(after);
      for (const r of p.rows) got.add(r.id);
      after = p.next;
    }
    expect(got).toEqual(new Set(ids));
    // A collection that fits in one answer says there is no other.
    expect((await call(t, "GET", "/api/data/types/t_libro/rows")).body.next).toBeNull();
  });
});

describe("what a block counts, and Boni's own records as collections (design audit, 2026-10-25)", () => {
  it("lists the rows a number counts, and those of one bar (D-08)", async () => {
    const t = await token();
    const base = { collection: "t_libro", period: "all", title: "Libros" };
    const n = {
      ...base,
      id: "n",
      type: "number",
      measure: "count",
      filterField: "f_estado",
      filterValue: "o_leido",
    };
    const total = (
      (await call(t, "POST", "/api/data/blocks", { blocks: [n] })).body.results as Record<
        string,
        { data: { total: number } }
      >
    ).n?.data.total;
    const r = await call(t, "POST", "/api/data/blocks/rows", { block: n });
    expect(r.status).toBe(200);
    const rows = r.body.rows as { values: Record<string, unknown> }[];
    expect(rows.length).toBe(total);
    expect(r.body.total).toBe(total);
    expect(rows.every((x) => x.values.f_estado === "o_leido")).toBe(true);
    // One bar of a bar list: only its rows.
    const b = { ...base, id: "b", type: "bars", measure: "count", groupBy: "f_estado" };
    const one = await call(t, "POST", "/api/data/blocks/rows", { block: b, drill: "o_leyendo" });
    const leyendo = one.body.rows as { values: Record<string, unknown> }[];
    expect(leyendo.length).toBeGreaterThan(0);
    expect(leyendo.every((x) => x.values.f_estado === "o_leyendo")).toBe(true);
    // A block that is not valid says what is wrong; one that is not a data block is refused.
    const bad = await call(t, "POST", "/api/data/blocks/rows", {
      block: { ...n, filterField: "f_nada" },
    });
    expect(bad.body.problems).toBeTruthy();
    expect(
      (await call(t, "POST", "/api/data/blocks/rows", { block: { id: "h", type: "heading" } }))
        .status,
    ).toBe(400);
  });

  it("shows calls to models and Boni's activity as read-only collections no model sees (D-04)", async () => {
    const t = await token();
    const store = host.store(1);
    const at = Date.now();
    store.journal.startRun({
      id: "r_ejemplo",
      turn: null,
      origin: "other",
      device: "portatil-ejemplo",
      started: at - 5000,
    });
    store.journal.finishRun("r_ejemplo", "done", null, at);
    for (const [role, cost] of [
      ["reader", 0.2],
      ["planner", 1],
      ["eval-reader", null],
    ] as const)
      store.journal.modelCall({
        run: "r_ejemplo",
        role,
        provider: "openrouter",
        model: "ejemplo/modelo-de-prueba",
        promptHash: "h",
        request: {},
        response: {},
        usage: { input: 100, output: 20, ...(cost === null ? {} : { cost }) },
        at,
      });
    const types = (await call(t, "GET", "/api/data/types")).body.types as {
      id: string;
      system?: boolean;
      level: string;
      count: number;
      fields: { id: string; options?: { id: string; name: string }[] }[];
    }[];
    const calls = types.find((x) => x.id === "t_sys_llamadas");
    const activity = types.find((x) => x.id === "t_sys_actividad");
    const runs = types.find((x) => x.id === "t_sys_runs");
    expect(calls).toMatchObject({ system: true, level: "private", count: 3 });
    expect(runs).toMatchObject({ system: true, level: "private", count: 1 });
    expect(calls?.fields.find((f) => f.id === "f_uso")?.options?.map((o) => o.name)).toEqual([
      "Agente",
      "Evaluación",
      "Lector",
    ]);
    // The books written in the tests above are Boni's activity: «Tú · <device>» changed «Libros».
    expect(activity?.system).toBe(true);
    const acts = (await call(t, "GET", "/api/data/types/t_sys_actividad/rows")).body.rows as {
      values: Record<string, unknown>;
    }[];
    expect(acts.some((a) => a.values.f_titulo === "Tú · portatil-ejemplo · cambió Libros")).toBe(
      true,
    );
    const executions = (await call(t, "GET", "/api/data/types/t_sys_runs/rows")).body.rows as {
      values: Record<string, unknown>;
    }[];
    expect(executions).toHaveLength(1);
    expect(executions[0]?.values).toMatchObject({
      f_segundos: 5,
      f_cambios: 0,
      f_coste: { amount: 1.08, currency: "EUR" },
    });
    // Every state is there from the start, so a run's is never said by its id (problem 299).
    expect(runs?.fields.find((f) => f.id === "f_estado")?.options?.map((o) => o.name)).toEqual([
      "Deshecha",
      "En marcha",
      "Esperando",
      "Falló",
      "Hecha",
      "Parada",
      "Propuesta",
    ]);
    // Counted with the same blocks as any collection, in euros at the account's rate.
    const spent = await call(t, "POST", "/api/data/blocks", {
      blocks: [
        {
          id: "g",
          type: "number",
          title: "Gasto",
          collection: "t_sys_llamadas",
          measure: "sum",
          field: "f_coste",
          period: "month",
        },
      ],
    });
    const g = (spent.body.results as Record<string, { data: { total: number } }>).g;
    expect(g?.data.total).toBeCloseTo(1.2 * 0.9, 2);
    // Read only: no row added, edited or deleted.
    expect(
      (await call(t, "POST", "/api/data/types/t_sys_llamadas/rows", { values: {} })).status,
    ).toBe(404);
    const row = (
      (await call(t, "GET", "/api/data/types/t_sys_llamadas/rows")).body.rows as { id: string }[]
    )[0];
    expect(
      (await call(t, "PUT", `/api/data/rows/${row?.id}`, { values: { f_tokens: 1 } })).status,
    ).toBe(404);
    expect((await call(t, "DELETE", `/api/data/rows/${row?.id}`)).status).toBe(404);
    expect(
      (await call(t, "PUT", "/api/data/types/t_sys_llamadas/protection", { level: "visible" }))
        .status,
    ).toBe(404);
    // Not in the store: the agent's view and the MCP never see them.
    expect(store.schema().types.t_sys_llamadas).toBeUndefined();
    const mcp = (await mcpAnswer(
      store,
      "portatil-ejemplo",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "collections", arguments: {} },
      },
      Date.now,
    )) as { result: { content: { text: string }[] } };
    expect(mcp.result.content[0]?.text).not.toContain("t_sys_");
    expect(mcp.result.content[0]?.text).not.toContain("Llamadas a modelos");
  });
});

describe("collections as classes (docs/clases.md; D-11)", () => {
  it("a mother's table has her daughters' rows, each with its own collection; the types say their mother", async () => {
    const store = host.store(1);
    const meta = { actor: "user" as const };
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: "t_lectura",
          key: "lectura",
          name: "Lecturas",
          parent: "t_libro",
          titleField: "f_titulo",
          sensitivity: "personal",
          schemaVersion: 1,
          label: L,
          fields: [{ id: "f_pagina", key: "pagina", name: "Página", type: "number", label: L }],
        },
      },
      meta,
    );
    const daughter = store.create(
      "t_lectura",
      { f_titulo: { value: "Un ensayo inventado", label: L }, f_pagina: { value: 12, label: L } },
      meta,
    ).entity.id;
    const t = await token();
    const types = (await call(t, "GET", "/api/data/types")).body as {
      types: { id: string; parent?: string; count: number }[];
    };
    const libro = types.types.find((x) => x.id === "t_libro");
    expect(types.types.find((x) => x.id === "t_lectura")).toMatchObject({ parent: "t_libro" });
    const rows = (await call(t, "GET", "/api/data/types/t_libro/rows")).body as {
      rows: { id: string; type?: string; values: Record<string, unknown> }[];
    };
    expect(rows.rows.find((r) => r.id === daughter)).toMatchObject({
      type: "t_lectura",
      values: { f_titulo: "Un ensayo inventado", f_pagina: 12 },
    });
    expect(libro?.count).toBe(rows.rows.length);
    expect(rows.rows.filter((r) => r.type === undefined).length).toBe(rows.rows.length - 1);
  });
});

describe("the tree (docs/clases.md §2.7; D-13)", () => {
  it("collections are made, moved and taken out of the tree; a record moves keeping its id; notes show by the eye", async () => {
    const t = await token();
    const made = await call(t, "POST", "/api/data/types", { name: "Ideas" });
    expect(made.status).toBe(200);
    const ideas = made.body.id as string;
    expect((await call(t, "POST", "/api/data/types", { name: "ideas" })).status).toBe(409);
    const inside = await call(t, "POST", "/api/data/types", { name: "Sueltas", parent: ideas });
    const sueltas = inside.body.id as string;
    const store = host.store(1);
    expect(store.schema().types[sueltas]?.parent).toBe(ideas);
    // A folder of notes (no properties of its own) shows its notes; a note that is only headings does not count.
    const meta = { actor: "user" as const };
    const note = store.create(
      sueltas,
      { f_titulo: { value: "Una idea", label: L }, $body: { value: "Algo que pensar.", label: L } },
      meta,
    ).entity.id;
    store.create(
      sueltas,
      {
        f_titulo: { value: "Plantilla", label: L },
        $body: { value: "# Notas\n\n## Más\n", label: L },
      },
      meta,
    );
    const tree = (await call(t, "GET", "/api/data/tree")).body as {
      collections: { id: string; parent?: string; notes: boolean; count: number }[];
      notes: { id: string }[];
    };
    expect(tree.collections.find((c) => c.id === sueltas)).toMatchObject({
      parent: ideas,
      notes: true,
    });
    expect(tree.collections.find((c) => c.id === ideas)?.count).toBe(2);
    expect(tree.notes.map((n) => n.id)).toEqual([note]);
    expect((await call(t, "PUT", `/api/data/types/${sueltas}/tree`, { notes: false })).status).toBe(
      200,
    );
    expect(((await call(t, "GET", "/api/data/tree")).body.notes as unknown[]).length).toBe(0);
    // «Todas las páginas» lists a collection's notes whatever its eye says.
    const all = (await call(t, "GET", `/api/data/tree?type=${sueltas}`)).body.notes as {
      id: string;
    }[];
    expect(all.map((n) => n.id)).toEqual([note]);
    // A record moved to another collection keeps its id; a collection moved to the root.
    expect((await call(t, "PUT", `/api/data/rows/${note}/type`, { type: ideas })).status).toBe(200);
    expect(store.get(note)?.entity.type).toBe(ideas);
    expect(
      (await call(t, "PUT", `/api/data/types/${sueltas}/parent`, { parent: null })).status,
    ).toBe(200);
    expect(store.schema().types[sueltas]?.parent).toBeUndefined();
    // Out of the tree only when nothing is left in it.
    expect((await call(t, "DELETE", `/api/data/types/${ideas}`)).status).toBe(409);
    expect((await call(t, "DELETE", `/api/data/types/${sueltas}`)).status).toBe(409);
    const empty = (await call(t, "POST", "/api/data/types", { name: "Vacía" })).body.id as string;
    expect((await call(t, "DELETE", `/api/data/types/${empty}`)).status).toBe(200);
    const types = (await call(t, "GET", "/api/data/types")).body.types as { id: string }[];
    expect(types.some((x) => x.id === empty)).toBe(false);
  });

  it("a collection is renamed from the sidebar (task 42): its id and key stay, a name is used once", async () => {
    const t = await token();
    const id = (await call(t, "POST", "/api/data/types", { name: "Recetas" })).body.id as string;
    expect(id).toBeTruthy();
    expect((await call(t, "POST", "/api/data/types", { name: "Películas" })).status).toBe(200);
    const store = host.store(1);
    const key = store.schema().types[id]?.key;
    const rename = (name: unknown) => call(t, "PUT", `/api/data/types/${id}/name`, { name });
    expect((await rename("  Recetas de casa ")).status).toBe(200);
    expect(store.schema().types[id]).toMatchObject({ name: "Recetas de casa", key });
    const tree = (await call(t, "GET", "/api/data/tree")).body as {
      collections: { id: string; name: string }[];
    };
    expect(tree.collections.find((c) => c.id === id)?.name).toBe("Recetas de casa");
    expect((await rename("películas")).status).toBe(409);
    expect((await rename(" ")).status).toBe(400);
    expect((await rename("Recetas de casa")).status).toBe(200);
    expect((await call(t, "PUT", "/api/data/types/t_nada/name", { name: "X" })).status).toBe(404);
    expect(store.schema().types[id]?.name).toBe("Recetas de casa");
  });

  it("Inicio's «Hoy» on the phone: today in the calendars, by the device's timezone; a task's box by its calendar; one left undone, put on today, taken back and ticked", async () => {
    const t = await token();
    // Invented notes: one thing today (a task, not done) and one tomorrow, in a calendar of tasks.
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    seed(host.store(1), [{ key: "agenda", name: "Agenda", folder: "agenda/", calendar: AGENDA }], {
      "agenda/a.md": `---\ntitle: "Llamar al fontanero"\ndate: "${day(0)}"\ncompleted: false\n---\n`,
      "agenda/b.md": `---\ntitle: "Tutoría"\ndate: "${day(1)}"\ncompleted: false\n---\n`,
      "agenda/c.md": `---\ntitle: "Pagar el recibo"\ndate: "${day(-2)}"\ncompleted: false\n---\n`,
    });
    const types = (await call(t, "GET", "/api/data/types")).body.types as {
      id: string;
      done?: string;
      fields: { id: string; name: string }[];
    }[];
    const agenda = types.find((x) => x.id === "t_agenda");
    // The box the calendar marks tasks done with; a collection that keeps no tasks has none.
    expect(agenda?.fields.find((f) => f.id === agenda.done)?.name).toBe("Hecha");
    expect(types.find((x) => x.id === "t_libro")?.done).toBeUndefined();
    const r = await call(t, "GET", "/api/data/today?tz=UTC");
    expect(r.body.day).toBe(day(0));
    expect(r.body.items).toMatchObject([
      {
        title: "Llamar al fontanero",
        type: "t_agenda",
        task: true,
        done: false,
        doneField: agenda?.done,
      },
    ]);
    expect((await call(t, "GET", "/api/data/today?tz=Marte%2FOlimpo")).status).toBe(400);
    // The one of the day before yesterday, left undone (task 323): put on today, taken back and ticked.
    const read = async () => (await call(t, "GET", "/api/data/today?tz=UTC")).body;
    const send = (body: unknown, as = t) => call(as, "POST", "/api/data/today?tz=UTC", body);
    const [x] = (r.body.left as { items: { id: string; day: string }[] }).items as [
      { id: string; day: string },
    ];
    expect(x).toMatchObject({ title: "Pagar el recibo", day: day(-2), time: null });
    const ask = { id: x.id, day: x.day, time: null };
    expect((await send({ ...ask, to: "today" }, "")).status).toBe(401);
    expect((await send({ ...ask, to: "nunca" })).status).toBe(400);
    const moved = await send({ ...ask, to: "today" });
    expect(moved.status).toBe(200);
    expect(await read()).toMatchObject({ items: [{}, { id: x.id }], left: { total: 0 } });
    expect((await send({ ...ask, to: "done" })).status).toBe(409);
    const back = await call(t, "POST", "/api/data/audit/undo", { seqs: moved.body.undo });
    expect(back.status).toBe(200);
    expect(await read()).toMatchObject({ items: [{}], left: { total: 1 } });
    expect((await send({ ...ask, to: "done" })).status).toBe(200);
    expect(await read()).toMatchObject({ items: [{}], left: { total: 0 } });
  });
});

describe("a collection's columns, as Notion's properties (task 40)", () => {
  it("a list is made with no values, or an empty column becomes one, and its first value makes it (task 213, 49)", async () => {
    const t = await token();
    const type = (await call(t, "POST", "/api/data/types", { name: "Proyectos inventados" })).body
      .id as string;
    const at = `/api/data/types/${type}/fields`;
    const optionsOf = async (id: string) =>
      (
        (await call(t, "GET", "/api/data/types")).body.types as {
          id: string;
          fields: { id: string; type: string; options?: { id: string; name: string }[] }[];
        }[]
      )
        .find((x) => x.id === type)
        ?.fields.find((f) => f.id === id)?.options;
    for (const kind of ["select", "multiselect"]) {
      const made = await call(t, "POST", at, { name: `Prioridad ${kind}`, type: kind });
      expect(made.status).toBe(200);
      expect(await optionsOf(made.body.id as string)).toEqual([]);
      const text = await call(t, "POST", at, { name: `Fase ${kind}`, type: "text" });
      const fase = text.body.id as string;
      expect((await call(t, "PUT", `${at}/${fase}`, { type: kind })).status).toBe(200);
      expect(await optionsOf(fase)).toEqual([]);
      // Its first value, and the cell that holds it; the last one not in use can go again.
      expect(
        (await call(t, "PUT", `${at}/${fase}`, { options: [{ name: "Borrador" }] })).status,
      ).toBe(200);
      const rows = `/api/data/types/${type}/rows`;
      const value = kind === "select" ? "o_borrador" : ["o_borrador"];
      const row = await call(t, "POST", rows, { values: { [fase]: value } });
      expect(row.status).toBe(200);
      expect((await call(t, "PUT", `${at}/${fase}`, { options: [] })).status).toBe(409);
      const id = (row.body.row as { id: string }).id;
      await call(t, "PUT", `/api/data/rows/${id}`, { values: { [fase]: null } });
      expect((await call(t, "PUT", `${at}/${fase}`, { options: [] })).status).toBe(200);
      expect(await optionsOf(fase)).toEqual([]);
    }
  });

  it("lists the deleted columns for «Papelera», the latest first, each once and restored with its values unless its name is taken (task 213, 50)", async () => {
    const t = await token();
    const make = async (name: string, parent?: string) =>
      (await call(t, "POST", "/api/data/types", { name, ...(parent ? { parent } : {}) })).body
        .id as string;
    const type = await make("Obras inventadas");
    const daughter = await make("Obras de casa inventadas", type);
    const at = `/api/data/types/${type}/fields`;
    const col = async (name: string) =>
      (await call(t, "POST", at, { name, type: "text" })).body.id as string;
    const [plazo, lugar] = [await col("Plazo"), await col("Lugar")];
    const row = await call(t, "POST", `/api/data/types/${daughter}/rows`, {
      values: { [plazo]: "Antes de marzo", [lugar]: "Taller" },
    });
    const id = (row.body.row as { id: string }).id;
    const trash = async () =>
      (
        (await call(t, "GET", "/api/data/fields-trash")).body.fields as {
          type: string;
          id: string;
          name: string;
          collection: string;
          deleted: number;
        }[]
      ).filter((c) => [type, daughter].includes(c.type));
    expect(await trash()).toEqual([]);
    await call(t, "DELETE", `${at}/${lugar}`);
    await call(t, "DELETE", `${at}/${plazo}`);
    const listed = await trash();
    // The daughter has them too, but they are the mother's: listed once.
    expect(listed.map((c) => [c.type, c.collection, c.name])).toEqual([
      [type, "Obras inventadas", "Plazo"],
      [type, "Obras inventadas", "Lugar"],
    ]);
    expect(listed.every((c) => c.deleted > 0)).toBe(true);
    // The name given to another column meanwhile: said, and the deleted one stays in the trash.
    const other = await col("plazo");
    const back = await call(t, "POST", `${at}/${plazo}/restore`);
    expect([back.status, back.body.error]).toEqual([409, "taken"]);
    expect(await trash()).toHaveLength(2);
    await call(t, "PUT", `${at}/${other}`, { name: "Plazo nuevo" });
    expect((await call(t, "POST", `${at}/${plazo}/restore`)).status).toBe(200);
    expect((await trash()).map((c) => c.name)).toEqual(["Lugar"]);
    expect(host.store(1).get(id)?.entity.values[plazo]).toBe("Antes de marzo");
    // Restored already (from another tab): not there any more.
    expect((await call(t, "POST", `${at}/${plazo}/restore`)).status).toBe(404);
    expect((await fetch(`${base}/api/data/fields-trash`)).status).toBe(401);
  });

  it("adds, renames, changes the kind and the options of, hides and brings back a column; Boni's own are not touched", async () => {
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
    });
    const h = { authorization: `Bearer ${((await r.json()) as { token: string }).token}` };
    const call = (method: string, path: string, body?: unknown) =>
      fetch(`${base}${path}`, {
        method,
        headers: h,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const store = host.store(1);
    const fields = () =>
      (store.schema().types.t_libro?.fields ?? [])
        .filter((f) => !f.archived)
        .map((f) => [f.name, f.type]);
    // Add: a name and a kind; a list with its options.
    const add = await call("POST", "/api/data/types/t_libro/fields", {
      name: "Autor",
      type: "text",
    });
    expect(add.status).toBe(200);
    const autor = ((await add.json()) as { id: string }).id;
    expect(autor).toBe("f_autor");
    expect(
      (await call("POST", "/api/data/types/t_libro/fields", { name: "autor", type: "text" }))
        .status,
    ).toBe(409); // the same name
    expect(
      (await call("POST", "/api/data/types/t_libro/fields", { name: "Precio", type: "money" }))
        .status,
    ).toBe(400); // not a kind made from a table
    const genero = (
      (await (
        await call("POST", "/api/data/types/t_libro/fields", {
          name: "Género",
          type: "select",
          options: [{ name: "Novela" }, { name: "Ensayo", color: "#60a5fa" }],
        })
      ).json()) as { id: string }
    ).id;
    expect(
      store.schema().types.t_libro?.fields.find((f) => f.id === genero)?.options,
    ).toMatchObject([
      { id: "o_novela", name: "Novela" },
      { id: "o_ensayo", name: "Ensayo", color: "#60a5fa" },
    ]);
    // Rename; change the kind while empty; among texts with values; not to a number a value that is none.
    expect(
      (await call("PUT", `/api/data/types/t_libro/fields/${autor}`, { name: "Autora" })).status,
    ).toBe(200);
    const row = store.create(
      "t_libro",
      {
        f_titulo: { value: "Rayuela", label: L },
        [autor]: { value: "Cortázar", label: L },
        [genero]: { value: "o_novela", label: L },
      },
      { actor: "user" },
    );
    expect(
      (await call("PUT", `/api/data/types/t_libro/fields/${autor}`, { type: "longtext" })).status,
    ).toBe(200);
    expect(
      (await call("PUT", `/api/data/types/t_libro/fields/${autor}`, { type: "number" })).status,
    ).toBe(409);
    expect(store.get(row.entity.id)?.entity.values[autor]).toBe("Cortázar");
    // A list's options: renamed and added keep their ids; one in use is not taken out unasked.
    expect(
      (
        await call("PUT", `/api/data/types/t_libro/fields/${genero}`, {
          options: [{ id: "o_novela", name: "Novela larga" }, { name: "Poesía" }],
        })
      ).status,
    ).toBe(200);
    expect(
      store
        .schema()
        .types.t_libro?.fields.find((f) => f.id === genero)
        ?.options?.map((o) => [o.id, o.name]),
    ).toEqual([
      ["o_novela", "Novela larga"],
      ["o_poesia", "Poesía"],
    ]);
    expect(
      (
        await call("PUT", `/api/data/types/t_libro/fields/${genero}`, {
          options: [{ name: "Poesía" }],
        })
      ).status,
    ).toBe(409);
    // Out, with its values kept; back again (Undo). The title never goes.
    expect((await call("DELETE", `/api/data/types/t_libro/fields/${autor}`)).status).toBe(200);
    expect(fields().map(([n]) => n)).not.toContain("Autora");
    expect((await call("POST", `/api/data/types/t_libro/fields/${autor}/restore`)).status).toBe(
      200,
    );
    expect(fields()).toContainEqual(["Autora", "longtext"]);
    expect(store.get(row.entity.id)?.entity.values[autor]).toBe("Cortázar");
    expect((await call("DELETE", "/api/data/types/t_libro/fields/f_titulo")).status).toBe(400);
    // Boni's own collections are not the user's to change.
    expect(
      (await call("POST", `/api/data/types/${SYS_RUNS}/fields`, { name: "Nota", type: "text" }))
        .status,
    ).toBe(404);
    store.remove(row.entity.id, { actor: "user" });
  });

  it("a change of kind that would empty values says how many first; done, its Undo brings back the kind and every value (task 209)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Contactos" })).body
      .id as string;
    const col = async (name: string, kind: string) =>
      (await call(t, "POST", `/api/data/types/${type}/fields`, { name, type: kind })).body
        .id as string;
    const correo = await col("Correo", "email");
    const telefono = await col("Teléfono", "phone");
    const title = store.schema().types[type]?.titleField as string;
    const row = (name: string, mail: string | null, phone: string | null) =>
      store.create(
        type,
        {
          [title]: { value: name, label: L },
          ...(mail ? { [correo]: { value: mail, label: L } } : {}),
          ...(phone ? { [telefono]: { value: phone, label: L } } : {}),
        },
        { actor: "user" },
      ).entity.id;
    const rows = [
      row("Bea", "ejemplo.bea@example.org", "611222333"),
      row("Luis", "ejemplo.luis@example.org", "+34 611 222 444"),
      row("Sin correo", null, "611 000 111"),
    ];
    const values = (f: string) => rows.map((id) => store.get(id)?.entity.values[f] ?? null);
    const kind = (f: string) => store.schema().types[type]?.fields.find((x) => x.id === f)?.type;
    const before = { correo: values(correo), telefono: values(telefono) };
    // Asked first: how many would be emptied, and nothing changes.
    const asked = await call(t, "PUT", `/api/data/types/${type}/fields/${correo}`, { type: "url" });
    expect(asked).toEqual({ status: 409, body: { error: "would-empty", count: 2 } });
    expect(kind(correo)).toBe("email");
    expect(
      (await call(t, "PUT", `/api/data/types/${type}/fields/${telefono}`, { type: "email" })).body,
    ).toEqual({ error: "would-empty", count: 3 });
    // To a text nothing is lost: nothing is asked.
    const toText = await call(t, "PUT", `/api/data/types/${type}/fields/${telefono}`, {
      type: "text",
    });
    expect(toText.status).toBe(200);
    expect(values(telefono)).toEqual(before.telefono);
    // Said yes: the kind changes, the values that do not fit are empty, and the answer names its Undo.
    const done = await call(t, "PUT", `/api/data/types/${type}/fields/${correo}`, {
      type: "url",
      empty: 2,
    });
    expect(done.status).toBe(200);
    expect(typeof done.body.undo).toBe("number");
    expect(done.body.emptied).toBe(2);
    expect(kind(correo)).toBe("url");
    expect(values(correo)).toEqual([null, null, null]);
    // Undo: the kind it had and every value.
    const undo = (field: string, seq: unknown) =>
      call(t, "POST", `/api/data/types/${type}/fields/${field}/restore`, { undo: seq });
    expect((await undo(telefono, done.body.undo)).status).toBe(404); // another column's change
    expect((await undo(correo, done.body.undo)).status).toBe(200);
    expect(kind(correo)).toBe("email");
    expect(values(correo)).toEqual(before.correo);
    expect((await undo(correo, done.body.undo)).status).toBe(409); // once
  });

  it("the report's steps: «Correo» to «Enlace» and «Teléfono» to «Correo» empty nothing without the count, and both Undos bring every value back after the old kinds were put again (task 209)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Agenda de contactos" })).body
      .id as string;
    const col = async (name: string, kind: string) =>
      (await call(t, "POST", `/api/data/types/${type}/fields`, { name, type: kind })).body
        .id as string;
    const correo = await col("Correo", "email");
    const telefono = await col("Teléfono", "phone");
    const made = await call(t, "POST", `/api/data/types/${type}/rows`, {
      values: { [correo]: "ejemplo.bea@example.org", [telefono]: "611222333" },
    });
    expect(made.status).toBe(200);
    const now = async () => {
      const got = await call(t, "GET", `/api/data/types/${type}/rows`);
      const v = (got.body.rows as { values: Record<string, unknown> }[])[0]?.values ?? {};
      const kind = (f: string) => store.schema().types[type]?.fields.find((x) => x.id === f)?.type;
      return [kind(correo), v[correo] ?? null, kind(telefono), v[telefono] ?? null];
    };
    const put = (field: string, body: object) =>
      call(t, "PUT", `/api/data/types/${type}/fields/${field}`, body);
    const first = ["email", "ejemplo.bea@example.org", "phone", "611222333"];
    // As the report did it, with no count said: refused with it, and read again all is there.
    const ask = { status: 409, body: { error: "would-empty", count: 1 } };
    expect(await put(correo, { type: "url" })).toEqual(ask);
    expect(await put(telefono, { type: "email" })).toEqual(ask);
    // Nor with a «yes» that says no number, or another one.
    expect(await put(correo, { type: "url", empty: true })).toEqual(ask);
    expect(await put(correo, { type: "url", empty: 2 })).toEqual(ask);
    expect(await now()).toEqual(first);
    // Said with it: emptied, as told.
    const link = await put(correo, { type: "url", empty: 1 });
    const mail = await put(telefono, { type: "email", empty: 1 });
    expect([link.body.emptied, mail.body.emptied]).toEqual([1, 1]);
    expect(await now()).toEqual(["url", null, "email", null]);
    // The kinds of before put again by hand hold nothing to empty and bring no value back; each Undo, the last
    // first, does.
    const mailBack = await put(telefono, { type: "phone" });
    const linkBack = await put(correo, { type: "email" });
    expect([mailBack.status, linkBack.status]).toEqual([200, 200]);
    expect(await now()).toEqual(["email", null, "phone", null]);
    for (const [field, op] of [
      [correo, linkBack],
      [telefono, mailBack],
      [telefono, mail],
      [correo, link],
    ] as const)
      expect(
        (
          await call(t, "POST", `/api/data/types/${type}/fields/${field}/restore`, {
            undo: op.body.undo,
          })
        ).status,
      ).toBe(200);
    expect(await now()).toEqual(first);
  });

  it("no change of kind empties a value without its count, from every kind to every other, and none that leaves values is refused for nothing (task 209)", async () => {
    const t = await token();
    const store = host.store(1);
    // Per kind, values that other kinds take and values that they do not.
    const samples: Record<string, (string | number | boolean | string[])[]> = {
      text: [
        "https://ejemplo.example.com",
        "ejemplo.ana@example.org",
        "611222333",
        "a las 5",
        "12",
      ],
      longtext: ["primera línea\nsegunda línea", "x".repeat(10_001), "ejemplo.luis@example.org"],
      number: [12, 0],
      select: ["o_uno"],
      multiselect: [["o_uno", "o_dos"]],
      date: ["2026-12-24"],
      datetime: ["2026-12-24T08:30:00.000Z"],
      checkbox: [true, false],
      url: ["https://ejemplo.example.com/a"],
      email: ["ejemplo.bea@example.org"],
      phone: ["+34 611 222 444", "611222333"],
    };
    const kinds = Object.keys(samples);
    expect([...kinds].sort()).toEqual([...COLUMN_TYPES].sort());
    const seen: Record<string, number> = { kept: 0, asked: 0 };
    for (const from of kinds) {
      const type = (await call(t, "POST", "/api/data/types", { name: `Pruebas ${from}` })).body
        .id as string;
      const title = store.schema().types[type]?.titleField as string;
      const f = (
        await call(t, "POST", `/api/data/types/${type}/fields`, {
          name: "Dato",
          type: from,
          ...(from.endsWith("select") ? { options: [{ name: "Uno" }, { name: "Dos" }] } : {}),
        })
      ).body.id as string;
      const ids = (samples[from] ?? []).map(
        (value, i) =>
          store.create(
            type,
            { [title]: { value: `Fila ${i}`, label: L }, [f]: { value, label: L } },
            { actor: "user" },
          ).entity.id,
      );
      const values = () => ids.map((id) => store.get(id)?.entity.values[f] ?? null);
      const kind = () => store.schema().types[type]?.fields.find((x) => x.id === f)?.type;
      const before = values();
      const path = `/api/data/types/${type}/fields/${f}`;
      const takeBack = async (undo: unknown, why: string) => {
        expect((await call(t, "POST", `${path}/restore`, { undo })).status, why).toBe(200);
        expect([kind(), values()], why).toEqual([from, before]);
      };
      for (const to of kinds.filter((k) => k !== from)) {
        const why = `${from} -> ${to}`;
        const r = await call(t, "PUT", path, { type: to });
        if (r.status === 200) {
          // Done with nothing asked: no value was lost.
          expect(r.body.emptied, why).toBeUndefined();
          expect(
            values().every((v) => v !== null),
            why,
          ).toBe(true);
          seen.kept = (seen.kept ?? 0) + 1;
          await takeBack(r.body.undo, why);
          continue;
        }
        expect(r.status, why).toBe(409);
        expect([kind(), values()], why).toEqual([from, before]);
        expect(r.body.error, why).toBe("would-empty");
        const done = await call(t, "PUT", path, { type: to, empty: r.body.count });
        expect(done.status, why).toBe(200);
        // It empties as many as it said, and no more.
        const left = values();
        expect(left.filter((v) => v === null).length, why).toBe(r.body.count);
        expect(done.body.emptied, why).toBe(r.body.count);
        seen.asked = (seen.asked ?? 0) + 1;
        await takeBack(done.body.undo, why);
      }
    }
    // The 110 pairs.
    expect(seen).toEqual({ kept: 37, asked: 73 });
  });

  it("a column its collection works by (its day) keeps its kind while it has values and that role; without it, it changes (task 219)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Con día" })).body.id as string;
    const f = (
      await call(t, "POST", `/api/data/types/${type}/fields`, { name: "Día", type: "date" })
    ).body.id as string;
    const title = store.schema().types[type]?.titleField as string;
    store.create(
      type,
      { [title]: { value: "Fila", label: L }, [f]: { value: "2026-12-22", label: L } },
      { actor: "user" },
    );
    store.applySchema({ op: "set_roles", type, roles: { date: f } }, { actor: "user" });
    const to = (kind: string) =>
      call(t, "PUT", `/api/data/types/${type}/fields/${f}`, { type: kind });
    expect(await to("text")).toMatchObject({ status: 409, body: { error: "plays-role" } });
    expect(store.schema().types[type]?.roles).toEqual({ date: f });
    // Without the role, it changes.
    store.applySchema({ op: "set_roles", type, roles: { date: null } }, { actor: "user" });
    expect((await to("text")).status).toBe(200);
  });

  it("a column's values are converted to its new kind: numbers written either way, a list made of the texts, and what does not fit is counted (task 219)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Conversiones" })).body
      .id as string;
    const title = store.schema().types[type]?.titleField as string;
    const col = async (name: string, values: string[]) => {
      const f = (
        await call(t, "POST", `/api/data/types/${type}/fields`, { name, type: "longtext" })
      ).body.id as string;
      const ids = values.map(
        (value, i) =>
          store.create(
            type,
            { [title]: { value: `Fila ${i}`, label: L }, [f]: { value, label: L } },
            { actor: "user" },
          ).entity.id,
      );
      return {
        put: (body: object) => call(t, "PUT", `/api/data/types/${type}/fields/${f}`, body),
        undo: (undo: unknown) =>
          call(t, "POST", `/api/data/types/${type}/fields/${f}/restore`, { undo }),
        values: () => ids.map((id) => store.get(id)?.entity.values[f] ?? null),
        field: () => store.schema().types[type]?.fields.find((x) => x.id === f),
      };
    };
    // «1.500» may be a thousand and a half or one and a half, and «0034611» would lose its zeros: neither is guessed.
    const n = await col("Importe", [
      "42",
      "1.234,56",
      "1,234.5",
      "-3,5",
      "abc",
      "1.500",
      "0034611",
    ]);
    expect((await n.put({ type: "number" })).body).toEqual({ error: "would-empty", count: 3 });
    const done = await n.put({ type: "number", empty: 3 });
    expect(n.values()).toEqual([42, 1234.56, 1234.5, -3.5, null, null, null]);
    expect((await n.undo(done.body.undo)).status).toBe(200);
    expect(n.values()[1]).toBe("1.234,56");
    // A list has one option for each text; one of several, one for each name in it.
    const s = await col("Estado", ["Abierto", "cerrado", "abierto", "Café", "Cafe"]);
    expect((await s.put({ type: "select" })).status).toBe(200);
    expect(s.field()?.options?.map((o) => o.name)).toEqual(["Abierto", "cerrado", "Café"]);
    expect(s.values()).toEqual(["o_abierto", "o_cerrado", "o_abierto", "o_cafe", "o_cafe"]);
    expect((await s.put({ type: "multiselect" })).status).toBe(200);
    expect(s.values()).toEqual(
      ["o_abierto", "o_cerrado", "o_abierto", "o_cafe", "o_cafe"].map((o) => [o]),
    );
    // With the options said in the same call (the assistant's way), a text that is none of them is counted, and one
    // undo takes back the whole.
    const e = await col("Fase", ["Abierto", "Cerrado", "cerrado"]);
    const listed = { type: "select", options: [{ name: "Abierto" }] };
    expect((await e.put(listed)).body).toEqual({ error: "would-empty", count: 2 });
    expect(e.values()).toEqual(["Abierto", "Cerrado", "cerrado"]);
    const both = await e.put({ ...listed, empty: 2 });
    expect(e.field()?.options?.map((o) => o.name)).toEqual(["Abierto"]);
    expect(e.values()).toEqual(["o_abierto", null, null]);
    expect((await e.undo(both.body.undo)).status).toBe(200);
    expect(e.values()).toEqual(["Abierto", "Cerrado", "cerrado"]);
    const m = await col("Etiquetas", ["casa, coche", "coche"]);
    expect((await m.put({ type: "multiselect" })).status).toBe(200);
    expect(m.values()).toEqual([["o_casa", "o_coche"], ["o_coche"]]);
    const d = await col("Día", ["24/12/2026", "2026-12-25", "31/02/2026"]);
    expect((await d.put({ type: "date" })).body).toEqual({ error: "would-empty", count: 1 });
  });

  it("a list's options take a colour of the palette and another order; one in use goes from the rows that had it when told how many, and its Undo brings it back (task 219)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Obras" })).body.id as string;
    const title = store.schema().types[type]?.titleField as string;
    const list = async (name: string, kind: string) =>
      (
        await call(t, "POST", `/api/data/types/${type}/fields`, {
          name,
          type: kind,
          options: [{ name: "Alta" }, { name: "Media" }, { name: "Baja" }],
        })
      ).body.id as string;
    const one = await list("Prioridad", "select");
    const many = await list("Marcas", "multiselect");
    const row = (a: string | null, b: string[]) =>
      store.create(
        type,
        {
          [title]: { value: "Obra", label: L },
          ...(a ? { [one]: { value: a, label: L } } : {}),
          [many]: { value: b, label: L },
        },
        { actor: "user" },
      ).entity.id;
    const rows = [row("o_alta", ["o_alta", "o_baja"]), row("o_baja", ["o_alta"]), row(null, [])];
    const values = (f: string) => rows.map((id) => store.get(id)?.entity.values[f] ?? null);
    const put = (f: string, options: object[], more: object = {}) =>
      call(t, "PUT", `/api/data/types/${type}/fields/${f}`, { options, ...more });
    const undo = (f: string, seq: unknown) =>
      call(t, "POST", `/api/data/types/${type}/fields/${f}/restore`, { undo: seq });
    const options = (f: string) =>
      store
        .schema()
        .types[type]?.fields.find((x) => x.id === f)
        ?.options?.map((o) => [o.id, o.color ?? null]);
    const [alta, media, baja] = [
      { id: "o_alta", name: "Alta" },
      { id: "o_media", name: "Media" },
      { id: "o_baja", name: "Baja" },
    ];
    expect((await put(one, [baja, { ...alta, color: "red" }, media])).status).toBe(200);
    expect(options(one)).toEqual([
      ["o_baja", null],
      ["o_alta", "red"],
      ["o_media", null],
    ]);
    // One written without its colour (a model names them alone) keeps it; no other word is a colour.
    expect((await put(one, [{ ...baja, color: "url(x)" }, alta, media])).status).toBe(200);
    expect(options(one)?.[1]).toEqual(["o_alta", "red"]);
    expect(options(one)?.[0]).toEqual(["o_baja", null]);
    // The same name twice says so.
    expect(await put(one, [alta, { ...media, name: "alta" }])).toEqual({
      status: 409,
      body: { error: "option-taken" },
    });
    // In use: how many first, then out of the rows, and back.
    expect((await put(one, [media, baja])).body).toEqual({ error: "would-empty", count: 1 });
    const went = await put(one, [media, baja], { empty: 1 });
    expect(went.body.emptied).toBe(1);
    expect(values(one)).toEqual([null, "o_baja", null]);
    expect((await undo(one, went.body.undo)).status).toBe(200);
    expect(values(one)).toEqual(["o_alta", "o_baja", null]);
    expect(options(one)?.map(([id]) => id)).toEqual(["o_baja", "o_alta", "o_media"]);
    // Of several, the others stay; a value written since is never overwritten by the Undo (task 277: nor in its way).
    const less = await put(many, [media, baja], { empty: 2 });
    expect(values(many)).toEqual([["o_baja"], null, []]);
    store.update(
      rows[1] as string,
      { [many]: { value: ["o_media"], label: L } },
      { actor: "user" },
    );
    expect((await undo(many, less.body.undo)).status).toBe(200);
    expect(values(many)).toEqual([["o_alta", "o_baja"], ["o_media", "o_alta"], []]);
    // An option added and used since is not taken from its row by undoing what added it.
    const added = await put(many, [alta, media, baja, { name: "Nueva" }]);
    store.update(
      rows[2] as string,
      { [many]: { value: ["o_nueva"], label: L } },
      { actor: "user" },
    );
    expect((await undo(many, added.body.undo)).body).toEqual({ error: "changed" });
    expect(values(many)[2]).toEqual(["o_nueva"]);
  });

  it("a change of kind counts the trash's values, is asked again when the count changed, and its Undo is refused once a value was written since, never for another column's change (task 209)", async () => {
    const t = await token();
    const store = host.store(1);
    const type = (await call(t, "POST", "/api/data/types", { name: "Proveedores" })).body
      .id as string;
    const web = (
      await call(t, "POST", `/api/data/types/${type}/fields`, { name: "Web", type: "text" })
    ).body.id as string;
    const notas = (
      await call(t, "POST", `/api/data/types/${type}/fields`, { name: "Notas", type: "text" })
    ).body.id as string;
    const title = store.schema().types[type]?.titleField as string;
    const row = (name: string, site: string | null) =>
      store.create(
        type,
        {
          [title]: { value: name, label: L },
          ...(site ? { [web]: { value: site, label: L } } : {}),
        },
        { actor: "user" },
      ).entity.id;
    const put = (body: object) => call(t, "PUT", `/api/data/types/${type}/fields/${web}`, body);
    const value = (id: string) => store.get(id)?.entity.values[web] ?? null;
    const a = row("Imprenta Sur", "https://ejemplo.example.com");
    // Its only value that is no address is in the trash: asked all the same (restored, it would come back empty).
    const gone = row("Papelería Norte", "papeleria norte");
    store.remove(gone, { actor: "user" });
    expect((await put({ type: "url" })).body).toEqual({ error: "would-empty", count: 1 });
    // The same out of the texts: a number only the trash holds is counted too.
    const pedidos = (
      await call(t, "POST", `/api/data/types/${type}/fields`, { name: "Pedidos", type: "number" })
    ).body.id as string;
    const old = row("Ferretería Oeste", null);
    store.update(old, { [pedidos]: { value: 12, label: L } }, { actor: "user" });
    store.remove(old, { actor: "user" });
    expect(
      (await call(t, "PUT", `/api/data/types/${type}/fields/${pedidos}`, { type: "url" })).body,
    ).toEqual({ error: "would-empty", count: 1 });
    // A value written between the question and the yes: asked again, with the new number.
    const b = row("Taller Este", "taller este");
    expect((await put({ type: "url", empty: 1 })).body).toEqual({ error: "would-empty", count: 2 });
    const done = await put({ type: "url", empty: 2 });
    expect(done.body.emptied).toBe(2);
    expect([value(a), value(b), value(gone)]).toEqual(["https://ejemplo.example.com", null, null]);
    // Its Undo reads that operation alone, never the collection's whole log.
    const log = vi.spyOn(store, "log");
    const undo = () =>
      call(t, "POST", `/api/data/types/${type}/fields/${web}/restore`, { undo: done.body.undo });
    // Another column written, renamed, added or of another kind meanwhile is no reason to refuse it (below, it is
    // done); a value of this one is: B written again...
    const other = (path: string, method: string, body: object) =>
      call(t, method, `/api/data/types/${type}/fields${path}`, body);
    expect((await other(`/${notas}`, "PUT", { name: "Apuntes" })).status).toBe(200);
    expect((await other(`/${notas}`, "PUT", { type: "longtext" })).status).toBe(200);
    expect((await other("", "POST", { name: "Ciudad", type: "text" })).status).toBe(200);
    store.update(b, { [notas]: { value: "Llamar el lunes", label: L } }, { actor: "user" });
    store.update(
      b,
      { [web]: { value: "https://taller.example.com", label: L } },
      { actor: "user" },
    );
    expect((await undo()).body).toEqual({ error: "changed" });
    expect(value(b)).toBe("https://taller.example.com");
    // ...or a record made since with a value: refused, nothing overwritten nor emptied.
    store.update(b, { [web]: { value: null, label: L } }, { actor: "user" });
    const c = row("Gráficas Oeste", "https://graficas.example.com");
    expect((await undo()).body).toEqual({ error: "changed" });
    expect(value(c)).toBe("https://graficas.example.com");
    // As the change left it again: taken back, with every value.
    store.update(c, { [web]: { value: null, label: L } }, { actor: "user" });
    expect((await undo()).status).toBe(200);
    expect([value(a), value(b), value(gone)]).toEqual([
      "https://ejemplo.example.com",
      "taller este",
      "papeleria norte",
    ]);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("a column is put beside another and duplicated with its values (task 76), in the log, and goes with Undo", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
    });
    const h = { authorization: `Bearer ${((await r.json()) as { token: string }).token}` };
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: h,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: (await res.json()) as { id?: string } };
    };
    const store = host.store(1);
    // A collection shaped like the owner's tasks (generated ids), with his volume: 3,000 records.
    const type = (await call("POST", "/api/data/types", { name: "Recados" })).body.id as string;
    const col = async (name: string, kind: string, more: object = {}) =>
      (await call("POST", `/api/data/types/${type}/fields`, { name, type: kind, ...more })).body
        .id as string;
    const estado = await col("Estado", "select", {
      options: [{ name: "Pendiente" }, { name: "Hecho" }],
    });
    const dia = await col("Día", "date");
    const order = () =>
      (store.schema().types[type]?.fields ?? []).filter((f) => !f.archived).map((f) => f.name);
    const title = store.schema().types[type]?.titleField as string;
    const fromMail = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);
    store.batch(() => {
      for (let i = 0; i < 3000; i++)
        store.create(
          type,
          {
            [title]: { value: `Recado ${i}`, label: L },
            ...(i % 3
              ? { [estado]: { value: i % 2 ? "o_pendiente" : "o_hecho", label: fromMail } }
              : {}),
            [dia]: { value: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`, label: L },
          },
          { actor: "user" },
        );
    });
    // Beside: left of «Día», right of the title (the table shows the title first), right of the last.
    expect(
      (await col("Lugar", "text", { beside: { field: dia, side: "left" } })).length,
    ).toBeGreaterThan(0);
    expect(order()).toEqual([expect.any(String), "Estado", "Lugar", "Día"]);
    await col("Nota", "longtext", { beside: { field: title, side: "right" } });
    expect(order().slice(1)).toEqual(["Nota", "Estado", "Lugar", "Día"]);
    await col("Fin", "date", { beside: { field: dia, side: "right" } });
    expect(order().at(-1)).toBe("Fin");
    expect(
      (
        await call("POST", `/api/data/types/${type}/fields`, {
          name: "X",
          type: "text",
          beside: { field: "f_nada", side: "left" },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call("POST", `/api/data/types/${type}/fields`, {
          name: "X",
          type: "text",
          beside: { field: dia, side: "up" },
        })
      ).status,
    ).toBe(400);
    // Duplicate: beside the original, its kind and values of a list, every value copied with where it came from,
    // one change per record in the log; at his volume, a rare action that waits a second or two (1.6 s for 2,000
    // values on the laptop alone, 4.4 s on the clock while make check ran every suite at once, 2026-11-12: the store's
    // own cost per update). The bound, in the thread's CPU time (task 116: the server runs on this thread), catches a
    // copy that grows worse than linear (minutes), not a busy machine.
    const seq = store.version();
    const t0 = cpu();
    const copy = await call("POST", `/api/data/types/${type}/fields`, {
      name: "Estado (copia)",
      copy: estado,
    });
    const ms = cpu() - t0;
    expect(copy.status).toBe(200);
    under(ms, 10_000, "cpu", "it");
    const dup = copy.body.id as string;
    expect(order().slice(1)).toEqual(["Nota", "Estado", "Estado (copia)", "Lugar", "Día", "Fin"]);
    const def = store.schema().types[type];
    expect(def?.fields.find((f) => f.id === dup)).toMatchObject({
      type: "select",
      options: [
        { id: "o_pendiente", name: "Pendiente" },
        { id: "o_hecho", name: "Hecho" },
      ],
    });
    const rows = store.list(type);
    const holding = rows.filter((x) => x.entity.values[estado] !== undefined);
    expect(holding).toHaveLength(2000);
    for (const x of holding) {
      expect(x.entity.values[dup]).toBe(x.entity.values[estado]);
      expect(x.labels[dup]?.sources).toEqual(
        expect.arrayContaining([{ kind: "mail", id: "m_ejemplo" }]),
      );
    }
    expect(rows.filter((x) => x.entity.values[dup] !== undefined)).toHaveLength(2000);
    expect(store.version() - seq).toBe(2001);
    // Its name, again: the next number; the title is not duplicated.
    const again = await call("POST", `/api/data/types/${type}/fields`, {
      name: "Estado (copia)",
      copy: estado,
    });
    expect(store.schema().types[type]?.fields.find((f) => f.id === again.body.id)?.name).toBe(
      "Estado (copia) 2",
    );
    expect(
      (await call("POST", `/api/data/types/${type}/fields`, { name: "T", copy: title })).status,
    ).toBe(400);
    // Undo: the copy goes, the original keeps its values.
    expect((await call("DELETE", `/api/data/types/${type}/fields/${dup}`)).status).toBe(200);
    expect(order()).not.toContain("Estado (copia)");
    expect(store.list(type).filter((x) => x.entity.values[estado] !== undefined)).toHaveLength(
      2000,
    );
  });
});

describe("task 217 · what is long, repeated or changed in two tabs is kept or refused, never cut or dropped", () => {
  let t = "";
  beforeAll(async () => {
    t = await token("tareas-217");
  });
  const libro = async () =>
    (
      (await call(t, "GET", "/api/data/types")).body.types as {
        id: string;
        name: string;
        fields: { id: string; name: string }[];
      }[]
    ).find((x) => x.id === "t_libro");
  it("problem 65 · a name over its limit is refused whole, and one told apart only by its accents is taken", async () => {
    const long = `${"n".repeat(79)}📚`;
    const before = (await libro())?.name;
    const rename = (name: string) =>
      call(t, "PUT", "/api/data/rows/sys_data_t_libro", { values: { f_nombre: name } });
    expect((await rename(long)).status).toBeGreaterThanOrEqual(400);
    expect((await libro())?.name).toBe(before);
    const add = (name: string) =>
      call(t, "POST", "/api/data/types/t_libro/fields", { name, type: "text" });
    expect((await add(long)).body).toEqual({ error: "too-long" });
    const made = await add("Edición");
    expect(made.status).toBe(200);
    expect((await add("edicion")).body).toEqual({ error: "taken" });
    await call(t, "DELETE", `/api/data/types/t_libro/fields/${made.body.id}`);
  });
  it("task 220, problems 322 and 324 · a refusal says which limit was passed, or what did not fit", async () => {
    const add = async (name: string, type: string) =>
      (await call(t, "POST", "/api/data/types/t_libro/fields", { name, type })).body.id as string;
    const [text, date, list] = [
      await add("Reseña", "text"),
      await add("Prestado el", "date"),
      await add("Balda", "select"),
    ];
    const made = await call(t, "POST", "/api/data/types/t_libro/rows", {});
    const id = (made.body.id ?? (made.body.row as { id: string }).id) as string;
    const write = async (values: Record<string, unknown>) =>
      (await call(t, "PUT", `/api/data/rows/${id}`, { values })).body;
    expect(await write({ [text]: "x".repeat(10_001) })).toEqual({ error: "too-long", max: 10_000 });
    expect(await write({ [date]: "ayer" })).toEqual({ error: "bad-values", kind: "date" });
    expect(await write({ [list]: "o_no" })).toEqual({ error: "bad-values", kind: "select" });
    expect(
      (await call(t, "PUT", `/api/data/rows/${id}`, { body: "x".repeat(1_000_001) })).body,
    ).toEqual({ error: "too-long", max: 1_000_000 });
    const options = async (names: string[]) =>
      (
        await call(t, "PUT", `/api/data/types/t_libro/fields/${list}`, {
          options: names.map((name) => ({ name })),
        })
      ).body;
    expect(await options(["Alta", "alta"])).toEqual({ error: "option-taken" });
    expect(await options(Array.from({ length: 201 }, (_, i) => `Balda ${i}`))).toEqual({
      error: "too-many",
      max: 200,
    });
    await call(t, "DELETE", `/api/data/rows/${id}`);
    for (const f of [text, date, list])
      await call(t, "DELETE", `/api/data/types/t_libro/fields/${f}`);
  });
  it("problem 63 · a note of 300,000 characters is saved whole; over the longest text there is, refused and not cut", async () => {
    const made = await call(t, "POST", "/api/data/types/t_libro/rows", {});
    const id = (made.body.id ?? (made.body.row as { id: string }).id) as string;
    const note = "Palabra. ".repeat(33_334);
    expect((await call(t, "PUT", `/api/data/rows/${id}`, { body: note })).status).toBe(200);
    const read = async () =>
      ((await call(t, "GET", `/api/data/rows/${id}`)).body.row as { body: string }).body;
    expect(await read()).toBe(note);
    const over = await call(t, "PUT", `/api/data/rows/${id}`, { body: "x".repeat(1_000_001) });
    expect(over.status).toBeGreaterThanOrEqual(400);
    expect(await read()).toBe(note);
    await call(t, "DELETE", `/api/data/rows/${id}`);
  });
  it("problem 89 · views saved from an older copy keep the one another tab added; without `was`, as before", async () => {
    const put = async (views: unknown[], was?: unknown[]) =>
      (await call(t, "PUT", "/api/data/types/t_libro/row-ui", { views, ...(was ? { was } : {}) }))
        .body.views as { id: string }[];
    const v = (id: string) => ({ id: `v_${id}`, name: id, layout: "table" });
    await put([v("a"), v("suya")]);
    const both = await put([v("a"), v("mia")], [v("a")]);
    expect(both.map((x) => x.id)).toEqual(["v_a", "v_mia", "v_suya"]);
    expect((await put([v("a")])).map((x) => x.id)).toEqual(["v_a"]);
    // Together they pass the most a collection has: refused, and what there was stays.
    const some = (name: string) => Array.from({ length: 15 }, (_, i) => v(`${name}${i}`));
    await put(some("x"));
    const over = await call(t, "PUT", "/api/data/types/t_libro/row-ui", {
      views: some("y"),
      was: [],
    });
    expect(over).toEqual({ status: 409, body: { error: "too-many-views" } });
    expect(await put(some("x"), some("x"))).toHaveLength(15);
    await put([]);
  });
});

describe("the diagram over the API (docs/flujos.md F6)", () => {
  it("says who reads and writes each collection, and makes a relation drawn there", async () => {
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "ana", password: PASSWORD, device: "portatil-ejemplo" }),
    });
    const h = { authorization: `Bearer ${((await r.json()) as { token: string }).token}` };
    const store = host.store(1);
    const reads = madeAutomation(store, [
      ["Inicio", "manual"],
      ["Buscar", "collection", { collection: "libro", action: "find" }],
    ]);
    ok(reads.publish());
    const usage = (await (await fetch(`${base}/api/data/usage`, { headers: h })).json()) as {
      days: number;
      types: Record<string, { reads: { id: string; kind: string }[] }>;
    };
    expect(usage.days).toBe(30);
    expect(usage.types.t_libro?.reads).toContainEqual(
      expect.objectContaining({ id: reads.id, kind: "flow" }),
    );
    const made = await fetch(`${base}/api/data/types/t_libro/fields`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ name: "Saga", type: "relation", target: "t_libro" }),
    });
    expect(made.status).toBe(200);
    const id = ((await made.json()) as { id: string }).id;
    expect(store.schema().types.t_libro?.fields.find((f) => f.id === id)?.relation).toEqual({
      target: "t_libro",
      many: false,
    });
  });
});

describe("«Mis datos» over the API (docs/flujos.md §4.7, F6b; D-04)", () => {
  it("is one of Boni's collections the app changes: a row's name, level and mother are the collection's", async () => {
    const t = await token();
    const types = (await call(t, "GET", "/api/data/types")).body.types as {
      id: string;
      system?: boolean;
      editable?: string[];
      fields: { id: string; name: string }[];
    }[];
    const mine = types.find((x) => x.id === "t_sys_datos");
    expect(mine).toMatchObject({
      system: true,
      editable: ["f_titulo", "f_madre", "f_nivel", "f_barra"],
    });
    expect(mine?.fields.map((f) => f.name)).toEqual([
      "Nombre",
      "Tipo",
      "Padre",
      "Nivel",
      "Elementos",
      "En la barra",
      "Leída por",
      "Escrita por",
      "Origen",
    ]);
    // «Automatizaciones» takes a new one and loses one, though no cell of it changes (AU-62).
    expect(types.find((x) => x.id === SYS.flows.id)?.editable).toEqual([]);
    // Only the other Boni's collections are read only.
    expect(types.find((x) => x.id === SYS_RUNS)?.editable).toBeUndefined();
    const listed = await call(t, "GET", "/api/data/types/t_sys_datos/rows");
    const rows = listed.body.rows as { id: string; values: Record<string, unknown> }[];
    const libros = rows.find((r) => r.id === "sys_data_t_libro");
    expect(libros?.values).toMatchObject({ f_titulo: "Libros", f_tipo: "o_tipo_coleccion" });
    expect((listed.body.titles as Record<string, string>).sys_data_t_libro).toBe("Libros");
    // «Nuevo», renamed, raised, lowered (refused away from its page), deleted and back.
    const made = await call(t, "POST", "/api/data/types/t_sys_datos/rows", { values: {} });
    const id = (made.body.row as { id: string }).id;
    expect((made.body.row as { values: Record<string, unknown> }).values.f_titulo).toBe(
      "Nueva colección",
    );
    const renamed = await call(t, "PUT", `/api/data/rows/${id}`, {
      values: { f_titulo: "Recetas" },
    });
    expect((renamed.body.row as { values: Record<string, unknown> }).values.f_titulo).toBe(
      "Recetas",
    );
    expect(
      (await call(t, "PUT", `/api/data/rows/${id}`, { values: { f_nivel: "o_nivel_private" } }))
        .status,
    ).toBe(200);
    expect(
      (await call(t, "PUT", `/api/data/rows/${id}`, { values: { f_nivel: "o_nivel_visible" } }))
        .body,
    ).toEqual({ error: "locked" });
    expect((await call(t, "PUT", `/api/data/rows/${id}`, { values: { f_notas: 9 } })).body).toEqual(
      { error: "read-only" },
    );
    expect((await call(t, "DELETE", `/api/data/rows/${id}`)).status).toBe(200);
    expect(host.store(1).schema().types[id.slice("sys_data_".length)]?.archived).toBe(true);
    expect((await call(t, "POST", `/api/data/rows/${id}/restore`)).status).toBe(200);
    const after = (await call(t, "GET", "/api/data/types/t_sys_datos/rows")).body.rows as {
      id: string;
    }[];
    expect(after.some((r) => r.id === id)).toBe(true);
    // A collection with records is not deleted from here either.
    const refused = await call(t, "DELETE", "/api/data/rows/sys_data_t_libro");
    // It says the collection it has inside (problem 396).
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: "not-empty", inside: ["Lecturas"] });
  });
});

describe("a note written in two places at once (task 245)", () => {
  it("D-76 · takes a text only over one it was written on, and says the one it has", async () => {
    const t = await token();
    const made = (await call(t, "POST", "/api/data/types/t_libro/rows", {
      values: { f_titulo: "Libro inventado" },
    })) as unknown as { body: { row: { id: string } } };
    const path = `/api/data/rows/${made.body.row.id}`;
    const write = (body: string, was?: unknown, values: object = {}) =>
      call(t, "PUT", path, { values, body, ...(was !== undefined ? { bodyWas: was } : {}) });
    const now = async () =>
      (await call(t, "GET", path)).body.row as { body: string; values: Record<string, unknown> };
    // One with no text yet, written on none.
    expect((await write("Uno.", [textMark("")])).status).toBe(200);
    expect((await write("Uno.\n\nDos.", [textMark("Uno.")])).status).toBe(200);
    // Another window, still on the first: nothing of it is written, its values neither.
    const late = await write("Uno y medio.", [textMark(""), textMark("Uno.")], {
      f_titulo: "Otro",
    });
    expect([late.status, late.body]).toEqual([
      409,
      { error: "text-changed", text: "Uno.\n\nDos." },
    ]);
    expect(await now()).toMatchObject({
      body: "Uno.\n\nDos.",
      values: { f_titulo: "Libro inventado" },
    });
    // The same text again, whatever it was written on (an answer that was lost), and one that says nothing (an app
    // from before): as always.
    expect((await write("Uno.\n\nDos.", [textMark("Uno.")])).status).toBe(200);
    expect((await write("De antes.")).status).toBe(200);
    expect((await now()).body).toBe("De antes.");
    // One too long to be sent whole says its mark too, for the next to go by what changes.
    const long = "Una línea inventada de la nota.\n".repeat(1000);
    await write(long);
    const far = await write("Corta.", [textMark("De antes.")]);
    expect(far.body).toEqual({
      error: "text-changed",
      text: long,
      bodyMark: expect.stringMatching(/^[\w-]{43}$/),
    });
  });
});

describe("a long note is saved by what changed in it (problem 411)", () => {
  const LONG = "Una línea inventada de la nota 😀.\n".repeat(1000);
  const note = async (t: string, body: string) => {
    const made = (await call(t, "POST", "/api/data/types/t_libro/rows", {
      values: { f_titulo: "Libro inventado" },
    })) as unknown as { body: { row: { id: string } } };
    const path = `/api/data/rows/${made.body.row.id}`;
    const saved = await call(t, "PUT", path, { values: {}, body });
    const read = async () =>
      (await call(t, "GET", path)).body.row as { body: string; bodyMark?: string; values: object };
    return { path, saved: saved.body.row as { bodyMark?: string }, read };
  };

  it("puts a part in only while it holds the very text it was made on", async () => {
    const t = await token();
    const { path, saved, read } = await note(t, LONG);
    const first = await read();
    expect(first.bodyMark).toMatch(/^[\w-]{43}$/);
    expect(saved.bodyMark).toBe(first.bodyMark);
    const part = (of: unknown, rest: object = {}) =>
      call(t, "PUT", path, { values: {}, bodyPart: { of, at: 4, cut: 5, put: "frase", ...rest } });
    const done = await part(first.bodyMark);
    expect(done.status).toBe(200);
    const next = await read();
    expect(next.body).toBe(LONG.replace("línea", "frase"));
    expect((done.body.row as { bodyMark?: string }).bodyMark).toBe(next.bodyMark);
    expect(next.bodyMark).not.toBe(first.bodyMark);
    // The same again (an answer that was lost), or made on another text: refused whole, its values too.
    const late = await call(t, "PUT", path, {
      values: { f_titulo: "Otro nombre" },
      bodyPart: { of: first.bodyMark, at: 0, cut: 0, put: "x" },
    });
    expect([late.status, late.body]).toEqual([409, { error: "body-changed" }]);
    expect(await read()).toEqual(next);
    // Nor what is not a part, or falls out of the text.
    for (const bad of [{ at: -1 }, { at: 1.5 }, { cut: -1 }, { cut: LONG.length }, { put: 3 }])
      expect((await part(next.bodyMark, bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await part(3)).status).toBe(400);
    const past = { at: 0, cut: 0, put: "x".repeat(1_000_000) };
    expect((await part(next.bodyMark, past)).body).toEqual({ error: "too-long", max: 1_000_000 });
    expect(await read()).toEqual(next);
  });

  it("gives no mark to a short note, which goes whole", async () => {
    const t = await token();
    const { path, saved, read } = await note(t, "Corta");
    expect(saved.bodyMark).toBeUndefined();
    expect((await read()).bodyMark).toBeUndefined();
    const r = await call(t, "PUT", path, { bodyPart: { of: "", at: 0, cut: 0, put: "x" } });
    expect(r.status).toBe(409);
  });
});

describe("the fields no screen shows", () => {
  it("a collection says their keys apart, so an automation that names one is not told it is missing", () => {
    const store = openUserStore(":memory:");
    try {
      const pedido = { key: "pedido", name: "Pedido", folder: "pedidos/", fields: {} };
      const notes = { "pedidos/uno.md": "# Uno\n" };
      seed(store, [{ ...pedido, fields: { nota: "text" } }], notes, { vaultPaths: true });
      const t = listTypes(store).find((x) => x.key === "pedido");
      expect(t?.fields.map((f) => f.key)).toContain("nota");
      expect(t?.fields.map((f) => f.key)).not.toContain("vault-path");
      expect(t?.hiddenKeys).toEqual(["vault-path", "vault-hash"]);
    } finally {
      store.close();
    }
  });
});

describe("what went wrong is said as what it is (task 294)", () => {
  it("a failure of the store is the server's (500), never a value or a request that is not valid", async () => {
    const t = await token();
    const store = host.store(1);
    const meta = { actor: "user" as const };
    const row = store.create("t_libro", { f_titulo: { value: "Prueba", label: L } }, meta).entity;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = () => {
      throw Object.assign(new Error("disk I/O error"), { code: "ERR_SQLITE_ERROR", errcode: 10 });
    };
    const writes = [
      vi.spyOn(store, "create").mockImplementation(broken),
      vi.spyOn(store, "update").mockImplementation(broken),
      vi.spyOn(store, "merge").mockImplementation(broken),
      vi.spyOn(store, "applySchema").mockImplementation(broken),
      vi.spyOn(store, "moveType").mockImplementation(broken),
    ];
    try {
      for (const [method, path, body] of [
        ["POST", "/api/data/types/t_libro/rows", { values: { f_titulo: "Otra" } }],
        ["PUT", `/api/data/rows/${row.id}`, { values: { f_titulo: "Otra" } }],
        ["POST", "/api/data/types", { name: "Discos" }],
        ["POST", "/api/data/types/t_libro/fields", { name: "Sello", type: "text" }],
        ["PUT", "/api/data/types/t_libro/fields/f_paginas", { name: "Hojas" }],
        ["PUT", "/api/data/types/t_libro/parent", { parent: null }],
      ] as const)
        expect(await call(t, method, path, body), `${method} ${path}`).toEqual({
          status: 500,
          body: { error: "server" },
        });
      expect(log).toHaveBeenCalledTimes(6);
    } finally {
      for (const w of [...writes, log]) w.mockRestore();
    }
    // What is refused is still said as that.
    expect(
      await call(t, "POST", "/api/data/types/t_libro/rows", { values: { f_paginas: "muchas" } }),
    ).toMatchObject({ status: 400, body: { error: "bad-values" } });
  });

  it("a body that is no object in JSON is the request's fault (400), and one too long says so, to the MCP too", async () => {
    const t = await token();
    // Of its own: a key that has spoken to the MCP is good for nothing else (A-10).
    const assistant = await token("asistente-ejemplo");
    const post = async (path: string, body: string) => {
      const r = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${path === "/api/mcp" ? assistant : t}` },
        body,
      });
      return { status: r.status, body: await r.json() };
    };
    for (const body of ["{", "[]", "3", '"x"'])
      expect(await post("/api/data/types", body), body).toEqual({
        status: 400,
        body: { error: "bad-body" },
      });
    expect(await post("/api/mcp", "{")).toMatchObject({
      status: 400,
      body: { error: { code: -32700 } },
    });
    const long = JSON.stringify({ name: "x".repeat(8_000_000) });
    for (const path of ["/api/data/types", "/api/mcp"])
      expect(await post(path, long), path).toMatchObject({
        status: 413,
        body: { error: "too-large" },
      });
  });
});

describe("a widget with a view of his (task 336)", () => {
  const views = [
    {
      id: "v_leido",
      name: "Leídos",
      layout: "table",
      filter: [{ field: "f_estado", op: "is", value: "o_leido" }],
      sort: { field: "f_titulo" },
    },
  ];
  const ui = "/api/data/types/t_libro/row-ui";
  const path = "/api/data/types/t_libro/views/v_leido?tz=Europe%2FMadrid";
  const widget = { chart_id: "@view:t_libro:v_leido", size: "medium" };

  it("is made only of a view there is, and its first rows are asked by themselves", async () => {
    const t = await token();
    expect((await call(t, "GET", path)).body).toEqual({ error: "view-gone" });
    expect((await call(t, "POST", "/api/v1/widgets", widget)).body.error).toEqual({
      code: "invalid",
      message: "Esa vista ya no existe",
    });
    expect((await call(t, "PUT", ui, { views })).status).toBe(200);
    expect(await call(t, "POST", "/api/v1/widgets", widget)).toMatchObject({
      status: 201,
      body: widget,
    });
    const store = host.store(1);
    for (const [titulo, estado] of [
      ["Zama", "o_leido"],
      ["Aura", "o_leido"],
      ["Emma", "o_leyendo"],
    ])
      store.create(
        "t_libro",
        { f_titulo: { value: titulo, label: L }, f_estado: { value: estado, label: L } },
        { actor: "user" },
      );
    const { status, body } = await call(t, "GET", path);
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "Leídos", collection: "Libros" });
    const titles = (body.rows as { title: string }[]).map((r) => r.title);
    expect(titles.filter((x) => ["Zama", "Aura", "Emma"].includes(x))).toEqual(["Aura", "Zama"]);
    expect((await call(t, "GET", `${path}&had=${body.mark}`)).body).toEqual({
      mark: body.mark,
      same: true,
    });
    expect((await call(t, "GET", `${path}x`)).status).toBe(400);
  });

  // Told with every other change of the account's records, looked for every 4 s.
  const told = { timeout: 4 * timeouts().testTimeout };
  it(
    "a shared device gets none of it, and a view changed or deleted is told to the open widgets",
    told,
    async () => {
      const t = await token();
      await call(t, "PUT", ui, { views });
      const tv = await token("tele-de-la-vista");
      db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-de-la-vista'").run();
      expect(await call(tv, "GET", path)).toMatchObject({
        status: 403,
        body: { error: "personal-device-only" },
      });
      const stream = await fetch(`${base}/api/v1/events`, {
        headers: { authorization: `Bearer ${t}` },
      });
      const reader = (stream.body as ReadableStream<Uint8Array>).getReader();
      const next = async () => new TextDecoder().decode((await reader.read()).value);
      await next();
      // Its columns' widths are no widget's business.
      await call(t, "PUT", ui, { widths: { f_paginas: 90 } });
      await call(t, "PUT", ui, { views: [] });
      expect(await next()).toContain('"what":"records"');
      await reader.cancel();
      // The widget stays, for him to take away: it says that its view is gone.
      expect(await call(t, "GET", path)).toMatchObject({
        status: 404,
        body: { error: "view-gone" },
      });
      const { widgets } = (await call(t, "GET", "/api/v1/widgets")).body as {
        widgets: { chart_id: string }[];
      };
      expect(widgets.map((w) => w.chart_id)).toContain(widget.chart_id);
    },
  );
});
