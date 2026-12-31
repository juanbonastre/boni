/**
 * A page connected to the automations (docs/automatizaciones.md §5.11, phase F17), as the owner uses it: a page of his
 * spending with the month and the category in two controls, «Calcular», whose automation draws a chart in the page, and
 * «Explicar», whose «Agente» answers in a text of it. What the server decides (which automation a button may start, what
 * it passes, what is kept) is apps/server/src/automations/pages.test.ts's; here, what is seen and what is sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import {
  panel as adding,
  BEFORE,
  lastDraft,
  openCanvas,
  openStep,
  optionsIn,
  param,
  pick,
  salida,
  view,
} from "./automations-kit.ts";
import { elsewhere, type FakePage, type FakeRun, fault, openApp, recorded } from "./fixtures.ts";
import { CATS, F, MOV } from "./money-records.ts";

const [COFFEE] = CATS.map(([id]) => id) as [string];
const CALC = "a_01jx8calc5m7n9q2r4t6v8w0y1";
const TELL = "a_01jx8tell5m7n9q2r4t6v8w0y1";
const MONTH = { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-11" };
const gastos = (over: Record<string, Record<string, unknown>> = {}): FakePage => {
  const p = spending();
  const blocks = (p.spec as { blocks: { id: string }[] }).blocks;
  return { ...p, spec: { version: 1, blocks: blocks.map((b) => over[b.id] ?? b) } };
};
const spending = (): FakePage => ({
  id: "p_gastos",
  title: "Gastos",
  spec: {
    version: 1,
    blocks: [
      MONTH,
      {
        id: "b_cat",
        type: "control",
        name: "Categoría",
        kind: "option",
        collection: MOV,
        field: F.category,
        value: COFFEE,
      },
      {
        id: "b_calcular",
        type: "action",
        label: "Calcular",
        does: "flow",
        flow: CALC,
        inputs: { mes: "$b_mes", categoria: "$b_cat" },
      },
      {
        id: "b_explicar",
        type: "action",
        label: "Explicar",
        does: "flow",
        flow: TELL,
        inputs: { mes: "$b_mes", categoria: "$b_cat" },
      },
      {
        id: "b_grafica",
        type: "graph",
        title: "Gasto por tipo",
        collection: MOV,
        measure: "count",
        groupBy: F.account,
        period: "all",
        shape: "bar",
      },
      { id: "b_texto", type: "text", text: "Lo que dice Boni:" },
      { id: "b_otro", type: "text", text: "Notas mías" },
    ],
  },
});
/** A button as it is added: it opens a form. */
const PLAIN = { id: "b_calcular", type: "action", label: "Calcular", screen: "capture-expense" };
const asks = {
  fields: [
    { key: "mes", name: "Mes", type: "text" },
    { key: "categoria", name: "Categoría", type: "text" },
  ],
  startFrom: ["page"],
};
const chart = {
  as: "chart",
  points: [
    { label: "Fijo", value: 20 },
    { label: "Variable", value: 5.5 },
  ],
  label: { key: "kind", name: "Tipo", type: "select" },
  value: { key: "sum_amount", name: "Importe", type: "money", measure: "sum", unit: "EUR" },
};
/** What a model wrote: painted as it is, never as HTML or Markdown (A-01). */
const SAID =
  "Gastaste **25,50 €** en cafés.\n<img src=x onerror=alert(1)> [aquí](https://ejemplo.example)";
const automation = (
  id: string,
  name: string,
  block: string,
  as: string,
  gives: Partial<FakeRun>,
  over: Record<string, unknown> = {},
) => ({
  id,
  name,
  updated: 1761900000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", asks),
    step("s_01jmostrar", "Mostrar en un bloque", "pageShow", { page: "p_gastos", block, as }),
  ],
  arrows: [arrow("s_inicio", "s_01jmostrar")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jmostrar", x: 300, y: 0 },
  ],
  published: { versions: 1 },
  run: { gives },
  ...over,
});
const calculating = (over: Record<string, unknown> = {}) =>
  automation(
    CALC,
    "Gasto por tipo",
    "b_grafica",
    "chart",
    { shows: [{ block: "b_grafica", content: chart }] },
    over,
  );
