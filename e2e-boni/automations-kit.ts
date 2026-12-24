/**
 * What the specs of «Automatizaciones» on the screen share (automations.spec.ts, automations-steps.spec.ts): the
 * automations they open, as the server answers them, and the ways to reach the list, the canvas, a card, the step's
 * view and the test bar. Not a spec: Playwright runs none of it. In a file of its own so that the suite's longest
 * spec file could be two, each on its own machine in CI (docs/principios.md, T-21; task 206).
 */
import { expect, type Page } from "@playwright/test";
import { CATALOGUE, type ParamSpec } from "../packages/automations/src/catalogue.ts";
import { FLOW_CATALOG, FLOW_CHECK, FLOW_DETAIL, FLOWS, MAP, MODELS } from "./agent-scenarios.ts";
import { ALL_DONE, arrow, books, step, testOf } from "./automation-data.ts";

export const SHOTS = "e2e-boni/screenshots";
/** Two automations of the new format, with ids as the server makes them: one started by hand, one with no step. */
export const AUTOMATIONS = [
  {
    id: "a_01jx8p3k5m7n9q2r4t6v8w0y1z",
    name: "Revisar gastos",
    trigger: "manual",
    updated: 1761900000000,
  },
  {
    id: "a_01jx8n2c4e6g8j0l2n4p6r8t0v",
    name: "Borrador sin pasos",
    trigger: null,
    updated: 1761800000000,
  },
];
/** What the flows of before need to be listed and opened (agent-scenarios.ts). */
export const BEFORE = (flows: unknown = FLOWS) => ({
  "GET api/agent/models": [MODELS],
  "GET api/agent/map": [MAP],
  "GET api/agent/flows": [flows],
  "GET api/agent/flows/:id": [{ ...FLOW_DETAIL, enabled: true }],
  "GET api/agent/flows/catalog": [FLOW_CATALOG],
  "POST api/agent/flows/check": [FLOW_CHECK],
  "PUT api/agent/flows/:id/enabled": [{ ...FLOW_DETAIL, enabled: false }],
});
export async function list(page: Page) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Automatizaciones");
  return page.locator(".db-table tbody tr");
}
/** What the app asked of the automations' routes ("POST", "GET a_…", "PUT a_…/draft"), as the mock saw it. */
/**
 * What the app asked of the automations' routes, but the conversion's list (asked once by its notice and once by the
 * list's band, AU-225), his saved functions (asked as an editor opens, AU-147) and his packages (as an empty canvas
 * does, AU-145).
 */
export const asked = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __automations?: string[] }).__automations ?? []).filter(
      (x) => !["GET conversion", "GET functions", "GET packages"].includes(x),
    ),
  );
/** The server down (each automations' route answers 503), or back. */
export const serverDown = (page: Page, down: boolean) =>
  page.evaluate((d) => {
    (window as unknown as { __automationsDown?: boolean }).__automationsDown = d;
  }, down);
export const sent = (page: Page, start: string) =>
  page.evaluate(
    (st) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? [])
        .filter((b) => b.startsWith(st))
        .map((b) => JSON.parse(b.slice(st.length)) as Record<string, unknown>),
    start,
  );
/** The name in the last draft sent to `start`. */
export const lastName = async (page: Page, start: string) =>
  ((await sent(page, start)).at(-1)?.automation as { name?: string } | undefined)?.name;
export const head = (page: Page) => page.locator(".auto-head");
export const saved = (page: Page) => head(page).getByRole("status");
export const nameBox = (page: Page) =>
  page.getByRole("textbox", { name: "Nombre de la automatización" });

/** «Libros por leer»: a trigger and three steps in a row, each box where the server keeps it. */
export const CHAIN = {
  id: "a_01jx8q4m6p8r0t2v4x6z8b0d2f",
  name: "Libros por leer",
  updated: 1761950000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      action: "find",
      collection: "libros",
      limit: 10,
    }),
    step("s_01jfiltrar", "Filtrar", "filter"),
    step("s_01jordenar", "Ordenar", "sort"),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jfiltrar"),
    arrow("s_01jfiltrar", "s_01jordenar"),
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jfiltrar", x: 600, y: 0 },
    { step: "s_01jordenar", x: 900, y: 0 },
  ],
};
export const CHAIN_IDS = CHAIN.steps.map((s) => s.id);
/** «Separar por estado»: a «Si» with both its outputs in use, and no box kept (Boni places them). */
export const BRANCH = {
  id: "a_01jx8r5n7q9s1u3w5y7a9c1e3g",
  name: "Separar por estado",
  updated: 1761940000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jsi", "Si", "if"),
    step("s_01jfiltrar", "Filtrar", "filter"),
    step("s_01jordenar", "Ordenar", "sort"),
  ],
  arrows: [
    arrow("s_inicio", "s_01jsi"),
    arrow("s_01jsi", "s_01jfiltrar", "yes"),
    arrow("s_01jsi", "s_01jordenar", "no"),
  ],
};
export const CANVAS = [...AUTOMATIONS, CHAIN, BRANCH];
/**
 * «Revisar libros», for the step's view: a «Buscar filas» with conditions, an order and a limit; a «Filtrar» with a
 * long name and an expression for a value; a «Limitar» with every setting changed; a «Buscar filas» with no collection.
 */
