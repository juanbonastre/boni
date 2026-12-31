import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  EXAMPLES,
  emit,
  entered,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";
import { CATS, F, MOV } from "./money-records.ts";

/** Charts, figures, bar lists, controls and the capture's notice (task 223; the numbers are the campaign's problems). */
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Deshacer" });
const modify = async (page: Page, id: string) => {
  await block(page, id).hover();
  await block(page, id)
    .getByRole("button", { name: /^Mover o modificar/ })
    .click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  await expect(page.locator(".block-panel")).toBeVisible();
};
const money = async (page: Page, ...blocks: Record<string, unknown>[]) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const own: FakePage = { id: "p_mov", title: "Resumen", spec: { version: 1, blocks } };
  await openApp(page, "/?still", { money: true, pages: [own] });
  await openInTree(page, "Resumen");
};
const offline = (page: Page, on: boolean) =>
  page.evaluate((v) => {
    (window as unknown as { __offline: boolean }).__offline = v;
    window.dispatchEvent(new Event(v ? "offline" : "online"));
  }, on);

/** A year whose values crowd: four figures a month, and an average among them. */
const VALUES = [3316, 4497, 4813, 4719, 4120, 3990, 4205, 3870, 4363, 4010, 4302, 2100];
const YEAR = JSON.parse(EXAMPLES["chart-monthly-spending.json"]!);
YEAR.series[0].points = YEAR.series[0].points.map((p: object, i: number) => ({
  ...p,
  value: VALUES[i]! + 0.4,
  no_data: false,
}));
Object.assign(YEAR, { total: 48309.8, average: 4186.12 });
const crowded = (kind: string): Record<string, string> => ({
  "chart-monthly-spending.json": JSON.stringify({ ...YEAR, kind }),
});

/** Every text of a chart's plot: none over another. */
async function apart(chart: Locator) {
  const texts = chart.locator("svg .data-label, svg .pill-bg");
  await expect(texts.first()).toBeVisible();
  const over = await texts.evaluateAll((els) => {
    const boxes = els.map((e) => ({ r: e.getBoundingClientRect(), text: e.textContent }));
    return boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter(
          (b) =>
            Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 &&
            Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3,
        )
        .map((b) => `${a.text || "average"} / ${b.text || "average"}`),
    );
  });
  expect(over).toEqual([]);
  return texts;
}

const phone = async (browser: Browser, options: Options = {}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openApp(page, "/?still", options);
  return page;
};

test("task 223 · a block taken off from its panel comes back with «Deshacer», and what was written since stays", async ({
  page,
}) => {
  await money(
    page,
    { id: "t", type: "text", text: "Antes" },
    {
      id: "r",
      type: "graph",
      title: "Por mes",
      shape: "bar",
      collection: MOV,
      groupBy: "@month",
      measure: "count",
      period: "all",
    },
    { id: "z", type: "text", text: "Después" },
  );
  await modify(page, "r");
  await page.getByRole("button", { name: "Quitar de la página" }).click();
  await expect(block(page, "r")).toHaveCount(0);
  await expect(toast(page)).toContainText("Bloque quitado");
  await block(page, "z").locator(".blk-input").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y más");
  await undo(page).click();
  await expect(block(page, "r")).toBeVisible();
  await expect(block(page, "z")).toContainText("Después y más");
});

test("problem 404 · on a line, no value is written over another nor over the average's name, in Spanish and in English", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const [language, axis] of [
    ["es", /^(0|\d+(,5)? mil)$/],
    ["en", /^(0|\d+(\.5)?K)$/],
  ] as const) {
    await openApp(page, "/?still", { language, examples: crowded("line") });
    const card = page.locator(".doc-charts .chart-card").filter({ has: page.locator(".pill-bg") });
    const texts = await apart(card.first());
    expect(await texts.count()).toBeGreaterThan(3);
    // Problem 349: the axis in the app's language.
    const ticks = await card.first().locator("svg .t-axis").allTextContents();
    expect(ticks.filter((x) => axis.test(x)).length).toBeGreaterThan(2);
  }
});

test("problem 460 · on the phone a value is only written where it fits between its neighbours", async ({
  browser,
}) => {
  const page = await phone(browser, { examples: crowded("bar") });
  await page.locator(".m-chart-row", { hasText: "Gasto por mes" }).tap();
  const texts = await apart(page.locator(".m-chart-body .chart"));
  await expect(page.locator(".m-chart-body .data-label", { hasText: "4.813 €" })).toBeVisible();
  // Twelve do not fit side by side: some are left to the finger, which says any of them.
  expect(await texts.count()).toBeLessThan(12);
  await page.context().close();
});