const telling = (over: Record<string, unknown> = {}) =>
  automation(
    TELL,
    "Explicar el mes",
    "b_texto",
    "text",
    { shows: [{ block: "b_texto", content: { as: "text", text: SAID } }] },
    over,
  );
const open = (page: Page, over: Record<string, unknown> = {}) =>
  openApp(page, "/?still", {
    money: true,
    pages: [gastos()],
    automations: [calculating(), telling()],
    agent: BEFORE(),
    ...over,
  } as never);
const block = (page: Page, id: string) => page.locator(`.blk[data-block="${id}"]`);
const noted = (page: Page, what: string) =>
  page.evaluate((k) => (window as unknown as Record<string, string[]>)[k] ?? [], what);
/** «Modificar…» of a block, from its handle. */
async function settings(page: Page, id: string) {
  await block(page, id).hover();
  await block(page, id)
    .getByRole("button", { name: /^Mover o modificar/ })
    .click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  return page.locator(".side-panel");
}

test("AU-111 · AU-131 · AU-134 · «Calcular» passes the month and the category and its chart is drawn in the page; «Explicar» answers in a text of it", async ({
  page,
}) => {
  await open(page);
  const graph = block(page, "b_grafica");
  await expect(graph.getByText("Gasto por tipo")).toBeVisible();
  await page.getByRole("button", { name: "Calcular" }).click();
  // Only that button waits (I-15): the page goes on being used, the other button too.
  await expect(block(page, "b_calcular").locator(".decide-btn")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await page.getByRole("button", { name: "Explicar" }).click();
  await expect(block(page, "b_explicar").locator(".decide-btn")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  const drawn = graph.locator(".blk-shown.as-chart");
  await expect(drawn).toContainText("Suma de Importe");
  await expect(drawn).toContainText("Fijo");
  await expect(drawn).toContainText("20,00");
  await expect(drawn.locator(".blk-shown-foot")).toContainText("Gasto por tipo");
  // The answer, under the text's own words, as plain text.
  const said = block(page, "b_texto").locator(".blk-shown-text");
  await expect(said).toHaveText(SAID);
  await expect(said.locator("*")).toHaveCount(0);
  await expect(block(page, "b_texto")).toContainText("Lo que dice Boni:");
  await expect(page.locator('.decide-btn[aria-busy="true"]')).toHaveCount(0);
  // Seen in the page, so nothing else says it, and no conversation is opened for it.
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Boni" })).toHaveCount(0);
  expect((await noted(page, "__pressed")).map((x) => JSON.parse(x))).toEqual([
    { button: "b_calcular", fields: { mes: "2026-11", categoria: COFFEE } },
    { button: "b_explicar", fields: { mes: "2026-11", categoria: COFFEE } },
  ]);
  // Writing in the page never writes the answer into it: the page is as he made it.
  await block(page, "b_otro").locator(".blk-input").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y más");
  await expect
    .poll(async () => {
      const last = (await recorded(page)).requests
        .filter((r) => r.startsWith("PUT api/pages/p_gastos "))
        .at(-1);
      const spec = last ? JSON.parse(last.split(" ").slice(2).join(" ")).spec : { blocks: [] };
      return spec.blocks
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { text: string }) => b.text);
    })
    .toEqual(["Lo que dice Boni:", "Notas mías y más"]);
});

test("AU-134 · a result says when the page's values changed since, a click on it lists no rows, and «Quitar resultado» gives the block its own data back", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Calcular" }).click();
  const shown = block(page, "b_grafica").locator(".blk-shown");
  await expect(shown).toBeVisible();
  await expect(shown.getByText("Con otros valores")).toHaveCount(0);
  await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "comida/super" });
  await expect(shown.getByText("Con otros valores")).toBeVisible();
  await shown.locator(".card-titles").click();
  await expect(page.locator(".side-panel")).toHaveCount(0);
  await shown.getByRole("button", { name: /^Quitar resultado/ }).click();
  await expect(shown).toHaveCount(0);
  await expect(block(page, "b_grafica").locator(".data-blk-chart")).toBeVisible();
  expect(await noted(page, "__shownDropped")).toEqual(["p_gastos/b_grafica"]);
});

