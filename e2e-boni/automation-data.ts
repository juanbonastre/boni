/**
 * The automations the e2e tests open (AU-61): steps and arrows as the app writes them, and «Revisar pendientes» with
 * what a test of it answers. Shared by automations.spec.ts and the reference captures (screens.spec.ts, I-07). All
 * invented (D-14).
 */
import { graphOf } from "../packages/automations/src/picture.ts";
import { MAP } from "./agent-scenarios.ts";

/** Steps and arrows as the app writes them, for the automations of the canvas's tests. */
export const step = (
  id: string,
  name: string,
  type: string,
  params: Record<string, unknown> = {},
) => ({
  id,
  name,
  type,
  params,
});
export const arrow = (from: string, to: string, output = "main") => ({
  from: { step: from, output },
  to: { step: to, input: "main" },
});
/**
 * «Revisar pendientes», for «Probar» (E): a trigger that asks «Mínimo», a «Buscar filas», a «Si», a step that changes
 * rows and one that sends them to the trash on its two outputs, a «Combinar» of both and a «Crear una fila» at the
 * end, whose output has no arrow. What the server answers a test of it is given by each test (`testOf`).
 */
export const TESTED = {
  id: "a_01jx8x0t2v4x6z8b0d2f4h6k8n",
  name: "Revisar pendientes",
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", {
      fields: [{ key: "minimo", name: "Mínimo", type: "number" }],
    }),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      collection: "libros",
      action: "find",
      where: [{ field: "estado", op: "is", value: "o_pendiente" }],
      limit: 200,
    }),
    step("s_01jsi", "Si", "if", { where: [{ field: "paginas", op: "gt", value: 300 }] }),
    step("s_01jmodificar", "Modificar filas en Libros", "collection", {
      collection: "libros",
      action: "update",
      target: "incoming",
      fields: [{ field: "notas", value: "Revisar" }],
    }),
    step("s_01jeliminar", "Eliminar filas en Libros", "collection", {
      collection: "libros",
      action: "trash",
      target: "incoming",
    }),
    step("s_01jcombinar", "Combinar", "combine", { by: "all" }),
    step("s_01jcrear", "Crear una fila en Libros", "collection", {
      collection: "libros",
      action: "create",
      fields: [{ field: "titulo", value: "Resumen de pendientes" }],
    }),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jsi"),
    arrow("s_01jsi", "s_01jmodificar", "yes"),
    arrow("s_01jsi", "s_01jeliminar", "no"),
    { from: { step: "s_01jmodificar", output: "main" }, to: { step: "s_01jcombinar", input: "a" } },
    { from: { step: "s_01jeliminar", output: "main" }, to: { step: "s_01jcombinar", input: "b" } },
    arrow("s_01jcombinar", "s_01jcrear"),
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jsi", x: 600, y: 0 },
    { step: "s_01jmodificar", x: 900, y: -130 },
    { step: "s_01jeliminar", x: 900, y: 130 },
    { step: "s_01jcombinar", x: 1200, y: 0 },
    { step: "s_01jcrear", x: 1500, y: 0 },
  ],
};
/**
 * A book as a test brings it: the keys of Libros and some more (thirteen fields), a related row, a list, and a title
 * and a value that look like HTML and like a link (A-01).
 */
