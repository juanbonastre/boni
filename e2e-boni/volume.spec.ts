import { expect, type Page, test } from "@playwright/test";
import { type Options, openApp, recorded, setLayout } from "./fixtures.ts";

/**
 * A collection of thousands of rows (task 213): the server gives them in parts of 2,000 and a table reads them all,
 * saying meanwhile how many it has of how many; what it could not read it says, never passing a part off as all.
 */
const ROWS = 5000;

/** What the parts after the first do: wait, fail, or come. */
const parts = (page: Page, how: "held" | "cut" | null) =>
  page.evaluate((h) => {
    (window as unknown as Record<string, unknown>).__parts = h;
  }, how);

async function open(page: Page, opts: Options = {}, how: "held" | "cut" | null = null) {
  await openApp(page, "/?still", { books: ROWS - 3, ...opts });
  await parts(page, how);
  await inPages(page, "Libros").click();
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(50);
}
const inPages = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: /^(Páginas|Pages)$/ })
    .getByRole("button", { name, exact: true });
const status = (page: Page) => page.locator(".db-left").getByRole("status");
const row = (page: Page, title: string) =>
  page
    .locator(".db-table tbody tr[data-row]")
    .filter({ has: page.locator("td.is-title", { hasText: title }) });

test("a table of 5,000 rows reads them all in parts, says how many it has meanwhile, and what is written while they come stays", async ({
  page,
}) => {
  await open(page, {}, "held");
  await expect(status(page)).toHaveText("Cargando: 2.000 de 5.000");
  // A search of a row that is not here yet: nothing, and the table still says it has a part.
  await page.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-search").fill("ejemplo 4999");
  await expect(row(page, "Libro")).toHaveCount(0);
  await expect(status(page)).toHaveText("Cargando: 2.000 de 5.000");
  // Written, made and deleted while the rest is on its way.
  await page.locator(".db-search").fill("rayuela");
  await row(page, "Rayuela").getByRole("button", { name: "Páginas: 600", exact: true }).click();
  await page.locator(".db-input").fill("9999");
  await page.keyboard.press("Enter");
  await expect(row(page, "Rayuela")).toContainText("9999");
  await page.locator(".db-search").fill("ficciones");
  await row(page, "Ficciones").hover();
  await row(page, "Ficciones").getByRole("button", { name: "Borrar: Ficciones" }).click();
  await expect(row(page, "Ficciones")).toHaveCount(0);
  await page.locator(".db-search").fill("ejemplo 4999");

  // The rest arrives: the search finds it by itself, and nothing says «part» any more.
  await parts(page, null);
  await expect(row(page, "Libro de ejemplo 4999")).toHaveCount(1);
  await expect(page.locator(".db-left")).toHaveCount(0);
  await page.locator(".db-search").press("Escape");
  await expect(page.getByRole("button", { name: "Cargar más (4949 más)" })).toBeVisible();
  // Sorting sees every row, the ones of the last parts too, and what was written.
  await page.locator(".db-tools").getByRole("button", { name: "Ordenar" }).click();
  await page.locator(".pop-box button").filter({ hasText: "Páginas" }).click();
  await page.keyboard.press("Escape");
  await expect(row(page, "Libro de ejemplo 4504")).toContainText("100");
  await page.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-search").fill("rayuela");
  await expect(row(page, "Rayuela")).toContainText("9999");
  const asked = (await recorded(page)).requests.filter((r) => r.includes("rows?after="));
  expect(asked).toHaveLength(2);
});

test("no connection halfway: the table says it shows a part, a search says where it looked, and «Cargar el resto» goes on", async ({
  page,
}) => {
  await open(page, {}, "cut");
  await expect(status(page)).toHaveText("Se muestran 2.000 de 5.000");
  await page.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-search").fill("ejemplo 4999");
  await expect(status(page)).toHaveText("Solo se ha mirado en 2.000 de 5.000");
  // Still without connection: the same is said, and it can be asked again.
  const rest = page.getByRole("button", { name: "Cargar el resto" });
  await rest.click();
  await expect(rest).toBeVisible();
  await parts(page, null);
  await rest.focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "Libro de ejemplo 4999")).toHaveCount(1);
  await expect(page.locator(".db-left")).toHaveCount(0);
});