export const VIEWED = {
  id: "a_01jx8t7q9s1u3w5y7a9c1e3g5j",
  name: "Revisar libros",
  updated: 1761960000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      collection: "libros",
      action: "find",
      where: [{ field: "estado", op: "is", value: "o_pendiente" }],
      sort: [{ field: "paginas", direction: "asc" }],
      limit: 10,
    }),
    step(
      "s_01jfiltrar",
      "Solo los libros largos que siguen pendientes y que nadie ha marcado todavía como favoritos",
      "filter",
      { where: [{ field: "paginas", op: "gt", value: { expr: "{{ $json.minimo }}" } }] },
    ),
    {
      ...step("s_01jlimitar", "Limitar", "limit", { count: 5 }),
      settings: {
        onError: "continue",
        retry: { times: 2, waitMs: 1000 },
        continueEmpty: true,
        firstRowOnly: true,
        note: "Solo para probar",
        off: true,
      },
    },
    step("s_01jnueva", "Buscar filas", "collection", { action: "find" }),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jfiltrar"),
    arrow("s_01jfiltrar", "s_01jlimitar"),
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jfiltrar", x: 600, y: 0 },
    { step: "s_01jlimitar", x: 900, y: 0 },
    { step: "s_01jnueva", x: 300, y: 220 },
  ],
};
/** «Ordenar la biblioteca»: the five steps that have conditions (AU-81), each with its own fields. */
export const CONDITIONS = {
  id: "a_01jx8w9s1u3w5y7a9c1e3g5j7m",
  name: "Ordenar la biblioteca",
  updated: 1761970000000,
  steps: [
    // It asks the value the filter cites (`$json.minimo`).
    step("s_inicio", "Disparado por el usuario", "manual", {
      fields: [{ key: "minimo", name: "Mínimo", type: "number" }],
    }),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      collection: "libros",
      action: "find",
      where: [{ field: "estado", op: "is", value: "o_pendiente" }],
      limit: 50,
    }),
    step("s_01jfiltrar", "Filtrar", "filter", {
      where: [{ field: "paginas", op: "gt", value: { expr: "{{ $json.minimo }}" } }],
    }),
    step("s_01jsi", "Si", "if"),
    step("s_01jmodificar", "Modificar filas en Libros", "collection", {
      collection: "libros",
      action: "update",
      target: "matching",
    }),
    step("s_01jeliminar", "Eliminar filas en Libros", "collection", {
      collection: "libros",
      action: "trash",
      target: "matching",
    }),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jfiltrar"),
    arrow("s_01jfiltrar", "s_01jsi"),
    arrow("s_01jsi", "s_01jmodificar", "yes"),
    arrow("s_01jsi", "s_01jeliminar", "no"),
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jfiltrar", x: 600, y: 0 },
    { step: "s_01jsi", x: 900, y: 0 },
    { step: "s_01jmodificar", x: 1200, y: -110 },
    { step: "s_01jeliminar", x: 1200, y: 110 },
  ],
};
/** «Marcar los leídos»: one value of each kind in one view, a condition's and «Campo · Valor»'s (AU-20). */
export const KINDS = {
  id: "a_01jx8w9s1u3w5y7a9c1e3g5k2p",
  name: "Marcar los leídos",
  updated: 1761970000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jmarcar", "Modificar filas en Libros", "collection", {
      collection: "libros",
      action: "update",
      target: "matching",
      where: [{ field: "estado", op: "is", value: "o_leyendo" }],
      fields: [
        { field: "titulo", value: "Leído entero" },
        { field: "estado", value: "o_leido" },
        { field: "paginas", value: 320 },
        { field: "fin", value: "2026-11-01" },
        { field: "fav", value: true },
        { field: "relacionado", value: { expr: "{{ $json.titulo }}" } },
      ],
    }),
  ],
  arrows: [arrow("s_inicio", "s_01jmarcar")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jmarcar", x: 300, y: 0 },
  ],
};
/** The keys a choice offers, when they are keys and not fields. */
export const keysOf = (p: ParamSpec): readonly string[] =>
  p.control === "choice" && Array.isArray(p.options) ? (p.options as readonly string[]) : [];
