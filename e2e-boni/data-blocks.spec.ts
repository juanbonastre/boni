import { expect, type Locator, type Page, test } from "@playwright/test";
import { TEXT_REPLY } from "./agent-scenarios.ts";
import { type FakePage, fault, openApp, openInTree, recorded } from "./fixtures.ts";
import { F, MOV, type MoneyEdits, moneyEngine } from "./money-records.ts";

/**
 * A page's numbers and charts as they are used (task 213): «Desde siempre» counts every row and says how many have no
 * date; a chart on its own is drawn; a period control and a chart's own controls fit their boxes; what is edited in a
 * collection here changes the numbers and the charts that count it, with no reload. The movements are the year of
 * money-records.ts, counted with the real engine.
 */
const today = () => new Date().toISOString().slice(0, 10);
const nf = (lang = "es-ES") =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: 2, useGrouping: "always" });
const MOVEMENT = (n: number) => `e_01m6mv${String(n).padStart(6, "0")}`;
const count = { id: "b_n", type: "number", title: "Cuántos", collection: MOV, measure: "count" };
const total = { ...count, id: "b_total", title: "Gastado", measure: "sum", field: F.amount };
const table = { id: "b_tabla", type: "database", source: MOV, view: { layout: "table" } };
const pageOf = (id: string, title: string, ...blocks: Record<string, unknown>[]): FakePage => ({
  id,
  title,
  spec: { version: 1, blocks },
});
const kpi = (page: Page, id: string) => page.locator(`[data-block="${id}"] .kpi-value`);
const asks = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start)).length;
const boxOf = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};

test("«Desde siempre» counts every row and a chart over time says how many have no date; «Fecha que cuenta» names the date it goes by", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const rows = (moneyEngine("list", MOV, today()) as { rows: unknown[] }).rows.length;
  const moneyEdits: MoneyEdits = {
    [MOVEMENT(0)]: { [F.date]: null },
    [MOVEMENT(1)]: { [F.date]: null },
    [MOVEMENT(2)]: { [F.date]: `${Number(today().slice(0, 4)) + 1}-12-31` },
  };
  const blocks = [
    { ...count, period: "all" },
    { ...count, id: "b_chart", type: "graph", shape: "bar", groupBy: "@month", period: "all" },
  ];
  await openApp(page, "/?still", { money: true, moneyEdits, pages: [pageOf("p", "P", ...blocks)] });
  await expect(kpi(page, "b_n")).toHaveText(nf().format(rows));
  await expect(page.locator('[data-block="b_n"] .kpi-note')).toHaveText("Desde siempre");
  await expect(page.locator('[data-block="b_chart"] .card-sub')).toHaveText(
    "Desde siempre · 2 sin fecha",
  );

  const blk = page.locator('[data-block="b_n"]');
  await blk.hover();
  await blk.getByRole("button", { name: /^Mover o modificar/ }).click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  await page.getByRole("button", { name: "Solo algunas filas" }).click();
  const date = page.getByRole("combobox", { name: "Fecha que cuenta" });
  await expect(date.locator("option:checked")).toHaveText("Fecha");

  await openApp(page, "/?still", {
    money: true,
    moneyEdits,
    language: "en",
    pages: [pageOf("p", "P", ...blocks)],
  });
  await expect(page.locator('[data-block="b_chart"] .card-sub')).toHaveText(
    "All time · 2 without a date",
  );
});

for (const [size, language, note] of [
  ["a computer", "es", "Desde siempre · sin contar 2 en otra moneda"],
  ["a phone", "en", "All time · 2 in another currency not counted"],
] as const)
  test.describe(`on ${size}`, () => {
    if (size === "a phone")
      test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test(`task 277 · a number says the currency most of its rows are in, and how many it leaves out for being in another, on ${size}`, async ({
      page,
    }) => {
      const dollars = (n: number) => ({ [F.amount]: -n, [F.currency]: "USD" });
      const moneyEdits: MoneyEdits = { [MOVEMENT(0)]: dollars(10), [MOVEMENT(1)]: dollars(20) };
      const all = { ...total, period: "all" };
      const bars = { ...all, id: "b_bars", type: "bars", groupBy: F.category };
      const pages = [pageOf("p", "P", all, bars)];
      await openApp(page, "/?still", { money: true, moneyEdits, language, pages });
      if (size === "a phone") await page.getByText("P", { exact: true }).first().tap();
      await expect(kpi(page, "b_total")).toContainText("€");
      await expect(page.locator('[data-block="b_total"] .kpi-note')).toHaveText(note);
      await expect(page.locator('[data-block="b_bars"] .data-blk-bars > p')).toHaveText(note);
    });
  });