export const book = (i: number) => ({
  json: {
    titulo: i === 1 ? "<b>Rayuela</b>" : `Libro ${i}`,
    estado: "o_pendiente",
    paginas: 200 + i,
    fin: null,
    fav: false,
    notas: null,
    web: "https://ejemplo.example.com/libros/1",
    editorial: "Editorial de ejemplo",
    anio: 1963,
    idioma: "es",
    isbn: `978-0-00-0000${String(i).padStart(2, "0")}-0`,
    autor: { nombre: "Autora de ejemplo", pais: "Chile" },
    relacionado: [{ titulo: "Libro 2" }, { titulo: "Libro 3" }],
  },
  label: {},
});
export const books = (n: number, from = 1) => Array.from({ length: n }, (_, i) => book(from + i));
/** What «Modificar filas» would do to a book: its «notas», from empty to «Revisar». */
export const changed = (i: number) => {
  const b = book(i);
  return { json: { ...b.json, notas: "Revisar" }, before: b.json, would: "update", label: {} };
};
export const trashed = (i: number) => ({ ...book(i), before: book(i).json, would: "trash" });
/** Every step of «Revisar pendientes» tested and fine: 128 books, 3 to change, 125 to the trash, one made. */
export const ALL_DONE = {
  s_inicio: { rows: { "out:main": [{ json: { minimo: 300 }, label: {} }] }, ms: 10 },
  s_01jbuscar: {
    rows: { "in:main": [{ json: { minimo: 300 }, label: {} }], "out:main": books(128) },
    ms: 180,
  },
  s_01jsi: {
    rows: { "in:main": books(128), "out:yes": books(3, 126), "out:no": books(125) },
    ms: 40,
  },
  s_01jmodificar: {
    rows: { "in:main": books(3, 126), "out:main": [126, 127, 128].map(changed) },
    wouldWrite: 3,
    ms: 60,
  },
  s_01jeliminar: {
    rows: {
      "in:main": books(125),
      "out:main": Array.from({ length: 125 }, (_, i) => trashed(i + 1)),
    },
    wouldWrite: 125,
    ms: 90,
  },
  s_01jcombinar: {
    rows: {
      "in:a": [126, 127, 128].map(changed),
      "in:b": Array.from({ length: 125 }, (_, i) => trashed(i + 1)),
      "out:main": [{ json: { total: 128 }, label: {} }],
    },
    ms: 20,
  },
  s_01jcrear: {
    rows: {
      "in:main": [{ json: { total: 128 }, label: {} }],
      "out:main": [
        {
          json: { titulo: "Resumen de pendientes", estado: null, paginas: null },
          before: null,
          would: "create",
          label: {},
        },
      ],
    },
    wouldWrite: 1,
    ms: 30,
  },
};
/** «Revisar pendientes» with what a test of it answers; `kept`: tested already, that long ago. */
export const testOf = (
  steps: Record<string, unknown>,
  more: {
    kept?: number;
    state?: string;
    failedAt?: string;
    problems?: unknown[];
    tested?: unknown;
    running?: number;
  } = {},
  base: { id: string; name: string } = TESTED,
) => ({
  ...TESTED,
  ...base,
  test: {
    steps,
    ...(more.kept !== undefined ? { kept: Date.now() - more.kept } : {}),
    ...(more.state ? { state: more.state } : {}),
    ...(more.running ? { running: more.running } : {}),
    ...(more.failedAt ? { failedAt: more.failedAt } : {}),
    ...(more.problems ? { problems: more.problems } : {}),
    tested: (more.tested as Record<string, Record<string, unknown>>) ?? {
      s_inicio: { minimo: 300 },
    },
  },
});

/** A step's record in a run, as S2 keeps it (`RunStep`): its counts, never its rows. */
const rec = (over: Record<string, unknown> = {}) => ({
  state: "done",
  in: { main: 1 },
  out: { main: 1 },
  ms: 40,
  retries: 0,
  failed: 0,
  asked: 0,
  ...over,
});
/** Every step of «Revisar pendientes» in a run: 128 books read, 3 and 125 proposed, the summary created. */
const RUN_STEPS = {
  s_inicio: rec({ in: {}, out: { main: 1 }, ms: 5 }),
  s_01jbuscar: rec({ out: { main: 128 }, reads: [{ collection: "libros", rows: 128 }], ms: 180 }),
  s_01jsi: rec({ in: { main: 128 }, out: { yes: 3, no: 125 } }),
  s_01jmodificar: rec({
    in: { main: 3 },
    out: { main: 3 },
    writes: { saved: 0, asked: 3, would: 0 },
  }),
  s_01jeliminar: rec({
    in: { main: 125 },
    out: { main: 125 },
    writes: { saved: 0, asked: 125, would: 0 },
  }),
  s_01jcombinar: rec({ in: { a: 3, b: 125 }, out: { main: 1 } }),
  s_01jcrear: rec({ writes: { saved: 1, asked: 0, would: 0 } }),
};
const LIMIT = { code: "run.limit", detail: { limit: "rowsWritten", max: 1000, got: 1001 } };
const H = 3_600_000;
const made = (collection: string, action: string, n: number) => ({
  collection,
  name: "Libros",
  action,
  n,
});
/**
 * «Revisar pendientes» published twice, with five runs: one that wrote and proposed with data from outside, a test,
 * one of version 1 stopped at a limit, one interrupted whose row changed since, and one of which only the summary is
 * left (AU-103); `now` is the hour they are counted back from (a capture fixes it).
 */
