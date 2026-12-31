import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent, coreTools, ensureSystemTypes, fakePlanner } from "@boni/agent";
import { label } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUTO_AREA } from "./autoAccept.ts";
import { docOf } from "./automations/run.test-util.ts";
import { FETCH_FLOW, REVIEW_FLOW } from "./boniIds.ts";
import { boniMap, type MapEdge, type MapView, mapOwnerOf } from "./boniMap.ts";
import { createCollection, createRow } from "./data.ts";
import { createPage } from "./pages.ts";

/**
 * Boni's map (docs/sistema.md §4.4, F8; A-16): computed from the published automations, the runs, the proposals and the audit,
 * never declared. Data shaped like the owner's: generated collection ids, his collections' names and keys, Boni's
 * «Leer correo» with its pieces' steps around the creates, an automation of his by hand, the conversation and an assistant.
 */
let dir: string;
let store: UserStore;
const NOW = Date.UTC(2026, 10, 5, 10);
const DAY = 86_400_000;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-map-"));
  store = openUserStore(join(dir, "user.db"), { now: () => NOW });
  ensureSystemTypes(store);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const keyOf = (id: string) => store.schema().types[id]?.key as string;
/** A proposal's arguments as the agent stores them: each a labelled value (packages/agent values.ts). */
const proposalArgs = (type: string, title: string) => ({
  values: {
    type: { t: "v", value: type, label: { integrity: "own", secrecy: "personal", sources: [] } },
    values: {
      t: "rec",
      fields: { title: { t: "v", value: title, label: { integrity: "own", sources: [] } } },
    },
  },
  origins: [],
});
/** An automation published as its document says, with an id of its own (Boni's, or one of his). */
function published(
  id: string,
  steps: Parameters<typeof docOf>[0],
  by = "user",
  arrows?: Parameters<typeof docOf>[2],
  name = id,
) {
  const ids = new Map<string, string>();
  const made = { ...docOf(steps, ids, arrows), id, version: 1, name };
  const doc = JSON.stringify(made);
  store.journal.createAutomation(
    { id, by, created: NOW },
    { id, name, trigger: "manual", doc, device: null, updated: NOW },
  );
  const v = { id, doc, hash: id, at: NOW, device: null, by, names: "{}" };
  store.journal.publishAutomation(v, 1, null);
  return (name: string) => ids.get(name) as string;
}