test("task 228 · a number says its name and its value, and opens the rows it counts with the keyboard alone, as with a click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  for (const language of ["es", "en"] as const) {
    await openApp(page, "/?still", {
      money: true,
      language,
      pages: [pageOf("p", "P", { ...count, bg: true, period: "all" })],
    });
    const block = page.locator('[data-block="b_n"]');
    await expect(block.locator(".kpi-value")).not.toHaveText("—");
    const total = await block.locator(".kpi-value").innerText();
    const since = language === "es" ? "Desde siempre" : "All time";
    const number = block.getByRole("button", { name: `Cuántos ${total} ${since}`, exact: true });
    // From the block's menu, the stop of Tab before it.
    await block.locator(".blk-handle button").focus();
    await page.keyboard.press("Tab");
    await expect(number).toBeFocused();
    await page.screenshot({ path: `e2e-boni/screenshots/number-focus-${language}.png` });
    // As wide as its block, as it was before it was a button.
    expect((await boxOf(number)).width).toBeCloseTo((await boxOf(block)).width, 0);
    await page.keyboard.press("Enter");
    // Its rows, as many as it says; closed with Esc, the keyboard goes on from the number.
    const panel = page.locator(".side-panel");
    const rows = `Movimientos · ${total} ${language === "es" ? "filas" : "rows"}`;
    await expect(panel).toContainText(rows);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(number).toBeFocused();
    await number.click();
    await expect(panel).toContainText(rows);
    await page.keyboard.press("Escape");
    // The server failing, and no connection: the panel says it, and Esc still goes back to the number.
    for (const [way, says] of [
      [
        { status: 500, error: "disk" },
        language === "es" ? "el servidor de Boni ha fallado" : "the Boni server failed",
      ],
      [{ cutAfter: 100 }, language === "es" ? "Sin conexión" : "Offline"],
    ] as const) {
      await fault(page, { on: "POST api/data/blocks/rows", ...way });
      await number.press("Enter");
      await expect(panel).toContainText(says);
      await page.keyboard.press("Escape");
      await expect(number).toBeFocused();
    }
  }
});

test("task 228 · on a phone, a number opens its rows with a finger and with a key", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openApp(page, "/?still", {
    money: true,
    pages: [pageOf("p", "Cuentas", { ...count, bg: true, period: "all" })],
  });
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Páginas/ })
    .click();
  await page.locator(".m-item-main", { hasText: "Cuentas" }).click();
  const number = page.getByRole("button", { name: /^Cuántos \d+ Desde siempre$/ });
  const sheet = page.getByRole("dialog");
  for (const open of [() => number.click(), () => number.press("Enter")]) {
    await open();
    await expect(sheet).toContainText("Movimientos · ");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
});

test("a chart on its own is drawn in the whole window, tall or low", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, "/?still");
  const card = page.getByRole("region", { name: "Gasto por mes" });
  await card.getByRole("button", { name: "Gasto por mes" }).click();
  const svg = page.locator(".chart-card.focus .chart svg");
  await expect(svg).toBeVisible();
  await expect.poll(async () => (await boxOf(svg)).height).toBeGreaterThan(500);
  // A window too low for it: it keeps a height to be read at, and the page scrolls.
  await page.setViewportSize({ width: 800, height: 300 });
  await expect.poll(async () => (await boxOf(svg)).height).toBeLessThan(320);
  expect((await boxOf(svg)).height).toBeGreaterThan(150);
});

test("a period «Control» a quarter wide holds its two days above the next block; a chart's period button is one line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const at = { row: "r1", col: 0, w: 3 };
  await openApp(page, "/?still", {
    pages: [
      pageOf(
        "p",
        "P",
        { id: "b_per", type: "control", name: "Periodo", kind: "period", at },
        { id: "b_btn", type: "action", screen: "capture-expense", label: "Apuntar", at },
        { id: "b_c", type: "chart", chart: "monthly-spending" },
      ),
    ],
  });
  const block = page.locator('[data-block="b_per"]');
  const to = block.getByLabel("Hasta", { exact: true });
  const box = await boxOf(block);
  const last = await boxOf(to);
  expect(last.right).toBeLessThanOrEqual(box.right + 1);
  expect(last.bottom).toBeLessThanOrEqual(box.bottom + 1);
  const next = await boxOf(page.getByRole("button", { name: "Apuntar" }));
  expect(next.y).toBeGreaterThanOrEqual(last.bottom);
  await to.click();
  await expect(to).toBeFocused();

  const card = page.getByRole("region", { name: "Gasto por mes" });
  await card.hover();
  const period = card.locator(".card-controls").getByRole("button", { name: "Periodo" });
  const button = await boxOf(period);
  const icon = await boxOf(period.locator("svg"));
  const text = await boxOf(period.locator("span"));
  expect(text.x).toBeGreaterThanOrEqual(icon.right);
  expect(text.bottom).toBeLessThanOrEqual(button.bottom);
  expect(text.y).toBeGreaterThanOrEqual(button.y);
});