export const withRuns = (now: number) => ({
  ...TESTED,
  published: { versions: 2 },
  runs: [
    {
      id: "r_01jbien",
      at: now - 2 * H,
      version: 2,
      trigger: "s_inicio",
      fields: { minimo: 300 },
      steps: RUN_STEPS,
      rows: { s_01jbuscar: { "in:main": [{ json: { minimo: 300 } }], "out:main": books(128) } },
      line: {
        writes: [made("libros", "create", 1)],
        asked: [made("libros", "update", 3), made("libros", "trash", 125)],
        outside: true,
      },
    },
    { id: "r_01jprueba", at: now - 3 * H, test: true, steps: RUN_STEPS },
    {
      id: "r_01jfallo",
      at: now - 26 * H,
      version: 1,
      startedBy: "schedule",
      state: "failed",
      step: "s_01jmodificar",
      error: { step: "s_01jmodificar", failure: LIMIT },
      // What the server told, with a tag in it: said as text (S4).
      notice: { kind: "failed", text: "«Revisar pendientes» falló <b>a su hora</b>" },
      steps: {
        ...RUN_STEPS,
        s_01jmodificar: rec({
          state: "failed",
          in: { main: 3 },
          out: {},
          error: { failure: LIMIT },
        }),
      },
    },
    {
      id: "r_01jcortada",
      at: now - 50 * H,
      state: "interrupted",
      step: "s_01jsi",
      steps: {
        s_inicio: RUN_STEPS.s_inicio,
        s_01jbuscar: RUN_STEPS.s_01jbuscar,
        s_01jsi: rec({ state: "running", in: { main: 128 }, out: {} }),
      },
      line: { writes: [made("libros", "update", 2)], asked: [], outside: false },
      changed: "Libro 2",
    },
    {
      id: "r_01jresumen",
      at: now - 30 * 24 * H,
      steps: null,
      line: { writes: [made("libros", "create", 1)], asked: [], outside: false },
    },
  ],
});

/**
 * «Leer correo» as Boni draws it (apps/server's `drawReadMail`): the trigger, the rules, the reader, the decider over
 * three, and its creation. Shared by the mail panels' spec (F16 E2) and what came from before (AU-127).
 */
export function readMail(id: string, rules: unknown[] = [], cells = ["tareas", "eventos"]) {
  const perRow = { mode: "perRow" };
  const ids = ["trigger", "p-rule", "p-reader", "p-decider", "p-create"];
  return {
    id,
    name: "Leer correo",
    updated: 1761990000000,
    steps: [
      { id: "trigger", name: "Llega un correo", type: "boni.mail", params: {} },
      {
        id: "p-rule",
        name: "Regla del remitente",
        type: "boni.mailRule",
        params: { ...perRow, rules },
      },
      {
        id: "p-reader",
        name: "Lectora",
        type: "boni.mailReader",
        params: {
          ...perRow,
          modules: ["tasks", "events"],
          instructions: "",
          model: "",
          examples: [
            {
              mail: "De: ejemplo.ana@example.com\nAsunto: Cena del viernes\n\n¿Quedamos a las 21:00?",
              want: "Un evento el viernes a las 21:00",
            },
          ],
        },
      },
      {
        id: "p-decider",
        name: "Decisora",
        type: "boni.mailDecider",
        params: {
          ...perRow,
          collections: [
            { collection: "tareas" },
            { collection: "eventos" },
            { collection: "libros" },
          ],
          model: "",
        },
      },
      {
        id: "p-create",
        name: "Crear en la elegida",
        type: "boni.createChosen",
        params: { ...perRow, onlyKnown: true },
        connections: cells.map((collection) => ({
          collection,
          read: false,
          create: { mode: "ask" },
          update: false,
          remove: false,
        })),
      },
    ],
    arrows: ids.slice(1).map((to, i) => ({
      from: { step: ids[i], output: "main" },
      to: { step: to, input: "main" },
    })),
    places: ids.map((step, i) => ({ step, x: i * 300, y: 0 })),
    learning: [
      {
        step: "p-create",
        collection: "tareas",
        action: "create",
        mode: "ask",
        decided: 20,
        right: 18,
      },
    ],
  };
}

