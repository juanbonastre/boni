import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createConversation,
  deleteConversation,
  fakePlanner,
  memoriesOf,
  recordTurn,
  updateConversation,
} from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import { label } from "@boni/entities";
import { issueSession, setKeepsServer } from "@boni/identity";
import { clock, TIMED, under } from "@boni/pace";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { AgentHost, acceptCorrected, ENDED_EVERY_MS } from "./agent.ts";
import { addUser, sessionUser, tokenHash } from "./auth.ts";
import { SYS_AUTOMATIONS } from "./automationsCollection.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { flowBefore } from "./flowsBefore.test-util.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import type { MemoryView } from "./memories.ts";
import { newPlace } from "./observations/service.ts";
import { pendingFacts } from "./origin.ts";
import { createPage } from "./pages.ts";
import { keep } from "./runUndo.ts";
import { noteCall } from "./situationHabits.ts";
import { addSituation, SITUATIONS, sayByHand } from "./situations.ts";
import { withFirstCharts } from "./v1/firstCharts.test-util.ts";
import { V1Store } from "./v1/store.ts";

/** The conversation API over HTTP with a scripted planner (no model, no network). */
const PASSWORD = "una contraseña larga de ejemplo";
const lit = (v: unknown) => ({ lit: v });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let planner: ReturnType<typeof fakePlanner>;
let off: App;
const servers: Server[] = [];
let base: string;
let pub: string;
let offBase: string;
/** What the model says next, in order; a promise, once it is let go. */
const plans: unknown[] = [];
/** What the planner was asked, turn by turn. */
const asked: unknown[] = [];

async function listen(s: Server): Promise<string> {
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
async function login(at: string, user: string) {
  const r = await fetch(`${at}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device: "movil-ejemplo" }),
  });
  return ((await r.json()) as { token: string }).token;
}
const post = (at: string, token: string, path: string, body: unknown = {}) =>
  fetch(`${at}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-agent-http-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "otra", PASSWORD);
  withFirstCharts(new V1Store(db));
  // With models to call, as the first: what is asked here is whose the run is, not whose the keys (D-125).
  setKeepsServer(db, "otra", true);
  planner = fakePlanner([]);
  planner.complete = async (req) => {
    asked.push(req);
    return {
      json: await plans.shift(),
      usage: { input: 1, output: 1 },
      model: "fake",
    };
  };
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  // A turn's code runs in the box (AU-260: Boni's actions run on the new engine); here, in the process.
  host.turnBox = jsBox();
  const opts = {
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
  };
  app = makeApp({ ...opts, agent: host });
  base = await listen(serve(app, "tailnet"));
  pub = await listen(serve(app, "public"));
  off = makeApp({ ...opts, agent: new AgentHost({ dataDir: dir, providers: null }) });
  offBase = await listen(serve(off, "tailnet"));
  // A type in the owner's own store for the tests (account 1).
  const store = host.store(1);
  const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_tarea",
        key: "tarea",
        name: "Tareas",
        fields: [{ id: "f_titulo", key: "titulo", name: "Título", type: "text", label: own }],
        titleField: "f_titulo",
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.create(
    "t_tarea",
    { f_titulo: { value: "Comprar pan", label: own } },
    { actor: "user" },
    "e_pan",
  );
});

afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  app.close();
  off.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the conversation API", () => {
  it("runs a turn, lists it and undoes it", async () => {
    const token = await login(base, "elena");
    plans.push({
      version: 1,
      steps: [
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: lit("tarea"),
            values: { fn: "obj", args: [lit("titulo"), { quote: "llamar al dentista" }] },
          },
        },
      ],
    });
    const r = await post(base, token, "/api/agent/turn", { text: "apunta llamar al dentista" });
    const turn = (await r.json()) as { run: string; status: string };
    expect(turn.status).toBe("done");
    expect(host.store(1).list("t_tarea").length).toBe(2);
    const runs = (await (
      await fetch(`${base}/api/agent/runs`, { headers: { authorization: `Bearer ${token}` } })
    ).json()) as { runs: { id: string }[] };
    expect(runs.runs[0]?.id).toBe(turn.run);
    expect(await (await post(base, token, `/api/agent/runs/${turn.run}/undo`)).json()).toEqual({
      undone: 1,
    });
    expect(host.store(1).list("t_tarea").length).toBe(1);
  });

  it("D-195 · of a turn that did several things, only the ones he marks are taken back", async () => {
    const token = await login(base, "elena");
    const make = (id: string, quote: string) => ({
      id,
      op: "call",
      tool: "entities.create",
      args: {
        type: lit("tarea"),
        values: { fn: "obj", args: [lit("titulo"), { quote }] },
      },
    });
    plans.push({ version: 1, steps: [make("a", "leche"), make("b", "pan"), make("c", "huevos")] });
    const turn = (await (
      await post(base, token, "/api/agent/turn", { text: "apunta leche, pan y huevos" })
    ).json()) as { run: string; several?: boolean };
    expect(turn.several).toBe(true);
    const at = `/api/agent/runs/${turn.run}`;
    const get = (path: string) =>
      fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
    const did = async () =>
      (await (await get(`${at}/did`)).json()) as {
        changes: { id: string; action: string; title: string; collection: string }[];
        more: number;
      };
    const all = await did();
    expect(all.changes.map((c) => [c.action, c.title])).toEqual([
      ["create", "leche"],
      ["create", "pan"],
      ["create", "huevos"],
    ]);
    const some = (ids: unknown) => post(base, token, `${at}/undo-some`, { ids });
    const pan = all.changes[1]?.id as string;
    expect(await (await some([pan])).json()).toEqual({ undone: 1, several: true, changed: true });
    expect((await did()).changes.map((c) => c.title)).toEqual(["leche", "huevos"]);
    // Taken back already, by another window: nothing of what he marked is done.
    expect((await some([pan, all.changes[0]?.id])).status).toBe(409);
    // Changed since: the same.
    const leche = all.changes[0]?.id as string;
    host.store(1).update(
      leche,
      {
        f_titulo: {
          value: "leche fresca",
          label: host.store(1).get(leche)?.labels.f_titulo as never,
        },
      },
      { actor: "user" },
    );
    expect((await some([leche, all.changes[2]?.id])).status).toBe(409);
    // It is not offered any more, and how many there are is said.
    expect(await did()).toMatchObject({ changes: [{ title: "huevos" }], more: 0, later: 1 });
    expect((await some([])).status).toBe(400);
    expect((await some("todo")).status).toBe(400);
    expect((await get("/api/agent/runs/no-such/did")).status).toBe(404);
    expect(
      (await post(base, token, "/api/agent/runs/no-such/undo-some", { ids: [pan] })).status,
    ).toBe(404);
  });

  it("D-195 · the conversation read again still offers the choice, and a shared device is neither offered it nor obeyed", async () => {
    const token = await login(base, "elena");
    const conversation = createConversation(host.store(1), { now: Date.now() });
    const make = (id: string, quote: string) => ({
      id,
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), { quote }] } },
    });
    plans.push({ version: 1, steps: [make("a", "arroz"), make("b", "sal")] });
    const turn = (await (
      await post(base, token, "/api/agent/turn", { text: "apunta arroz y sal", conversation })
    ).json()) as { run: string };
    const at = `/api/agent/runs/${turn.run}`;
    const get = async (path: string) => {
      const r = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
      return { status: r.status, body: await r.json() };
    };
    const shown = async () =>
      (
        (await get(`/api/agent/conversations/${conversation}`)).body as {
          turns: { several?: true; changed: boolean }[];
        }
      ).turns[0];
    expect((await shown())?.several).toBe(true);
    const device = sessionUser(db, token)?.device ?? "";
    const trust = (t: string) =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, device);
    const ids = ((await get(`${at}/did`)).body as { changes: { id: string }[] }).changes.map(
      (c) => c.id,
    );
    trust("shared");
    try {
      expect((await shown())?.several).toBeUndefined();
      expect((await get(`${at}/did`)).status).toBe(403);
      expect((await post(base, token, `${at}/undo-some`, { ids })).status).toBe(403);
    } finally {
      trust("personal");
    }
    const all = await post(base, token, `${at}/undo-some`, { ids });
    expect(await all.json()).toEqual({ undone: 2, several: false, changed: false });
    expect(await shown()).toMatchObject({ changed: false });
  });

  it("a turn goes with what is on the screen: the references posted reach the plan as what the store holds (F9)", async () => {
    const token = await login(base, "elena");
    // A page as the first Boni's home left it: a chart of the account's saved ones, and a line of text.
    const page = createPage(host.store(1), {
      title: "Gastos",
      spec: {
        version: 1,
        blocks: [
          { id: "b3", type: "chart", chart: "spending-by-category" },
          { id: "b9", type: "text", text: "Lo que se va en comida" },
        ],
      },
    });
    plans.push({
      version: 1,
      steps: [
        {
          id: "r",
          op: "reply",
          component: "text",
          data: {
            template: lit("{a} · {b} · {c} · {d}"),
            a: { ref: "$screen.pointed[0].title" },
            b: { ref: "$screen.pointed[1].title" },
            c: { ref: "$screen.pointed[2].text" },
            d: { ref: "$screen.pointed[3].kind" },
          },
        },
      ],
    });
    const r = await post(base, token, "/api/agent/turn", {
      text: "¿qué es esto?",
      screen: {
        open: { kind: "page", id: page.id },
        inbox: [],
        chosen: [],
        pointed: [
          // What the app says of a thing counts for nothing: only its reference does.
          { kind: "block", page: page.id, block: "b3", title: "Otra cosa" },
          { kind: "row", id: "e_pan" },
          { kind: "block", page: page.id, block: "b9" },
          { kind: "row", id: "e_nada" },
        ],
      },
    });
    expect(r.status).toBe(200);
    const said = JSON.stringify(await r.json());
    // The saved chart's own name (the server's, through the app's wiring), the row's title, the page's words.
    expect(said).toContain("Gasto del mes");
    expect(said).toContain("Comprar pan");
    expect(said).toContain("Lo que se va en comida");
    expect(said).toContain("gone");
    expect(said).not.toContain("Otra cosa");
    // What is not a reference is refused whole.
    for (const pointed of [
      [{ kind: "node", id: "n1" }],
      [{ page: page.id, block: "b3" }],
      ["e_pan"],
    ])
      expect(
        (await post(base, token, "/api/agent/turn", { text: "¿y esto?", screen: { pointed } }))
          .status,
      ).toBe(400);
  });

  it("confirms from the device that asked, and not from another account", async () => {
    const token = await login(base, "elena");
    plans.push({
      version: 1,
      steps: [{ id: "d", op: "call", tool: "entities.delete", args: { id: lit("e_pan") } }],
    });
    const turn = (await (
      await post(base, token, "/api/agent/turn", { text: "borra la tarea del pan" })
    ).json()) as {
      run: string;
      pending: { kind: string; id: string; view: { rows: { value: string }[] } };
    };
    expect(turn.pending.kind).toBe("confirm");
    expect(turn.pending.view.rows[0]?.value).toBe("e_pan");
    // Another account cannot see or confirm the owner's run (it has its own agent and store).
    const other = await login(base, "otra");
    const foreign = (await (
      await post(base, other, "/api/agent/confirm", {
        run: turn.run,
        confirmation: turn.pending.id,
      })
    ).json()) as { error: string };
    expect(foreign.error).toBe("nothing-pending");
    expect(host.store(1).get("e_pan")?.entity.deleted).toBeUndefined();
    const done = (await (
      await post(base, token, "/api/agent/confirm", {
        run: turn.run,
        confirmation: turn.pending.id,
      })
    ).json()) as { status: string };
    expect(done.status).toBe("done");
    expect(host.store(1).get("e_pan")?.entity.deleted).toBeDefined();
  });

  it("is only on the tailnet, needs a session, and says when it is off", async () => {
    const token = await login(base, "elena");
    expect((await post(pub, token, "/api/agent/turn", { text: "hola" })).status).toBe(404);
    expect((await fetch(`${pub}/api/agent/events`)).status).toBe(404);
    expect((await post(base, "token-inventado", "/api/agent/turn", { text: "hola" })).status).toBe(
      401,
    );
    expect((await post(base, token, "/api/agent/turn", {})).status).toBe(400);
    const r = await post(offBase, token, "/api/agent/turn", { text: "hola" });
    expect([r.status, await r.json()]).toEqual([503, { error: "agent-off" }]);
    // Its notices' stream stays open with the models off: the desktop app keeps it (task 62).
    const events = await fetch(`${offBase}/api/agent/events`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(events.status).toBe(200);
    await events.body?.cancel();
  });

  it("A-61 · a session closed from elsewhere hears nothing more of the account, and its open stream ends (task 319)", async () => {
    const token = await login(base, "otra");
    const elsewhere = await login(base, "otra");
    const open = async (t: string, path: string) => {
      const r = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${t}` } });
      const reader = (r.body as ReadableStream<Uint8Array>).getReader();
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(": connected\n\n");
      return reader;
    };
    const mine = await open(token, "/api/agent/events");
    const other = await open(elsewhere, "/api/agent/events");
    // As the command line does it, from another process: nobody tells the server.
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
    host.notify(2, "Aviso de ejemplo", "own");
    const { done, value } = await mine.read();
    expect([done, value]).toEqual([true, undefined]);
    // The other device of the account goes on hearing.
    expect(new TextDecoder().decode((await other.read()).value)).toContain("Aviso de ejemplo");
    await other.cancel();
  });

  it("tells the account's devices what the agent notifies", async () => {
    const token = await login(base, "elena");
    const events = await fetch(`${base}/api/agent/events`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const reader = (events.body as ReadableStream<Uint8Array>).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(": connected\n\n");
    plans.push({
      version: 1,
      steps: [
        { id: "n", op: "call", tool: "notify", args: { text: { quote: "sacar la basura" } } },
      ],
    });
    await post(base, token, "/api/agent/turn", { text: "avísame: sacar la basura" });
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      'event: notify\ndata: {"text":"sacar la basura","integrity":"user"}\n\n',
    );
    await reader.cancel();
  });

  it("what the models may see: listed per type, changed from a personal device only", async () => {
    const token = await login(base, "elena");
    const auth = { authorization: `Bearer ${token}` };
    const list = async () =>
      (
        (await (await fetch(`${base}/api/agent/visibility`, { headers: auth })).json()) as {
          types: { id: string; level: string; count: number }[];
        }
      ).types;
    expect((await list()).find((t) => t.id === "t_tarea")).toMatchObject({ level: "visible" });
    const put = (level: string, type = "t_tarea") =>
      fetch(`${base}/api/agent/visibility/${type}`, {
        method: "PUT",
        headers: auth,
        body: JSON.stringify({ level }),
      });
    expect((await put("restricted")).status).toBe(200);
    expect((await list()).find((t) => t.id === "t_tarea")).toMatchObject({ level: "restricted" });
    expect((await put("secreto")).status).toBe(400);
    expect((await put("restricted", "memory")).status).toBe(404);
    // Not on the public entry; and a shared device cannot change it.
    expect((await fetch(`${pub}/api/agent/visibility`, { headers: auth })).status).toBe(404);
    const s = sessionUser(db, token);
    const trust = (t: string) =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, s?.device ?? "");
    trust("shared");
    expect((await put("visible")).status).toBe(403);
    trust("personal");
    expect((await put("visible")).status).toBe(200);
    // Private is locked: lowering it needs the unlock the collection's page sends.
    expect((await put("private")).status).toBe(200);
    expect((await put("visible")).status).toBe(409);
    const unlock = await fetch(`${base}/api/agent/visibility/t_tarea`, {
      method: "PUT",
      headers: auth,
      body: JSON.stringify({ level: "visible", unlock: true }),
    });
    expect(unlock.status).toBe(200);
  });

  it("D-134: one level for all the collections, said before it opens any, and only the owner's", async () => {
    const token = await login(base, "elena");
    const auth = { authorization: `Bearer ${token}` };
    const url = `${base}/api/agent/visibility`;
    type Seen = { id: string; level: string; own: string | null; rest: string };
    const list = async () =>
      (await (await fetch(url, { headers: auth })).json()) as { all: string; types: Seen[] };
    const put = (body: object, type = "") =>
      fetch(url + type, { method: "PUT", headers: auth, body: JSON.stringify(body) });
    await put({ level: null, unlock: true }, "/t_tarea");
    await fetch(`${base}/api/data/types`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ name: "Otra de ejemplo" }),
    });
    const before = await list();
    expect(before.all).toBe("visible");
    const n = before.types.filter((t) => t.own === null).length;
    expect(n).toBeGreaterThan(1);

    // It closes: at once. Each one that follows it is as it says.
    expect((await put({ level: "restricted" })).status).toBe(200);
    const closed = await list();
    expect(closed).toMatchObject({ all: "restricted" });
    expect(closed.types.find((t) => t.id === "t_tarea")).toMatchObject({
      level: "restricted",
      own: null,
      rest: "restricted",
    });
    // It opens: how many first, and nothing until that very number comes back.
    const ask = await put({ level: "visible" });
    const { which, ...said } = (await ask.json()) as { which: string };
    expect([ask.status, said]).toEqual([409, { error: "opens", opens: n }]);
    // As many, but others: the word is of those ones.
    const other = before.types.find((t) => t.own === null && t.id !== "t_tarea")?.id;
    await put({ level: "opaque" }, `/${other}`);
    expect((await put({ level: "visible", opens: which })).status).toBe(409);
    await put({ level: null }, `/${other}`);
    expect((await put({ level: "visible", opens: n })).status).toBe(409);
    expect((await list()).all).toBe("restricted");
    const s = sessionUser(db, token);
    const trust = (t: string) =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, s?.device ?? "");
    trust("shared");
    expect((await put({ level: "visible", opens: which })).status).toBe(403);
    trust("personal");
    // Private is no level for all: it is unlocked one by one.
    expect((await put({ level: "private" })).status).toBe(400);
    expect((await put({ level: "visible", opens: which })).status).toBe(200);
    expect((await list()).types).toEqual(before.types);
    // Closed, it gives how to take that back at once: what it had, and those same ones.
    const shut = (await (await put({ level: "opaque" })).json()) as { was: string; back: string };
    expect(shut).toMatchObject({ all: "opaque", was: "visible" });
    expect((await put({ level: shut.was, opens: shut.back })).status).toBe(200);
  });
});

describe("The owner's conversations (docs/conversacion.md 3.1, 3.5)", () => {
  const get = async (token: string, path: string) =>
    fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
  const ask = {
    version: 1,
    steps: [{ id: "q", op: "ask", control: "text", prompt: lit("¿Qué día?") }],
  };
  const count = {
    version: 1,
    steps: [
      {
        id: "n",
        op: "call",
        tool: "entities.aggregate",
        args: { type: lit("tarea"), op: lit("count") },
      },
      {
        id: "r",
        op: "reply",
        component: "number",
        data: { value: { ref: "$n" }, caption: lit("tareas") },
      },
    ],
  };

  it("a sent message keeps its chips: the conversation shows them after a reload, and the planner never gets their words (I-33)", async () => {
    const token = await login(base, "elena");
    const made = (await (await post(base, token, "/api/agent/conversations")).json()) as {
      conversation: { id: string };
    };
    const id = made.conversation.id;
    const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
    host
      .store(1)
      .create(
        "t_tarea",
        { f_titulo: { value: "Regar las plantas", label: own } },
        { actor: "user" },
        "e_regar",
      );
    plans.length = 0;
    plans.push({
      version: 1,
      steps: [
        {
          id: "r",
          op: "reply",
          component: "text",
          data: {
            template: lit("{a} · {b}"),
            a: { ref: "$screen.pointed[0].title" },
            b: { ref: "$screen.open.view.layout" },
          },
        },
      ],
    });
    asked.length = 0;
    const chips = [
      { ref: { kind: "row", id: "e_regar" }, title: "Fila · Lo que la app pinta" },
      { ref: { kind: "node", id: "conn:mail" }, title: "Nodo · Correo" },
    ];
    const r = await post(base, token, "/api/agent/turn", {
      text: "¿qué es esto?",
      conversation: id,
      screen: {
        open: { kind: "collection", id: "t_tarea" },
        inbox: [],
        chosen: [],
        pointed: chips.map((c) => c.ref),
        visible: [{ kind: "row", id: "e_regar" }],
        focus: { kind: "row", id: "e_regar" },
        panel: { kind: "screen" },
      },
      chips,
    });
    expect(r.status).toBe(200);
    const said = JSON.stringify(await r.json());
    // The row's title and the open collection's view, as the store has them.
    expect(said).toContain('"value":"Regar las plantas"');
    expect(said).toContain('"value":"table"');
    const sent = JSON.stringify(asked);
    expect(sent).not.toContain("Lo que la app pinta");
    expect(sent).not.toContain("Nodo · Correo");
    const shown = (await (await get(token, `/api/agent/conversations/${id}`)).json()) as {
      turns: { request: string; pointed: unknown[] }[];
    };
    expect(shown.turns[0]?.pointed).toEqual(chips);
    // Chips that are not references are left out; the turn still runs.
    plans.push({
      version: 1,
      steps: [{ id: "r", op: "reply", component: "text", data: { template: lit("ok") } }],
    });
    const odd = await post(base, token, "/api/agent/turn", {
      text: "¿y esto?",
      conversation: id,
      chips: [
        { ref: { kind: "otra" }, title: "x" },
        "e_regar",
        { ref: { kind: "row", id: "e_regar" } },
      ],
    });
    expect(odd.status).toBe(200);
    const again = (await (await get(token, `/api/agent/conversations/${id}`)).json()) as {
      turns: { request: string; pointed: unknown[] }[];
    };
    expect(again.turns.find((t) => t.request === "¿y esto?")?.pointed).toEqual([
      { ref: { kind: "row", id: "e_regar" }, title: "" },
    ]);
  });

  it("are listed, kept turn by turn with a title, watched live, renamed and sent to the trash", async () => {
    const token = await login(base, "elena");
    const made = (await (await post(base, token, "/api/agent/conversations")).json()) as {
      conversation: { id: string };
    };
    const id = made.conversation.id;
    plans.push(count);
    const live = "vivo-ejemplo-0001";
    const turn = (await (
      await post(base, token, "/api/agent/turn", {
        text: "¿cuántas tareas tengo?",
        conversation: id,
        live,
      })
    ).json()) as { status: string };
    expect(turn.status).toBe("done");
    const watched = (await (await get(token, `/api/agent/live/${live}?after=0`)).json()) as {
      events: { type: string }[];
      done: boolean;
    };
    expect(watched.done).toBe(true);
    expect(watched.events.map((e) => e.type)).toEqual([
      "start",
      "planning",
      "planned",
      "step",
      "step",
      "reply",
      "end",
    ]);
    const after = (await (await get(token, `/api/agent/live/${live}?after=5`)).json()) as {
      events: unknown[];
    };
    expect(after.events).toHaveLength(2);

    const shown = (await (await get(token, `/api/agent/conversations/${id}`)).json()) as {
      conversation: { title: string };
      turns: { request: string; status: string; replies: unknown[] }[];
    };
    expect(shown.conversation.title).toBe("¿cuántas tareas tengo?");
    expect(shown.turns).toMatchObject([{ request: "¿cuántas tareas tengo?", status: "done" }]);
    expect(shown.turns[0]?.replies).toHaveLength(1);

    const put = await fetch(`${base}/api/agent/conversations/${id}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: "Tareas" }),
    });
    expect(((await put.json()) as { conversation: { title: string } }).conversation.title).toBe(
      "Tareas",
    );
    const list = (await (await get(token, "/api/agent/conversations")).json()) as {
      conversations: { id: string; title: string }[];
    };
    expect(list.conversations[0]).toMatchObject({ id, title: "Tareas" });
    // A model that is not one of the planners the owner evaluated is refused.
    const bad = await fetch(`${base}/api/agent/conversations/${id}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: "anthropic:otro" }),
    });
    expect(bad.status).toBe(400);

    // Another account sees none of it.
    const other = await login(base, "otra");
    expect((await get(other, `/api/agent/conversations/${id}`)).status).toBe(404);
    expect((await get(other, `/api/agent/live/${live}?after=0`)).status).toBe(404);

    const gone = await fetch(`${base}/api/agent/conversations/${id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(gone.status).toBe(200);
    expect((await get(token, `/api/agent/conversations/${id}`)).status).toBe(404);
  });

  it("D-93 · what was said in one is found with its line, also far back; one in the trash never, and back from it again (task 333)", async () => {
    const token = await login(base, "elena");
    const store = host.store(1);
    const now = Date.UTC(2026, 10, 3, 9);
    const answer = (value: string) => [
      {
        component: "text" as const,
        data: {
          template: { t: "v" as const, value, label: label("model", "public", []), derived: false },
        },
      },
    ];
    const talk = (said: [string, string][]) => {
      const id = createConversation(store, { now });
      const turns = said.map(([request, reply], i) =>
        recordTurn(store, {
          id: null,
          conversation: id,
          request,
          run: `corrida-${id}-${i}`,
          status: "done",
          replies: answer(reply),
          pending: null,
          error: null,
          at: now + i * 1000,
        }),
      );
      return { id, turns };
    };
    const long = talk([
      ["¿Qué llevo al médico?", "El volante.\nY la cartilla de vacunación, en el cajón."],
      ...Array.from({ length: 299 }, (_, i): [string, string] => [`Mensaje ${i}`, "Apuntado"]),
    ]);
    const short = talk([["La vacunación del perro", "Es el martes"]]);
    type Found = {
      conversation: string;
      title: string;
      turn: string;
      run: string;
      mine: boolean;
      line: unknown[];
    };
    const find = async (q: string, who = token) => {
      const r = await get(who, `/api/agent/conversations?find=${encodeURIComponent(q)}`);
      expect(r.status).toBe(200);
      return (await r.json()) as {
        found: Found[];
        more: boolean;
        titled: { conversation: string; title: string }[];
      };
    };
    const first = {
      conversation: long.id,
      title: "¿Qué llevo al médico?",
      last: now + 299_000,
      turn: long.turns[0],
      run: `corrida-${long.id}-0`,
      mine: false,
      line: ["Y la cartilla de vacunación, en el cajón."],
    };
    expect(await find("VACUNACION")).toMatchObject({
      found: [{ conversation: short.id, mine: true, line: ["La vacunación del perro"] }, first],
      more: false,
    });
    expect((await find("vacuna cartilla")).found).toEqual([first]);
    expect((await find("médico volante")).found).toHaveLength(1);
    for (const q of ["", "¿?", "corrida", "integrity", "volante martes"])
      expect((await find(q)).found, q).toEqual([]);
    // By its title too, which is not always said in it.
    updateConversation(store, short.id, { title: "Veterinaria" });
    expect(await find("veterin")).toEqual({
      found: [],
      more: false,
      titled: [{ conversation: short.id, title: "Veterinaria" }],
    });
    // Another account finds none of it, and an assistant's key opens nothing of this.
    expect((await find("vacunacion", await login(base, "otra"))).found).toEqual([]);
    const key = issueSession(db, "elena", "lector", {
      listener: "tailnet",
      scope: ["read"],
    })?.token;
    const path = "/api/agent/conversations?find=vacunacion";
    expect((await get(key as string, path)).status).toBe(403);
    expect((await get(token, `/api/agent/conversations?find=${"a".repeat(200)}`)).status).toBe(200);
    expect((await get(token, `/api/agent/conversations?find=${"a".repeat(201)}`)).status).toBe(400);

    // A connected assistant's search finds none of it either, nor by naming where it is.
    const ask = async (args: object) => {
      const r = await post(
        base,
        issueSession(db, "elena", "asistente", { listener: "tailnet" })?.token as string,
        "/api/mcp",
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "search", arguments: args },
        },
      );
      return JSON.stringify(await r.json());
    };
    expect(await ask({ query: "cartilla" })).not.toContain("cajón");
    expect(await ask({ query: "cartilla", collection: "turn" })).not.toContain("cajón");

    const gone = await fetch(`${base}/api/agent/conversations/${long.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(gone.status).toBe(200);
    expect((await find("cartilla")).found).toEqual([]);
    expect((await find("vacunación")).found).toHaveLength(1);
    await post(base, token, `/api/agent/conversations/${long.id}/restore`);
    expect((await find("cartilla")).found).toEqual([first]);

    // Said in more conversations than are listed: the last said, and that there are more.
    const many = Array.from({ length: 51 }, (_, i) => talk([[`Barranco ${i}`, "vale"]]).id);
    const all = await find("barranco");
    expect(all.found.map((f) => f.conversation)).toEqual(many.slice(1).reverse());
    expect(all.more).toBe(true);
    for (const id of [long.id, short.id, ...many]) deleteConversation(store, id);
  });

  it("a device without the list keeps a conversation of its own; «Parar» ends a turn that waits", async () => {
    const token = await login(base, "elena");
    plans.push(ask);
    const live = "vivo-ejemplo-0002";
    const waiting = (await (
      await post(base, token, "/api/agent/turn", { text: "apunta algo", live })
    ).json()) as { status: string };
    expect(waiting.status).toBe("waiting");
    // The device's own conversation (the one its turns went to before the list), the latest now.
    const list = (await (await get(token, "/api/agent/conversations")).json()) as {
      conversations: { id: string; title: string }[];
    };
    expect(list.conversations[0]?.title).toBe("apunta llamar al dentista");
    const stop = (await (await post(base, token, `/api/agent/live/${live}/stop`)).json()) as {
      stopping: boolean;
    };
    expect(stop.stopping).toBe(true);
    const shown = (await (
      await get(token, `/api/agent/conversations/${list.conversations[0]?.id}`)
    ).json()) as { turns: { status: string; error: string | null }[] };
    expect(shown.turns.at(-1)).toMatchObject({
      request: "apunta algo",
      status: "stopped",
      error: "stopped-by-owner",
    });
    expect((await post(base, token, "/api/agent/live/no-existe-0000/stop")).status).toBe(404);
  });

  it("«Parar» stops a turn that goes on after his answer or his «Sí» to a card (task 251)", async () => {
    const token = await login(base, "elena");
    const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
    const title = { f_titulo: { value: "Tarea de sobra", label: own } };
    host.store(1).create("t_tarea", title, { actor: "user" }, "e_sobra");
    const rest = [
      { id: "s", op: "read", reader: "summarize", input: lit("las sillas del comedor") },
      {
        id: "c",
        op: "call",
        tool: "entities.create",
        args: {
          type: lit("tarea"),
          values: { fn: "obj", args: [lit("titulo"), lit("Nunca")] },
        },
      },
    ];
    const first = {
      answer: { id: "q", op: "ask", control: "yesno", prompt: lit("¿Sigo?") },
      confirm: { id: "d", op: "call", tool: "entities.delete", args: { id: lit("e_sobra") } },
    };
    for (const route of ["answer", "confirm"] as const) {
      plans.push({ version: 1, steps: [first[route], ...rest] });
      const turn = (await (
        await post(base, token, "/api/agent/turn", { text: `sigue tras ${route}` })
      ).json()) as { run: string; status: string; pending: { id: string } };
      expect(turn.status, route).toBe("waiting");

      // The reader does not answer until he has pressed «Parar».
      let letGo = (_: unknown) => {};
      plans.push(new Promise((r) => (letGo = r)));
      const before = asked.length;
      const live = `vivo-tras-${route}`;
      const going = post(base, token, `/api/agent/${route}`, {
        run: turn.run,
        live,
        ...(route === "answer"
          ? { ask: turn.pending.id, yes: true }
          : { confirmation: turn.pending.id }),
      });
      await expect.poll(() => asked.length).toBe(before + 1);
      const other = await login(base, "otra");
      expect((await post(base, other, `/api/agent/live/${live}/stop`)).status).toBe(404);
      const stop = await post(base, token, `/api/agent/live/${live}/stop`);
      letGo({ text: "Unas sillas." });
      expect([stop.status, await stop.json()], route).toEqual([200, { stopping: true }]);
      expect(await (await going).json(), route).toMatchObject({
        run: turn.run,
        status: "stopped",
        error: "stopped-by-owner",
      });
    }
    const titles = host
      .store(1)
      .list("t_tarea")
      .map((e) => e.entity.values.f_titulo);
    expect(titles).not.toContain("Nunca");
  });

  describe("D-148 · a turn whose device is signed out while the model answers", () => {
    const lit = (v: string) => ({ lit: v });
    const make = (title: string) => ({
      id: "c",
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit(title)] } },
    });
    const read = { id: "s", op: "read", reader: "summarize", input: lit("las sillas del comedor") };
    const ask = { id: "q", op: "ask", control: "yesno", prompt: lit("¿La apunto?") };
    /** One more to delete, which asks for his «Sí». */
    let extra = 0;
    const remove = () => {
      const values = { f_titulo: { value: "Sobra", label: label("user", "personal", []) } };
      const id = `e_sobra_${extra++}`;
      host.store(1).create("t_tarea", values, { actor: "user" }, id);
      return { id: "d", op: "call", tool: "entities.delete", args: { id: lit(id) } };
    };
    const signOut = (t: string) =>
      expect(
        db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(t)).changes,
      ).toBe(1);
    const made = (title: string) =>
      host
        .store(1)
        .list("t_tarea")
        .some((e) => e.entity.values.f_titulo === title);
    /** Asked while the model does not answer: how it ends, cut or its body, and what lets the model answer. */
    const asking = async (t: string[], path: string, body: unknown, model: unknown) => {
      let letGo = (_: unknown) => {};
      plans.push(new Promise((r) => (letGo = r)));
      const before = asked.length;
      const ends: Promise<unknown>[] = [];
      for (const [i, x] of t.entries()) {
        ends.push(
          post(base, x, `/api/agent/${path}`, body).then(
            (r) => r.json(),
            () => "cut",
          ),
        );
        if (!i) await expect.poll(() => asked.length, { message: path }).toBe(before + 1);
      }
      // The second one has come too.
      if (t.length > 1) await new Promise((r) => setTimeout(r, 200));
      return { ends, letGo: () => letGo(model) };
    };
    /** A turn that waits for him, and what he sends to go on. */
    const waiting = async (token: string, route: "answer" | "confirm", title: string) => {
      plans.push({ version: 1, steps: [route === "answer" ? ask : remove(), read, make(title)] });
      const r = await post(base, token, "/api/agent/turn", { text: `sigue tras ${route}` });
      const turn = (await r.json()) as { run: string; pending: { id: string } };
      return route === "answer"
        ? { run: turn.run, ask: turn.pending.id, yes: true }
        : { run: turn.run, confirmation: turn.pending.id };
    };

    it("writes nothing more, however soon the model answers, is not answered, and the other devices see where it stopped", async () => {
      const token = await login(base, "elena");
      const conversation = (
        (await (await post(base, token, "/api/agent/conversations")).json()) as {
          conversation: { id: string };
        }
      ).conversation.id;
      for (const path of ["turn", "answer", "confirm"] as const) {
        const phone = await login(base, "elena");
        const title = `Tampoco ${path}`;
        const body =
          path === "turn" ? { text: "apúntala", conversation } : await waiting(token, path, title);
        const plan = path === "turn" ? { version: 1, steps: [make(title)] } : { text: "Sillas." };
        const { ends, letGo } = await asking([phone], path, body, plan);
        signOut(phone);
        letGo();
        expect(await ends[0], path).toBe("cut");
        expect(made(title), path).toBe(false);
      }
      const r = await fetch(`${base}/api/agent/conversations/${conversation}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(((await r.json()) as { turns: object[] }).turns.at(-1)).toMatchObject({
        status: "stopped",
        error: "stopped-by-owner",
      });
    });

    it("goes on for another device that waits for the same: its «Sí», or the same message sent again", async () => {
      const token = await login(base, "elena");
      for (const path of ["turn", "confirm"] as const)
        for (const closed of [0, 1]) {
          const both = [await login(base, "elena"), await login(base, "elena")];
          const title = `Sigue ${path} ${closed}`;
          const body =
            path === "turn"
              ? { text: "apúntala", sent: `el-mismo-mensaje-${closed}` }
              : await waiting(token, path, title);
          const plan = path === "turn" ? { version: 1, steps: [make(title)] } : { text: "Sillas." };
          const { ends, letGo } = await asking(both, path, body, plan);
          signOut(both[closed] as string);
          // Longer than it takes to look who still waits.
          await new Promise((r) => setTimeout(r, ENDED_EVERY_MS + 200));
          letGo();
          expect(await ends[closed], title).toBe("cut");
          expect(await ends[1 - closed], title).toMatchObject({ status: "done" });
          expect(made(title), title).toBe(true);
        }
    }, 30_000);

    it("cuts the model it was waiting for, without its answer", async () => {
      const phone = await login(base, "elena");
      const model = planner.complete;
      let signal: AbortSignal | undefined;
      planner.complete = (_, o) => {
        signal = o?.signal;
        return new Promise((_ok, no) =>
          signal?.addEventListener("abort", () => no(new Error("aborted"))),
        );
      };
      try {
        const going = post(base, phone, "/api/agent/turn", { text: "algo largo" }).then(
          () => "answered",
          () => "cut",
        );
        await expect.poll(() => !!signal).toBe(true);
        signOut(phone);
        expect(await going).toBe("cut");
      } finally {
        planner.complete = model;
      }
    });
  });

  it("a pinned conversation stays on top; a message is corrected by editing it; a card takes the owner's own words (task 27)", async () => {
    const token = await login(base, "elena");
    const put = (id: string, body: unknown) =>
      fetch(`${base}/api/agent/conversations/${id}`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
    const make = async () =>
      (
        (await (await post(base, token, "/api/agent/conversations")).json()) as {
          conversation: { id: string };
        }
      ).conversation.id;
    const pinned = await make();
    const id = await make();
    const set = (await (await put(pinned, { pinned: true })).json()) as {
      conversation: { pinned: boolean };
    };
    expect(set.conversation.pinned).toBe(true);
    expect((await put(pinned, { pinned: "sí" })).status).toBe(400);
    const create = (titulo: string) => ({
      version: 1,
      steps: [
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit(titulo)] } },
        },
      ],
    });
    plans.push(create("Pan integral"));
    const first = (await (
      await post(base, token, "/api/agent/turn", { text: "apunta pan integral", conversation: id })
    ).json()) as { run: string; status: string };
    expect(first.status).toBe("done");
    const list = (await (await get(token, "/api/agent/conversations")).json()) as {
      conversations: { id: string; pinned: boolean }[];
    };
    // Pinned first, though the other one was used after it.
    expect(list.conversations.slice(0, 2).map((c) => [c.id, c.pinned])).toEqual([
      [pinned, true],
      [id, false],
    ]);
    const titles = () =>
      host
        .store(1)
        .list("t_tarea")
        .map((x) => x.entity.values.f_titulo);
    expect(titles()).toContain("Pan integral");

    // A run that is not of this conversation is not found; one in the way of a later change is refused, nothing done.
    expect(
      (
        await post(base, token, "/api/agent/turn", {
          text: "otra",
          conversation: id,
          corrects: "no-existe",
        })
      ).status,
    ).toBe(404);
    plans.push(create("Pan de centeno"));
    const fixed = (await (
      await post(base, token, "/api/agent/turn", {
        text: "apunta pan de centeno",
        conversation: id,
        corrects: first.run,
      })
    ).json()) as { status: string; run: string };
    expect(fixed.status).toBe("done");
    expect(titles()).not.toContain("Pan integral");
    expect(titles()).toContain("Pan de centeno");
    const shown = (await (await get(token, `/api/agent/conversations/${id}`)).json()) as {
      turns: { request: string; corrected: boolean; corrects: string | null }[];
    };
    expect(shown.turns.map((t) => [t.request, t.corrected, t.corrects])).toEqual([
      ["apunta pan integral", true, null],
      ["apunta pan de centeno", false, first.run],
    ]);
    const row = host
      .store(1)
      .list("t_tarea")
      .find((x) => x.entity.values.f_titulo === "Pan de centeno");
    if (!row) throw new Error("expected the row");
    host
      .store(1)
      .update(
        row.entity.id,
        { f_titulo: { value: "Pan de centeno, dos", label: label("user", "personal", []) } },
        { actor: "user" },
      );
    const refused = await post(base, token, "/api/agent/turn", {
      text: "apunta pan de molde",
      conversation: id,
      corrects: fixed.run,
    });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe("cannot-undo");
    expect(titles()).toContain("Pan de centeno, dos");

    // Corrected already, on another device: its new words ran once, and are not run again.
    const twice = await post(base, token, "/api/agent/turn", {
      text: "apunta pan de pueblo",
      conversation: id,
      corrects: first.run,
    });
    expect(twice.status).toBe(409);
    expect(((await twice.json()) as { error: string }).error).toBe("corrected");
    expect(titles()).not.toContain("Pan de pueblo");

    // All or nothing: a setting the run rewrote, rewritten again by the owner since, keeps its row too.
    plans.push(create("Leche de avena"));
    const milk = (await (
      await post(base, token, "/api/agent/turn", {
        text: "apunta leche de avena",
        conversation: id,
      })
    ).json()) as { run: string };
    const store = host.store(1);
    keep(store, milk.run, { setting: "views/t_tarea", before: null, after: "[1]" });
    store.setSetting("views/t_tarea", "[2]");
    const kept = await post(base, token, "/api/agent/turn", {
      text: "apunta leche de soja",
      conversation: id,
      corrects: milk.run,
    });
    expect(kept.status).toBe(409);
    expect(((await kept.json()) as { error: string }).error).toBe("cannot-undo");
    expect(titles()).toContain("Leche de avena");
    expect(titles()).not.toContain("Leche de soja");
    expect(store.setting("views/t_tarea")).toBe("[2]");

    // «Otra…»: the question ends, its turn says so, and an answer of the wrong kind is refused.
    plans.push({
      version: 1,
      steps: [
        { id: "l", op: "call", tool: "entities.query", args: { type: lit("tarea") } },
        {
          id: "q",
          op: "ask",
          control: "choice",
          prompt: lit("¿Cuál?"),
          options: { ref: "$l.items" },
        },
      ],
    });
    const asks = (await (
      await post(base, token, "/api/agent/turn", { text: "marca una", conversation: id })
    ).json()) as { run: string; pending: { id: string } };
    expect(
      (
        await post(base, token, "/api/agent/answer", {
          run: asks.run,
          ask: asks.pending.id,
          words: 3,
        })
      ).status,
    ).toBe(400);
    const words = (await (
      await post(base, token, "/api/agent/answer", {
        run: asks.run,
        ask: asks.pending.id,
        words: "ninguna de esas",
      })
    ).json()) as { status: string; error: string; replies: { component: string }[] };
    expect(words).toMatchObject({ status: "stopped", error: "answered-in-words" });
    expect(words.replies.at(-1)?.component).toBe("asked");
  });

  it("A-62 · over HTTP: a server started since shows the question and goes on with its answer, with no more than the device that gives it may do", async () => {
    const token = await login(base, "elena");
    const made = (await (await post(base, token, "/api/agent/conversations")).json()) as {
      conversation: { id: string };
    };
    const { id } = made.conversation;
    const titles = () =>
      host
        .store(1)
        .list("t_tarea")
        .map((e) => e.entity.values.f_titulo);
    const question = {
      version: 1,
      steps: [
        ...ask.steps,
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: lit("tarea"),
            values: { fn: "obj", args: [lit("titulo"), { ref: "$q" }] },
          },
        },
      ],
    };
    const planner = fakePlanner([]);
    const restarted = async () => {
      const next = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
      next.turnBox = jsBox();
      const again = makeApp({
        db,
        key: randomBytes(32),
        feeds: new Feeds(async () => ""),
        guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
        agent: next,
      });
      const server = serve(again, "tailnet");
      return { url: await listen(server), stop: () => server.close() };
    };
    const device = sessionUser(db, token)?.device ?? "";
    const trust = (t: string) =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, device);
    for (const [from, word] of [
      ["personal", "Comprar tierra"],
      ["shared", "Comprar abono"],
    ] as const) {
      plans.length = 0;
      plans.push(question);
      const asks = (await (
        await post(base, token, "/api/agent/turn", { text: "apunta una", conversation: id })
      ).json()) as { run: string; pending: { id: string } };
      const now = await restarted();
      trust(from);
      try {
        const answer = async () =>
          (await (
            await post(now.url, token, "/api/agent/answer", {
              run: asks.run,
              ask: asks.pending.id,
              text: word,
            })
          ).json()) as { status: string; error: string | null; proposals: unknown[] };
        const done = await answer();
        expect(done).toMatchObject({ status: "done", error: null });
        expect(done.proposals).toHaveLength(from === "shared" ? 1 : 0);
        expect(await answer()).toMatchObject({ status: "stopped", error: "nothing-pending" });
        expect(titles().filter((t) => t === word)).toHaveLength(from === "shared" ? 0 : 1);
      } finally {
        trust("personal");
        now.stop();
      }
    }
  });

  it("«antes te he dicho X, pero es Y»: the planner asks to take back that turn, the owner says yes on a card, and it is corrected as editing it would (C1)", async () => {
    const token = await login(base, "elena");
    const id = (
      (await (await post(base, token, "/api/agent/conversations")).json()) as {
        conversation: { id: string };
      }
    ).conversation.id;
    const create = (titulo: string) => ({
      id: `c${titulo.length}`,
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit(titulo)] } },
    });
    const undo = {
      id: "u",
      op: "call",
      tool: "turns.undo",
      args: { turn: { ref: "$history[0].turn" } },
    };
    const titles = () =>
      host
        .store(1)
        .list("t_tarea")
        .map((x) => x.entity.values.f_titulo);
    plans.push({ version: 1, steps: [create("Cita con la dentista")] });
    const first = (await (
      await post(base, token, "/api/agent/turn", {
        text: "apunta la cita con la dentista",
        conversation: id,
      })
    ).json()) as { run: string };
    expect(titles()).toContain("Cita con la dentista");

    // What that turn asked is written again: a plan that copies it from the history (the code binds of each turn
    // only its `turn`) is mended before anything runs, so nothing is taken back with nothing redone (task 27, the
    // real model's run, 1 of 3).
    plans.push({
      version: 1,
      steps: [
        undo,
        {
          ...create("x"),
          args: {
            type: lit("tarea"),
            values: { fn: "obj", args: [lit("titulo"), { ref: "$history[0].request" }] },
          },
        },
      ],
    });
    asked.length = 0;
    plans.push({ version: 1, steps: [undo, create("Cita con el dentista")] });
    const asks = (await (
      await post(base, token, "/api/agent/turn", {
        text: "antes te he dicho la dentista, pero es el dentista",
        conversation: id,
      })
    ).json()) as {
      run: string;
      status: string;
      pending: { kind: string; id: string; view: unknown };
    };
    // The owner's touch (P21): a card first, saying which turn; nothing is taken back before his yes.
    expect(asks).toMatchObject({ status: "waiting", pending: { kind: "confirm" } });
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(asked[1])).toContain("history-only-turn");
    expect(JSON.stringify(asks.pending.view)).toContain("apunta la cita con la dentista");
    expect(titles()).toContain("Cita con la dentista");
    const done = (await (
      await post(base, token, "/api/agent/confirm", {
        run: asks.run,
        confirmation: asks.pending.id,
      })
    ).json()) as { status: string; corrects?: string };
    expect(done).toMatchObject({ status: "done", corrects: first.run });
    expect(titles()).not.toContain("Cita con la dentista");
    expect(titles()).toContain("Cita con el dentista");
    const shown = (await (
      await fetch(`${base}/api/agent/conversations/${id}`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()) as { turns: { request: string; corrected: boolean; corrects: string | null }[] };
    expect(shown.turns.map((t) => [t.corrected, t.corrects])).toEqual([
      [true, null],
      [false, first.run],
    ]);

    // The same turn again: already corrected, nothing is done and it says so.
    plans.push({ version: 1, steps: [undo] });
    const again = (await (
      await post(base, token, "/api/agent/turn", {
        text: "y deshaz lo primero otra vez",
        conversation: id,
      })
    ).json()) as { run: string; pending: { id: string } };
    const twice = (await (
      await post(base, token, "/api/agent/confirm", {
        run: again.run,
        confirmation: again.pending.id,
      })
    ).json()) as { status: string; error: string };
    expect(twice).toMatchObject({ status: "stopped", error: "tool-corrected" });
    expect(titles()).toContain("Cita con el dentista");

    // Another conversation has none of this one's turns: there is nothing there to take back.
    const other = (
      (await (await post(base, token, "/api/agent/conversations")).json()) as {
        conversation: { id: string };
      }
    ).conversation.id;
    plans.push({ version: 1, steps: [undo] });
    const elsewhere = (await (
      await post(base, token, "/api/agent/turn", {
        text: "deshaz lo de antes",
        conversation: other,
      })
    ).json()) as { status: string; pending: unknown };
    expect(elsewhere).toMatchObject({ status: "stopped", pending: null });
    expect(titles()).toContain("Cita con el dentista");

    // Background work has no turn of the owner's to take back, nor his card to ask on.
    const background = await host.agent(1).background({ version: 1, steps: [undo] });
    expect(background).toMatchObject({ status: "stopped", pending: null });
    expect(titles()).toContain("Cita con el dentista");
  });

  it("a plan that took back an earlier turn and stops after, at any step, leaves that turn as it was: its data, its proposals, its Undo, no «Corregido» (task 120)", async () => {
    const token = await login(base, "elena");
    const id = (
      (await (await post(base, token, "/api/agent/conversations")).json()) as {
        conversation: { id: string };
      }
    ).conversation.id;
    const store = host.store(1);
    const create = (titulo: string) => ({
      id: `c${titulo.length}`,
      op: "call",
      tool: "entities.create",
      args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit(titulo)] } },
    });
    const undo = {
      id: "u",
      op: "call",
      tool: "turns.undo",
      args: { turn: { ref: "$history[0].turn" } },
    };
    const titles = () =>
      store
        .list("t_tarea")
        .map((x) => x.entity.values.f_titulo)
        .filter((t) => String(t).startsWith("Revisión"));
    const turns = async () =>
      (
        (await (
          await fetch(`${base}/api/agent/conversations/${id}`, {
            headers: { authorization: `Bearer ${token}` },
          })
        ).json()) as { turns: { corrected: boolean; corrects: string | null }[] }
      ).turns.map((t) => [t.corrected, t.corrects]);
    const yes = async (t: { run: string; pending: { id: string } }) =>
      (await (
        await post(base, token, "/api/agent/confirm", { run: t.run, confirmation: t.pending.id })
      ).json()) as {
        run: string;
        status: string;
        error: string | null;
        corrects?: string;
        changed: boolean;
        notices: { code: string }[];
        pending: { id: string; kind: string } | null;
      };
    const say = async (text: string) =>
      (await (await post(base, token, "/api/agent/turn", { text, conversation: id })).json()) as {
        run: string;
        status: string;
        pending: { id: string; kind: string };
      };

    // The turn to correct: a task, a setting it rewrote beside the log, a proposal waiting in the Bandeja.
    plans.push({ version: 1, steps: [create("Revisión el jueves")] });
    const first = await say("apunta la revisión el jueves");
    keep(store, first.run, { setting: "views/t_tarea", before: null, after: "[7]" });
    store.setSetting("views/t_tarea", "[7]");
    store.journal.addProposal({
      id: "p_revision",
      run: first.run,
      tool: "entities.create",
      args: { values: {}, origins: [] },
      view: { tool: "entities.create", title: "Crear", rows: [], marks: [] } as never,
      sources: [],
      created: Date.now(),
    });
    const asThen = () => {
      expect(titles()).toEqual(["Revisión el jueves"]);
      expect(store.setting("views/t_tarea")).toBe("[7]");
      expect(store.journal.proposal("p_revision")?.status).toBe("pending");
    };
    asThen();

    // A tool fails after the owner's yes: what the plan did is undone, and the turn it took back comes back with it.
    plans.push({
      version: 1,
      steps: [
        undo,
        create("Revisión el viernes"),
        {
          id: "x",
          op: "call",
          tool: "entities.update",
          args: {
            id: lit("e_no_existe"),
            values: { fn: "obj", args: [lit("titulo"), lit("x")] },
          },
        },
      ],
    });
    const failed = await yes(await say("antes te he dicho el jueves, pero es el viernes"));
    expect(failed).toMatchObject({ status: "stopped", changed: false });
    expect(failed.corrects).toBeUndefined();
    expect(failed.notices.map((n) => n.code)).toContain("undone");
    asThen();
    expect(await turns()).toEqual([
      [false, null],
      [false, null],
    ]);

    // What it was to change instead is not there: it says so, and the turn it took back comes back too (D-163).
    plans.push({
      version: 1,
      steps: [
        undo,
        {
          id: "q",
          op: "call",
          tool: "entities.query",
          args: { type: lit("tarea"), field: lit("titulo"), equals: lit("Nada así") },
        },
        { id: "d", op: "call", tool: "entities.delete", args: { id: { ref: "$q[0].id" } } },
      ],
    });
    const none = await yes(await say("no, borra la otra"));
    expect(none).toMatchObject({ status: "done", error: null, changed: false });
    expect(none.corrects).toBeUndefined();
    expect(none.notices.map((n) => n.code)).toEqual(["undone", "stopped-there"]);
    asThen();
    expect(await turns()).toEqual([
      [false, null],
      [false, null],
      [false, null],
    ]);

    // The owner says no to a later card: the same.
    store.create(
      "t_tarea",
      {
        f_titulo: {
          value: "Llamar al taller",
          label: label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]),
        },
      },
      { actor: "user" },
      "e_taller",
    );
    plans.push({
      version: 1,
      steps: [
        undo,
        create("Revisión el viernes"),
        { id: "d", op: "call", tool: "entities.delete", args: { id: lit("e_taller") } },
      ],
    });
    const card = await yes(await say("antes te he dicho el jueves, pero es el viernes"));
    expect(card).toMatchObject({ status: "waiting", pending: { kind: "confirm" } });
    const declined = (await (
      await post(base, token, "/api/agent/decline", {
        run: card.run,
        confirmation: card.pending?.id,
      })
    ).json()) as { status: string; error: string; corrects?: string; notices: { code: string }[] };
    expect(declined).toMatchObject({ status: "stopped", error: "declined" });
    expect(declined.corrects).toBeUndefined();
    expect(declined.notices.map((n) => n.code)).toContain("undone");
    asThen();
    expect(store.get("e_taller")?.entity.deleted).toBeUndefined();

    // It stops on a later card (the owner answers a question in his own words): while it waits, the turn is taken
    // back and marked, but the run does not correct it yet (`corrects`); once it stops, it is as it was.
    plans.push({
      version: 1,
      steps: [
        undo,
        create("Revisión el viernes"),
        {
          id: "q",
          op: "ask",
          control: "choice",
          prompt: lit("¿A qué hora?"),
          options: { fn: "list", args: [lit("10:00"), lit("12:00")] },
        },
      ],
    });
    const waits = await yes(await say("antes te he dicho el jueves, pero es el viernes"));
    expect(waits).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
    expect(waits.corrects).toBeUndefined();
    expect(titles()).toEqual(["Revisión el viernes"]);
    expect((await turns())[0]).toEqual([true, null]);
    const words = (await (
      await post(base, token, "/api/agent/answer", {
        run: waits.run,
        ask: waits.pending?.id,
        words: "mejor otro día",
      })
    ).json()) as { status: string; error: string; corrects?: string };
    expect(words).toMatchObject({ status: "stopped", error: "answered-in-words" });
    expect(words.corrects).toBeUndefined();
    asThen();
    expect((await turns()).map(([corrected]) => corrected)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);

    // Its own Undo still takes all of it back, the setting beside the log too.
    const undone = await post(base, token, `/api/agent/runs/${first.run}/undo`, {});
    expect(undone.status).toBe(200);
    expect(titles()).toEqual([]);
    expect(store.setting("views/t_tarea")).toBeNull();

    // A correction that went through is one run: its Deshacer brings the turn it corrected back, unmarked.
    plans.push({ version: 1, steps: [create("Revisión el lunes")] });
    const monday = await say("apunta la revisión el lunes");
    plans.push({
      version: 1,
      steps: [
        { ...undo, args: { turn: { ref: "$history[5].turn" } } },
        create("Revisión el martes"),
      ],
    });
    const done = await yes(await say("antes te he dicho el lunes, pero es el martes"));
    expect(done).toMatchObject({ status: "done", corrects: monday.run });
    expect(titles()).toEqual(["Revisión el martes"]);
    expect((await turns()).at(-2)).toEqual([true, null]);
    expect((await post(base, token, `/api/agent/runs/${done.run}/undo`, {})).status).toBe(200);
    expect(titles()).toEqual(["Revisión el lunes"]);
    expect((await turns()).at(-2)).toEqual([false, null]);
  });

  it("every kind of answer is checked by the server: its shape here, its kind and its card in the agent (C3)", async () => {
    const token = await login(base, "elena");
    const id = (
      (await (await post(base, token, "/api/agent/conversations")).json()) as {
        conversation: { id: string };
      }
    ).conversation.id;
    const ask = (control: string) => ({
      version: 1,
      steps: [
        { id: "q", op: "ask", control, prompt: lit("¿Y bien?") },
        {
          id: "r",
          op: "reply",
          component: "text",
          data: { template: lit("{a}"), a: { ref: "$q" } },
        },
      ],
    });
    const turn = async (control: string) => {
      plans.push(ask(control));
      return (await (
        await post(base, token, "/api/agent/turn", { text: "pregúntame", conversation: id })
      ).json()) as { run: string; pending: { id: string; control: string; seen: string } };
    };
    const answer = (t: { run: string; pending: { id: string } }, a: Record<string, unknown>) =>
      post(base, token, "/api/agent/answer", { run: t.run, ask: t.pending.id, ...a });

    const n = await turn("number");
    expect(n.pending).toMatchObject({ control: "number" });
    expect(n.pending.seen).toMatch(/^[0-9a-f]{32}$/);
    expect((await answer(n, { number: "12" })).status).toBe(400);
    expect((await answer(n, { choices: [1.5] })).status).toBe(400);
    expect(((await (await answer(n, { yes: true })).json()) as { error: string }).error).toBe(
      "wrong-answer",
    );
    const stale = (await (await answer(n, { number: 12, seen: "x".repeat(32) })).json()) as {
      status: string;
      error: string;
    };
    expect(stale).toMatchObject({ status: "waiting", error: "changed" });
    const twelve = (await (await answer(n, { number: 12, seen: n.pending.seen })).json()) as {
      status: string;
    };
    expect(twelve.status).toBe("done");

    const d = await turn("date");
    expect((await answer(d, { date: 20261120 })).status).toBe(400);
    expect(
      ((await (await answer(d, { date: "2026-11-31" })).json()) as { error: string }).error,
    ).toBe("wrong-answer");
    expect(
      ((await (await answer(d, { date: "2026-11-30" })).json()) as { status: string }).status,
    ).toBe("done");

    const y = await turn("yesno");
    expect((await answer(y, { yes: "sí" })).status).toBe(400);
    expect(((await (await answer(y, { yes: true })).json()) as { status: string }).status).toBe(
      "done",
    );
  });
});

