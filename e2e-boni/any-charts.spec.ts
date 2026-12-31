import { expect, type Page, test } from "@playwright/test";
import { type FakePage, openApp, openInTree, recorded } from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";

/**
 * «Nueva gráfica» of any collection (D-178, docs/clases.md §6, step 3e): chosen first, its columns are what the chart may
 * show. The stand-in server counts them with the server's own engine (chart-engine.ts) over «Libros».
 */
const PAGE: FakePage = {
  id: "p_lec",
  title: "Lecturas",
  spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "" }] },
};
/** The same page with the chart in it. */
const SHOWN: FakePage = {
  ...PAGE,
  spec: { version: 1, blocks: [{ id: "b1", type: "chart", chart: "c_lib" }] },
};
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith(start))
    .map((r) => JSON.parse(r.slice(r.indexOf("{"))) as Record<string, unknown>);
const editor = (page: Page) => page.locator(".side-panel");
const pick = async (page: Page, row: string, option: string) => {
  await editor(page)
    .locator(".opt-row", { has: page.getByText(row, { exact: true }) })
    .getByRole("button")
    .click();
  await editor(page).getByRole("menuitem", { name: option, exact: true }).click();
};
/** From the page, by its name in the «/» menu. */
const newChart = async (page: Page) => {
  await openInTree(page, "Lecturas");
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/gráfica para", { delay: 20 });
  await expect(page.locator(".slash-menu")).toBeVisible();
  await page.keyboard.press("Enter");
};
const PAGES_BY_STATE = {
  id: "c_lib",
  title: "Páginas por estado",
  kind: "hbar",
  collection: "t_libro",
  measure: "sum:f_paginas",
  x: { field: "f_estado", granularity: null },
  split: null,
  period: { kind: "all" },
  filters: [],
  compare: "none",
  top: null,
  sort: "auto",
  drilldown: false,
  home: true,
  color: "#34d399",
};

test("D-178 · from a page, a chart of any collection: chosen first, its columns are what it may show; a bar opens the rows it counts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: [PAGE], charts: [], money: true });
  await newChart(page);
  const panel = editor(page);
  const collection = panel.getByLabel("Colección");
  await expect(collection).toHaveValue("");
  await expect(panel.getByRole("alert")).toHaveText("Elige una colección");
  await expect(panel.getByText("Qué mostrar")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Crear gráfica" })).toBeDisabled();
  // The money's own chart is one of the list, by the name of its collection.
  await expect(collection.locator("option", { hasText: "Gastos e ingresos (" })).toHaveCount(1);

  await collection.selectOption({ label: "Libros" });
  await panel.getByLabel("Título").fill("Páginas por estado");
  await panel.getByRole("radio", { name: "Barras horizontales" }).click();
  await pick(page, "Agrupar por", "Estado");
  await pick(page, "Qué mostrar", "Suma de Páginas");
  await pick(page, "Periodo", "Todo");
  await expect(panel.getByText("Al tocar un punto, ver su detalle")).toHaveCount(0);
  await panel.getByRole("button", { name: "Añadir filtro" }).click();
  await panel.getByRole("menuitem", { name: "Páginas", exact: true }).click();
  await expect(panel.getByRole("button", { name: "mayor o igual que" })).toBeVisible();
  await panel.locator(".filter").getByLabel("Páginas").fill("100");
  await page.screenshot({ path: `${SHOTS}/any-chart-editor.png` });
  await panel.getByRole("button", { name: "Crear gráfica" }).click();
  await expect(page.locator(".toast")).toHaveText("Gráfica guardada");
  expect((await sent(page, "POST api/v1/charts {"))[0]).toMatchObject({
    collection: "t_libro",
    measure: "sum:f_paginas",
    x: { field: "f_estado" },
    filters: [{ field: "f_paginas", op: "gte", values: [100] }],
  });
  const card = page.locator(".chart-card", { hasText: "Páginas por estado" });
  await expect(card).toContainText("Leyendo");
  await card.locator(".chart svg").getByText("Leyendo").click();
  await expect(editor(page).locator(".rows-panel-row")).toHaveCount(1);
  await expect(editor(page).locator(".rows-panel-count")).toContainText("Libros · Leyendo");
});

test("D-178 · the money's chart is still made, choosing it: it is of no collection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: [PAGE], money: true });
  await newChart(page);
  const collection = editor(page).getByLabel("Colección");
  await collection.selectOption({
    label: (await collection.locator("option", { hasText: "Gastos e ingresos" }).textContent())!,
  });
  await expect(editor(page).getByRole("button", { name: "Qué mostrar: Gasto" })).toBeVisible();
  await expect(editor(page).getByText("Al tocar un punto, ver su detalle")).toBeVisible();
  await editor(page).getByRole("button", { name: "Crear gráfica" }).click();
  await expect
    .poll(async () => (await sent(page, "POST api/v1/charts {"))[0])
    .toMatchObject({ collection: null, measure: "spending" });
});

