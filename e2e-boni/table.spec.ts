import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type FakePage,
  fault,
  grown,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
  setLayout,
} from "./fixtures.ts";

/**
 * A collection's table (decided 2026-10-30): each column as wide as its kind of value, widened by its edge and kept;
 * a title opens its row with a click and is renamed with a double click; rows chosen by their box, by the margin
 * left of it, with Ctrl and Shift, deleted together with one Undo; the right button's menu. And what is open shows
 * lit in the sidebar's «Páginas», unfolded down to it.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

async function libros(page: Page, pages?: FakePage[], more: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { ...more, ...(pages ? { pages } : {}) });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
}
const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`${selector} is not on screen`);
  return b;
};
const sent = async (page: Page, start: string, part: string) =>
  (await recorded(page)).requests.some((r) => r.startsWith(start) && r.includes(part));

test("columns as wide as their values, widened by their edge and kept; a title opens its row, a double click renames it", async ({
  page,
}) => {
  await libros(page);
  const table = page.locator(".db-table");
  // Not stretched to the page: the title 280 px, a number 110, a relation 190, the table as wide as its columns and
  // centred, the head's options ending where it ends.
  const wide = await box(page, ".db-table");
  expect(Math.round(wide.width)).toBe(1022);
  const doc = await box(page, ".doc");
  const content = await box(page, ".content");
  expect(
    Math.abs(doc.x - content.x - (content.x + content.width - doc.x - doc.width)),
  ).toBeLessThan(2);
  const add = await box(page, ".db-head .btn.primary");
  expect(Math.abs(add.x + add.width - (wide.x + wide.width))).toBeLessThan(2);
  const title = table.locator("th.is-title");
  expect(Math.round((await title.boundingBox())?.width ?? 0)).toBe(280);
  expect(
    Math.round((await table.locator("th", { hasText: "Páginas" }).boundingBox())?.width ?? 0),
  ).toBe(110);
  // The first column under the collection's title; the boxes in the page's margin.
  expect(
    Math.abs((await title.boundingBox())!.x - (await box(page, ".cols-title")).x),
  ).toBeLessThan(2);
  // Its edge dragged 120 px: wider, kept for the account; a double click on it brings the usual width back.
  const edge = await box(page, ".db-table th.is-title .col-resize");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 + 120, edge.y + edge.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await title.boundingBox())?.width ?? 0)).toBe(400);
  await expect
    .poll(() => sent(page, "PUT api/data/types/t_libro/row-ui", '"widths":{"f_titulo":400}'))
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/table-widths.png` });
  await page.locator(".db-table th.is-title .col-resize").dblclick();
  await expect.poll(async () => Math.round((await title.boundingBox())?.width ?? 0)).toBe(280);
  // A double click renames: the whole name chosen, typing replaces it; the row is not opened.
  await table.getByRole("button", { name: "Título: Pedro Páramo", exact: true }).dblclick();
  const input = table.getByRole("textbox", { name: "Título" });
  await expect(input).toBeFocused();
  await page.keyboard.type("El llano en llamas", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "PUT api/data/rows/r3 ", "El llano en llamas")).toBe(true);
  await page.waitForTimeout(400);
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  // A click opens it.
  await table.getByRole("button", { name: "Título: Rayuela", exact: true }).click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
});

test("a collection's page in every layout: centred, as wide as what it shows, the head's options ending with it", async ({
  page,
}) => {
  await libros(page);
  const centred = async () => {
    const doc = await box(page, ".doc");
    const content = await box(page, ".content");
    expect(
      Math.abs(doc.x - content.x - (content.x + content.width - doc.x - doc.width)),
    ).toBeLessThan(2);
    return doc;
  };
  const endsWith = async (selector: string) => {
    const add = await box(page, ".db-head .btn.primary");
    const b = await box(page, selector);
    expect(Math.abs(add.x + add.width - (b.x + b.width))).toBeLessThan(2);
    return b;
  };
  // Three books: a gallery three cards wide, a board of its columns, a list as wide as the minimum.
  await setLayout(page, page.locator(".db"), "Galería");
  await centred();
  expect(Math.round((await endsWith(".db-gallery")).width)).toBe(3 * 232 - 12);
  await setLayout(page, page.locator(".db"), "Tablero");
  await centred();
  await endsWith(".db-board");
  await page.screenshot({ path: `${SHOTS}/collection-board.png` });
  await setLayout(page, page.locator(".db"), "Lista");
  // A list fills the width, as the calendar does: its values keep their columns (problems 177 and 275).
  const list = Math.round((await centred()).width);
  expect(list).toBeGreaterThan(900);
  await endsWith(".db-list");
  await setLayout(page, page.locator(".db"), "Calendario");
  const doc = await centred();
  expect(doc.width).toBeGreaterThan((await box(page, ".content")).width - 2 * 48 - 2);
});

test("rows chosen by their box, the margin, Ctrl and Shift; deleted together with one Undo; the right button's menu", async ({
  page,
}) => {
  await libros(page);
  const table = page.locator(".db-table");
  const rows = table.locator("tbody tr");
  const check = (i: number) => rows.nth(i).getByRole("checkbox", { name: /^Seleccionar: / });
  const chosen = table.locator("tbody tr.selected");
  // The boxes show under the pointer (or once one is chosen).
  await expect(check(0)).toHaveCSS("opacity", "0");
  await rows.nth(0).hover();
  await expect(check(0)).toHaveCSS("opacity", "1");
  await check(0).click();
  await expect(chosen).toHaveCount(1);
  const bar = page.getByRole("toolbar", { name: "Filas seleccionadas" });
  await expect(bar).toContainText("1 seleccionada");
  // Shift: the run to the third; Ctrl in the margin left of the second takes it out.
  await check(2).click({ modifiers: ["Shift"] });
  await expect(chosen).toHaveCount(3);
  const left = (await box(page, ".db-table")).x;
  const second = await rows.nth(1).boundingBox();
  if (!second) throw new Error("no second row");
  await page.keyboard.down("Control");
  await page.mouse.click(left - 12, second.y + second.height / 2);
  await page.keyboard.up("Control");
  await expect(chosen).toHaveCount(2);
  await expect(bar).toContainText("2 seleccionadas");
  // The head keeps its options; a click on one lets go of the rows.
  await expect(page.locator(".db-head").getByRole("button", { name: "Nuevo" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/table-selection.png` });
  await page.locator(".db-head").getByRole("button", { name: "Ajustes de la vista" }).click();
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Anywhere in the margin up to the sidebar lights the row beside the pointer and chooses it alone.
  const margin = (await box(page, ".content")).x + 6;
  await page.mouse.move(margin, second.y + second.height / 2);
  await expect(table.locator("tbody tr.lit")).toHaveText(/Ficciones/);
  await page.mouse.click(margin, second.y + second.height / 2);
  await expect(chosen).toHaveText(/Ficciones/);
  // Esc lets go; so does a click outside the table.
  await page.keyboard.press("Escape");
  await expect(chosen).toHaveCount(0);
  await page.mouse.click(left - 12, second.y + second.height / 2);
  await expect(chosen).toHaveCount(1);
  await page.locator(".cols-title").click();
  await expect(chosen).toHaveCount(0);
  await page.mouse.click(left - 12, second.y + second.height / 2);
  await expect(chosen).toHaveText(/Ficciones/);
  // Ctrl+click on a title adds its row instead of opening it; Supr sends both to the trash, one Undo brings them back.
  await table
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click({ modifiers: ["Control"] });
  await expect(chosen).toHaveCount(2);
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(1);
  await expect(page.locator(".toast")).toContainText("2 elementos borrados");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(rows).toHaveCount(3);
  // The right button on a row not chosen chooses it alone and opens its menu; «Cambiar nombre» writes in place.
  const pedro = rows.filter({ hasText: "Pedro Páramo" });
  await pedro.click({ button: "right", position: { x: 120, y: 10 } });
  const menu = page.getByRole("dialog", { name: "Opciones de la fila" });
  await grown(menu);
  // It opens where the pointer is (decided 2026-11-03: the menus opened elsewhere; task 39).
  const at = (await pedro.boundingBox()) as { x: number; y: number };
  const opened = (await menu.boundingBox()) as { x: number; y: number };
  expect(Math.abs(opened.x - (at.x + 120))).toBeLessThan(6);
  expect(Math.abs(opened.y - (at.y + 10))).toBeLessThan(6);
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Abrir",
    "Ver en el mapa",
    "¿De dónde viene?",
    "Cambiar nombre",
    "Duplicar",
    "Mover a…",
    "Ejecutar automatización…",
    "Copiar enlace",
    "Borrar",
  ]);
  await expect(chosen).toHaveText(/Pedro Páramo/);
  await page.screenshot({ path: `${SHOTS}/table-menu.png` });
  await menu.getByRole("menuitem", { name: "Cambiar nombre" }).click();
  await expect(table.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("Los de abajo", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "PUT api/data/rows/r3 ", "Los de abajo")).toBe(true);
  // Renaming let go of it (problem 25). With several chosen, the menu deletes them all.
  await expect(chosen).toHaveCount(0);
  await check(1).click();
  await check(0).click();
  await rows.nth(0).click({ button: "right", position: { x: 120, y: 10 } });
  await expect(menu.getByRole("menuitem")).toHaveText(["Borrar 2"]);
  // «Mover a…» (F10, entities.move): the owner's other collections, never Boni's own; the note leaves the table.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(chosen).toHaveCount(0);
  await rows.filter({ hasText: "Rayuela" }).click({ button: "right", position: { x: 120, y: 10 } });
  await menu.getByRole("menuitem", { name: "Mover a…" }).click();
  await expect(menu.getByRole("menuitem", { name: "Libros" })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "Correos" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Documentos" }).click();
  await expect
    .poll(() => sent(page, "PUT api/data/rows/", '"type":"t_private_documentos"'))
    .toBe(true);
  await expect(rows).toHaveCount(2);
  // What has no place there is said: it is not lost, and comes back with «Deshacer».
  await expect(page.locator(".toast")).toContainText(
    "Movida a Documentos. Sin sitio allí: Estado, Páginas",
  );
});

test("«Mover a…» from the keyboard: the collections take the focus, and Enter moves the row (task 258)", async ({
  page,
}) => {
  await libros(page);
  const menu = page.getByRole("dialog", { name: "Opciones de la fila" });
  const row = page.locator(".db-table tbody tr").filter({ hasText: "Rayuela" });
  await row.click({ button: "right", position: { x: 120, y: 10 } });
  await menu.getByRole("menuitem", { name: "Mover a…" }).press("Enter");
  await expect(menu.getByRole("menuitem", { name: "Documentos" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Movida a Documentos");
});

test("the right button on a card (task 42): the board's, the gallery's and the list's open the row's menu where the pointer is", async ({
  page,
}) => {
  await libros(page);
  const menu = page.getByRole("dialog", { name: "Opciones de la fila" });
  const opens = async (card: ReturnType<Page["locator"]>) => {
    await card.click({ button: "right", position: { x: 40, y: 10 } });
    await grown(menu);
    const at = (await card.boundingBox()) as { x: number; y: number };
    const opened = (await menu.boundingBox()) as { x: number; y: number };
    expect(Math.abs(opened.x - (at.x + 40))).toBeLessThan(6);
    expect(Math.abs(opened.y - (at.y + 10))).toBeLessThan(6);
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Abrir",
      "Ver en el mapa",
      "¿De dónde viene?",
      "Cambiar nombre",
      "Duplicar",
      "Mover a…",
      "Ejecutar automatización…",
      "Copiar enlace",
      "Borrar",
    ]);
    await expect(card).toHaveClass(/menu-open/);
  };
  // The board: «Cambiar nombre» writes the card's title in place.
  await setLayout(page, page.locator(".db"), "Tablero");
  await opens(page.locator(".db-board .db-card", { hasText: "Pedro Páramo" }));
  await page.screenshot({ path: `${SHOTS}/board-menu.png` });
  await menu.getByRole("menuitem", { name: "Cambiar nombre" }).click();
  await expect(page.locator(".db-board").getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("Los de abajo", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".db-board .db-card", { hasText: "Los de abajo" })).toHaveCount(1);
  await expect.poll(() => sent(page, "PUT api/data/rows/r3 ", "Los de abajo")).toBe(true);
  // The gallery: «Borrar» sends the card to the trash, its toast's Undo brings it back.
  await setLayout(page, page.locator(".db"), "Galería");
  const cards = page.locator(".db-gallery .db-card");
  await opens(cards.filter({ hasText: /^Ficciones/ }));
  await menu.getByRole("menuitem", { name: "Borrar" }).click();
  await expect(cards).toHaveCount(2);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(cards).toHaveCount(3);
  // The list: «Abrir» opens the row as a page; Escape closes the menu without doing anything.
  await setLayout(page, page.locator(".db"), "Lista");
  const rayuela = page.locator(".db-list .db-list-row", { hasText: "Rayuela" });
  await opens(rayuela);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await opens(rayuela);
  await menu.getByRole("menuitem", { name: "Abrir" }).click();
  await inFull(page);
  await expect(page.locator(".topbar .crumbs")).toHaveText(/Libros\s*\/\s*Rayuela/);
});

test("a view's settings as Notion's (tasks 41 and 69): its name, a short list saying what each is now, each with its panel", async ({
  page,
}) => {
  await libros(page);
  const head = page.locator(".db-head");
  const options = head.getByRole("button", { name: "Ajustes de la vista" });
  const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
  const list = box.getByRole("menuitem");
  await options.click();
  await expect(box.getByRole("textbox", { name: "Nombre de la vista" })).toHaveValue("Tabla");
  await expect(list).toHaveText([
    /^Diseño\s*Tabla/,
    /^Propiedades\s*5 visibles/,
    /^Filtrar$/,
    /^Ordenar$/,
    /^Agrupar$/,
    /^Columnas de sistema$/,
    /^Mostrar sus notas en la barra$/,
    /^Duplicar vista$/,
  ]);
  await page.screenshot({ path: `${SHOTS}/view-options.png` });
  // «Agrupar» (task 76): a table groups by a column, and «Sin agrupar» takes it back.
  await list.filter({ hasText: "Agrupar" }).click();
  await box.getByRole("menuitemradio", { name: "Estado", exact: true }).click();
  await expect(page.locator(".db-table .db-group-head")).toHaveCount(3);
  await box.getByRole("menuitemradio", { name: "Sin agrupar" }).click();
  await expect(page.locator(".db-table .db-group-head")).toHaveCount(0);
  await box.getByRole("button", { name: "Volver: Agrupar" }).click();
  // «Ordenar»: by a column, up and then down; back on the list, it says so.
  await list.filter({ hasText: "Ordenar" }).click();
  const titles = page.locator(".db-table tbody td.is-title");
  await box.getByRole("menuitem", { name: "Título" }).click();
  await expect(titles).toHaveText([/^Ficciones/, /^Pedro Páramo/, /^Rayuela/]);
  await box.getByRole("menuitemradio", { name: "Descendente" }).click();
  await expect(titles).toHaveText([/^Rayuela/, /^Pedro Páramo/, /^Ficciones/]);
  await page.screenshot({ path: `${SHOTS}/view-options-sort.png` });
  await box.getByRole("button", { name: "Volver: Ordenar" }).click();
  await expect(list.filter({ hasText: "Ordenar" })).toHaveText(/Título ↓/);
  // «Propiedades»: one hidden from the view.
  await list.filter({ hasText: "Propiedades" }).click();
  await box.getByRole("menuitemcheckbox", { name: "Páginas" }).click();
  await expect(page.locator(".db-table thead")).not.toContainText("Páginas");
  await box.getByRole("button", { name: "Volver: Propiedades" }).click();
  await expect(list.filter({ hasText: "Propiedades" })).toHaveText(/4 visibles/);
  // «Filtrar»: the view's rules, as the head's «Filtro».
  await list.filter({ hasText: "Filtrar" }).click();
  await expect(box.getByRole("button", { name: "Añadir filtro" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/view-options-filter.png` });
  // Closed and opened again, it is the list again; the collection's notes in the sidebar, from here too.
  await page.keyboard.press("Escape");
  await options.click();
  await expect(list.first()).toHaveText(/^Diseño/);
  await box.getByRole("menuitem", { name: "Mostrar sus notas en la barra" }).click();
  await expect.poll(() => sent(page, "PUT api/data/types/t_libro/tree ", "true")).toBe(true);
  await expect(box.getByRole("menuitem", { name: "Ocultar sus notas de la barra" })).toBeVisible();
  // «Diseño»: the board groups by a list (the view, named after its layout, takes the new one's name); the calendar
  // shows by a date, and other collections with dates.
  await list.filter({ hasText: "Diseño" }).click();
  await box.getByRole("radio", { name: "Tablero" }).click();
  await box.getByRole("button", { name: "Volver: Diseño" }).click();
  await expect(list).toHaveText([
    /^Diseño\s*Tablero/,
    /^Propiedades/,
    /^Filtrar/,
    /^Ordenar/,
    /^Agrupar\s*Estado/,
    /^Ocultar sus notas de la barra/,
    /^Duplicar vista/,
  ]);
  await expect(head.getByRole("tab")).toHaveText(["Tablero"]);
  await list.filter({ hasText: "Diseño" }).click();
  await box.getByRole("radio", { name: "Calendario" }).click();
  await box.getByRole("button", { name: "Volver: Diseño" }).click();
  await expect(list.filter({ hasText: "Fecha" })).toHaveText(/^Fecha\s*Terminado/);
  await expect(list.filter({ hasText: "Columnas de sistema" })).toHaveCount(0);
});

test("«Filtro avanzado» (task 75): rules joined by «y» or «o», one chip «2 reglas» beside the plain ones, kept with the view; «Quitar filtro» takes it whole", async ({
  page,
}) => {
  await libros(page);
  const head = page.locator(".db-head");
  const titles = page.locator(".db-table tbody td.is-title");
  const bar = page.locator(".db-bar");
  // «+ Filtro», under the properties: «Filtro avanzado», its editor open at once with «Donde Título contiene…».
  await head.getByRole("button", { name: "Filtro" }).click();
  const add = page.getByRole("dialog", { name: "Añadir filtro" });
  await expect(add.getByRole("menuitem").last()).toHaveText("Filtro avanzado");
  await add.getByRole("menuitem", { name: "Filtro avanzado" }).click();
  const group = page.locator(".db-filter-group");
  const rows = group.locator(".db-filter-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator(".db-filter-lead")).toHaveText("Donde");
  await expect(rows.first().getByRole("combobox", { name: "Propiedad" })).toHaveValue("f_titulo");
  await expect(rows.first().getByRole("combobox", { name: "Condición" })).toHaveValue("contains");
  // Until a rule has its value it hides nothing.
  await expect(titles).toHaveCount(3);
  await rows.first().getByRole("textbox", { name: "Valor" }).fill("ray");
  await rows.first().getByRole("textbox", { name: "Valor" }).press("Enter");
  await expect(titles).toHaveText([/^Rayuela/]);
  // «+ Añadir regla»: «y» first, both must hold (none does); «o», one must.
  await group.getByRole("button", { name: "Añadir regla" }).click();
  await expect(rows).toHaveCount(2);
  await rows.nth(1).getByRole("combobox", { name: "Propiedad" }).selectOption({ label: "Estado" });
  await rows.nth(1).getByRole("combobox", { name: "Valor" }).selectOption({ label: "Leído" });
  await expect(titles).toHaveCount(0);
  await rows.nth(1).getByRole("combobox", { name: "Unión" }).selectOption({ label: "o" });
  await expect(titles).toHaveCount(2);
  await expect(titles.filter({ hasText: "Rayuela" })).toHaveCount(1);
  await expect(titles.filter({ hasText: "Ficciones" })).toHaveCount(1);
  // A third rule says the same word, chosen on the second.
  await group.getByRole("button", { name: "Añadir regla" }).click();
  await expect(rows.nth(2).locator(".db-filter-lead")).toHaveText("o");
  await page.screenshot({ path: `${SHOTS}/advanced-filter.png` });
  await rows.nth(2).getByRole("button", { name: "Quitar regla" }).click();
  await page.keyboard.press("Escape");
  // One chip in the bar, its rules in words on hover; kept with the view in the account.
  const chip = bar.locator(".db-bar-filters .db-chip.on");
  await expect(chip).toHaveText("2 reglas");
  await expect(chip).toHaveAttribute("title", "Título contiene ray o Estado es Leído");
  await expect
    .poll(() => sent(page, "PUT api/data/types/t_libro/row-ui ", '"join":"or"'))
    .toBe(true);
  // Beside a plain rule, all hold: read, and «ray» or read.
  await bar.getByRole("button", { name: "Añadir filtro" }).click();
  await page
    .getByRole("dialog", { name: "Añadir filtro" })
    .getByRole("menuitem", { name: "Estado" })
    .click();
  await page.getByRole("combobox", { name: "Valor" }).selectOption({ label: "Leído" });
  await page.keyboard.press("Escape");
  await expect(chip).toHaveText(["2 reglas", "Estado es Leído"]);
  await expect(titles).toHaveText([/^Ficciones/]);
  // The view's settings show it too, as an advanced filter, and add one.
  await head.getByRole("button", { name: "Ajustes de la vista" }).click();
  const settings = page.getByRole("dialog", { name: "Ajustes de la vista" });
  await settings.getByRole("menuitem", { name: "Filtrar 2" }).click();
  await expect(settings.locator(".db-filter-group .db-filter-row")).toHaveCount(2);
  await expect(settings.getByRole("button", { name: "Filtro avanzado" })).toBeVisible();
  await page.keyboard.press("Escape");
  // «Quitar filtro» takes the advanced filter away whole, the plain rule stays.
  await bar.getByRole("button", { name: "Título contiene ray o Estado es Leído" }).click();
  await page.locator(".db-filter-group").getByRole("button", { name: "Quitar filtro" }).click();
  await expect(chip).toHaveText(["Estado es Leído"]);
  await expect(titles).toHaveText([/^Ficciones/]);
});

test("a collection's views as Notion's tabs (task 69): «+» by layout, renamed, duplicated, deleted; the bar of order and filters from their icons; kept in the account", async ({
  page,
}) => {
  await libros(page);
  const head = page.locator(".db-head");
  const tabs = head.getByRole("tab");
  const titles = page.locator(".db-table tbody td.is-title");
  await expect(tabs).toHaveText(["Tabla"]);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  // No bar until its icons ask for it.
  const bar = page.locator(".db-bar");
  await expect(bar).toHaveCount(0);
  // «Ordenar»: the bar, its order's chip open at once; by title, then the other way.
  await head.getByRole("button", { name: "Ordenar" }).click();
  const sortBox = page.getByRole("dialog", { name: "Ordenar" });
  await sortBox.getByRole("menuitem", { name: "Título" }).click();
  await expect(titles).toHaveText([/^Ficciones/, /^Pedro Páramo/, /^Rayuela/]);
  await sortBox.getByRole("menuitemradio", { name: "Descendente" }).click();
  await expect(titles).toHaveText([/^Rayuela/, /^Pedro Páramo/, /^Ficciones/]);
  await page.keyboard.press("Escape");
  await expect(bar.locator(".db-bar-sorts")).toHaveText("Título");
  // «Filtro»: the same bar, «+ Filtro» open; a property, and its chip opens for the value. Until it has one, it hides
  // nothing.
  await head.getByRole("button", { name: "Filtro" }).click();
  await page
    .getByRole("dialog", { name: "Añadir filtro" })
    .getByRole("menuitem", { name: "Estado" })
    .click();
  await expect(titles).toHaveCount(3);
  await page.getByRole("combobox", { name: "Valor" }).selectOption({ label: "Leído" });
  await expect(titles).toHaveText([/^Ficciones/]);
  await page.screenshot({ path: `${SHOTS}/view-bar.png` });
  await page.keyboard.press("Escape");
  await expect(bar.locator(".db-bar-filters .db-chip.on")).toHaveText("Estado es Leído");
  await expect(bar.locator(".db-bar-sep")).toHaveCount(1);
  // Its chip changes it or takes it away; the order's too, and the bar goes with them.
  await bar.getByRole("button", { name: "Estado es Leído" }).click();
  await page.getByRole("button", { name: "Quitar filtro" }).click();
  await expect(titles).toHaveCount(3);
  await bar.getByRole("button", { name: "Ordenar" }).click();
  await sortBox.getByRole("menuitem", { name: "Quitar orden" }).click();
  await expect(bar).toHaveCount(0);
  // The search: rows whose title has the words, nothing kept.
  await head.getByRole("button", { name: "Buscar" }).click();
  await head.getByRole("textbox", { name: "Buscar" }).fill("ray");
  await expect(titles).toHaveText([/^Rayuela/]);
  await page.keyboard.press("Escape");
  await expect(titles).toHaveCount(3);
  // «+»: a new view by its layout, named after it and open; kept in the account.
  await head.getByRole("button", { name: "Añadir vista" }).click();
  await page
    .getByRole("dialog", { name: "Añadir vista" })
    .getByRole("button", { name: "Tablero" })
    .click();
  await expect(tabs).toHaveText(["Tabla", "Tablero"]);
  await expect(head.getByRole("tab", { name: "Tablero" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".db-board")).toBeVisible();
  await expect.poll(() => sent(page, "PUT api/data/types/t_libro/row-ui ", "Tablero")).toBe(true);
  await page.screenshot({ path: `${SHOTS}/view-tabs.png` });
  // A double click renames it in place; the right button duplicates it or deletes it (never the last one).
  await head.getByRole("tab", { name: "Tablero" }).dblclick();
  const rename = head.getByRole("textbox", { name: "Nombre de la vista" });
  await expect(rename).toBeFocused();
  await rename.fill("Por estado");
  await rename.press("Enter");
  await expect(tabs).toHaveText(["Tabla", "Por estado"]);
  // Escape keeps the name it had; the menu's «Cambiar nombre» renames it in place too.
  await head.getByRole("tab", { name: "Por estado" }).dblclick();
  await expect(rename).toBeFocused();
  await page.keyboard.type("Otro nombre");
  await page.keyboard.press("Escape");
  await expect(tabs).toHaveText(["Tabla", "Por estado"]);
  await head.getByRole("tab", { name: "Tabla" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
  await expect(rename).toBeFocused();
  await page.keyboard.type("Todos");
  await page.keyboard.press("Enter");
  await expect(tabs).toHaveText(["Todos", "Por estado"]);
  // The view's settings: its name too.
  await head.getByRole("tab", { name: "Por estado" }).click();
  await head.getByRole("button", { name: "Ajustes de la vista" }).click();
  const named = page
    .getByRole("dialog", { name: "Ajustes de la vista" })
    .getByRole("textbox", { name: "Nombre de la vista" });
  await named.fill("Por lectura");
  await named.press("Enter");
  await page.keyboard.press("Escape");
  await expect(tabs).toHaveText(["Todos", "Por lectura"]);
  await head.getByRole("tab", { name: "Por lectura" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicar vista" }).click();
  await expect(tabs).toHaveText(["Todos", "Por lectura", "Por lectura (copia)"]);
  await head.getByRole("tab", { name: "Por lectura (copia)" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Eliminar vista" }).click();
  await expect(tabs).toHaveText(["Todos", "Por lectura"]);
  await expect(head.getByRole("tab", { name: "Por lectura" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Back on «Todos», all its rows; the account has the views as they are now (one request for a burst).
  await head.getByRole("tab", { name: "Todos" }).click();
  await expect(titles).toHaveCount(3);
  await expect
    .poll(async () => {
      const puts = (await recorded(page)).requests.filter((r) =>
        r.startsWith("PUT api/data/types/t_libro/row-ui "),
      );
      const last = puts.at(-1) ?? "";
      const body = JSON.parse(last.slice(last.indexOf("{")) || "{}") as {
        views?: { name: string; layout: string }[];
      };
      return (body.views ?? []).map((v) => `${v.name}:${v.layout}`);
    })
    .toEqual(["Todos:table", "Por lectura:board"]);
});

test("what is open shows lit in «Páginas», unfolded down to it: a record, its collection, a page inside another", async ({
  page,
}) => {
  const blank = { version: 1 as const, blocks: [] };
  await libros(page, [
    { id: "viajes", title: "Viajes", spec: blank },
    { id: "sierra", title: "Preparar el viaje a la sierra", parent: "viajes", spec: blank },
  ]);
  const side = page.locator(".sidebar");
  const tree = side.getByRole("list", { name: "Páginas" });
  const recent = side.getByRole("list", { name: "Recientes" });
  const book = page.locator(".row-doc .doc-title");
  // Libros does not show its notes in the tree: an open book lights Libros.
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect(book).toHaveValue("Rayuela");
  await expect(tree.locator(".tree-row.active")).toHaveText(/Libros/);
  // With its eye, Libros unfolds to the book when the book is opened again.
  await tree.locator(".tree-row", { hasText: "Libros" }).hover();
  await tree.getByRole("button", { name: "Mostrar sus notas en la barra: Libros" }).click();
  await expect(tree.getByRole("button", { name: "Mostrar subpáginas: Libros" })).toBeVisible();
  await recent.getByRole("button", { name: "Libros" }).click();
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await inFull(page);
  await expect(book).toHaveValue("Rayuela");
  await expect(tree.locator(".tree-row.active")).toHaveText("Rayuela");
  // A page inside a folded one: opened from «Recientes», the one above unfolds.
  const sierra = "Preparar el viaje a la sierra";
  await tree.getByRole("button", { name: sierra, exact: true }).click();
  await expect(page.locator(".doc-title")).toHaveValue(sierra);
  await tree.getByRole("button", { name: "Ocultar subpáginas: Viajes" }).click();
  await expect(tree.getByRole("button", { name: sierra, exact: true })).toHaveCount(0);
  await recent.getByRole("button", { name: "Libros" }).click();
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await recent.getByRole("button", { name: sierra }).click();
  await expect(tree.locator(".page-row.active")).toHaveText(sierra);
  // «Páginas» folded by hand: it opens again to show what was opened.
  await side.getByRole("button", { name: "Páginas", exact: true }).click();
  await expect(tree).toHaveCount(0);
  await recent.getByRole("button", { name: "Rayuela" }).click();
  await expect(book).toHaveValue("Rayuela");
  await expect(tree.locator(".tree-row.active")).toHaveText("Rayuela");
  await page.screenshot({ path: `${SHOTS}/tree-reveal.png` });
});

test("a column's menu, as Notion's: renamed in place, its kind, a list's values, hidden, deleted with Undo; «+» adds one (task 40)", async ({
  page,
}) => {
  await libros(page);
  const table = page.locator(".db-table");
  const header = table.locator("thead");
  // A click on a column's name opens its menu under it; the name is written in place.
  await header.getByRole("button", { name: "Páginas", exact: true }).click();
  const menu = page.getByRole("dialog", { name: "Columna «Páginas»" });
  await expect(menu.getByRole("textbox", { name: "Nombre" })).toBeFocused();
  await expect(menu.locator("[role^=menuitem]")).toHaveText([
    "Editar propiedad",
    "Cambiar tipo",
    "Filtrar",
    "Ordenar",
    "Agrupar",
    "Calcular",
    "Fijar",
    "Ocultar",
    "Ajustar texto",
    "Mover a la izquierda",
    "Mover a la derecha",
    "Insertar a la izquierda",
    "Insertar a la derecha",
    "Duplicar",
    "Borrar",
  ]);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Hojas", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(header.getByRole("button", { name: "Hojas", exact: true })).toBeVisible();
  expect(await sent(page, "PUT api/data/types/t_libro/fields/f_paginas", '"name":"Hojas"')).toBe(
    true,
  );
  // A list's values: one added, its name and id kept for the rest.
  await header.getByRole("button", { name: "Estado", exact: true }).click({ button: "right" });
  const estado = page.getByRole("dialog", { name: "Columna «Estado»" });
  await estado.getByRole("menuitem", { name: "Editar propiedad" }).click();
  await estado.getByRole("menuitem", { name: /^Valores/ }).click();
  await estado.getByRole("textbox", { name: "Añadir un valor" }).fill("Abandonado");
  await page.keyboard.press("Enter");
  await expect(estado.getByRole("textbox", { name: "Valor «Abandonado»" })).toBeVisible();
  expect(
    await sent(
      page,
      "PUT api/data/types/t_libro/fields/f_estado",
      '{"id":"o_leido","name":"Leído","color":',
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  // Its kind changes with its values, converted; nothing is asked when none is lost (problem 178).
  await header.getByRole("button", { name: "Hojas", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cambiar tipo" }).click();
  await page.getByRole("menuitemradio", { name: "Texto", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Tipo cambiado");
  // «+»: a new column, named, of a kind.
  await header.getByRole("button", { name: "Nueva columna" }).click();
  const add = page.getByRole("dialog", { name: "Nueva columna" });
  await add.getByRole("textbox", { name: "Nombre" }).fill("Editorial");
  await add.getByRole("menuitem", { name: "Texto", exact: true }).click();
  await expect(header.getByRole("button", { name: "Editorial", exact: true })).toBeVisible();
  // Out with Undo, its values kept.
  await header.getByRole("button", { name: "Editorial", exact: true }).click();
  await page.getByRole("menuitem", { name: "Borrar", exact: true }).click();
  await expect(header.getByRole("button", { name: "Editorial", exact: true })).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(header.getByRole("button", { name: "Editorial", exact: true })).toBeVisible();
  // «Ocultar»: this view stops showing it.
  await header.getByRole("button", { name: "Editorial", exact: true }).click();
  await page.getByRole("menuitem", { name: "Ocultar" }).click();
  await expect(header.getByRole("button", { name: "Editorial", exact: true })).toHaveCount(0);
  // The title column changes its name and what the view does with it; it is not grouped by, hidden, duplicated or
  // deleted, and nothing goes left of it (task 76).
  await header.getByRole("button", { name: "Título", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Columna «Título»" }).locator("[role^=menuitem]"),
  ).toHaveText([
    "Filtrar",
    "Ordenar",
    "Calcular",
    "Fijar",
    "Ajustar texto",
    "Insertar a la derecha",
  ]);
});

test("a column's menu does its thing in the view (filter, sort, group, calculate, pin, wrap), saved with it, and in the collection (insert beside, duplicate with Undo) (task 76)", async ({
  page,
}) => {
  await libros(page);
  const table = page.locator(".db-table");
  const header = table.locator("thead");
  const column = async (name: string, entry: string) => {
    await header.getByRole("button", { name, exact: true }).click();
    await page
      .getByRole("dialog", { name: `Columna «${name}»` })
      .locator("[role^=menuitem]")
      .filter({ hasText: new RegExp(`^${entry}`) })
      .click();
  };
  const saved = (part: string) =>
    expect.poll(() => sent(page, "PUT api/data/types/t_libro/row-ui", part)).toBe(true);
  const titles = () => table.locator("tbody td.is-title").allInnerTexts();
  // «Filtrar»: a rule on the column, its editor open for its value.
  await column("Estado", "Filtrar");
  await expect(page.locator(".db-bar .db-chip.on")).toHaveCount(1);
  await expect(page.locator(".pop-box .db-filters")).toBeVisible();
  await page.keyboard.press("Escape");
  await saved('"filter":[{"field":"f_estado","op":"is"}]');
  // Again on the same column: the rule it has, opened, not a second one.
  await column("Estado", "Filtrar");
  await expect(page.locator(".pop-box .db-filters")).toBeVisible();
  await expect(page.locator(".db-bar .db-chip.on")).toHaveCount(1);
  await page.keyboard.press("Escape");
  // «Ordenar»: by this column, either way.
  await column("Título", "Ordenar");
  await page.getByRole("menuitemradio", { name: "Descendente" }).click();
  await expect.poll(titles).toEqual(["Rayuela", "Pedro Páramo", "Ficciones"]);
  await saved('"sort":{"field":"f_titulo","desc":true}');
  // «Agrupar»: the rows under each of the list's values, in its order, with how many.
  await column("Estado", "Agrupar");
  await expect(table.locator(".db-group-head")).toHaveText(["Pendiente1", "Leyendo1", "Leído1"]);
  await saved('"group":"f_estado"');
  // A group shuts and opens with a click on its head.
  await table.locator(".db-group-head").first().click();
  await expect.poll(titles).toEqual(["Rayuela", "Ficciones"]);
  await table.locator(".db-group-head").first().click();
  // Shift takes a run of the rows as they are on the screen, group by group, not in the list's order.
  await expect.poll(titles).toEqual(["Pedro Páramo", "Rayuela", "Ficciones"]);
  const box2 = (i: number) =>
    table
      .locator("tbody tr:has(td.is-title)")
      .nth(i)
      .getByRole("checkbox", { name: /^Seleccionar: / });
  await box2(1).click({ force: true });
  await box2(2).click({ modifiers: ["Shift"], force: true });
  await expect(table.locator("tbody tr.selected td.is-title")).toHaveText(["Rayuela", "Ficciones"]);
  await page.keyboard.press("Escape");
  await expect(table.locator("tbody tr.selected")).toHaveCount(0);
  // «Calcular»: the result at the table's foot, over every row the view keeps.
  await column("Páginas", "Calcular");
  await page.getByRole("menuitemradio", { name: "Suma", exact: true }).click();
  await expect(table.locator("tfoot .db-calc.on")).toHaveText("Suma600");
  await saved('"calc":{"f_paginas":"sum"}');
  // «Fijar»: the columns up to it stay while the rest scroll sideways.
  await column("Estado", "Fijar");
  await expect(header.locator("th.pinned")).toHaveCount(3);
  await expect(header.locator("th.pin-edge")).toHaveAttribute("data-key", "f_estado");
  await saved('"pin":"f_estado"');
  // «Ajustar texto»: its values over several lines.
  await column("Título", "Ajustar texto");
  await expect(table.locator("tbody td.is-title.wrap")).toHaveCount(3);
  await saved('"wrap":["f_titulo"]');
  // The view keeps all of it, on the server (the same on every device): its last save has every choice.
  const last = (await recorded(page)).requests
    .filter((r) => r.startsWith("PUT api/data/types/t_libro/row-ui"))
    .at(-1);
  for (const part of [
    '"group":"f_estado"',
    '"calc":{"f_paginas":"sum"}',
    '"pin":"f_estado"',
    '"wrap":["f_titulo"]',
    '"sort":{"field":"f_titulo","desc":true}',
  ])
    expect(last).toContain(part);
  // «Insertar a la derecha»: a new column right of it, its menu open to name it.
  await column("Estado", "Insertar a la derecha");
  const named = page.getByRole("dialog", { name: "Columna «Propiedad»" });
  await expect(named.getByRole("textbox", { name: "Nombre" })).toBeFocused();
  expect(
    await sent(
      page,
      "POST api/data/types/t_libro/fields",
      '"beside":{"field":"f_estado","side":"right"}',
    ),
  ).toBe(true);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Editorial", { delay: 15 });
  await page.keyboard.press("Enter");
  const names = () => header.locator("th[data-key] .th-name").allInnerTexts();
  await expect
    .poll(names)
    .toEqual(["Título", "Estado", "Editorial", "Páginas", "Terminado", "Favorito", "Relacionado"]);
  // «Insertar a la izquierda»: left of it.
  await column("Páginas", "Insertar a la izquierda");
  await expect(named.getByRole("textbox", { name: "Nombre" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect
    .poll(names)
    .toEqual([
      "Título",
      "Estado",
      "Editorial",
      "Propiedad",
      "Páginas",
      "Terminado",
      "Favorito",
      "Relacionado",
    ]);
  // «Duplicar»: a copy right of it, with its values; the toast's «Deshacer» takes it out.
  await column("Páginas", "Duplicar");
  const copy = header.getByRole("button", { name: "Páginas (copia)", exact: true });
  await expect(copy).toBeVisible();
  await expect(table.locator("tbody tr").filter({ hasText: "Rayuela" })).toContainText("600600");
  await page
    .locator(".toast")
    .filter({ hasText: "duplicada" })
    .getByRole("button", { name: "Deshacer" })
    .click();
  await expect(copy).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/column-menu.png` });
});

const deleteColumn = async (page: Page, name: string) => {
  await page.locator(".db-table thead").getByRole("button", { name, exact: true }).click();
  await page.getByRole("menuitem", { name: "Borrar", exact: true }).click();
  await expect(
    page.locator(".db-table thead").getByRole("button", { name, exact: true }),
  ).toHaveCount(0);
};
const addColumnOf = async (page: Page, name: string, kind: string) => {
  const header = page.locator(".db-table thead");
  await header.getByRole("button", { name: "Nueva columna" }).click();
  const add = page.getByRole("dialog", { name: "Nueva columna" });
  await add.getByRole("textbox", { name: "Nombre" }).fill(name);
  await add.getByRole("menuitem", { name: kind, exact: true }).click();
  await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
};

test("a letter typed as a list's cell opens is not lost, however late the next frame comes (task 213, 49)", async ({
  page,
}) => {
  await libros(page);
  await addColumnOf(page, "Prioridad", "Lista");
  const cell = page
    .locator(".db-table tbody tr")
    .first()
    .getByRole("button", { name: /^Prioridad: / });
  const find = page
    .getByRole("dialog", { name: "Prioridad" })
    .getByRole("textbox", { name: "Buscar o añadir" });
  await cell.focus();
  // A busy machine: every frame half a second late.
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => window.setTimeout(() => frame(f), 500);
  });
  await page.keyboard.press("Enter");
  await page.keyboard.type("Alta");
  await expect(find).toHaveValue("Alta");
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText("Alta");
});

test("a list column just made has no values: the first one typed in a cell makes it, and the rest are found or added there (task 213, 49)", async ({
  page,
}) => {
  await libros(page);
  const rows = page.locator(".db-table tbody tr");
  await addColumnOf(page, "Prioridad", "Lista");
  const cell = (i: number) => rows.nth(i).getByRole("button", { name: /^Prioridad: / });
  const box = page.getByRole("dialog", { name: "Prioridad" });
  const find = box.getByRole("textbox", { name: "Buscar o añadir" });
  // Esc with something typed: nothing is made, and the cell has the focus again.
  await cell(0).click();
  await expect(find).toBeFocused();
  await page.keyboard.type("Media", { delay: 15 });
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(cell(0)).toBeFocused();
  // From the keyboard alone: the first value.
  await page.keyboard.press("Enter");
  await expect(find).toHaveValue("");
  await page.keyboard.type("Alta", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(cell(0)).toHaveText("Alta");
  expect(
    await sent(page, "PUT api/data/types/t_libro/fields/f_prioridad", '{"options":[{"name":"Alta'),
  ).toBe(true);
  await expect.poll(() => sent(page, "PUT api/data/rows/", '"f_prioridad":"o_alta"')).toBe(true);
  // Part of a value's name finds it, whatever its case; a new one is offered as such.
  await cell(1).click();
  await find.fill("al");
  await expect(box.locator("[role^=menuitem]")).toHaveText(["Alta", "Añadir «al»"]);
  await page.keyboard.press("Enter");
  await expect(cell(1)).toHaveText("Alta");
  await cell(2).click();
  await find.fill("ALTA");
  await expect(box.locator("[role^=menuitem]")).toHaveText(["Alta"]);
  await find.fill("Baja");
  await box.getByRole("menuitem", { name: "Añadir «Baja»" }).click();
  await expect(cell(2)).toHaveText("Baja");
  // A list of several keeps its menu open and takes one after another.
  await addColumnOf(page, "Temas", "Lista múltiple");
  const temas = rows.nth(0).getByRole("button", { name: /^Temas: / });
  await temas.click();
  const several = page
    .getByRole("dialog", { name: "Temas" })
    .getByRole("textbox", { name: "Buscar o añadir" });
  await expect(several).toBeFocused();
  for (const v of ["Novela", "París"]) {
    await page.keyboard.type(v, { delay: 15 });
    await page.keyboard.press("Enter");
    await expect(temas).toContainText(v);
    await expect(several).toHaveValue("");
  }
  await expect(temas.locator(".db-pill")).toHaveText(["Novela", "París"]);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: `${SHOTS}/list-first-value.png` });
  // An empty board of a list with no values yet still has where to add.
  await deleteColumn(page, "Estado");
  await deleteColumn(page, "Prioridad");
  await addColumnOf(page, "Fase", "Lista");
  await page
    .locator(".db-table thead")
    .getByRole("checkbox", { name: "Seleccionar todas" })
    .click();
  await page.getByRole("button", { name: "Borrar 3" }).click();
  await setLayout(page, page.locator(".db"), "Tablero");
  const column = page.locator(".db-board .db-column");
  await expect(column).toHaveCount(1);
  await expect(column).toContainText("Sin Fase");
  await expect(column.getByRole("button", { name: "Nuevo" })).toBeVisible();
});

test("a value that could not be added is said and stays typed, to try again (task 213, 49)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    slow: { path: "api/data/types/t_libro/fields/f_estado", ms: 20, cut: true },
  });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table tbody tr")
    .first()
    .getByRole("button", { name: /^Estado: / })
    .click();
  const find = page.getByRole("dialog", { name: "Estado" }).getByRole("textbox");
  await find.fill("Abandonado");
  // It never arrives, or the server refuses it.
  for (const how of [{ cutAfter: 20 }, { status: 400, error: "bad-options" }]) {
    await fault(page, { on: "PUT api/data/types/t_libro/fields/f_estado", ...how });
    await page.keyboard.press("Enter");
    await expect(page.locator(".toast")).toContainText("No se pudo cambiar la columna");
    await expect(find).toHaveValue("Abandonado");
    await page.locator(".toast").waitFor({ state: "hidden" });
  }
  // It arrives and its answer does not.
  await fault(page, null);
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("No se pudo cambiar la columna");
  await expect(find).toHaveValue("Abandonado");
  expect(await sent(page, "PUT api/data/rows/", "f_estado")).toBe(false);
});

test("«Papelera» with no connection says the deleted columns could not be read, and shows them once it is back (task 213, 50)", async ({
  page,
}) => {
  await libros(page);
  await deleteColumn(page, "Páginas");
  await page.locator(".toast").waitFor({ state: "hidden" });
  const open = () => page.locator(".sidebar").getByRole("button", { name: "Papelera" }).click();
  const columns = page.locator(".find-box").getByRole("region", { name: "Columnas" });
  await fault(page, { on: "GET api/data/" });
  await open();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(columns).toHaveCount(0);
  await page.locator(".find-box").getByRole("button", { name: "Cerrar" }).click();
  await fault(page, null);
  await open();
  await expect(columns.locator(".find-row")).toHaveCount(1);
});

test("a deleted column waits in «Papelera» with its collection: «Restaurar» brings it back with its values, or says why not (task 213, 50)", async ({
  page,
}) => {
  await libros(page);
  const header = page.locator(".db-table thead");
  await deleteColumn(page, "Páginas");
  const trash = page.locator(".find-box");
  const open = async () => {
    await page.locator(".sidebar").getByRole("button", { name: "Papelera" }).click();
    await expect(trash).toBeVisible();
  };
  const close = async () => {
    await trash.getByRole("button", { name: "Cerrar" }).click();
    await expect(trash).toHaveCount(0);
  };
  await open();
  const columns = trash.getByRole("region", { name: "Columnas" });
  await expect(columns.locator(".find-row")).toHaveCount(1);
  await expect(columns.locator(".find-row")).toContainText("PáginasLibros");
  await expect(trash).not.toContainText("La papelera está vacía.");
  await page.screenshot({ path: `${SHOTS}/trash-columns.png` });
  // Its name given to another column meanwhile: said, and it stays in the trash.
  await close();
  await addColumnOf(page, "Páginas", "Texto");
  await open();
  const restore = columns.getByRole("button", { name: "Restaurar: Páginas" });
  await restore.click();
  await expect(page.locator(".toast")).toContainText("Ya hay una columna con ese nombre");
  await expect(restore).toBeVisible();
  await close();
  await deleteColumn(page, "Páginas");
  // Two of one name in the trash, the latest first: the oldest is the one with values.
  await open();
  await expect(restore).toHaveCount(2);
  await restore.nth(1).click();
  await expect(page.locator(".toast").last()).toContainText("Columna «Páginas» restaurada");
  await expect(restore).toHaveCount(1);
  await expect(header.getByRole("button", { name: "Páginas", exact: true })).toBeVisible();
  await expect(page.locator(".db-table tbody tr").filter({ hasText: "Rayuela" })).toContainText(
    "600",
  );
  // The other, restored from another window while this list was open: said, and the list is read again.
  await close();
  await deleteColumn(page, "Páginas");
  await open();
  await expect(restore).toHaveCount(2);
  await page.evaluate(() =>
    (
      window as unknown as { boniDesktop: { request(m: string, p: string, b: object): unknown } }
    ).boniDesktop.request("POST", "api/data/types/t_libro/fields/f_paginas/restore", {}),
  );
  await restore.first().click();
  await expect(restore).toHaveCount(1);
});

test("in English: a value typed in a list's cell and a deleted column in «Trash» (task 213, 49 and 50)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en" });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table tbody tr")
    .first()
    .getByRole("button", { name: /^Estado: / })
    .click();
  const box = page.getByRole("dialog", { name: "Estado" });
  await box.getByRole("textbox", { name: "Find or add" }).fill("Abandonado");
  await expect(box.getByRole("menuitem")).toHaveText(["Add “Abandonado”"]);
  await page.keyboard.press("Escape");
  await page
    .locator(".db-table thead")
    .getByRole("button", { name: "Páginas", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page.locator(".sidebar").getByRole("button", { name: "Trash" }).click();
  await page
    .getByRole("region", { name: "Columns" })
    .getByRole("button", { name: "Restore: Páginas" })
    .click();
  await expect(page.locator(".toast").last()).toContainText("Column “Páginas” restored");
  await expect(page.locator(".find-box")).toContainText("The trash is empty.");
});

test("the cell with the keyboard's focus has a whole border, of every kind, in light and in dark (task 213, 55)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A column of each kind a cell is drawn by, and a file kept in each row.
  await openApp(page, "/?still", {
    bookColumns: [
      ["Notas", "longtext"],
      ["Temas", "multiselect"],
      ["Prestado", "datetime"],
      ["Enlace", "url"],
      ["Correo", "email"],
      ["Telefono", "phone"],
      ["Factura", "file"],
    ],
  });
  await page.evaluate(async () => {
    const { request } = (
      window as unknown as {
        boniDesktop: { request(m: string, p: string, b: object): Promise<unknown> };
      }
    ).boniDesktop;
    for (const id of ["r1", "r2", "r3"])
      await request("PUT", `api/data/rows/${id}`, { values: { f_factura: "a".repeat(64) } });
  });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  const table = page.locator(".db-table");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  // The last column made from the table, so the collections are read again with the rest.
  await addColumnOf(page, "Extra", "Texto");
  await expect(table.locator("thead th[data-key]")).toHaveCount(14);
  /** Which edges of the focused cell show the accent, as painted on the screen. */
  const edges = async () => {
    const at = await page.evaluate(() => {
      const td = document.activeElement?.closest("td");
      const r = td?.getBoundingClientRect();
      const i = td ? [...(td.parentElement?.children ?? [])].indexOf(td) : -1;
      return r
        ? {
            clip: { x: r.x, y: r.y, width: r.width, height: r.height },
            column: td?.closest("table")?.querySelectorAll("thead th")[i]?.textContent ?? "",
          }
        : null;
    });
    if (!at) throw new Error("no cell has the focus");
    const shot = (await page.screenshot({ clip: at.clip })).toString("base64");
    const sides = await page.evaluate(async (png) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      const probe = document.createElement("i");
      probe.style.color = "var(--focus)";
      document.body.append(probe);
      const accent = (getComputedStyle(probe).color.match(/\d+/g) ?? []).map(Number);
      probe.remove();
      ctx.drawImage(image, 0, 0);
      const [w, h] = [image.width, image.height];
      const is = (x: number, y: number) =>
        [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)].every(
          (v, i) => Math.abs(v - (accent[i] ?? 0)) < 10,
        );
      // A side is whole when a line of the focus runs near it at each of nine points of its length.
      const whole = (length: number, at: (along: number, deep: number) => boolean) =>
        Array.from({ length: 9 }, (_, i) => Math.floor(((i + 0.5) * length) / 9)).every((along) =>
          [0, 1, 2, 3].some((deep) => at(along, deep)),
        );
      return {
        top: whole(w, (a, d) => is(a, d)),
        bottom: whole(w, (a, d) => is(a, h - 1 - d)),
        left: whole(h, (a, d) => is(d, a)),
        right: whole(h, (a, d) => is(w - 1 - d, a)),
      };
    }, shot);
    return { column: at.column, ...sides };
  };
  // The table's foot shows once something is calculated.
  await table.locator("thead").getByRole("button", { name: "Páginas", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Calcular" }).click();
  await page.getByRole("menuitemradio", { name: "Suma", exact: true }).click();
  await expect(table.locator("tfoot .db-calc.on")).toHaveCount(1);
  const whole = { top: true, bottom: true, left: true, right: true };
  for (const theme of ["dark", "light"]) {
    await page.evaluate((th) => {
      document.documentElement.dataset.theme = th;
    }, theme);
    await table.locator("tbody tr").first().getByRole("checkbox").first().focus();
    const seen: string[] = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      // A linked name is a stop of its own inside its cell, with its own line (task 344).
      const name = page.locator(".db-rel-open:focus-visible");
      if (await name.count()) {
        await expect(name).toHaveCSS("outline-style", "solid");
        expect(seen.at(-1)).toBe("Relacionado");
        await page.keyboard.press("Tab");
      }
      const { column, ...sides } = await edges();
      expect(sides, `${column}, ${theme}`).toEqual(whole);
      seen.push(column);
    }
    expect(seen).toEqual([
      "Título",
      "Estado",
      "Páginas",
      "Terminado",
      "Favorito",
      "Relacionado",
      "Notas",
      "Temas",
      "Prestado",
      "Enlace",
      "Correo",
      "Telefono",
      "Factura",
      "Extra",
    ]);
    await page.screenshot({ path: `${SHOTS}/cell-focus-${theme}.png` });
    // The foot's «Calcular», a cell too.
    await table.locator("tfoot .db-calc").nth(1).focus();
    const { column: _, ...foot } = await edges();
    expect(foot, `the foot, ${theme}`).toEqual(whole);
  }
  // With a column pinned, going back brings each cell out from under it.
  await table.locator("thead").getByRole("button", { name: "Título", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Fijar" }).click();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(table.locator("td.pinned").first()).toBeVisible();
  // A focus put by the page after a click shows no ring: a key first, on to the last cell.
  const file = table
    .locator("tbody tr")
    .first()
    .getByRole("button", { name: /^Factura: Abrir archivo/ });
  await file.focus();
  await page.keyboard.press("Tab");
  // The title's cells stay with their head while the rest scroll.
  const x = async (cell: string) => (await table.locator(cell).first().boundingBox())?.x;
  expect(await x("tbody td.is-title")).toBe(await x("thead th.is-title"));
  for (let i = 0; i < 14; i++) {
    const { column, ...sides } = await edges();
    expect(sides, `${column}, going back`).toEqual(whole);
    if (i === 13) expect(column).toBe("Título");
    await page.keyboard.press("Shift+Tab");
    // A linked name, before its cell (task 344).
    if (await page.locator(".db-rel-open:focus-visible").count())
      await page.keyboard.press("Shift+Tab");
  }
  await page.screenshot({ path: `${SHOTS}/cell-focus-pinned.png` });
});

/** The cell of row `row` (from 0) in the column named `name`, by the head's order. */
const cellOf = async (page: Page, row: number, name: string) => {
  const names = await page.locator(".db-table thead th").allInnerTexts();
  const i = names.findIndex((n) => n.trim() === name);
  if (i < 0) throw new Error(`no column ${name}`);
  return page.locator(".db-table tbody tr").nth(row).locator("td").nth(i);
};
const newColumn = async (page: Page, name: string, kind: string) => {
  const header = page.locator(".db-table thead");
  await header.getByRole("button", { name: "Nueva columna" }).click();
  const add = page.getByRole("dialog", { name: "Nueva columna" });
  await add.getByRole("textbox", { name: "Nombre" }).fill(name);
  await add.getByRole("menuitem", { name: kind, exact: true }).click();
  await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
};

test("a date and hour edited in its cell opens as the cell shows it, and only the minutes changed keep the rest (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Aviso", "Fecha y hora");
  const cell = await cellOf(page, 0, "Aviso");
  await cell.locator(".db-cell").click();
  await cell.getByLabel("Aviso").fill("2026-12-24T09:30");
  await page.keyboard.press("Enter");
  // Madrid in winter is UTC+1: 09:30 there is 08:30 UTC.
  await expect(cell).toContainText("9:30");
  await expect.poll(() => sent(page, "PUT api/data/rows/", "2026-12-24T08:30:00.000Z")).toBe(true);
  // Opened again: the day and hour it shows, not the instant's UTC.
  await cell.locator(".db-cell").click();
  // Read once it has the focus: before, it still holds for a moment what was typed the last time.
  await expect(cell.getByLabel("Aviso")).toBeFocused();
  await expect(cell.getByLabel("Aviso")).toHaveValue("2026-12-24T09:30");
  // Only the minutes, as a person does: past the day, the month, the year and the hour, and typed.
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.type("15", { delay: 60 });
  await expect(cell.getByLabel("Aviso")).toHaveValue("2026-12-24T09:15");
  await page.keyboard.press("Enter");
  await expect(cell).toContainText("9:15");
  await expect(cell).toContainText("24 dic 2026");
  await expect.poll(() => sent(page, "PUT api/data/rows/", "2026-12-24T08:15:00.000Z")).toBe(true);
});