describe("the flows of before over the API (AU-229)", () => {
  it("AU-229 · none of their routes answers, with one still in the store", async () => {
    const h = { authorization: `Bearer ${await login(base, "elena")}` };
    flowBefore(host.store(1), {
      id: "de-antes",
      name: "De antes",
      trigger: { manual: true },
      plan: { version: 1, steps: [] },
    });
    for (const [method, path] of [
      ["GET", ""],
      ["POST", ""],
      ["GET", "/de-antes"],
      ["PUT", "/de-antes"],
      ["POST", "/de-antes/run"],
      ["PUT", "/de-antes/enabled"],
    ] as const) {
      const r = await fetch(`${base}/api/agent/flows${path}`, { method, headers: h });
      expect([method, path, r.status]).toEqual([method, path, 404]);
    }
  });
});

describe("«Automatizaciones», asked for by itself", () => {
  it("AU-221 · AU-152 · Boni's own are brought up to date before its rows are read, as on the map", async () => {
    const h = { authorization: `Bearer ${await login(base, "elena")}` };
    const current = vi.spyOn(host, "boniCurrent");
    const r = await fetch(`${base}/api/data/types/${SYS_AUTOMATIONS}/rows`, { headers: h });
    expect(r.status).toBe(200);
    expect(current).toHaveBeenCalledWith(1);
    current.mockRestore();
  });
});

