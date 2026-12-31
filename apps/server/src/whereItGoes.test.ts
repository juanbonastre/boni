import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, fakePlanner, type TurnResult } from "@boni/agent";
import { type Label, label, newColumn } from "@boni/entities";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { AgentHost } from "./agent.ts";
import { createCollection, restoreRow } from "./data.ts";

/**
 * D-128 · where what he says goes: in a collection there is, added to a record he has, in the one he picks when two fit,
 * or in a new one he sees whole on a card first. A scripted planner over the server's own registry (no model, no
 * network): what a real one would choose is measured by the evaluation (eval/conversation.ts).
 */
const own: Label = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
const lit = (v: unknown) => ({ lit: v });
const quote = (v: string) => ({ quote: v });
const ref = (v: string) => ({ ref: v });
const obj = (...args: unknown[]) => ({ fn: "obj", args });
const say = (template: string) => ({
  id: "r",
  op: "reply",
  component: "text",
  data: { template: lit(template) },
});
const personal = { kind: "turn", trust: "personal", device: "portatil-ejemplo" } as const;

let dir: string;
let host: AgentHost;
let conversation: string;
let clock: number;
const plans: unknown[][] = [];
/** What the planner was given, each time. */
const given: { schema: { key: string; description?: string }[]; tools: { name: string }[] }[] = [];
const asked: string[] = [];

const store = () => host.store(1);
const typed = (name: string) =>
  Object.values(store().schema().types).find((t) => t.name === name && !t.archived);
const rows = (name: string) => store().list(typed(name)?.id ?? "", {});
const turn = (text: string, ...steps: unknown[][]) => {
  plans.push(...steps);
  clock += 60_000;
  return host.agent(1).turn({ text, origin: personal, conversation });
};
const yes = (r: TurnResult) =>
  host.agent(1).confirm(r.run, String(r.pending?.id), personal.trust as "personal");
const collection = (name: string, columns: { name: string; type: string }[] = [], about = "") =>
  createCollection(store(), { name }, "portatil-ejemplo", {
    columns: columns.map(newColumn),
    ...(about ? { description: about } : {}),
  }).id;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-where-"));
  clock = Date.UTC(2026, 9, 20, 10);
  const planner = fakePlanner([]);
  planner.complete = async (req) => {
    asked.push(JSON.stringify(req));
    const input = (req as { input?: unknown }).input;
    if (input && typeof input === "object") given.push(input as (typeof given)[number]);
    return {
      json: { version: 1, steps: plans.shift() ?? [] },
      usage: { input: 1, output: 1 },
      model: "fake",
    };
  };
  host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner }, now: () => clock });
  // A turn's code runs in the box; here, in the process.
  host.turnBox = jsBox();
  conversation = createConversation(store(), { now: clock });
  plans.length = given.length = asked.length = 0;
});
afterEach(() => {
  host.close();
  rmSync(dir, { recursive: true, force: true });
});

const WINE = {
  id: "c",
  op: "call",
  tool: "schema.create_type",
  args: {
    name: lit("Vinos"),
    about: lit("Los vinos que pruebo y qué me parecieron"),
    columns: lit(
      "Bodega: text; Año: number; Color: select (Tinto, Blanco, Rosado); Nota (1-5): number",
    ),
  },
};
const FIRST = {
  id: "e",
  op: "call",
  tool: "entities.create",
  args: {
    type: ref("$c"),
    values: obj(
      lit("title"),
      quote("Viña Ejemplo"),
      lit("Color"),
      lit("tinto"),
      lit("Año"),
      lit(2019),
    ),
  },
};

