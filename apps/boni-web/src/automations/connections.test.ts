/** What a step's connections say on the screen (connections.ts): the table's rows, the chip, the sentence, the card's mark and «Haría esto». */
import {
  AGENT_TYPE,
  type AgentLine,
  type Connection,
  newConnection,
  type Step,
} from "@boni/automations";
import { cpu, TIMED, under } from "@boni/pace";
import { describe, expect, it } from "vitest";
import { learningCardOf } from "../core/agent.ts";
import { translator } from "../i18n.ts";
import type { CodeWould } from "./client.ts";
import {
  acceptedWords,
  agentConnectable,
  changeMark,
  chipWords,
  connectionRows,
  connectionsSentence,
  DID_UNITS,
  didLines,
  learnedWords,
  permissionWords,
  readerDid,
  runCost,
  wouldLines,
  writeLimitsOf,
} from "./connections.ts";
import {
  allowAction,
  connectCollection,
  disconnectCollection,
  fieldFills,
  setCell,
  setFieldLine,
  setFixedValue,
  setRead,
  setReadLimits,
  setWriteField,
  setWriteLimits,
} from "./edit.ts";
import { testOfRun } from "./runs.ts";

const t = translator("es");
const en = translator("en");
const NAMES: Record<string, string> = {
  gastos: "Gastos",
  notas: "Notas",
  libros: "Libros",
  autores: "Autores",
};
const nameOf = (key: string) => NAMES[key] ?? key;
const context = {
  collectionNamed: (name: string) => Object.keys(NAMES).find((k) => NAMES[k] === name),
  collectionName: (key: string) => NAMES[key],
};
const conn = (collection: string, more: Partial<Connection> = {}): Connection => ({
  ...newConnection(collection),
  ...more,
});
const codeStep = (source: string, connections: Connection[] = []): Step => ({
  id: "s_codigo",
  name: "Código",
  type: "code",
  params: { source },
  ...(connections.length ? { connections } : {}),
});
const collectionStep = (action: string): Step => ({
  id: "s_coleccion",
  name: "Colección",
  type: "collection",
  params: { action, collection: "gastos" },
});

describe("a connection's chip and sentence", () => {
  it("AU-40 · AU-178 · the chip says what the connection can save: «Solo lee», «Lee · con filtro», «Lee y modifica · pregunta antes», «Lee, crea y modifica · pregunta antes de modificar», from its cells and the words of i18n.ts", () => {
    expect(chipWords(t, conn("gastos"), "es-ES")).toBe("Solo lee");
    expect(
      chipWords(t, conn("gastos", { read: { where: [{ field: "importe" } as never] } }), "es-ES"),
    ).toBe("Lee · con filtro");
    expect(chipWords(t, conn("gastos", { read: { limit: 12500 } }), "es-ES")).toBe(
      "Lee · hasta 12.500 filas",
    );
    expect(chipWords(t, conn("gastos", { update: { mode: "ask" } }), "es-ES")).toBe(
      "Lee y modifica · pregunta antes",
    );
    expect(
      chipWords(t, conn("gastos", { create: { mode: "ask" }, update: { mode: "ask" } }), "es-ES"),
    ).toBe("Lee, crea y modifica · pregunta antes");
    expect(
      chipWords(t, conn("gastos", { create: { mode: "yes" }, update: { mode: "ask" } }), "es-ES"),
    ).toBe("Lee, crea y modifica · pregunta antes de modificar");
    expect(chipWords(en, conn("gastos", { update: { mode: "ask" } }), "en-GB")).toBe(
      "Reads and updates · asks first",
    );
  });
  it("AU-189 · a removal with «Sí» reads «sin preguntar» in the chip, the card's mark and «Haría esto»; creating and modifying with «Sí» add nothing", () => {
    expect(chipWords(t, conn("gastos", { remove: { mode: "yes" } }), "es-ES")).toBe(
      "Lee y elimina · sin preguntar",
    );
    expect(
      chipWords(t, conn("gastos", { update: { mode: "ask" }, remove: { mode: "yes" } }), "es-ES"),
    ).toBe("Lee, modifica y elimina · pregunta antes de modificar · elimina sin preguntar");
    expect(chipWords(t, conn("gastos", { create: { mode: "yes" } }), "es-ES")).toBe("Lee y crea");
    const removes = codeStep("$col('Gastos').remove('x')", [
      conn("gastos", { remove: { mode: "yes" } }),
    ]);
    expect(changeMark(t, removes, context, nameOf)).toBe("Elimina en Gastos · sin preguntar");
    const updates = codeStep("$col('Gastos').update('x', { a: 1 })", [
      conn("gastos", { update: { mode: "yes" } }),
    ]);
    expect(changeMark(t, updates, context, nameOf)).toBe("Modifica Gastos");
    const would = (asks: boolean): CodeWould => ({
      asks,
      counts: [{ collection: "gastos", action: "remove", n: 2 }],
      records: [],
    });
    expect(wouldLines(t, would(false), "es-ES", nameOf)).toEqual([
      "Eliminaría 2 filas en Gastos · sin preguntar",
    ]);
    expect(wouldLines(t, would(true), "es-ES", nameOf)).toEqual(["Eliminaría 2 filas en Gastos"]);
  });
  it("AU-44 · the sentence under the table says what the code can do and what it cannot, with connections that do the same said together: «Puede leer Libros (con filtro) y Autores. No puede crear, modificar ni eliminar nada.»", () => {
    const reads = [conn("libros", { read: { where: [{ field: "x" } as never] } }), conn("autores")];
    expect(connectionsSentence(t, reads, nameOf)).toBe(
      "Puede leer Libros (con filtro) y Autores. No puede crear, modificar ni eliminar nada.",
    );
    const mixed = [conn("autores"), conn("gastos", { update: { mode: "ask" } })];
    expect(connectionsSentence(t, mixed, nameOf)).toBe(
      "Puede leer Autores, y leer y modificar Gastos. No puede crear ni eliminar nada.",
    );
    const all = [
      conn("gastos", { create: { mode: "ask" }, update: { mode: "yes" }, remove: { mode: "ask" } }),
    ];
    expect(connectionsSentence(t, all, nameOf)).toBe(
      "Puede leer, crear, modificar y eliminar Gastos.",
    );
    expect(connectionsSentence(t, [], nameOf)).toBe("");
  });
});