describe("the inbox checked again when it is seen and when it is accepted (task 73)", () => {
  it("a card whose hour passed says so, and «Aceptar» without that word is stopped, not taken", async () => {
    const token = await login(base, "elena");
    const h = { authorization: `Bearer ${token}` };
    const store = host.store(1);
    store.applySchema(
      {
        op: "add_field",
        type: "t_tarea",
        field: {
          id: "f_fecha",
          key: "fecha",
          name: "Fecha",
          type: "date",
          label: label("user", "personal", []),
        },
      },
      { actor: "user" },
    );
    // Proposed from a mail of yesterday («hoy»): yesterday, by the server's clock and zone.
    const yesterday = dayToIso(todayIn(host.tz, host.now()) - 1);
    const [id] = (
      await host.agent(1).background({
        version: 1,
        steps: [
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            args: {
              type: lit("tarea"),
              values: {
                fn: "obj",
                args: [lit("titulo"), lit("Entregar el acta"), lit("fecha"), lit(yesterday)],
              },
            },
          },
        ],
      })
    ).proposals;
    if (!id) throw new Error("no proposal");
    const cards = (await (await fetch(`${base}/api/agent/proposals`, { headers: h })).json()) as {
      proposals: {
        id: string;
        card: { day: string | null; now: { fromToday: number | null; state: string | null } };
      }[];
    };
    const card = cards.proposals.find((p) => p.id === id)?.card;
    expect(card?.day).toBe(yesterday);
    expect(card?.now).toEqual({ fromToday: -1, state: "past" });
    // Pressed on a card that showed no word (seen before it passed): 409 with the word it has now, still pending.
    const stopped = await post(base, token, `/api/agent/proposals/${id}/accept`, {});
    expect(stopped.status).toBe(409);
    expect(await stopped.json()).toEqual({ error: "changed", state: "past" });
    expect(store.journal.proposal(id)?.status).toBe("pending");
    // The conversation's «acéptala» shows no word: stopped the same way.
    expect(
      await acceptCorrected(
        host,
        { account: 1, device: "movil-ejemplo", trust: "personal" },
        id,
        undefined,
      ),
    ).toEqual({ error: "changed", state: "past" });
    // Pressed on the card that says «Ya pasó»: his decision, taken.
    const taken = await post(base, token, `/api/agent/proposals/${id}/accept`, { seen: "past" });
    expect(taken.status).toBe(200);
    expect(store.journal.proposal(id)?.status).toBe("accepted");
  });
});

