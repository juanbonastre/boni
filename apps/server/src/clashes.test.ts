import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StepFault } from "@boni/automations";
import { label } from "@boni/entities";
import { issueSession } from "@boni/identity";
import type { UserStore } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { chainOfRun } from "./automations/calls.ts";
import { lookAtChanges } from "./automations/changes.ts";
import { storeCollections } from "./automations/collections.ts";
import { made, ok, type StepSpec, ZONE } from "./automations/run.test-util.ts";
import { runsOf, settled } from "./automations/runs.ts";
import { offerClashes, TAKE_OTHER } from "./clashes.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { type AsideRead, mcpAnswer, mcpRead } from "./mcp.ts";
import { seed } from "./seed.test-util.ts";

/** Several who write one record over the server (docs/datos.md DT-15, DT-16), with invented data only. */
const PASSWORD = "una contraseña larga de ejemplo";
const RUN = label("user", "personal", [{ kind: "user-edit", id: "automation:a_ejemplo" }]);
let dir: string;
let db: Db;
let host: AgentHost;
let app: App;
let http: HttpServer;
let store: UserStore;
let base = "";
let mine = "";
let assistant = "";
const T = "t_tarea";
let F: Record<string, string> = {};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-clashes-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "ana", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  seed(
    store,
    [
      {
        key: "tarea",
        name: "Tareas",
        folder: "",
        fields: {
          dia: "date",
          horas: "number",
          lugar: "text",
          estado: { type: "select", options: ["Abierta", "Hecha"] },
        },
      },
    ],
    { "una.md": "---\ndia: 2027-01-10\nhoras: 1\nlugar: Aula\nestado: Abierta\n---\nUna.\n" },
  );
  const def = store.schema().types[T];
  F = Object.fromEntries((def?.fields ?? []).map((f) => [f.key, f.id]));
  F.titulo = def?.titleField ?? "";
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
  mine = issueSession(db, "ana", "portatil", { listener: "tailnet" })?.token as string;
  assistant = issueSession(db, "ana", "asistente", { listener: "tailnet" })?.token as string;
});

