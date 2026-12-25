import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { type Automation, FORMAT, type Step } from "@boni/automations";
import { label } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { drawReadMail } from "./automations/mailAutomation.ts";
import { setEnabled } from "./automations/publish.ts";
import {
  CODE,
  CREATE,
  cite,
  folder,
  made,
  OWNER,
  ok,
  NOW as RUNS_AT,
  ran,
  SCHEDULE,
  START,
  type StepSpec,
  scheduler,
  ZONE,
} from "./automations/run.test-util.ts";
import { setDeleted } from "./automations/service.ts";
import { addColumn, createCollection, createRow, DataError } from "./data.ts";
import { codeHash } from "./sandbox.ts";
import { typeId } from "./seed.test-util.ts";
import { usageOf, type Who } from "./usage.ts";

/** Who reads and writes each collection (docs/flujos.md §4.7, F6), and a relation drawn from the diagram. */
let dir: string;
let store: UserStore;
const NOW = Date.UTC(2026, 10, 5, 10);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-usage-"));
  store = openUserStore(join(dir, "user.db"), { now: () => NOW });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
const titleOf = (s: UserStore) => s.schema().types[typeId("pedido")]?.titleField as string;
const lit = (v: unknown) => ({ lit: v });

describe("who reads and writes a collection", () => {
  it("the flows whose steps name it, and who did in the last days, flows first", () => {
    const agenda = createCollection(store, { name: "Agenda" }, "portatil").id;
    const tarea = createCollection(store, { name: "Tarea", parent: agenda }, "portatil").id;
    const evento = createCollection(store, { name: "Evento", parent: agenda }, "portatil").id;
    const keyOf = (id: string) => store.schema().types[id]?.key as string;
    store.journal.saveFlow({
      id: "leer-correo",
      name: "Leer correo",
      trigger: { created: "correo" },
      inputs: [],
      plan: {
        version: 1,
        steps: [
          {
            id: "c",
            op: "call",
            tool: "entities.create",
            args: { type: lit(keyOf(tarea)), values: lit("x") },
          },
        ],
      },
      layout: null,
      by: "preset",
      enabled: true,
      created: 1,
    });
    store.journal.saveFlow({
      id: "resumen",
      name: "Resumen diario",
      trigger: { schedule: { every: "day", at: "08:00" } },
      inputs: [],
      plan: {
        version: 1,
        steps: [
          { id: "q", op: "call", tool: "entities.query", args: { type: lit(keyOf(evento)) } },
          { id: "n", op: "call", tool: "notify", args: { text: lit("x") } },
        ],
      },
      layout: null,
      by: "user",
      enabled: false,
      created: 1,
    });
    // The owner wrote two tasks from his laptop and his phone: «Tú», twice.
    createRow(store, tarea, { f_titulo: "Una" }, "portatil");
    createRow(store, tarea, { f_titulo: "Otra" }, "movil");
    const u = usageOf(store, { now: NOW + 1000, tz: "Europe/Madrid" });
    expect(u.types[tarea]?.writes).toEqual([
      { id: "leer-correo", name: "Leer correo", kind: "flow", n: 0, on: true },
      { id: "user", name: "Tú", kind: "user", n: 2 },
    ]);
    expect(u.types[evento]?.reads).toEqual([
      { id: "resumen", name: "Resumen diario", kind: "flow", n: 0, on: false },
    ]);
    expect(u.types[agenda]).toBeUndefined();
    // Thirty days later, what the owner did then is out; the flows stay.
    const later = usageOf(store, { now: NOW + 31 * 86_400_000, tz: "Europe/Madrid" });
    expect(later.types[tarea]?.writes.map((w) => w.id)).toEqual(["leer-correo"]);
  });
});

