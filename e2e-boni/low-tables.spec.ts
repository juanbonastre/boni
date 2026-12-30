import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  addFilter,
  type FakePage,
  fault,
  grown,
  inBrowser,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
  removeFilter,
  setLayout,
} from "./fixtures.ts";

/**
 * Tables, views, columns, cells and dates: the small things (task 223; the numbers are the test campaign's problems).
 * What a table does all day is table-use.spec.ts's.
 */
const rows = (page: Page) => page.locator(".db-table tbody tr[data-row]");
const row = (page: Page, title: string) =>
  rows(page).filter({ has: page.locator("td.is-title", { hasText: title }) });
const titles = (page: Page) => page.locator(".db-table tbody td.is-title");
const cell = (line: Locator, column: string) =>
  line.getByRole("button", { name: new RegExp(`^${column}: `) });
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Deshacer" }).click();
const head = (page: Page) => page.locator(".db-head").first();
const db = (page: Page) => page.locator(".db").first();
const bar = (page: Page) => page.locator(".db-bar");
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const rowMenu = (page: Page, title: string) =>
  row(page, title).click({ button: "right", position: { x: 120, y: 10 } });

/** «Lecturas»: with several days in a cell, a long number and a row with no name. */
const lecturas = (rowUi: Record<string, unknown> = {}) => ({
  inTree: true,
  type: {
    id: "t_lecturas",
    key: "lecturas",
    name: "Lecturas",
    icon: "",
    titleField: "f_nombre",
    count: 3,
    level: "visible",
    fields: [
      { id: "f_nombre", key: "nombre", name: "Nombre", type: "text" },
      { id: "f_sesiones", key: "sesiones", name: "Sesiones", type: "dates" },
      { id: "f_dia", key: "dia", name: "Empezada", type: "date" },
      { id: "f_estimacion", key: "estimacion", name: "Estimación", type: "duration" },
      { id: "f_hecha", key: "hecha", name: "Hecha", type: "checkbox" },
      {
        id: "f_tema",
        key: "tema",
        name: "Tema",
        type: "select",
        options: [{ id: "o_ciencia", name: "Ciencia" }],
      },
    ],
    rowUi: { open: false, hidden: [], ...rowUi },
  },
  rows: [
    {
      id: "l1",
      values: {
        f_nombre: "Artículo inventado 9",
        f_sesiones: ["2026-10-16", "2026-10-23"],
        f_dia: "2026-10-16",
        f_estimacion: 4999999999,
        f_hecha: false,
        f_tema: "o_ciencia",
      },
    },
    { id: "l2", values: { f_nombre: "Artículo inventado 10", f_estimacion: 45 } },
    { id: "l3", values: { f_dia: "2026-10-20" } },
  ],
});
async function open(page: Page, name = "Libros", opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await openInTree(page, name);
  await expect(rows(page).first()).toBeVisible();
}
const withLecturas = (page: Page, rowUi: Record<string, unknown> = {}) =>
  open(page, "Lecturas", { collections: [lecturas(rowUi)] });

test("problem 336 · what is typed at once after a click on a text cell, or after a title's double click, is kept from its first letter", async ({
  page,
}) => {
  await open(page);
  await cell(row(page, "Pedro Páramo"), "Páginas").click();
  await page.keyboard.type("1200");
  await page.keyboard.press("Enter");
  await expect(cell(row(page, "Pedro Páramo"), "Páginas")).toHaveText("1200");
  await row(page, "Ficciones").locator("td.is-title .db-title-open").dblclick();
  await page.keyboard.type("doce");
  await page.keyboard.press("Enter");
  await expect(titles(page).nth(1)).toContainText("doce");
  await expect(titles(page).nth(1)).not.toContainText("Ficciones");
});