/**
 * «Todos los pasos» (AU-75, AU-78): one step of each type of the catalogue with each of its actions, and one more for
 * each value of a choice that brings other parameters into sight («Sobre: las que cumplan»), in a grid of boxes.
 */
export const SEA_STEPS = CATALOGUE.flatMap((spec) =>
  spec.actions.flatMap((a) => {
    const base: Record<string, unknown> = spec.actions.length > 1 ? { action: a.key } : {};
    const all = [...spec.params, ...a.params];
    const shows = all.filter((p) => keysOf(p).length && all.some((q) => q.when?.param === p.key));
    return [base, ...shows.flatMap((p) => keysOf(p).map((o) => ({ ...base, [p.key]: o })))].map(
      (params) => ({ type: spec.type, params }),
    );
  }),
).map((x, i) => step(`s_01jmar${String(i).padStart(3, "0")}`, `Paso ${i + 1}`, x.type, x.params));
export const SEA = {
  id: "a_01jx8v8r0t2v4x6z8b0d2f4h6k",
  name: "Todos los pasos",
  updated: 1761980000000,
  steps: SEA_STEPS,
  arrows: [],
  places: SEA_STEPS.map((s, i) => ({ step: s.id, x: (i % 8) * 300, y: Math.floor(i / 8) * 200 })),
};
/** «Si» fails on its condition's value: what hung from it is «parado». */
export const SI_FAILS = {
  s_inicio: ALL_DONE.s_inicio,
  s_01jbuscar: ALL_DONE.s_01jbuscar,
  s_01jsi: {
    state: "failed" as const,
    rows: { "in:main": books(128) },
    out: { yes: 0, no: 0 },
    error: {
      message: "where.0.value: expected a number",
      failure: { code: "value.type", param: "where.0.value", detail: { needs: "number" } },
    },
  },
  s_01jmodificar: { state: "stopped" as const, in: {}, out: {} },
  s_01jeliminar: { state: "stopped" as const, in: {}, out: {} },
  s_01jcombinar: { state: "stopped" as const, in: {}, out: {} },
  s_01jcrear: { state: "stopped" as const, in: {}, out: {} },
};
/** No book passes «Si»: «Modificar filas» gets no rows and is «saltado»; «Combinar» was never tested. */
export const NONE_PASS = {
  s_inicio: ALL_DONE.s_inicio,
  s_01jbuscar: ALL_DONE.s_01jbuscar,
  s_01jsi: { rows: { "in:main": books(128), "out:yes": [], "out:no": books(128) } },
  s_01jmodificar: { state: "skipped" as const, in: { main: 0 }, out: { main: 0 } },
  s_01jeliminar: ALL_DONE.s_01jeliminar,
};
export const FIVE_MIN = 5 * 60_000;
/**
 * «Resumir libros», for F (AU-20, AU-21): a trigger that asks a «Título» of its own, a «Buscar filas», an «Agrupar»
 * by «Estado» with «Suma de Páginas», and a «Crear una fila» whose fields cite: one a step that is gone, one
 * «Título» of «Buscar filas en Libros» (two steps of the path have a «Título»).
 */