describe("where what he says goes (D-128)", () => {
  it("D-128 · a new collection is his to see whole on a card, with its columns; on his «Sí» it is made with what he said in it, and Undo takes back both", async () => {
    const r = await turn("el Viña Ejemplo del 2019 me encantó", [WINE, FIRST, say("Hecho.")]);
    expect([r.status, r.error, r.pending?.kind]).toEqual(["waiting", null, "confirm"]);
    // Nothing is made before.
    expect(typed("Vinos")).toBeUndefined();
    const view = r.pending?.kind === "confirm" ? r.pending.view : null;
    expect(view?.title).toBe("Crear colección");
    expect(view?.rows.map((x) => x.arg)).toEqual(["name", "about", "columns"]);
    expect(view?.rows[2]?.columns).toEqual([
      { name: "Bodega", type: "text" },
      { name: "Año", type: "number" },
      { name: "Color", type: "select", options: ["Tinto", "Blanco", "Rosado"] },
      { name: "Nota (1-5)", type: "number" },
    ]);

    const done = await yes(r);
    expect([done.status, done.error]).toEqual(["done", null]);
    const def = typed("Vinos");
    expect(def?.fields.map((f) => [f.name, f.type])).toEqual([
      ["Título", "text"],
      ["Bodega", "text"],
      ["Año", "number"],
      ["Color", "select"],
      ["Nota (1-5)", "number"],
    ]);
    const [wine] = rows("Vinos");
    expect(wine?.entity.values).toMatchObject({
      f_titulo: "Viña Ejemplo",
      f_ano: 2019,
      f_color: def?.fields.find((f) => f.name === "Color")?.options?.[0]?.id,
    });
    // The answer did not say where it went: the code does.
    expect(done.notices).toContainEqual({ code: "saved-in", n: 1, in: ["Vinos"] });

    // What goes in it, which he read on the card, tells the next turn where the next one goes.
    await turn("y otro", [say("Vale.")]);
    expect(asked.at(-1)).toContain("Los vinos que pruebo");

    host.agent(1).undoRun(r.run);
    expect(typed("Vinos")).toBeUndefined();
  });

  it("D-128 · it is made by the same code as an assistant's by the MCP and his own in the app", async () => {
    const r = await turn("hazme una de vinos", [WINE, say("Hecho.")]);
    await yes(r);
    const boni = typed("Vinos");
    host.agent(1).undoRun(r.run);
    collection("Vinos", [
      { name: "Bodega", type: "text" },
      { name: "Año", type: "number" },
    ]);
    const his = typed("Vinos");
    expect([boni?.id, boni?.key, boni?.titleField]).toEqual([his?.id, his?.key, his?.titleField]);
    expect(boni?.fields.slice(0, 3).map((f) => [f.id, f.key])).toEqual(
      his?.fields.map((f) => [f.id, f.key]),
    );
  });

  it("D-128 · on his «No» nothing is made, nor anything saved in another place", async () => {
    collection("Ideas");
    const r = await turn("el Viña Ejemplo del 2019 me encantó", [WINE, FIRST, say("Hecho.")]);
    const no = await host.agent(1).decline(r.run, String(r.pending?.id));
    expect(no.status).toBe("stopped");
    expect(typed("Vinos")).toBeUndefined();
    expect(rows("Ideas")).toEqual([]);
    expect(no.changed).toBe(false);
  });

  it("D-128 · one that is there already, by its name, its singular or its plural, is told to the planner before anything is asked of him", async () => {
    collection("Ideas", [{ name: "Tema", type: "text" }]);
    for (const [name, text, idea] of [
      [lit("Idea"), "se me ha ocurrido hacer una terraza", "una terraza"],
      [lit("IDEAS"), "se me ha ocurrido hacer un huerto", "un huerto"],
      [quote("ideas"), "apunta en ideas hacer un porche", "un porche"],
    ] as const) {
      const before = asked.length;
      const r = await turn(
        text,
        [{ ...WINE, args: { ...WINE.args, name } }, say("Hecho.")],
        [
          {
            id: "e",
            op: "call",
            tool: "entities.create",
            args: { type: lit("ideas"), values: obj(lit("titulo"), quote(idea)) },
          },
          say("Guardado en Ideas."),
        ],
      );
      expect([r.status, r.error, r.pending], text).toEqual(["done", null, null]);
      expect(asked.length - before, text).toBe(2);
      expect(asked.at(-1), text).toContain("collection-exists");
      // The answer says where: it is not said twice.
      expect(r.notices, text).toEqual([]);
    }
    expect(rows("Ideas")).toHaveLength(3);
    // His own words for another are his: «Idea» beside «Ideas» is asked, as he said it.
    const his = await turn("crea una colección que se llame Idea", [
      { ...WINE, args: { ...WINE.args, name: quote("Idea") } },
    ]);
    expect(his.pending?.kind).toBe("confirm");
  });

  it("D-128 · columns that do not read are planned again, never shown to him half read", async () => {
    const r = await turn(
      "el Viña Ejemplo me encantó",
      [{ ...WINE, args: { ...WINE.args, columns: lit("Bodega: relation") } }, say("Hecho.")],
      [WINE, say("Hecho.")],
    );
    expect(r.pending?.kind).toBe("confirm");
    expect(asked.at(-1)).toContain("steps[0].columns: column-type");
  });

  it("D-128 · one made with that name while its card waited: his «Sí» makes no other, and leaves nothing half done", async () => {
    const r = await turn("el Viña Ejemplo del 2019 me encantó", [WINE, FIRST, say("Hecho.")]);
    const his = collection("vinos");
    const done = await yes(r);
    expect([done.status, done.error, done.changed]).toEqual(["stopped", "tool-type-exists", false]);
    expect(Object.values(store().schema().types).filter((t) => /vinos/i.test(t.name))).toEqual([
      expect.objectContaining({ id: his }),
    ]);
    expect(store().list(his, {})).toEqual([]);
  });

  it("D-128 · two places that fit equally: he is asked, nothing is written before, and it goes only where he says", async () => {
    collection("Restaurantes");
    collection("Planes");
    const into = (id: string, name: string, key: string) => ({
      id,
      op: "call",
      tool: "entities.create",
      when: { fn: "eq", args: [ref("$q"), lit(name)] },
      args: { type: lit(key), values: obj(lit("titulo"), quote("Casa Ejemplo")) },
    });
    const r = await turn("quiero ir a Casa Ejemplo", [
      {
        id: "q",
        op: "ask",
        control: "choice",
        prompt: lit("¿Dónde lo guardo?"),
        options: { fn: "list", args: [lit("Restaurantes"), lit("Planes")] },
      },
      into("a", "Restaurantes", "restaurantes"),
      into("b", "Planes", "planes"),
      say("Hecho."),
    ]);
    expect([r.status, r.pending?.kind]).toEqual(["waiting", "ask"]);
    expect([...rows("Restaurantes"), ...rows("Planes")]).toEqual([]);
    const done = await host.agent(1).answer(r.run, String(r.pending?.id), { choice: 1 });
    expect([done.status, done.error]).toEqual(["done", null]);
    expect([rows("Restaurantes").length, rows("Planes").length]).toEqual([0, 1]);
    // His own answer, on the screen above it, says where.
    expect(JSON.stringify(done.replies)).toContain("Planes");
    expect(done.notices).toEqual([]);
  });

  it("D-128 · an idea about a task he has is added at the end of its text, which stays as it was; it is said which, and Undo takes it back", async () => {
    const tasks = collection("Tareas");
    const { entity } = store().create(
      tasks,
      {
        f_titulo: { value: "Preparar el viaje", label: own },
        $body: { value: "- billetes", label: own },
      },
      { actor: "user" },
    );
    const plan = [
      { id: "s", op: "call", tool: "entities.search", args: { text: lit("viaje") } },
      {
        id: "a",
        op: "call",
        tool: "entities.append",
        args: { id: ref("$s[0].id"), text: quote("llevar el adaptador") },
      },
      say("Hecho."),
    ];
    const r = await turn("para el viaje, llevar el adaptador", plan);
    expect([r.status, r.error]).toEqual(["done", null]);
    expect(store().get(entity.id)?.entity.body).toBe("- billetes\nllevar el adaptador");
    // His text and his words: nobody else's.
    expect(store().get(entity.id)?.labels.$body?.integrity).toBe("user");
    expect(rows("Tareas")).toHaveLength(1);
    expect(r.notices).toEqual([{ code: "added-to", n: 1, in: ["Preparar el viaje"] }]);
    host.agent(1).undoRun(r.run);
    expect(store().get(entity.id)?.entity.body).toBe("- billetes");

    // One the models only know to exist is not written on: they would be told by it what it holds.
    store().setAiAccess(tasks, "opaque", "t");
    const closed = await turn("para el viaje, llevar el adaptador", [
      { ...plan[1], args: { id: lit(entity.id), text: quote("llevar el adaptador") } },
      say("Hecho."),
    ]);
    expect(closed.status).toBe("stopped");
    expect(store().get(entity.id)?.entity.body).toBe("- billetes");
  });

  it("D-128 · from a device that is not his own, a new collection and what goes in it wait in the Bandeja, and are accepted one after the other", async () => {
    plans.push([WINE, FIRST, say("Hecho.")]);
    const r = await host.agent(1).turn({
      text: "el Viña Ejemplo del 2019 me encantó",
      origin: { kind: "turn", trust: "shared", device: "tele" },
      conversation,
    });
    expect([r.status, r.proposals.length]).toEqual(["done", 2]);
    expect(typed("Vinos")).toBeUndefined();
    const accept = (i: number) => host.agent(1).acceptProposal(String(r.proposals[i]), "personal");
    // What goes in it says where it goes, and waits for it.
    const early = await accept(1);
    expect(early.status).toBe("stopped");
    expect((await accept(0)).status).toBe("done");
    expect(typed("Vinos")?.fields).toHaveLength(5);
    expect((await accept(1)).status).toBe("done");
    expect(rows("Vinos").map((x) => x.entity.values.f_titulo)).toEqual(["Viña Ejemplo"]);
  });

  it("D-128 · its card shows all of it: a column added after it, or a name too long, is planned again", async () => {
    const field = (type: unknown) => ({
      id: "f",
      op: "call",
      tool: "schema.add_field",
      args: { type, key: lit("precio"), name: lit("Precio"), kind: lit("number") },
    });
    const long = { ...WINE, args: { ...WINE.args, name: lit("v".repeat(81)) } };
    for (const [bad, why] of [
      [[WINE, field(ref("$c"))], "goes-in-columns"],
      [[WINE, field(lit("vinos"))], "goes-in-columns"],
      [[long], "steps[0].name: too-long"],
      [
        [{ ...WINE, args: { ...WINE.args, columns: quote("me encantó") } }],
        "steps[0].columns: one lit text",
      ],
    ] as const) {
      const r = await turn("el Viña Ejemplo me encantó", [...bad], [WINE, say("Hecho.")]);
      expect(r.pending?.kind, why).toBe("confirm");
      expect(asked.at(-1), why).toContain(why);
      await host.agent(1).decline(r.run, String(r.pending?.id));
    }
  });

  it("D-128 · his «No» to the card says where what was saved before it is", async () => {
    collection("Ideas");
    const r = await turn("una terraza, y el Viña Ejemplo me encantó", [
      {
        id: "i",
        op: "call",
        tool: "entities.create",
        args: { type: lit("ideas"), values: obj(lit("titulo"), quote("una terraza")) },
      },
      WINE,
      say("Hecho."),
    ]);
    const no = await host.agent(1).decline(r.run, String(r.pending?.id));
    expect([no.status, no.error, no.changed]).toEqual(["stopped", "declined", true]);
    expect(no.notices).toEqual([{ code: "saved-in", n: 1, in: ["Ideas"] }]);
  });

  it("D-128 · the line names the places its answer does not, by their whole name, three of them and how many more", async () => {
    const names = ["Ideas", "Planes", "Libros", "Series", "Viajes"];
    for (const n of names) collection(n);
    const r = await turn("algo de ejemplo", [
      ...names.map((n, i) => ({
        id: `s${i}`,
        op: "call",
        tool: "entities.create",
        args: { type: lit(n), values: obj(lit("titulo"), quote("algo de ejemplo")) },
      })),
      // It speaks of «ideas», not of where they are; and it does name one.
      say("Apuntadas tus ideas, también en Planes."),
    ]);
    expect(r.notices).toEqual([{ code: "saved-in", n: 4, in: ["Ideas", "Libros", "Series"] }]);
  });

  it("D-128 · text is added to what the record says when it is added, or begins it; one only changed is not said to have any", async () => {
    const tasks = collection("Tareas");
    const make = (title: string) =>
      store().create(tasks, { f_titulo: { value: title, label: own } }, { actor: "user" }).entity
        .id;
    const [trip, other] = [make("Preparar el viaje"), make("Otra")];
    const add = (when?: unknown) => ({
      id: "a",
      op: "call",
      tool: "entities.append",
      ...(when ? { when } : {}),
      args: { id: lit(trip), text: quote("el adaptador") },
    });
    const change = {
      id: "u",
      op: "call",
      tool: "entities.update",
      args: { id: lit(other), values: obj(lit("titulo"), quote("el adaptador")) },
    };
    await turn("para el viaje el adaptador", [add(), say("Hecho.")]);
    expect(store().get(trip)?.entity.body).toBe("el adaptador");
    // While he answers, he writes in it himself.
    const asks = { id: "q", op: "ask", control: "yesno", prompt: lit("¿Seguro?") };
    const r = await turn("para el viaje el adaptador", [asks, add(), say("Hecho.")]);
    store().update(
      trip,
      { $body: { value: "el adaptador\n\nlas llaves", label: own } },
      { actor: "user" },
    );
    const done = await host.agent(1).answer(r.run, String(r.pending?.id), { yes: true });
    expect([done.status, done.error]).toEqual(["done", null]);
    expect(store().get(trip)?.entity.body).toBe("el adaptador\n\nlas llaves\nel adaptador");
    const skipped = await turn("para el viaje el adaptador", [
      add({ fn: "eq", args: [lit(1), lit(2)] }),
      change,
      say("Hecho."),
    ]);
    expect([skipped.status, skipped.notices]).toEqual(["done", []]);
  });

  it("D-128 · what was in a new collection taken back is recovered from the trash with it", async () => {
    const r = await turn("el Viña Ejemplo del 2019 me encantó", [WINE, FIRST, say("Hecho.")]);
    await yes(r);
    const [wine] = rows("Vinos");
    host.agent(1).undoRun(r.run);
    expect(restoreRow(store(), String(wine?.entity.id))).toEqual({ collection: "Vinos" });
    expect(rows("Vinos").map((x) => x.entity.values.f_titulo)).toEqual(["Viña Ejemplo"]);
  });
});