describe("«¿Lo recuerdo?»: what the model wants to remember (task 157, A-11)", () => {
  it("waits in the Bandeja with its words whole, and is kept as the owner answers: his words, or none", async () => {
    const token = await login(base, "elena");
    const get = async (path: string) =>
      (await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } })).json();
    const kept = () =>
      host
        .store(1)
        .list("memory")
        .map((e) => e.entity.values.f_text);
    const said = `Los martes no está. ${"Muy largo. ".repeat(30)}Fin`;
    const ask = async (text: string) => {
      plans.push({
        version: 1,
        steps: [{ id: "m", op: "call", tool: "memory.save", args: { text: lit(text) } }],
      });
      const r = await (await post(base, token, "/api/agent/turn", { text: "no puedo" })).json();
      return (r as { proposals: string[] }).proposals[0] as string;
    };
    const id = await ask(said);
    expect(kept()).toEqual([]);
    const { proposals } = (await get("/api/agent/proposals")) as {
      proposals: { id: string; card: { title: string } }[];
    };
    expect(proposals.find((p) => p.id === id)?.card.title).toBe(said);
    // «acepta eso» from a turn: its card names it with every word, never cut, since his yes is to them.
    expect(pendingFacts(host.store(1), { mailAccount: null })[0]?.title).toBe(said);
    const accept = (which: string, edits?: unknown) =>
      post(base, token, `/api/agent/proposals/${which}/accept`, edits ? { edits } : {});
    // What does not fit is refused, and the question still waits.
    for (const [edits, error] of [
      [{ title: "  " }, "bad-title"],
      [{ title: "a".repeat(2001) }, "bad-title"],
      [{ collection: "t_tarea" }, "edit-not-allowed"],
      [{ title: "x", done: true }, "edit-not-allowed"],
    ] as const) {
      const r = await accept(id, edits);
      expect([r.status, await r.json()]).toEqual([400, { error }]);
    }
    expect(kept()).toEqual([]);
    expect((await accept(id, { title: " Los martes por la tarde no puedo\n" })).status).toBe(200);
    expect(kept()).toEqual(["Los martes por la tarde no puedo"]);
    // A «No» from another device that still shows it does not say it was not remembered: it stays kept.
    const late = await post(base, token, `/api/agent/proposals/${id}/reject`);
    expect([late.status, await late.json()]).toEqual([409, { error: "no-such-proposal" }]);
    expect(kept()).toHaveLength(1);
    // «No» keeps nothing.
    const other = await ask("Prefiere el té");
    expect((await post(base, token, `/api/agent/proposals/${other}/reject`)).status).toBe(200);
    expect(kept()).toHaveLength(1);
  });
});