export const CITED = {
  id: "a_01jx8y1v3x5z7b9d1f3h5k7n9q",
  name: "Resumir libros",
  updated: 1761995000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", {
      fields: [{ key: "tit", name: "Título", type: "text" }],
    }),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      collection: "libros",
      action: "find",
      limit: 200,
    }),
    step("s_01jagrupar", "Agrupar", "group", {
      by: [{ field: "estado" }],
      measures: [{ measure: "sum", field: "paginas" }],
    }),
    step("s_01jcrear", "Crear una fila en Libros", "collection", {
      collection: "libros",
      action: "create",
      fields: [
        { field: "titulo", value: "Resumen" },
        { field: "estado", value: { expr: "{{ $('Paso borrado').first().estado }}" } },
        { field: "fin", value: { expr: "{{ $('Buscar filas en Libros').first().titulo }}" } },
      ],
    }),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jagrupar"),
    arrow("s_01jagrupar", "s_01jcrear"),
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jagrupar", x: 600, y: 0 },
    { step: "s_01jcrear", x: 900, y: 0 },
  ],
};
/** «Resumir libros» tested: 128 books in one group, «Pendiente», with 33,856 pages. */
export const CITED_DONE = {
  s_inicio: { rows: { "out:main": [{ json: { tit: "Lista de ejemplo" }, label: {} }] } },
  s_01jbuscar: {
    rows: { "in:main": [{ json: { tit: "Lista de ejemplo" }, label: {} }], "out:main": books(128) },
  },
  s_01jagrupar: {
    rows: {
      "in:main": books(128),
      "out:main": [{ json: { estado: "o_pendiente", sum_paginas: 33856 }, label: {} }],
    },
  },
  s_01jcrear: {
    rows: {
      "in:main": [{ json: { estado: "o_pendiente", sum_paginas: 33856 }, label: {} }],
      "out:main": [
        { json: { titulo: "Resumen", estado: null }, before: null, would: "create", label: {} },
      ],
    },
    wouldWrite: 1,
  },
};
export const citedTested = () =>
  testOf(CITED_DONE, { kept: FIVE_MIN, tested: { s_inicio: { tit: "Lista de ejemplo" } } }, CITED);
/** The steps whose first rows the app asked (`…/test/sample`, AU-20). */
export const samplesAsked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __autoSample?: string[] }).__autoSample ?? []);
/** An expression as its editor holds it: its text, and each chip as the citation it stands for (AU-21). */
export const exprOf = (l: ReturnType<Page["locator"]>) =>
  l.evaluate((el) => {
    const walk = (n: Node): string =>
      n.nodeType === Node.TEXT_NODE
        ? (n as Text).data.replace(/\u00a0/g, " ").replace(/\u200b/g, "")
        : ((n as HTMLElement).dataset?.src ?? [...n.childNodes].map(walk).join(""));
    return [...el.childNodes].map(walk).join("");
  });
/** A field of ENTRADA's «Esquema» by its name. */
export const schemaField = (page: Page, name: string) =>
  entrada(page)
    .locator(".auto-schema-list:not(.nested) > .auto-schema-field")
    .filter({ has: page.locator(".auto-schema-name", { hasText: new RegExp(`^${name}$`) }) })
    .first();
/** Drags `from` onto `to` with the mouse, at a person's pace (AU-21). */
export async function dragOnto(
  page: Page,
  from: ReturnType<Page["locator"]>,
  to: ReturnType<Page["locator"]>,
) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error("nothing to drag or nowhere to drop");
  await page.mouse.move(a.x + Math.min(20, a.width / 2), a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
  await page.mouse.up();
}
/** What the app asked to test (`window.__autoTests`, the bodies), and the pages of rows it asked. */
export const testsAsked = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __autoTests?: string[] }).__autoTests ?? []).map(
      (b) => JSON.parse(b) as { trigger: string; fields: Record<string, unknown>; step?: string },
    ),
  );
export const rowsAsked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __autoRows?: string[] }).__autoRows ?? []);
/** The bottom centre (AU-64): «Probar» and the «Registro». */
export const testBar = (page: Page) => page.locator(".auto-test-bar");
export const testGo = (page: Page) => testBar(page).locator(".auto-test-go");
export const logLine = (page: Page) => testBar(page).locator(".auto-log-line");
/** The count an arrow says, by the ids of its two steps. */
export const countOn = (page: Page, from: string, to: string) =>
  page.locator(`.auto-arrow-count[data-arrow^="${from}:"][data-arrow*=">${to}:"]`);
export const stateOf = (page: Page, id: string) => card(page, id).locator(".auto-card-state");
export const entrada = (page: Page) => view(page).getByRole("region", { name: "Entrada" });
export const salida = (page: Page) => view(page).getByRole("region", { name: "Salida" });
export const showAs = (l: ReturnType<Page["locator"]>, name: string) =>
  l.getByRole("radiogroup", { name: "Ver como" }).getByRole("radio", { name, exact: true });