test("D-178 · with a server from before, the editor is the money's, as it was", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: [PAGE], noAnyCharts: true });
  await newChart(page);
  await expect(editor(page).getByRole("button", { name: "Qué mostrar: Gasto" })).toBeVisible();
  await expect(editor(page).getByLabel("Colección")).toHaveCount(0);
  await expect(editor(page).getByRole("button", { name: "Crear gráfica" })).toBeEnabled();
});

for (const [language, said, gone] of [
  ["es", "Falta una columna o una opción que usa esta gráfica", "Ya no está"],
  ["en", "A column or an option this chart uses is gone", "No longer there"],
] as const)
  test(`D-178 · a chart whose column went says so, in its card and in the editor, with no old numbers (${language})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const spec = { ...PAGES_BY_STATE, x: { field: "f_vieja", granularity: null } };
    await openApp(page, "/?still", { charts: [spec], language, pages: [SHOWN] });
    await openInTree(page, "Lecturas");
    const card = page.locator(".chart-card", { hasText: "Páginas por estado" });
    await expect(card.locator(".card-empty")).toContainText(said);
    await expect(card.locator(".chart svg")).toHaveCount(0);
    await card.hover();
    await card.locator(".card-controls button").last().click();
    await page.getByRole("menuitem", { name: /^Edit/ }).click();
    await expect(editor(page).getByRole("button", { name: new RegExp(gone) })).toBeVisible();
  });

test("D-178 · a chart whose day went keeps the rest as it was, and which day counts is chosen again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const spec = {
    ...PAGES_BY_STATE,
    kind: "bar",
    date: "f_vieja",
    x: { field: "date", granularity: "month" },
    period: { kind: "last_months", months: 12 },
  };
  await openApp(page, "/?still", { charts: [spec], pages: [SHOWN] });
  await openInTree(page, "Lecturas");
  const card = page.locator(".chart-card", { hasText: "Páginas por estado" });
  await expect(card.locator(".card-empty")).toContainText("Falta una columna");
  await card.hover();
  await card.locator(".card-controls button").last().click();
  await page.getByRole("menuitem", { name: /^Edit/ }).click();
  await pick(page, "Fecha que cuenta", "Terminado");
  await expect(card.locator(".chart svg")).toBeVisible();
  await editor(page).getByRole("button", { name: "Guardar" }).click();
  await expect
    .poll(async () => (await sent(page, "PUT api/v1/charts/c_lib {"))[0])
    .toMatchObject({ x: spec.x, period: spec.period, date: null });
});

test("D-178 · a sum of a collection's going up is neither good news nor bad: it has no colour of the money's", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: [SHOWN],
    charts: [
      {
        ...PAGES_BY_STATE,
        kind: "number",
        x: null,
        period: { kind: "this_month" },
        compare: "previous_period",
      },
    ],
  });
  await openInTree(page, "Lecturas");
  const card = page.locator(".chart-card", { hasText: "Páginas por estado" });
  await expect(card.locator(".number-big")).toBeVisible();
  await expect(card.locator(".number-delta.good, .number-delta.bad")).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  test("D-178 · a new account starts with no chart, and makes its first of a collection that has no day", async ({
    page,
  }) => {
    await openApp(page, "/?still", { charts: [] });
    await expect(page.getByText("Todavía no tienes ninguna gráfica.")).toBeVisible();
    await page.getByRole("button", { name: "Nueva gráfica" }).tap();
    const sheet = page.locator(".m-sheet");
    await expect(sheet.locator(".m-preview")).toContainText("Elige una colección");
    await sheet.getByLabel("Colección").selectOption({ label: "Documentos" });
    // With no day in it, there is no period: all of it counts.
    await expect(sheet.getByRole("heading", { name: "Eje X" })).toBeVisible();
    await expect(sheet.getByText("Periodo", { exact: true })).toHaveCount(0);
    await sheet.getByLabel("Colección").selectOption({ label: "Libros" });
    await expect(sheet.getByText("Periodo", { exact: true }).first()).toBeVisible();
    await expect(sheet.locator(".m-preview .chart svg")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `${SHOTS}/phone-any-chart.png` });
    await sheet.getByRole("button", { name: "Crear" }).tap();
    await expect(page.locator(".m-chart-row", { hasText: "Nueva gráfica" })).toBeVisible();
  });

  test("D-178 · a chart of a collection with no day has no periods to tap", async ({ page }) => {
    const { x: _x, ...rest } = PAGES_BY_STATE;
    const papers = {
      ...rest,
      id: "c_papeles",
      collection: "t_private_documentos",
      measure: "rows",
      kind: "number",
      title: "Papeles",
    };
    await openApp(page, "/?still", { charts: [papers, { ...PAGES_BY_STATE }] });
    await page.locator(".m-chart-row", { hasText: "Papeles" }).tap();
    await expect(page.locator(".m-chart-screen .number-big")).toBeVisible();
    await expect(page.locator(".m-periods")).toHaveCount(0);
    await page.getByRole("button", { name: "Volver" }).tap();
    await page.locator(".m-chart-row", { hasText: "Páginas por estado" }).tap();
    await expect(page.locator(".m-periods").getByRole("radio", { name: "Todo" })).toBeVisible();
  });
});