describe("«Memoria»: what Boni remembers, for the owner to correct, move or take out (task 241, A-11)", () => {
  const setup = async () => {
    const token = await login(base, "elena");
    const h = { authorization: `Bearer ${token}` };
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: { ...h, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, body: await r.json() };
    };
    const list = async () =>
      (await call("GET", "/api/data/memories")).body.memories as MemoryView[];
    const undo = (seq: number) => call("POST", "/api/data/audit/undo", { seqs: [seq] });
    /** One turn of his, in a conversation of its own, that remembers `text`. */
    const turn = async (said: string, text: unknown) => {
      const made = await call("POST", "/api/agent/conversations", {});
      const conversation = made.body.conversation.id as string;
      plans.push({
        version: 1,
        steps: [{ id: "m", op: "call", tool: "memory.save", args: { text } }],
      });
      const r = await call("POST", "/api/agent/turn", { text: said, conversation });
      return { conversation, proposal: r.body.proposals[0] as string | undefined };
    };
    return { token, call, list, undo, turn };
  };
  const of = (all: MemoryView[], text: string) => {
    const m = all.find((x) => x.text === text);
    if (!m) throw new Error(`nothing remembered as «${text}»`);
    return m;
  };
  /** What the planner of the next turn is told it remembers. */
  const told = () => {
    const plan = memoriesOf(host.store(1)).filter((m) => m.state === "used");
    return plan.map((m) => m.text);
  };

  it("each thing in its part, with where it comes from: his words, or a question he said yes to, and in the part he chose", async () => {
    const { call, list, turn } = await setup();
    const his = await turn("recuerda que soy de Ejemplo", { quote: "soy de Ejemplo" });
    const asked = await turn("mejor corto", lit("Prefiere respuestas cortas"));
    const card = (await call("GET", "/api/agent/proposals")).body.proposals.find(
      (p: { id: string }) => p.id === asked.proposal,
    );
    expect(card.memory).toEqual({ part: "fact", closed: false });
    const accept = `/api/agent/proposals/${asked.proposal}/accept`;
    for (const part of ["other", null, 1])
      expect((await call("POST", accept, { edits: { part } })).body).toEqual({ error: "bad-part" });
    expect((await call("POST", accept, { edits: { part: "you" } })).status).toBe(200);
    const all = await list();
    expect(of(all, "soy de Ejemplo")).toMatchObject({
      part: "fact",
      state: "used",
      changed: null,
      from: {
        how: "words",
        conversation: his.conversation,
        said: "recuerda que soy de Ejemplo",
      },
    });
    expect(of(all, "Prefiere respuestas cortas")).toMatchObject({
      part: "you",
      state: "used",
      from: { how: "asked", conversation: asked.conversation, said: "mejor corto" },
    });
    // «Deshacer» of the «Sí» takes it out, with its part, and the question waits again.
    const accepted = of(all, "Prefiere respuestas cortas").id;
    const run = host.store(1).log({ target: accepted })[0]?.run;
    expect(
      (await call("POST", `/api/agent/proposals/${asked.proposal}/restore`, { run })).status,
    ).toBe(200);
    expect((await list()).some((m) => m.id === accepted)).toBe(false);
  });

  it("corrected, moved and taken out, the planner has it as it is now, and each is undone; a change made meanwhile is not written over", async () => {
    const { call, list, undo, turn } = await setup();
    await turn("recuerda que me gusta el té", { quote: "me gusta el té" });
    const first = of(await list(), "me gusta el té");
    const at = `/api/data/memories/${first.id}`;
    const put = (body: unknown) => call("PUT", at, body);
    for (const [body, error] of [
      [{ text: "  " }, "bad-text"],
      [{ text: "a".repeat(2001) }, "bad-text"],
      [{ part: "otra" }, "bad-part"],
      [{}, "bad-request"],
    ] as const)
      expect(await put({ version: first.version, ...body })).toEqual({
        status: 400,
        body: { error },
      });
    const changed = await put({ version: first.version, text: " me gusta el café\n" });
    expect(changed.body.memory).toMatchObject({ text: "me gusta el café", part: "fact" });
    expect(changed.body.memory.changed).not.toBeNull();
    expect(told()).toContain("me gusta el café");
    expect(told()).not.toContain("me gusta el té");
    // From a screen that still shows it as it was: nothing is written over, nor taken out.
    expect(await put({ version: first.version, text: "otra cosa" })).toEqual({
      status: 409,
      body: { error: "changed" },
    });
    expect((await call("DELETE", `${at}?version=${first.version}`)).status).toBe(409);
    expect((await undo(changed.body.undo)).status).toBe(200);
    const back = of(await list(), "me gusta el té");
    expect(back.changed).toBeNull();
    const moved = await put({ version: back.version, part: "you" });
    expect(moved.body.memory).toMatchObject({ text: "me gusta el té", part: "you", changed: null });
    expect((await undo(moved.body.undo)).status).toBe(200);
    const again = of(await list(), "me gusta el té");
    expect(again.part).toBe("fact");
    // Two changes are taken back one after the other, the last one first.
    const one = await put({ version: again.version, text: "me gusta el mate" });
    const two = await put({ version: one.body.memory.version, part: "you" });
    expect((await undo(one.body.undo)).status).toBe(409);
    expect((await undo(two.body.undo)).status).toBe(200);
    expect((await undo(one.body.undo)).status).toBe(200);
    const last = of(await list(), "me gusta el té");
    expect(last).toMatchObject({ part: "fact", changed: null });
    const gone = await call("DELETE", `${at}?version=${last.version}`);
    expect(gone.status).toBe(200);
    expect(told()).not.toContain("me gusta el té");
    expect((await call("DELETE", `${at}?version=${again.version}`)).status).toBe(404);
    expect((await undo(gone.body.undo)).status).toBe(200);
    expect(told()).toContain("me gusta el té");
  });

  it("what a model kept before Boni asked is there and waits: it is used once he says yes, with its words or his", async () => {
    const { call, list, undo } = await setup();
    const store = host.store(1);
    const l = label("model", "personal", [{ kind: "model", id: "plan" }]);
    const { id } = store.create(
      "memory",
      { f_text: { value: "Vive en Ejemplo", label: l } },
      { actor: "system" },
    ).entity;
    const m = of(await list(), "Vive en Ejemplo");
    expect(m).toMatchObject({ part: "fact", state: "asks", from: { how: "model", said: null } });
    // Moving it is not a yes.
    const moved = await call("PUT", `/api/data/memories/${id}`, {
      version: m.version,
      part: "you",
    });
    expect(moved.body.memory).toMatchObject({ state: "asks", part: "you" });
    expect(told()).not.toContain("Vive en Ejemplo");
    const yes = await call("PUT", `/api/data/memories/${id}`, {
      version: moved.body.memory.version,
      text: m.text,
    });
    expect(yes.body.memory).toMatchObject({ state: "used", part: "you", changed: null });
    expect(told()).toContain("Vive en Ejemplo");
    expect((await undo(yes.body.undo)).status).toBe(200);
    expect(told()).not.toContain("Vive en Ejemplo");
  });

  it("what comes from something he keeps from the models says so, and corrected it stays kept", async () => {
    const { call, list } = await setup();
    const kept = { ...label("user", "personal", []), noModel: true as const };
    const { id } = host
      .store(1)
      .create(
        "memory",
        { f_text: { value: "Un dato cerrado", label: kept } },
        { actor: "system" },
      ).entity;
    const m = of(await list(), "Un dato cerrado");
    expect(m.state).toBe("closed");
    const r = await call("PUT", `/api/data/memories/${id}`, {
      version: m.version,
      text: "Un dato",
    });
    expect(r.body.memory).toMatchObject({ text: "Un dato", state: "closed" });
    expect(told()).not.toContain("Un dato");
  });

  it(
    "500 of them, each said in a turn of 2,000, are read newest first, under 600 ms (A-15)",
    TIMED,
    async () => {
      const { list } = await setup();
      const store = host.store(1);
      const l = label("user", "personal", []);
      const conversation = createConversation(store, { title: "Un año", now: 1 });
      store.batch(() => {
        for (let i = 0; i < 2000; i++)
          recordTurn(store, {
            id: null,
            conversation,
            request: `Mensaje número ${i}`,
            run: `r_volumen_${i}`,
            status: "done",
            replies: [],
            pending: null,
            error: null,
            at: i,
          });
        for (let i = 0; i < 500; i++)
          store.create(
            "memory",
            { f_text: { value: `Recuerdo número ${i}`, label: l } },
            { actor: "system", run: `r_volumen_${i * 4}` },
          );
      });
      const t = clock();
      const all = await list();
      under(clock() - t, 600, "clock", "500 memories");
      expect(all.length).toBeGreaterThanOrEqual(500);
      expect(of(all, "Recuerdo número 7").from).toEqual({
        how: "words",
        conversation,
        said: "Mensaje número 28",
      });
      expect(all.map((m) => m.at)).toEqual(all.map((m) => m.at).sort((a, b) => b - a));
    },
  );

  it("only on a personal device, and never at the public entry", async () => {
    const { token, call } = await setup();
    const h = { headers: { authorization: `Bearer ${token}` } };
    expect((await fetch(`${pub}/api/data/memories`, h)).status).toBe(404);
    const device = sessionUser(db, token)?.device ?? "";
    const trust = (t: string) =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, device);
    trust("shared");
    expect((await call("GET", "/api/data/memories")).status).toBe(403);
    expect((await call("DELETE", "/api/data/memories/e_x?version=1")).status).toBe(403);
    trust("personal");
  });
});

