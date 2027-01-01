import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, leaf, ToolRegistry } from "@boni/agent";
import { label, newId } from "@boni/entities";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACTIONS, handStore } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { notesInTree } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import type { Mails } from "./mail.ts";
import { MailError } from "./mailSettings.ts";

/**
 * «Mis datos» and the pages by the owner's hand (`ROUTE_RUNS`, docs/sistema.md §4.1, task 95): renaming, moving and deleting
 * a collection, taking a column out, moving a record and deleting a page run their action, over HTTP by ids as the app
 * calls them. Each answers what it always did, and is written in the log as his own change from his device.
 */
const SIGN_IN = "una contraseña larga de ejemplo";
const DEVICE = "portatil-ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
/** What an answer carries, of what these tests take from one. */
type Body = { id: string; error: string; row: { id: string }; page: { id: string } };
let call: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: Body }>;
const apps: { app: App; server: Server }[] = [];

async function signedIn(actions?: ToolRegistry, mails?: unknown): Promise<typeof call> {
  const app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
    ...(actions ? { actions } : {}),
    ...(mails ? { mails: mails as Mails } : {}),
  });
  const server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  apps.push({ app, server });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: SIGN_IN, device: DEVICE }),
  });
  const { token } = (await r.json()) as { token: string };
  return async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Body };
  };
}
const store = () => host.store(1);
const T = "/api/data/types";
const make = async (name: string, parent?: string): Promise<string> =>
  (await call("POST", T, { name, ...(parent ? { parent } : {}) })).body.id;
const column = async (type: string, body: object): Promise<string> =>
  (await call("POST", `${T}/${type}/fields`, body)).body.id;
const titleOf = (type: string) => store().schema().types[type]?.titleField as string;
const row = async (type: string, values: Record<string, unknown>): Promise<string> =>
  (await call("POST", `${T}/${type}/rows`, { values })).body.row.id;
/** Who the last change to something is written as. */
const lastBy = (target: string) => {
  const op = store()
    .log({ target })
    .sort((a, b) => b.seq - a.seq)[0];
  return op && { actor: op.actor, device: op.device, by: op.by, run: op.run };
};
const HIS = { actor: "user", device: DEVICE };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-hand-routes-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", SIGN_IN);
  const planner = fakePlanner([]);
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  call = await signedIn();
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

const refused = async (
  method: string,
  path: string,
  body: unknown,
  status: number,
  error: object,
) =>
  expect(await call(method, path, body), `${method} ${path} ${JSON.stringify(body)}`).toEqual({
    status,
    body: error,
  });