test("a column changed to «Correo» says first how many values it would empty, empties them on a second click, and «Deshacer» brings them back (task 209)", async ({
  page,
}) => {
  await libros(page);
  const header = page.locator(".db-table thead");
  await newColumn(page, "Contacto", "Texto");
  const write = async (row: number, text: string) => {
    const cell = await cellOf(page, row, "Contacto");
    await cell.locator(".db-cell").click();
    await cell.getByLabel("Contacto").fill(text);
    await page.keyboard.press("Enter");
    await expect(cell).toHaveText(text);
  };
  await write(0, "ejemplo.ana@example.org");
  await write(1, "llamar el lunes");
  // To «Correo»: one value is not an address. Asked with how many; nothing changes yet.
  await header.getByRole("button", { name: "Contacto", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cambiar tipo" }).click();
  await page.getByRole("menuitemradio", { name: "Correo", exact: true }).click();
  const sure = page.getByRole("menuitemradio", { name: "¿Vaciar 1 valor? Pulsa otra vez" });
  await expect(sure).toBeVisible();
  await expect(await cellOf(page, 1, "Contacto")).toHaveText("llamar el lunes");
  // Said yes: the table shows at once what is left; the toast says how many and undoes it.
  await sayYes(sure);
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 1 valor vaciado");
  await expect((await cellOf(page, 1, "Contacto")).locator(".db-empty")).toHaveCount(1);
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("ejemplo.ana@example.org");
  // The number it showed: another number by then is asked again (the server's rule).
  expect(await sent(page, "PUT api/data/types/t_libro/fields/f_contacto", '"empty":1')).toBe(true);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(await cellOf(page, 1, "Contacto")).toHaveText("llamar el lunes");
  // Back to text: «Correo» is not its kind any more.
  await header.getByRole("button", { name: "Contacto", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cambiar tipo" }).click();
  await expect(page.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveText(
    /^Texto\s*✓$/,
  );
});

/** The first book's links, changed as another device does it: the app on the screen is not told. */
const linkBook = (page: Page, value: string[] | null) =>
  page.evaluate(
    (v) =>
      (
        window as unknown as {
          boniDesktop: { request: (m: string, p: string, b: unknown) => unknown };
        }
      ).boniDesktop.request("PUT", "api/data/rows/r1", { values: { f_relacionado: v } }),
    value,
  );
test("a column that links changes to another kind while it is empty, and «Deshacer» makes it link again; with a link made meanwhile elsewhere it says to empty it first (task 298)", async ({
  page,
}) => {
  await libros(page);
  await linkBook(page, null);
  const head = page
    .locator(".db-table thead")
    .getByRole("button", { name: "Relacionado", exact: true });
  const kinds = async () => {
    await head.click();
    await page.getByRole("menuitem", { name: "Cambiar tipo" }).click();
  };
  const kind = page.locator('[role="menuitemradio"][aria-checked="true"]');
  const toast = page.locator(".toast");
  await kinds();
  await expect(kindRow(page, "Texto")).toBeVisible();
  await expect(kind).toHaveCount(0);
  // Another device links one while the menu is open.
  await linkBook(page, ["r2"]);
  await kindRow(page, "Texto").click();
  await expect(toast).toContainText("la columna tiene enlaces. Vacíala antes");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(head).toBeFocused();
  await linkBook(page, null);
  await kinds();
  await kindRow(page, "Texto").click();
  await expect(toast).toContainText("Tipo cambiado");
  await kinds();
  await expect(kind).toHaveText(/^Texto\s*✓$/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(toast.getByRole("button", { name: "Deshacer" })).toHaveCount(0);
  await kinds();
  // (Its answer may still be on its way as the menu opens.)
  await expect(kind).toHaveCount(0);
  await expect(kindRow(page, "Texto")).toBeVisible();
});

const CONTACTO = "PUT api/data/types/t_libro/fields/f_contacto";
/** Writes a text in the cell of row `row` of «Contacto». */
const writeContact = async (page: Page, row: number, text: string) => {
  const cell = await cellOf(page, row, "Contacto");
  await cell.locator(".db-cell").click();
  await cell.getByLabel("Contacto").fill(text);
  await page.keyboard.press("Enter");
  await expect(cell).toHaveText(text);
};
/** «Contacto»'s menu on its panel «Cambiar tipo». */
const openKinds = async (page: Page) => {
  await page.locator(".db-table thead").getByRole("button", { name: "Contacto" }).click();
  await page.getByRole("menuitem", { name: "Cambiar tipo" }).click();
  return page.getByRole("dialog", { name: "Columna «Contacto»" });
};
const kindRow = (page: Page, name: string) =>
  page.getByRole("menuitemradio", { name, exact: true });
/** «Yes» to a question of the menu, with the mouse: clicked again while it is too soon after it appeared (not heard). */
const sayYes = (question: Locator) =>
  expect(async () => {
    await question.click({ timeout: 1000 });
    await expect(question).toHaveCount(0, { timeout: 200 });
  }).toPass();
/** The app's requests whose «METHOD path» starts so, answered with `answer` from now on (null: as before). */
const answerWith = (page: Page, start: string, answer: Record<string, unknown> | null) =>
  page.evaluate(
    ([from, a]) => {
      type Ask = (m: string, p: string, b?: unknown) => Promise<unknown>;
      const w = window as unknown as { boniDesktop: { request: Ask }; __ask?: Ask };
      const ask = w.__ask ?? w.boniDesktop.request;
      w.__ask = ask;
      w.boniDesktop.request = async (m, p, b) =>
        a && `${m} ${p}`.startsWith(from) ? a : ask(m, p, b);
    },
    [start, answer] as const,
  );
const OFFLINE = { ok: false, offline: true, message: "refused" };
/** Values of a row written from another device: the server's, this window does not know it. */
const elsewhere = (page: Page, row: string, values: Record<string, string>) =>
  page.evaluate(
    ([id, values]) =>
      (
        window as unknown as {
          boniDesktop: { request: (m: string, p: string, b: unknown) => Promise<unknown> };
        }
      ).boniDesktop.request("PUT", `api/data/rows/${id}`, { values }),
    [row, values] as const,
  );
/** What the server has in a field of a row, asked past the app. */
const fromServer = (page: Page, row: string, field: string) =>
  page.evaluate(
    async ([id, f]) => {
      const w = window as unknown as {
        boniDesktop: { request: (m: string, p: string) => Promise<{ body: string }> };
      };
      const r = await w.boniDesktop.request("GET", "api/data/types/t_libro/rows");
      const { rows } = JSON.parse(r.body) as {
        rows: { id: string; values: Record<string, unknown> }[];
      };
      return rows.find((x) => x.id === id)?.values[f] ?? null;
    },
    [row, field] as const,
  );

test("a change of kind that is never answered is cut at the limit: the menu goes, and the toast says what the server did (task 209)", async ({
  page,
}) => {
  await page.clock.install();
  // Cut on the way back: the server made the change, its answer did not arrive.
  await libros(page, undefined, {
    slow: { path: "api/data/types/t_libro/fields/f_contacto", ms: 30_000, cut: true },
  });
  await newColumn(page, "Contacto", "Texto");
  const menu = await openKinds(page);
  await kindRow(page, "Correo").click();
  await expect(kindRow(page, "Cambiando…")).toBeVisible();
  await expect(kindRow(page, "Enlace")).toBeDisabled();
  await page.clock.fastForward(31_000);
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Tipo cambiado");
  await openKinds(page);
  await expect(menu.locator('[aria-checked="true"]')).toHaveText(/^Correo\s*✓$/);
  await expect(kindRow(page, "Enlace")).toBeEnabled();
});

test("a change of kind that fails says so and leaves the kinds free; its answer never closes a menu opened since (task 209)", async ({
  page,
}) => {
  await libros(page, undefined, {
    slow: { path: "api/data/types/t_libro/fields/f_contacto", ms: 1500 },
  });
  await newColumn(page, "Contacto", "Texto");
  await answerWith(page, CONTACTO, OFFLINE);
  const menu = await openKinds(page);
  await kindRow(page, "Correo").click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("No se pudo cambiar la columna");
  await answerWith(page, CONTACTO, null);
  await openKinds(page);
  await expect(menu.locator('[aria-checked="true"]')).toHaveText(/^Texto\s*✓$/);
  // Sent and put away before its answer: another column's menu, open by then, stays.
  await kindRow(page, "Correo").click();
  await expect(kindRow(page, "Cambiando…")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await page.locator(".db-table thead").getByRole("button", { name: "Páginas" }).click();
  await expect(page.locator(".toast")).toContainText("Tipo cambiado");
  await expect(page.getByRole("dialog", { name: "Columna «Páginas»" })).toBeVisible();
});

test("Esc on «¿Vaciar 1 valor?» changes nothing and gives the focus back to the column's name (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  const menu = await openKinds(page);
  await kindRow(page, "Correo").click();
  await expect(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(
    page.locator(".db-table thead").getByRole("button", { name: "Contacto" }),
  ).toBeFocused();
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
  expect(await sent(page, CONTACTO, '"empty"')).toBe(false);
  // Opened again: its kind is the same, and nothing is half asked.
  await openKinds(page);
  await expect(menu.locator('[aria-checked="true"]')).toHaveText(/^Texto\s*✓$/);
  await expect(kindRow(page, "Correo")).toBeVisible();
});

test("a value written between «¿Vaciar 1 valor?» and the second click is asked again with the new number (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  await openKinds(page);
  await kindRow(page, "Correo").click();
  await expect(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez")).toBeVisible();
  // Written from another device meanwhile.
  await elsewhere(page, "r2", { f_contacto: "taller este" });
  await sayYes(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez"));
  const again = kindRow(page, "¿Vaciar 2 valores? Pulsa otra vez");
  await expect(again).toBeEnabled();
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
  await sayYes(again);
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 2 valores vaciados");
  expect(await sent(page, CONTACTO, '"empty":2')).toBe(true);
});

test("a change of kind by the keyboard alone: its question, and the new one when the count changed, keep the focus for Enter and Esc; done, the focus is back on the column's name (task 209)", async ({
  page,
}) => {
  await libros(page, undefined, {
    slow: { path: "api/data/types/t_libro/fields/f_contacto", ms: 300 },
  });
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  const menu = await openKinds(page);
  const asked = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith(CONTACTO)).length;
  const one = kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez");
  const two = kindRow(page, "¿Vaciar 2 valores? Pulsa otra vez");
  await kindRow(page, "Correo").focus();
  await page.keyboard.press("Enter");
  // While it is sent the focus stays too, and another Enter sends nothing more.
  await expect(kindRow(page, "Cambiando…")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(one).toBeFocused();
  expect(await asked()).toBe(1);
  await elsewhere(page, "r2", { f_contacto: "taller este" });
  await page.keyboard.press("Enter");
  await expect(two).toBeFocused();
  // Esc on the second question, as on the first: nothing changed, the focus back on the column's name.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(
    page.locator(".db-table thead").getByRole("button", { name: "Contacto" }),
  ).toBeFocused();
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
  // Enter on it changes the kind.
  await openKinds(page);
  await kindRow(page, "Correo").focus();
  await page.keyboard.press("Enter");
  await expect(two).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 2 valores vaciados");
  await expect(menu).toHaveCount(0);
  await expect(
    page.locator(".db-table thead").getByRole("button", { name: "Contacto" }),
  ).toBeFocused();
});

test("«Deshacer» of a change of kind once a value of the column was written since is refused in words, and that value stays (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  await openKinds(page);
  await kindRow(page, "Correo").click();
  await sayYes(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez"));
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 1 valor vaciado");
  await writeContact(page, 0, "ejemplo.ana@example.org");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".toast")).toContainText("No se puede deshacer: la columna ya cambió");
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("ejemplo.ana@example.org");
});

test("a date and hour in the hour the clocks repeat keeps which of the two it was when only its minutes change (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Aviso", "Fecha y hora");
  // 25 October 2026 in Madrid: 02:30 is 00:30 UTC, and an hour later 01:30 UTC.
  const cell = await cellOf(page, 0, "Aviso");
  for (const [at, minutes, kept] of [
    ["2026-10-25T00:30:00.000Z", "2026-10-25T02:45", "2026-10-25T00:45:00.000Z"],
    ["2026-10-25T01:30:00.000Z", "2026-10-25T02:50", "2026-10-25T01:50:00.000Z"],
  ] as const) {
    await page.evaluate(
      (aviso) =>
        (
          window as unknown as {
            boniDesktop: { request: (m: string, p: string, b: unknown) => Promise<unknown> };
          }
        ).boniDesktop.request("PUT", "api/data/rows/r1", { values: { f_aviso: aviso } }),
      at,
    );
    // Read again from the server: the conversation and back.
    const sidebar = page.locator(".sidebar");
    await sidebar.getByRole("button", { name: "Conversación", exact: true }).click();
    await expect(page.locator(".db-table")).toHaveCount(0);
    await sidebar
      .getByRole("list", { name: "Páginas" })
      .getByRole("button", { name: "Libros", exact: true })
      .click();
    await cell.locator(".db-cell").click();
    await expect(cell.getByLabel("Aviso")).toBeFocused();
    await expect(cell.getByLabel("Aviso")).toHaveValue("2026-10-25T02:30");
    await cell.getByLabel("Aviso").fill(minutes);
    await page.keyboard.press("Enter");
    await expect.poll(() => sent(page, "PUT api/data/rows/r1", kept)).toBe(true);
  }
});

test("a date and hour left with Esc saves nothing; refused by the server the old one comes back; with no network the new one stays (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Aviso", "Fecha y hora");
  const cell = await cellOf(page, 0, "Aviso");
  const type = async (at: string, key: string) => {
    await cell.locator(".db-cell").click();
    await cell.getByLabel("Aviso").fill(at);
    await page.keyboard.press(key);
    await expect(cell.locator(".db-cell")).toBeVisible();
  };
  const saves = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/")).length;
  await type("2026-12-24T09:30", "Enter");
  await expect(cell).toContainText("9:30");
  await expect.poll(saves).toBe(1);
  await type("2026-12-24T18:45", "Escape");
  await expect(cell).toContainText("9:30");
  expect(await saves()).toBe(1);
  await answerWith(page, "PUT api/data/rows/", {
    ok: true,
    status: 400,
    body: '{"error":"bad-value"}',
  });
  await type("2026-12-24T18:45", "Enter");
  await expect(page.locator(".toast")).toContainText("No se pudo guardar el cambio");
  await expect(cell).toContainText("9:30");
  await answerWith(page, "PUT api/data/rows/", OFFLINE);
  await type("2026-12-24T18:45", "Enter");
  await expect(page.locator(".toast").filter({ hasText: "Sin conexión" })).toBeVisible();
  await expect(cell).toContainText("18:45");
});

test("the second click of a double click on a kind is no answer to the question it lands on; a click a moment later is (task 209)", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+01:00") });
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  await openKinds(page);
  // From here the page's clock moves only as said: the answer, and with it the question, 20 ms after the first click.
  await page.clock.pauseAt(new Date("2026-12-22T11:00:00+01:00"));
  await kindRow(page, "Correo").click();
  await page.clock.runFor(100);
  const sure = kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez");
  await expect(sure).toBeVisible();
  await sure.click();
  await page.clock.runFor(100);
  await expect(sure).toBeVisible();
  expect(await sent(page, CONTACTO, '"empty"')).toBe(false);
  await page.clock.runFor(500);
  await sure.click();
  await page.clock.runFor(100);
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 1 valor vaciado");
  await expect(sure).toHaveCount(0);
});