test("AU-134 · a page back in front asks for its results only when one changed: put away in another tab, it goes here", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Calcular" }).click();
  const shown = block(page, "b_grafica").locator(".blk-shown");
  await expect(shown).toBeVisible();
  const asked = async (on: string) =>
    (await recorded(page)).requests.filter((r) => r.startsWith(on)).length;
  const RESULTS = "GET api/pages/p_gastos/shown";
  /** The window comes back to the front, and its one question is answered. */
  const answered = async () =>
    (await recorded(page)).answered.filter((r) => r.includes("api/data/changes")).length;
  const front = async () => {
    const before = await answered();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(answered).toBe(before + 1);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
  };
  /** How many times it asked, once it asks no more: the run's end is heard a moment after the press sees it (250 ms). */
  const settled = async () => {
    let last = -1;
    await expect
      .poll(
        async () => {
          const was = last;
          last = await asked(RESULTS);
          return last === was;
        },
        { intervals: [600] },
      )
      .toBe(true);
    return last;
  };
  // The first time learns of the result this page already painted.
  const painted = await settled();
  await front();
  expect(await settled()).toBe(painted + 1);
  await front();
  await front();
  expect(await settled()).toBe(painted + 1);
  await elsewhere(page, "DELETE", `api/pages/p_gastos/shown/b_grafica`);
  await front();
  await expect(shown).toHaveCount(0);
});

test("AU-134 · a number, a bar list and a table take a result too, and one with no row says so", async ({
  page,
}) => {
  const p = gastos();
  const { blocks } = p.spec as { blocks: Record<string, unknown>[] };
  blocks.push(
    {
      id: "b_num",
      type: "number",
      title: "Total",
      collection: MOV,
      measure: "count",
      period: "all",
    },
    {
      id: "b_barras",
      type: "bars",
      title: "Por cuenta",
      collection: MOV,
      measure: "count",
      groupBy: F.account,
      period: "all",
    },
    { id: "b_tabla", type: "database", source: MOV, view: { layout: "table" } },
  );
  const table = {
    as: "table",
    columns: [
      { key: "date", name: "Fecha", type: "date" },
      { key: "title", name: "Concepto", type: "text" },
      { key: "ok", name: "Pagado", type: "checkbox" },
      { key: "amount", name: "Importe", type: "money", unit: "EUR" },
    ],
    rows: [["2026-11-03", "Café <b>solo</b>", true, 2]],
  };
  await open(page, {
    pages: [p],
    automations: [
      calculating({
        run: {
          gives: {
            shows: [
              {
                block: "b_num",
                content: {
                  as: "number",
                  value: 25.5,
                  of: { key: "a", type: "money", unit: "EUR" },
                },
              },
              { block: "b_barras", content: chart },
              { block: "b_tabla", content: table },
              { block: "b_grafica", content: { as: "chart", points: [] } },
            ],
          },
        },
      }),
      telling(),
    ],
  });
  await page.getByRole("button", { name: "Calcular" }).click();
  await expect(block(page, "b_num").locator(".kpi-value")).toHaveText(/25,50\s€/);
  await expect(block(page, "b_barras").locator(".blk-shown .barlist")).toContainText("Variable");
  const cells = block(page, "b_tabla").locator(".blk-shown-table td");
  await expect(cells).toHaveText(["3 nov 2026", "Café <b>solo</b>", "Sí", /2,00\s€/]);
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Sin datos");
});