/** Boni's own «Leer correo», published and on, as every account has it: the one the map's data names (`MAP`). */
export const LEER_CORREO = {
  ...readMail("leer-correo"),
  boni: true,
  published: { versions: 3, enabled: true },
};

/** Steps in a row, each joined to the one before, as Boni draws its own automations. */
const inRow = (
  id: string,
  name: string,
  steps: { id: string; name: string; type: string; params: Record<string, unknown> }[],
) => ({
  id,
  name,
  updated: 1761990000000,
  boni: true,
  steps,
  arrows: steps.slice(1).map((s, i) => ({
    from: { step: steps[i]?.id, output: "main" },
    to: { step: s.id, input: "main" },
  })),
  places: steps.map((s, i) => ({ step: s.id, x: i * 300, y: 0 })),
});

/** «Traer correo» as the server keeps it converted: the mailbox, and the piece that saves what it brought (AU-127). */
export const fetchMail = (id: string) =>
  inRow(id, "Traer correo", [
    { id: "trigger", name: "Llega correo al buzón", type: "boni.mailbox", params: {} },
    { id: "p-save", name: "Guardar en Correos", type: "boni.mailSave", params: {} },
  ]);

/** «Aviso del presupuesto» as the server keeps it converted: the month's figures, and the «Avisar» that says them. */
export const budgetNotice = (id: string) =>
  inRow(id, "Aviso del presupuesto", [
    { id: "trigger", name: "El gasto llega al aviso", type: "boni.spending", params: {} },
    {
      id: "notify",
      name: "Avisar",
      type: "notify",
      params: { text: { expr: "{{ $('El gasto llega al aviso').first().notice }}" } },
    },
  ]);

/** «Revisar instrucciones» as the server draws it (apps/server's `drawReview`): what each piece passes to the next. */
export const reviewInstructions = (id: string, every = 20, mails = 20) => {
  const value = (name: string, path = "") => ({ expr: `{{ $('${name}').first().value${path} }}` });
  return inRow(id, "Revisar instrucciones", [
    {
      id: "trigger",
      name: "Cuando tus decisiones lo piden",
      type: "boni.decisions",
      params: { every },
    },
    { id: "p-decisions", name: "Tus decisiones", type: "boni.guideDecisions", params: {} },
    {
      id: "p-reviewer",
      name: "Revisora",
      type: "boni.guideReviewer",
      params: {
        model: "",
        args: [
          { key: "input", value: value("Tus decisiones", ".lines") },
          { key: "options", value: value("Tus decisiones", ".options") },
        ],
      },
    },
    {
      id: "p-measure",
      name: "Medir repitiendo",
      type: "boni.guideMeasure",
      params: { mails, args: [{ key: "reading", value: value("Revisora") }] },
    },
    { id: "p-suggest", name: "Sugerencia", type: "boni.guideSuggest", params: {} },
  ]);
};

/** An automation on the map as the server's `boniMap.ts` gives it (AU-47), with the steps of «Revisar pendientes» to unfold. */
export const autoNode = (
  id: string,
  name: string,
  more: { runs?: number; on?: boolean; version?: number } = {},
) => ({
  id: `auto:${id}`,
  kind: "automation",
  name,
  code: null,
  icon: "",
  runs: more.runs ?? 0,
  last: null,
  calls: 0,
  cost: 0,
  models: [],
  roles: [],
  proposals: 0,
  accepted: 0,
  on: more.on ?? true,
  version: more.version ?? 2,
  trigger: [
    { step: "s_inicio", type: "manual" },
    { step: "s_01jcadadia", type: "schedule" },
  ],
  graph: graphOf(TESTED as never),
});
/** The map of before with these automations on it, each reading and writing Libros. */
export const mapWith = (autos: ReturnType<typeof autoNode>[]) => ({
  ...MAP,
  nodes: [
    // «Libros» by the key the automations' data has.
    ...MAP.nodes.map((n) => (n.id === "col:t_libro" ? { ...n, key: "libros" } : n)),
    ...autos,
  ],
  edges: [
    ...MAP.edges,
    ...autos.flatMap((a) => [
      {
        from: "col:t_libro",
        to: a.id,
        kind: "reads",
        n: null,
        outside: false,
        steps: ["s_01jbuscar"],
      },
      {
        from: a.id,
        to: "col:t_libro",
        kind: "writes",
        n: null,
        outside: true,
        steps: ["s_01jmodificar"],
      },
    ]),
  ],
});