describe("a message the server was answering when it stopped (task 324)", () => {
  it("ends saying so when it starts again, and one that waits for his answer goes on waiting", async () => {
    const token = await login(base, "elena");
    const h = { headers: { authorization: `Bearer ${token}` } };
    const made = await (await post(base, token, "/api/agent/conversations", {})).json();
    const id = made.conversation.id as string;
    plans.length = 0;
    plans.push({
      version: 1,
      steps: [{ id: "q", op: "ask", control: "text", prompt: lit("¿Qué?") }],
    });
    await post(base, token, "/api/agent/turn", { text: "pregunta", conversation: id });
    // The model never answers while this server lives.
    let go = (_: unknown) => {};
    plans.push(new Promise((r) => (go = r)));
    const cut = post(base, token, "/api/agent/turn", { text: "a medias", conversation: id });
    const kept = async () =>
      (await (await fetch(`${base}/api/agent/conversations/${id}`, h)).json()).turns.map(
        (t: { status: string; error: string | null; working?: boolean }) => [
          t.status,
          t.error,
          t.working === true,
        ],
      );
    await vi.waitFor(async () => expect(await kept()).toHaveLength(2));
    expect(await kept()).toEqual([
      ["waiting", null, false],
      ["waiting", null, true],
    ]);
    const next = new AgentHost({ dataDir: dir, providers: null });
    next.store(1);
    next.close();
    expect((await kept()).map((x: unknown[]) => x.slice(0, 2))).toEqual([
      ["waiting", null],
      ["stopped", "cut-short"],
    ]);
    go({ version: 1, steps: [] });
    await cut;
  });
});