test("AU-131 · a button says why its automation did not start, and what failed once it ran, with «Ver»", async ({
  page,
}) => {
  await open(page, {
    automations: [
      calculating({ published: { versions: 1, enabled: false } }),
      telling({
        run: {
          gives: {
            state: "failed",
            error: {
              step: "s_01jmostrar",
              message: "x",
              people: { code: "show.noBlock", param: "block" },
            },
          },
        },
      }),
    ],
  });
  await page.getByRole("button", { name: "Calcular" }).click();
  await expect(page.locator(".toast")).toContainText("Automatización apagada");
  await page.getByRole("button", { name: "Explicar" }).click();
  await expect(page.locator(".toast")).toContainText("Explicar: El bloque ya no está en la página");
  await page.locator(".toast").getByRole("button", { name: "Ver" }).click();
  await expect(page.locator(".auto-head")).toBeVisible();
  await expect(page.getByText("Botón «Explicar» de «Gastos»").first()).toBeVisible();
});

test("AU-132 · AU-133 · a button's panel lists the automations open to pages, fills their fields from the controls, says and outlines what it acts on, and makes a new one from the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos({ b_calcular: PLAIN })] });
  const side = await settings(page, "b_calcular");
  await side.getByRole("combobox", { name: "Hace" }).selectOption({ label: "Automatización" });
  const starts = side.getByRole("combobox", { name: "Automatización" });
  await expect(starts).toBeVisible();
  await starts.selectOption({ label: "Gasto por tipo" });
  await expect(side.getByRole("combobox", { name: "Mes" })).toHaveValue("$b_mes");
  await expect(side.getByRole("combobox", { name: "Categoría" })).toHaveValue("$b_cat");
  await expect(side.locator(".acts-on li")).toHaveText(["Gasto por tipo"]);
  await expect(block(page, "b_grafica")).toHaveClass(/acted-on/);
  await side.locator(".acts-on").getByRole("button", { name: "Gasto por tipo" }).click();
  await expect(block(page, "b_grafica")).toBeInViewport();
  await starts.selectOption({ label: "Explicar el mes" });
  await expect(side.locator(".acts-on li")).toHaveText(["Lo que dice Boni:"]);
  await expect(block(page, "b_texto")).toHaveClass(/acted-on/);
  await expect(block(page, "b_grafica")).not.toHaveClass(/acted-on/);
  // «Nueva automatización»: open to the pages, asking for what the two controls hold, and its editor opens.
  await side.getByRole("button", { name: "Nueva automatización" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
    "Calcular",
  );
  await openStep(
    page,
    await page.locator(".auto-card").first().getAttribute("data-step").then(String),
  );
  await expect(param(page, "startFrom").getByRole("checkbox", { name: "Páginas" })).toBeChecked();
  await expect(param(page, "startFrom")).toContainText("Botón «Calcular» de «Gastos»");
  await expect(param(page, "fields")).toContainText("Mes");
  await expect(param(page, "fields")).toContainText("Categoría");
  await param(page, "startFrom")
    .getByRole("button", { name: "Botón «Calcular» de «Gastos»" })
    .click();
  // Back in the page, the button names it, says it is not published and keeps it while its name changes.
  const again = await settings(page, "b_calcular");
  await expect(
    again.getByRole("combobox", { name: "Automatización" }).locator("option:checked"),
  ).toHaveText("Calcular · sin publicar");
  await again.getByRole("textbox", { name: "Nombre" }).fill("Calcular ya");
  await expect(
    again.getByRole("combobox", { name: "Automatización" }).locator("option:checked"),
  ).toHaveText("Calcular · sin publicar");
  await page.getByRole("button", { name: "Calcular ya" }).click();
  await expect(page.locator(".toast")).toContainText("Automatización sin publicar");
});

test("AU-133 · with no automation to choose, the button waits in its panel, the page unsaved with it, until one is made", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos({ b_calcular: PLAIN })], automations: [] });
  const side = await settings(page, "b_calcular");
  await side.getByRole("combobox", { name: "Hace" }).selectOption({ label: "Automatización" });
  await expect(side.getByRole("combobox", { name: "Hace" })).toHaveValue("flow");
  const saves = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/pages/p_gastos "));
  expect(await saves()).toEqual([]);
  await side.getByRole("button", { name: "Nueva automatización" }).click();
  await expect(page.locator(".auto-head")).toBeVisible();
  await expect.poll(async () => (await saves()).length).toBe(1);
  expect((await saves())[0]).toContain('"does":"flow","flow":"a_01jejemplo');
});