function world() {
  const correo = createCollection(store, { name: "Correo" }, "portatil").id;
  const trabajo = createCollection(store, { name: "Trabajo" }, "portatil").id;
  const tarea = createCollection(store, { name: "Tarea", parent: trabajo }, "portatil").id;
  const evento = createCollection(store, { name: "Evento", parent: trabajo }, "portatil").id;
  const persona = createCollection(store, { name: "Persona" }, "portatil").id;
  const libros = createCollection(store, { name: "Libros" }, "portatil").id;
  // Boni's «Leer correo»: what a mail starts, the reader, a read of Persona, and a create that asks in each collection.
  const asks = (key: string) => ({ collection: key, action: "create", permission: "ask" });
  const step = published(
    "leer-correo",
    [
      ["Llega", "boni.mail"],
      ["Lectora", "boni.mailReader"],
      ["Personas", "collection", { collection: keyOf(persona), action: "find" }],
      ["Tarea", "collection", asks(keyOf(tarea))],
      ["Evento", "collection", asks(keyOf(evento))],
      // An invitation's event goes to Tarea too: the same arrow, its proposals counted once.
      ["Invitación", "collection", asks(keyOf(tarea))],
    ],
    "preset",
    undefined,
    "Leer correo",
  );
  // One of his, by hand: it saves by itself, it does not propose.
  const his = published(
    "apuntar-k2",
    [
      ["Inicio", "manual"],
      ["Crear", "collection", { collection: keyOf(tarea), action: "create", permission: "yes" }],
    ],
    "user",
    undefined,
    "Apuntar tarea",
  );
  store.journal.setAutomationEnabled("apuntar-k2", false);
  // Runs of the engine of before, which its automation keeps the id of (AU-152): three mails this week, one a month ago; two turns of the conversation.
  const run = (id: string, at: number, o: { flow?: string; turn?: string } = {}) =>
    store.journal.startRun({
      id,
      turn: o.turn ?? null,
      origin: o.turn ? "turn" : "background",
      device: o.turn ? "portatil" : null,
      started: at,
      ...(o.flow ? { flow: o.flow, flowVersion: 1 } : {}),
    });
  run("m1", NOW - 1 * DAY, { flow: "leer-correo" });
  run("m2", NOW - 2 * DAY, { flow: "leer-correo" });
  run("m3", NOW - 3 * DAY, { flow: "leer-correo" });
  run("m0", NOW - 30 * DAY, { flow: "leer-correo" });
  // «Probar» on it: a dry run, which counts nowhere.
  store.journal.startRun({
    id: "dry1",
    turn: null,
    origin: "test",
    device: "portatil",
    started: NOW - DAY,
    flow: "leer-correo",
    flowVersion: 1,
  });
  run("t1", NOW - 1 * DAY, { turn: "turn-1" });
  run("t2", NOW - 2 * DAY, { turn: "turn-2" });
  const call = (r: string, kind: string, cost: number) =>
    store.journal.modelCall({
      run: r,
      role: kind === "classify" ? "decider" : "reader",
      provider: "anthropic",
      model: kind === "classify" ? "jev-1" : "claude-haiku-4-5",
      promptHash: "h",
      request: { kind },
      response: {},
      usage: { input: 100, output: 10, cost },
      at: NOW - DAY,
    });
  call("m1", "read_message", 0.01);
  call("m1", "classify", 0.002);
  call("m2", "read_message", 0.01);
  call("m0", "read_message", 0.5);
  call("t1", "summarize", 0.03);
  const propose = (id: string, r: string, type: string, at: number) =>
    store.journal.addProposal({
      id,
      run: r,
      tool: "entities.create",
      args: proposalArgs(type, id),
      view: {},
      sources: ["mail:x"],
      created: at,
    });
  propose("p1", "m1", keyOf(tarea), NOW - DAY);
  propose("p2", "m2", keyOf(tarea), NOW - 2 * DAY);
  propose("p3", "m3", keyOf(evento), NOW - 3 * DAY);
  propose("p0", "m0", keyOf(tarea), NOW - 30 * DAY);
  propose("p4", "t2", keyOf(libros), NOW - 2 * DAY);
  store.journal.setProposal("p1", "accepted", NOW - DAY + 60_000);
  store.journal.setProposal("p3", "rejected", NOW - 2 * DAY);
  // What was written: a mail by the connector, two tasks by the owner, an event by Claude through the MCP, a task by a
  // turn of the conversation he confirmed.
  const L = label("own", "personal", []);
  const title = (t: string) => ({ f_titulo: { value: t, label: L } });
  store.create(correo, title("Hola"), { actor: "connector" });
  createRow(store, tarea, { f_titulo: "Una" }, "portatil");
  createRow(store, tarea, { f_titulo: "Otra" }, "portatil");
  store.create(evento, title("Reunión"), { actor: "agent", device: "claude", by: "mcp:claude" });
  store.create(tarea, title("Llamar"), { actor: "agent", run: "t1", by: "agent" });
  // A page with a number over Tarea.
  createPage(
    store,
    {
      title: "Agenda",
      spec: {
        version: 1,
        blocks: [
          {
            id: "b1",
            type: "number",
            title: "Tareas",
            collection: tarea,
            measure: "count",
            period: "month",
            at: { row: "r1", col: 0, w: 3 },
          },
        ],
      },
    },
    "portatil",
  );
  return { correo, trabajo, tarea, evento, persona, libros, step, his };
}

const mapOf = (days: number, mailType: string | null): MapView =>
  boniMap(store, { now: NOW, days, tz: "Europe/Madrid", mailType, mailAccount: null });
const edgeOf = (m: MapView, from: string, to: string, kind: MapEdge["kind"]) =>
  m.edges.find((e) => e.from === from && e.to === to && e.kind === kind);