afterAll(async () => {
  http.closeAllConnections();
  await new Promise((r) => http.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, path: string, body?: unknown, t = mine) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}
async function mcp(name: string, args: Record<string, unknown>) {
  const r = await call(
    "POST",
    "/api/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    assistant,
  );
  const res = r.body.result as { content: { text: string }[]; isError: boolean };
  const text = res.content[0]?.text ?? "";
  return { error: res.isError, text, json: res.isError ? null : JSON.parse(text) };
}
interface Waiting {
  id: string;
  tool: string;
  view: {
    title: string;
    rows: { arg: string; value: unknown; detail?: string }[];
    clash?: { who: string; name?: string; kept: { arg: string; value: unknown }[] };
  };
}
const waiting = async () =>
  ((await call("GET", "/api/agent/proposals")).body.proposals as Waiting[]).filter(
    (p) => p.tool === TAKE_OTHER,
  );
let n = 0;
/** A task of its own for each test. */
const task = () =>
  store.create(
    T,
    {
      [F.titulo as string]: { value: `Tarea ${++n}`, label: RUN },
      [F.dia as string]: { value: "2027-01-10", label: RUN },
      [F.lugar as string]: { value: "Aula", label: RUN },
      $body: { value: "Primera línea.\n\nSegunda línea.", label: RUN },
    },
    { actor: "user", device: "portatil" },
  ).entity;
const put = (id: string, values: Record<string, unknown>, was?: Record<string, unknown[]>) =>
  call("PUT", `/api/data/rows/${id}`, { values, ...(was ? { was } : {}) });
/** An automation's run as its steps write: over the rows it read. */
const run = (id: string, automation = "a_ejemplo") => {
  store.journal.createAutomationRun({
    id,
    automation,
    version: 1,
    test: false,
    state: "running",
    trigger: "Inicio",
    fields: "{}",
    startedBy: "user",
    device: null,
    retryOf: null,
    at: Date.now(),
    started: Date.now(),
    doc: null,
  });
  return storeCollections(store, {
    actor: "agent",
    device: null,
    zone: "Europe/Madrid",
    own: RUN,
    run: id,
  });
};
const now = (id: string, f: string) => store.get(id)?.entity.values[F[f] as string] ?? null;

describe("two who change one record at once", () => {
  it("DT-15 · the title changed by hand while an automation changes the date: both stay, whichever came first", async () => {
    const e = task();
    const c = run("r1");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    expect((await put(e.id, { [F.titulo as string]: "A mano" })).status).toBe(200);
    await c.apply({ kind: "update", row: read.origin, fields: { dia: "2027-02-01" } }, {});
    expect([now(e.id, "titulo"), now(e.id, "dia")]).toEqual(["A mano", "2027-02-01"]);
    // The other order: the app's row is the one from before the automation wrote.
    const again = await c.get("tarea", e.id);
    if (!again?.origin) throw new Error("no row");
    await c.apply({ kind: "update", row: again.origin, fields: { dia: "2027-03-01" } }, {});
    const r = await put(
      e.id,
      { [F.titulo as string]: "Otra vez" },
      { [F.titulo as string]: ["A mano"] },
    );
    expect(r.status).toBe(200);
    expect([now(e.id, "titulo"), now(e.id, "dia")]).toEqual(["Otra vez", "2027-03-01"]);
    expect(await waiting()).toEqual([]);
  });

  it("DT-16 · D-88 · the same field: the person's stays in both orders, and the automation's waits in the Bandeja, once", async () => {
    const e = task();
    const c = run("r2");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    const lugar = F.lugar as string;
    await put(e.id, { [lugar]: "En casa" });
    const change = { kind: "update" as const, row: read.origin, fields: { lugar: "Biblioteca" } };
    await c.apply(change, {});
    expect(now(e.id, "lugar")).toBe("En casa");
    const [p, ...more] = await waiting();
    expect(more).toEqual([]);
    expect(p?.view.clash).toMatchObject({ who: "automation:a_ejemplo" });
    expect(p?.view.clash?.kept).toMatchObject([{ arg: "values.lugar", value: "En casa" }]);
    expect(p?.view.rows.find((r) => r.arg === "values.lugar")?.value).toBe("Biblioteca");
    // Asked once: the same change again, while it waits and once refused, adds nothing.
    await c.apply(change, {});
    expect(await waiting()).toHaveLength(1);
    expect((await call("POST", `/api/agent/proposals/${p?.id}/reject`, {})).status).toBe(200);
    await c.apply(change, {});
    expect(await waiting()).toEqual([]);
    expect(now(e.id, "lugar")).toBe("En casa");
    // The other order: the automation wrote first, and the app did not know.
    const other = task();
    const row = await c.get("tarea", other.id);
    if (!row?.origin) throw new Error("no row");
    await c.apply({ kind: "update", row: row.origin, fields: { lugar: "Patio" } }, {});
    expect((await put(other.id, { [lugar]: "Salón" }, { [lugar]: ["Aula"] })).status).toBe(200);
    expect(now(other.id, "lugar")).toBe("Salón");
    const [q] = await waiting();
    expect(q?.view.rows.find((r) => r.arg === "values.lugar")?.value).toBe("Patio");
    expect((await call("POST", `/api/agent/proposals/${q?.id}/accept`, {})).status).toBe(200);
    expect(now(other.id, "lugar")).toBe("Patio");
    expect(await waiting()).toEqual([]);
  });

  it("DT-16 AU-113 · an automation's value accepted in the Bandeja goes on being its own, whoever wrote first: it does not start it again", async () => {
    const lugar = F.lugar as string;
    const c = run("r_suyo");
    const chain = () => {
      const last = store.changes({ after: store.version() - 1, limit: 1 }).changes[0];
      return chainOfRun(store, last?.run ?? null).chain;
    };
    for (const first of ["person", "automation"]) {
      const e = task();
      const read = await c.get("tarea", e.id);
      if (!read?.origin) throw new Error("no row");
      const change = { kind: "update", row: read.origin, fields: { lugar: "Patio" } } as const;
      if (first === "automation") await c.apply(change, {});
      await put(e.id, { [lugar]: "Salón" }, { [lugar]: ["Aula"] });
      expect(chain()).toEqual([]);
      if (first === "person") await c.apply(change, {});
      const [q] = await waiting();
      expect((await call("POST", `/api/agent/proposals/${q?.id}/accept`, {})).status).toBe(200);
      expect(now(e.id, "lugar")).toBe("Patio");
      expect(chain(), first).toEqual(["a_ejemplo"]);
    }
  });

  it("DT-16 AU-113 · «Poner lo suyo» starts the others that hear that field, once, and never the one whose value it is", async () => {
    const lugar = F.lugar as string;
    const hears: StepSpec[] = [
      ["Cambia", "change", { collection: "tarea", on: ["updated"], fields: [{ field: "lugar" }] }],
      ["Avisar", "notify", { text: "Cambió", mode: "all" }],
    ];
    // Made before them: a change of a row just made would be one more of its making.
    const e = task();
    const [own, other] = [1, 2].map(() => {
      const a = made(store, hears, { at: Date.now() });
      ok(a.publish(Date.now()));
      return a.id;
    }) as [string, string];
    // They hear what comes after the moment they were published.
    await new Promise((r) => setTimeout(r, 5));
    // Looked at when the row has been still for long enough, one start at a time.
    let later = 0;
    const started = async () => {
      later += 70_000;
      for (let i = 0; i < 4; i++) {
        await Promise.all(lookAtChanges(store, { now: Date.now() + later + i, zone: ZONE }));
        await settled(store);
      }
      return [own, other].map(
        (a) => ok(runsOf(store, a, {})).runs.filter((r) => r.startedBy === "change").length,
      );
    };
    const c = run("r_propio", own);
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [lugar]: "Salón" });
    await c.apply({ kind: "update", row: read.origin, fields: { lugar: "Patio" } }, {});
    store.journal.endAutomationRun("r_propio", {
      state: "done",
      ended: Date.now(),
      ms: 1,
      step: null,
      line: null,
      error: null,
    });
    expect(await started()).toEqual([1, 1]);
    const [q] = await waiting();
    expect((await call("POST", `/api/agent/proposals/${q?.id}/accept`, {})).status).toBe(200);
    expect(now(e.id, "lugar")).toBe("Patio");
    expect(await started()).toEqual([1, 2]);
  });

  it("DT-16 · what waits is of the moment it was offered: changed again since, accepting it writes nothing", async () => {
    const e = task();
    const lugar = F.lugar as string;
    const c = run("r3");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [lugar]: "En casa" });
    await c.apply({ kind: "update", row: read.origin, fields: { lugar: "Biblioteca" } }, {});
    const [p] = await waiting();
    await put(e.id, { [lugar]: "Fuera" });
    const r = await call("POST", `/api/agent/proposals/${p?.id}/accept`, {});
    expect(JSON.stringify(r.body)).toContain("stale");
    expect(now(e.id, "lugar")).toBe("Fuera");
    expect(await waiting()).toEqual([]);
  });

  it("DT-16 · between two of the person's devices the app asks, as before; between two runs the late one stops", async () => {
    const e = task();
    const lugar = F.lugar as string;
    await put(e.id, { [lugar]: "En casa" });
    const r = await put(e.id, { [lugar]: "Fuera" }, { [lugar]: ["Aula"] });
    expect(r.status).toBe(409);
    expect(now(e.id, "lugar")).toBe("En casa");
    const one = run("r4");
    const two = run("r5");
    const [a, b] = [await one.get("tarea", e.id), await two.get("tarea", e.id)];
    if (!a?.origin || !b?.origin) throw new Error("no row");
    await one.apply({ kind: "update", row: a.origin, fields: { lugar: "Patio" } }, {});
    const late = await two
      .apply({ kind: "update", row: b.origin, fields: { lugar: "Sala" } }, {})
      .catch((x) => x);
    expect((late as StepFault).failure.code).toBe("row.changed");
    expect(now(e.id, "lugar")).toBe("Patio");
    expect(await waiting()).toEqual([]);
  });

  it("DT-15 · DT-16 · an assistant writes over what it last read: other fields go in, the person's own stays and it is told", async () => {
    const e = task();
    const read = (await mcp("read", { id: e.id })).json;
    expect(read.version).toBe(1);
    await put(e.id, { [F.lugar as string]: "En casa" });
    const both = await mcp("set_properties", {
      id: e.id,
      properties: { dia: "2027-05-05", lugar: "Biblioteca" },
    });
    expect(both.json.not_written).toHaveLength(1);
    expect([now(e.id, "dia"), now(e.id, "lugar")]).toEqual(["2027-05-05", "En casa"]);
    const [p] = await waiting();
    expect(p?.view.clash?.who).toBe("mcp:asistente");
    await call("POST", `/api/agent/proposals/${p?.id}/reject`, {});
    // Its own earlier call is no clash, though the version it read is older; nor a new option of a list.
    const mineAgain = await mcp("set_properties", {
      id: e.id,
      properties: { dia: "2027-06-06", estado: "En pausa" },
    });
    expect(mineAgain.error).toBe(false);
    expect(now(e.id, "dia")).toBe("2027-06-06");
    // A text both changed in different places keeps both.
    const text = await mcp("read", { id: e.id });
    store.update(
      e.id,
      { $body: { value: "Primera línea, a mano.\n\nSegunda línea.", label: RUN } },
      { actor: "user", device: "portatil" },
    );
    const joined = await mcp("edit", {
      id: e.id,
      body: "Primera línea.\n\nSegunda línea, del asistente.",
      version: text.json.version,
    });
    expect(joined.error).toBe(false);
    expect(store.get(e.id)?.entity.body).toBe(
      "Primera línea, a mano.\n\nSegunda línea, del asistente.",
    );
    // The record sent to the trash and back is another: it reads again.
    store.remove(e.id, { actor: "user", device: "portatil" });
    store.restore(e.id, { actor: "user", device: "portatil" });
    const late = await mcp("set_properties", { id: e.id, properties: { dia: "2027-07-07" } });
    expect(late).toMatchObject({ error: true, text: expect.stringContaining("read again") });
  });

  it("DT-16 · an automation's second step over what a person wrote gives way too", async () => {
    const e = task();
    const c = run("r7");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [F.lugar as string]: "En casa" });
    const one = await c.apply({ kind: "update", row: read.origin, fields: { lugar: "Uno" } }, {});
    if (!one?.origin) throw new Error("no row");
    await c.apply({ kind: "update", row: one.origin, fields: { lugar: "Dos", horas: 5 } }, {});
    expect([now(e.id, "lugar"), now(e.id, "horas")]).toEqual(["En casa", 5]);
    // The last thing it would have written takes the place of the first in the Bandeja.
    const cards = await waiting();
    expect(cards.map((p) => p.view.rows.find((r) => r.arg === "values.lugar")?.value)).toEqual([
      "Dos",
    ]);
    await call("POST", `/api/agent/proposals/${cards[0]?.id}/reject`, {});
  });

  it("DT-15 · a step that writes what it had read, over what a person changed, hands on the person's", async () => {
    const e = task();
    const c = run("r21");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [F.lugar as string]: "En casa" });
    const one = await c.apply(
      { kind: "update", row: read.origin, fields: { lugar: "Aula", horas: 3 } },
      {},
    );
    expect([now(e.id, "lugar"), now(e.id, "horas")]).toEqual(["En casa", 3]);
    expect(one.held).toEqual(["lugar"]);
    expect(await waiting()).toEqual([]);
  });

  it("DT-16 · a value that did not stay because it emptied the field is said on the card, as the apps of before paint it", async () => {
    const e = task();
    const c = run("r22");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [F.lugar as string]: "En casa", [F.horas as string]: 9 });
    const fields = { lugar: null, horas: 4 };
    await c.apply({ kind: "update", row: read.origin, fields }, {});
    const [p] = await waiting();
    const said = p?.view.rows.filter((r) => r.arg.startsWith("values."));
    expect(said?.map((r) => [r.arg, String(r.value)]).toSorted()).toEqual([
      ["values.horas", "4"],
      ["values.lugar", ""],
    ]);
    await call("POST", `/api/agent/proposals/${p?.id}/accept`, {});
    expect([now(e.id, "lugar"), now(e.id, "horas")]).toEqual([null, 4]);
  });

  it("DT-15 · a first step on another field does not make the row read: the second gives way, and the trash is refused", async () => {
    const e = task();
    const c = run("r10");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [F.lugar as string]: "En casa" });
    const one = await c.apply({ kind: "update", row: read.origin, fields: { horas: 7 } }, {});
    const two = await c.apply({ kind: "update", row: one.origin, fields: { lugar: "Dos" } }, {});
    expect([now(e.id, "lugar"), now(e.id, "horas")]).toEqual(["En casa", 7]);
    // What the next steps get says what is there, not what this one wanted.
    expect(two.held).toEqual(["lugar"]);
    expect(two.json.lugar).toBe("En casa");
    const gone = await c.apply({ kind: "trash", row: two.origin }, {}).catch((x) => x);
    expect((gone as StepFault).failure.code).toBe("row.changed");
    for (const p of await waiting()) await call("POST", `/api/agent/proposals/${p.id}/reject`, {});
  });

  it("DT-15 · an assistant's change in the text says what it has not seen of the rest, and a whole text goes over the one it got", async () => {
    const e = task();
    const lugar = F.lugar as string;
    await mcp("read", { id: e.id });
    await put(e.id, { [lugar]: "En casa" });
    const r = await mcp("edit", { id: e.id, old_text: "Segunda", new_text: "Otra" });
    expect(r.json).toMatchObject({ version: 1, changed_by_others: [expect.any(String)] });
    const next = { id: e.id, properties: { lugar: "Robot" }, version: r.json.version };
    expect((await mcp("set_properties", next)).json.not_written).toHaveLength(1);
    expect(now(e.id, "lugar")).toBe("En casa");
    // A search gives a version, never the text.
    const x = task();
    await mcp("read", { id: x.id });
    const person = { actor: "user", device: "portatil" } as const;
    store.update(x.id, { $body: { value: "Todo de nuevo, a mano.", label: RUN } }, person);
    const found = (await mcp("search", { query: `Tarea ${n}` })).json as {
      id: string;
      version: number;
    }[];
    const version = found.find((y) => y.id === x.id)?.version;
    expect(version).toBe(2);
    const whole = await mcp("edit", { id: x.id, body: "Primera línea, del robot.", version });
    expect(whole.json.not_written).toEqual(["text"]);
    expect(store.get(x.id)?.entity.body).toBe("Todo de nuevo, a mano.");
    // One text after another, each over the version the last one gave.
    const own = task();
    await mcp("read", { id: own.id });
    const first = await mcp("edit", { id: own.id, body: "Uno del asistente.", version: 1 });
    const second = await mcp("edit", {
      id: own.id,
      body: "Dos del asistente.",
      version: first.json.version,
    });
    expect(second.error).toBe(false);
    expect(store.get(own.id)?.entity.body).toBe("Dos del asistente.");
    for (const p of await waiting()) await call("POST", `/api/agent/proposals/${p.id}/reject`, {});
  });

  it("DT-16 · what can no longer be put, its option gone, says so and writes nothing", async () => {
    const e = task();
    const estado = F.estado as string;
    const field = () => store.schema().types[T]?.fields.find((f) => f.id === estado);
    const [open, done] = field()?.options ?? [];
    const c = run("r11");
    const read = await c.get("tarea", e.id);
    if (!read?.origin || !open || !done) throw new Error("no row");
    await put(e.id, { [estado]: open.id });
    await c.apply({ kind: "update", row: read.origin, fields: { estado: done.id } }, {});
    const [p] = await waiting();
    store.applySchema(
      {
        op: "set_options",
        type: T,
        field: estado,
        options: (field()?.options ?? []).filter((x) => x.id !== done.id),
      },
      { actor: "user", device: "portatil" },
    );
    const r = await call("POST", `/api/agent/proposals/${p?.id}/accept`, {});
    expect(JSON.stringify(r.body)).toContain("stale");
    expect(now(e.id, "estado")).toBe(open.id);
  });

  it("DT-16 · another device's change is asked about also under what an assistant wrote after", async () => {
    const e = task();
    const lugar = F.lugar as string;
    await put(e.id, { [lugar]: "En casa" });
    await mcp("read", { id: e.id });
    await mcp("set_properties", { id: e.id, properties: { lugar: "Biblioteca" } });
    expect((await put(e.id, { [lugar]: "Fuera" }, { [lugar]: ["Aula"] })).status).toBe(409);
    expect(now(e.id, "lugar")).toBe("Biblioteca");
    // Who knew the other device's value is only told of the assistant's.
    expect((await put(e.id, { [lugar]: "Fuera" }, { [lugar]: ["En casa"] })).status).toBe(200);
    const [p] = await waiting();
    expect(p?.view.clash?.who).toBe("mcp:asistente");
    await call("POST", `/api/agent/proposals/${p?.id}/reject`, {});
  });

  it("DT-15 · DT-16 · an assistant that only got a title, or wrote elsewhere, has not read the rest", async () => {
    const e = task();
    const lugar = F.lugar as string;
    await mcp("read", { id: e.id });
    await put(e.id, { [lugar]: "En casa" });
    await mcp("recent_changes", { limit: 5 });
    const one = await mcp("set_properties", { id: e.id, properties: { lugar: "Biblioteca" } });
    expect(one.json.not_written).toHaveLength(1);
    // The version its write answers with is the one it read, while there is something it has not seen.
    const two = await mcp("set_properties", {
      id: e.id,
      properties: { dia: "2027-05-05" },
      version: 1,
    });
    expect(two.json).toMatchObject({ version: 1, changed_by_others: [expect.any(String)] });
    const three = await mcp("set_properties", {
      id: e.id,
      properties: { lugar: "Patio" },
      version: two.json.version,
    });
    expect(three.json.not_written).toHaveLength(1);
    expect(now(e.id, "lugar")).toBe("En casa");
    // Read again, it knows what is there, and the owner's word goes.
    const { version } = (await mcp("read", { id: e.id })).json;
    const last = await mcp("set_properties", { id: e.id, properties: { lugar: "Patio" }, version });
    expect(last.json.not_written).toBeUndefined();
    expect(last.json.version).toBeGreaterThan(version);
    expect(now(e.id, "lugar")).toBe("Patio");
    for (const p of await waiting()) await call("POST", `/api/agent/proposals/${p.id}/reject`, {});
  });

  it("DT-16 · a column whose key is «body» is not the note", async () => {
    const col = { id: "f_cuerpo", key: "body", name: "Cuerpo", type: "text" as const, label: RUN };
    store.applySchema({ op: "add_field", type: T, field: col }, { actor: "user", device: "x" });
    const e = task();
    const c = run("r8");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { f_cuerpo: "A mano" });
    await c.apply({ kind: "update", row: read.origin, fields: { body: "Del robot" } }, {});
    const [p] = await waiting();
    expect((await call("POST", `/api/agent/proposals/${p?.id}/accept`, {})).status).toBe(200);
    expect(store.get(e.id)?.entity.values.f_cuerpo).toBe("Del robot");
    expect(store.get(e.id)?.entity.body).toBe("Primera línea.\n\nSegunda línea.");
  });

  it("DT-16 · what waited while the collection was closed to the models is not closed for good once accepted", async () => {
    const e = task();
    const c = run("r9");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [F.lugar as string]: "En casa" });
    store.setAiAccess(T, "opaque", "prueba");
    await c.apply({ kind: "update", row: read.origin, fields: { lugar: "Biblioteca" } }, {});
    store.setAiAccess(T, "visible", "prueba", { unlock: true });
    const [p] = await waiting();
    await call("POST", `/api/agent/proposals/${p?.id}/accept`, {});
    expect(now(e.id, "lugar")).toBe("Biblioteca");
    expect((await mcp("read", { id: e.id })).json.properties).toMatchObject({
      lugar: "Biblioteca",
    });
  });

  it("DT-16 · «Deshacer» of an accepted one puts back what the person had, and nothing else may call the action", async () => {
    const e = task();
    const lugar = F.lugar as string;
    const c = run("r6");
    const read = await c.get("tarea", e.id);
    if (!read?.origin) throw new Error("no row");
    await put(e.id, { [lugar]: "En casa" });
    await c.apply({ kind: "update", row: read.origin, fields: { lugar: "Biblioteca" } }, {});
    const [p] = await waiting();
    const done = await call("POST", `/api/agent/proposals/${p?.id}/accept`, {});
    expect(now(e.id, "lugar")).toBe("Biblioteca");
    const back = await call("POST", `/api/agent/proposals/${p?.id}/restore`, {
      run: done.body.run,
    });
    expect(back.status).toBe(200);
    expect(now(e.id, "lugar")).toBe("En casa");
    expect(await waiting()).toHaveLength(1);
    expect(host.tools.get(TAKE_OTHER)?.acceptedOnly).toBe(true);
    // Nothing to offer when nothing was left out.
    expect(offerClashes(store, "e_nada", [], { actor: "agent" })).toEqual([]);
  });
});