test("AU-130 · AU-134 · «Mostrar en un bloque» chooses a page and one of its blocks by name, with what that block takes, and a test says what it would show", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Two texts with the same words are told apart.
  const same = { id: "b_otro", type: "text", text: "Lo que dice Boni:" };
  const own = calculating({
    steps: [step("s_inicio", "Disparado por el usuario", "manual", asks)],
    arrows: [],
    places: [{ step: "s_inicio", x: 0, y: 0 }],
    published: undefined,
    test: {
      steps: {},
    },
  });
  await open(page, { pages: [gastos({ b_otro: same })], automations: [own] });
  await openCanvas(page, "Gasto por tipo", 1);
  await page.locator(".auto-card").first().hover();
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(adding(page).getByRole("heading", { name: "Actuar en una página" })).toBeVisible();
  await pick(page, "Mostrar en un bloque");
  const where = param(page, "page").getByRole("combobox");
  const what = param(page, "block").getByRole("combobox");
  await expect(what).toBeDisabled();
  await where.selectOption({ label: "Gastos" });
  await expect
    .poll(() => optionsIn(what))
    .toEqual(["Elegir…", "Gasto por tipo", "Lo que dice Boni:", "Lo que dice Boni: 2"]);
  await what.selectOption({ label: "Lo que dice Boni: 2" });
  await expect(param(page, "text")).toBeVisible();
  await expect(param(page, "value")).toHaveCount(0);
  await what.selectOption({ label: "Gasto por tipo" });
  await expect(param(page, "text")).toHaveCount(0);
  await expect(param(page, "label")).toBeVisible();
  await expect(param(page, "value")).toBeVisible();
  await expect
    .poll(async () => (await lastDraft(page, CALC))?.steps.at(-1)?.params)
    .toEqual({ page: "p_gastos", block: "b_grafica", as: "chart" });
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(page.locator(".auto-card").last()).toContainText("Gastos · Gasto por tipo");
});

test("AU-134 · a test of «Mostrar en un bloque» says what it would show, and shows nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, {
    automations: [
      calculating({
        test: {
          steps: {
            s_inicio: { state: "done", rows: {} },
            s_01jmostrar: {
              state: "done",
              rows: {},
              shown: { page: "p_gastos", block: "b_grafica", content: chart, shown: false },
            },
          },
          kept: Date.now(),
        },
      }),
    ],
  });
  await openCanvas(page, "Gasto por tipo", 2);
  await openStep(page, "s_01jmostrar");
  const out = salida(page).getByRole("region", { name: "Mostraría en «Gasto por tipo»" });
  await expect(out.getByRole("listitem")).toHaveText([/Fijo: 20,00\s€/, /Variable: 5,50\s€/]);
});

test("AU-111 · with a server from before it nothing of it is offered, and a flow's button is as it was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { beforePages: true });
  await expect(block(page, "b_grafica").locator(".data-blk-chart")).toBeVisible();
  const side = await settings(page, "b_calcular");
  await expect(side.getByRole("combobox", { name: "Automatización" })).toBeVisible();
  await expect(side.getByRole("button", { name: "Nueva automatización" })).toHaveCount(0);
  await openCanvas(page, "Explicar el mes", 2);
  await page.locator(".auto-card").first().hover();
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(adding(page).getByRole("heading", { name: "Usar IA" })).toBeVisible();
  await expect(adding(page).getByRole("heading", { name: "Actuar en una página" })).toHaveCount(0);
});

test("AU-131 · a press the server refuses and one that never leaves are said, and the button can be pressed again", async ({
  page,
}) => {
  await open(page);
  const calc = page.getByRole("button", { name: "Calcular" });
  const toast = page.locator(".toast");
  const waits = page.locator('.decide-btn[aria-busy="true"]');
  await fault(page, { on: "POST api/agent/press", status: 500, error: "disk" });
  await calc.click();
  await expect(toast).toBeVisible();
  await expect(waits).toHaveCount(0);
  await fault(page, null);
  // Without a connection nothing starts, and it says so.
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await calc.click();
  await expect(toast).toContainText("Sin conexión");
  await expect(waits).toHaveCount(0);
  expect(await noted(page, "__pressed")).toEqual([]);
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = false;
  });
  await calc.click();
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo");
  await expect(waits).toHaveCount(0);
  // «Quitar resultado» the server did not do: the result is there again, and why is said.
  await fault(page, { on: "DELETE api/pages/p_gastos/shown", status: 500, error: "disk" });
  await block(page, "b_grafica")
    .getByRole("button", { name: /^Quitar resultado/ })
    .click();
  await expect(toast).toContainText("No se ha podido: el servidor de Boni ha fallado");
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo");
});

