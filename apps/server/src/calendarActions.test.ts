import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, leaf, plain, readStore, type Val } from "@boni/agent";
import { PALETTE } from "@boni/calendar";
import { label, newId } from "@boni/entities";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import {
  addCalendar,
  BY_ROLES,
  calendarDefs,
  removeCalendar,
  saveCalendarDefs,
  setSplit,
  storedCalendarDefs,
} from "./calendarStore.ts";
import { notesInTree, rowUiOf, viewsMoved } from "./data.ts";
import { type Db, openDb } from "./db.ts";
import { installed } from "./extensions.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { forMcp } from "./mcpToken.test-util.ts";
import { quickOf } from "./quickForm.ts";

/**
 * The actions of «Calendarios», of a collection's tabs and its notes in the tree, and of «Extensiones»
 * (docs/sistema.md §4.1, F10) as the owner asks for them in the conversation and as an assistant runs them by the MCP, over
 * HTTP with a scripted planner (no model, no network), on a collection shaped like his: generated ids, fields named in
 * Spanish with accents, a date role.
 */
const SIGN_IN = "una contraseña larga de ejemplo";
const lit = (v: unknown) => ({ lit: v });
let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let server: Server;
let base: string;
const plans: unknown[] = [];
/** All that went to a model. */
const sent: unknown[] = [];
const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const VIAJE = newId("t");
const F = { titulo: newId("f"), salida: newId("f"), tipo: newId("f") };

type Turn = {
  run: string;
  status: string;
  error: string | null;
  pending: { kind: string; id: string } | null;
};
async function login() {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: SIGN_IN, device: "portatil-ejemplo" }),
  });
  return ((await r.json()) as { token: string }).token;
}
const post = async (token: string, path: string, body: unknown = {}) =>
  (await (
    await fetch(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  ).json()) as Record<string, unknown>;
const turnOf = async (token: string, text: string, tool: string, args: Record<string, unknown>) => {
  plans.push({
    version: 1,
    steps: [
      {
        id: "a",
        op: "call",
        tool,
        args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, lit(v)])),
      },
    ],
  });
  return (await post(token, "/api/agent/turn", { text })) as unknown as Turn;
};
const confirm = async (token: string, turn: Turn) =>
  (await post(token, "/api/agent/confirm", {
    run: turn.run,
    confirmation: turn.pending?.id,
  })) as unknown as Turn;
