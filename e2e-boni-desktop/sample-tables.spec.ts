/**
 * D-181 · an account that has just begun, over the real server: its first table, on the computer and on the phone, from
 * the samples. Two windows of one session, one at a phone's size.
 */
import { expect, test } from "@playwright/test";
import { lookAt, type World, world } from "./windows-kit.ts";

const PHONE = { width: 412, height: 860 };
let w: World;
test.beforeEach(async () => {
  w = await world([], {});
  await w.two.setViewportSize(PHONE);
});
test.afterEach(() => w.close());

const names = async () =>
  ((await w.api("GET", "data/types")).types as { name: string; system?: boolean }[])
    .filter((t) => !t.system)
    .map((t) => t.name);

test("D-181 · on the computer an empty account adds its tasks, uses them and takes them back", async () => {
  const page = w.one;
  const side = page.locator(".sidebar");
  await side.getByRole("button", { name: "Tablas de ejemplo" }).click();
  const place = page.locator(".samples-place");
  await expect(place.getByRole("heading")).toHaveText("Empieza con una tabla de ejemplo");
  await expect(place.getByRole("button")).toHaveCount(3);
  await place.getByRole("button", { name: /^Tareas/ }).click();
  await expect(page.locator(".doc h1")).toHaveText("Tareas");
  expect(await names()).toEqual(["Tareas"]);
  await expect(page.locator(".db-hint")).toContainText("Aún no hay nada. Pulsa «Nuevo»");
  await expect(side.getByRole("button", { name: "Tablas de ejemplo" })).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(names).toEqual([]);
  await expect(place.getByRole("button")).toHaveCount(3);
  // Added again, it is used as any other: a task written, ticked and gone from what is to do.
  await place.getByRole("button", { name: /^Tareas/ }).click();
  await expect(page.locator(".doc h1")).toHaveText("Tareas");
  await page.locator(".doc").getByRole("button", { name: "Nuevo" }).click();
  const title = page.locator(".doc input:focus, .doc textarea:focus");
  await expect(title).toBeVisible();
  await title.fill("Regar las plantas");
  await page.keyboard.press("Enter");
  const task = page.locator(".doc").getByText("Regar las plantas");
  await expect(task).toBeVisible();
  await page.locator(".db-tick").first().click();
  await expect(task).toHaveCount(0);
  await page.locator(".db-shown").getByText("Hechas").click();
  await expect(task).toBeVisible();
});

test("D-181 · on the phone the first screen offers them, and «Crear» goes on doing it", async () => {
  const page = w.two;
  await page.reload();
  const offered = page.locator("section").filter({ hasText: "Empieza con una tabla de ejemplo" });
  await expect(offered.getByRole("button")).toHaveCount(3);
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Páginas/ })
    .click();
  await expect(offered.getByRole("button")).toHaveCount(3);
  await offered.getByRole("button", { name: /^Gastos/ }).click();
  await expect(page.getByRole("heading", { name: "Gastos" })).toBeVisible();
  await page.locator(".m-fab").click();
  await page.getByLabel(/^Importe/).fill("12,50");
  await page.getByLabel(/^Categoría/).fill("Com");
  await page.getByText("Comida", { exact: true }).click();
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.locator(".m-screen")).toContainText("12,5", { timeout: 15_000 });
  await lookAt(w.one);
  await w.one.locator(".sidebar").getByText("Gastos", { exact: true }).click();
  // The form asked whether it is spent: in the table it is, and in its currency.
  await expect(w.one.locator(".doc table")).toContainText("-12,50 €");
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Inicio/ })
    .click();
  await expect(offered).toHaveCount(0);
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  const sheet = page.locator(".m-bottom-sheet");
  await sheet.getByRole("button", { name: "Una tabla de ejemplo…" }).click();
  await expect(sheet.getByRole("button", { name: /^Gastos/ })).toBeDisabled();
  await sheet.getByRole("button", { name: /^Libros/ }).click();
  await expect(page.getByRole("heading", { name: "Libros" })).toBeVisible();
  expect(await names()).toEqual(["Gastos", "Libros"]);
});
