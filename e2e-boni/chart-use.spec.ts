import { expect, type Page, test } from "@playwright/test";
import {
  EXAMPLES,
  type FakePage,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";
import { ACCOUNTS, F, MOV } from "./money-records.ts";

/**
 * Charts, a page's data blocks and controls, and a record on the phone, used by a person (task 219; the numbers are the
 * test campaign's problems). A chart deleted and brought back is app.spec.ts's; a period turned round, values.spec.ts's.
 */
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const block = (page: Page, id: string) => page.locator(`[data-block="${id}"]`);
const modify = async (page: Page, id: string) => {
  await block(page, id).hover();
  await block(page, id)
    .getByRole("button", { name: /^Mover o modificar/ })
    .click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
};
const money = async (page: Page, ...blocks: Record<string, unknown>[]) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const own: FakePage = { id: "p_mov", title: "Resumen", spec: { version: 1, blocks } };
  await openApp(page, "/?still", { money: true, pages: [own] });
  await openInTree(page, "Resumen");
};
const BARS = {
  id: "b_bars",
  type: "bars",
  title: "Por cuenta",
  collection: MOV,
  groupBy: F.account,
  measure: "sum",
  field: F.amount,
  period: "all",
};

test("problem 267 · a chart's values are read with the keyboard: the arrows go through them, Enter opens one, and a screen reader hears each", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const card = page.locator(".doc-charts .chart-card", { hasText: "Gasto del mes" });
  const chart = card.getByRole("listbox");
  // Tab gets there; Esc leaves the chart as it is.
  await chart.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(chart).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chart).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chart).toBeVisible();
  const said = () =>
    chart.evaluate((el) => {
      const at = document.getElementById(el.getAttribute("aria-activedescendant") ?? "");
      return at?.textContent ?? "";
    });
  await page.keyboard.press("Home");
  const first = await said();
  expect(first).toMatch(/^.+: [\d.,]+\s€/);
  await page.keyboard.press("ArrowRight");
  const second = await said();
  expect(second).not.toBe(first);
  await page.keyboard.press("Home");
  expect(await said()).toBe(first);
  const before = (await requests(page, "GET api/v1/charts/spending-by-category/data")).length;
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await requests(page, "GET api/v1/charts/spending-by-category/data")).at(-1))
    .toContain("drill=");
  expect(
    (await requests(page, "GET api/v1/charts/spending-by-category/data")).length,
  ).toBeGreaterThan(before);
  // Where the pointer shows a value over the chart, so do the arrows.
  const months = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" });
  await months.getByRole("listbox").focus();
  await page.keyboard.press("End");
  await expect(months.locator(".chart-tip")).toBeVisible();
});

test("problems 112 and 191 · «Lo que cuenta» says names, days and money as the app writes them; a bar below zero is drawn, hollow", async ({
  page,
}) => {
  await money(page, BARS);
  const bars = block(page, "b_bars").locator(".barlist-row");
  await expect(bars.first()).toBeVisible();
  const below = block(page, "b_bars").locator(".barlist-fill.below");
  await expect(below).toHaveCount(await bars.count());
  for (const bar of await below.all()) expect((await bar.boundingBox())?.width).toBeGreaterThan(2);
  await bars.first().click();
  const panel = page.locator(".rows-panel");
  const line = panel.locator("li, .rows-panel-row, button").filter({ hasText: "€" }).first();
  await expect(line).toContainText(/\d{1,2} [a-z]{3} 20\d\d/);
  await expect(line).toContainText(new RegExp(ACCOUNTS.map((a) => a.name).join("|")));
  await expect(panel).not.toContainText(/20\d\d-\d\d-\d\d|o_01m6|e_01m6/);
});

test("task 219 · a chart whose deletion the server refuses, never answers or does not hear comes back to its place, and it is said", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const cards = page.locator(".doc-charts .chart-card");
  const names = await cards.locator(".chart-title, h2, h3").allTextContents();
  for (const way of [{ status: 500, error: "disk" }, { cutAfter: 200 }, {}]) {
    await fault(page, { on: "DELETE api/v1/charts/", ...way });
    const card = cards.filter({ hasText: "Comida fuera" });
    await card.hover();
    await card.getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Borrar" }).click();
    await expect(cards).toHaveCount(3);
    await expect(page.locator(".toast")).toContainText(/\S/);
    await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toHaveCount(0);
    await fault(page, null);
  }
  expect(await cards.locator(".chart-title, h2, h3").allTextContents()).toEqual(names);
});