const undo = async (token: string, run: string) => {
  const r = await post(token, `/api/agent/runs/${run}/undo`);
  return r.undone ?? r.error;
};
const mcpOf = (token: string) => async (name: string, args: Record<string, unknown>) => {
  const r = (
    (await post(forMcp(db, token), "/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    })) as { result: { content: { text: string }[]; isError: boolean } }
  ).result;
  let out: unknown = null;
  try {
    out = JSON.parse(r.content[0]?.text ?? "null");
  } catch {
    out = r.content[0]?.text;
  }
  return { error: r.isError, out };
};
/** One of the calendars' actions, run as a model's plan does. */
const asModel = async (name: string, args: Record<string, unknown> = {}) => {
  const store = host.store(1);
  const service = { store, meta: { actor: "agent" } };
  const vals = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, leaf(v as never, own)]));
  const said = await serverRegistry()
    .get(name)
    ?.run({ store: readStore(store), service } as never, vals, own);
  return plain(said as Val);
};
/** The calendars a model is told of. */
const listed = async () => {
  const said = await asModel("calendars.list");
  return (said as { calendars: { id: string; name: string; color: string }[] }).calendars;
};
const mine = () => calendarDefs(host.store(1)).filter((p) => p.type === VIAJE);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-calendar-actions-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", SIGN_IN);
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    sent.push(req);
    return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "fake" };
  };
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    write: true,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const store = host.store(1);
  const opt = (name: string) => ({ id: newId("o"), name, label: own });
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: VIAJE,
        key: "viajes",
        name: "Viajes",
        fields: [
          { id: F.titulo, key: "titulo", name: "Título", type: "text", label: own },
          { id: F.salida, key: "salida", name: "Salida", type: "date", label: own },
          {
            id: F.tipo,
            key: "tipo",
            name: "Tipo",
            type: "select",
            options: [opt("Trabajo"), opt("Familia")],
            label: own,
          },
        ],
        titleField: F.titulo,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.applySchema(
    { op: "set_roles", type: VIAJE, roles: { date: F.salida } },
    { actor: "import" },
  );
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the list of actions: «Calendarios», a collection's tabs and tree, «Extensiones» (docs/sistema.md §4.1, F10)", () => {
  it("«pon Viajes como calendario, sepáralo por Tipo, en verde y con aviso un día antes»: done in his turn, taking it away is his card, and Undo of the run takes each back", async () => {
    const token = await login();
    const seen = await turnOf(token, "¿qué calendarios tengo?", "calendars.list", {});
    expect(seen.status).toBe("done");

    const added = await turnOf(token, "pon Viajes como calendario", "calendars.add", {
      type: "viajes",
    });
    expect(added.status).toBe("done");
    expect(mine()).toHaveLength(1);
    const id = mine()[0]?.def.id as string;

    const split = await turnOf(token, "sepáralo por Tipo", "calendars.split", {
      calendar: id,
      field: "Tipo",
    });
    expect(split.status).toBe("done");
    expect(storedCalendarDefs(host.store(1)).find((s) => s.raw.id === id)?.split?.field).toBe(
      F.tipo,
    );
    // A field it cannot be split by is refused.
    const bad = await turnOf(token, "sepáralo por Título", "calendars.split", {
      calendar: id,
      field: "Título",
    });
    expect(bad.status).not.toBe("done");
    const whole = await turnOf(token, "júntalo otra vez", "calendars.split", {
      calendar: id,
      field: null,
    });
    expect(whole.status).toBe("done");
    expect(storedCalendarDefs(host.store(1)).find((s) => s.raw.id === id)?.split).toBeFalsy();

    const green = await turnOf(token, "ponlo en verde", "calendars.color", {
      calendar: id,
      color: "#22c55e",
    });
    expect(green.status).toBe("done");
    expect(mine()[0]?.def.color).toBe("#22c55e");
    const red = await turnOf(token, "en rojo", "calendars.color", { calendar: id, color: "rojo" });
    expect(red.status).not.toBe("done");

    const warn = await turnOf(token, "avísame un día antes", "calendars.reminders", {
      calendar: id,
      all_day: "1d@18:00",
    });
    expect(warn.status).toBe("done");
    expect(JSON.stringify(mine()[0]?.raw.reminders)).toContain("1d@18:00");
    // A model is told which ring, or it writes down what he asked to be reminded of where nothing will (D-193).
    const rings = async () => (await listed()).find((c) => c.id === id);
    expect(await rings()).toMatchObject({ reminds: true });

    // Undo of a run takes back what it did, newest first: an older one, while a later change stands on the same
    // calendars, waits (a change since then wins).
    expect(await undo(token, green.run)).toBe("cannot-undo");
    expect(await undo(token, warn.run)).toBe(1);
    expect(JSON.stringify(mine()[0]?.raw.reminders ?? null)).not.toContain("1d@18:00");
    expect(await rings()).not.toHaveProperty("reminds");
    expect(await undo(token, green.run)).toBe(1);
    expect(mine()[0]?.def.color).not.toBe("#22c55e");

    // Taking it away: his card first (P5); its records stay; Undo brings it back.
    const away = await turnOf(token, "quita el calendario de Viajes", "calendars.remove", {
      calendar: id,
    });
    expect(away.pending?.kind).toBe("confirm");
    // His card names the calendar as Boni Calendar shows it, its id beside (docs/sistema.md §4.1).
    const card = host.store(1).journal.confirmation(away.pending?.id ?? "")?.view as
      | { rows: { arg: string }[] }
      | undefined;
    expect(card?.rows.find((r) => r.arg === "calendar")).toMatchObject({
      value: id,
      detail: mine()[0]?.def.name,
    });
    expect(mine()[0]?.def.name).toBeTruthy();
    expect(mine()).toHaveLength(1);
    expect((await confirm(token, away)).status).toBe("done");
    expect(mine()).toHaveLength(0);
    expect(host.store(1).schema().types[VIAJE]).toBeTruthy();
    expect(await undo(token, away.run)).toBe(1);
    expect(mine()).toHaveLength(1);
    // With every later change taken back, the run that added it takes it away.
    expect(await undo(token, added.run)).toBe(1);
    expect(mine()).toHaveLength(0);
  });

  it("D-100: with a calendar split by the records of another collection, no model of the chat is told the title of one closed to it, and his own hand has its calendar", async () => {
    const token = await login();
    const store = host.store(1);
    const by = { actor: "user" as const, device: "portatil-ejemplo" };
    const SITIO = newId("t");
    const nombre = newId("f");
    const donde = newId("f");
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: SITIO,
          key: "sitios",
          name: "Sitios",
          fields: [{ id: nombre, key: "nombre", name: "Nombre", type: "text", label: own }],
          titleField: nombre,
          sensitivity: "personal",
          schemaVersion: 1,
          label: own,
        },
      },
      by,
    );
    const relation = { target: SITIO, many: false };
    store.applySchema(
      {
        op: "add_field",
        type: VIAJE,
        field: { id: donde, key: "donde", name: "Dónde", type: "relation", relation, label: own },
      },
      by,
    );
    const place = (title: string) =>
      store.create(SITIO, { [nombre]: { value: title, label: own } }, by).entity.id;
    place("Sitio reservado");
    place("Sitio a la vista");
    addCalendar(store, VIAJE);
    const id = mine()[0]?.def.id as string;
    expect((await post(token, "/api/collections/split", { id, field: donde })).error).toBe(
      undefined,
    );
    const part = mine().find((p) => p.def.name === "Sitio reservado")?.def.id as string;
    /** What the models are sent as he asks for his calendars and goes on talking. */
    const heard = async () => {
      sent.length = 0;
      plans.push({
        version: 1,
        steps: [
          { id: "a", op: "call", tool: "calendars.list", args: {} },
          {
            id: "b",
            op: "reply",
            component: "text",
            data: { template: lit("{a}"), a: { ref: "$a" } },
          },
        ],
      });
      const said = await post(token, "/api/agent/turn", { text: "¿qué calendarios tengo?" });
      expect(said.error).toBeNull();
      plans.push({
        version: 1,
        steps: [{ id: "a", op: "reply", component: "text", data: { template: lit("ok") } }],
      });
      const { conversation } = said;
      await post(token, "/api/agent/turn", { text: "vale", conversation });
      return JSON.stringify(sent).includes("Sitio reservado");
    };
    // Told while it was open, and closed after: its name goes no further either.
    expect(await heard()).toBe(true);
    const rule = { type: SITIO, filter: [{ field: nombre, op: "contains", value: "reservado" }] };
    for (const close of [
      () => void store.setAiRule({ ...rule, level: "opaque" }, "t"),
      () => store.setAiAccess(SITIO, "opaque", "t"),
      () => store.setAiAccess(SITIO, "private", "t"),
    ]) {
      close();
      expect(await heard()).toBe(false);
    }
    // With none of its calendars told, it is there by itself: he can still ask for it to be joined.
    const [alone, ...more] = await listed();
    expect([alone, more]).toEqual([expect.objectContaining({ id, split: "donde" }), []]);
    // A new one takes the first colour free among those it is told of: one skipped would say there are more.
    const PASEO = newId("t");
    const cuando = newId("f");
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: PASEO,
          key: "paseos",
          name: "Paseos",
          fields: [
            { id: nombre, key: "nombre", name: "Nombre", type: "text", label: own },
            { id: cuando, key: "cuando", name: "Cuándo", type: "date", label: own },
          ],
          titleField: nombre,
          sensitivity: "personal",
          schemaVersion: 1,
          label: own,
        },
      },
      by,
    );
    store.applySchema({ op: "set_roles", type: PASEO, roles: { date: cuando } }, by);
    const paseos = ((await asModel("calendars.add", { type: "paseos" })) as { id: string }).id;
    const told = await listed();
    const [free] = Object.values(PALETTE);
    expect(told.find((c) => c.id === paseos)?.color).toBe(free);
    expect(mine().map((c) => c.def.color)).toContain(free);
    removeCalendar(store, paseos);
    // Nor does it change one by its id; he does, in his app.
    const red = { calendar: part, color: "#ef4444" };
    expect((await turnOf(token, "en rojo", "calendars.color", red)).status).not.toBe("done");
    expect(
      (await post(token, "/api/collections/color", { id: part, color: "#ef4444" })).error,
    ).toBe(undefined);
    expect(mine().find((p) => p.def.id === part)?.def).toMatchObject({
      name: "Sitio reservado",
      color: "#ef4444",
    });
    const join = { calendar: id, field: null };
    expect((await turnOf(token, "júntalo", "calendars.split", join)).status).toBe("done");
    expect(storedCalendarDefs(store).find((d) => d.raw.id === id)?.split).toBeFalsy();
    removeCalendar(store, id);
  });

  it("a trip waiting in the Bandeja: the card that accepts it says its day (task 95)", async () => {
    const token = await login();
    const [id] = (
      await host.agent(1).background({
        version: 1,
        steps: [
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            args: {
              type: lit("viajes"),
              values: {
                fn: "obj",
                args: [lit("titulo"), lit("Congreso en Ejemplo"), lit("salida"), lit("2026-11-20")],
              },
            },
          },
        ],
      })
    ).proposals;
    plans.push({
      version: 1,
      steps: [
        {
          id: "a",
          op: "call",
          tool: "inbox.accept",
          args: { proposals: { fn: "list", args: [{ ref: "$screen.inbox[0].id" }] } },
        },
      ],
    });
    const turn = (await post(token, "/api/agent/turn", {
      text: "acepta esta",
      screen: { open: { kind: "inbox", id: null }, inbox: [{ kind: "proposal", id }], chosen: [] },
    })) as unknown as Turn;
    expect(turn.pending?.kind).toBe("confirm");
    const card = host.store(1).journal.confirmation(turn.pending?.id ?? "")?.view as
      | { rows: unknown[] }
      | undefined;
    expect(card?.rows).toEqual([
      expect.objectContaining({
        value: "Congreso en Ejemplo",
        name: "Viajes",
        when: { day: "2026-11-20" },
      }),
    ]);
  });

  it("a collection's tab and its notes in the tree, in his turn, with Undo", async () => {
    const token = await login();
    const store = host.store(1);
    // Each change of a view is told to who shows one (task 336): nothing in the store's log says it.
    const said = [viewsMoved(store)];
    const tab = await turnOf(token, "haz una pestaña Por salida, en tablero", "schema.set_view", {
      type: "viajes",
      name: "Por salida",
      view: { layout: "board", group: "Tipo" },
    });
    expect(tab.error).toBeNull();
    expect(tab.status).toBe("done");
    said.push(viewsMoved(store));
    // Beside the table it showed, kept nowhere until then.
    expect(rowUiOf(store, VIAJE).views.map((v) => [v.name, v.layout])).toEqual([
      ["Tabla", "table"],
      ["Por salida", "board"],
    ]);
    const gone = await turnOf(token, "quita esa pestaña", "schema.set_view", {
      type: "viajes",
      name: "Por salida",
      remove: true,
    });
    expect(gone.status).toBe("done");
    expect(rowUiOf(store, VIAJE).views).toHaveLength(1);
    said.push(viewsMoved(store));
    expect(await undo(token, gone.run)).toBe(1);
    expect(rowUiOf(store, VIAJE).views).toHaveLength(2);
    said.push(viewsMoved(store));
    expect(new Set(said).size).toBe(4);

    const was = notesInTree(store, store.schema().types[VIAJE] as never);
    const tree = await turnOf(token, "enseña sus notas en el árbol", "schema.set_tree", {
      type: "viajes",
      on: !was,
    });
    expect(tree.status).toBe("done");
    expect(notesInTree(store, store.schema().types[VIAJE] as never)).toBe(!was);
    expect(await undo(token, tree.run)).toBe(1);
    expect(notesInTree(store, store.schema().types[VIAJE] as never)).toBe(was);

    const quick = await turnOf(token, "ponme los viajes en el +", "schema.set_quick", {
      type: "viajes",
      on: true,
      name: "Un viaje",
    });
    expect(quick.status).toBe("done");
    expect(quickOf(store, VIAJE)).toEqual({ on: true, label: "Un viaje" });
    expect(await undo(token, quick.run)).toBe(1);
    expect(quickOf(store, VIAJE)).toEqual({ on: false });
  });

  it("D-100: a proposal waiting makes no «Sin …» a model is told of, as it may be of what is closed to it", async () => {
    const store = host.store(1);
    addCalendar(store, VIAJE);
    const id = mine()[0]?.def.id as string;
    setSplit(store, id, F.tipo);
    // The trip of the test before waits in the Bandeja with no kind.
    expect(mine().map((p) => p.def.name)).toContain("Sin tipo");
    expect((await listed()).map((c) => c.name)).toEqual(["Trabajo", "Familia"]);
    setSplit(store, id, null);
    removeCalendar(store, id);
  });

  it("«llámalo Escapadas y añádele la propiedad Hotel»: done in his turn, a property of the collection is not renamed there, and Undo of the run takes each back", async () => {
    const token = await login();
    const store = host.store(1);
    const was = storedCalendarDefs(store);
    const calendar = addCalendar(store, VIAJE)?.id as string;
    const names = () => mine()[0]?.def.columns.map((c) => c.name);
    const { fields } = store.schema().types[VIAJE] ?? {};
    const made = await turnOf(token, "llámalo Escapadas y añádele Hotel", "calendars.edit", {
      calendar,
      changes: { name: "Escapadas", set: [{ id: "p-hotel", name: "Hotel", type: "text" }] },
    });
    expect(made.status).toBe("done");
    expect(mine()[0]?.def.name).toBe("Escapadas");
    expect(names()).toContain("Hotel");
    // A property of the collection («Tipo») is shown and taken out here; its name is changed in Boni.
    const kind = await turnOf(token, "añade Tipo", "calendars.edit", {
      calendar,
      changes: { set: [{ id: "p-tipo", name: "Tipo", type: "select" }] },
    });
    expect(kind.status).toBe("done");
    const defs = storedCalendarDefs(store);
    for (const changes of [
      { set: [{ id: "p-tipo", name: "Clase" }] },
      { set: [{ id: "p-tipo", options: [{ label: "Otra" }] }] },
      { remove: ["Título"] },
    ]) {
      const bad = await turnOf(token, "llama Clase a Tipo", "calendars.edit", {
        calendar,
        changes,
      });
      expect(bad.status).not.toBe("done");
    }
    expect(storedCalendarDefs(store)).toEqual(defs);
    expect(store.schema().types[VIAJE]?.fields).toEqual(fields);
    expect(await undo(token, kind.run)).toBe(1);
    expect(await undo(token, made.run)).toBe(1);
    expect(mine()[0]?.def.name).toBe("Viajes");
    expect(names()).not.toContain("Hotel");
    saveCalendarDefs(store, was);
  });

  it("an assistant by the MCP: the calendars, a tab and the tree, and its `undo` takes them back", async () => {
    const token = await login();
    const mcp = mcpOf(token);
    const list = await mcp("calendars", {});
    expect(list.error).toBe(false);
    expect((list.out as { could: string[] }).could).toContain("viajes");
    const made = await mcp("calendars_add", { type: "viajes" });
    expect(made.error).toBe(false);
    const cal = (made.out as { id: string }).id;
    const runs = [(made.out as { run: string }).run];
    const write = async (name: string, args: Record<string, unknown>) => {
      const r = await mcp(name, args);
      expect(r.error).toBe(false);
      runs.push((r.out as { run: string }).run);
    };
    await write("calendars_color", { calendar: cal, color: "#0ea5e9" });
    expect(mine()[0]?.def.color).toBe("#0ea5e9");
    await write("calendars_split", { calendar: cal, field: "Tipo" });
    await write("calendars_split", { calendar: cal, field: null });
    await write("calendars_reminders", { calendar: cal, timed: "10m" });
    await write("collection_view", { type: "viajes", name: "Lista", view: { layout: "list" } });
    expect(rowUiOf(host.store(1), VIAJE).views.some((v) => v.name === "Lista")).toBe(true);
    await write("collection_view", { type: "viajes", name: "Lista", view: null });
    expect(rowUiOf(host.store(1), VIAJE).views.some((v) => v.name === "Lista")).toBe(false);
    await write("notes_in_tree", { type: "viajes", on: "true" });
    await write("quick_form", { type: "viajes", on: "true", skip: ["tipo"] });
    expect(quickOf(host.store(1), VIAJE)).toEqual({ on: true, skip: [F.tipo] });
    await write("quick_form", { type: "viajes", on: "false", skip: null });
    expect(quickOf(host.store(1), VIAJE)).toEqual({ on: false });
    // Its collection closed to the models: its calendar is not theirs to change.
    host.store(1).setAiAccess(VIAJE, "opaque", "portatil-ejemplo");
    const closed = await mcp("calendars_color", { calendar: cal, color: "#f97316" });
    expect(closed.error).toBe(true);
    expect(mine()[0]?.def.color).not.toBe("#f97316");
    host.store(1).setAiAccess(VIAJE, "visible", "portatil-ejemplo");
    // Its day taken away (D-64): the calendar does not show; `undo` brings it back.
    await write("set_roles", { type: "viajes", roles: { date: null } });
    expect(mine()).toEqual([]);
    expect((await mcp("set_roles", { type: "viajes", roles: { done: "Salida" } })).error).toBe(
      true,
    );
    // Its `undo`, each write newest first: everything it did is taken back.
    const undone: number[] = [];
    for (const run of [...runs].reverse()) {
      const back = await mcp("undo", { run });
      expect(back.error).toBe(false);
      undone.push((back.out as { undone: number }).undone);
    }
    // The roles' run, the last (undone first), also takes back the account's going by roles (BY_ROLES, kept with it).
    expect(undone).toEqual(runs.map((_, i) => (i === 0 ? 2 : 1)));
    expect(host.store(1).setting(BY_ROLES)).toBeNull();
    expect(host.store(1).schema().types[VIAJE]?.roles).toEqual({ date: F.salida });
    expect(mine()).toHaveLength(0);
    expect(rowUiOf(host.store(1), VIAJE).views.some((v) => v.name === "Lista")).toBe(false);
    // A calendar that is not there is refused.
    expect((await mcp("calendars_color", { calendar: "nada", color: "#0ea5e9" })).error).toBe(true);
  });

  it("D-173 · an assistant makes the box, says which records have it and how a done one looks, in one write that Undo takes back whole", async () => {
    const mcp = mcpOf(await login());
    const was = structuredClone(host.store(1).schema().types[VIAJE]);
    const r = await mcp("set_roles", {
      ...{ type: "viajes", roles: { done: { new: "Hecho" } } },
      ticks: { all: false, look: "plain" },
    });
    expect(r.error).toBe(false);
    const now = host.store(1).schema().types[VIAJE];
    const box = now?.fields.find((f) => f.name === "Hecho");
    expect(box?.type).toBe("checkbox");
    expect(now).toMatchObject({ roles: { done: box?.id }, ticks: { all: false, look: "plain" } });
    const bad = await mcp("set_roles", { type: "viajes", ticks: { look: "rojo" } });
    expect(bad.error).toBe(true);
    expect((await mcp("undo", { run: (r.out as { run: string }).run })).error).toBe(false);
    const back = host.store(1).schema().types[VIAJE];
    expect(back?.roles).toEqual(was?.roles);
    expect(back?.ticks).toBeUndefined();
    expect(back?.fields.filter((f) => !f.archived)).toEqual(was?.fields.filter((f) => !f.archived));
    // With no day chosen, the calendar is added by the one it says; with one, that one stays.
    const add = () => mcp("calendars_add", { type: "viajes", day: "Salida" });
    expect((await add()).error).toBe(true);
    host
      .store(1)
      .applySchema({ op: "set_roles", type: VIAJE, roles: { date: null } }, { actor: "user" });
    expect((await mcp("calendars_add", { type: "viajes", day: "Hecho" })).error).toBe(true);
    const added = await add();
    expect(added.error).toBe(false);
    expect(host.store(1).schema().types[VIAJE]?.roles).toEqual({ date: F.salida });
    expect((await mcp("undo", { run: (added.out as { run: string }).run })).error).toBe(false);
    expect(host.store(1).schema().types[VIAJE]?.roles?.date).toBeUndefined();
  });

  it("«desactiva la extensión del correo»: his touch on the card, never alone or in a flow, and Undo switches it back", async () => {
    const token = await login();
    const store = host.store(1);
    const ext = installed(store)[0];
    expect(ext?.enabled).toBe(true);
    const off = await turnOf(token, "desactiva la extensión del correo", "extensions.enable", {
      extension: ext?.manifest.name,
      on: false,
    });
    expect(off.pending?.kind).toBe("confirm");
    expect(installed(store)[0]?.enabled).toBe(true);
    expect((await confirm(token, off)).status).toBe("done");
    expect(installed(store)[0]?.enabled).toBe(false);
    expect(await undo(token, off.run)).toBeGreaterThan(0);
    expect(installed(store)[0]?.enabled).toBe(true);
  });
});
