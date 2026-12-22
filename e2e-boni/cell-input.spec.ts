import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { EXAMPLES, openApp, recorded } from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

/**
 * What a person types in a table's cell is never lost or changed in silence (task 211): read by Boni's language and
 * the server's own rules, and what does not read is said («Número no válido») and never sent. The rules themselves
 * are unit tests (apps/boni-web/src/core/answers.test.ts, cellInput.test.ts).
 */

// A Chrome in Spanish, as the owner's: a date field's order (day, month, year) is the browser's own, not the page's
// `locale`.
test.use({
  launchOptions: {
    args: ["--lang=es-ES"],
    env: { ...process.env, LANGUAGE: "es", LANG: "es_ES.UTF-8" },
  },
});

/** The books with a column of each kind typed as text, and a value in most of «Rayuela»'s (the browser is Spanish). */
const VALUES = {
  f_paginas: 600,
  f_fin: "2026-11-05",
  f_aviso: "2026-11-05T09:00:00.000Z",
  f_estimacion: 30,
  f_precio: { amount: 12.5, currency: "EUR" },
  f_correo: "ejemplo.ana@example.com",
};
async function books(page: Page, language: "es" | "en" = "es") {
  await page.setViewportSize({ width: 1900, height: 900 });
  await openApp(page, "/?still", { language });
  await page.evaluate(async (values) => {
    const ask = (
      window as unknown as {
        boniDesktop: { request: (m: string, p: string, b: unknown) => unknown };
      }
    ).boniDesktop;
    for (const [name, type] of [
      ["Aviso", "datetime"],
      ["Estimacion", "duration"],
      ["Precio", "money"],
      ["Web", "url"],
      ["Correo", "email"],
      ["Movil", "phone"],
    ])
      await ask.request("POST", "api/data/types/t_libro/fields", { name, type });
    await ask.request("PUT", "api/data/rows/r1", { values });
  }, VALUES);
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Libros", exact: true })
    .first()
    .click();
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  // A column made in the app: it reads its columns again, with those above.
  await page
    .locator(".db-table thead")
    .getByRole("button", { name: /Nueva columna|New column/ })
    .click();
  const add = page.getByRole("dialog", { name: /Nueva columna|New column/ });
  await add.getByRole("textbox").fill("Nota");
  await add
    .getByRole("menuitem", { name: "Texto", exact: true })
    .or(add.getByRole("menuitem", { name: "Text", exact: true }))
    .click();
  await expect(page.locator(".db-table th", { hasText: "Nota" })).toBeVisible();
  await expect(page.locator(".db-table th", { hasText: "Movil" })).toBeVisible();
}

/** «Rayuela»'s cell under a column. */
async function cell(page: Page, column: string) {
  const heads = await page.locator(".db-table thead th").allInnerTexts();
  const i = heads.findIndex((h) => h.trim() === column);
  expect(i, `${column} in ${heads.join("|")}`).toBeGreaterThan(-1);
  return page.locator(".db-table tbody tr", { hasText: "Rayuela" }).locator("td").nth(i);
}
/** Opens the cell, writes `text` over what it has (a day by its keys, as a person) and presses `key`. */
async function write(page: Page, column: string, text: string, key = "Enter") {
  const c = await cell(page, column);
  await c.locator(".db-cell").click();
  const input = c.locator("input");
  await expect(input).toBeFocused();
  if (/date/.test((await input.getAttribute("type")) ?? "")) await page.keyboard.type(text);
  else {
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(text);
  }
  await page.keyboard.press(key);
  return c;
}
/** What was sent of a field of «Rayuela», after the value the test gave it. */
const sent = async (page: Page, field: string) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith("PUT api/data/rows/r1 "))
    .slice(1)
    .map((r) => JSON.parse(r.slice(r.indexOf("{"))).values as Record<string, unknown>)
    .filter((v) => field in v)
    .map((v) => v[field]);
const toast = (page: Page) => page.locator(".toast");