test("Esc on a column's name being written puts the menu away and keeps the old name (task 209)", async ({
  page,
}) => {
  await libros(page);
  const pages = page.locator(".db-table thead").getByRole("button", { name: "Páginas" });
  await pages.click();
  const menu = page.getByRole("dialog", { name: "Columna «Páginas»" });
  await expect(menu.getByRole("textbox", { name: "Nombre" })).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Hojas");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(pages).toBeFocused();
  expect(await sent(page, "PUT api/data/types/t_libro/fields/f_paginas", '"name"')).toBe(false);
});

test("a date left half written keeps the one it had; one emptied on purpose is emptied (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Aviso", "Fecha y hora");
  await newColumn(page, "Entrega", "Fecha");
  const puts = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1"));
  for (const [name, at, shown] of [
    ["Aviso", "2026-12-24T09:30", "24 dic 2026"],
    ["Entrega", "2026-02-28", "28 feb 2026"],
  ] as const) {
    const cell = await cellOf(page, 0, name);
    const input = cell.getByLabel(name, { exact: true });
    const open = async () => {
      await cell.locator(".db-cell").click();
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(at);
    };
    await cell.locator(".db-cell").click();
    await input.fill(at);
    await page.keyboard.press("Enter");
    await expect(cell).toContainText(shown);
    await expect.poll(async () => (await puts()).length).toBeGreaterThan(0);
    const before = (await puts()).length;
    // Its first part erased (the day or the month, as the browser writes dates), left with Enter and with Tab.
    for (const leave of ["Enter", "Shift+Tab"]) {
      await open();
      await page.keyboard.press("Backspace");
      await expect(input).toHaveValue("");
      await page.keyboard.press(leave);
      await expect(input).toHaveCount(0);
      await expect(cell).toContainText(shown);
    }
    expect((await puts()).length).toBe(before);
    // Emptied whole.
    await open();
    await input.fill("");
    await page.keyboard.press("Enter");
    await expect(cell.locator(".db-empty")).toHaveCount(1);
    await expect.poll(async () => (await puts()).at(-1)).toContain(":null");
  }
});