test("problem 459 · on the phone a chart's detail has one «Volver», step by step, and one of its categories opens its movements", async ({
  browser,
}) => {
  const day = new Date().toISOString().slice(0, 10);
  const rows = [
    {
      id: "e_1",
      values: { [F.merchant]: "Mercado Ejemplo", [F.date]: day, [F.amount]: -45.2 },
      updated: 0,
    },
  ];
  const page = await phone(browser, {
    money: true,
    examples: {
      "chart-rows.json": JSON.stringify({
        type: MOV,
        rows,
        total: 1,
        titles: Object.fromEntries(CATS),
      }),
    },
  });
  await page.locator(".m-chart-row", { hasText: "Gasto del mes" }).tap();
  const chart = page.locator(".m-chart-body .chart");
  const first = async () => {
    await expect(chart.locator("svg .data-label, svg text").first()).toBeVisible();
    const box = (await chart.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 20);
  };
  const detail = page.locator(".m-chart-body .card-sub", { hasText: "Comida" });
  await expect(chart.locator("svg")).toBeVisible();
  await first();
  await expect(detail).toBeVisible();
  await expect(page.getByRole("button", { name: "Volver" })).toHaveCount(1);
  // The server does not give them: it says so, and asks again when told.
  await fault(page, {
    on: "GET api/v1/charts/spending-by-category/rows",
    status: 500,
    error: "disk",
  });
  await first();
  const sheet = page.locator(".m-sheet");
  await expect(sheet.locator(".form-error")).toBeVisible();
  await fault(page, null);
  await sheet.getByRole("button", { name: "Reintentar" }).tap();
  await expect(sheet).toContainText("Mercado Ejemplo");
  await expect(sheet).toContainText("Supermercado");
  expect((await requests(page, "GET api/v1/charts/spending-by-category/rows")).at(-1)).toMatch(
    /drill=comida&point=comida(%2F|\/)supermercado/,
  );
  // Back, one thing at a time: the movements, the detail, the chart.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(detail).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).tap();
  await expect(detail).toHaveCount(0);
  await expect(page.locator(".m-title")).toHaveText("Gasto del mes");
  await page.getByRole("button", { name: "Volver" }).tap();
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  await page.context().close();
});