describe("what one did since a moment, taken back", () => {
  it("DT-17 · all an assistant did since then goes back but what the person changed after, which is told; and that can be taken back", async () => {
    const since = Date.now();
    const [a, b] = [task(), task()];
    const lugar = F.lugar as string;
    await new Promise((r) => setTimeout(r, 2));
    const from = Date.now();
    for (const e of [a, b])
      await mcp("set_properties", { id: e.id, properties: { dia: "2027-09-09", lugar: "Patio" } });
    await put(b.id, { [lugar]: "En casa" });
    const who = (await call("GET", `/api/data/audit/undo-by?since=${from}`)).body.actors;
    expect(who).toMatchObject([
      { who: "user:portatil", changes: 1 },
      { who: "mcp:asistente", changes: 2, records: 2 },
    ]);
    const ask = (o: object) => call("POST", "/api/data/audit/undo-by", o);
    const would = await ask({ by: "mcp:asistente", since: from, dry: true });
    expect(would.body).toMatchObject({ records: 2, keptAll: 1, run: null });
    expect(would.body.kept).toEqual([{ target: b.id, type: T, field: lugar, by: "user:portatil" }]);
    expect((would.body.names as { titles: object }).titles).toEqual({ [b.id]: `Tarea ${n}` });
    expect(now(a.id, "dia")).toBe("2027-09-09");
    const done = await ask({ by: "mcp:asistente", since: from });
    expect(done.status).toBe(200);
    expect([now(a.id, "dia"), now(a.id, "lugar")]).toEqual(["2027-01-10", "Aula"]);
    expect([now(b.id, "dia"), now(b.id, "lugar")]).toEqual(["2027-01-10", "En casa"]);
    expect((await ask({ back: done.body.run })).status).toBe(200);
    expect([now(a.id, "dia"), now(b.id, "dia")]).toEqual(["2027-09-09", "2027-09-09"]);
    expect((await ask({ back: done.body.run })).status).toBe(409);
    // Changed after the window counted: what is answered is what was done.
    const seen = await ask({ by: "mcp:asistente", since: from, dry: true });
    expect(seen.body).toMatchObject({ records: 2, keptAll: 1 });
    await put(a.id, { [F.dia as string]: "2027-10-10" });
    const late = await ask({ by: "mcp:asistente", since: from });
    expect(late.body).toMatchObject({ records: 2, keptAll: 2 });
    expect([now(a.id, "dia"), now(a.id, "lugar")]).toEqual(["2027-10-10", "Aula"]);
    // What it did and took back itself leaves nothing to put back, and none is offered.
    const c = task();
    await new Promise((r) => setTimeout(r, 2));
    const then = Date.now();
    await mcp("trash", { id: c.id });
    store.restore(c.id, { actor: "agent", device: "asistente", run: "mcp-x", by: "mcp:asistente" });
    await put(c.id, { [F.horas as string]: 2 });
    const none = await ask({ by: "mcp:asistente", since: then });
    expect(none.body).toMatchObject({ kept: [], run: null });
    // Nothing else: Boni's own upkeep, a moment to come, a run that is not one of these.
    for (const bad of [
      { by: "system", since },
      { by: "mcp:asistente", since: Date.now() + 60_000 },
      { by: "mcp:asistente" },
      { back: "mcp-otra" },
    ])
      expect((await ask(bad)).status).toBe(400);
    expect((await call("GET", "/api/data/audit/undo-by?since=ayer")).status).toBe(400);
  });

  it("DT-15, DT-36 · what the owner writes while another thread reads for an assistant is something it has not seen", async () => {
    const e = task();
    // The thread's answer comes after his change, and is what there was before it.
    const slow: AsideRead = async (tool, args, at) => {
      const read = mcpRead(store, tool, args, at, "Europe/Madrid", "asistente");
      await put(e.id, { [F.lugar as string]: "Despacho" });
      return read;
    };
    const params = { name: "query", arguments: { collection: "Tareas" } };
    const ask = { jsonrpc: "2.0", id: 1, method: "tools/call", params };
    const none = undefined;
    // biome-ignore format: only the last one is said
    await mcpAnswer(store, "asistente", ask, none, none, none, none, none, none, none, none, none, slow);
    const r = await mcp("set_properties", { id: e.id, properties: { lugar: "Biblioteca" } });
    expect(r.json.not_written).toHaveLength(1);
    expect(now(e.id, "lugar")).toBe("Despacho");
  });
});