describe("what he is doing, for the chat (D-180, A-12)", () => {
  it("D-180 · born closed; opened in Privacidad, a turn of his is told its name and since when, and nothing of what tells of it; from a shared device, none; closed again, nor what was answered then", async () => {
    SITUATIONS.on = true;
    try {
      const token = await login(base, "elena");
      const store = host.store(1);
      const call = async (method: string, path: string, body?: unknown) => {
        const r = await fetch(`${base}${path}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return { status: r.status, body: await r.json() };
      };
      const at = "/api/data/intention";
      const { conversation } = (await call("POST", "/api/agent/conversations", {})).body;
      /** All that the model is asked with, and what it says of what he does. */
      const told = async (reply = "De acuerdo") => {
        plans.push({
          version: 1,
          steps: [{ id: "r", op: "reply", component: "text", data: { template: lit(reply) } }],
        });
        const r = await call("POST", "/api/agent/turn", {
          text: "hola",
          conversation: conversation.id,
        });
        expect(r.body.status).toBe("done");
        const { input } = asked.at(-1) as { input: { doing?: { now: unknown } } };
        // Told, and not kept: with the hour of each call it would be a history of his days (docs/situaciones.md §7).
        const [kept] = store.journal.modelCalls(r.body.run);
        expect(JSON.stringify(kept?.request)).toContain("hola");
        expect(JSON.stringify(kept?.request)).not.toMatch(/"doing"|En el coche/);
        return { now: input.doing?.now, all: JSON.stringify(asked.at(-1)) };
      };
      const place = store.observations.putPlace(newPlace("Oficina inventada", 40.4, 0));
      const device = { id: "d_ejemplo", name: "Aparato inventado" };
      const made = (name: string, signs: object[]) => {
        const s = addSituation(store, device, { name, signs });
        if (typeof s === "string") throw new Error(s);
        return s.id;
      };
      made("En el despacho", [{ kind: "place", place: place.id as string }]);
      const car = made("En el coche", [{ kind: "bluetooth" }]);
      const since = Date.now() - 3_600_000;
      sayByHand(store, car, { on: true }, since);

      expect((await call("GET", at)).body.chat).toBe(false);
      expect((await told()).all).not.toContain("coche");
      for (const bad of [{ chat: 1 }, { chat: true, now: null }])
        expect((await call("PUT", at, bad)).status).toBe(400);
      expect((await call("PUT", at, { chat: true })).body.chat).toBe(true);
      const open = await told("Vas en marcha: te lo dejo para luego");
      const local = new Intl.DateTimeFormat("sv-SE", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: host.tz,
      }).format(since);
      expect(open.now).toEqual([{ name: "En el coche", since: local }]);
      for (const not of ["despacho", "Oficina", "inventado", "d_ejemplo", "bluetooth", car])
        expect(open.all, not).not.toContain(not);

      // A device that others use too is told nothing, though he writes there.
      const { device: mine = "" } = sessionUser(db, token) ?? {};
      const trust = (t: string) =>
        db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, mine);
      trust("shared");
      expect((await told()).now).toBeUndefined();
      expect((await call("PUT", at, { chat: false })).status).toBe(403);
      trust("personal");

      expect((await told()).all).toContain("Vas en marcha");
      // With nothing going on, no word of it.
      sayByHand(store, car, { on: false }, Date.now());
      expect((await told()).all).not.toContain('"doing"');
      sayByHand(store, car, { on: true }, Date.now());
      await call("PUT", at, { chat: false });
      const shut = await told("Después de cerrar");
      expect(shut.now).toBeUndefined();
      expect(shut.all).not.toContain("Vas en marcha");
      expect((await told()).all).toContain("Después de cerrar");
      // Opened again, it is as it was.
      await call("PUT", at, { chat: true });
      expect((await told()).all).toContain("Vas en marcha");
      // With none of it on this server, as closed.
      SITUATIONS.on = false;
      const off = await told();
      expect([off.now, off.all.includes("Vas en marcha")]).toEqual([undefined, false]);
    } finally {
      SITUATIONS.on = false;
    }
  });

  it("D-180 · what Boni proposes of a situation waits in the Bandeja of a device of his alone, and his «Sí» there is its rule", async () => {
    SITUATIONS.on = true;
    try {
      const token = await login(base, "elena");
      const store = host.store(1);
      const call = async (method: string, path: string, body?: unknown) => {
        const r = await fetch(`${base}${path}`, {
          method,
          headers: { authorization: `Bearer ${token}` },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return { status: r.status, body: await r.json() };
      };
      const s = addSituation(store, { id: "d", name: "Aparato" }, { name: "Dando clase" });
      if (typeof s === "string") throw new Error(s);
      sayByHand(store, s.id, { on: true }, Date.now());
      for (let i = 0; i < 4; i++) noteCall(store, "passed", Date.now());
      const waits = async () => (await call("GET", "/api/agent/requests")).body.habits;
      expect(await waits()).toEqual([]);
      const emitted = vi.spyOn(host, "emit");
      await host.door.tick([1]);
      expect(emitted.mock.calls).toContainEqual([1, "requests", {}]);
      const card = { situation: s.id, name: "Dando clase", habit: "notice" };
      expect(await waits()).toEqual([card]);
      const { device: mine = "" } = sessionUser(db, token) ?? {};
      const trust = (t: string) =>
        db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, mine);
      trust("shared");
      expect(await waits()).toBeUndefined();
      trust("personal");
      const at = "/api/data/intention";
      const { name: _name, ...answer } = card;
      expect((await call("PUT", at, { ...answer, yes: "sí" })).status).toBe(400);
      const yes = await call("PUT", at, { ...answer, yes: true });
      expect(yes).toMatchObject({ status: 200, body: { rules: { [s.id]: { calls: "notice" } } } });
      expect((await call("PUT", at, { ...answer, yes: true })).status).toBe(404);
      expect(await waits()).toEqual([]);
      emitted.mockRestore();
    } finally {
      SITUATIONS.on = false;
    }
  });
});