test("D-159 · a chart's editor keeps what was written when the server refuses it or is not there; saved, it closes though the list could not be read again", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const cards = page.locator(".doc-charts .chart-card");
  const card = cards.filter({ hasText: "Comida fuera" });
  await card.hover();
  await card.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const panel = page.locator(".side-panel");
  const title = panel.getByLabel("Título");
  await title.fill("Fuera de casa");
  const save = panel.getByRole("button", { name: "Guardar" });
  for (const [way, says] of [
    [{ status: 500, error: "server" }, "No se ha podido: el servidor de Boni ha fallado"],
    [{}, "Sin conexión"],
  ] as const) {
    await fault(page, { on: "PUT api/v1/charts/", ...way });
    await save.click();
    await expect(page.locator(".toast")).toContainText(says);
    await expect(title).toHaveValue("Fuera de casa");
    await expect(save).toBeEnabled();
  }
  await fault(page, { on: "GET api/v1/charts", status: 500, error: "server" });
  await save.click();
  await expect(page.locator(".toast")).toHaveText("Gráfica guardada");
  await expect(panel).toHaveCount(0);
  await expect(cards.filter({ hasText: "Fuera de casa" })).toHaveCount(1);
});

test("D-159 · a chart made, duplicated or deleted, or a widget put or taken off, is done though the list cannot be read again: pressing again would do it twice", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const cards = page.locator(".doc-charts .chart-card");
  const toast = page.locator(".toast");
  const asked = async (what: string) =>
    (await recorded(page)).requests.filter((r) => r.startsWith(what)).length;
  const menu = async (item: string) => {
    const card = cards.filter({ hasText: "Comida fuera" }).first();
    await card.hover();
    await card.getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await fault(page, { on: "GET api/v1/charts", status: 500, error: "server" });
  await menu("Duplicar");
  await expect(toast).toHaveText("Gráfica duplicada");
  expect(await asked("POST api/v1/charts")).toBe(1);
  const all = await cards.count();
  await menu("Borrar");
  await expect(toast).toContainText("Gráfica borrada");
  await expect.poll(() => asked("DELETE api/v1/charts/")).toBe(1);
  await expect(cards).toHaveCount(all - 1);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(cards).toHaveCount(all);

  await fault(page, { on: "GET api/v1/widgets", status: 500, error: "server" });
  await page.getByRole("button", { name: "Ajustes" }).click();
  await page.getByRole("tab", { name: "Escritorio" }).click();
  await page.getByRole("button", { name: "Añadir widget" }).click();
  await page.getByRole("menuitem", { name: "Comida fuera", exact: true }).click();
  await expect(toast).toHaveText("Widget añadido al escritorio");
  expect(await asked("POST api/v1/widgets")).toBe(1);
  const widgets = page.locator(".widget-list .chart-row");
  const were = await widgets.count();
  await widgets
    .first()
    .getByRole("button", { name: /^Quitar/ })
    .click();
  await expect(toast).toContainText("Widget quitado del escritorio");
  await expect(widgets).toHaveCount(were - 1);
});

test("problem 192 · a «Control» other blocks follow keeps its kind and says which ones to change first", async ({
  page,
}) => {
  await money(
    page,
    {
      id: "b_cta",
      type: "control",
      name: "Cuenta",
      kind: "option",
      collection: MOV,
      field: F.account,
    },
    { ...BARS, filterField: F.account, filterValue: "$b_cta" },
  );
  await modify(page, "b_cta");
  const kind = page.locator(".side-panel").getByRole("combobox", { name: "Tipo" });
  const was = await kind.inputValue();
  await kind.selectOption({ label: "Periodo" });
  await expect(page.locator(".side-panel").getByRole("alert")).toHaveText(
    "No se puede cambiar: lo usa «Por cuenta». Quítalo antes de ahí.",
  );
  await expect(kind).toHaveValue(was);
  await expect(page.getByText("No se pudo guardar la página")).toHaveCount(0);
});

test("problem 194 · a number «Control» takes an amount as it is written: «2.345,67»", async ({
  page,
}) => {
  await money(page, { id: "b_tope", type: "control", name: "Tope", kind: "number" });
  const box = block(page, "b_tope").locator("input");
  await box.fill("2.345,67");
  await box.press("Enter");
  await expect
    .poll(async () => (await requests(page, "PUT api/pages/p_mov ")).at(-1) ?? "")
    .toContain('"value":2345.67');
  await expect(box).toHaveValue("2345,67");
});

test("problem 194 · «Apuntar gasto» takes an amount with its dot for thousands: «1.234,56»", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const amount = page.locator(".side-panel").getByLabel("Importe");
  await amount.fill("1.234,56");
  const panel = page.locator(".side-panel");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("ArrowDown");
  await category.press("ArrowUp");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect
    .poll(async () => (await requests(page, "POST api/v1/actions")).at(-1) ?? "")
    .toContain('"amount":1234.56');
});