test("problem 336 · the cursor moved to a title's end at once after its double click stays there", async ({
  page,
}) => {
  await openApp(page, "/?still", { sharedPages: true });
  await openInTree(page, "Libros");
  const title = row(page, "Ficciones").locator("td.is-title .db-title-open");
  await expect(title).toBeVisible();
  // «Fin» as soon as the field is there, before the next frame: what is typed then goes after the title.
  await title.evaluate((el) => {
    const cell = el.closest("td") as HTMLElement;
    new MutationObserver((_, seen) => {
      const field = cell.querySelector<HTMLInputElement>("input.db-input");
      if (!field) return;
      seen.disconnect();
      field.setSelectionRange(99, 99);
    }).observe(cell, { childList: true, subtree: true });
  });
  await title.dblclick();
  const field = page.locator(".db-table input.db-input");
  await expect(field).toBeFocused();
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.keyboard.type(" (relectura)", { delay: 15 });
  await expect(field).toHaveValue("Ficciones (relectura)");
});

test("problem 345 · a view's menu, a chart's and a row's have icons and actions, and what deletes is last and red", async ({
  page,
}) => {
  await open(page, "Libros");
  /** Every row an action with its icon, the last one in the colour of what deletes. */
  const looks = async (menu: Locator, last: string) => {
    const items = menu.getByRole("menuitem");
    await expect(items.last()).toHaveText(last);
    await expect(items.last()).toHaveClass(/danger/);
    expect(await items.locator(".menu-icon svg").count()).toBe(await items.count());
    await expect(menu.getByRole("menuitemradio")).toHaveCount(0);
  };
  await head(page).getByRole("button", { name: "Añadir vista" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lista" }).click();
  await head(page).getByRole("tab", { name: "Tabla" }).click();
  await head(page).getByRole("tab", { name: "Tabla" }).click({ button: "right" });
  await looks(page.getByRole("dialog"), "Eliminar vista");
  await page.keyboard.press("Escape");
  await rowMenu(page, "Ficciones");
  await looks(page.getByRole("dialog"), "Borrar");
  await page.keyboard.press("Escape");
  await openInTree(page, "Gastos");
  const chart = page.locator(".chart-card", { hasText: "Gasto del mes" });
  await chart.hover();
  await chart.getByRole("button", { name: "Más", exact: true }).click();
  await looks(page.getByRole("dialog"), "Borrar");
});

test("problem 387 · a row brought back with «Deshacer» or Ctrl+Z is where it was, and so are two", async ({
  page,
}) => {
  await open(page);
  const was = [/^Rayuela/, /^Ficciones/, /^Pedro Páramo/];
  await expect(titles(page)).toHaveText(was);
  await page
    .getByRole("checkbox", { name: "Seleccionar: Ficciones", exact: true })
    .check({ force: true });
  await page.keyboard.press("Delete");
  await expect(rows(page)).toHaveCount(2);
  await undo(page);
  await expect(titles(page)).toHaveText(was);
  for (const name of ["Rayuela", "Ficciones"])
    await page
      .getByRole("checkbox", { name: `Seleccionar: ${name}`, exact: true })
      .check({ force: true });
  await page.keyboard.press("Delete");
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(titles(page)).toHaveText(was);
});

test("problem 390 · «Duplicar» in a row's menu makes another with its values and its text, and Ctrl+Z takes it out", async ({
  page,
}) => {
  await open(page);
  await rowMenu(page, "Rayuela");
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(toast(page)).toContainText("Fila duplicada");
  const copy = row(page, "Rayuela (copia)");
  await expect(copy).toHaveCount(1);
  await expect(cell(copy, "Estado")).toHaveText("Leyendo");
  await copy.locator("td.is-title .db-title-open").click();
  await expect(page.locator(".row-doc")).toContainText("Boni es el núcleo");
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(4);
  await page.keyboard.press("Control+z");
  await expect(titles(page)).toHaveText([/^Rayuela/, /^Ficciones/, /^Pedro Páramo/]);
});

test("problem 390 · a duplicate the server refuses, or that never reaches it, is said and nothing is added", async ({
  page,
}) => {
  await open(page);
  const duplicate = async () => {
    await rowMenu(page, "Rayuela");
    await page.getByRole("menuitem", { name: "Duplicar" }).click();
  };
  await fault(page, { on: "POST api/data/types/t_libro/rows", status: 500 });
  await duplicate();
  await expect(toast(page)).toBeVisible();
  await expect(toast(page)).not.toContainText("Fila duplicada");
  await expect(rows(page)).toHaveCount(3);
  await fault(page, { on: "" });
  await duplicate();
  await expect(toast(page)).toContainText("Sin conexión");
  await expect(rows(page)).toHaveCount(3);
});

test("problem 390 · the browser's Back returns from a row to its table", async ({ page }) => {
  await inBrowser(page);
  await open(page);
  await row(page, "Ficciones").locator("td.is-title .db-title-open").click();
  await inFull(page);
  await expect(rows(page)).toHaveCount(0);
  await page.goBack();
  await expect(rows(page)).toHaveCount(3);
});

test("problem 391 · a calendar's month has its seven weekdays over it, and «Mes» or «Semana» shows which one is on", async ({
  page,
}) => {
  await open(page);
  await setLayout(page, db(page), "Calendario");
  const names = page.locator(".db-cal-wd");
  await expect(names).toHaveText(["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]);
  const month = page.getByRole("radio", { name: "Mes" });
  const week = page.getByRole("radio", { name: "Semana" });
  const ground = (x: Locator) => x.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(month).toBeChecked();
  expect(await ground(month)).not.toBe(await ground(week));
  await week.click();
  await expect(week).toBeChecked();
  await expect(names.first()).toHaveText(/^lun,? \d+$/);
});

test("problems 392 and 393 · a card says what its date, its length and its box are, never its tag; and a row with no name says «Sin título» in every view", async ({
  page,
}) => {
  await withLecturas(page);
  for (const [layout, card] of [
    ["Tablero", ".db-card"],
    ["Galería", ".db-card"],
  ] as const) {
    await setLayout(page, db(page), layout);
    const first = page.locator(card, { hasText: "Artículo inventado 9" });
    await expect(first.locator(".db-card-name")).toHaveText([
      "Sesiones",
      "Empezada",
      "Estimación",
      "Hecha",
    ]);
    await expect(page.locator(card, { hasText: "Sin título" })).toHaveCount(1);
  }
  await expect(page.locator(".db-card", { hasText: "Ciencia" })).toHaveCount(1);
  await setLayout(page, db(page), "Lista");
  await expect(page.locator(".db-list-row", { hasText: "Sin título" })).toHaveCount(1);
});

test("problem 394 · a column made with no name takes the next one free: «Texto», «Texto 2»", async ({
  page,
}) => {
  await open(page);
  const names = page.locator(".db-table thead .th-name");
  for (const name of ["Texto", "Texto 2"]) {
    await page.getByRole("button", { name: "Nueva columna" }).click();
    await page
      .getByRole("dialog", { name: "Nueva columna" })
      .getByRole("menuitem", { name: "Texto", exact: true })
      .click();
    await expect(names.filter({ hasText: new RegExp(`^${name}$`) })).toHaveCount(1);
  }
});

test("problem 395 · «Restringida» says what it does today, in one line", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Visible/ }).click();
  const help = page.locator(".protect-menu .protect-help", { hasText: "no existiera" });
  await expect(help).toHaveText("Para la IA es como si no existiera.");
});

test("problem 485 · a value longer than its cell is cut with «…» inside it", async ({ page }) => {
  await withLecturas(page);
  const long = cell(row(page, "Artículo inventado 9"), "Estimación");
  await page.locator(".db-table thead .th-name", { hasText: "Estimación" }).waitFor();
  const looks = await long.evaluate((el) => {
    const s = getComputedStyle(el);
    return { display: s.display, overflow: s.overflowX, ellipsis: s.textOverflow };
  });
  // «…» is drawn only in a block: a flex box cuts the text dry.
  expect(looks).toEqual({ display: "block", overflow: "hidden", ellipsis: "ellipsis" });
  const inside = await long.evaluate((el) => {
    const td = (el.closest("td") as HTMLElement).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return box.right <= td.right && box.left >= td.left;
  });
  expect(inside).toBe(true);
});

test("problem 487 · every menu of a table has its rows 6 px from the edge, and a view's name and a column's are written in the same field", async ({
  page,
}) => {
  await open(page);
  /** How far the first of these is from the left edge of the menu it is in. */
  const from = async (x: Locator) => {
    await grown(x.first().locator("xpath=ancestor::*[@role='dialog'][1]"));
    return x.first().evaluate((el) => {
      const box = el.closest("[role=dialog]") as HTMLElement;
      return Math.round(el.getBoundingClientRect().left - box.getBoundingClientRect().left);
    });
  };
  const height = (x: Locator) => x.evaluate((el) => el.getBoundingClientRect().height);
  await head(page).getByRole("button", { name: "Ajustes de la vista" }).click();
  const settings = page.getByRole("dialog", { name: "Ajustes de la vista" });
  expect(await from(settings.getByRole("menuitem"))).toBe(6);
  const viewName = await height(settings.getByRole("textbox", { name: "Nombre de la vista" }));
  for (const panel of ["Diseño", "Filtrar", "Propiedades"]) {
    await settings.getByRole("menuitem", { name: new RegExp(`^${panel}`) }).click();
    const back = settings.getByRole("button", { name: `Volver: ${panel}` });
    expect(await from(back), panel).toBe(6);
    await back.click();
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Visible/ }).click();
  expect(await from(page.locator(".protect-menu").getByRole("menuitemradio"))).toBe(6);
  await page.keyboard.press("Escape");
  await page
    .locator(".db-table thead")
    .getByRole("button", { name: "Estado", exact: true })
    .click();
  const column = page.getByRole("dialog", { name: "Columna «Estado»" });
  await grown(column);
  expect(await height(column.getByRole("textbox").first())).toBe(viewName);
});

