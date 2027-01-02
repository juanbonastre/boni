import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  addFilter,
  elsewhere,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  recorded,
  setLayout,
} from "./fixtures.ts";

/**
 * A collection used all day (task 219; the numbers are the test campaign's problems): its table by the keyboard, what
 * «Nuevo» makes under a filter, its views, its columns and a list's values put in order, taken out and brought back,
 * and «Mis datos». Ctrl+Z over a cell is typed-kept.spec.ts's and a change of kind table.spec.ts's.
 */
const rows = (page: Page) => page.locator(".db-table tbody tr[data-row]");
const row = (page: Page, title: string) =>
  rows(page).filter({ has: page.locator("td.is-title", { hasText: title }) });
/** A cell's value, by its column: what a screen reader hears is «Columna: valor». */
const cell = (line: Locator, column: string) =>
  line.getByRole("button", { name: new RegExp(`^${column}: `) });
const titles = (page: Page) => page.locator(".db-table tbody td.is-title");
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Deshacer" }).click();
const heads = (page: Page) => page.locator(".db-table thead .th-name");
const columnMenu = async (page: Page, name: string) => {
  await page.locator(".db-table thead").getByRole("button", { name, exact: true }).click();
  return page.getByRole("dialog", { name: `Columna «${name}»` });
};
/** «Libros» open; `written`, values its books have before (by id). */
async function books(
  page: Page,
  opts: Options = {},
  width = 1440,
  written: Record<string, Record<string, unknown>> = {},
) {
  await page.setViewportSize({ width, height: 900 });
  await openApp(page, "/?still", opts);
  for (const [id, values] of Object.entries(written))
    await elsewhere(page, "PUT", `api/data/rows/${id}`, { values });
  await openInTree(page, "Libros");
  await expect(rows(page).first()).toBeVisible();
}
/** What is typed goes in the name of the row just made. */
const naming = (page: Page) => expect(page.locator(".db-edit .db-input")).toBeFocused();