test("problem 11 · an invalid number, date or duration keeps the value before and is said; only an emptied field clears it", async ({
  page,
}) => {
  await books(page);
  let c = await write(page, "Páginas", "doce");
  await expect(toast(page)).toContainText("Número no válido");
  await expect(c).toHaveText("600");
  // A day that does not exist, and one left half typed, by clicking elsewhere.
  c = await write(page, "Terminado", "29022027");
  await expect(toast(page)).toContainText("Fecha no válida");
  await expect(c).toHaveText("5 nov 2026");
  await c.locator(".db-cell").click();
  await expect(c.locator("input")).toBeFocused();
  await page.keyboard.press("Backspace");
  await page.locator(".cols-title").click();
  await expect(c.locator("input")).toHaveCount(0);
  await expect(c).toHaveText("5 nov 2026");
  c = await write(page, "Aviso", "30022027");
  await expect(toast(page)).toContainText("Fecha no válida");
  await expect(c).toContainText("5 nov 2026");
  c = await write(page, "Estimacion", "doce");
  await expect(toast(page)).toContainText("Duración no válida: escribe «1h 30min»");
  await expect(c).toHaveText("0 h 30 min");
  for (const f of ["f_paginas", "f_fin", "f_aviso", "f_estimacion"])
    expect(await sent(page, f), f).toEqual([]);
  // Emptied on purpose, it clears.
  c = await cell(page, "Páginas");
  await c.locator(".db-cell").click();
  await c.locator("input").fill("");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "f_paginas")).toEqual([null]);
});

test("problem 12 · a web without https:// is completed; an e-mail or a phone that does not read stays in its cell with why", async ({
  page,
}) => {
  await books(page);
  let c = await write(page, "Web", "ejemplo.com");
  await expect.poll(() => sent(page, "f_web")).toEqual(["https://ejemplo.com"]);
  await expect(c).toHaveText("https://ejemplo.com");
  c = await write(page, "Correo", "ana@ejemplo");
  const input = c.locator("input");
  await expect(c.getByRole("alert")).toHaveText("Correo no válido: escribe «nombre@ejemplo.com»");
  await expect(input).toHaveValue("ana@ejemplo");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toBeFocused();
  await page.screenshot({ path: `${SHOTS}/cell-invalid.png` });
  // Leaving it changes nothing of that; finished, it saves.
  await page.locator(".cols-title").click();
  await expect(input).toHaveValue("ana@ejemplo");
  await input.press("End");
  await page.keyboard.type(".com");
  await expect(c.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "f_correo")).toEqual(["ana@ejemplo.com"]);
  // Esc goes back to the value before.
  c = await write(page, "Movil", "600 123 456 ext 2");
  await expect(c.getByRole("alert")).toHaveText(
    "Teléfono no válido: solo números, espacios, + ( ) . -",
  );
  await page.keyboard.press("Escape");
  await expect(c.locator("input")).toHaveCount(0);
  await expect(c).toHaveText("");
  expect(await sent(page, "f_movil")).toEqual([]);
});

test("problem 18 · a duration is read as its cell writes it and as people do; one without a unit is refused", async ({
  page,
}) => {
  await books(page);
  let c = await write(page, "Estimacion", "1h30");
  await expect(c).toHaveText("1 h 30 min");
  c = await write(page, "Estimacion", "2 h 15 min");
  await expect(c).toHaveText("2 h 15 min");
  c = await write(page, "Estimacion", "1,5");
  await expect(toast(page)).toContainText("Duración no válida: escribe «1h 30min»");
  await expect(c).toHaveText("2 h 15 min");
  await expect.poll(() => sent(page, "f_estimacion")).toEqual([90, 135]);
});