describe("the owner's hand on his collections and pages runs their action (ROUTE_RUNS, task 95)", () => {
  it("renaming a collection", async () => {
    const id = await make("Discos");
    await make("Películas");
    const path = `${T}/${id}/name`;
    await refused("PUT", path, { name: "  " }, 400, { error: "bad-body" });
    await refused("PUT", path, { name: 7 }, 400, { error: "bad-body" });
    await refused("PUT", path, {}, 400, { error: "bad-body" });
    await refused("PUT", path, { name: "a".repeat(81) }, 400, { error: "too-long" });
    await refused("PUT", path, { name: "peliculas" }, 409, { error: "taken" });
    await refused("PUT", `${T}/${newId("t")}/name`, { name: "Otra" }, 404, { error: "not-found" });
    await refused("PUT", `${T}/correo/name`, { name: "Otra" }, 404, { error: "not-found" });
    expect(await call("PUT", path, { name: " <b>Vinilos</b> " })).toEqual({
      status: 200,
      body: {},
    });
    const t = store().schema().types[id];
    expect(t?.name).toBe("<b>Vinilos</b>");
    expect(t?.label).toEqual(label("user", "personal", [{ kind: "user-edit", id: DEVICE }]));
    expect(lastBy(id)).toMatchObject(HIS);
  });

  it("IN-38 · a collection asked with its columns is made whole at once, or not at all", async () => {
    const made = await call("POST", T, {
      name: "Consumo de luz",
      title: "Tarifa",
      columns: [
        { name: "Día", type: "date" },
        { name: "kWh", type: "number" },
      ],
    });
    expect(made.status).toBe(200);
    const def = store().schema().types[made.body.id];
    expect(def?.fields.map((f) => [f.name, f.type])).toEqual([
      ["Tarifa", "text"],
      ["Día", "date"],
      ["kWh", "number"],
    ]);
    const before = Object.keys(store().schema().types).length;
    for (const [columns, code] of [
      [
        [
          { name: "Día", type: "date" },
          { name: "día", type: "text" },
        ],
        "column-taken",
      ],
      [[{ name: "Tarifa", type: "text" }], "column-taken"],
      [[{ name: "Casa", type: "relation" }], "column-type"],
      [[{ name: " ", type: "text" }], "bad-body"],
      [[{ type: "text" }], "bad-body"],
      ["Día", "bad-body"],
      [Array.from({ length: 61 }, (_, i) => ({ name: `c${i}`, type: "text" })), "bad-body"],
    ] as const) {
      const r = await call("POST", T, { name: "Otra de luz", title: "Tarifa", columns });
      expect([r.status >= 400, r.body.error], JSON.stringify(columns).slice(0, 60)).toEqual([
        true,
        code,
      ]);
    }
    expect(Object.keys(store().schema().types)).toHaveLength(before);
  });
  it("moving a collection inside another, and back to the top", async () => {
    const [mother, daughter] = [await make("Medios"), await make("Revistas")];
    const path = `${T}/${daughter}/parent`;
    await refused("PUT", path, {}, 400, { error: "bad-body" });
    await refused("PUT", path, { parent: newId("t") }, 400, { error: "bad-body" });
    await refused("PUT", path, { parent: daughter }, 400, { error: "bad-body" });
    await refused("PUT", `${T}/${newId("t")}/parent`, { parent: null }, 404, {
      error: "not-found",
    });
    // Why it does not fit is said whole, for the app to explain it.
    await column(mother, { name: "Nota", type: "number" });
    const nota = await column(daughter, { name: "Nota", type: "text" });
    await refused("PUT", path, { parent: mother }, 409, {
      error: "columns-differ",
      why: "kind",
      column: "Nota",
      at: "Revistas",
      other: "Nota",
      into: "Medios",
    });
    expect((await call("DELETE", `${T}/${daughter}/fields/${nota}`)).status).toBe(200);
    expect(await call("PUT", path, { parent: mother })).toEqual({ status: 200, body: {} });
    expect(store().schema().types[daughter]?.parent).toBe(mother);
    expect(lastBy(daughter)).toMatchObject(HIS);
    expect(await call("PUT", path, { parent: null })).toEqual({ status: 200, body: {} });
    expect(store().schema().types[daughter]?.parent).toBeUndefined();
  });

  it("deleting a collection, only when it is empty", async () => {
    const mother = await make("Cocina");
    const inside = await make("Recetas", mother);
    await refused("DELETE", `${T}/${mother}`, undefined, 409, {
      error: "not-empty",
      inside: ["Recetas"],
    });
    const plato = await row(inside, { [titleOf(inside)]: "Sopa inventada" });
    await refused("DELETE", `${T}/${inside}`, undefined, 409, { error: "not-empty" });
    await call("DELETE", `/api/data/rows/${plato}`);
    expect(await call("DELETE", `${T}/${inside}`)).toEqual({ status: 200, body: {} });
    expect(store().schema().types[inside]?.archived).toBe(true);
    expect(lastBy(inside)).toMatchObject(HIS);
    await refused("DELETE", `${T}/${inside}`, undefined, 404, { error: "not-found" });
  });

  it("taking a column out", async () => {
    const id = await make("Plantas");
    const riego = await column(id, { name: "Riego", type: "text" });
    const path = `${T}/${id}/fields`;
    await refused("DELETE", `${path}/${titleOf(id)}`, undefined, 400, { error: "bad-body" });
    await refused("DELETE", `${path}/${newId("f")}`, undefined, 404, { error: "not-found" });
    await refused("DELETE", `${T}/${newId("t")}/fields/${riego}`, undefined, 404, {
      error: "not-found",
    });
    expect(await call("DELETE", `${path}/${riego}`)).toEqual({ status: 200, body: {} });
    expect(lastBy(id)).toMatchObject(HIS);
    await refused("DELETE", `${path}/${riego}`, undefined, 404, { error: "not-found" });
  });

  it("moving a record to another collection", async () => {
    const [from, to] = [await make("Ideas"), await make("Proyectos caseros")];
    const nota = await column(from, { name: "Detalle", type: "text" });
    const id = await row(from, { [titleOf(from)]: "Estantería", [nota]: "De pino" });
    const path = `/api/data/rows/${id}/type`;
    await refused("PUT", path, { type: newId("t") }, 400, { error: "bad-body" });
    await refused("PUT", path, {}, 400, { error: "bad-body" });
    await refused("PUT", `/api/data/rows/${newId("e")}/type`, { type: to }, 404, {
      error: "not-found",
    });
    expect(await call("PUT", path, { type: to })).toEqual({
      status: 200,
      body: { left: ["Detalle"] },
    });
    expect(store().get(id)?.entity.type).toBe(to);
    expect(lastBy(id)).toMatchObject(HIS);
    const plain = await row(from, { [titleOf(from)]: "Mesa" });
    expect(await call("PUT", `/api/data/rows/${plain}/type`, { type: to })).toEqual({
      status: 200,
      body: {},
    });
    await call("DELETE", `/api/data/rows/${id}`);
    // In the trash it is not there, wherever it was to go; a page is no collection's record.
    for (const type of [from, newId("t"), undefined])
      await refused("PUT", path, { type }, 404, { error: "not-found" });
    const { page } = (await call("POST", "/api/pages", { title: "Una página" })).body;
    await refused("PUT", `/api/data/rows/${page.id}/type`, { type: newId("t") }, 404, {
      error: "not-found",
    });
  });

  it("moving a record that has something closed to the models: the owner's hand does, no run does", async () => {
    const [from, to] = [await make("Diario"), await make("Recuerdos")];
    const id = await row(from, {});
    const closed = { ...label("user", "personal", []), noModel: true as const };
    store().update(id, { [titleOf(from)]: { value: "Algo", label: closed } }, { actor: "user" });
    const move = ACTIONS.get("entities.move");
    const by = label("model", "personal", []);
    const asRun = () =>
      move?.run(
        {
          store: handStore(store()),
          service: { store: store(), meta: { actor: "agent", run: "r_ejemplo" } },
        } as never,
        { id: leaf(id, by), type: leaf(to, by) },
        by,
      );
    expect(asRun).toThrow("not-writable");
    expect(await call("PUT", `/api/data/rows/${id}/type`, { type: to })).toEqual({
      status: 200,
      body: {},
    });
    expect(store().get(id)?.entity.type).toBe(to);
  });

  it("deleting a page", async () => {
    const { page } = (await call("POST", "/api/pages", { title: "Viaje de ejemplo" })).body;
    const gone = await call("DELETE", `/api/pages/${page.id}`);
    expect(gone).toEqual({ status: 200, body: { seq: store().version() } });
    expect(lastBy(page.id)).toMatchObject({ actor: "system", by: "system", device: DEVICE });
    await refused("DELETE", `/api/pages/${page.id}`, undefined, 404, { error: "not-found" });
  });

  it("without the list of actions the policy refuses each one, and nothing changes", async () => {
    const id = await make("Herramientas");
    const f = await column(id, { name: "Marca", type: "text" });
    const r = await row(id, { [titleOf(id)]: "Martillo" });
    const { page } = (await call("POST", "/api/pages", { title: "Taller" })).body;
    const none = await signedIn(new ToolRegistry().freeze());
    const at = store().version();
    for (const [method, path, body] of [
      ["PUT", `${T}/${id}/name`, { name: "Útiles" }],
      ["PUT", `${T}/${id}/parent`, { parent: null }],
      ["DELETE", `${T}/${id}/fields/${f}`, undefined],
      ["PUT", `/api/data/rows/${r}/type`, { type: id }],
      ["DELETE", `${T}/${id}`, undefined],
      ["DELETE", `/api/pages/${page.id}`, undefined],
    ] as const)
      expect(await none(method, path, body), path).toEqual({
        status: 403,
        body: { error: "policy", rule: "P0" },
      });
    expect(store().version()).toBe(at);
  });

  it("D-153 · what a page still open says of a collection deleted meanwhile never reaches the one made after it with its name", async () => {
    const old = await make("Lecturas");
    const estado = await column(old, { name: "Estado", type: "text" });
    await call("DELETE", `${T}/${old}`);
    const now = await make("Lecturas");
    await column(now, { name: "Estado", type: "text" });
    const at = store().version();
    for (const [method, path, body] of [
      ["PUT", `${T}/${old}/name`, { name: "Leído" }],
      ["PUT", `${T}/${old}/tree`, { notes: true }],
      ["PUT", `${T}/${old}/roles`, { roles: { place: estado } }],
      ["DELETE", `${T}/${old}/fields/${estado}`, undefined],
      ["DELETE", `${T}/${old}`, undefined],
    ] as const)
      expect((await call(method, path, body)).status, path).toBe(404);
    expect(store().version()).toBe(at);
    const def = store().schema().types[now];
    expect(def?.archived).toBeFalsy();
    expect(notesInTree(store(), def as never)).toBe(false);
    // Nor is a name taken for an id, whatever the name.
    const odd = await make("Constructor");
    for (const [method, path] of [
      ["DELETE", `${T}/constructor`],
      ["DELETE", `${T}/constructor/fields/f`],
      ["DELETE", `${T}/lecturas`],
    ] as const)
      await refused(method, path, undefined, 404, { error: "not-found" });
    expect(store().schema().types[odd]?.archived).toBeFalsy();
    // The same of a column: the one deleted is not the one made after it.
    const uno = await column(now, { name: "Autor", type: "text" });
    await call("DELETE", `${T}/${now}/fields/${uno}`);
    const dos = await column(now, { name: "Autor", type: "text" });
    await refused("DELETE", `${T}/${now}/fields/${uno}`, undefined, 404, { error: "not-found" });
    expect(
      store()
        .schema()
        .types[now]?.fields.find((x) => x.id === dos)?.archived,
    ).toBeFalsy();
  });
});