test("problems 403 and 492 · a chart's controls are a 28 px bar on one line, and the editor's «Otros tipos» fits in the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, "/?still");
  const card = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" });
  await card.hover();
  const bar = card.locator(".card-controls");
  const box = (await bar.boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(28);
  const tops = await bar.locator(".ctl:visible").evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return Math.round(r.top + r.height / 2);
    }),
  );
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  await bar.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: /^Editar/ }).click();
  await page.getByRole("button", { name: "Otros tipos" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("Tabla");
  const at = (await menu.boundingBox())!;
  expect(at.x).toBeGreaterThanOrEqual(0);
  expect(at.x + at.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("problem 493 · the column of the month that has not ended says so under the pointer", async ({
  page,
}) => {
  for (const [language, said] of [
    ["es", /en curso/],
    ["en", /in progress/],
  ] as const) {
    await openApp(page, "/?still", { language });
    const months = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" });
    await expect(months.locator(".chart svg")).toBeVisible();
    await entered(page);
    const plot = (await months.locator(".chart svg").boundingBox())!;
    await page.mouse.move(plot.x + plot.width - 20, plot.y + plot.height / 2);
    await expect(months.locator(".chart-tip")).toContainText(said);
  }
});

test("problems 343 and 405 · a figure at a quarter is read whole with the panel open, and a bar list at half has room to compare", async ({
  page,
}) => {
  const figure = (id: string, col: number) => ({
    id,
    type: "number",
    title: id,
    collection: MOV,
    measure: "sum",
    field: F.amount,
    period: "all",
    at: { row: "r1", col, w: 3 },
  });
  await money(
    page,
    ...[0, 1, 2, 3].map((i) => figure(`n${i}`, i)),
    { id: "t1", type: "text", text: "Notas", at: { row: "r2", col: 0, w: 6 } },
    {
      id: "b1",
      type: "bars",
      title: "Por categoría",
      collection: MOV,
      groupBy: F.category,
      measure: "sum",
      field: F.amount,
      period: "all",
      at: { row: "r2", col: 1, w: 6 },
    },
  );
  await modify(page, "b1");
  const value = block(page, "n0").locator(".kpi-value");
  await expect(value).toContainText(/^[−-]\d\.\d{3},\d\d\s€$/);
  for (const id of ["n0", "n3"])
    expect(
      await block(page, id)
        .locator(".kpi-value")
        .evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(0);
  const widths = await block(page, "b1")
    .locator(".barlist-fill")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(Math.max(...widths)).toBeGreaterThan(100);
});

test("problem 361 · a control's box holds its label and its select, and a chat under it covers neither", async ({
  page,
}) => {
  await money(
    page,
    {
      id: "c1",
      type: "control",
      name: "Cuenta",
      kind: "option",
      collection: MOV,
      field: F.account,
    },
    { id: "c2", type: "control", name: "Periodo", kind: "period" },
    { id: "chat", type: "chat", flow: "chat-gastos-3fa9c1" },
  );
  await expect(block(page, "chat")).toBeVisible();
  await entered(page);
  for (const [id, under] of [
    ["c1", "c2"],
    ["c2", "chat"],
  ] as const) {
    const box = (await block(page, id).boundingBox())!;
    const select = (await block(page, id).locator("select, input").last().boundingBox())!;
    expect(select.y + select.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
    const next = (await block(page, under).boundingBox())!;
    expect(select.y + select.height).toBeLessThanOrEqual(next.y + 0.5);
    const label = (await block(page, id).locator(".ctl-name").boundingBox())!;
    expect(label.y).toBeGreaterThanOrEqual(box.y - 0.5);
    expect(label.y + label.height).toBeLessThanOrEqual(select.y);
  }
});

test("problems 408, 494 and 495 · in a block's panel a control is apart from the values, «Sin color» stays in sight, and the colours take one row", async ({
  page,
}) => {
  await money(
    page,
    { id: "c1", type: "control", name: "Banco", kind: "option", collection: MOV, field: F.account },
    {
      id: "g1",
      type: "graph",
      title: "Por mes",
      shape: "bar",
      collection: MOV,
      groupBy: "@month",
      measure: "count",
      period: "all",
    },
  );
  await modify(page, "g1");
  const panel = page.locator(".block-panel");
  await panel.getByRole("button", { name: "Solo algunas filas" }).click();
  await panel.getByLabel("Solo las filas con").selectOption({ label: "Cuenta" });
  const equal = panel.getByLabel("Igual a");
  await expect(equal.locator('optgroup[label="Controles"] > option')).toHaveText(["Banco"]);
  await expect(equal.locator(":scope > option", { hasText: "Banco" })).toHaveCount(1);
  await equal.selectOption({ value: "$c1" });
  await expect
    .poll(async () => (await requests(page, "PUT api/pages/p_mov ")).at(-1) ?? "")
    .toContain('"filterValue":"$c1"');

  const colours = panel.locator(".block-swatches").getByRole("radio");
  await panel.getByRole("radio", { name: "Ámbar" }).click();
  const none = panel.getByRole("radio", { name: "Sin color" });
  await expect(none).toHaveAttribute("aria-checked", "false");
  const ring = await none.evaluate((e) => {
    const s = getComputedStyle(e);
    return { width: Number.parseFloat(s.borderTopWidth), color: s.borderTopColor };
  });
  expect(ring.width).toBeGreaterThan(1);
  expect(ring.color).not.toMatch(/, 0\)$|transparent/);
  const tops = await colours.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(tops.length).toBeGreaterThan(10);
  expect(new Set(tops.map(Math.round)).size).toBe(1);
  // The text of a select starts where a field's does: 4 px of it are the browser's.
  const starts = await panel.evaluate((p) => {
    const from = (s: string) => {
      const e = p.querySelector(s) as HTMLElement;
      const own = getComputedStyle(e);
      return (
        e.getBoundingClientRect().left +
        Number.parseFloat(own.paddingLeft) +
        (e.tagName === "SELECT" ? 4 : 0)
      );
    };
    return [from("input.input"), from("select.input")];
  });
  expect(starts[1]).toBeCloseTo(starts[0]!, 0);
});

/** «Apuntar gasto» filled and saved. */
async function capture(page: Page, amount: string) {
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill(amount);
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill("a");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel).toHaveCount(0);
}
const sent = (page: Page) => requests(page, "POST api/v1/actions");
const takenBack = (page: Page) => requests(page, "DELETE api/v1/actions/");
const idOf = (request: string) =>
  JSON.parse(request.slice(request.indexOf("{"))).client_id as string;

test("problem 409 · a saved expense says its amount as the app writes it, and «Deshacer» takes it back; refused, it is said", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await capture(page, "1234,56");
  await expect(toast(page)).toContainText(/^Guardado: 1\.234,56\s€/);
  await undo(page).click();
  await expect(toast(page)).toContainText("Deshecho");
  const [first] = await sent(page);
  expect(await takenBack(page)).toEqual([`DELETE api/v1/actions/${idOf(first!)}`]);

  await capture(page, "3");
  await fault(page, { on: "DELETE api/v1/actions/", status: 500, error: "disk" });
  await undo(page).click();
  await expect(toast(page)).toBeVisible();
  await expect(toast(page)).not.toContainText(/Deshecho|Guardado/);
  await expect(undo(page)).toHaveCount(0);

  // Sent and never answered, and its undo not answered either: nobody knows, so it still waits here, never lost.
  await fault(page, { on: "POST api/v1/actions", cutAfter: 50 });
  await capture(page, "5");
  const status = page.locator(".topbar .status", { hasText: "sin enviar" });
  await expect(status).toHaveText("1 sin enviar");
  await fault(page, { on: "DELETE api/v1/actions/", status: 502 });
  await undo(page).click();
  await expect(undo(page)).toHaveCount(0);
  await expect(toast(page)).not.toContainText("Deshecho");
  await expect(status).toHaveText("1 sin enviar");
});

test("problem 409 · without a connection an expense undone is never sent; one that left when the network came back is taken back from the server", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".doc-actions").getByRole("button")).not.toHaveCount(0);
  await offline(page, true);
  await capture(page, "3");
  await expect(toast(page)).toContainText("Sin conexión: se enviará al volver");
  const status = page.locator(".topbar .status", { hasText: "sin enviar" });
  await expect(status).toHaveText("1 sin enviar");
  const tried = (await sent(page)).length;
  await undo(page).click();
  await expect(status).toHaveCount(0);
  await offline(page, false);
  await emit(page, { type: "tick", minute: 1 });
  await expect(page.locator(".topbar .status", { hasText: "Sin conexión" })).toHaveCount(0);
  expect(await sent(page)).toHaveLength(tried);

  await offline(page, true);
  await capture(page, "4");
  await expect(status).toHaveText("1 sin enviar");
  // Held by the pointer, the notice is still there once it has left: on its own, as soon as there is a network.
  await toast(page).hover();
  await offline(page, false);
  await expect(status).toHaveCount(0);
  const late = (await sent(page)).at(-1)!;
  await undo(page).click();
  await expect(toast(page)).toContainText("Deshecho");
  expect((await takenBack(page)).at(-1)).toBe(`DELETE api/v1/actions/${idOf(late)}`);
});