describe("the connections' table", () => {
  it("AU-41 · AU-179 · one row per connection with its three write cells, each saying whether the code uses it («lo usa», «sin usar»); a cell used and not allowed is the problem (AU-176)", () => {
    const step = codeStep(
      "$col('Gastos').update('x', { a: 1 })\n$col('Gastos').create({ a: 2 })\nreturn []",
      [conn("gastos", { update: { mode: "ask" }, remove: { mode: "yes" } }), conn("libros")],
    );
    const rows = connectionRows(t, step, context, "es-ES");
    expect(rows.map((r) => r.name)).toEqual(["Gastos", "Libros"]);
    expect(rows[0]?.cells).toEqual([
      { action: "create", cell: false, used: true, missing: true, limits: [] },
      { action: "update", cell: "ask", used: true, missing: false, limits: [] },
      { action: "remove", cell: "yes", used: false, missing: false, limits: [] },
    ]);
    expect(rows[0]?.reads).toBe(true);
    expect(rows[1]?.cells.every((c) => !c.used && !c.missing && c.cell === false)).toBe(true);
  });
  it("AU-176 · «Permitir» sets the cell the code uses to «Preguntar», never «Sí», and the problem goes; a cell already allowed stays as it is", () => {
    const source = "$col('Gastos').create({ a: 2 })\nreturn []";
    let draft = {
      format: 1,
      id: "a_01jejemplo",
      version: 0,
      name: "Guardar gastos",
      steps: [codeStep(source)],
      arrows: [],
      settings: {},
    } as never as Parameters<typeof connectCollection>[0];
    draft = connectCollection(draft, "s_codigo", "gastos");
    const before = connectionRows(t, draft.steps[0] as Step, context, "es-ES");
    expect(before[0]?.cells[0]?.missing).toBe(true);
    draft = allowAction(draft, "s_codigo", "gastos", "create");
    const step = draft.steps[0] as Step;
    expect(step.connections?.[0]?.create).toEqual({ mode: "ask" });
    expect(connectionRows(t, step, context, "es-ES")[0]?.cells[0]?.missing).toBe(false);
    const yes = setCell(draft, "s_codigo", "gastos", "create", "yes");
    expect(allowAction(yes, "s_codigo", "gastos", "create")).toBe(yes);
  });
});

describe("the card's mark", () => {
  it("AU-180 · the card says what the step changes, the same for a «Colección» step and a «Código»: «Modifica Gastos», «Crea y modifica Gastos», «Cambia Gastos y Notas», and nothing for one that only reads", () => {
    expect(changeMark(t, collectionStep("update"), context, nameOf)).toBe("Modifica Gastos");
    const both = codeStep(
      "$col('Gastos').create({ a: 1 })\n$col('Gastos').update('x', { a: 2 })\nreturn []",
      [conn("gastos", { create: { mode: "ask" }, update: { mode: "ask" } })],
    );
    expect(changeMark(t, both, context, nameOf)).toBe("Crea y modifica Gastos");
    const two = codeStep(
      "$col('Gastos').update('x', { a: 1 })\n$col('Notas').create({ texto: 'resumen' })\nreturn []",
    );
    expect(changeMark(t, two, context, nameOf)).toBe("Cambia Gastos y Notas");
    expect(changeMark(t, collectionStep("find"), context, nameOf)).toBe("");
    expect(
      changeMark(t, codeStep("return $col('Gastos').find()", [conn("gastos")]), context, nameOf),
    ).toBe("");
    // A request to a collection that does not exist changes nothing: its problem says so in the editor.
    expect(changeMark(t, codeStep("$col('Otra').update('x', {})"), context, nameOf)).toBe("");
  });
  it("AU-181 · «Haría esto» of a «Código» says one line per collection and action, with the count in the person's numbers", () => {
    const would: CodeWould = {
      asks: true,
      counts: [
        { collection: "gastos", action: "update", n: 3000 },
        { collection: "notas", action: "create", n: 1 },
      ],
      records: [],
    };
    expect(wouldLines(t, would, "es-ES", nameOf)).toEqual([
      "Modificaría 3000 filas en Gastos",
      "Crearía 1 fila en Notas",
    ]);
  });
});