test("AU-131 · a button pressed on a page that changed elsewhere, or whose change is not saved, starts nothing and says it; pressed again on what he sees, it starts (task 252)", async ({
  page,
}) => {
  await open(page);
  const calc = page.getByRole("button", { name: "Calcular" });
  const toast = page.locator(".toast");
  const month = block(page, "b_mes").locator("input");
  await expect(month).toHaveValue("2026-11");
  // Another device puts another month, and this window has not heard of it.
  const { spec } = gastos({ b_mes: { ...MONTH, value: "2026-05" } });
  await elsewhere(page, "PUT", "api/pages/p_gastos", { spec });
  await calc.click();
  await expect(toast).toContainText("la página había cambiado en otro sitio");
  await expect(month).toHaveValue("2026-05");
  expect(await noted(page, "__pressed")).toEqual([]);
  await calc.click();
  await expect.poll(() => noted(page, "__pressed")).toHaveLength(1);
  await expect(page.locator('.decide-btn[aria-busy="true"]')).toHaveCount(0);
  // The server does not take his change: what it keeps is not what he sees.
  await fault(page, { on: "PUT api/pages/p_gastos", status: 500, error: "disk" });
  await month.fill("2026-06");
  await calc.click();
  await expect(toast).toContainText("la página tiene cambios sin guardar");
  await expect(month).toHaveValue("2026-06");
  expect(await noted(page, "__pressed")).toHaveLength(1);
});

test("AU-131 · with the connection lost while it runs the button stops waiting and says so; the run goes on, and its result shows on coming back", async ({
  page,
}) => {
  await open(page);
  const net = (off: boolean) =>
    page.evaluate((v) => {
      (window as unknown as { __offline: boolean }).__offline = v;
    }, off);
  await page.getByRole("button", { name: "Calcular" }).click();
  await expect.poll(() => noted(page, "__pressed")).toHaveLength(1);
  await net(true);
  await expect(page.locator(".toast")).toContainText("Sin conexión", { timeout: 30_000 });
  await expect(page.locator('.decide-btn[aria-busy="true"]')).toHaveCount(0);
  await net(false);
  // Pressed again while the first is on its way, it says that one is running and waits for it.
  await page.getByRole("button", { name: "Calcular" }).click();
  await expect(page.locator(".toast")).toContainText("Ya está en ejecución");
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo", {
    timeout: 20_000,
  });
  expect(await noted(page, "__pressed")).toHaveLength(1);
});

test("AU-131 · an automation deleted, or its block taken away, in another tab: the press says it and starts nothing", async ({
  page,
}) => {
  const p = gastos();
  const { blocks } = p.spec as { blocks: { id: string }[] };
  await open(page, {
    // The text «Explicar» shows in is gone from the page.
    pages: [{ ...p, spec: { version: 1, blocks: blocks.filter((b) => b.id !== "b_texto") } }],
  });
  await page.getByRole("button", { name: "Explicar" }).click();
  await expect(page.locator(".toast")).toContainText("El bloque ya no está en la página");
  await expect(page.locator(".toast").getByRole("button", { name: "Ver" })).toBeVisible();
  // The panel is open when another tab deletes the one it names: it is kept, and pressing it says so.
  const side = await settings(page, "b_calcular");
  await expect(side.locator(".acts-on li")).toHaveText(["Gasto por tipo"]);
  const gone = await page.evaluate(async (path) => {
    const app = window as unknown as {
      boniDesktop: { request(m: string, p: string): Promise<{ status: number }> };
    };
    return (await app.boniDesktop.request("DELETE", path)).status;
  }, `api/agent/automations/${CALC}`);
  expect(gone).toBe(200);
  await side.getByRole("textbox", { name: "Nombre" }).fill("Calcular ya");
  await page.getByRole("button", { name: "Calcular ya" }).click();
  await expect(page.locator(".toast")).toContainText("La automatización ya no existe");
  expect(await noted(page, "__pressed")).toEqual([]);
});