test("«Deshacer» of a change of kind that the server fails or does not hear says so and is offered again (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  await openKinds(page);
  await kindRow(page, "Correo").click();
  await sayYes(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez"));
  const toast = page.locator(".toast");
  const undo = toast.getByRole("button", { name: "Deshacer" });
  await expect(toast).toContainText("Tipo cambiado: 1 valor vaciado");
  for (const answer of [{ ok: true, status: 500, body: '{"error":"internal"}' }, OFFLINE]) {
    await answerWith(page, "POST api/data/types/t_libro/fields/f_contacto/restore", answer);
    await undo.click();
    await expect(toast).toContainText("No se pudo cambiar la columna");
    await expect((await cellOf(page, 0, "Contacto")).locator(".db-empty")).toHaveCount(1);
  }
  await answerWith(page, "POST api/data/types/t_libro/fields/f_contacto/restore", null);
  await undo.click();
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
});

test("changed from another device: «Deshacer» of a change of kind keeps the value written there and shows it; a date saved here asks before it writes over it (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  await openKinds(page);
  await kindRow(page, "Correo").click();
  await sayYes(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez"));
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Tipo cambiado: 1 valor vaciado");
  await elsewhere(page, "r2", { f_contacto: "ejemplo.luis@example.org" });
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(toast).toContainText("No se puede deshacer: la columna ya cambió");
  await expect(await cellOf(page, 1, "Contacto")).toHaveText("ejemplo.luis@example.org");
  // A date open here while another device writes it: the other's is shown and this one offered (task 211), at its hour.
  await newColumn(page, "Aviso", "Fecha y hora");
  const cell = await cellOf(page, 0, "Aviso");
  await cell.locator(".db-cell").click();
  await elsewhere(page, "r1", { f_aviso: "2026-12-25T10:00:00.000Z" });
  await cell.getByLabel("Aviso").fill("2026-12-24T09:30");
  await page.keyboard.press("Enter");
  const notice = page.getByTestId("stale-notice");
  await expect(notice.getByRole("button", { name: "Sobrescribir" })).toBeVisible();
  expect(await fromServer(page, "r1", "f_aviso")).toBe("2026-12-25T10:00:00.000Z");
  await notice.getByRole("button", { name: "Sobrescribir" }).click();
  await expect(cell).toContainText("24 dic 2026");
  await expect.poll(() => fromServer(page, "r1", "f_aviso")).toBe("2026-12-24T08:30:00.000Z");
});

