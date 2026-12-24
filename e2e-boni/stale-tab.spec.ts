import { expect, type Page, test } from "@playwright/test";
import { elsewhere, type FakePage, openApp } from "./fixtures.ts";

/**
 * A tab that is behind (task 211): the same page or collection is changed in another tab or in Boni Calendar
 * (`elsewhere`, the same server behind the app's back). What is typed here over something deleted or changed there is
 * never lost nor written over it.
 */
const NOTES: FakePage = {
  id: "p_notas",
  title: "Notas",
  spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Acta" }] },
};

async function openNotes(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    pages: [NOTES, { ...NOTES, id: "p_otra", title: "Otra", spec: { version: 1, blocks: [] } }],
  });
  await openPage(page, "Notas");
  await expect(text(page)).toHaveText("Acta");
}
const openPage = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true })
    .click();
const text = (page: Page) => page.locator(".doc-blocks .blk-input").first();
const notice = (page: Page) => page.getByTestId("stale-notice");
const type = async (page: Page, more: string) => {
  await text(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
};
const pageText = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p_notas")).body);

async function openBooks(page: Page, changes = false) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { changes });
  await openPage(page, "Libros");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
}
const line = (page: Page, title: string) =>
  page
    .locator(".db-table tbody tr")
    .filter({ has: page.locator("td.is-title", { hasText: title }) });
/** The pages of a book: its number cell, and its editor. */
const pagesOf = (page: Page, title: string) =>
  line(page, title).locator("td").nth(3).locator(".db-cell");
const editor = (page: Page) => page.locator("input.db-input");
const book = async (page: Page, id: string) =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<string, unknown>;

test("problem 10 · a page deleted in another tab: what is typed stays, and «Restaurar» brings the page back with it", async ({
  page,
}) => {
  await openNotes(page);
  await elsewhere(page, "DELETE", "api/pages/p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toContainText("Página en la papelera");
  await expect(notice(page)).toContainText("Notas");
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(text(page)).toHaveText("Acta de hoy");
  // Typing goes on, and all of it is kept.
  await page.keyboard.type(", martes");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(text(page)).toHaveText("Acta de hoy, martes");
  await expect.poll(() => pageText(page)).toContain("Acta de hoy, martes");
});

test("problem 10 · the page restored in another tab gets what was typed here as it is opened again", async ({
  page,
}) => {
  await openNotes(page);
  await elsewhere(page, "DELETE", "api/pages/p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toBeVisible();
  await openPage(page, "Otra");
  await expect(notice(page)).toBeVisible();
  await elsewhere(page, "POST", "api/pages/p_notas/restore", {});
  await openPage(page, "Notas");
  await expect(text(page)).toHaveText("Acta de hoy");
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(() => pageText(page)).toContain("Acta de hoy");
});

test("problem 10 · a row deleted in another tab: what is typed in its cell stays, and «Restaurar» saves it", async ({
  page,
}) => {
  await openBooks(page);
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await pagesOf(page, "Rayuela").click();
  await editor(page).fill("612");
  await editor(page).press("Enter");
  await expect(notice(page)).toContainText("Fila borrada");
  await expect(notice(page)).toContainText("Rayuela");
  await expect(pagesOf(page, "Rayuela")).toHaveText("612");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page, "r1"))?.f_paginas).toBe(612);
  await expect(pagesOf(page, "Rayuela")).toHaveText("612");
});

test("problem 10 · «Descartar» lets go of what was typed in a deleted row, which leaves the table", async ({
  page,
}) => {
  await openBooks(page);
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await pagesOf(page, "Rayuela").click();
  await editor(page).fill("612");
  await editor(page).press("Enter");
  // Twice, as it is the only copy of what was typed (task 244).
  await notice(page).getByRole("button", { name: "Descartar" }).click();
  await notice(page).getByRole("button", { name: "¿Perder lo escrito? Pulsa otra vez" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(line(page, "Rayuela")).toHaveCount(0);
});

test("problem 22 · an open table shows what is changed, added and deleted elsewhere without leaving it", async ({
  page,
}) => {
  await openBooks(page, true);
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
  await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
    values: { f_titulo: "Bestiario" },
  });
  await elsewhere(page, "DELETE", "api/data/rows/r2");
  await expect(line(page, "Rayuela A")).toHaveCount(1);
  await expect(line(page, "Bestiario")).toHaveCount(1);
  await expect(line(page, "Ficciones")).toHaveCount(0);
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
});

test("a number of a page is counted again when its table shows what changed elsewhere (task 213)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    changes: true,
    pages: [
      {
        id: "p_c",
        title: "Cuentas",
        spec: {
          version: 1,
          blocks: [
            {
              id: "b_n",
              type: "number",
              collection: "t_libro",
              measure: "count",
              period: "all",
              title: "Cuántos",
            },
            { id: "b_t", type: "database", source: "t_libro", view: { layout: "table" } },
          ],
        },
      },
    ],
  });
  await openPage(page, "Cuentas");
  await expect(line(page, "Rayuela")).toHaveCount(1);
  const number = page.locator('[data-block="b_n"] .kpi-value');
  await expect(number).toHaveText("3");
  await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
    values: { f_titulo: "Bestiario" },
  });
  await expect(line(page, "Bestiario")).toHaveCount(1);
  await expect(number).toHaveText("4");
});

test("problem 22 · a cell changed elsewhere is not written over: its new value shows and what was typed is kept", async ({
  page,
}) => {
  await openBooks(page, true);
  await pagesOf(page, "Rayuela").click();
  // Changed while its editor is open: what is being written is left alone.
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 700, f_fav: true } });
  await editor(page).fill("612");
  await editor(page).press("Enter");
  await expect(notice(page)).toContainText("Cambiado en otro sitio");
  await expect(notice(page)).toContainText("Páginas: 612");
  await expect(pagesOf(page, "Rayuela")).toHaveText("700");
  expect(await book(page, "r1")).toMatchObject({ f_paginas: 700, f_fav: true });
  // Its editor opens with what was typed; left as it was with Esc, nothing changes.
  await pagesOf(page, "Rayuela").click();
  await expect(editor(page)).toHaveValue("612");
  await editor(page).press("Escape");
  await expect(pagesOf(page, "Rayuela")).toHaveText("700");
  // «Sobrescribir» writes it, now that the new value was seen.
  await notice(page).getByRole("button", { name: "Sobrescribir" }).click();
  await expect(pagesOf(page, "Rayuela")).toHaveText("612");
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page, "r1")).f_paginas).toBe(612);
});

test("problem 22 · a title renamed over one changed elsewhere, and another cell of the row, which is saved", async ({
  page,
}) => {
  await openBooks(page);
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
  // Another cell of the row is not affected: saved, and the row's answer brings the new title.
  await pagesOf(page, "Rayuela").click();
  await editor(page).fill("612");
  await editor(page).press("Enter");
  await expect(line(page, "Rayuela A")).toHaveCount(1);
  await expect(notice(page)).toHaveCount(0);
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela C" } });
  await line(page, "Rayuela A").locator(".db-title-open").dblclick();
  await editor(page).fill("Rayuela B");
  await editor(page).press("Enter");
  await expect(notice(page)).toContainText("Título: Rayuela B");
  await expect(line(page, "Rayuela C")).toHaveCount(1);
  expect(await book(page, "r1")).toMatchObject({ f_titulo: "Rayuela C", f_paginas: 612 });
});