test("AU-132 · AU-134 · reloaded right after choosing, the button's automation and the step's block are kept; and Ctrl+Z in the canvas gives the step its block back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { sharedPages: true });
  const side = await settings(page, "b_calcular");
  const starts = side.getByRole("combobox", { name: "Automatización" });
  await starts.selectOption({ label: "Explicar el mes" });
  await page.reload();
  await settings(page, "b_calcular");
  await expect(starts.locator("option:checked")).toHaveText("Explicar el mes");
  await openCanvas(page, "Gasto por tipo", 2);
  await openStep(page, "s_01jmostrar");
  await param(page, "block").getByRole("combobox").selectOption({ label: "Notas mías" });
  await page.keyboard.press("Escape");
  if (await view(page).count()) await page.keyboard.press("Escape");
  const last = page.locator(".auto-card").last();
  await expect(last).toContainText("Gastos · Notas mías");
  await page.keyboard.press("Control+z");
  await expect(last).toContainText("Gastos · Gasto por tipo");
});

test("AU-111 · AU-134 · the editor in English says who may start it and what the step shows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { language: "en" });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText("Gasto por tipo", { exact: true }).click();
  await openStep(page, "s_inicio");
  await expect(param(page, "startFrom")).toContainText("Can be started from");
  await expect(param(page, "startFrom")).toContainText("Started from your pages by");
  await page.keyboard.press("Escape");
  await openStep(page, "s_01jmostrar");
  await expect(param(page, "page")).toContainText("Page");
  await expect(param(page, "label")).toContainText("Label");
});

test("AU-133 · «Nueva automatización» the server does not make leaves the button as it was, and says so", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const side = await settings(page, "b_calcular");
  await fault(page, { on: "POST api/agent/automations", status: 500, error: "disk" });
  const make = side.getByRole("button", { name: "Nueva automatización" });
  await make.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(make).toBeEnabled();
  await expect(
    side.getByRole("combobox", { name: "Automatización" }).locator("option:checked"),
  ).toHaveText("Gasto por tipo");
});