test("a movement edited, put in the trash or brought back changes at once the numbers and charts that count it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const sum = (edits: MoneyEdits) => {
    const r = moneyEngine("blocks", { blocks: [{ ...total, period: "all" }] }, today(), edits) as {
      results: Record<string, { data: { total: number } }>;
    };
    // Money, by its collection's role «Importe» (problem 112).
    return new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: "EUR",
      useGrouping: "always",
    }).format(r.results.b_total?.data.total ?? 0);
  };
  const chart = { id: "b_c", type: "chart", chart: "monthly-spending" };
  const numbers = pageOf("p_n", "Cifras", { ...total, period: "all" }, chart, table);
  await openApp(page, "/?still", {
    money: true,
    pages: [numbers, pageOf("p_t", "Apuntes", table)],
  });
  await expect(kpi(page, "b_total")).toHaveText(sum({}));
  const charts = () => asks(page, "GET api/v1/charts/monthly-spending/data");
  await expect.poll(charts).toBeGreaterThan(0);

  const row = page.locator(`[data-block="b_tabla"] tr[data-row="${MOVEMENT(1)}"]`);
  const amount = async (to: string) => {
    await row.getByRole("button", { name: /^Importe: -/ }).click();
    const input = row.getByLabel("Importe", { exact: true });
    await expect(input).toBeFocused();
    await input.fill(to);
    await input.press("Enter");
  };
  // Edited in the same page, its number and its chart follow.
  let before = await charts();
  await amount("-140");
  await expect(kpi(page, "b_total")).toHaveText(sum({ [MOVEMENT(1)]: { [F.amount]: -140 } }));
  await expect.poll(charts).toBeGreaterThan(before);

  // Edited in another page: the chart opened before is asked for again when this one is back.
  await openInTree(page, "Apuntes");
  await expect(page.locator('[data-block="b_total"]')).toHaveCount(0);
  before = await charts();
  await amount("-240");
  await expect
    .poll(() => asks(page, `PUT api/data/rows/${MOVEMENT(1)} `), { message: "saved" })
    .toBe(2);
  await openInTree(page, "Cifras");
  await expect(kpi(page, "b_total")).toHaveText(sum({ [MOVEMENT(1)]: { [F.amount]: -240 } }));
  await expect.poll(charts).toBeGreaterThan(before);

  // To the trash, and back with its Undo.
  before = await charts();
  await row.hover();
  await row.getByRole("button", { name: "Borrar: Mercado Ejemplo" }).click();
  await expect(kpi(page, "b_total")).toHaveText(sum({ [MOVEMENT(1)]: null }));
  await expect.poll(charts).toBeGreaterThan(before);
  before = await charts();
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(kpi(page, "b_total")).toHaveText(sum({ [MOVEMENT(1)]: { [F.amount]: -240 } }));
  await expect.poll(charts).toBeGreaterThan(before);
});

test("what Boni changes from its window asks the page's numbers and charts again; a turn that changes nothing does not", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const chart = { id: "b_c", type: "chart", chart: "monthly-spending" };
  await openApp(page, "/?still", {
    money: true,
    pages: [pageOf("p", "P", { ...total, period: "all" }, chart)],
    agent: {
      "POST api/agent/turn": [TEXT_REPLY, { ...TEXT_REPLY, run: "run-cambia", changed: true }],
    },
  });
  await expect(kpi(page, "b_total")).not.toHaveText("—");
  const charts = () => asks(page, "GET api/v1/charts/monthly-spending/data");
  const blocks = () => asks(page, "POST api/data/blocks ");
  await expect.poll(charts).toBeGreaterThan(0);
  const before = [await charts(), await blocks()] as const;
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const say = async (text: string, turns: number) => {
    await win.getByRole("textbox").fill(text);
    await win.getByRole("textbox").press("Enter");
    await expect.poll(() => asks(page, "POST api/agent/turn ")).toBe(turns);
    await expect(win.getByText("Resumen del correo")).toHaveCount(turns);
  };
  await say("¿cuánto va?", 1);
  await say("bórralo", 2);
  await expect.poll(blocks).toBe(before[1] + 1);
  await expect.poll(charts).toBe(before[0] + 1);
});