test("problems 103, 168, 268 and 269 · a table by the keyboard: the arrows go from cell to cell, a letter starts writing, F2 renames, and what was left has the focus again", async ({
  page,
}) => {
  await books(page);
  const rayuela = row(page, "Rayuela");
  const status = cell(rayuela, "Estado");
  await status.focus();
  // Its column and its value, both.
  await expect(status).toHaveAccessibleName("Estado: Leyendo");
  await page.keyboard.press("ArrowRight");
  const pages = cell(rayuela, "Páginas");
  await expect(pages).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(cell(rows(page).nth(1), "Páginas")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  // A digit over a value writes in its place; saved, the focus is on the cell.
  await page.keyboard.type("712", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(pages).toHaveText("712");
  await expect(pages).toBeFocused();
  // Esc writing one goes back to its cell, and Esc on the cell does not leave the collection.
  await page.keyboard.type("9");
  await page.keyboard.press("Escape");
  await expect(pages).toBeFocused();
  await expect(pages).toHaveText("712");
  await page.keyboard.press("Escape");
  await expect(pages).toBeFocused();
  // The options of a list: the arrows go through them, each heard as a choice.
  await page.keyboard.press("ArrowLeft");
  await expect(status).toBeFocused();
  await page.keyboard.press("Enter");
  const options = page.getByRole("dialog", { name: "Estado" }).getByRole("menuitemradio");
  await expect(options.first()).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(options.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(status).toBeFocused();
  // F2 on a title renames it; and back from a row's page, that row has the focus.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("F2");
  await naming(page);
  await page.keyboard.press("Escape");
  const title = rayuela.locator(".db-title-open");
  await expect(title).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  await page.keyboard.press("Escape");
  await expect(title).toBeFocused();
});

test("problem 109 · «Nuevo» under a filter makes a row the filter takes, seen, and Ctrl+Z takes it out", async ({
  page,
}) => {
  await books(page);
  await addFilter(page, page.locator(".db"), "Estado", "Leído");
  await expect(rows(page)).toHaveCount(1);
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await naming(page);
  await page.keyboard.type("El Aleph", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(2);
  await expect(cell(row(page, "El Aleph"), "Estado")).toHaveText("Leído");
  // Its name, then the row.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(rows(page)).toHaveCount(1);
  await expect(titles(page)).toHaveText(/^Ficciones/);
});

test("problem 110 · a column's numbers are written as Boni's language does, with the decimals of the one that has most", async ({
  page,
}) => {
  await books(page, {}, 1440, { r1: { f_paginas: 120.5 }, r2: { f_paginas: -30.54 } });
  await expect(cell(row(page, "Rayuela"), "Páginas")).toHaveText("120,50");
  await expect(cell(row(page, "Ficciones"), "Páginas")).toHaveText("-30,54");
  // One under another by their decimals.
  const ends = await page.locator(".db-table td.num .db-cell").evaluateAll((all) =>
    all.flatMap((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return e.textContent?.includes(",") ? [Math.round(r.getBoundingClientRect().right)] : [];
    }),
  );
  expect(ends).toHaveLength(2);
  expect(ends[0]).toBe(ends[1]);
});

test("problems 167 and 276 · «Seleccionar todas» chooses every row, the ones not drawn too; the names of the columns stay in sight as the rows go by", async ({
  page,
}) => {
  await books(page, { books: 117 });
  await expect(rows(page)).toHaveCount(50);
  await page
    .locator(".db-table thead")
    .getByRole("checkbox", { name: "Seleccionar todas" })
    .click();
  await expect(page.locator(".db-selinfo-count")).toHaveText("120 seleccionadas");
  await page.keyboard.press("Escape");
  await rows(page).nth(45).scrollIntoViewIfNeeded();
  await expect(rows(page).first()).not.toBeInViewport();
  await expect(page.locator(".db-stick-in")).toContainText("Páginas");
  await expect(page.locator(".db-stick-in")).toBeInViewport();
  // Only for the pointer: the keyboard has the table's own.
  await expect(page.locator(".db-stick-in :is(button, input):not([tabindex='-1'])")).toHaveCount(0);
});

test("problem 276 · a table wider than its window goes sideways from a bar at the window's bottom, with its rows still below", async ({
  page,
}) => {
  await books(page, { books: 60 }, 880);
  const bar = page.locator(".db-side-scroll");
  await expect(bar).toBeInViewport();
  await expect(rows(page).last()).not.toBeInViewport();
  const last = page.locator(".db-table-wrap th", { hasText: "Relacionado" });
  await expect(last).not.toBeInViewport();
  await bar.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect(last).toBeInViewport();
});

test("problem 169 · a search finds a name whatever its accents, in the table and in a relation's list", async ({
  page,
}) => {
  await books(page, {}, 1440, { r2: { f_titulo: "Núñez y Lucía" } });
  await page.locator(".db-head").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-head").getByRole("textbox", { name: "Buscar" }).fill("nunez");
  await expect(row(page, "Núñez y Lucía")).toHaveCount(1);
  // In its values too, not only in its name.
  await page.locator(".db-head").getByRole("textbox", { name: "Buscar" }).fill("pendiente");
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, "Pedro Páramo")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await cell(row(page, "Pedro Páramo"), "Relacionado").click();
  await expect(page.getByRole("menuitemcheckbox")).toHaveText([
    /^Núñez y Lucía/,
    /^Pedro Páramo/,
    /^Rayuela/,
  ]);
  await page.getByRole("textbox", { name: "Buscar por título" }).fill("lucia nunez");
  await expect(page.getByRole("menuitemcheckbox")).toHaveText(["Núñez y Lucía"]);
});

test("problem 170 · a row deleted leaves «Recientes», and comes back there with Ctrl+Z", async ({
  page,
}) => {
  await books(page);
  await row(page, "Rayuela").locator(".db-title-open").click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  await page.keyboard.press("Escape");
  const recent = page.locator(".sidebar").getByRole("button", { name: "Rayuela", exact: true });
  await expect(recent.first()).toBeVisible();
  await row(page, "Rayuela").hover();
  await row(page, "Rayuela").getByRole("button", { name: "Borrar: Rayuela" }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(recent).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(rows(page)).toHaveCount(3);
  await expect(recent.first()).toBeVisible();
});

test("problems 171 and 174 · a view changes places by dragging it or from its menu, and one deleted comes back whole with «Deshacer»", async ({
  page,
}) => {
  await books(page);
  const tabs = page.locator(".db-head").getByRole("tab");
  await addFilter(page, page.locator(".db"), "Estado", "Leído");
  await page.getByRole("button", { name: "Añadir vista" }).click();
  await page.locator(".db-layout-tile", { hasText: "Lista" }).click();
  await expect(tabs).toHaveText(["Tabla", "Lista"]);
  await tabs.nth(1).dragTo(tabs.nth(0));
  await expect(tabs).toHaveText(["Lista", "Tabla"]);
  await tabs.nth(0).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mover a la derecha" }).click();
  await expect(tabs).toHaveText(["Tabla", "Lista"]);
  await tabs.nth(0).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Eliminar vista" }).click();
  await expect(tabs).toHaveText(["Lista"]);
  await expect(toast(page)).toContainText("Vista «Tabla» eliminada");
  await undo(page);
  // Where it was, open, with its filter.
  await expect(tabs).toHaveText(["Tabla", "Lista"]);
  await expect(page.locator(".db-bar-filters .db-chip.on")).toHaveText("Estado es Leído");
  await expect(rows(page)).toHaveCount(1);
});

const REST = ["Favorito", "Relacionado"];
test("problem 172 · a column changes places by its head, in «Propiedades» with the arrows and from its menu, in this view alone", async ({
  page,
}) => {
  await books(page);
  await expect(heads(page)).toHaveText(["Título", "Estado", "Páginas", "Terminado", ...REST]);
  await page
    .locator('.db-table th[data-key="f_paginas"] .th-button')
    .dragTo(page.locator('.db-table th[data-key="f_estado"]'), {
      targetPosition: { x: 10, y: 10 },
    });
  await expect(heads(page)).toHaveText(["Título", "Páginas", "Estado", "Terminado", ...REST]);
  await page.getByRole("button", { name: "Ajustes de la vista" }).click();
  await page.getByRole("menuitem", { name: /^Propiedades/ }).click();
  await page.getByRole("button", { name: "Mover «Páginas»" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(heads(page)).toHaveText(["Título", "Estado", "Páginas", "Terminado", ...REST]);
  await expect(page.getByRole("button", { name: "Mover «Páginas»" })).toBeFocused();
  await page.keyboard.press("Escape");
  await (await columnMenu(page, "Páginas"))
    .getByRole("menuitem", { name: "Mover a la derecha" })
    .click();
  await expect(heads(page)).toHaveText(["Título", "Estado", "Terminado", "Páginas", ...REST]);
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/data/types/t_libro/row-ui ") && r.includes('"order":['),
      ),
    )
    .toBe(true);
});

test("problem 173 · a view sorts by a second field where the first one ties", async ({ page }) => {
  await books(page, {}, 1440, {
    r1: { f_estado: "o_leido", f_paginas: 90 },
    r2: { f_estado: "o_leido", f_paginas: 10 },
  });
  await page.locator(".db-head").getByRole("button", { name: "Ordenar" }).click();
  const box = page.getByRole("dialog", { name: "Ordenar" });
  await box.getByRole("menuitem", { name: "Estado" }).click();
  await box.getByRole("menuitem", { name: "Páginas" }).click();
  // A list's values in their own order, not their letters'.
  await expect(titles(page)).toHaveText([/^Pedro Páramo/, /^Ficciones/, /^Rayuela/]);
  await box.getByRole("menuitemradio", { name: "Páginas: Descendente" }).click();
  await expect(titles(page)).toHaveText([/^Pedro Páramo/, /^Rayuela/, /^Ficciones/]);
  await box.getByRole("button", { name: "Quitar «Estado» del orden" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".db-bar-sorts")).toHaveText("Páginas");
});

test("task 277 · a cell edited in the column a table goes by leaves its row under the next click, also when it is refused; it is put in order on leaving the rows, and so is what Ctrl+Z takes back", async ({
  page,
}) => {
  await books(page, {}, 1440, {
    r1: { f_paginas: 10 },
    r2: { f_paginas: 20 },
    r3: { f_paginas: 30 },
  });
  await page.locator(".db-head").getByRole("button", { name: "Ordenar" }).click();
  await page
    .getByRole("dialog", { name: "Ordenar" })
    .getByRole("menuitem", { name: "Páginas" })
    .click();
  await page.keyboard.press("Escape");
  const [first, second, third] = (await titles(page).allInnerTexts()).map(
    (x) => new RegExp(`^${x.split("\n")[0]}`),
  );
  // Its place on the screen, where the next click goes: the first row's box is another row's if it leaves.
  const pages = cell(rows(page).first(), "Páginas");
  await pages.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("900", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(pages).toHaveText("900");
  await expect(titles(page)).toHaveText([first!, second!, third!]);
  // Tab goes on to the next cell of that row.
  await page.keyboard.press("Tab");
  await expect(rows(page).first().locator(":focus")).toHaveCount(1);
  // The next click, on another cell of that row, and an option of it chosen in its list.
  await cell(rows(page).first(), "Estado").click();
  await page
    .getByRole("dialog", { name: "Estado" })
    .getByRole("menuitemradio", { name: "Leído" })
    .click();
  await expect(cell(rows(page).first(), "Estado")).toHaveText("Leído");
  await expect(titles(page)).toHaveText([first!, second!, third!]);
  // Out of its rows, in order; and both taken back, where it was.
  const out = () => page.locator(".db-bar").click({ position: { x: 600, y: 10 } });
  await out();
  await expect(titles(page)).toHaveText([second!, third!, first!]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(cell(rows(page).last(), "Páginas")).toHaveText("10");
  await out();
  await expect(titles(page)).toHaveText([first!, second!, third!]);
  // One the server refuses, or with no network: said, and no row moves.
  for (const [way, said] of [
    [{ status: 400 }, "No se pudo guardar el cambio"],
    [{}, "Sin conexión"],
  ] as const) {
    await fault(page, { on: "PUT api/data/rows/", ...way });
    await pages.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("800", { delay: 15 });
    await page.keyboard.press("Enter");
    await expect(toast(page).filter({ hasText: said })).toBeVisible();
    await expect(titles(page)).toHaveText([first!, second!, third!]);
    await fault(page, null);
  }
});

test("task 285 · the foot of a table adds up no euros with yen when the currency is a column of its own, in English too", async ({
  page,
}) => {
  const of = (id: string, name: string, type: string, key: string) => ({ id, key, name, type });
  const collection = (currencies: string[]) => ({
    inTree: true,
    type: {
      id: "t_01m7viaje",
      key: "viaje",
      name: "Gastos del viaje",
      titleField: "f_t",
      roles: { amount: "f_a" },
      fields: [
        of("f_t", "Título", "text", "titulo"),
        of("f_a", "Importe", "number", "importe"),
        of("f_m", "Moneda", "text", "currency"),
      ],
      rowUi: {
        open: false,
        hidden: [],
        views: [{ id: "v_uno", name: "Todo", layout: "table", calc: { f_a: "sum" } }],
      },
    },
    rows: currencies.map((c, i) => ({
      id: `g${i}`,
      values: { f_t: `Gasto ${i}`, f_a: -100 * (i + 1), f_m: c },
    })),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [language, currencies, sum] of [
    ["es", ["EUR", "", "EUR"], "-600"],
    ["es", ["EUR", "JPY", "EUR"], "—"],
    ["en", ["EUR", "JPY", "EUR"], "—"],
  ] as const) {
    await openApp(page, "/?still", { language, collections: [collection([...currencies])] });
    await openInTree(page, "Gastos del viaje");
    await expect(page.locator(".db-calc-value")).toHaveText(sum);
  }
});

test("problems 175, 177 and 275 · in a list each value is whole and has its column, and the head stays where it was from layout to layout", async ({
  page,
}) => {
  const long = "Historia muy larga de un libro inventado ".repeat(8).trim();
  await books(page, {}, 1920, {
    r1: { f_fin: "2026-12-31" },
    r2: { f_fin: "2027-01-11" },
    r3: { f_titulo: long },
  });
  await setLayout(page, page.locator(".db"), "Lista");
  const values = page.locator(".db-list-row", { hasText: / 202\d/ });
  await expect(values).toHaveCount(2);
  const dates = page.locator('.db-list-row [title="Terminado"]').filter({ hasText: "202" });
  // By its box a list goes by title: «Ficciones», «Rayuela» (D-168).
  await expect(dates).toHaveText(["11 ene 2027", "31 dic 2026"]);
  const x = (await dates.evaluateAll((all) =>
    all.map((e) => e.getBoundingClientRect().x),
  )) as number[];
  expect(x[0]).toBe(x[1]);
  expect(
    await dates.evaluateAll((all) => all.every((e) => e.scrollWidth <= e.clientWidth + 1)),
  ).toBe(true);
  // A text over its room ends in «…» (which a flex box does not draw for its own text).
  const cut = page.locator(".db-list-row .db-card-title .db-cell", {
    hasText: "Historia muy larga",
  });
  expect(
    await cut.evaluate((e) => [
      e.scrollWidth > e.clientWidth,
      getComputedStyle(e).display,
      getComputedStyle(e).textOverflow,
    ]),
  ).toEqual([true, "block", "ellipsis"]);
  const at = async () => {
    const b = await page.locator(".db-head").boundingBox();
    return b && [Math.round(b.x), Math.round(b.width)];
  };
  const list = await at();
  await setLayout(page, page.locator(".db"), "Calendario");
  await expect(page.locator(".db-cal-grid")).toBeVisible();
  expect(await at()).toEqual(list);
});

test("problem 176 · a window of 800 px folds the sidebar by itself, its button opens it, and it is back with the room", async ({
  page,
}) => {
  await books(page, {}, 1280);
  const sidebar = page.locator(".sidebar");
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(sidebar).toHaveCount(0);
  await expect(heads(page).nth(3)).toBeInViewport();
  await page.getByRole("button", { name: /^Mostrar la barra lateral/ }).click();
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sidebar).toBeVisible();
});

test("problem 277 · a collection only to read has its table under its title", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await openInTree(page, "Llamadas a modelos");
  await expect(rows(page).first()).toBeVisible();
  const x = async (l: Locator) => (await l.boundingBox())?.x ?? 0;
  const [title, first] = [page.locator(".cols-title"), page.locator(".db-table thead th").first()];
  expect(Math.abs((await x(title)) - (await x(first)))).toBeLessThan(2);
});

test("problems 179 and 180 · a list's values: one refused goes back to the name it has; each has its colour and its place, and one in use goes with «Deshacer»", async ({
  page,
}) => {
  await books(page);
  const menu = await columnMenu(page, "Estado");
  await menu.getByRole("menuitem", { name: "Editar propiedad" }).click();
  await menu.getByRole("menuitem", { name: /^Valores/ }).click();
  const names = menu.getByRole("textbox", { name: /^Valor «/ });
  const written = () => names.evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
  const was = ["Pendiente", "Leyendo", "Leído"];
  expect(await written()).toEqual(was);
  await names.nth(1).fill("pendiente");
  await names.nth(1).press("Enter");
  await expect(toast(page)).toContainText("Ya hay un valor con ese nombre");
  await expect.poll(written).toEqual(was);
  await names.nth(1).fill("  ");
  await names.nth(1).press("Enter");
  await expect(toast(page)).toContainText("Un valor necesita un nombre");
  await expect.poll(written).toEqual(was);
  await menu.getByRole("button", { name: "Color de «Leyendo»" }).click();
  await menu.getByRole("radio", { name: "Rojo" }).click();
  await expect
    .poll(async () => (await recorded(page)).requests.at(-1))
    .toContain('"name":"Leyendo","color":"red"');
  await menu.getByRole("button", { name: "Mover «Leyendo»" }).focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(written).toEqual(["Leyendo", "Pendiente", "Leído"]);
  // Rayuela has it: it is taken out of there too, and comes back.
  await menu.getByRole("button", { name: "Quitar «Leyendo»" }).click();
  await expect.poll(written).toEqual(["Pendiente", "Leído"]);
  await expect(toast(page)).toContainText("Valor «Leyendo» quitado de 1 fila");
  await expect(cell(row(page, "Rayuela"), "Estado")).toHaveAccessibleName("Estado: vacío");
  await undo(page);
  await expect(cell(row(page, "Rayuela"), "Estado")).toHaveText("Leyendo");
});

test("problem 181 · a column deleted takes its filter with it, and «Deshacer» brings both back", async ({
  page,
}) => {
  await books(page);
  await addFilter(page, page.locator(".db"), "Estado", "Leído");
  const chip = page.locator(".db-bar-filters .db-chip.on");
  await expect(chip).toHaveText("Estado es Leído");
  await (await columnMenu(page, "Estado")).getByRole("menuitem", { name: "Borrar" }).click();
  await expect(chip).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText("Esta colección ya no existe.")).toHaveCount(0);
  await undo(page);
  await expect(chip).toHaveText("Estado es Leído");
  await expect(rows(page)).toHaveCount(1);
});

test("problem 183 · what the AI sees of a collection changes with a word of it and «Deshacer»", async ({
  page,
}) => {
  await books(page);
  const pill = page.locator(".protect-pill");
  await expect(pill).toHaveText("Visible");
  await pill.click();
  await page.getByRole("menuitemradio", { name: /^Opaca/ }).click();
  await expect(toast(page)).toContainText("«Libros» ahora es Opaca");
  await expect(pill).toHaveText("Opaca");
  await undo(page);
  await expect(pill).toHaveText("Visible");
  // «Privada» says how to go back, which is only on its page and with its name (A-04).
  await pill.click();
  await page.getByRole("menuitemradio", { name: /^Privada/ }).click();
  await expect(toast(page)).toContainText("desbloquéala en su página");
  await expect(toast(page).getByRole("button", { name: "Deshacer" })).toHaveCount(0);
});

// ---------- «Mis datos» ----------
const mine = async (page: Page, opts: Options = {}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos", exact: true }).click();
  await expect(rows(page).first()).toBeVisible();
};

test("problems 184 and 185 · in «Mis datos» a name left empty says why it stays, and a collection deleted comes back with Ctrl+Z after its notice is gone", async ({
  page,
}) => {
  await mine(page);
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await naming(page);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Recetas", { delay: 15 });
  await page.keyboard.press("Enter");
  const made = row(page, "Recetas");
  await expect(made).toHaveCount(1);
  await made.locator(".db-title-open").dblclick();
  await naming(page);
  await page.locator(".db-edit .db-input").fill("");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Hace falta un nombre: se queda el que tenía.");
  await expect(made).toHaveCount(1);
  await made.hover();
  await made.getByRole("button", { name: "Borrar: Recetas" }).click();
  await expect(made).toHaveCount(0);
  await toast(page).waitFor({ state: "hidden", timeout: 15_000 });
  await page.keyboard.press("Control+z");
  await expect(made).toHaveCount(1);
});

test("problem 186 · «Padre» offers only what the row can go inside: never itself, its daughters or a page", async ({
  page,
}) => {
  await mine(page, { agenda: "mother" });
  await cell(row(page, "Agenda"), "Padre").click();
  const offered = page.locator(".pop-box").locator("[role^=menuitem]");
  await expect(offered.filter({ hasText: "Libros" })).toHaveCount(1);
  for (const no of ["Agenda", "Tareas", "Eventos", "Gastos"])
    await expect(offered.filter({ hasText: new RegExp(`^${no}`) })).toHaveCount(0);
});

test("problem 187 · Esc with a card's panel open in the diagram closes the panel and stays in «Mis datos»", async ({
  page,
}) => {
  await mine(page);
  await setLayout(page, page.locator(".db"), "Diagrama");
  await page.locator(".react-flow__node").filter({ hasText: "Libros" }).last().click();
  const panel = page.locator(".data-panel");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".data-diagram")).toBeVisible();
});

test("task 219 · several rows deleted and the server fails, or is not there, at one: that one stays, it is said, and Ctrl+Z brings back the others", async ({
  page,
}) => {
  await books(page);
  for (const way of [{ status: 500, error: "disk" }, {}]) {
    for (const title of ["Rayuela", "Ficciones", "Pedro Páramo"])
      await page.getByRole("checkbox", { name: `Seleccionar: ${title}` }).click();
    await fault(page, { on: "DELETE api/data/rows/r2", ...way });
    await page.keyboard.press("Delete");
    await expect(titles(page)).toHaveText([/^Ficciones/]);
    await expect(toast(page)).toContainText("Borrados 2 de 3. No se pudo guardar el cambio");
    await fault(page, null);
    await page.keyboard.press("Control+z");
    await expect(rows(page)).toHaveCount(3);
  }
});

test("task 219 · a collection's level the server refuses, or never hears of, stays as it was and says so", async ({
  page,
}) => {
  await books(page);
  const pill = page.locator(".protect-pill");
  for (const way of [{ status: 500, error: "disk" }, {}]) {
    await fault(page, { on: "PUT api/data/types/t_libro/protection", ...way });
    await pill.click();
    await page.getByRole("menuitemradio", { name: /^Opaca/ }).click();
    await expect(toast(page)).toContainText(/\S/);
    await expect(toast(page)).not.toContainText("ahora es");
    await expect(pill).toHaveText("Visible");
    await fault(page, null);
  }
});

test("task 219 · a table's second sort and a collection's level, in English", async ({ page }) => {
  await books(page, { language: "en" });
  await page.locator(".db-head").getByRole("button", { name: "Sort" }).click();
  const box = page.getByRole("dialog", { name: "Sort" });
  await box.getByRole("menuitem", { name: "Estado" }).click();
  await expect(box).toContainText("Then sort by");
  await page.keyboard.press("Escape");
  await page.locator(".protect-pill").click();
  await page.getByRole("menuitemradio", { name: /^Opaque/ }).click();
  await expect(toast(page)).toContainText("“Libros” is now Opaque");
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".protect-pill")).toHaveText("Visible");
});