test("AU-132 · AU-134 · with the keyboard: Esc closes the button's panel and its outline, Ctrl+Z gives the button back its automation and leaves the result, and «Quitar resultado» keeps the focus in its block", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.getByRole("button", { name: "Calcular" }).click();
  const shown = block(page, "b_grafica").locator(".blk-shown");
  await expect(shown).toBeVisible();
  const side = await settings(page, "b_calcular");
  await side
    .getByRole("combobox", { name: "Automatización" })
    .selectOption({ label: "Explicar el mes" });
  await expect(block(page, "b_texto")).toHaveClass(/acted-on/);
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await expect(page.locator(".acted-on")).toHaveCount(0);
  await page.locator(".page-title, h1").first().click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await settings(page, "b_calcular");
  await expect(
    side.getByRole("combobox", { name: "Automatización" }).locator("option:checked"),
  ).toHaveText("Gasto por tipo");
  await expect(shown).toContainText("Fijo");
  await page.keyboard.press("Escape");
  // From the automation's name, Tab goes to «Quitar resultado»; Enter puts it away.
  await shown.getByRole("button", { name: "Gasto por tipo", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(shown.getByRole("button", { name: /^Quitar resultado/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(shown).toHaveCount(0);
  await expect(block(page, "b_grafica").locator(".blk-handle button")).toBeFocused();
});

test("AU-134 · more rows than a block shows are said, amounts of several currencies have no total, and all of it is in English too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const many = {
    ...chart,
    value: { key: "a", name: "Importe", type: "money" },
    came: 350,
  };
  await open(page, {
    language: "en",
    automations: [
      calculating({ run: { gives: { shows: [{ block: "b_grafica", content: many }] } } }),
      telling({ published: { versions: 1, enabled: false } }),
    ],
  });
  await page.getByRole("button", { name: "Calcular" }).click();
  const shown = block(page, "b_grafica").locator(".blk-shown");
  await expect(shown.locator(".blk-shown-foot")).toContainText("200 of 350");
  await expect(shown.locator(".card-total")).toHaveCount(0);
  await expect(shown.getByRole("button", { name: /^Remove the result/ })).toBeVisible();
  await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "comida/super" });
  await expect(shown.getByText("With other values")).toBeVisible();
  await page.getByRole("button", { name: "Explicar" }).click();
  await expect(page.locator(".toast")).toContainText("Automation turned off");
  await block(page, "b_calcular").hover();
  await block(page, "b_calcular").locator(".blk-handle").click();
  await page.getByRole("menuitem").filter({ hasText: /…$/ }).first().click();
  const side = page.locator(".side-panel");
  await expect(side.getByText("Acts on")).toBeVisible();
  await expect(side.getByRole("button", { name: "New automation" })).toBeVisible();
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-131 · an automation that asks says it waits; «Ver» opens its question, answered there, and Back returns to the page (task 301)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const until = Date.now() + 20 * 3_600_000;
    await open(page, {
      automations: [
        calculating({
          run: {
            gives: {
              state: "waiting",
              until,
              asks: [
                {
                  step: "s_01jmostrar",
                  answer: "yesNo",
                  until,
                  mayAnswer: true,
                  questions: [{ text: "¿Cuento también los fijos?", options: [], answered: false }],
                },
              ],
            },
          },
        }),
        telling(),
      ],
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    await page.getByRole("button", { name: "Calcular" }).tap();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Calcular: Esperando respuesta");
    await toast.getByRole("button", { name: "Ver" }).tap();
    const question = page.locator(".auto-run-asks .auto-ask-question");
    await expect(question).toContainText("¿Cuento también los fijos?");
    await expect(question).toBeInViewport();
    await page.screenshot({ path: "e2e-boni/screenshots/page-automation-asks-phone.png" });
    await question.getByRole("button", { name: "Sí", exact: true }).tap();
    await question.getByRole("button", { name: "Enviar" }).tap();
    await expect(question.locator(".auto-ask-done")).toHaveText("Respondida");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Calcular" })).toBeVisible();
  });
  test("AU-131 · AU-134 · both buttons are pressed with a finger and their results read whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const wide = {
      as: "text",
      text: `Uno ${"muylargo".repeat(12)} y ${"palabras de verdad ".repeat(20)}`,
    };
    await open(page, {
      automations: [
        calculating({
          run: { gives: { shows: [{ block: "b_grafica", content: { ...chart, came: 350 } }] } },
        }),
        telling({ run: { gives: { shows: [{ block: "b_texto", content: wide }] } } }),
      ],
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    await page.getByRole("button", { name: "Calcular" }).tap();
    await page.getByRole("button", { name: "Explicar" }).tap();
    await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo");
    await expect(block(page, "b_texto").locator(".blk-shown-text")).toContainText("palabras");
    // Changed since, its foot goes in two lines rather than lose the automation's name or «×».
    await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "comida/super" });
    const foot = block(page, "b_grafica").locator(".blk-shown-foot");
    await expect(foot).toContainText("Con otros valores");
    expect(
      await foot
        .getByRole("button", { name: "Gasto por tipo", exact: true })
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientWidth > 40),
    ).toBe(true);
    for (const id of ["b_grafica", "b_texto"]) {
      const out = await block(page, id)
        .locator(".blk-shown")
        .evaluate((el) => {
          const w = document.documentElement.clientWidth;
          return [el, ...el.querySelectorAll(".blk-shown-foot > *, .blk-shown-text")]
            .map((x) => x.getBoundingClientRect())
            .filter((r) => r.right > w + 0.5 || r.left < -0.5).length;
        });
      expect(out, id).toBe(0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });
});