for (const [language, says] of [
  [
    "es",
    {
      edit: "Editar",
      title: "Título",
      months: "Cuántos meses",
      save: "Guardar",
      missing: "Falta el título",
      between: "Entre 1 y 60",
    },
  ],
  [
    "en",
    {
      edit: "Edit",
      title: "Title",
      months: "How many months",
      save: "Save",
      missing: "The title is missing",
      between: "Between 1 and 60",
    },
  ],
] as const)
  test(`problems 188 and 189 · the chart editor says what is wrong beside its field, in the app's language, and saves nothing meanwhile (${language})`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { language });
    const card = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" });
    await card.hover();
    await card.locator(".card-controls button").last().click();
    await page.getByRole("menuitem", { name: new RegExp(`^${says.edit}`) }).click();
    const panel = page.locator(".side-panel");
    const save = panel.getByRole("button", { name: says.save });
    await expect(save).toBeEnabled();
    const months = panel.getByLabel(says.months);
    for (const wrong of ["0", "", "61"]) {
      await months.fill(wrong);
      await expect(panel.getByRole("alert").first()).toHaveText(says.between);
      await expect(save).toBeDisabled();
    }
    await months.fill("9");
    await panel.getByLabel(says.title).fill(" ");
    await expect(panel.getByRole("alert").first()).toHaveText(says.missing);
    await expect(save).toBeDisabled();
    await panel.getByLabel(says.title).fill("Por meses");
    await expect(panel.getByRole("alert")).toHaveCount(0);
    await save.click();
    await expect
      .poll(async () => (await requests(page, "PUT api/v1/charts/monthly-spending ")).at(-1) ?? "")
      .toContain('"months":9');
  });

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const tab = (page: Page, name: string) =>
    page
      .locator(".m-tabs")
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .tap();
  const sheet = (page: Page) => page.locator(".m-bottom-sheet");
  const prop = (page: Page, name: string) =>
    sheet(page).getByRole("button", { name: new RegExp(`^${name}: `) });
  /** A book open on the phone; `more`, columns it has besides, each with its kind and its value. */
  const book = async (page: Page, bookColumns: Options["bookColumns"] = [], opts: Options = {}) => {
    await openApp(page, "/?still", { bookColumns, ...opts });
    await tab(page, "Páginas");
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  };

  test("problem 330 · a chart taken off Inicio waits under «Fuera de Inicio», and goes back from there", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    const charts = page.locator(".m-chart-row");
    await expect(charts).toHaveCount(3);
    await charts.filter({ hasText: "Comida fuera" }).tap();
    await page.getByRole("button", { name: "Opciones de la gráfica" }).tap();
    await page.getByRole("menuitem", { name: "Quitar de Inicio" }).tap();
    await page.keyboard.press("Escape");
    await expect(charts).toHaveCount(2);
    await page.getByRole("button", { name: "Fuera de Inicio (1)" }).tap();
    await expect(charts).toHaveCount(3);
    await page.getByRole("button", { name: "Fijar en Inicio: Comida fuera" }).tap();
    await expect(page.getByRole("button", { name: /^Fuera de Inicio/ })).toHaveCount(0);
    await expect(charts).toHaveCount(3);
  });

  test("problems 123 and 124 · in «Propiedades», Back leaves only the value or the list open; everything is for a finger and nothing is cut", async ({
    page,
  }) => {
    await inBrowser(page);
    await book(page, [["Aviso", "datetime", "2026-12-24T08:30:00.000Z"]]);
    await page.locator(".m-row-chips").getByRole("button", { name: "Propiedades" }).tap();
    await expect(sheet(page)).toBeVisible();
    await prop(page, "Páginas").tap();
    await sheet(page).locator(".db-input").fill("999");
    await page.keyboard.press("Escape");
    await expect(sheet(page).locator(".db-input")).toHaveCount(0);
    await expect(prop(page, "Páginas")).toHaveText("600");
    // The phone's own Back leaves it saved, as it does everywhere.
    await prop(page, "Páginas").tap();
    await sheet(page).locator(".db-input").fill("612");
    await page.goBack();
    await expect(sheet(page).locator(".db-input")).toHaveCount(0);
    await expect(prop(page, "Páginas")).toHaveText("612");
    // A day with its hour, whole as it is written too.
    await expect(prop(page, "Aviso")).toHaveText("24 dic 2026, 09:30");
    await prop(page, "Aviso").tap();
    const when = sheet(page).locator(".db-input");
    expect(await when.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await prop(page, "Estado").tap();
    const list = page.getByRole("dialog", { name: "Estado" });
    await expect(list.getByRole("menuitemradio").first()).toBeVisible();
    // A sheet of its own, the whole width, its search box over the options and still as they are searched.
    const find = list.getByRole("textbox");
    const place = async () => (await find.boundingBox())!;
    let was = { y: 0 };
    // Once it has finished coming up.
    await expect(async () => {
      was = await place();
      await page.waitForTimeout(100);
      expect((await place()).y).toBe(was.y);
    }).toPass();
    expect((await list.boundingBox())?.width).toBe(390);
    await find.fill("leí");
    await expect(list.getByRole("menuitemradio")).toHaveCount(1);
    expect((await place()).y).toBe(was.y);
    await page.goBack();
    await expect(list).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    const small = await sheet(page).evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>(".db-cell, .m-icon")].flatMap((b) => {
        const r = b.getBoundingClientRect();
        const cut = b.scrollWidth > b.clientWidth + 1;
        const text = b.matches(".db-cell") && getComputedStyle(b).fontSize !== "16px";
        return r.height < 48 || cut || text ? [`${b.getAttribute("aria-label")}: ${r.height}`] : [];
      }),
    );
    expect(small).toEqual([]);
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("problems 250 and 251 · under a record's title, its day and hour as a person says them, and a tap calls, writes or opens the web", async ({
    page,
  }) => {
    // Next year's, never today nor a day beside it, which are said by their names («Hoy, 09:30»).
    const year = new Date().getFullYear() + 1;
    await book(page, [
      ["Cita", "datetime", `${year}-12-24T08:30:00.000Z`],
      ["Móvil", "phone", "+34 600 000 000"],
      ["Correo", "email", "ejemplo.ana@example.org"],
      ["Web", "url", "https://example.org/ana"],
    ]);
    const chips = page.locator(".m-row-chips");
    await expect(chips).toContainText(new RegExp(`24 dic ${year},? 09:30`));
    await expect(chips).not.toContainText(`${year}-12-24T`);
    for (const name of [
      "Llamar: +34 600 000 000",
      "Escribir un correo: ejemplo.ana@example.org",
      "Abrir la web: https://example.org/ana",
    ])
      await expect(chips.getByRole("button", { name })).toBeVisible();
    const opened = await page.evaluate(() => {
      const urls: string[] = [];
      window.open = (url) => {
        urls.push(String(url));
        return null;
      };
      document.querySelector<HTMLElement>('.m-row-chips [aria-label^="Abrir la web"]')?.click();
      return urls;
    });
    expect(opened).toEqual(["https://example.org/ana"]);
  });

  test("problem 125 · a negative duration is refused saying what is wrong, and the value it had stays", async ({
    page,
  }) => {
    await book(page, [["Lectura", "duration", 90]]);
    await page.locator(".m-row-chips").getByRole("button", { name: "Propiedades" }).tap();
    await prop(page, "Lectura").tap();
    const box = sheet(page).locator(".db-input");
    await box.fill("-5");
    await box.press("Enter");
    await expect(page.locator(".toast")).toContainText("Duración no válida");
    await expect(prop(page, "Lectura")).toHaveText("1h 30min");
    expect((await requests(page, "PUT api/data/rows/r1")).join()).not.toContain("-5");
  });

  test("problem 249 · what a relation has just been given keeps its name when «Propiedades» opens again", async ({
    page,
  }) => {
    await book(page);
    const chip = page.locator(".m-row-chips").getByRole("button", { name: "Propiedades" });
    await chip.tap();
    await prop(page, "Relacionado").tap();
    const list = page.getByRole("dialog", { name: "Relacionado" });
    const other = list.getByRole("menuitemcheckbox", { checked: false }).first();
    const name = (await other.innerText()).trim();
    expect(name).not.toBe("");
    await other.tap();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await chip.tap();
    await expect(sheet(page).locator('[data-prop="f_relacionado"]')).toContainText(name);
    await expect(sheet(page)).not.toContainText("Sin título");
  });

  test("problem 327 · «+» in a collection opens the new record on its name, with its empty days to fill in sight", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await tab(page, "Páginas");
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-fab").tap();
    await expect(page.locator(".row-doc .doc-title")).toBeFocused();
    const day = page.locator(".m-row-chips .m-chip", { hasText: "Terminado: Vacío" });
    await expect(day).toBeVisible();
    await day.tap();
    // Its own field, and nothing else of the record (task 354).
    await expect(sheet(page).locator(".row-prop")).toHaveCount(1);
    await expect(sheet(page).getByLabel("Terminado", { exact: true }).last()).toBeFocused();
  });

  test("problem 326 · a file's record shows its picture, never its code", async ({ page }) => {
    await openApp(page, "/?still", { images: { count: 2 }, filesInTree: true });
    await tab(page, "Páginas");
    await page.locator(".m-item-main", { hasText: "Archivos" }).tap();
    await page.locator(".m-swipe-row", { hasText: "foto-01.png" }).locator(".m-item-main").tap();
    const picture = page.locator(".row-doc img").first();
    await expect(picture).toBeVisible();
    expect(await picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator(".row-doc")).not.toContainText(/[0-9a-f]{32}/);
  });
});