describe("editing a connection", () => {
  const draftWith = (connections: Connection[]) =>
    ({
      format: 1,
      id: "a_01jejemplo",
      version: 0,
      name: "Guardar gastos",
      steps: [codeStep("return []", connections)],
      arrows: [],
      settings: {},
    }) as never as Parameters<typeof connectCollection>[0];
  const first = (d: ReturnType<typeof draftWith>) => d.steps[0]?.connections;
  it("AU-41 · each write cell is set on its own to «No», «Preguntar» or «Sí», and a cell set again keeps what else it had", () => {
    let d = draftWith([conn("gastos")]);
    d = setCell(d, "s_codigo", "gastos", "update", "yes");
    expect(first(d)?.[0]).toMatchObject({ create: false, update: { mode: "yes" }, remove: false });
    d = setCell(d, "s_codigo", "gastos", "update", "ask");
    expect(first(d)?.[0]?.update).toEqual({ mode: "ask" });
    d = setCell(d, "s_codigo", "gastos", "update", false);
    expect(first(d)?.[0]?.update).toBe(false);
    // A collection the step is not connected to leaves the draft as it was.
    expect(setCell(d, "s_codigo", "notas", "create", "ask")).toBe(d);
  });
  it("AU-43 · a connection's read limits: an empty filter, all the fields or no limit is not saved; «Desconectar» takes the connection out, and the list with it when it was the last", () => {
    let d = draftWith([conn("gastos"), conn("notas")]);
    d = setReadLimits(d, "s_codigo", "gastos", { limit: 200, fields: ["importe"] });
    expect(first(d)?.[0]?.read).toEqual({ limit: 200, fields: ["importe"] });
    d = setReadLimits(d, "s_codigo", "gastos", { limit: undefined, where: [] });
    expect(first(d)?.[0]?.read).toEqual({ fields: ["importe"] });
    d = setReadLimits(d, "s_codigo", "gastos", { fields: undefined });
    expect(first(d)?.[0]?.read).toEqual({});
    d = disconnectCollection(d, "s_codigo", "gastos");
    expect(first(d)?.map((c) => c.collection)).toEqual(["notas"]);
    d = disconnectCollection(d, "s_codigo", "notas");
    expect(d.steps[0]).not.toHaveProperty("connections");
  });
});