test("D-159 · a shortcut's editor keeps what was written when the server refuses it or is not there; saved, it closes though the list could not be read again", async ({
  browser,
}) => {
  const page = await phone(browser);
  await page.locator(".m-fab").tap();
  await page.getByRole("button", { name: "Opciones de Café" }).tap();
  await page.getByRole("menuitem", { name: "Editar" }).tap();
  const sheet = page.locator(".m-sheet");
  const name = sheet.getByLabel("Nombre");
  await name.fill("Café con leche");
  const save = sheet.getByRole("button", { name: "Guardar atajo" });
  for (const [way, says] of [
    [{ status: 500, error: "server" }, "No se ha podido: el servidor de Boni ha fallado"],
    [{}, "Sin conexión"],
  ] as const) {
    await fault(page, { on: "PUT api/v1/shortcuts/", ...way });
    await save.tap();
    await expect(sheet).toContainText(says);
    await expect(name).toHaveValue("Café con leche");
  }
  await fault(page, { on: "GET api/v1/shortcuts", status: 500, error: "server" });
  await save.tap();
  await expect(sheet).toHaveCount(0);
  await page.locator(".m-fab").tap();
  await expect(page.locator(".m-shortcut", { hasText: "Café con leche" })).toHaveCount(1);
  await page.context().close();
});

test("problem 409 · on the phone the notice is whole, with «Deshacer» beside «Guardar como atajo», and takes the expense back", async ({
  browser,
}) => {
  const page = await phone(browser);
  await page.locator(".m-fab").tap();
  await page.locator(".m-bottom-sheet .m-capture").tap();
  const sheet = page.locator(".m-sheet");
  await sheet.getByLabel("Importe").fill("1234,5");
  const category = sheet.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill("a");
  await sheet.getByRole("option").first().tap();
  await sheet.getByRole("button", { name: "Guardar", exact: true }).tap();
  const said = toast(page).locator("span");
  await expect(said).toHaveText(/^Guardado: 1\.234,50\s€$/);
  await expect(toast(page).getByRole("button")).toHaveText(["Guardar como atajo", "Deshacer"]);
  expect((await said.boundingBox())!.width).toBeGreaterThan(250);
  await undo(page).tap();
  await expect(toast(page)).toContainText("Deshecho");
  expect(await takenBack(page)).toHaveLength(1);
  await page.context().close();
});