describe("the owner's hand on his mailbox runs its action (ROUTE_RUNS, task 95)", () => {
  /** A mailbox that notes what it is asked. */
  const mailbox = () => {
    const asked: unknown[] = [];
    const box = { configured: true, reviewOff: false, refuses: "", view: { on: true, user: "x" } };
    return {
      asked,
      box,
      mails: {
        view: () =>
          box.configured
            ? { ...box.view, collections: [], state: { lastCheck: 0, lastError: null, count: 0 } }
            : null,
        readingCollections: () => null,
        check: async (...a: unknown[]) => void asked.push(["check", ...a]),
        reviewOff: () => box.reviewOff,
        reviewNow: async (...a: unknown[]) => void asked.push(["review", ...a]),
        reread: async (...a: unknown[]) => {
          asked.push(["reread", ...a]);
          return { mails: 4, withdrawn: 2 };
        },
        proposeFor: async (...a: unknown[]) => {
          if (box.refuses) throw new MailError(box.refuses);
          asked.push(["propose", ...a]);
          return { n: 1, already: 0, decided: 2, asks: 0 };
        },
      },
    };
  };

  it("bringing mail, reviewing the guide, reading days again and one mail: each asks the mailbox once, and answers as always", async () => {
    const { asked, box, mails } = mailbox();
    const on = await signedIn(undefined, mails);
    const mail = mails.view();
    expect(await on("POST", "/api/mail/check", {})).toEqual({ status: 200, body: { mail } });
    expect(await on("POST", "/api/mail/review", {})).toEqual({ status: 200, body: { mail } });
    expect(await on("POST", "/api/mail/reread", { days: 14 })).toEqual({
      status: 200,
      body: { mails: 4, withdrawn: 2 },
    });
    await on("POST", "/api/mail/reread", {});
    await on("POST", "/api/mail/reread", { days: 45 });
    const id = await row(await make("Cartas"), {});
    const answer = { proposals: 1, already: 0, decided: 2 };
    expect(await on("POST", "/api/mail/propose", { id })).toEqual({ status: 200, body: answer });
    await on("POST", "/api/mail/propose", { id, again: true });
    expect(asked).toEqual([
      ["check", 1],
      ["review", 1],
      ["reread", 1, 14],
      ["reread", 1, 7],
      ["reread", 1, 30],
      ["propose", 1, id, false],
      ["propose", 1, id, true],
    ]);

    // Refused as always, and nothing asked.
    asked.length = 0;
    const no = async (path: string, body: object, status: number, error: string) =>
      expect(await on("POST", path, body), path).toEqual({ status, body: { error } });
    await no("/api/mail/propose", { id: newId("e") }, 404, "not-found");
    box.refuses = "agent-off";
    await no("/api/mail/propose", { id }, 503, "agent-off");
    box.refuses = "flow-off";
    await no("/api/mail/propose", { id }, 409, "flow-off");
    box.reviewOff = true;
    await no("/api/mail/review", {}, 409, "review-off");
    box.configured = false;
    for (const x of ["check", "review", "reread"])
      await no(`/api/mail/${x}`, {}, 404, "not-configured");
    expect(asked).toEqual([]);
  });

  it("without the list of actions the policy refuses each one, and the mailbox is not asked", async () => {
    const { asked, mails } = mailbox();
    const none = await signedIn(new ToolRegistry().freeze(), mails);
    for (const x of ["check", "review", "reread", "propose"])
      expect(await none("POST", `/api/mail/${x}`, { id: "e_x" }), x).toEqual({
        status: 403,
        body: { error: "policy", rule: "P0" },
      });
    expect(asked).toEqual([]);
  });
});
