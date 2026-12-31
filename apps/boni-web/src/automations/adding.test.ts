// What the panel «Añadir un paso» lists (docs/automatizaciones.md AU-69).
import {
  AI_CATEGORY,
  CATALOGUE,
  CATEGORIES,
  isTrigger,
  PAGE_CATEGORY,
  PEOPLE_CATEGORY,
  specOf,
} from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import {
  missingTypes,
  PANEL_CATEGORIES,
  type PanelEntry,
  panelList,
  searchPanel,
} from "./adding.ts";
import { entryNames } from "./words.ts";

const t = translator("es");
const say = (e: PanelEntry) => entryNames(t, e);

describe("the panel «Añadir un paso»", () => {
  it("AU-69 · every category of the catalogue is a category of the panel or the triggers', and the catalogue has a step of each", () => {
    // «Usar IA» has the «Agente» (AU-50) and the four that read a text (AU-57), and «Preguntar o avisar» the three that talk to the owner (AU-125, AU-201,
    // AU-202), beside the catalogue as «Código» is; and «Actuar en una página» «Mostrar en un bloque» (AU-134).
    expect([...PANEL_CATEGORIES, "trigger"].sort()).toEqual(
      [...CATEGORIES, AI_CATEGORY, PEOPLE_CATEGORY, PAGE_CATEGORY].sort(),
    );
    for (const category of CATEGORIES)
      expect(
        CATALOGUE.some((t) => t.category === category),
        category,
      ).toBe(true);
  });
  it("AU-69 · an empty canvas lists the triggers alone; then the panel lists the categories in their order and «Añadir otro disparador» last; every step type of the catalogue is in exactly one category, «Colección» is an entry per action and every other type one entry", () => {
    // «Falla una automatización» is beside the catalogue (AU-118).
    const triggers = [
      ...CATALOGUE.filter((s) => s.category === "trigger").map((s) => ({ type: s.type })),
      { type: "change" },
      { type: "upload" },
      { type: "situation" },
      { type: "failure" },
      { type: "boni.mail" },
    ];
    expect(panelList("empty")).toMatchObject({ kind: "triggers", entries: triggers });
    expect(panelList("triggers")).toEqual({ kind: "triggers", entries: triggers, templates: [] });
    const list = panelList("steps");
    if (list.kind !== "steps") throw new Error("steps");
    expect(list.sections.map((s) => s.category)).toEqual([...PANEL_CATEGORIES]);
    expect(list.anotherTrigger).toBe(true);
    const entries = list.sections.flatMap((s) => s.entries);
    // Every type that is not a trigger, in exactly one category; «Colección» once per action.
    for (const spec of CATALOGUE.filter((s) => s.category !== "trigger")) {
      const of = entries.filter((e) => e.type === spec.type);
      if (spec.type === "collection")
        expect(of).toEqual(spec.actions.map((a) => ({ type: spec.type, action: a.key })));
      else expect(of).toEqual([{ type: spec.type }]);
      expect(list.sections.filter((s) => s.entries.some((e) => e.type === spec.type))).toHaveLength(
        1,
      );
    }
    expect(entries.every((e) => !isTrigger({ id: "x", name: "x", type: e.type, params: {} }))).toBe(
      true,
    );
  });
  it("AU-134 · with a server from before pages «Actuar en una página» is neither listed nor found, and with one that does not know a page's controls, the steps that work with them", () => {
    const list = panelList("steps", missingTypes(null));
    if (list.kind !== "steps") throw new Error("steps");
    expect(list.sections.map((s) => s.category)).toEqual(
      PANEL_CATEGORIES.filter((c) => c !== PAGE_CATEGORY),
    );
    expect(searchPanel("bloque", "steps", say)).toEqual([{ type: "pageShow" }]);
    expect(searchPanel("bloque", "steps", say, missingTypes(null))).toEqual([]);
    const links = {
      startable: [],
      buttons: {},
      events: false,
      knows: [],
      feeds: {},
      situations: null,
      callable: [],
    };
    expect(searchPanel("bloque", "steps", say, missingTypes(links))).toEqual([
      { type: "pageShow" },
    ]);
    expect(searchPanel("valor", "steps", say, missingTypes(links))).toEqual([]);
    expect(searchPanel("valor", "steps", say, missingTypes({ ...links, events: true }))).toEqual([
      { type: "pageRead" },
      { type: "pageSet" },
    ]);
    // «Abrir página» came later still.
    expect(searchPanel("abrir", "steps", say, missingTypes({ ...links, events: true }))).toEqual(
      [],
    );
    expect(searchPanel("abrir", "steps", say, missingTypes({ ...links, knows: ["open"] }))).toEqual(
      [{ type: "pageOpen" }],
    );
  });
  it("IN-01 · with a server that does not know «Consultar una web» the step is neither listed nor found", () => {
    const links = {
      startable: [],
      buttons: {},
      events: true,
      feeds: {},
      situations: null,
      callable: [],
    };
    const found = (knows: string[]) =>
      searchPanel("web", "steps", say, missingTypes({ ...links, knows }));
    expect(found(["open", "changes"])).toEqual([]);
    expect(found(["open", "changes", "web"])).toEqual([{ type: "web" }]);
    expect(searchPanel("web", "steps", say, missingTypes(null))).toEqual([]);
  });
  it("D-157 · AU-220 · «Llega un correo» and «Preparar respuesta» are listed and found only with a mailbox", () => {
    const links = {
      startable: [],
      buttons: {},
      events: true,
      feeds: {},
      situations: null,
      callable: [],
    };
    const without = (knows: string[]) => missingTypes({ ...links, knows });
    expect(searchPanel("correo", "triggers", say, without([]))).toEqual([]);
    expect(searchPanel("correo", "triggers", say, without(["mail"]))).toEqual([
      { type: "boni.mail" },
    ]);
    expect(searchPanel("preparar", "steps", say, without([]))).toEqual([]);
    expect(searchPanel("preparar", "steps", say, without(["mail"]))).toEqual([
      { type: "boni.mailReply" },
    ]);
  });
  it("AU-112 AU-113 AU-117 AU-118 AU-119 · with a server that has none of the steps of calls.ts they are neither listed nor found, the trigger too; with one that has them, they are «Decidir el camino»'s last", () => {
    const before = missingTypes({
      startable: [],
      buttons: {},
      events: true,
      knows: [],
      feeds: {},
      situations: null,
      callable: null,
    });
    for (const [q, type] of [
      ["llamar", "call"],
      ["devolver", "return"],
      ["esperar", "wait"],
      ["tandas", "batch"],
    ] as const) {
      expect(searchPanel(q, "steps", say)).toEqual([{ type }]);
      expect(searchPanel(q, "steps", say, before)).toEqual([]);
    }
    expect(searchPanel("falla", "triggers", say)).toEqual([{ type: "failure" }]);
    // AU-113, AU-117: what starts by a change of his data came later still.
    const calls = {
      ...{ startable: [], buttons: {}, events: true, feeds: {} },
      situations: null,
      callable: [],
    };
    for (const [q, type] of [
      ["cambia", "change"],
      ["subir", "upload"],
    ] as const) {
      const found = (knows: string[]) =>
        searchPanel(q, "triggers", say, missingTypes({ ...calls, knows }));
      expect(found(["open"])).toEqual([]);
      expect(found(["open", "changes"])).toEqual([{ type }]);
    }
    // D-127: a situation of his, later still.
    const waits = (knows: string[]) =>
      searchPanel("situación", "triggers", say, missingTypes({ ...calls, knows }));
    expect(waits(["open", "changes"])).toEqual([]);
    expect(waits(["situations"])).toEqual([{ type: "situation" }]);
    const says = (knows: string[]) =>
      searchPanel("situación", "steps", say, missingTypes({ ...calls, knows }));
    expect([says(["open"]), says(["situations"])]).toEqual([[], [{ type: "situationSet" }]]);
    expect(searchPanel("falla", "triggers", say, before)).toEqual([]);
    expect(panelList("triggers", before)).toEqual({
      kind: "triggers",
      entries: [{ type: "manual" }, { type: "schedule" }],
      templates: [],
    });
    const now = missingTypes({
      startable: [],
      buttons: {},
      events: true,
      knows: ["open"],
      feeds: {},
      situations: null,
      callable: [],
    });
    const list = panelList("steps", now);
    if (list.kind !== "steps") throw new Error("steps");
    expect(list.sections.find((s) => s.category === "logic")?.entries.slice(-4)).toEqual([
      { type: "wait" },
      { type: "batch" },
      { type: "call" },
      { type: "return" },
    ]);
  });
  it("AU-69 · the search looks in every category at once by a step's name and its actions' names, ignoring case and accents, finds an entry once, and finds nothing for a word no name has", () => {
    // «Crear una fila» is an action of «Colección»; «filtrar» is a step of «Transformar filas»; «si» of «Decidir».
    expect(searchPanel("CREAR una", "steps", say)).toEqual([
      { type: "collection", action: "create" },
    ]);
    expect(searchPanel("filtrar", "steps", say)).toContainEqual({ type: "filter" });
    expect(searchPanel("  fécha ", "steps", say)).toEqual([{ type: "date" }]);
    // By the name of an action chosen in the step's view («Diferencia» is «Fecha»'s).
    expect(searchPanel("diferencia", "steps", say)).toEqual([{ type: "date" }]);
    // A word of both the type's name and its actions' («Colección», «… una fila»): each entry once.
    const fila = searchPanel("fila", "steps", say);
    expect(new Set(fila.map((e) => JSON.stringify(e))).size).toBe(fila.length);
    expect(searchPanel("colección", "steps", say)).toHaveLength(
      CATALOGUE.find((s) => s.type === "collection")?.actions.length ?? 0,
    );
    // In every category at once, and nothing for a word no name has.
    const cats = new Set(searchPanel("a", "steps", say).map((e) => specOf(e.type)?.category));
    expect(cats.size).toBe(PANEL_CATEGORIES.length);
    expect(searchPanel("zzzz", "steps", say)).toEqual([]);
    // Empty, it is the whole list, with «Consultar una web», «Código», the five of «Usar IA», the three of «Preguntar o avisar», «Preparar respuesta» and «Empezar o acabar una situación», the four of
    // «Actuar en una página» and the four of calls.ts beside the catalogue (AU-30); over the triggers when the panel
    // lists them.
    expect(searchPanel("", "steps", say)).toHaveLength(
      CATALOGUE.filter((s) => s.category !== "trigger").reduce(
        (n, s) => n + (s.type === "collection" ? s.actions.length : 1),
        20,
      ),
    );
    expect(searchPanel("código", "steps", say)).toEqual([{ type: "code" }]);
    expect(searchPanel("agente", "steps", say)).toEqual([{ type: "agent" }]);
    const list = panelList("steps");
    if (list.kind !== "steps") throw new Error("steps");
    // The «Agente» and, after it, the four that read a text (AU-57).
    expect(list.sections.find((s) => s.category === AI_CATEGORY)?.entries).toEqual([
      { type: "agent" },
      { type: "extract" },
      { type: "classify" },
      { type: "summarize" },
      { type: "write" },
    ]);
    expect(searchPanel("extraer", "steps", say)).toEqual([{ type: "extract" }]);
    expect(list.sections.find((s) => s.category === PEOPLE_CATEGORY)?.entries).toEqual([
      { type: "ask" },
      { type: "notify" },
      { type: "reply" },
      { type: "boni.mailReply" },
      { type: "situationSet" },
    ]);
    expect(searchPanel("avisar", "steps", say)).toEqual([{ type: "notify" }]);
    expect(searchPanel("usuario", "empty", say)).toEqual([{ type: "manual" }]);
  });
});