test("problem 21 · a text over the limit is not sent and stays in its cell with the limit; the same for the title of a row's page", async ({
  page,
}) => {
  await books(page);
  const long = "x".repeat(10_001);
  const c = await cell(page, "Nota");
  await c.locator(".db-cell").click();
  await c.locator("input").fill(long);
  await page.keyboard.press("Enter");
  await expect(c.getByRole("alert")).toHaveText("Máximo 10.000 caracteres");
  await expect(c.locator("input")).toHaveValue(long);
  await c.locator("input").press("Escape");
  await expect(c).toHaveText("");
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  const title = page.locator(".row-doc .doc-title");
  await expect(title).toHaveValue("Rayuela");
  await title.fill(long);
  await title.press("Enter");
  await expect(page.locator(".row-doc").getByRole("alert")).toHaveText("Máximo 10.000 caracteres");
  await expect(title).toHaveValue(long);
  await title.press("Escape");
  await expect(title).toHaveValue("Rayuela");
  await expect(page.locator(".row-doc").getByRole("alert")).toHaveCount(0);
  expect(await sent(page, "f_nota")).toEqual([]);
  expect(await sent(page, "f_titulo")).toEqual([]);
});

test("problem 29 · a year typed with two digits is this century's in a date cell", async ({
  page,
}) => {
  await books(page);
  let c = await write(page, "Terminado", "24/12/26");
  await expect.poll(() => sent(page, "f_fin")).toEqual(["2026-12-24"]);
  await expect(c).toHaveText("24 dic 2026");
  c = await write(page, "Aviso", "24/12/26");
  // Its hour is the one the cell shows (10:00 here, 09:00 UTC): correcting the day leaves it as it was.
  await expect.poll(() => sent(page, "f_aviso")).toEqual(["2026-12-24T09:00:00.000Z"]);
});

test("problem 29 · in «Apuntar gasto» a year of two digits is this century's, and a date that does not exist is said", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("12,50");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("Enter");
  const day = panel.locator("input[type=date]");
  const actions = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  await day.focus();
  await page.keyboard.type("29022027");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel.locator(".field-error")).toHaveText("Fecha no válida");
  expect(await actions()).toEqual([]);
  await day.focus();
  await page.keyboard.type("24/12/26");
  // Seen whole as soon as it is left.
  await panel.getByLabel("Importe").focus();
  await expect(day).toHaveValue("2026-12-24");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect.poll(async () => (await actions()).length).toBe(1);
  expect((await actions())[0]).toContain('"date":"2026-12-24"');
});

test("problem 31 · in «Apuntar gasto» «2.500» is two thousand five hundred, and one that does not read is said", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  const amount = panel.getByLabel("Importe");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("Enter");
  const actions = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  await amount.fill("1.23.4");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel.locator(".field-error")).toBeVisible();
  expect(await actions()).toEqual([]);
  await amount.fill("2.500");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect.poll(async () => (await actions()).length).toBe(1);
  expect((await actions())[0]).toContain('"amount":2500');
});

test("problem 31 · a number and an amount are read by Boni's language, not the browser's: English in a Spanish browser", async ({
  page,
}) => {
  await books(page, "en");
  let c = await write(page, "Páginas", "2,500");
  await expect(c).toHaveText("2500");
  c = await write(page, "Páginas", "1,234.5");
  await expect(c).toHaveText("1234.5");
  c = await write(page, "Precio", "2,500");
  await expect(c).toHaveText("€2,500.00");
  await expect.poll(() => sent(page, "f_paginas")).toEqual([2500, 1234.5]);
  await expect.poll(() => sent(page, "f_precio")).toEqual([{ amount: 2500, currency: "EUR" }]);
});

test("problem 31 · in Spanish «2.500» is two thousand five hundred, and what a cell shows reads back the same", async ({
  page,
}) => {
  await books(page);
  let c = await write(page, "Páginas", "2.500");
  await expect(c).toHaveText("2500");
  c = await write(page, "Páginas", "1,234");
  await expect(c).toHaveText("1,234");
  // Opened and left as it is, nothing is sent.
  await c.locator(".db-cell").click();
  await expect(c.locator("input")).toHaveValue("1,234");
  await expect(c.locator("input")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(c).toHaveText("1,234");
  c = await write(page, "Páginas", "1.234,5.6");
  await expect(toast(page)).toContainText("Número no válido");
  await expect(c).toHaveText("1,234");
  await expect.poll(() => sent(page, "f_paginas")).toEqual([2500, 1.234]);
});
