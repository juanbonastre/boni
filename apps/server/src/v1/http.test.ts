import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "../agent.ts";
import { addUser, login, tokenHash } from "../auth.ts";
import { type Db, openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { type App, makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { MOVEMENT_COLUMNS, seed } from "../seed.test-util.ts";
import { withFirstCharts } from "./firstCharts.test-util.ts";
import { V1Store } from "./store.ts";

/** The Boni API v1 over HTTP, as the Boni apps call it, on invented money in the account's store. */
const PASSWORD = "una contraseña larga de ejemplo";
const example = (name: string) =>
  JSON.parse(readFileSync(new URL(`./golden/examples/${name}.json`, import.meta.url), "utf8"));
let dir: string;
let db: Db;
let host: AgentHost;
let store: UserStore;
let ids: Map<string, string>;
let app: App;
/** The server started over the same data. */
let start: () => App;
const servers: Server[] = [];
let base: string;
let pub: string;
let token: string;

async function listen(s: Server): Promise<string> {
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const call = (method: string, path: string, body?: unknown, auth = token) =>
  fetch(`${base}${path}`, {
    method,
    headers: auth ? { authorization: `Bearer ${auth}` } : {},
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const json = async (method: string, path: string, body?: unknown) => {
  const r = await call(method, path, body);
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
};
const movement = (date: string, amount: number, category: string, merchant: string) =>
  `---\ntype: movement\ndate: ${date}\namount: ${amount}\ncurrency: EUR\naccount: ing\ncategory: ${category}\nmerchant: "${merchant}"\nstatus: pendiente\nsource: banco\n---\n`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-v1-http-"));
  db = openDb(":memory:");
  addUser(db, "elena", PASSWORD);
  addUser(db, "sindatos", PASSWORD);
  // Accounts from before D-178 were born with charts of the money.
  for (const account of [1, 2]) withFirstCharts(new V1Store(db), account);
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  // The money as it came into Boni (never real notes), and a private collection the charts never count.
  ids = seed(
    store,
    [
      { key: "persona", name: "Persona", folder: "registros/personas/", thirdParty: true },
      { key: "categoria", name: "Categorías", folder: "registros/finanzas/categorias/" },
      {
        key: "movimiento",
        name: "Movimiento",
        folder: "registros/finanzas/movimientos/",
        sensitivity: "sensitive",
        fields: {
          date: "date",
          category: { type: "relation", to: "categoria" },
          people: { type: "relation", to: "persona", many: true },
          invited: { type: "relation", to: "persona", many: true },
          ...MOVEMENT_COLUMNS,
        },
      },
      { key: "nota", name: "Nota", folder: "" },
      { key: "privado", name: "Privado", folder: "private/", zone: "private" },
    ],
    {
      ...Object.fromEntries(
        ["comida/restaurante", "bebida/cafe", "ingreso/nomina"].map((c) => [
          `registros/finanzas/categorias/${c.replace("/", "-")}.md`,
          `---\nnombre: ${c}\n---\n\n# ${c}\n`,
        ]),
      ),
      "registros/personas/lucia-ferri.md":
        "---\ntype: person\nsummary: Amiga inventada\n---\n\n# Lucia Ferri\n",
      "registros/finanzas/movimientos/2026/10/2026-10-02-cafe.md": movement(
        "2026-10-02",
        -1.6,
        "bebida/cafe",
        "Bar Ejemplo",
      ),
      "registros/finanzas/movimientos/2026/10/2026-10-05-cena.md": movement(
        "2026-10-05",
        -30,
        "comida/restaurante",
        "Casa Inventada",
      ),
      "registros/finanzas/movimientos/2026/09/2026-09-10-cena.md": movement(
        "2026-09-10",
        -20,
        "comida/restaurante",
        "Casa Inventada",
      ),
      "private/finanzas.md":
        "---\ntype: movement\ndate: 2026-10-01\namount: -999\ncategory: bebida/cafe\n---\n",
    },
  );
  start = () =>
    makeApp({
      db,
      write: true,
      agent: host,
      key: randomBytes(32),
      feeds: new Feeds(async () => ""),
      guard: new LoginGuard({ perUser: 3, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
      tz: "Europe/Madrid",
      now: () => Date.UTC(2026, 9, 19, 10, 0),
    });
  app = start();
  base = await listen(serve(app, "tailnet"));
  pub = await listen(serve(app, "public"));
  const r = await call(
    "POST",
    "/api/v1/login",
    { user: "elena", password: PASSWORD, device: " Móvil de prueba " },
    "",
  );
  expect(r.status).toBe(200);
  const b = (await r.json()) as { token: string; user: string; device: string };
  expect(b).toMatchObject({ user: "elena", device: "Móvil de prueba" });
  token = b.token;
});

afterAll(async () => {
  app.close();
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the Boni API v1", () => {
  it("answers health, who you are and the errors with the first server's messages", async () => {
    expect(await (await fetch(`${base}/healthz`)).json()).toEqual({
      status: "ok",
      version: "0.5.0",
      api_version: "1",
      sources: { boni: "ok" },
    });
    expect(await json("GET", "/api/v1/me")).toEqual({
      status: 200,
      body: { user: "elena", device: "Móvil de prueba" },
    });
    const none = await call("GET", "/api/v1/me", undefined, "");
    expect([none.status, await none.json()]).toEqual([
      401,
      { error: { code: "unauthorized", message: "Falta la sesión: entra con tu usuario" } },
    ]);
    const old = await call("GET", "/api/v1/me", undefined, "token-inventado");
    expect([old.status, await old.json()]).toEqual([401, example("error")]);
    const bad = await call(
      "POST",
      "/api/v1/login",
      { user: "elena", password: "mala", device: "x" },
      "",
    );
    expect([bad.status, await bad.json()]).toEqual([
      401,
      { error: { code: "bad_login", message: "Usuario o contraseña incorrectos" } },
    ]);
    expect((await json("GET", "/api/v1/screens/no-existe")).body).toEqual({
      error: { code: "not_found", message: "No existe: no-existe" },
    });
  });

  it("is only on the tailnet: the public entry does not have it", async () => {
    expect((await fetch(`${pub}/healthz`)).status).toBe(404);
    const r = await fetch(`${pub}/api/v1/home`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(404);
  });

  it("serves the home, the capture form and the option lists", async () => {
    expect((await json("GET", "/api/v1/home")).body).toEqual(example("home"));
    const screen = (await json("GET", "/api/v1/screens/capture-expense")).body;
    expect(screen.components[0].fields.map((f: { id: string }) => f.id)).toContain("amount");
    expect((await json("GET", "/api/v1/options/people?q=luc")).body).toEqual({
      source: "people",
      options: [
        {
          value: ids.get("registros/personas/lucia-ferri.md"),
          label: "Lucia Ferri",
          hint: "Amiga inventada",
        },
      ],
    });
    expect(
      (await json("GET", "/api/v1/options/merchants")).body.options.map(
        (o: { value: string }) => o.value,
      ),
    ).toEqual(["Casa Inventada", "Bar Ejemplo"]);
    expect((await json("GET", "/api/v1/options/inventada")).status).toBe(404);
    expect((await json("GET", "/api/v1/options/people?limit=0")).status).toBe(422);
  });

  it("computes the charts from the account's movements (never a private collection)", async () => {
    const { status, body } = await json("GET", "/api/v1/charts/spending-by-category/data");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      chart_id: "spending-by-category",
      kind: "hbar",
      total: 31.6,
      stale: false,
      computed_at: "2026-10-19T12:00:00.000+02:00",
      // What it was made of (task 279): the money's three collections, at the store's version.
      version: expect.any(Number),
      reads: expect.arrayContaining(["t_movimiento"]),
    });
    const drill = (await json("GET", "/api/v1/charts/spending-by-category/data?drill=comida")).body;
    expect(drill.drill).toBe("comida");
    expect(drill.total).toBe(30);
    const preview = await json("POST", "/api/v1/charts/preview", {
      spec: { title: "x", kind: "number", period: { kind: "last_months", months: 2 } },
    });
    expect(preview.body.total).toBe(51.6);
    const wrong = await json("POST", "/api/v1/charts/preview", {
      spec: { title: "x", kind: "pastel", period: { kind: "all" } },
    });
    expect([wrong.status, wrong.body.error.code]).toEqual([422, "bad_request"]);
  });

  it("problem 459 · lists the movements one point of a chart's detail counts, as their collection shows them", async () => {
    const path = "/api/v1/charts/spending-by-category/rows?drill=comida&point=comida%2Frestaurante";
    const { status, body } = await json("GET", path);
    expect(status).toBe(200);
    expect(body).toMatchObject({ type: "t_movimiento", total: 1 });
    const cena = ids.get("registros/finanzas/movimientos/2026/10/2026-10-05-cena.md");
    expect(body.rows.map((r: { id: string }) => r.id)).toEqual([cena]);
    expect(Object.values(body.titles)).toContain("comida/restaurante");
    // From a month to its categories; one that counts nothing, a chart that is not there.
    const month = "/api/v1/charts/monthly-spending/rows?drill=2026-10&point=";
    expect((await json("GET", `${month}comida`)).body.total).toBe(1);
    expect((await json("GET", `${month}transporte`)).body.total).toBe(0);
    expect((await json("GET", "/api/v1/charts/nada/rows?point=comida")).status).toBe(404);
    // Whole rows are for a personal device, as in the collections' own routes.
    const trust = (t: string) => db.prepare("UPDATE devices SET trust = ?").run(t);
    trust("shared");
    expect((await json("GET", path)).status).toBe(403);
    trust("personal");
  });

  it("D-178 · a chart of any collection: an app from before that changes one leaves it of its collection, and what went is said by its code", async () => {
    expect((await json("GET", "/api/v1/charts/catalog")).body).toMatchObject({
      any: true,
      money: "t_movimiento",
    });
    const sent = {
      title: "Personas",
      kind: "number",
      collection: "t_persona",
      period: { kind: "all" },
    };
    const { status, body: made } = await json("POST", "/api/v1/charts", sent);
    expect([status, made]).toMatchObject([201, { collection: "t_persona", measure: "rows" }]);
    const path = `/api/v1/charts/${made.id}`;
    const data = (await json("GET", `${path}/data`)).body;
    expect(data).toMatchObject({ total: 1, reads: ["t_persona"], measure: "rows", unit: "" });
    expect((await json("GET", `${path}/rows`)).body.rows).toHaveLength(1);
    // What such an app does not know of it, it does not send.
    const { collection: _c, ...known } = made;
    const put = await json("PUT", path, { ...known, home: false });
    expect(put.body).toEqual({ ...made, home: false });
    const tried = await json("POST", "/api/v1/charts/preview", { spec: known });
    expect(tried.body).toMatchObject({ total: 1 });
    // Nor does it make one of the money of its copy.
    const copy = await json("POST", "/api/v1/charts", { ...known, id: "" });
    expect([copy.status, copy.body.error.code]).toEqual([422, "bad_request"]);
    const gone = async (more: object) =>
      (await json("POST", "/api/v1/charts/preview", { spec: { ...sent, ...more } })).body.error;
    expect(await gone({ collection: "t_nada" })).toMatchObject({ code: "collection_gone" });
    expect(await gone({ measure: "sum:f_nada" })).toMatchObject({ code: "column_gone" });
    expect((await json("DELETE", path)).status).toBe(200);
  });

  it("creates, orders and deletes charts; widgets follow their chart", async () => {
    const made = await json("POST", "/api/v1/charts", {
      title: "  Gasto del mes ",
      kind: "number",
      period: { kind: "this_month" },
      color: "#4ade80",
    });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ id: "gasto-del-mes", title: "Gasto del mes", home: true });
    const w = await json("POST", "/api/v1/widgets", { chart_id: "gasto-del-mes", size: "small" });
    expect([w.status, w.body]).toEqual([
      201,
      { id: "w-gasto-del-mes", chart_id: "gasto-del-mes", size: "small" },
    ]);
    // «Hoy» (task 325) takes a chart's place, and is none of the charts.
    const today = await json("POST", "/api/v1/widgets", { chart_id: "@today", size: "medium" });
    expect(today).toMatchObject({ status: 201, body: { chart_id: "@today", size: "medium" } });
    expect((await json("GET", "/api/v1/charts/@today")).status).toBe(404);
    expect((await json("DELETE", `/api/v1/widgets/${today.body.id}`)).status).toBe(204);
    expect((await json("POST", "/api/v1/widgets", { chart_id: "no-existe" })).body.error).toEqual({
      code: "invalid",
      message: "No existe la gráfica no-existe",
    });
    const order = await json("PUT", "/api/v1/charts/order", { ids: ["gasto-del-mes", "nada"] });
    expect(order.body.charts.map((c: { id: string }) => c.id)).toEqual([
      "gasto-del-mes",
      "spending-by-category",
      "monthly-spending",
      "eating-out",
    ]);
    const home = (await json("GET", "/api/v1/home")).body.components;
    expect(home[1]).toEqual({
      type: "chart_card",
      chart_id: "gasto-del-mes",
      title: "Gasto del mes",
      size: "small",
    });
    const gone = await json("DELETE", "/api/v1/charts/gasto-del-mes");
    expect(gone.status).toBe(200);
    expect((await json("GET", "/api/v1/widgets")).body).toEqual({ widgets: [] });
    expect((await json("GET", "/api/v1/charts/gasto-del-mes")).status).toBe(404);

    // Problem 111: what it answered puts it back as it was, in its place and on every widget; twice is once.
    for (let i = 0; i < 2; i++) {
      const back = await json("POST", "/api/v1/charts/restore", gone.body);
      expect([back.status, back.body]).toEqual([200, made.body]);
    }
    expect((await json("GET", "/api/v1/charts")).body.charts[0].id).toBe("gasto-del-mes");
    expect((await json("GET", "/api/v1/widgets")).body).toEqual({ widgets: [w.body] });
    // Only a chart that could be saved comes back.
    for (const bad of [
      { ...gone.body, position: -1 },
      { ...gone.body, widgets: [{ id: "w", size: "small", position: 0 }] },
      { ...gone.body, chart: { ...gone.body.chart, title: " " } },
    ])
      expect((await json("POST", "/api/v1/charts/restore", bad)).status).toBeGreaterThanOrEqual(
        400,
      );
    await json("DELETE", "/api/v1/charts/gasto-del-mes");
  });

  it("keeps shortcuts that fill only the form's fields", async () => {
    for (const sc of example("shortcuts").shortcuts) {
      const r = await json("POST", "/api/v1/shortcuts", { ...sc, id: "ignorado" });
      expect([r.status, r.body]).toEqual([201, sc]);
    }
    expect(
      (
        await json("POST", "/api/v1/shortcuts", {
          label: "x",
          screen: "capture-expense",
          values: { foo: 1 },
        })
      ).body.error.message,
    ).toBe("Campos que el formulario no tiene: foo");
    expect(
      (await json("POST", "/api/v1/shortcuts", { label: "x", screen: "home" })).body.error.message,
    ).toBe("La pantalla home no tiene formulario");
    expect(
      (
        await json("POST", "/api/v1/shortcuts", {
          label: "x",
          screen: "capture-expense",
          color: "#000000",
        })
      ).body.error.message,
    ).toBe("Color desconocido: #000000");
    const order = await json("PUT", "/api/v1/shortcuts/order", { ids: ["comida-con-pablo"] });
    expect(order.body.shortcuts.map((s: { id: string }) => s.id)).toEqual([
      "comida-con-pablo",
      "cafe",
    ]);
    expect((await json("DELETE", "/api/v1/shortcuts/cafe")).status).toBe(204);
  });

  it("A-61 · the live stream tells nothing more to a session closed from elsewhere: it ends (task 319)", async () => {
    const closed = login(db, "elena", PASSWORD, "tableta-ejemplo")?.token ?? "";
    const events = await fetch(`${base}/api/v1/events`, {
      headers: { authorization: `Bearer ${closed}` },
    });
    const reader = (events.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(closed));
    const { body } = await json("GET", "/api/v1/shortcuts");
    await json("PUT", "/api/v1/shortcuts/order", {
      ids: body.shortcuts.map((s: { id: string }) => s.id),
    });
    expect(await reader.read()).toEqual({ done: true, value: undefined });
  });

  it("writes a capture once, as the first server wrote it, and tells the live stream", async () => {
    const events = await fetch(`${base}/api/v1/events`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const reader = (events.body as ReadableStream<Uint8Array>).getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toBe(": connected\n\n");

    const req = example("action-request");
    const ok = await json("POST", "/api/v1/actions", req);
    expect(ok.body).toEqual(example("action-result-ok"));
    // A record of Movimiento with the capture's values, titled by its concept alone (problem 308); the person by the
    // name this (older) request gives her, as her record.
    const made = () =>
      store.list("t_movimiento").filter((s) => s.entity.values.f_title === "Menu con Lucia");
    expect(made()).toHaveLength(1);
    expect(made()[0]?.entity.values).toMatchObject({
      f_amount: -12.5,
      f_people: [ids.get("registros/personas/lucia-ferri.md")],
      f_created: "2026-10-12",
    });
    expect(made()[0]?.labels.f_amount?.integrity).toBe("user");
    // Marked as every other movement is, so a filter by «type» finds it (problem 306).
    const kinds = store.list("t_movimiento").map((s) => s.entity.values.f_type);
    expect(new Set(kinds)).toEqual(new Set(["movement"]));
    // The capture is told at once; that a record changed, by an event of its own that older apps leave alone.
    let event = "";
    while (!event.startsWith("event: changed"))
      event = new TextDecoder().decode((await reader.read()).value);
    expect(event).toMatch(/^event: changed\ndata: \{"what":"data","at":"[^"]+"\}\n\n$/);
    await reader.cancel();

    // Sent again (an offline queue): the same answer, no second entry.
    expect(
      (await json("POST", "/api/v1/actions", { ...req, client_id: req.client_id.toUpperCase() }))
        .body,
    ).toEqual(example("action-result-ok"));
    expect(made()).toHaveLength(1);
    // The account it was paid with is this device's default from now on.
    const account = (
      await json("GET", "/api/v1/screens/capture-expense")
    ).body.components[0].fields.find((f: { id: string }) => f.id === "account");
    expect(account.default).toBe("revolut");
    // The same capture again with another id: a new entry next to it, never over it.
    const again = await json("POST", "/api/v1/actions", {
      ...req,
      client_id: "1f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21",
    });
    expect(again.body.message).toBe("Guardado: Menu con Lucia, 12,50 €");
    expect(made()).toHaveLength(2);
  });

  it("refuses an invalid capture without keeping it, so it can be sent again", async () => {
    const id = "2f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21";
    const bad = await json("POST", "/api/v1/actions", {
      action: "expenses.capture",
      client_id: id,
      values: { amount: 0 },
    });
    expect(bad.body).toEqual(example("action-result-invalid"));
    const good = await json("POST", "/api/v1/actions", {
      action: "expenses.capture",
      client_id: id,
      values: { amount: "3,2", account: "efectivo", category: "bebida/cafe", concept: "Café" },
    });
    expect(good.body).toMatchObject({ status: "ok", message: "Guardado: Café, 3,20 €" });
    expect(
      (await json("POST", "/api/v1/actions", { action: "otra.cosa", client_id: id, values: {} }))
        .body,
    ).toEqual({
      status: "error",
      message: "Accion desconocida: otra.cosa",
      field_errors: {},
      navigate: null,
    });
    expect(
      (
        await json("POST", "/api/v1/actions", {
          action: "expenses.capture",
          client_id: "no-uuid",
          values: {},
        })
      ).status,
    ).toBe(422);
    for (const replaces of ["x", ["no-uuid"], [null]])
      expect(
        (
          await json("POST", "/api/v1/actions", {
            action: "expenses.capture",
            client_id: id,
            values: {},
            replaces,
          })
        ).status,
      ).toBe(422);
  });

  it("task 332 · captures still waiting as the server starts: one it had written is not written twice, one of a renamed category is written, one of a deleted one is given back", async () => {
    const send = (client_id: string, category: string, concept: string) =>
      json("POST", "/api/v1/actions", {
        action: "expenses.capture",
        client_id,
        values: { amount: 7, account: "efectivo", category, concept },
      });
    const made = (title: string) =>
      store.list("t_movimiento").filter((s) => s.entity.values.f_title === title);
    const [written, renamed, gone] = ["a", "b", "c"].map(
      (x) => `${x}f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21`,
    ) as [string, string, string];
    for (const [id, name] of [
      [renamed, "Pendiente uno"],
      [gone, "Pendiente dos"],
    ] as const)
      expect((await send(id, "bebida/cafe", name)).body.status).toBe("ok");
    expect((await send(written, "bebida/cafe", "Escrito")).body.status).toBe("ok");
    // As the server left them, had it stopped before writing two of them, and just after writing the other.
    const lost = ["Pendiente uno", "Pendiente dos"].flatMap((n) => made(n).map((s) => s.entity.id));
    for (const id of lost) store.remove(id, { actor: "user" });
    store.purge(lost, { actor: "user" });
    const wait = db.prepare(
      "UPDATE v1_captures SET status = 'queued', result = NULL, request = replace(request, 'bebida/cafe', ?) WHERE client_id = ?",
    );
    const label = { integrity: "user", confidentiality: "private", sources: [] } as never;
    const named = (value: string) => ({ f_nombre: { value, label } });
    const meta = { actor: "user", device: "prueba" } as const;
    const category = store.create("t_categoria", named("viaje/tren"), meta).entity.id;
    store.update(category, named("viaje/metro"), meta);
    wait.run("bebida/cafe", written);
    wait.run("viaje/tren", renamed);
    wait.run("viaje/avion", gone);
    start().close();
    expect(made("Escrito")).toHaveLength(1);
    const [late, ...more] = made("Pendiente uno");
    expect(more).toEqual([]);
    expect(Object.values(late?.entity.values ?? {})).toContain(category);
    expect(made("Pendiente dos")).toHaveLength(0);
    const { refused } = (await json("GET", "/api/v1/actions/refused")).body;
    expect(refused).toMatchObject([
      { request: { client_id: gone }, field_errors: { category: expect.any(String) } },
    ]);
    expect((await json("DELETE", `/api/v1/actions/${gone}`)).status).toBe(200);
    expect((await json("GET", "/api/v1/actions/refused")).body).toEqual({ refused: [] });
  });

  it("an account without movements in Boni logs in but has no data here", async () => {
    const r = await call(
      "POST",
      "/api/v1/login",
      { user: "sindatos", password: PASSWORD, device: "" },
      "",
    );
    const b = (await r.json()) as { token: string; device: string };
    expect(b.device).toBe("equipo");
    const data = await fetch(`${base}/api/v1/charts/monthly-spending/data`, {
      headers: { authorization: `Bearer ${b.token}` },
    });
    expect([data.status, await data.json()]).toEqual([
      503,
      {
        error: {
          code: "source_unavailable",
          message: "No se puede llegar a los datos ahora mismo",
        },
      },
    ]);
    const logout = await fetch(`${base}/api/v1/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${b.token}` },
    });
    expect(logout.status).toBe(204);
    // What the browser kept of the session (its images, problem 165) goes with it.
    expect(logout.headers.get("clear-site-data")).toBe('"cache"');
    // That session is over at once, and no other.
    expect((await call("GET", "/api/v1/me", undefined, b.token)).status).toBe(401);
    expect((await call("GET", "/api/v1/me")).status).toBe(200);
  });
});