describe("Boni's map, computed (F8; A-16)", () => {
  it("draws what brings, starts, reads, proposes and writes, each with the week's numbers", () => {
    const w = world();
    const m = mapOf(7, w.correo);
    const ids = new Set(m.nodes.map((n) => n.id));
    for (const id of [
      "conn:mail",
      `col:${w.correo}`,
      `col:${w.tarea}`,
      `col:${w.evento}`,
      `col:${w.libros}`,
      "auto:leer-correo",
      "auto:apuntar-k2",
      "boni:chat",
      "boni:review",
      "boni:inbox",
      "actor:user",
      "actor:mcp:claude",
    ])
      expect(ids.has(id), id).toBe(true);
    // The mail comes in from outside, and what «Leer correo» proposes carries its words.
    expect(edgeOf(m, "conn:mail", `col:${w.correo}`, "brings")).toMatchObject({
      n: 1,
      outside: true,
    });
    expect(edgeOf(m, `col:${w.correo}`, "auto:leer-correo", "starts")).toMatchObject({
      n: null,
      outside: true,
      steps: [w.step("Llega")],
    });
    expect(edgeOf(m, `col:${w.persona}`, "auto:leer-correo", "reads")).toMatchObject({
      steps: [w.step("Personas")],
    });
    // What it proposes waits in the Bandeja: one arrow with every step that proposes and where they go, its number
    // its proposals (3: two in Tarea, one in Evento), counted once.
    expect(edgeOf(m, "auto:leer-correo", "boni:inbox", "proposes")).toMatchObject({
      n: 3,
      steps: [w.step("Tarea"), w.step("Evento"), w.step("Invitación")],
      outside: true,
      into: [`col:${w.evento}`, `col:${w.tarea}`].sort(),
      // With a collection in the centre, what went to that one.
      per: { [`col:${w.tarea}`]: 2, [`col:${w.evento}`]: 1 },
    });
    expect(m.nodes.find((n) => n.id === "auto:leer-correo")?.proposals).toBe(3);
    // Out of the Bandeja, what was accepted into each collection: the mail's words go on with it.
    expect(edgeOf(m, "boni:inbox", `col:${w.tarea}`, "accepts")).toMatchObject({
      n: 1,
      outside: true,
    });
    expect(edgeOf(m, "boni:inbox", `col:${w.evento}`, "accepts")?.n).toBe(0);
    expect(m.nodes.find((n) => n.id === "boni:inbox")).toMatchObject({
      proposals: 4,
      accepted: 1,
      rejected: 1,
      // Waiting now, whenever proposed.
      pending: 3,
      through: true,
    });
    // His automation saves by itself, the conversation proposes and writes what he confirmed.
    expect(edgeOf(m, "auto:apuntar-k2", `col:${w.tarea}`, "writes")).toMatchObject({ n: null });
    expect(edgeOf(m, "boni:chat", "boni:inbox", "proposes")).toMatchObject({
      n: 1,
      into: [`col:${w.libros}`],
    });
    expect(edgeOf(m, "boni:inbox", `col:${w.libros}`, "accepts")).toMatchObject({
      n: 0,
      outside: false,
    });
    expect(edgeOf(m, "boni:chat", `col:${w.tarea}`, "writes")?.n).toBe(1);
    // Who wrote by the audit: the owner from his apps, Claude through the MCP.
    expect(edgeOf(m, "actor:user", `col:${w.tarea}`, "writes")?.n).toBe(2);
    expect(edgeOf(m, "actor:mcp:claude", `col:${w.evento}`, "writes")?.n).toBe(1);
    // His decisions in the Bandeja teach the guide's reviewer, which improves the reading.
    expect(edgeOf(m, "actor:user", "boni:inbox", "decides")?.n).toBe(2);
    expect(edgeOf(m, "boni:inbox", "boni:review", "learns")).toMatchObject({
      n: 2,
      via: ["auto:leer-correo"],
    });
    expect(edgeOf(m, "boni:review", "auto:leer-correo", "improves")).toBeTruthy();
    // A page shows what its blocks count.
    const page = m.nodes.find((n) => n.kind === "page");
    expect(page?.name).toBe("Agenda");
    expect(edgeOf(m, `col:${w.tarea}`, page?.id ?? "", "shows")).toBeTruthy();
    // The automation's own numbers: its proposals, what starts it, its steps to unfold.
    const mail = m.nodes.find((n) => n.id === "auto:leer-correo");
    expect(mail).toMatchObject({
      name: "Leer correo",
      proposals: 3,
      accepted: 1,
      on: true,
      pack: "correo",
      trigger: [{ step: w.step("Llega"), type: "boni.mail" }],
    });
    expect(mail?.graph?.steps).toHaveLength(6);
    expect(m.nodes.find((n) => n.id === "auto:apuntar-k2")).toMatchObject({
      on: false,
      pack: null,
    });
    const chat = m.nodes.find((n) => n.id === "boni:chat");
    expect(chat).toMatchObject({ runs: 2, calls: 1, proposals: 1 });
    // A collection: its rows and the one it is inside.
    expect(m.nodes.find((n) => n.id === `col:${w.tarea}`)).toMatchObject({
      name: "Tarea",
      rows: 3,
      parent: `col:${w.trabajo}`,
    });
  });

  it("counts only the period asked for, and draws no connector without a mailbox", () => {
    const w = world();
    const month = mapOf(30, w.correo);
    expect(edgeOf(month, "auto:leer-correo", "boni:inbox", "proposes")?.n).toBe(4);
    expect(edgeOf(month, "boni:inbox", `col:${w.tarea}`, "accepts")?.n).toBe(1);
    const none = mapOf(7, null);
    expect(none.nodes.some((n) => n.id === "conn:mail")).toBe(false);
    expect(none.nodes.some((n) => n.id === "boni:review")).toBe(false);
  });

  it("decisions are the user's (not Boni's «Solo»); the reviewer learns from the mail's; an edited one counts where it went", () => {
    const w = world();
    // Boni accepted p2 alone; the owner rejected the conversation's p4, and moved p5 from Tarea to Evento as he accepted it.
    store.journal.setProposal("p2", "accepted", NOW - DAY);
    store.journal.addDecision({
      id: "d_solo_1",
      run: "m2",
      area: AUTO_AREA,
      cost: "B",
      p: 0.97,
      outcome: "do",
      detail: { proposal: "p2", run: "acc_p2" },
      at: NOW - DAY,
    });
    store.journal.setProposal("p4", "rejected", NOW - DAY);
    store.journal.addProposal({
      id: "p5",
      run: "m1",
      tool: "entities.create",
      args: proposalArgs(keyOf(w.tarea), "Cena"),
      view: {},
      sources: ["mail:x"],
      created: NOW - DAY,
    });
    store.journal.setProposal("p5", "accepted", NOW - DAY + 1000, {
      type: { from: keyOf(w.tarea), to: keyOf(w.evento) },
    });
    const m = mapOf(7, w.correo);
    // p1, p2, p3, p4 and p5 decided, less Boni's p2: four are his.
    expect(edgeOf(m, "actor:user", "boni:inbox", "decides")?.n).toBe(4);
    // Of the mail's (p1, p2, p3, p5), less Boni's: three teach the reviewer; the conversation's p4 does not.
    expect(edgeOf(m, "boni:inbox", "boni:review", "learns")?.n).toBe(3);
    // p5 went to Evento: accepted there, not in Tarea (p1 and Boni's p2 are Tarea's).
    expect(edgeOf(m, "boni:inbox", `col:${w.evento}`, "accepts")?.n).toBe(1);
    expect(edgeOf(m, "boni:inbox", `col:${w.tarea}`, "accepts")?.n).toBe(2);
  });

  it("says where each run is drawn: its automation, the conversation, the Bandeja for an «Aceptar»", () => {
    world();
    store.journal.startRun({
      id: "acc1",
      turn: null,
      origin: "accepted",
      device: null,
      started: NOW,
      proposal: "p1",
    });
    const owner = (id: string) =>
      mapOwnerOf(
        store,
        store.journal.run(id) as NonNullable<ReturnType<typeof store.journal.run>>,
        null,
      );
    expect(owner("m1")).toBe("auto:leer-correo");
    expect(owner("t1")).toBe("boni:chat");
    expect(owner("acc1")).toBe("boni:inbox");
    expect(owner("dry1")).toBeNull();
  });

  it("AU-145 · F13: what is the mail's comes in one package: its connector, its collection and its three automations", () => {
    const w = world();
    published(FETCH_FLOW, [["Inicio", "manual"]], "preset");
    published(REVIEW_FLOW, [["Inicio", "manual"]], "preset");
    const mine = mapOf(7, w.correo).nodes.filter((n) => n.pack === "correo");
    expect(mine.map((n) => n.id).sort()).toEqual([
      "auto:leer-correo",
      "auto:revisar-guia",
      "auto:traer-correo",
      `col:${w.correo}`,
      "conn:mail",
    ]);
  });

  it("AU-245 · «Revisar instrucciones» says the model that reviews: the account's, or the one the «Revisora» has in her step", () => {
    published(REVIEW_FLOW, [["Revisora", "boni.guideReviewer", { model: "" }]], "preset");
    let n = 1;
    const review = (model: string) => {
      n++;
      store.journal.publishAutomation(
        {
          id: REVIEW_FLOW,
          doc: JSON.stringify({
            ...docOf([["Revisora", "boni.guideReviewer", { model }]], new Map()),
            id: REVIEW_FLOW,
            version: n,
            name: "Revisar",
          }),
          hash: model,
          at: NOW,
          device: null,
          by: "user",
          names: "{}",
        },
        n,
        null,
      );
      return boniMap(store, {
        now: NOW,
        days: 7,
        tz: "Europe/Madrid",
        mailType: null,
        mailAccount: null,
        answerOf: (r) => `cuenta:${r}`,
        stepAnswer: (v) => (v === "tag:vacia" ? null : `de:${v}`),
      }).nodes.find((n) => n.id === `auto:${REVIEW_FLOW}`);
    };
    expect(review("")?.answers).toEqual(["cuenta:reviewer"]);
    // Never as a role: an app of before would name the server's reviewer for it.
    expect(review("")).not.toHaveProperty("roles");
    expect(review("tag:barato")?.answers).toEqual(["de:tag:barato"]);
    expect(review("tag:vacia")).not.toHaveProperty("answers");
  });

  it("A-16 · an automation brings its steps, for the app to unfold: type, name, whether it is off, its collection and the arrows in the order of each step's outputs (task 300)", () => {
    const w = world();
    const key = keyOf(w.correo);
    const step = published(
      "a_pasos",
      [
        ["Inicio", "manual"],
        ["¿Urgente?", "if"],
        ["Buscar", "collection", { collection: key, action: "find" }],
        ["Avisar", "notify", {}, { settings: { off: true } }],
      ],
      "user",
      [
        ["Inicio", "¿Urgente?"],
        // Another step's between the two, as a document edited by hand has them.
        ["¿Urgente?", "Avisar", "no"],
        ["Inicio", "Buscar"],
        ["¿Urgente?", "Buscar", "yes"],
      ],
    );
    const n = mapOf(7, null).nodes.find((x) => x.id === "auto:a_pasos");
    expect(n?.graph).toEqual({
      steps: [
        { id: step("Inicio"), type: "manual", name: "Inicio" },
        { id: step("¿Urgente?"), type: "if", name: "¿Urgente?" },
        { id: step("Buscar"), type: "collection", name: "Buscar", collection: key },
        { id: step("Avisar"), type: "notify", name: "Avisar", off: true },
      ],
      arrows: [
        { from: step("Inicio"), output: "main", to: step("¿Urgente?") },
        { from: step("Inicio"), output: "main", to: step("Buscar") },
        { from: step("¿Urgente?"), output: "yes", to: step("Buscar") },
        { from: step("¿Urgente?"), output: "no", to: step("Avisar") },
      ],
    });
    // «Solo con IA» keeps the ones with a step that asks a model.
    expect(n?.graph?.steps.some((s) => s.ai)).toBe(false);
    published("a_lee", [
      ["Inicio", "manual"],
      ["Clasificar", "agent"],
    ]);
    const reads = mapOf(7, null).nodes.find((x) => x.id === "auto:a_lee");
    expect(reads?.graph?.steps.map((s) => s.ai)).toEqual([undefined, true]);
  });

  it("AU-47 A-16 · what an automation asks is «propone», through the Bandeja and with how many, and only what it saves by itself is «escribe» (task 311)", () => {
    const w = world();
    const [tarea, correo] = [keyOf(w.tarea), keyOf(w.correo)];
    const edits = (collection: string, action: string, permission?: string) => ({
      collection,
      action,
      ...(permission ? { permission } : {}),
    });
    const step = published("a_pide", [
      ["Inicio", "manual"],
      ["Crear", "collection", edits(tarea, "create", "yes")],
      ["Quitar", "collection", edits(tarea, "trash", "ask")],
      ["Apuntar", "collection", edits(correo, "create", "ask")],
    ]);
    const before = mapOf(7, null);
    const inbox = before.nodes.find((n) => n.id === "boni:inbox");
    const card = (id: string, collections: string[], status: "accepted" | "rejected" | null) => {
      store.journal.addProposal({
        id,
        run: `r_${id}`,
        tool: "automations.accept_run",
        args: { values: { automation: { t: "v", value: "a_pide" } }, origins: [] },
        // Two kinds of change in one collection are one card into it.
        view: {
          run: {
            counts: collections.flatMap((collection) => [
              { collection, action: "trash", n: 40 },
              { collection, action: "update", n: 2 },
            ]),
          },
        },
        sources: [],
        created: NOW - 60_000,
      });
      if (status) store.journal.setProposal(id, status, NOW - 30_000);
    };
    card("p_a1", [tarea], "accepted");
    card("p_a2", [tarea, correo], null);
    card("p_a3", [correo], "rejected");
    const m = mapOf(7, null);
    const [t, c] = [`col:${w.tarea}`, `col:${w.correo}`];
    expect(edgeOf(m, "auto:a_pide", t, "writes")).toMatchObject({ steps: [step("Crear")] });
    expect(edgeOf(m, "auto:a_pide", c, "writes")).toBeUndefined();
    expect(edgeOf(m, "auto:a_pide", "boni:inbox", "proposes")).toMatchObject({
      n: 3,
      steps: [step("Quitar"), step("Apuntar")],
      into: [t, c].sort(),
      per: { [t]: 2, [c]: 2 },
    });
    expect(m.nodes.find((n) => n.id === "auto:a_pide")).toMatchObject({
      proposals: 3,
      accepted: 1,
    });
    // The Bandeja counts them with the rest, and says what was accepted into each.
    const now = m.nodes.find((n) => n.id === "boni:inbox");
    expect((now?.proposals ?? 0) - (inbox?.proposals ?? 0)).toBe(3);
    const took = (v: typeof m) => edgeOf(v, "boni:inbox", t, "accepts")?.n ?? 0;
    expect(took(m) - took(before)).toBe(1);
  });

  it("A-16 · the mail's automations are joined: the connector, «Traer correo», the mails, «Leer correo» and the reviewer (task 300)", () => {
    const w = world();
    const fetched = published(
      FETCH_FLOW,
      [
        ["Llega", "boni.mailbox"],
        ["Guardar", "boni.mailSave"],
      ],
      "preset",
    );
    published(REVIEW_FLOW, [["Cuando", "boni.decisions"]], "preset");
    const m = mapOf(7, w.correo);
    const mail = `col:${w.correo}`;
    expect(edgeOf(m, "conn:mail", `auto:${FETCH_FLOW}`, "brings")).toMatchObject({
      n: 1,
      steps: [fetched("Llega")],
      outside: true,
    });
    expect(edgeOf(m, `auto:${FETCH_FLOW}`, mail, "writes")).toMatchObject({
      n: 1,
      steps: [fetched("Guardar")],
    });
    expect(edgeOf(m, "conn:mail", mail, "brings")).toBeUndefined();
    expect(edgeOf(m, mail, "auto:leer-correo", "starts")).toMatchObject({
      steps: [w.step("Llega")],
      outside: true,
    });
    expect(edgeOf(m, "boni:inbox", `auto:${REVIEW_FLOW}`, "learns")?.via).toEqual([
      "auto:leer-correo",
    ]);
    expect(edgeOf(m, `auto:${REVIEW_FLOW}`, "auto:leer-correo", "improves")).toBeDefined();
    // With no mailbox set there is no mail on the map.
    expect(mapOf(7, null).edges.some((e) => e.from === "conn:mail" || e.kind === "brings")).toBe(
      false,
    );
  });

  it("a turn of the conversation that tells goes to the devices («avisa»), and an automation's «Avisar» draws its arrow; not what the tool refused (§4.4)", async () => {
    const w = world();
    // Nothing tells yet: no devices on the map.
    expect(mapOf(7, w.correo).nodes.some((n) => n.kind === "device")).toBe(false);
    const told: string[] = [];
    const telling = (text: string) => ({
      version: 1,
      steps: [
        { id: "n", op: "call", tool: "notify", args: { text: { lit: text } } },
        { id: "r", op: "reply", component: "text", data: { template: { lit: "Avisado" } } },
      ],
    });
    const agent = new Agent({
      store,
      registry: coreTools().freeze(),
      // An «Avisar» with no text: the policy allows it and the tool refuses it.
      planner: fakePlanner([telling("Hecho"), telling("")]),
      reader: fakePlanner([]),
      now: () => NOW - 60_000,
      notify: (text) => told.push(text),
    });
    const ask = () =>
      agent.turn({
        text: "avísame cuando acabes",
        origin: { kind: "turn", trust: "personal", device: "portatil" },
      });
    expect((await ask()).status).toBe("done");
    const refused = await ask();
    expect([refused.error, told]).toEqual(["tool-bad-argument", ["Hecho"]]);
    // Its «Avisar» is logged as allowed: the journal's lines alone do not say a notice left.
    expect(store.journal.steps(refused.run)[0]).toMatchObject({ step: "n", decision: "allow" });
    const step = published("resumen-a1", [
      ["Inicio", "manual"],
      ["Avisar", "notify", { text: "Hola" }],
    ]);
    const m = mapOf(7, w.correo);
    expect(edgeOf(m, "boni:chat", "dev:all", "tells")).toEqual({
      from: "boni:chat",
      to: "dev:all",
      kind: "tells",
      n: 1,
      outside: false,
    });
    expect(edgeOf(m, "auto:resumen-a1", "dev:all", "tells")).toEqual({
      from: "auto:resumen-a1",
      to: "dev:all",
      kind: "tells",
      n: null,
      steps: [step("Avisar")],
      outside: false,
    });
    expect(edgeOf(m, "auto:leer-correo", "dev:all", "tells")).toBeUndefined();
    expect(m.nodes.find((n) => n.id === "dev:all")).toEqual({
      id: "dev:all",
      kind: "device",
      name: null,
      code: "devices",
      notices: 1,
    });
    expect(m.edges.filter((e) => e.from === "dev:all")).toEqual([]);
  });

  it("a page's blocks: each that paints a collection, with the values that control it (§4.6 point 7)", () => {
    const w = world();
    const blocks = [
      { id: "c_mes", type: "control", name: "Mes", kind: "month" },
      { id: "c_txt", type: "control", name: "Texto", kind: "text" },
      { id: "c_otro", type: "control", name: "Nadie", kind: "month" },
      { id: "h", type: "heading", text: "Tareas" },
      {
        id: "b_n",
        type: "number",
        title: "Este mes",
        collection: w.tarea,
        measure: "count",
        period: "$c_mes",
      },
      {
        id: "b_t",
        type: "database",
        source: w.tarea,
        view: { layout: "table", filter: [{ field: "f_titulo", op: "contains", from: "c_txt" }] },
      },
    ];
    const p = createPage(
      store,
      { title: "Gastos", spec: { version: 1, blocks } as never },
      "portatil",
    );
    const m = mapOf(7, null);
    const id = (b: string) => `block:${p.id}:${b}`;
    const n = m.nodes.find((x) => x.id === id("b_n"));
    expect(n).toMatchObject({
      kind: "block",
      code: "number",
      name: "Este mes",
      page: `page:${p.id}`,
    });
    expect(m.nodes.find((x) => x.id === id("b_t"))).toMatchObject({ code: "database", name: null });
    expect(m.nodes.find((x) => x.id === id("c_mes"))).toMatchObject({
      code: "control",
      name: "Mes",
    });
    // What it paints, and the values that control it; a value no block reads, and a heading, are not drawn.
    expect(edgeOf(m, `col:${w.tarea}`, id("b_n"), "shows")).toBeTruthy();
    expect(edgeOf(m, `col:${w.tarea}`, id("b_t"), "shows")).toBeTruthy();
    expect(edgeOf(m, id("c_mes"), id("b_n"), "controls")).toBeTruthy();
    expect(edgeOf(m, id("c_txt"), id("b_t"), "controls")).toBeTruthy();
    expect(m.nodes.some((x) => x.id === id("c_otro") || x.id === id("h"))).toBe(false);
    // The automations that write in what it paints are those that write in its collection: one arrow away from it.
    expect(edgeOf(m, "auto:apuntar-k2", `col:${w.tarea}`, "writes")).toBeTruthy();
    // Only those two: one arrow from each value a block reads.
    expect(m.edges.filter((e) => e.kind === "controls").length).toBe(2);
  });

  it("the blocks of twenty pages over a year of movements are drawn in time (A-15)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const w = world();
    const L = label("own", "personal", []);
    for (let i = 0; i < 4000; i++)
      store.create(
        w.tarea,
        { f_titulo: { value: `Movimiento ${i}`, label: L } },
        { actor: "user" },
      );
    for (let p = 0; p < 20; p++)
      createPage(
        store,
        {
          title: `Página ${p}`,
          spec: {
            version: 1,
            blocks: [
              { id: "c_mes", type: "control", name: "Mes", kind: "month" },
              ...Array.from({ length: 10 }, (_, i) => ({
                id: `b${i}`,
                type: "number",
                collection: w.tarea,
                measure: "count",
                period: "$c_mes",
              })),
            ],
          } as never,
        },
        "portatil",
      );
    const t0 = cpu();
    const m = mapOf(30, null);
    const ms = cpu() - t0;
    expect(m.nodes.filter((n) => n.kind === "block").length).toBe(1 + 20 * 11);
    under(ms, 1500, "cpu", "it");
  });

  it("arrows join only nodes the map has, and every published automation is in it, on or off", () => {
    world();
    const m = mapOf(7, null);
    const ids = new Set(m.nodes.map((n) => n.id));
    for (const e of m.edges)
      expect(ids.has(e.from) && ids.has(e.to), `${e.from}>${e.to}`).toBe(true);
    for (const a of store.journal.automations()) expect(ids.has(`auto:${a.id}`)).toBe(true);
  });

  it("is computed in time with a year of mail (A-15)", { ...TIMED, timeout: 120_000 }, () => {
    const w = world();
    const type = keyOf(w.tarea);
    let inPeriod = 0;
    for (let i = 0; i < 12_000; i++) {
      const at = NOW - (i % 365) * DAY - (i % 7) * 60_000;
      if (at >= NOW - 30 * DAY && at < NOW) inPeriod++;
      store.journal.startRun({
        id: `y${i}`,
        turn: `turn-y${i}`,
        origin: "turn",
        device: "portatil",
        started: at,
      });
      store.journal.createAutomationRun({
        id: `yr${i}`,
        automation: "leer-correo",
        version: 1,
        test: false,
        state: "done",
        trigger: w.step("Llega"),
        fields: "{}",
        startedBy: "mail",
        device: null,
        retryOf: null,
        at,
        started: at,
        doc: null,
      });
      if (i % 3 === 0)
        store.journal.addProposal({
          id: `yp${i}`,
          run: `y${i}`,
          tool: "entities.create",
          args: proposalArgs(type, `yp${i}`),
          view: {},
          sources: ["mail:x"],
          created: at,
        });
      // As many cards of automations, each with the first rows of what it asked (task 311).
      if (i % 3 === 1)
        store.journal.addProposal({
          id: `yp${i}`,
          run: `ya${i}`,
          tool: "automations.accept_run",
          args: { values: { automation: { t: "v", value: "a_pide" } }, origins: [] },
          view: {
            run: {
              counts: [{ collection: type, action: "create", n: 20 }],
              first: Array.from({ length: 20 }, () => ({ values: { title: "x".repeat(400) } })),
            },
          },
          sources: ["mail:x"],
          created: at,
        });
      store.journal.modelCall({
        run: `y${i}`,
        role: "reader",
        provider: "anthropic",
        model: "claude-haiku-4-5",
        promptHash: "h",
        // As big as a mail's reading: counting the calls never reads these texts (task 90).
        request: { kind: "read_message", text: "x".repeat(6000) },
        response: {},
        usage: { input: 100, output: 10, cost: 0.001 },
        at,
        step: "r",
      });
      // Its lines in the journal, as the agent logs them: a read, and a notice the run told.
      for (const [step, tool, effect] of [
        ["m", "entities.query", "read"],
        ["n", "notify", "notify"],
      ] as const)
        store.journal.step({
          run: `y${i}`,
          step,
          kind: "call",
          decision: "allow",
          rule: "P1",
          detail: { tool, effect, integrity: "user", control: null },
          at,
        });
    }
    const t0 = cpu();
    const m = mapOf(30, w.correo);
    const ms = cpu() - t0;
    // Its runs of the period, and the conversation's: their calls, and what they told, from the journal's lines.
    expect(m.nodes.find((n) => n.id === "auto:leer-correo")?.runs).toBe(inPeriod);
    expect(m.nodes.find((n) => n.id === "boni:chat")?.calls).toBeGreaterThanOrEqual(inPeriod);
    expect(edgeOf(m, "boni:chat", "dev:all", "tells")?.n).toBe(inPeriod);
    under(ms, 1500, "cpu", "it");
    // What is measured is the map (above); writing a year of runs first takes longer than vitest's 5 s on CI's machine.
  });
});