test("reloaded halfway: a question unanswered and a date half written change nothing; a change of kind done stays, its toast gone (task 209)", async ({
  page,
}) => {
  await libros(page, undefined, { sharedPages: true });
  await newColumn(page, "Contacto", "Texto");
  await newColumn(page, "Aviso", "Fecha y hora");
  await writeContact(page, 0, "llamar el lunes");
  await elsewhere(page, "r1", { f_aviso: "2026-12-24T08:30:00.000Z" });
  const again = async () => {
    await page.reload();
    await page
      .locator(".sidebar")
      .getByRole("list", { name: "Páginas" })
      .getByRole("button", { name: "Libros", exact: true })
      .click();
    await expect(page.locator(".db-table tbody tr").first()).toBeVisible();
  };
  const menu = await openKinds(page);
  await kindRow(page, "Correo").click();
  await expect(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez")).toBeVisible();
  await again();
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
  const date = await cellOf(page, 0, "Aviso");
  await date.locator(".db-cell").click();
  await expect(date.getByLabel("Aviso")).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(date.getByLabel("Aviso")).toHaveValue("");
  await again();
  await expect(date).toContainText("24 dic 2026");
  expect(await fromServer(page, "r1", "f_aviso")).toBe("2026-12-24T08:30:00.000Z");
  // Its kind is the one it had, and nothing is half asked; said yes this time.
  await openKinds(page);
  await expect(menu.locator('[aria-checked="true"]')).toHaveText(/^Texto\s*✓$/);
  await kindRow(page, "Correo").click();
  await sayYes(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez"));
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 1 valor vaciado");
  await again();
  await expect(page.locator(".toast")).toHaveCount(0);
  await openKinds(page);
  await expect(menu.locator('[aria-checked="true"]')).toHaveText(/^Correo\s*✓$/);
  expect(await fromServer(page, "r1", "f_contacto")).toBe(null);
});

test("with Tab alone: the kinds in their order, «Deshacer» in its toast, and a date left with it is saved (task 209)", async ({
  page,
}) => {
  await libros(page);
  await newColumn(page, "Contacto", "Texto");
  await writeContact(page, 0, "llamar el lunes");
  /** Tab until `what` has the focus. */
  const tabTo = async (what: Locator) => {
    for (let i = 0; i < 80; i++) {
      if (await what.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    await expect(what).toBeFocused();
  };
  await page.locator(".db-table thead").getByRole("button", { name: "Contacto" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Columna «Contacto»" }).getByRole("textbox"),
  ).toBeFocused();
  await tabTo(page.getByRole("menuitem", { name: "Cambiar tipo" }));
  await page.keyboard.press("Enter");
  await expect(kindRow(page, "Correo")).toBeVisible();
  await tabTo(kindRow(page, "Enlace"));
  await page.keyboard.press("Tab");
  await expect(kindRow(page, "Correo")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(kindRow(page, "¿Vaciar 1 valor? Pulsa otra vez")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Tipo cambiado: 1 valor vaciado");
  await tabTo(page.locator(".toast").getByRole("button", { name: "Deshacer" }));
  await page.keyboard.press("Enter");
  await expect(await cellOf(page, 0, "Contacto")).toHaveText("llamar el lunes");
  // The date cell: Tab goes through its parts and then leaves it, which saves it.
  await newColumn(page, "Aviso", "Fecha y hora");
  const cell = await cellOf(page, 0, "Aviso");
  await cell.locator(".db-cell").click();
  await cell.getByLabel("Aviso").fill("2026-12-24T09:30");
  for (let i = 0; i < 8 && (await cell.getByLabel("Aviso").count()); i++)
    await page.keyboard.press("Tab");
  await expect(cell).toContainText("24 dic 2026");
  await expect
    .poll(() => sent(page, "PUT api/data/rows/r1", "2026-12-24T08:30:00.000Z"))
    .toBe(true);
});

// (A phone shows the collection as its list, without columns: task 221, 254. A small tablet has the table.)
test.describe("on a small tablet, in English", () => {
  test.use({ viewport: { width: 700, height: 860 }, hasTouch: true, isMobile: true });
  test("a change of kind asks, changes and is undone, and a date is written, all within the screen and in English (task 209)", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      pages: [
        {
          id: "lecturas",
          title: "Lecturas",
          spec: {
            version: 1,
            blocks: [{ id: "db1", type: "database", source: "t_libro", view: { layout: "table" } }],
          },
        },
      ],
    });
    await page.getByRole("button", { name: /^Show the sidebar/ }).tap();
    await page.locator(".sidebar .page-row", { hasText: "Lecturas" }).tap();
    const head = page.locator(".db-table thead");
    const within = async (el: Locator) => {
      await expect
        .poll(async () => {
          const b = await el.boundingBox();
          return !!b && b.x >= 0 && b.x + b.width <= 700 && b.y >= 0 && b.y + b.height <= 860;
        })
        .toBe(true);
    };
    for (const [name, kind] of [
      ["Contact", "Text"],
      ["Notice", "Date and time"],
    ] as const) {
      await head.getByRole("button", { name: "New column" }).tap();
      const add = page.getByRole("dialog", { name: "New column" });
      await add.getByRole("textbox", { name: "Name" }).fill(name);
      await add.getByRole("menuitem", { name: kind, exact: true }).tap();
      await expect(head.getByRole("button", { name, exact: true })).toBeVisible();
    }
    const contact = await cellOf(page, 0, "Contact");
    await contact.locator(".db-cell").tap();
    await contact.getByLabel("Contact").fill("call on Monday");
    await page.keyboard.press("Enter");
    await expect(contact).toHaveText("call on Monday");
    await head.getByRole("button", { name: "Contact", exact: true }).tap();
    const menu = page.getByRole("dialog", { name: "Column “Contact”" });
    await menu.getByRole("menuitem", { name: "Change type" }).tap();
    await menu.getByRole("menuitemradio", { name: "E-mail", exact: true }).tap();
    const sure = menu.getByRole("menuitemradio", { name: "Empty 1 value? Click again" });
    await expect(sure).toBeVisible();
    await within(menu);
    // Its words are read whole in the row.
    expect(
      await sure.locator(".menu-text").evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await sayYes(sure);
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Type changed: 1 value emptied");
    await within(toast);
    await toast.getByRole("button", { name: "Undo" }).tap();
    await expect(contact).toHaveText("call on Monday");
    const notice = await cellOf(page, 0, "Notice");
    await notice.locator(".db-cell").tap();
    await notice.getByLabel("Notice").fill("2026-12-24T09:30");
    const field = await notice.getByLabel("Notice").boundingBox();
    expect(field && field.width <= 700).toBe(true);
    await page.keyboard.press("Enter");
    // (The cells write dates in Spanish in both languages: older than this test, which does not hold it to that.)
    await expect(notice).toContainText(/24 de?i?c 2026/i);
  });
  test("a column with links says in English that it must be emptied first, whole on a narrow screen (task 298)", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en" });
    await page.getByRole("button", { name: /^Show the sidebar/ }).tap();
    await openInTree(page, "Libros");
    await linkBook(page, ["r2"]);
    const head = page.locator(".db-table thead");
    await head.getByRole("button", { name: "Relacionado", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Change type" }).tap();
    await page.getByRole("menuitemradio", { name: "Text", exact: true }).tap();
    const toast = page.locator(".toast");
    await expect(toast).toContainText(
      "Not possible: the column has links. Empty it first, in the trash too",
    );
    const at = await toast.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 700).toBe(true);
  });

  test("D-12 · a row moved says in English which of its columns have no place there, whole on a narrow screen", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en" });
    await page.getByRole("button", { name: /^Show the sidebar/ }).tap();
    await openInTree(page, "Libros");
    const row = page.locator(".db-table tbody tr", { hasText: "Rayuela" });
    await row.click({ button: "right", position: { x: 120, y: 10 } });
    await page.getByRole("menuitem", { name: "Move to…" }).tap();
    await page.getByRole("menuitem", { name: "Documentos" }).tap();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Moved to Documentos. No place there for: Estado, Páginas");
    await expect(row).toHaveCount(0);
    await expect(toast.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
    const at = await toast.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 700).toBe(true);
  });
});