/** An automation is his by hand and by name, and what it writes at its hour is not his (task 308). */
describe("the automations that read and write a collection (D-45)", () => {
  const files = folder("usage");
  afterAll(files.done);
  const SEARCH: StepSpec = ["Buscar", "collection", { collection: "pedido", action: "find" }];
  const HOURLY = SCHEDULE();
  const of = (s: UserStore, type: string, o: { mailType?: string; later?: number } = {}) => {
    const { later = 0, ...mail } = o;
    const u = usageOf(s, { now: Date.now() + later, tz: ZONE, ...mail }).types[typeId(type)];
    const short = (w: Who) => [w.id, w.kind, w.n, w.on, ...(w.gone ? ["gone"] : [])];
    // How the store was filled is not what this looks at.
    const list = (l: Who[] = []) => l.filter((w) => w.id !== "import").map(short);
    return { reads: list(u?.reads), writes: list(u?.writes) };
  };
  const store = () => files.store(() => Date.now());

  it("lists each published one, on or off, with its runs, and never a draft", async () => {
    const s = store();
    const a = made(s, [START, SEARCH, CREATE("hecho")]);
    expect(of(s, "pedido")).toEqual({ reads: [], writes: [] });
    ok(a.publish());
    expect(of(s, "pedido").reads).toEqual([[a.id, "flow", 0, true]]);
    await ran(s, a.id, a.step("Inicio"));
    await ran(s, a.id, a.step("Inicio"));
    // What waits in the draft moves nothing.
    a.edit([START, ["Buscar", "collection", { collection: "cliente", action: "find" }]]);
    setEnabled(s, a.id, false, OWNER);
    expect(of(s, "pedido")).toEqual({
      reads: [[a.id, "flow", 2, false]],
      writes: [[a.id, "flow", 2, false]],
    });
    expect(of(s, "cliente")).toEqual({ reads: [], writes: [] });
  });

  it("a step that reads and writes by itself is in both lists", () => {
    const s = store();
    const a = made(s, [START, CODE("ask")]);
    ok(a.publish());
    const one = [[a.id, "flow", 0, true]];
    expect(of(s, "pedido")).toEqual({ reads: one, writes: one });
  });

  it("what one writes at its hour or by hand is its own, and what he writes stays his", async () => {
    const s = store();
    const a = made(s, [HOURLY, START, CREATE("sola")], {
      arrows: [
        ["A su hora", "Crear"],
        ["Inicio", "Crear"],
      ],
    });
    ok(a.publish());
    const clock = scheduler(s);
    await clock.at(RUNS_AT + 60 * 60_000);
    const its = (n: number) => [[a.id, "flow", n, true]];
    expect(of(s, "pedido").writes).toEqual(its(1));
    await ran(s, a.id, a.step("Inicio"));
    expect(of(s, "pedido").writes).toEqual(its(2));
    createRow(s, typeId("pedido"), { [titleOf(s)]: "Suya" }, "portatil");
    expect(of(s, "pedido").writes).toEqual([...its(2), ["user", "user", 1, undefined]]);
    // Deleted, it is said for what it wrote, until the days pass.
    setDeleted(s, a.id, true);
    expect(of(s, "pedido").writes[0]).toEqual([a.id, "flow", 2, false, "gone"]);
    expect(of(s, "pedido", { later: 32 * 86_400_000 }).writes).toEqual([]);
  });

  /** One in the store as it is, for steps a hand does not publish here. */
  const published = (s: UserStore, id: string, name: string, doc: Automation) => {
    const at = RUNS_AT;
    s.journal.createAutomation(
      { id, by: "preset", created: at },
      { id, name, trigger: null, doc: JSON.stringify(doc), device: null, updated: at },
    );
    const kept = JSON.stringify({ ...doc, version: 1 });
    s.journal.publishAutomation(
      { id, doc: kept, hash: id, at, device: null, by: "preset", names: "{}" },
      1,
    );
  };

  it("an «Acción de Boni»: a function that reads and writes is in both, and one that may reach any collection in none", () => {
    const s = store();
    ensureSystemTypes(s);
    const by = label("user", "personal", []);
    const code = "function copiar() { return { summary: 'nada', changes: [] }; }";
    const manifest = {
      id: "caja",
      name: "Caja",
      version: 1,
      description: "Copia pedidos.",
      functions: [
        {
          name: "copiar",
          code,
          hash: codeHash(code),
          reads: [{ collection: "pedido", fields: ["nota"] }],
          writes: [{ collection: "pedido", fields: ["nota"], create: true }],
        },
      ],
      tests: [
        {
          function: "copiar",
          name: "nada",
          input: { rows: { pedido: [] } },
          expect: { summary: "nada", changes: [] },
        },
      ],
      needs: { reads: ["pedido"], proposes: false },
    };
    s.create(
      "extension",
      { f_manifest: { value: JSON.stringify(manifest), label: by } },
      { actor: "system" },
    );
    const act = (id: string, action: string, args: Record<string, unknown>): Step => ({
      id,
      name: id,
      type: "boni.action",
      params: {
        action,
        args: Object.entries(args).map(([key, value]) => ({ key, value })),
      } as never,
    });
    const doc = (id: string, ...steps: Step[]) =>
      ({ format: FORMAT, id, version: 0, name: id, steps, arrows: [], settings: {} }) as Automation;
    published(
      s,
      "con-funcion",
      "Con función",
      doc("con-funcion", act("f", "function.run", { funcion: "caja/copiar" })),
    );
    published(
      s,
      "a-cualquiera",
      "A cualquiera",
      doc(
        "a-cualquiera",
        act("u", "entities.update", { id: cite("$json.id") }),
        act("b", "entities.search", { text: "algo" }),
      ),
    );
    const one = [["con-funcion", "flow", 0, true]];
    expect(of(s, "pedido")).toEqual({ reads: one, writes: one });
    expect(of(s, "cliente")).toEqual({ reads: [], writes: [] });
  });

  it("Boni's of the mail: one keeps each mail, the other reads it and proposes in its collections", () => {
    const s = store();
    const reads = drawReadMail({
      id: "leer-correo",
      name: "Leer correo",
      collections: [{ key: "pedido", name: "Pedido" }],
      rules: [],
      instructions: "",
      examples: [],
      modules: ["tasks"],
      days: 3,
    }) as Automation;
    published(s, "leer-correo", "Leer correo", reads);
    published(s, "traer-correo", "Traer correo", {
      ...reads,
      id: "traer-correo",
      name: "Traer correo",
      steps: [
        { id: "a", name: "Llega correo al buzón", type: "boni.mailbox", params: {} },
        { id: "b", name: "Guardar en Correos", type: "boni.mailSave", params: {} },
      ],
      arrows: [{ from: { step: "a", output: "main" }, to: { step: "b", input: "main" } }],
    });
    const mailType = typeId("cliente");
    expect(of(s, "cliente", { mailType })).toEqual({
      reads: [["leer-correo", "flow", 0, true]],
      writes: [["traer-correo", "flow", 0, true]],
    });
    expect(of(s, "pedido", { mailType })).toEqual({
      reads: [],
      writes: [["leer-correo", "flow", 0, true]],
    });
  });
});

describe("a relation drawn from the diagram", () => {
  it("is a column of the collection it starts at, pointing to the other; only to a collection of the user's", () => {
    const tarea = createCollection(store, { name: "Tarea" }, "portatil").id;
    const proyecto = createCollection(store, { name: "Proyecto" }, "portatil").id;
    const { id } = addColumn(
      store,
      tarea,
      { name: "Proyecto", type: "relation", target: proyecto },
      "portatil",
    );
    const f = store.schema().types[tarea]?.fields.find((x) => x.id === id);
    expect(f).toMatchObject({ type: "relation", relation: { target: proyecto, many: false } });
    expect(() =>
      addColumn(
        store,
        tarea,
        { name: "Nada", type: "relation", target: "t_no_existe" },
        "portatil",
      ),
    ).toThrow(DataError);
    expect(() =>
      addColumn(store, tarea, { name: "Sin destino", type: "relation" }, "portatil"),
    ).toThrow(DataError);
  });
});