test("task 219 · «Mis datos»: a name the server refuses goes back and says why; with no connection it says so too", async ({
  page,
}) => {
  await mine(page);
  const rename = async (to: string) => {
    await row(page, "Libros").locator(".db-title-open").dblclick();
    await naming(page);
    await page.keyboard.press("Control+a");
    await page.keyboard.type(to);
    await page.keyboard.press("Enter");
  };
  await fault(page, { on: "PUT api/data/rows/sys_data_t_libro", status: 409, error: "taken" });
  await rename("Agenda");
  await expect(toast(page)).toContainText("Ya hay");
  await expect(row(page, "Libros")).toHaveCount(1);
  await fault(page, { on: "PUT api/data/rows/sys_data_t_libro" });
  await rename("Lecturas");
  await expect(toast(page)).toContainText("Sin conexión");
});

test("task 219 · «Mis datos» opened again shows a collection renamed in another tab", async ({
  page,
}) => {
  await mine(page);
  await elsewhere(page, "PUT", "api/data/rows/sys_data_t_libro", {
    values: { f_titulo: "Lecturas" },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Automatizaciones" }).click();
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos", exact: true }).click();
  await expect(row(page, "Lecturas")).toHaveCount(1);
  await expect(row(page, "Libros")).toHaveCount(0);
});

test("task 219 · «Mis datos» in English: a name left empty says why it stays", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en" });
  await page.locator(".sidebar").getByRole("button", { name: "My data", exact: true }).click();
  await row(page, "Libros").locator(".db-title-open").dblclick();
  await naming(page);
  await page.locator(".db-edit .db-input").fill("");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("It needs a name");
  await expect(row(page, "Libros")).toHaveCount(1);
});

test("task 219 · «Mis datos» loaded again with a name half written: the browser asks first, and it is still there", async ({
  page,
}) => {
  await inBrowser(page);
  await mine(page);
  await row(page, "Libros").locator(".db-title-open").dblclick();
  await naming(page);
  // One it cannot take: nothing else holds it.
  const long = "n".repeat(90);
  await page.locator(".db-edit .db-input").fill(long);
  await page.keyboard.press("Enter");
  const question = page.waitForEvent("dialog");
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page.locator(".db-edit .db-input")).toHaveValue(long);
});