export const node = (page: Page, id: string) => page.locator(`[data-testid="rf__node-${id}"]`);
export const card = (page: Page, id: string) => page.locator(`.auto-card[data-step="${id}"]`);
export const cards = (page: Page) => page.locator(".auto-card");
export const panel = (page: Page) => page.locator(".auto-panel");
export const bar = (page: Page) => page.locator(".auto-bar");
/** Where a box is on the canvas, in the canvas's units (what the server keeps). */
export const at = (page: Page, id: string) =>
  node(page, id).evaluate((el) => {
    const m = /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(
      (el as HTMLElement).style.transform,
    );
    return { x: Math.round(Number(m?.[1])), y: Math.round(Number(m?.[2])) };
  });
export const placesOf = async (page: Page, ids: string[]) =>
  Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await at(page, id)] as const)));
/** Opens `name` from the list and waits for its canvas. */
export async function openCanvas(page: Page, name: string, steps: number) {
  const rows = await list(page);
  await rows.getByText(name, { exact: true }).click();
  await expect(nameBox(page)).toHaveValue(name);
  await expect(cards(page)).toHaveCount(steps);
  return rows;
}
/** A person's drag: pressed, moved in small steps over about half a second, let go. */
export async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 25, from.y + ((to.y - from.y) * i) / 25);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
}
export const xy = (p: { x: number; y: number }) => [p.x, p.y] as const;
export async function middle(l: ReturnType<Page["locator"]>) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** The middle of the arrow from step `from` to step `to` on the screen, where a click selects it. */
export const arrowMiddle = (page: Page, from: string, to: string) =>
  page
    .locator(
      `[data-testid^="rf__edge-${from}:"][data-testid*=">${to}:"] .react-flow__edge-interaction`,
    )
    .evaluate((el) => {
      const path = el as SVGPathElement;
      const p = path.getPointAtLength(path.getTotalLength() / 2);
      const m = path.getScreenCTM();
      const s = m ? p.matrixTransform(m) : p;
      return { x: s.x, y: s.y };
    });
/** The arrows of the canvas as "from>to" by step id, sorted. */
export const arrowsSeen = (page: Page) =>
  page.locator(".react-flow__edge").evaluateAll((els) =>
    els
      .map((e) => {
        const id = (e.getAttribute("data-testid") ?? "").replace("rf__edge-", "");
        const [from, to] = id.split(">");
        return `${from?.split(":")[0]}>${to?.split(":")[0]}`;
      })
      .sort(),
  );
export const cardNames = (page: Page) => page.locator(".auto-card-name").allTextContents();
export type Sent = {
  steps: { id: string; name: string; type: string; params: Record<string, unknown> }[];
  arrows: ReturnType<typeof arrow>[];
};
/** The last draft sent of automation `id`. */
export const lastDraft = async (page: Page, id: string) =>
  (await sent(page, `PUT api/agent/automations/${id}/draft `)).at(-1)?.automation as
    | Sent
    | undefined;
/** The boxes sent of automation `id`, one list per request. */
export const layouts = async (page: Page, id: string) =>
  (await sent(page, `PUT api/agent/automations/${id}/layout `)).map(
    (b) => b.places as { step: string; x: number; y: number }[],
  );
/** Once the canvas has stopped moving (a fit is animated). */
export const settled = async (page: Page) => {
  let last: string | null = null;
  await expect
    .poll(
      async () => {
        const now = await page.locator(".auto-flow .react-flow__viewport").getAttribute("style");
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [120] },
    )
    .toBe(true);
};
export const press = (page: Page, keys: string) => page.keyboard.press(keys);
/** The step's view (D, AU-70), its rows of «Parámetros», one of them by its key, one setting of «Ajustes». */
export const view = (page: Page) => page.locator(".auto-view");
export const paramRows = (page: Page) => view(page).locator(".auto-param[data-param]");
export const param = (page: Page, key: string) =>
  view(page).locator(`.auto-param[data-param="${key}"]`);
export const nameIn = (page: Page) => view(page).getByRole("textbox", { name: "Nombre del paso" });
/** Clicks `name` in «Añadir un paso»: the step is added, and opens (AU-65). */
export const pick = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true }).click();
/** Chooses `name` in «Añadir un paso»: the step added opens (AU-65), and Esc closes its view, the step selected. */
export async function choose(page: Page, name: string) {
  await pick(page, name);
  await expect(view(page)).toBeVisible();
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
}
/** Opens step `id` with a double click on its card. */
export async function openStep(page: Page, id: string) {
  await card(page, id).dblclick();
  await expect(view(page)).toHaveAttribute("data-step", id);
}
/** The texts of a select's options. */
export const optionsIn = (l: ReturnType<Page["locator"]>) => l.locator("option").allTextContents();