test("problem 488 · a table's bar with no order begins with «Filtro» at the table's edge, and one line runs under it", async ({
  page,
}) => {
  await open(page);
  await head(page).getByRole("button", { name: "Filtro", exact: true }).click();
  await expect(bar(page)).toBeVisible();
  await expect(page.locator(".db-bar-sep")).toHaveCount(0);
  const add = bar(page).getByRole("button", { name: "Añadir filtro" });
  const x = async (l: Locator) => Math.round((await l.boundingBox())?.x ?? -1);
  expect(await x(add)).toBe(await x(bar(page)));
  expect(await bar(page).evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe("0px");
});

test("problem 534 · a filter taken off comes back with «Deshacer», a rule of an advanced one with Ctrl+Z, in its place", async ({
  page,
}) => {
  await open(page);
  const chips = bar(page).locator(".db-bar-filters .db-chip.on");
  await addFilter(page, db(page), "Estado", "Leído");
  await expect(titles(page)).toHaveText([/^Ficciones/]);
  await removeFilter(page, db(page), "Estado es Leído");
  await expect(rows(page)).toHaveCount(3);
  await expect(toast(page)).toContainText("Filtro quitado");
  await undo(page);
  await expect(chips).toHaveText(["Estado es Leído"]);
  await expect(titles(page)).toHaveText([/^Ficciones/]);
  await removeFilter(page, db(page), "Estado es Leído");
  await expect(rows(page)).toHaveCount(3);

  await head(page).getByRole("button", { name: "Filtro", exact: true }).click();
  await page.getByRole("menuitem", { name: "Filtro avanzado" }).click();
  const group = page.locator(".db-filter-group");
  const rules = group.locator(".db-filter-row");
  await rules.first().getByRole("textbox", { name: "Valor" }).fill("ray");
  await rules.first().getByRole("textbox", { name: "Valor" }).press("Enter");
  await expect(titles(page)).toHaveText([/^Rayuela/]);
  await group.getByRole("button", { name: "Añadir regla" }).click();
  await rules.nth(1).getByRole("combobox", { name: "Propiedad" }).selectOption("Estado");
  await rules.nth(1).getByRole("combobox", { name: "Valor" }).selectOption("Leído");
  await expect(rows(page)).toHaveCount(0);
  await rules.nth(1).getByRole("button", { name: "Quitar regla" }).click();
  await expect(titles(page)).toHaveText([/^Rayuela/]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(chips).toHaveText(["2 reglas"]);
  await expect(rows(page)).toHaveCount(0);
});

test("problem 534 · a rule's value emptied, or its property changed, takes no filter off: nothing is said", async ({
  page,
}) => {
  await open(page);
  await head(page).getByRole("button", { name: "Filtro", exact: true }).click();
  await page.getByRole("menuitem", { name: "Filtro avanzado" }).click();
  const rule = page.locator(".db-filter-group .db-filter-row").first();
  const value = rule.getByRole("textbox", { name: "Valor" });
  const ray = async () => {
    await value.fill("ray");
    await value.press("Enter");
    await expect(titles(page)).toHaveText([/^Rayuela/]);
  };
  await ray();
  await value.fill("");
  await value.press("Enter");
  await expect(rows(page)).toHaveCount(3);
  await expect(toast(page)).toHaveCount(0);
  await ray();
  await rule.getByRole("combobox", { name: "Propiedad" }).selectOption("Estado");
  await expect(rows(page)).toHaveCount(3);
  await expect(toast(page)).toHaveCount(0);
});

test("problem 534 · in a page's table a filter taken off comes back with Ctrl+Z and with «Deshacer»", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const own: FakePage = {
    id: "p_tabla",
    title: "Con tabla",
    spec: {
      version: 1,
      blocks: [
        {
          id: "b1",
          type: "database",
          source: "t_libro",
          view: { layout: "table", filter: [{ field: "f_estado", op: "is", value: "o_leido" }] },
        },
      ],
    },
  };
  await openApp(page, "/?still", { pages: [own] });
  await openInTree(page, "Con tabla");
  await expect(titles(page)).toHaveText([/^Ficciones/]);
  for (const back of [() => page.keyboard.press("Control+z"), () => undo(page)]) {
    await removeFilter(page, db(page), "Estado es Leído");
    await expect(rows(page)).toHaveCount(3);
    await expect(toast(page)).toContainText("Filtro quitado");
    await back();
    await expect(titles(page)).toHaveText([/^Ficciones/]);
  }
});

test("problem 538 · several days in a cell are written as the app writes a day, and are added and taken out in it; Esc keeps them and Ctrl+Z puts back the ones before", async ({
  page,
}) => {
  await withLecturas(page);
  const days = cell(row(page, "Artículo inventado 9"), "Sesiones");
  await expect(days).toHaveText("16 oct 2026, 23 oct 2026");
  await days.click();
  const box = page.getByRole("dialog", { name: "Sesiones" });
  await box.getByRole("button", { name: "Quitar 16 oct 2026" }).click();
  await box.getByRole("button", { name: "Añadir un día" }).click();
  const added = box.locator("input[type=date]").last();
  await expect(added).toBeFocused();
  await added.fill("2026-11-02");
  await page.keyboard.press("Escape");
  await expect(days).toHaveText("23 oct 2026, 2 nov 2026");
  // One change, whatever was done in the box.
  await expect
    .poll(() => sent(page, "PUT api/data/rows/l1 "))
    .toEqual([expect.stringContaining('"f_sesiones":["2026-10-23","2026-11-02"]')]);
  await page.keyboard.press("Control+z");
  await expect(days).toHaveText("16 oct 2026, 23 oct 2026");
  // The year in two figures, the box closed before the field is left: the day is not lost.
  await days.click();
  await box.getByRole("button", { name: "Añadir un día" }).click();
  await box.locator("input[type=date]").last().fill("0026-11-09");
  await page.keyboard.press("Escape");
  await expect(days).toHaveText("16 oct 2026, 23 oct 2026, 9 nov 2026");
  // An empty one opens with a day to write; left empty, nothing is saved.
  const none = cell(row(page, "Artículo inventado 10"), "Sesiones");
  await none.click();
  await expect(box.locator("input[type=date]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  expect(await sent(page, "PUT api/data/rows/l2 ")).toEqual([]);
});

test("problem 538 · days the server refuses go back to the ones before, and it is said", async ({
  page,
}) => {
  await withLecturas(page);
  const days = cell(row(page, "Artículo inventado 9"), "Sesiones");
  await fault(page, { on: "PUT api/data/rows/l1", status: 400, error: "bad-values" });
  await days.click();
  await page.getByRole("button", { name: "Quitar 16 oct 2026" }).click();
  await page.keyboard.press("Escape");
  await expect(toast(page)).toBeVisible();
  await expect(days).toHaveText("16 oct 2026, 23 oct 2026");
});

test("problem 544 · with 20 views, «+» and «Duplicar» say that is the most and make none", async ({
  page,
}) => {
  const views = Array.from({ length: 20 }, (_, i) => ({
    id: `v_${i + 1}`,
    name: `Vista ${i + 1}`,
    layout: "table",
  }));
  await withLecturas(page, { views });
  const tabs = head(page).getByRole("tab");
  await expect(tabs).toHaveCount(20);
  await head(page).getByRole("button", { name: "Añadir vista" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lista" }).click();
  await expect(toast(page)).toHaveText("Máximo 20 vistas");
  await tabs.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(toast(page)).toHaveText("Máximo 20 vistas");
  await expect(tabs).toHaveCount(20);
  expect(await sent(page, "PUT api/data/types/t_lecturas/row-ui")).toEqual([]);
});

test("task 223 · several days in a cell and a row's menu, in English", async ({ page }) => {
  await inBrowser(page, "en");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { collections: [lecturas()] });
  await openInTree(page, "Lecturas");
  const days = cell(row(page, "Artículo inventado 9"), "Sesiones");
  await expect(days).toHaveText("16 Oct 2026, 23 Oct 2026");
  await days.click();
  await expect(page.getByRole("button", { name: "Remove 16 Oct 2026" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a day" })).toBeVisible();
  await page.keyboard.press("Escape");
  await rowMenu(page, "Artículo inventado 10");
  await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("problem 538 · on a phone several days are added and taken out in a sheet, wholly in sight", async ({
    page,
  }) => {
    await openApp(page, "/?still", { collections: [lecturas()] });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Lecturas" }).tap();
    await page.locator(".m-item-main", { hasText: "Artículo inventado 9" }).tap();
    await page.getByRole("button", { name: "Propiedades" }).tap();
    const days = page.locator(".m-bottom-sheet").getByRole("button", { name: /^Sesiones: / });
    await days.click();
    const box = page.getByRole("dialog", { name: "Sesiones" });
    await box.getByRole("button", { name: "Añadir un día" }).click();
    for (const b of await box.locator("input, button").all()) {
      const at = await b.boundingBox();
      expect((at?.x ?? -1) >= 0 && (at?.x ?? 0) + (at?.width ?? 0) <= 390).toBe(true);
    }
    await box.locator("input[type=date]").last().fill("2026-11-02");
    await page.keyboard.press("Escape");
    await expect(days).toHaveText("16 oct 2026, 23 oct 2026, 2 nov 2026");
  });
});
