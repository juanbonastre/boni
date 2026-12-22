import { expect, type Page, test } from "@playwright/test";
import { openApp, recorded } from "./fixtures.ts";

/**
 * What the erasing keys do to a table's chosen rows (problem 25): only the plain key, with the focus in the table,
 * deletes them; and starting to edit a cell lets go of them, so none is deleted once the person is on another.
 */
async function libros(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  const table = page.locator(".db-table");
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(3);
  return {
    table,
    rows,
    chosen: table.locator("tbody tr.selected"),
    check: (title: string) => table.getByRole("checkbox", { name: `Seleccionar: ${title}` }),
  };
}
const deletes = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("DELETE api/data/rows")).length;

test("problem 25 · a chosen row is not deleted by Backspace, Ctrl+Backspace or Delete after another cell is edited", async ({
  page,
}) => {
  const { table, rows, chosen, check } = await libros(page);
  await check("Rayuela").click();
  await expect(chosen).toHaveCount(1);
  await table.getByRole("button", { name: "Título: Ficciones", exact: true }).dblclick();
  await expect(table.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.type("El Aleph");
  await page.keyboard.press("Enter");
  await expect(table.getByRole("button", { name: "Título: El Aleph", exact: true })).toBeVisible();
  for (const key of ["Backspace", "Control+Backspace", "Delete"]) await page.keyboard.press(key);
  await expect(chosen).toHaveCount(0);
  await expect(rows).toHaveCount(3);
  await expect(table.getByRole("button", { name: "Título: Rayuela", exact: true })).toBeVisible();
  expect(await deletes(page)).toBe(0);
});

test("problem 25 · starting to edit lets go of the chosen rows: a number, a list's value, a relation", async ({
  page,
}) => {
  const { rows, chosen, check } = await libros(page);
  const cells = rows.filter({ hasText: "Rayuela" }).locator("td:not(.is-title) .db-cell");
  const kinds = await cells.count();
  expect(kinds).toBeGreaterThan(2);
  for (let i = 0; i < kinds; i++) {
    await check("Pedro Páramo").click();
    await expect(chosen).toHaveCount(1);
    await cells.nth(i).click();
    await expect(chosen).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".pop-box, .db-input")).toHaveCount(0);
  }
});

test("problem 25 · Delete or Backspace with a modifier, or with the focus outside the table, deletes no chosen row", async ({
  page,
}) => {
  const { rows, chosen, check } = await libros(page);
  await check("Rayuela").click();
  for (const mod of ["Control", "Alt", "Meta", "Shift"])
    for (const key of ["Backspace", "Delete"]) await page.keyboard.press(`${mod}+${key}`);
  await expect(chosen).toHaveCount(1);
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await expect(chosen).toHaveCount(1);
  await expect(rows).toHaveCount(3);
  expect(await deletes(page)).toBe(0);
});

test("problem 25 · the plain Delete still deletes the chosen rows and offers «Deshacer», chosen by their box or by the margin", async ({
  page,
}) => {
  const { table, rows, chosen, check } = await libros(page);
  const undo = page.locator(".toast").getByRole("button", { name: "Deshacer" });
  await check("Rayuela").click();
  await check("Ficciones").click();
  await expect(chosen).toHaveCount(2);
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(1);
  expect(await deletes(page)).toBe(2);
  await undo.click();
  await expect(rows).toHaveCount(3);
  // The margin left of a row: nothing there takes the focus, so the table does.
  const left = (await table.boundingBox())?.x ?? 0;
  const row = await rows.filter({ hasText: "Pedro Páramo" }).boundingBox();
  if (!row) throw new Error("no row");
  await page.mouse.click(left - 12, row.y + row.height / 2);
  await expect(chosen).toHaveText(/Pedro Páramo/);
  await expect(table).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(rows).toHaveCount(2);
  await undo.click();
  await expect(rows).toHaveCount(3);
});