describe("an «Agente»'s connections", () => {
  const agentStep = (connections: Connection[] = []): Step => ({
    id: "s_analista",
    name: "Analista",
    type: AGENT_TYPE,
    params: { instructions: "Propón una nota con lo gastado" },
    ...(connections.length ? { connections } : {}),
  });
  const draftWith = (connections: Connection[]) =>
    ({
      format: 1,
      id: "a_01jejemplo",
      version: 0,
      name: "Analista de gastos",
      steps: [agentStep(connections)],
      arrows: [],
      settings: {},
    }) as never as Parameters<typeof connectCollection>[0];
  const first = (d: ReturnType<typeof draftWith>) => d.steps[0]?.connections?.[0];
  it("AU-196 · a write cell of an «Agente» is born with «Como mucho 20» when the hand takes it out of «No», and says it in its cell («hasta 20»); a «Código»'s is born with none; set again it keeps its limit", () => {
    let d = draftWith([conn("notas")]);
    const keys = ["titulo", "tema"];
    d = setCell(d, "s_analista", "notas", "create", "ask", keys);
    // Every field is marked for the model: the engine writes no other (AU-52).
    expect(first(d)?.create).toEqual({ mode: "ask", limit: 20, fields: keys });
    expect(writeLimitsOf(t, first(d) as Connection, "create", "es-ES", true)).toEqual([
      "2 campos",
      "hasta 20",
    ]);
    d = setCell(d, "s_analista", "notas", "create", "yes", keys);
    expect(first(d)?.create).toEqual({ mode: "yes", limit: 20, fields: keys });
    const code = {
      ...draftWith([]),
      steps: [codeStep("return []", [conn("notas")])],
    } as ReturnType<typeof draftWith>;
    expect(setCell(code, "s_codigo", "notas", "create", "ask").steps[0]?.connections?.[0]).toEqual(
      expect.objectContaining({ create: { mode: "ask" } }),
    );
    // «Como mucho» is changed or taken away in the open row; it is never 0 or over 5.000 (the field's bounds).
    d = setWriteLimits(d, "s_analista", "notas", "create", { limit: 5 });
    expect(first(d)?.create).toEqual({ mode: "yes", limit: 5, fields: keys });
    d = setWriteLimits(d, "s_analista", "notas", "create", { limit: undefined });
    expect(first(d)?.create).toEqual({ mode: "yes", fields: keys });
    // One saved before with none marked lets the model write nothing, and its cell says so.
    const none = conn("notas", { create: { mode: "ask", limit: 20 } });
    expect(writeLimitsOf(t, none, "create", "es-ES", true)).toEqual(["ningún campo", "hasta 20"]);
    expect(writeLimitsOf(t, none, "create", "es-ES")).toEqual(["hasta 20"]);
  });
  it("AU-52 · a box made «Fijo» starts at «no», and another field left blank stays blank (task 249)", () => {
    const keys = ["dia", "hecha"];
    const born = conn("notas", { create: { mode: "ask", limit: 20, fields: keys } });
    let d = draftWith([born]);
    const fill = (field: string, how: "expr" | "fixed", value?: false) => {
      d = setWriteField(d, "s_analista", "notas", "create", keys, field, how, value);
    };
    fill("dia", "expr");
    fill("dia", "fixed");
    expect(first(d)?.create).toMatchObject({ fixed: { dia: null } });
    fill("hecha", "fixed", false);
    expect(first(d)?.create).toEqual({
      mode: "ask",
      limit: 20,
      fields: [],
      fixed: { dia: "", hecha: false },
    });
  });
  it("AU-52 · a cell with every field fixed says how many are, never «0 campos» (task 249)", () => {
    const one = { mode: "ask" as const, limit: 20, fields: [], fixed: { titulo: "x" } };
    const two = { ...one, fixed: { titulo: "x", hecha: false } };
    const says = (create: typeof one, agent = true) =>
      writeLimitsOf(t, conn("notas", { create }), "create", "es-ES", agent);
    expect(says(one)).toEqual(["1 campo fijo", "hasta 20"]);
    expect(says(two)).toEqual(["2 campos fijos", "hasta 20"]);
    expect(says(two, false)).toEqual(["2 campos fijos", "hasta 20"]);
  });
  it("AU-48 · each write action keeps its own limits: «Solo estas filas» for modify and remove, the fields for create and modify, «Como mucho» for the three; a key that is not the action's is not saved, nor an empty one; the cell says them («Preguntar · con filtro · hasta 20»)", () => {
    let d = draftWith([conn("gastos", { update: { mode: "ask", limit: 20 } })]);
    const where = [{ field: "categoria", op: "empty" }] as never;
    d = setWriteLimits(d, "s_analista", "gastos", "update", { where, fields: ["categoria"] });
    expect(first(d)?.update).toEqual({ mode: "ask", limit: 20, where, fields: ["categoria"] });
    expect(writeLimitsOf(t, first(d) as Connection, "update", "es-ES")).toEqual([
      "con filtro",
      "1 campo",
      "hasta 20",
    ]);
    d = setWriteLimits(d, "s_analista", "gastos", "update", { where: [] });
    expect(first(d)?.update).toEqual({ mode: "ask", limit: 20, fields: ["categoria"] });
    // Create has no filter, remove no fields; a cell at «No» is left as it is.
    d = setCell(d, "s_analista", "gastos", "create", "ask");
    d = setWriteLimits(d, "s_analista", "gastos", "create", { where });
    expect(first(d)?.create).toEqual({ mode: "ask", limit: 20, fields: [] });
    d = setCell(d, "s_analista", "gastos", "remove", "ask");
    d = setWriteLimits(d, "s_analista", "gastos", "remove", { fields: ["x"], where });
    expect(first(d)?.remove).toEqual({ mode: "ask", limit: 20, where });
    d = setCell(d, "s_analista", "gastos", "remove", false);
    expect(setWriteLimits(d, "s_analista", "gastos", "remove", { where })).toEqual(d);
    // «Leer» of an «Agente» can be «No»: its limits go with it, and «Sí» reads all again.
    d = setReadLimits(d, "s_analista", "gastos", { limit: 200 });
    d = setRead(d, "s_analista", "gastos", false);
    expect(first(d)?.read).toBe(false);
    d = setRead(d, "s_analista", "gastos", true);
    expect(first(d)?.read).toEqual({});
  });
  it("AU-52 · each field under «Crear» and «Modificar» is «No lo escribe», «Decidido por un modelo» or «Fijo» with its value: `fields` are the AI's and `fixed` the fixed ones, never both; one in neither is not written, as the engine holds it; a field that leaves the AI loses its line", () => {
    const keys = ["titulo", "importe", "categoria"];
    expect(fieldFills({ mode: "ask" }, keys)).toEqual({
      titulo: "none",
      importe: "none",
      categoria: "none",
    });
    let d = draftWith([conn("notas", { create: { mode: "ask", limit: 20, fields: keys } })]);
    const cell = () => first(d)?.create as Exclude<Connection["create"], false>;
    expect(fieldFills(cell(), keys)).toEqual({ titulo: "ai", importe: "ai", categoria: "ai" });
    d = setWriteField(d, "s_analista", "notas", "create", keys, "categoria", "fixed", "Revisar");
    expect(cell()).toEqual({
      mode: "ask",
      limit: 20,
      fields: ["titulo", "importe"],
      fixed: { categoria: "Revisar" },
    });
    d = setWriteField(d, "s_analista", "notas", "create", keys, "importe", "none");
    expect(fieldFills(cell(), keys)).toEqual({
      titulo: "ai",
      importe: "none",
      categoria: "fixed",
    });
    d = setFixedValue(d, "s_analista", "notas", "create", "categoria", "Hecha");
    expect(cell().fixed).toEqual({ categoria: "Hecha" });
    // A value for a field that is not fixed changes nothing.
    expect(setFixedValue(d, "s_analista", "notas", "create", "titulo", "x")).toBe(d);
    // A line goes with its field when the field leaves the AI.
    d = setWriteLimits(d, "s_analista", "notas", "create", {
      lines: { titulo: "Un título corto" },
    });
    d = setWriteField(d, "s_analista", "notas", "create", keys, "titulo", "none");
    expect(cell().lines).toBeUndefined();
    // Back to all the AI's: every one is marked, with no fixed values.
    for (const k of keys) d = setWriteField(d, "s_analista", "notas", "create", keys, k, "ai");
    expect(cell()).toEqual({ mode: "ask", limit: 20, fields: keys });
  });
  it("AU-200 · the chip of an «Agente» says «decidido por un modelo» on what it may write; its sentence says what it reads, what it proposes and what it does, each write's «Como mucho», and «lo que decida la IA»; one that only reads says who decides what it reads", () => {
    const notas = conn("notas", { create: { mode: "ask", limit: 20 } });
    expect(chipWords(t, notas, "es-ES", AGENT_TYPE)).toBe(
      "Lee y crea · pregunta antes · decidido por un modelo",
    );
    expect(chipWords(t, notas, "es-ES")).toBe("Lee y crea · pregunta antes");
    expect(chipWords(t, conn("gastos"), "es-ES", AGENT_TYPE)).toBe("Solo lee");
    expect(chipWords(t, conn("gastos", { read: false }), "es-ES", AGENT_TYPE)).toBe("No");
    expect(connectionsSentence(t, [conn("gastos"), notas], nameOf, AGENT_TYPE, "es-ES")).toBe(
      "Puede leer Gastos y Notas, y proponer filas nuevas en Notas (como mucho 20), lo que decida la IA. No puede modificar ni eliminar nada.",
    );
    // The design's own example: a filter on what it reads, and nothing read of where it writes.
    const year = conn("gastos", { read: { where: [{ field: "fecha" } as never] } });
    const onlyWrites = conn("notas", { read: false, create: { mode: "ask", limit: 20 } });
    expect(
      connectionsSentence(t, [year, conn("autores"), onlyWrites], nameOf, AGENT_TYPE, "es-ES"),
    ).toBe(
      "Puede leer Gastos (con filtro) y Autores, y proponer filas nuevas en Notas (como mucho 20), lo que decida la IA. No puede modificar ni eliminar nada.",
    );
    // What asks is proposed; what it does by its «Sí» is said by its verb; the same phrase on two collections, once.
    const libros = conn("libros", {
      create: { mode: "yes", limit: 20 },
      update: { mode: "yes", limit: 10 },
      remove: { mode: "ask", limit: 20 },
    });
    const notes = conn("notas", { read: false, update: { mode: "ask", limit: 5 } });
    const autores = conn("autores", { read: false, remove: { mode: "ask", limit: 5 } });
    expect(connectionsSentence(t, [libros, notes, autores], nameOf, AGENT_TYPE, "es-ES")).toBe(
      "Puede leer Libros, crear y modificar filas en Libros (como mucho 10 y 20), proponer eliminaciones en Libros (como mucho 20) y Autores (como mucho 5), y proponer cambios en Notas (como mucho 5), lo que decida la IA.",
    );
    expect(connectionsSentence(en, [conn("gastos"), notas], nameOf, AGENT_TYPE, "en")).toBe(
      "It may read Gastos and Notas, and propose new rows in Notas (at most 20), as the AI decides. It cannot update or delete anything.",
    );
    expect(connectionsSentence(t, [conn("gastos")], nameOf, AGENT_TYPE, "es-ES")).toBe(
      "Lee lo que decida la IA en Gastos. No puede crear, modificar ni eliminar nada.",
    );
  });
  it("AU-51 AU-48 · with «Las hace este código» the sentence says its code reads and the AI only writes; the fields with a fixed value are said by their names, once for create and modify", () => {
    const notas = conn("notas", {
      read: false,
      create: { mode: "ask", limit: 20, fields: ["titulo"], fixed: { estado: "nueva" } },
      update: { mode: "ask", fixed: { estado: "vista", fecha: { expr: "{{ $json.dia }}" } } },
    });
    const says = {
      code: true,
      fieldName: (_: string, f: string) => ({ estado: "Estado", fecha: "Fecha" })[f] ?? f,
    };
    const all = [conn("gastos"), conn("autores"), notas];
    expect(connectionsSentence(t, all, nameOf, AGENT_TYPE, "es-ES", says)).toBe(
      "Lee lo que hace su código en Gastos y Autores. Puede proponer filas nuevas y cambios en Notas (como mucho 20), lo que decida la IA. No puede eliminar nada. Valor fijo en Notas: Estado y Fecha.",
    );
    expect(
      connectionsSentence(en, [conn("gastos")], nameOf, AGENT_TYPE, "en", { code: true }),
    ).toBe(
      "It reads what its code asks for in Gastos. It cannot create, update or delete anything.",
    );
    // A «Código» never says it: its sentence is the table's.
    expect(connectionsSentence(t, [conn("gastos")], nameOf, undefined, "es-ES", says)).toBe(
      "Puede leer Gastos. No puede crear, modificar ni eliminar nada.",
    );
  });
  it("AU-52 · «Expresión» is a fixed value the code works out: «Fijo» turned into it keeps what was written, back to «Fijo» leaves it empty, and it never goes with the AI's fields; what an AI's field is for is kept as its line", () => {
    const keys = ["titulo", "importe", "categoria"];
    let d = draftWith([conn("notas", { create: { mode: "ask", limit: 20, fields: keys } })]);
    const cell = () => first(d)?.create as Exclude<Connection["create"], false>;
    const fill = (field: string, how: Parameters<typeof setWriteField>[6], value?: string) => {
      d = setWriteField(d, "s_analista", "notas", "create", keys, field, how, value);
    };
    fill("categoria", "fixed", "Revisar");
    fill("categoria", "expr");
    expect(cell().fixed).toEqual({ categoria: { expr: "Revisar" } });
    expect(cell().fields).toEqual(["titulo", "importe"]);
    expect(fieldFills(cell(), keys).categoria).toBe("expr");
    // Another field changed leaves the expression as it is.
    fill("importe", "none");
    expect(cell().fixed).toEqual({ categoria: { expr: "Revisar" } });
    fill("categoria", "fixed");
    expect(cell().fixed).toEqual({ categoria: null });
    fill("categoria", "ai");
    fill("importe", "ai");
    expect(cell()).toEqual({ mode: "ask", limit: 20, fields: keys });
    const line = (field: string, x: string) => {
      d = setFieldLine(d, "s_analista", "notas", "create", field, x);
    };
    line("titulo", "Un título corto");
    expect(cell()).toEqual({
      mode: "ask",
      limit: 20,
      fields: keys,
      lines: { titulo: "Un título corto" },
    });
    line("titulo", " ");
    expect(cell()).toEqual({ mode: "ask", limit: 20, fields: keys });
    // Only a field the AI decides has one.
    fill("importe", "fixed", "3");
    const before = d;
    line("importe", "x");
    expect(d).toBe(before);
  });
  it("AU-208 · «Permiso» of a «Colección» says his answers as a cell does, from 5 on and in the mode published; «Crear o modificar» says each action's; a proposal's card says one line a step, and which action when a step asks for two in one collection", () => {
    const step = (action: string, permission: string) =>
      ({
        id: "s_guardar",
        name: "Guardar",
        type: "collection",
        params: { collection: "notas", action, permission },
      }) as unknown as Step;
    const count = (action: "create" | "update", decided: number, right: number) => ({
      step: "s_guardar",
      collection: "notas",
      action,
      mode: "ask" as const,
      decided,
      right,
      paused: false,
    });
    const both = [count("create", 20, 18), count("update", 6, 6)];
    expect(permissionWords(t, step("create", "ask"), both)).toEqual(["18 de 20 aceptadas"]);
    expect(permissionWords(t, step("upsert", "ask"), both)).toEqual([
      "Crear: 18 de 20 aceptadas",
      "Modificar: 6 de 6 aceptadas",
    ]);
    expect(permissionWords(t, step("create", "yes"), both)).toEqual([]);
    expect(permissionWords(t, step("create", "ask"), [count("create", 4, 4)])).toEqual([]);
    const line = (action: "create" | "update", step = "s_a") => ({
      ...count(action, 20, 18),
      step,
      stepName: "Analista",
      collectionName: "Notas",
    });
    expect(acceptedWords(t, [line("create")])).toEqual([
      "Has aceptado 18 de las últimas 20 de «Analista» en Notas",
    ]);
    expect(acceptedWords(t, [line("create"), line("update"), line("create", "s_b")])).toEqual([
      "Has aceptado 18 de las últimas 20 de «Analista» en Notas · Crear",
      "Has aceptado 18 de las últimas 20 de «Analista» en Notas · Modificar",
      "Has aceptado 18 de las últimas 20 de «Analista» en Notas",
    ]);
    expect(acceptedWords(t, [{ ...line("create"), decided: 4 }])).toEqual([]);
  });
  it("AU-55 AU-206 · beside «Se ejecuta» an «Agente» says the rows of its last test and the run's limit of calls, red when «Una vez por fila» cannot reach those rows; before any test, only the limit", () => {
    expect(runCost(t, 41, 20, true, "es-ES")).toEqual({
      text: "Llegaron 41 filas en la última prueba · hasta 20 llamadas a modelos por ejecución",
      over: true,
    });
    // Once with all its rows, one unit of work: 41 rows fit.
    expect(runCost(t, 41, 20, false, "es-ES").over).toBe(false);
    expect(runCost(t, 20, 20, true, "es-ES").over).toBe(false);
    expect(runCost(t, 1, 40, true, "es-ES").text).toBe(
      "Llegó 1 fila en la última prueba · hasta 40 llamadas a modelos por ejecución",
    );
    expect(runCost(t, null, 20, true, "es-ES")).toEqual({
      text: "Hasta 20 llamadas a modelos por ejecución",
      over: false,
    });
    expect(runCost(en, 2300, 20, true, "en").text).toBe(
      "2,300 rows came in the last test · up to 20 model calls per run",
    );
  });
  it("AU-57 AU-54 · a reader's «Lo que hizo» is one line with its cost, the model that answered and the texts it cut; the «Agente»'s head says the cut too; with no call, nothing", () => {
    const ai = { calls: 3, models: ["ejemplo/lector"], ms: 2_450, cut: 2, retried: 1 };
    expect(readerDid(t, { ai, ms: 3_000 }, "es-ES")).toBe(
      "3 llamadas al modelo · 1 reintento · ejemplo/lector · 2,5 s · recortó 2 textos",
    );
    expect(
      readerDid(
        t,
        { ai: { calls: 1, models: ["ejemplo/lector"], ms: 800, cut: 0 }, ms: 900 },
        "es-ES",
      ),
    ).toBe("1 llamada al modelo · ejemplo/lector · 0,8 s");
    // One that answered in place of the step's own says which that was and why (task 133).
    const other = {
      calls: 2,
      models: ["lector-a · Barato", "lector-b"],
      ms: 800,
      cut: 0,
      instead: [{ model: "lector-b", of: "lector-a · Barato", why: "no-credit" }],
    };
    expect(readerDid(t, { ai: other, ms: 900 }, "es-ES")).toBe(
      "2 llamadas al modelo · lector-a · Barato, lector-b (en lugar de lector-a · Barato: la cuenta del proveedor no tiene saldo) · 0,8 s",
    );
    // A page's text that was longer is said apart, with how much of it was read (D-165).
    const paged = { calls: 1, models: [], ms: 800, cut: 1, pages: 1 };
    expect(readerDid(t, { ai: paged, ms: 900 }, "es-ES")).toBe(
      "1 llamada al modelo · 0,8 s · leyó solo las primeras 20.000 letras de la página",
    );
    expect(readerDid(en, { ai: { ...paged, cut: 3, pages: 2 }, ms: 900 }, "en")).toBe(
      "1 call to the model · 0.8 s · read only the first 20,000 letters of 2 pages · cut 1 text",
    );
    expect(readerDid(t, { ms: 10 }, "es-ES")).toBeNull();
    expect(readerDid(en, { ai: { calls: 1, models: [], ms: 800, cut: 1 }, ms: 900 }, "en")).toBe(
      "1 call to the model · 0.8 s · cut 1 text",
    );
  });
  it("AU-166 · «Conectar» of an «Agente» never offers a collection no model may read (any level but «visible»), nor Boni's own, nor one already connected", () => {
    const collections = [
      { key: "gastos", name: "Gastos", level: "visible" },
      { key: "documentos", name: "Documentos", level: "private" },
      { key: "salud", name: "Salud", level: "opaque" },
      { key: "claves", name: "Claves", level: "restricted" },
      { key: "registro", name: "Registro", level: "visible", system: true as const },
      { key: "notas", name: "Notas", level: "visible" },
      { name: "Sin clave", level: "visible" },
    ];
    expect(agentConnectable(collections, new Set(["notas"]))).toEqual([
      { key: "gastos", name: "Gastos" },
    ]);
  });
  it("AU-54 · «Lo que hizo» says its cost first («2 rondas · 3 llamadas al modelo · el modelo · 3,6 s»), then each unit's lines from the engine's record: reads with their filter and limit, writes said together, a test's «Propondría…» or «Crearía…» by the cell, refusals by their key, and «y 12 más»", () => {
    const step = agentStep([
      conn("gastos"),
      conn("notas", { create: { mode: "ask", limit: 20 }, remove: { mode: "yes", limit: 20 } }),
    ]);
    const lines: AgentLine[] = [
      { op: "find", collection: "gastos", rows: 41, where: [{ field: "importe" }], limit: 200 },
      { op: "count", collection: "gastos", rows: 1 },
      { op: "create", collection: "notas", state: "tested" },
      { op: "create", collection: "notas", state: "tested" },
      { op: "remove", collection: "notas", state: "tested" },
      { op: "refused", tool: "update", collection: "notas", why: "action-off" },
      { op: "refused", tool: "create", collection: "notas", why: "bad-value" },
      { op: "refused", tool: "remove", collection: "notas", why: "over-limit" },
      { op: "refused", tool: "inventada", why: "<b>nuevo</b>" },
      { op: "hidden", field: "Asunto", from: "rows", integrity: "outside" },
    ];
    const did = didLines(
      t,
      {
        ms: 9000,
        agent: { units: [{ rounds: 2, lines, more: 12, seen: [{ at: "r", saw: 50, of: 128 }] }] },
        ai: { calls: 3, models: ["modelo-ejemplo"], ms: 3600, cut: 0 },
      },
      step,
      "es-ES",
      nameOf,
    );
    expect(did?.head).toBe("2 rondas · 3 llamadas al modelo · modelo-ejemplo · 3,6 s");
    expect(did?.units).toEqual([
      {
        title: null,
        lines: [
          "Buscó 41 filas en Gastos · con filtro · hasta 200",
          "Contó 1 fila en Gastos",
          "Propondría 2 filas nuevas en Notas",
          "Eliminaría 1 fila en Notas",
          "Quiso modificar en Notas · su conexión no lo deja",
          "Quiso crear en Notas · con un valor que el campo no admite",
          "Quiso eliminar en Notas · pasaba de su «como mucho»",
          "Quiso usar «inventada» · no se pudo",
          "No leyó «Asunto» · viene de fuera",
          "Vio 50 de 128 filas",
          "y 12 más",
        ],
      },
    ]);
    // A run: what it saved and what waits, one unit per row with its title; no record, nothing to say.
    const run = didLines(
      t,
      {
        ms: 800,
        agent: {
          units: [0, 1].map((row) => ({
            row,
            rounds: 1,
            more: 0,
            seen: [],
            lines: [
              { op: "create", collection: "notas", state: row ? "applied" : "asked" } as AgentLine,
            ],
          })),
        },
      },
      step,
      "es-ES",
      nameOf,
    );
    expect(run?.head).toBe("2 rondas · 0,8 s");
    expect(run?.units).toEqual([
      { title: "Fila 1", lines: ["Propuso 1 fila nueva en Notas · pendiente"] },
      { title: "Fila 2", lines: ["Creó 1 fila en Notas"] },
    ]);
    expect(run?.more).toBe(0);
    expect(didLines(t, { ms: 10 }, step, "es-ES", nameOf)).toBeNull();
  });
  it("AU-208 · a cell says its count from 5 decisions on, «Sí · en pausa» while paused, and nothing when the draft's mode is not the published one", () => {
    const ask = { mode: "ask" as const, decided: 20, right: 18, paused: false };
    expect(learnedWords(t, "ask", ask)).toEqual(["18 de 20 aceptadas"]);
    expect(learnedWords(t, "ask", { ...ask, decided: 4, right: 4 })).toEqual([]);
    const yes = { mode: "yes" as const, decided: 12, right: 12, paused: false };
    expect(learnedWords(t, "yes", yes)).toEqual(["12 de 12 sin deshacer"]);
    expect(learnedWords(t, "yes", { ...yes, decided: 3, right: 0, paused: true })).toEqual([
      "Sí · en pausa",
    ]);
    // Another mode in the draft is another count; no count, nothing.
    expect(learnedWords(t, "yes", ask)).toEqual([]);
    expect(learnedWords(t, false, yes)).toEqual([]);
    expect(learnedWords(t, "ask", undefined)).toEqual([]);
  });
  it(
    "AU-209 · AU-210 · a pause or a suggestion from the wire: only its known fields, the names as plain text, and `mayDecide` only when true",
    TIMED,
    () => {
      const wire = {
        kind: "suggested",
        automation: "a_1",
        step: "s_1",
        collection: "notas",
        action: "create",
        name: "<b>Copiar</b>",
        stepName: "Crear",
        collectionName: "Notas",
        why: null,
        decided: 20,
        right: 19,
        at: 5,
        print: "p",
        yes: true,
      };
      const [card] = learningCardOf(wire);
      expect(card).toEqual({
        kind: "suggested",
        automation: "a_1",
        step: "s_1",
        collection: "notas",
        action: "create",
        name: "<b>Copiar</b>",
        stepName: "Crear",
        collectionName: "Notas",
        why: null,
        decided: 20,
        right: 19,
        at: 5,
        mayDecide: false,
      });
      expect(learningCardOf({ ...wire, mayDecide: "true" })[0]?.mayDecide).toBe(false);
      expect(learningCardOf({ ...wire, mayDecide: true })[0]?.mayDecide).toBe(true);
      expect(learningCardOf({ ...wire, kind: "yes" })).toEqual([]);
      expect(learningCardOf({ ...wire, action: "read" })).toEqual([]);
      // A-15: what the Bandeja reads every time it looks, 200 cards (the most the app takes), and the words of 500
      // cells' counts, within a frame.
      const many = Array.from({ length: 200 }, (_, i) => ({
        ...wire,
        automation: `a_${i}`,
        mayDecide: true,
      }));
      learnedWords(t, "ask", { mode: "ask", decided: 20, right: 0, paused: false });
      const t0 = cpu();
      const cards = many.flatMap(learningCardOf);
      const said = Array.from({ length: 500 }, (_, i) =>
        learnedWords(t, "ask", { mode: "ask", decided: 20 + i, right: i, paused: false }),
      );
      under(cpu() - t0, 16, "cpu", "200 cards of the Bandeja and 500 cells' counts");
      expect(cards).toHaveLength(200);
      expect(said[0]).toEqual(["0 de 20 aceptadas"]);
    },
  );
  it("AU-54 · «Lo que hizo» in a run's record: the run's step brings the engine's `agent` and `ai`, painted as a test's, and the calls «Reintentar si el modelo falla» asked again are said beside the calls", () => {
    const step = agentStep([conn("notas", { create: { mode: "yes", limit: 20 } })]);
    const kept = testOfRun(
      {
        state: "done",
        in: { main: 1 },
        out: { main: 1 },
        ms: 4100,
        retries: 0,
        failed: 0,
        asked: 0,
        ai: { calls: 3, models: ["modelo-ejemplo"], ms: 3600, cut: 0, retried: 1 },
        agent: {
          units: [
            {
              rounds: 2,
              more: 0,
              seen: [],
              lines: [{ op: "create", collection: "notas", state: "applied" } as AgentLine],
            },
          ],
        },
      },
      1_000,
    );
    const did = didLines(t, kept, step, "es-ES", nameOf);
    expect(did?.head).toBe(
      "2 rondas · 3 llamadas al modelo · 1 reintento · modelo-ejemplo · 3,6 s",
    );
    expect(did?.units).toEqual([{ title: null, lines: ["Creó 1 fila en Notas"] }]);
    const twice = didLines(
      t,
      { ...kept, ai: { calls: 3, models: [], ms: 3600, cut: 0, retried: 2 } },
      step,
      "es-ES",
      nameOf,
    );
    expect(twice?.head).toBe("2 rondas · 3 llamadas al modelo · 2 reintentos · 3,6 s");
  });
  it("AU-54 · AU-198 · a read its connection does not allow says so; with «Las hace este código», that it does not read on its own", () => {
    const step = agentStep([conn("notas", { read: false })]);
    const lines = [{ op: "refused", tool: "find", collection: "notas", why: "read-off" }];
    const said = (s: Step) =>
      didLines(
        t,
        { ms: 1, agent: { units: [{ rounds: 1, lines, seen: [] }] } } as never,
        s,
        "es-ES",
        nameOf,
      )?.units[0]?.lines;
    expect(said(step)).toEqual(["Quiso buscar en Notas · su conexión no lo deja"]);
    expect(said({ ...step, params: { ...step.params, reads: "code" } })).toEqual([
      "Quiso buscar en Notas · no lee por su cuenta",
    ]);
  });
  it(
    "AU-54 · A-15 · «Una vez por fila» over 5.000 rows, each unit with its 50 lines: «Lo que hizo» words the first 20 units and counts the rest, within a frame",
    TIMED,
    () => {
      const step = agentStep([conn("notas", { create: { mode: "ask", limit: 20 } })]);
      const units = Array.from({ length: 5000 }, (_, row) => ({
        row,
        rounds: 2,
        more: 3,
        seen: [],
        lines: Array.from(
          { length: 50 },
          (_, k): AgentLine =>
            k % 2
              ? { op: "find", collection: "notas", rows: k }
              : { op: "create", collection: "notas", state: "tested" },
        ),
      }));
      // The first number formatted in a locale loads its data (about 13 ms, once per process);
      // the app has done that long before the editor opens, so it is done here before timing.
      didLines(t, { ms: 1, agent: { units: units.slice(0, 1) } }, step, "es-ES", nameOf);
      const t0 = cpu();
      const did = didLines(t, { ms: 1, agent: { units } }, step, "es-ES", nameOf);
      const ms = cpu() - t0;
      expect(did?.units).toHaveLength(DID_UNITS);
      expect(did?.more).toBe(5000 - DID_UNITS);
      expect(did?.head).toBe("10.000 rondas · 0,0 s");
      expect(did?.units[19]?.title).toBe("Fila 20");
      expect(did?.units[0]?.lines).toHaveLength(51);
      // Measured here (2026-11-18): 3 to 4 ms.
      under(ms, 16, "cpu", "wording «Lo que hizo» of 5,000 units");
    },
  );
});