for (const where of ["Libros", "Lecturas"])
  test(`D-194 · a menu opened beside Boni's floating window opens over it, and what is typed in it is seen: ${where === "Libros" ? "a collection" : "a table in a page"}`, async ({
    page,
  }) => {
    const blocks = [{ id: "b_db", type: "database", source: "t_libro", view: { layout: "table" } }];
    await openApp(page, "/?still", {
      pages: [{ id: "p_l", title: "Lecturas", spec: { version: 1, blocks } }],
    });
    await page
      .locator(".sidebar")
      .getByRole("button", { name: where, exact: true })
      .first()
      .click();
    const opens = page.locator(".db-head").getByRole("button", { name: "Ordenar" });
    await opens.click();
    const menu = page.locator(".pop-box");
    await expect(menu).toBeVisible();
    const at = await menu.boundingBox();
    if (!at) throw new Error("no menu");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+e");
    const win = page.locator(".boni-window");
    await expect(win).toBeVisible();
    // His window left where the right half of that menu opens.
    await win.evaluate(
      (el, place) => {
        el.style.setProperty("--boni-right", `${place.right}px`);
        el.style.setProperty("--boni-bottom", `${place.bottom}px`);
      },
      { right: 1280 - (at.x + at.width / 2) - 400, bottom: 900 - at.y - 600 },
    );
    await opens.click();
    await expect(menu).toBeVisible();
    const [under, over] = [await win.boundingBox(), await menu.boundingBox()];
    if (!under || !over) throw new Error("not drawn");
    const x = Math.min(over.x + over.width, under.x + under.width) - 6;
    const y = Math.max(over.y, under.y) + 6;
    expect([x > under.x, x > over.x, y < over.y + over.height]).toEqual([true, true, true]);
    expect(
      await page.evaluate(
        ([px, py]) => !!document.elementFromPoint(px as number, py as number)?.closest(".pop-box"),
        [x, y],
      ),
    ).toBe(true);
  });