test("past 10,000 rows the table stops and says so, and «Cargar el resto» brings more", async ({
  page,
}) => {
  await open(page, { books: 12_000 - 3 });
  await expect(status(page)).toHaveText("Se muestran 10.000 de 12.000");
  await page.getByRole("button", { name: "Cargar el resto" }).click();
  await expect(page.locator(".db-left")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cargar más (11950 más)" })).toBeVisible();
});

test("what changes elsewhere while the rows come is there at the end, and opened again what was deleted elsewhere is gone", async ({
  page,
}) => {
  // Another device's writes: the server's rows change and this table is not told.
  const elsewhere = (method: string, id: string, body?: unknown) =>
    page.evaluate(
      async ([m, i, b]) => {
        const w = window as unknown as {
          boniDesktop: { request(m: string, p: string, b?: unknown): Promise<unknown> };
        };
        await w.boniDesktop.request(m as string, `api/data/rows/${i}`, b);
      },
      [method, id, body] as const,
    );
  await open(page, {}, "held");
  // A row of the last part goes to the first one, which is already here.
  await elsewhere("PUT", "b4990", { values: { f_titulo: "Cambiado en otro sitio" } });
  await parts(page, null);
  await page.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-search").fill("otro sitio");
  await expect(row(page, "Cambiado en otro sitio")).toHaveCount(1);
  await expect(page.locator(".db-left")).toHaveCount(0);

  await elsewhere("DELETE", "b4990");
  await page.locator(".db-search").press("Escape");
  await inPages(page, "Documentos").click();
  await parts(page, "held");
  await inPages(page, "Libros").click();
  await page.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await page.locator(".db-search").fill("ejemplo 4989");
  // Read again, the rows it had are there from the start: nothing is loading for the one who looks.
  await expect(row(page, "Libro de ejemplo 4989")).toHaveCount(1);
  await expect(page.locator(".db-left")).toHaveCount(0);
  await page.locator(".db-search").fill("otro sitio");
  await expect(row(page, "Cambiado en otro sitio")).toHaveCount(1);
  await parts(page, null);
  await expect(row(page, "Cambiado en otro sitio")).toHaveCount(0);
});

test("in English the table says it in English", async ({ page }) => {
  await openApp(page, "/?still", { books: ROWS - 3, language: "en" });
  await parts(page, "cut");
  await inPages(page, "Libros").click();
  await expect(status(page)).toHaveText("Showing 2,000 of 5,000");
  await expect(page.getByRole("button", { name: "Load the rest" })).toBeVisible();
});

test("a board of 5,000 rows draws each column's first cards, and more on demand", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator(".db-left")).toHaveCount(0);
  await setLayout(page, page.locator(".content"), "Tablero");
  const column = page.locator(".db-column").nth(1);
  await expect(column.locator(".db-count")).not.toHaveText("0");
  await expect(column.locator(".db-card")).toHaveCount(50);
  await column.getByRole("button", { name: /^Cargar más/ }).click();
  await expect(column.locator(".db-card")).toHaveCount(150);
});

test("a page's table of more rows than the server picks says how many it shows, and of how many its sum is", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    books: ROWS - 3,
    pages: [
      {
        id: "p1",
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [
            {
              id: "db1",
              type: "database",
              source: "t_libro",
              view: { layout: "table", calc: { f_paginas: "sum" } },
            },
          ],
        },
      },
    ],
  });
  await inPages(page, "Lecturas").click();
  await expect(status(page)).toHaveText("Se muestran 2.000 de 5.000");
  // Its sum is not passed off as every book's (task 257).
  await expect(page.locator(".db-calc.on")).toContainText("Suma de 2.000 filas");
  await expect(page.getByRole("button", { name: "Cargar el resto" })).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("a collection's list says it shows the latest part", async ({ page }) => {
    await openApp(page, "/?still", { books: ROWS - 3 });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await expect(status(page)).toHaveText("Se muestran 2.000 de 5.000");
  });
});
