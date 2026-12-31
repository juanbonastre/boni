import { expect, type Page, test } from "@playwright/test";
import { elsewhere, fault, openApp, recorded } from "./fixtures.ts";

/**
 * The sample tables (D-181) in an account that has tables already, and when something fails. An empty account over the
 * real server: the desktop suite, a spec of the same name.
 */
const POST = "POST api/data/types";
const asked = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(`${POST} `));
const toast = (page: Page) => page.locator(".toast");

test.describe("on the computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const open = async (page: Page) => {
    await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
    await page.getByRole("button", { name: "Añadir una tabla de ejemplo" }).click();
    return page.locator(".samples-place");
  };

  test("D-181 · with tables of his they wait behind a button in «Mis datos»; one called as his is not offered twice", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await expect(page.locator(".sidebar").getByText("Tablas de ejemplo")).toHaveCount(0);
    const place = await open(page);
    await expect(place.getByRole("heading")).toHaveText("Tablas de ejemplo");
    await expect(place.getByRole("button", { name: /^Libros/ })).toBeDisabled();
    await expect(place.getByRole("button", { name: /^Libros/ })).toContainText(
      "Ya tienes una con ese nombre",
    );
    // Pressed twice before the server answers: one.
    await place.getByRole("button", { name: /^Tareas/ }).dblclick();
    await expect(page.locator(".doc h1")).toHaveText("Tareas");
    expect(await asked(page)).toEqual([`${POST} {"sample":"tasks"}`]);
    await expect(toast(page)).toContainText("«Tareas», añadida");
  });

  test("D-181 · not made, it says why and is offered again; made with its answer lost, it is not made twice", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    const place = await open(page);
    const tasks = place.getByRole("button", { name: /^Tareas/ });
    await fault(page, { on: POST, status: 500 });
    await tasks.click();
    await expect(toast(page)).toBeVisible();
    await expect(tasks).toBeEnabled();
    await fault(page, { on: POST, lost: true });
    await tasks.click();
    // The lists are read again: it is there.
    await expect(tasks).toContainText("Ya tienes una con ese nombre");
    await expect(tasks).toBeDisabled();
    await expect(page.locator(".sidebar").getByText("Tareas", { exact: true })).toBeVisible();
  });

  test("D-181 · made on another device meanwhile, it says the name is taken; with something in it, «Deshacer» leaves it", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    const place = await open(page);
    await elsewhere(page, "POST", "api/data/types", { sample: "tasks" });
    const tasks = place.getByRole("button", { name: /^Tareas/ });
    await tasks.click();
    await expect(toast(page)).toContainText("Ya hay una colección");
    await expect(tasks).toBeDisabled();
    // The server has it with a record in it by now: it says so, and it stays open here.
    await place.getByRole("button", { name: /^Gastos/ }).click();
    await expect(page.locator(".doc h1")).toHaveText("Gastos");
    await fault(page, { on: "DELETE api/data/types/", status: 409, error: "not-empty" });
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(toast(page)).toContainText("tiene");
    await expect(page.locator(".doc h1")).toHaveText("Gastos");
  });

  test("D-181 · with no network, or with one that never answers, none is added, and it can be asked again", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    const place = await open(page);
    const tasks = place.getByRole("button", { name: /^Tareas/ });
    for (const cut of [{}, { cutAfter: 300 }]) {
      await fault(page, { on: POST, ...cut });
      await tasks.click();
      await expect(toast(page)).toBeVisible();
      await expect(toast(page)).not.toContainText("añadida");
      await expect(tasks).toBeEnabled();
      // It waits for its answer, and keeps the focus.
      await expect(tasks).toHaveAttribute("aria-busy", "false");
      await expect(tasks).toBeFocused();
    }
    await fault(page, null);
    await tasks.click();
    await expect(page.locator(".doc h1")).toHaveText("Tareas");
  });

  test("D-181 · in English", async ({ page }) => {
    await openApp(page, "/?still", { language: "en" });
    await page.locator(".sidebar").getByRole("button", { name: "My data" }).click();
    await page.getByRole("button", { name: "Add a sample table" }).click();
    const place = page.locator(".samples-place");
    await expect(place.getByRole("heading")).toHaveText("Sample tables");
    await expect(place).toContainText("They come empty and are ordinary tables");
    await expect(place).toContainText("You already have one with that name");
  });

  test("D-181 · a server from before them says so", async ({ page }) => {
    await openApp(page, "/?still", { noSamples: true });
    const place = await open(page);
    await expect(place).toContainText("Tu servidor todavía no trae tablas de ejemplo");
    await expect(place.getByRole("button")).toHaveCount(0);
  });

  test("D-181 · its list could not be read: «Reintentar»", async ({ page }) => {
    await openApp(page, "/?still");
    await fault(page, { on: "GET api/data/samples", status: 500 });
    const place = await open(page);
    await fault(page, null);
    await place.getByRole("button", { name: "Reintentar" }).click();
    await expect(place.getByRole("button", { name: /^Gastos/ })).toBeEnabled();
  });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("D-181 · «Crear» has them, and Back goes to its first step", async ({ page }) => {
    await openApp(page, "/?still");
    await expect(page.getByText("Empieza con una tabla de ejemplo")).toHaveCount(0);
    await page.getByRole("button", { name: "Crear", exact: true }).click();
    const sheet = page.locator(".m-bottom-sheet");
    await sheet.getByRole("button", { name: "Una tabla de ejemplo…" }).click();
    await expect(sheet.getByRole("button", { name: /^Libros/ })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(sheet.getByRole("button", { name: "Una tabla de ejemplo…" })).toBeVisible();
    await sheet.getByRole("button", { name: "Una tabla de ejemplo…" }).click();
    await sheet.getByRole("button", { name: /^Gastos/ }).click();
    await expect(page.locator(".m-bottom-sheet")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Gastos" })).toBeVisible();
  });

  test("D-181 · on the phone in English, refused and then taken back", async ({ page }) => {
    await openApp(page, "/?still", { language: "en" });
    await page.locator(".m-fab").click();
    const sheet = page.locator(".m-bottom-sheet");
    await sheet.getByRole("button", { name: "A sample table…" }).click();
    await expect(sheet).toContainText("They come empty and are ordinary tables");
    const tasks = sheet.getByRole("button", { name: /^Tareas/ });
    await fault(page, { on: POST, status: 500 });
    await tasks.click();
    await expect(toast(page)).toBeVisible();
    await fault(page, null);
    await tasks.click();
    await expect(page.locator(".m-large h1")).toHaveText("Tareas");
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".m-large h1")).toHaveText("Pages");
    await expect(page.locator(".m-screen").getByText("Tareas", { exact: true })).toHaveCount(0);
  });
});
