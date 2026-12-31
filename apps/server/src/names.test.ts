/**
 * The same name said to every tool that takes one (packages/entities `names.ts`, D-103): the planner's tools, the MCP and
 * what Boni writes by itself, over one store. Each case goes to all of them, so none understands it in a way of its own.
 * Invented data.
 */
import {
  codeLabel,
  coreTools,
  leaf,
  list,
  makeCaps,
  plain,
  readStore,
  rec,
  type Val,
} from "@boni/agent";
import { MAX_OPTIONS } from "@boni/entities";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storeCollections } from "./automations/collections.ts";
import { createByName } from "./byName.ts";
import { mcpAnswer } from "./mcp.ts";
import { valueFor } from "./pageActions.ts";
import { seed } from "./seed.test-util.ts";

let store: UserStore;
let ids: Map<string, string>;
const code = codeLabel("prueba");
const tools = coreTools();

beforeEach(() => {
  store = openUserStore(":memory:");
  ids = seed(
    store,
    [
      {
        key: "libro",
        name: "Libros leídos",
        folder: "libros/",
        fields: {
          Estado: { type: "select", options: ["En curso", "Leído", "Año", "Te"] },
          Temas: { type: "multiselect", options: ["Viajes", "Ciencia ficción"] },
          Autoría: { type: "relation", to: "autor" },
          "Fecha de fin": "date",
        },
      },
      // Inside the other: her list is the mother's.
      { key: "comic", name: "Cómics", folder: "libros/comics/", parent: "libro" },
      { key: "autor", name: "Autores", folder: "autores/" },
    ],
    {
      "autores/a.md": "# Ana Pérez\n",
      "autores/b.md": "# Luis\n",
      "autores/c.md": "# luis\n",
      "libros/uno.md": "---\nEstado: Leído\n---\n# Uno\n",
    },
  );
  // Two that only an accent tells apart, as a list from before the rule may have.
  const estado = field("Estado");
  const te = { id: "o_te_2", name: "Té", label: estado.label };
  store.applySchema(
    { op: "set_options", type: LIBRO, field: estado.id, options: [...(estado.options ?? []), te] },
    { actor: "user" },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  store.close();
});

const LIBRO = "t_libro";
const field = (name: string, type = LIBRO) => {
  const f = store.schema().types[type]?.fields.find((x) => x.name === name);
  if (!f) throw new Error(`no field ${name}`);
  return f;
};
const options = (name: string) => (field(name).options ?? []).map((o) => o.name);
const author = (path: string) => ids.get(`autores/${path}.md`) as string;

/** A call to the MCP: what it answers, or the words of its refusal. */
async function mcp(name: string, args: Record<string, unknown>) {
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
  const a = (await mcpAnswer(store, "asistente-ejemplo", call)) as {
    result: { content: { text: string }[]; isError: boolean };
  };
  const text = a.result.content[0]?.text ?? "";
  return a.result.isError ? { refused: text } : { said: JSON.parse(text) };
}

const val = (v: unknown): Val =>
  Array.isArray(v) ? list(v.map(val), code) : leaf(v as string, code);
let runs = 0;
/** A call of the planner's: what it answers, or the code of its refusal. */
async function planner(name: string, args: Record<string, unknown>) {
  const tool = tools.get(name);
  if (!tool) throw new Error(name);
  const c = makeCaps({
    store,
    run: `r_${++runs}`,
    now: () => Date.UTC(2026, 9, 20, 10),
    zone: "Europe/Madrid",
  });
  const given = Object.fromEntries(
    Object.entries(args).map(([k, v]) => [
      k,
      v && typeof v === "object" && !Array.isArray(v)
        ? rec(Object.fromEntries(Object.entries(v).map(([p, x]) => [p, val(x)])), code)
        : val(v),
    ]),
  );
  const caps = tool.effect === "read" ? c.read : tool.effect === "schema" ? c.schema : c.write;
  try {
    return { said: plain((await tool.run(caps as never, given, code)) as Val) };
  } catch (e) {
    return { refused: (e as Error).message };
  }
}

type Said = { said?: unknown; refused?: string };
/** A new book with these properties, as each of them makes it: what its values are, or the words of the refusal. */
const WRITERS: Record<string, (props: Record<string, unknown>) => Promise<Said>> = {
  mcp: (p) => mcp("create", { collection: "Libros leídos", title: "Prueba", properties: p }),
  planner: (p) => planner("entities.create", { type: "libro", values: { title: "Prueba", ...p } }),
  boni: async (p) => ({
    said: createByName(store, LIBRO, { title: "Prueba", values: p as never }, "portatil-ejemplo"),
  }),
};
const books = () => store.entities(LIBRO).length;
/** The values of the book made last. */
const newest = () =>
  store
    .entities(LIBRO)
    .filter((e) => e.values.f_title === "Prueba")
    .at(-1)?.values ?? {};

describe("the same name, to every tool (D-103)", () => {
  it.each(Object.keys(WRITERS))(
    "D-103 · %s takes an option, a list, a relation and a property however a person would write them, and makes none beside it",
    async (who) => {
      const write = WRITERS[who] as (typeof WRITERS)[string];
      const before = { Estado: options("Estado"), Temas: options("Temas") };
      const cases: [string, unknown, string, unknown][] = [
        ["Estado", "En curso", "En curso", undefined],
        ["Estado", " en  CURSO ", "En curso", undefined],
        ["Estado", "en_curso", "En curso", undefined],
        ["Estado", "leido", "Leído", undefined],
        ["estado", "Leído", "Leído", undefined],
        ["ESTADO", "Té", "Té", undefined],
        ["Estado", "Te", "Te", undefined],
      ];
      for (const [prop, said, means] of cases) {
        expect((await write({ [prop]: said })).refused, `${prop}: ${said}`).toBeUndefined();
        const o = field("Estado").options?.find((x) => x.id === newest()[field("Estado").id]);
        expect(o?.name, `${prop}: ${said}`).toBe(means);
        store.remove(store.entities(LIBRO).find((e) => e.values.f_title === "Prueba")?.id ?? "", {
          actor: "user",
        });
      }
      const all = await write({
        temas: ["viajes", "ciencia_ficcion"],
        Autoria: "ana pérez",
        "fecha de FIN": "2026-10-20",
      });
      expect(all.refused).toBeUndefined();
      expect(newest()).toMatchObject({
        [field("Temas").id]: field("Temas")
          .options?.map((o) => o.id)
          .sort(),
        [field("Autoría").id]: author("a"),
        [field("Fecha de fin").id]: "2026-10-20",
      });
      expect({ Estado: options("Estado"), Temas: options("Temas") }).toEqual(before);
      expect(store.schema().types[LIBRO]?.fields).toHaveLength(5);
    },
  );

  it.each(["mcp", "planner"])(
    "D-103 · %s never guesses among several: an option, a record or a day that is none is refused, and nothing is left behind",
    async (who) => {
      const write = WRITERS[who] as (typeof WRITERS)[string];
      const before = store.schema();
      const had = books();
      for (const props of [
        { Estado: "TE" },
        { Autoría: "Luis" },
        { Autoría: "Ana Perez" },
        { Autoría: "Nadie" },
        { "Fecha de fin": "2026-02-30" },
        { "No existe": "x" },
      ])
        expect((await write(props)).refused, JSON.stringify(props)).toBeTruthy();
      expect(books()).toBe(had);
      expect(store.schema()).toEqual(before);
    },
  );

  it("D-103 · the MCP says which ones an ambiguous word may be, by their ids", async () => {
    const te = field("Estado").options?.filter((o) => /^t[eé]$/i.test(o.name)) ?? [];
    const option = await WRITERS.mcp?.({ Estado: "TE" });
    for (const o of te) expect(option?.refused).toContain(`"${o.name}", id ${o.id}`);
    const luis = await WRITERS.mcp?.({ Autoría: "Luis" });
    expect(luis?.refused).toContain("2 notes have the title");
    for (const p of ["b", "c"]) expect(luis?.refused).toContain(author(p));
    // By that id it is taken.
    expect((await WRITERS.mcp?.({ Autoría: author("c"), Estado: te[1]?.id }))?.refused).toBe(
      undefined,
    );
    expect(newest()).toMatchObject({ [field("Autoría").id]: author("c") });
    // The same property given twice, each time written its way, is not one or the other.
    const twice = await WRITERS.mcp?.({ Estado: "Leído", estado: "En curso" });
    expect(twice?.refused).toContain("given twice");
  });

  it("D-103 · a new option goes in the collection its list comes from, and stays only if the rest of the write does", async () => {
    const bad = await mcp("create", {
      collection: "comics",
      title: "Prueba",
      properties: { Estado: "Pausado", "Fecha de fin": "2026-04-31" },
    });
    expect(bad.refused).toBeTruthy();
    expect(options("Estado")).not.toContain("Pausado");
    const good = await mcp("create", {
      collection: "comics",
      title: "Prueba",
      properties: { Estado: "Pausado" },
    });
    expect(good.refused).toBeUndefined();
    expect(options("Estado").at(-1)).toBe("Pausado");
    expect(field("Estado", "t_comic").options?.at(-1)?.name).toBe("Pausado");
    // Said again another way, it is that one.
    expect((await WRITERS.boni?.({ Estado: "PAUSADO" }))?.said).toBeTruthy();
    expect(options("Estado").filter((o) => /pausado/i.test(o))).toEqual(["Pausado"]);
  });

  it("D-103 · a collection is found the same way to read it, and a query's filter goes by the same names", async () => {
    for (const said of ["Libros leídos", "libros LEIDOS", "libros_leidos", "libro", LIBRO]) {
      const a = await mcp("query", {
        collection: said,
        filter: [{ property: "estado", op: "is", value: "leido" }],
      });
      expect(a.refused, said).toBeUndefined();
      expect(JSON.stringify(a.said), said).toContain("Uno");
      const b = await planner("entities.query", { type: said, field: "Estado", equals: "leido" });
      expect(b.refused, said).toBeUndefined();
      expect(b.said, said).toHaveLength(1);
    }
    expect((await mcp("query", { collection: "Libro leído" })).refused).toContain("no collection");
    expect((await planner("entities.query", { type: "Libro leído" })).refused).toBe("unknown-type");
  });

  it("DT-22 · a collection hidden from the models is not told by its key: the new one is made beside it, whole", async () => {
    store.setAiAccess("t_autor", "restricted", "t");
    const made = await planner("schema.create_type", { name: "Autor", about: "Prueba" });
    expect([made.refused, made.said]).toEqual([undefined, expect.stringMatching(/^autor-\w{4}$/)]);
    for (const type of [made.said, "Autor"]) {
      const column = { type, key: `c${runs}`, name: `Columna ${runs}`, kind: "text" };
      expect((await planner("schema.add_field", column)).refused).toBeUndefined();
    }
    expect(store.schema().types.t_autor?.fields).toHaveLength(1);
  });

  it("D-103 · a new collection or column with a name that is there, written another way, is refused by every tool that makes one", async () => {
    const before = Object.keys(store.schema().types);
    for (const name of ["Libros leídos", "LIBROS LEIDOS", " libros  leídos "]) {
      const made = await mcp("create_collection", { name, description: "Una prueba" });
      expect(made.refused, name).toContain("already");
      const planned = await planner("schema.create_type", { name, about: "Una prueba" });
      expect(planned.refused, name).toBe("type-exists");
    }
    const twice = await mcp("create_collection", {
      name: "Discos",
      description: "Una prueba",
      properties: [{ name: "Año" }, { name: "Género" }, { name: "genero" }],
    });
    expect(twice.refused).toContain("two properties");
    // Hers and her mother's count as one list.
    const inherited = await mcp("create_collection", {
      name: "Novelas",
      description: "Una prueba",
      inside: "libros leidos",
      properties: [{ name: "ESTADO" }],
    });
    expect(inherited.refused).toContain("two properties");
    const column = { type: "libro", key: "otro", name: "autoria", kind: "text" };
    expect((await planner("schema.add_field", column)).refused).toBe("field-exists");
    expect(Object.keys(store.schema().types)).toEqual(before);
  });

  it("D-103 · a name that starts with a number, or has no letter of the alphabet, is a name too", async () => {
    const made = await mcp("create_collection", {
      name: "2026",
      description: "Una prueba",
      properties: [{ name: "1.ª lectura" }, { name: "¿?" }],
    });
    expect(made.refused).toBeUndefined();
    expect(
      (await mcp("create_collection", { name: "日記", description: "Una prueba" })).refused,
    ).toBe(undefined);
    expect((await mcp("query", { collection: "2026" })).refused).toBeUndefined();
    expect((await mcp("query", { collection: "日記" })).refused).toBeUndefined();
  });
});

describe("what is judged, found and told goes by the same names (D-103)", () => {
  const LECTOR = "mcp:asistente-ejemplo";

  it("D-103 · what an assistant may not change is refused to it whatever it calls the collection", async () => {
    store.access.setGrant(LECTOR, LIBRO, "read", "user:portatil-ejemplo");
    const view = { layout: "table" };
    const told = new Set<string>();
    for (const type of ["libro", "Libros leídos", "libros LEIDOS", "libros_leidos", LIBRO]) {
      const a = await mcp("collection_view", { type, name: "Mía", view });
      expect(a.refused, type).toBeTruthy();
      told.add(a.refused as string);
    }
    // The same words, and none of them «there is no such collection».
    expect([...told]).toHaveLength(1);
    expect([...told][0]).not.toContain("unknown-type");
  });

  it("D-103 · a filter finds what its word means: the option of that very name, a note by its id; and one that may be several is asked", async () => {
    for (const [title, Estado, path] of [
      ["Con te", "Te", "b"],
      ["Con té", "Té", "c"],
    ] as const)
      createByName(
        store,
        LIBRO,
        { title, values: { Estado, Autoría: author(path) } },
        "portatil-ejemplo",
      );
    const find = async (property: string, value: string, op = "is") => {
      const a = await mcp("query", { collection: "libro", filter: [{ property, op, value }] });
      return a.refused ?? (a.said as { title: string }[]).map((x) => x.title).sort();
    };
    expect(await find("Estado", "Te")).toEqual(["Con te"]);
    expect(await find("Estado", "Té")).toEqual(["Con té"]);
    expect(await find("Estado", "Té", "is_not")).toEqual(["Con te", "Uno"]);
    expect(await find("Estado", "TE")).toContain("may be 2 of them");
    // A part of the name still finds every one that has it.
    expect(await find("Estado", "te", "contains")).toEqual(["Con te", "Con té"]);
    // Of the name alone, never of the id it is kept by.
    expect(await find("Estado", "o_", "contains")).toEqual([]);
    expect(await find("Autoría", "lui", "contains")).toEqual(["Con te", "Con té"]);
    expect(await find("Autoría", author("c"))).toEqual(["Con té"]);
    expect(await find("Autoría", "Luis")).toContain("may be 2 of them");
    expect(await find("Autoría", "Nadie")).toEqual([]);
  });

  it("D-103 · an option called a number is found by that number", async () => {
    const f = field("Estado");
    const five = { id: "o_5", name: "5", label: f.label };
    store.applySchema(
      { op: "set_options", type: LIBRO, field: f.id, options: [...(f.options ?? []), five] },
      { actor: "user" },
    );
    createByName(store, LIBRO, { title: "Cinco", values: { Estado: "5" } }, "portatil-ejemplo");
    for (const value of [5, "5"]) {
      const filter = [{ property: "Estado", op: "is", value }];
      const a = await mcp("query", { collection: "libro", filter });
      expect((a.said as { title: string }[]).map((x) => x.title)).toEqual(["Cinco"]);
    }
  });

  it("D-103 · D-100 · a proposal is told to an assistant by what it would write, however it says it: not one of a hidden filter, by a record's title or an option's name, nor one of another collection that has that name now", async () => {
    const propose = (type: string, values: Record<string, string>) =>
      store.journal.addProposal({
        id: `p_${Object.values(values).join("_")}`,
        run: "r_ejemplo",
        tool: "entities.create",
        args: {
          values: {
            type: leaf(type, code),
            values: rec(
              Object.fromEntries(Object.entries(values).map(([k, x]) => [k, val(x)])),
              code,
            ),
          },
        } as never,
        view: { rows: [{ arg: "type", value: type }] } as never,
        sources: [],
        created: 1,
      });
    const told = async () => {
      const a = await mcp("inbox", {});
      return ["leido", "ana pérez", "En curso"].filter((x) =>
        JSON.stringify(a.said).includes(`p_${x}`),
      );
    };
    propose("libro", { estado: "leido" });
    propose("libro", { autoria: "ana pérez" });
    propose("libro", { estado: "En curso" });
    expect(await told()).toHaveLength(3);
    const hide = (name: string, value: string) =>
      store.access.setPart(
        {
          actor: LECTOR,
          type: LIBRO,
          filter: [{ field: field(name).id, op: name === "Autoría" ? "contains" : "is", value }],
          level: "none",
        },
        "user:portatil-ejemplo",
      );
    hide("Estado", field("Estado").options?.find((o) => o.name === "Leído")?.id as string);
    expect(await told()).toEqual(["ana pérez", "En curso"]);
    hide("Autoría", author("a"));
    expect(await told()).toEqual(["En curso"]);
    // Another collection takes for its name the key of this one: the proposal is still of this one.
    store.access.setPart(
      { actor: LECTOR, type: LIBRO, field: field("Estado").id, level: "none" },
      "user:portatil-ejemplo",
    );
    const label = field("Estado").label;
    store.applySchema(
      { op: "rename_type", type: "t_autor", key: "autor", name: "libro", label },
      { actor: "user" },
    );
    expect(await told()).toEqual([]);
  });

  it("D-103 · an automation's condition and a page's control take the same words", async () => {
    createByName(
      store,
      LIBRO,
      { title: "Con té", values: { Estado: "Té", Autoría: "Ana Pérez" } },
      "portatil-ejemplo",
    );
    const cols = storeCollections(store, {
      actor: "user",
      device: null,
      zone: "Europe/Madrid",
      own: code,
    });
    const find = async (name: string, value: string) => {
      const where = [{ field: field(name).key, op: "is" as const, value }];
      const q = { collection: "libro", where, sort: [], limit: 10, related: false };
      return (await cols.find(q)).map((r) => r.json[field("Título").key]);
    };
    const control = (name: string, value: string) => {
      const c = { id: "c", type: "control", name, kind: "option", collection: LIBRO };
      try {
        return valueFor(readStore(store), { ...c, field: field(name).id } as never, value);
      } catch (e) {
        return (e as Error).message;
      }
    };
    const id = (name: string) => field("Estado").options?.find((o) => o.name === name)?.id;
    expect(await find("Estado", "leido")).toEqual(["Uno"]);
    expect(control("Estado", "leido")).toBe(id("Leído"));
    expect(await find("Estado", "Té")).toEqual(["Con té"]);
    expect(control("Estado", "Té")).toBe(id("Té"));
    expect(await find("Estado", "TE")).toEqual([]);
    expect(control("Estado", "TE")).toBe("ambiguous-value");
    expect(await find("Autoría", " ana pérez")).toEqual(["Con té"]);
    expect(control("Autoría", " ana pérez")).toBe(author("a"));
    expect(control("Autoría", "Luis")).toBe("ambiguous-value");
    expect(control("Autoría", "Ana Perez")).toBe("no-such-value");
  });

  it("D-103 · what Boni writes for its owner is not lost: a doubtful option is one of its own, also past what a list takes from an assistant, and a doubtful record the first", async () => {
    const f = field("Temas");
    const many = Array.from({ length: MAX_OPTIONS }, (_, i) => ({
      id: `o_n${i}`,
      name: `Tema ${i}`,
      label: f.label,
    }));
    store.applySchema(
      { op: "set_options", type: LIBRO, field: f.id, options: many },
      { actor: "user" },
    );
    expect((await WRITERS.mcp?.({ Temas: ["Uno más"] }))?.refused).toContain("no more fit");
    await WRITERS.boni?.({ Temas: ["Uno más"], Estado: "TE", Autoría: "Luis" });
    expect(options("Temas")).toHaveLength(MAX_OPTIONS + 1);
    expect(options("Estado").slice(-1)).toEqual(["TE"]);
    expect([author("b"), author("c")]).toContain(newest()[field("Autoría").id]);
  });

  it("a property that is no object is the call's fault, not the server's (task 294)", async () => {
    const a = await mcp("create_collection", {
      name: "Discos",
      description: "Una prueba",
      properties: [null],
    });
    expect(a.refused).toContain("properties: each is");
  });
});

it("a failure of the server's is said as that by the MCP, never as something wrong with what was asked (task 294)", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(store, "create").mockImplementation(() => {
    // As node:sqlite says it.
    throw Object.assign(new Error("disk I/O error"), { code: "ERR_SQLITE_ERROR", errcode: 10 });
  });
  const a = await WRITERS.mcp?.({ Estado: "Leído" });
  expect(a?.refused).toContain("Boni's server failed");
  // What failed inside is the log's, not the assistant's.
  expect(a?.refused).not.toContain("disk I/O");
  expect(log).toHaveBeenCalled();
});
