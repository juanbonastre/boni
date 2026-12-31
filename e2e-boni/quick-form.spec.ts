import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, openInTree, recorded } from "./fixtures.ts";

/**
 * «Formulario rápido» (D-177): any collection may be noted down in from the «+», a shortcut or a page's button, once
 * it is switched on in its page; none is taken for granted.
 */
const SHOTS = "e2e-boni/screenshots";
const PUT = "PUT api/data/types/t_libro/quick";
const sent = async (page: Page, prefix: string) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith(prefix))
    .map((r) => (r.includes("{") ? JSON.parse(r.slice(r.indexOf("{"))) : r));

test.describe("on the computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("D-177 · switched on in a collection's page, named and with the columns it asks for; refused, it goes back to what it was", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await openInTree(page, "Libros");
    const pill = page.locator(".doc-meta, .content").getByRole("button", {
      name: "Formulario rápido",
    });
    await expect(pill).not.toHaveClass(/ on/);
    await pill.click();
    const menu = page.getByRole("menu").filter({ hasText: "Mostrar en el «+»" });
    const row = (name: string) =>
      menu.getByRole("menuitemcheckbox", { name: new RegExp(`^${name.replace("+", "\\+")}`) });
    // The server does not take it: said, and nothing is left as if it had.
    await fault(page, { on: "PUT api/data/types/t_libro/quick", status: 500 });
    await row("Mostrar en el «+»").click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(row("Mostrar en el «+»")).toHaveAttribute("aria-checked", "false");
    await fault(page, null);
    await row("Mostrar en el «+»").click();
    await expect(row("Título")).toBeVisible();
    // Two in a row that are not saved: as the server has it, both.
    await fault(page, { on: PUT, status: 500 });
    await row("Páginas").click();
    await row("Favorito").click();
    await expect.poll(async () => (await sent(page, PUT)).length).toBe(4);
    await expect(row("Páginas")).toHaveAttribute("aria-checked", "true");
    await expect(row("Favorito")).toHaveAttribute("aria-checked", "true");
    await fault(page, null);
    await expect(row("Título")).toHaveAttribute("aria-checked", "true");
    await menu.getByRole("textbox", { name: "Cómo se llama" }).fill("Apuntar libro");
    await page.keyboard.press("Enter");
    // Two in a row, faster than the server answers: neither undoes the other.
    await row("Páginas").click();
    await row("Favorito").click();
    await expect
      .poll(async () => (await sent(page, PUT)).at(-1))
      .toEqual({ skip: ["f_paginas", "f_fav"] });
    await expect(row("Páginas")).toHaveAttribute("aria-checked", "false");
    await expect(row("Favorito")).toHaveAttribute("aria-checked", "false");
    await page.screenshot({ path: `${SHOTS}/quick-form.png` });
    expect((await sent(page, PUT)).slice(-3)).toEqual([
      { label: "Apuntar libro" },
      { skip: ["f_paginas"] },
      { skip: ["f_paginas", "f_fav"] },
    ]);
    await page.keyboard.press("Escape");
    await expect(pill).toHaveClass(/ on/);
  });

  test("D-177 · a page's new button offers the collections' forms, the ones in the «+» first; with none chosen it says so", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      quick: { t_libro: { on: true, label: "Apuntar libro" } },
      pages: [
        {
          id: "gastos",
          title: "Gastos",
          position: 1,
          spec: {
            version: 1,
            blocks: [{ id: "b1", type: "action", label: "Botón", screen: "none" }],
          },
        },
      ],
    } as never);
    const button = page
      .locator('[data-block="b1"]')
      .getByRole("button", { name: "Botón", exact: true });
    await button.click();
    await expect(page.locator(".toast")).toContainText("Este botón no tiene formulario");
    const blk = page.locator(".blk").first();
    await blk.hover();
    await blk.getByRole("button", { name: /^Mover o modificar/ }).click();
    await page.getByRole("menuitem", { name: "Modificar…" }).click();
    const panel = page.locator(".side-panel");
    const opens = panel.getByRole("combobox", { name: "Qué abre" });
    // Those in the «+» first.
    const offered = (await opens.getByRole("option").allTextContents()).filter(Boolean);
    expect(offered).toEqual(["Apuntar libro", "Apuntar gasto", "Documentos"]);
    await opens.selectOption({ label: "Apuntar libro" });
    await panel.getByRole("button", { name: "Cerrar" }).click();
    await button.click();
    await expect(panel.locator("h2")).toHaveText("Apuntar libro");
    await expect(panel.getByLabel("Título")).toBeFocused();
  });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const below = (page: Page) => page.locator(".m-bottom-sheet");
  const sheet = (page: Page) => page.locator(".m-sheet");

  test("D-177 · an account that begins has nothing to note down in; from a collection's «…» its form goes to the «+», and it is filled, saved and undone", async ({
    page,
  }) => {
    await openApp(page, "/?still", { noForms: true, files: { "shortcuts.json": "" } });
    await page.locator(".m-fab").tap();
    await expect(below(page)).toContainText("activa «Formulario rápido»");
    await expect(below(page).locator(".m-capture")).toHaveCount(0);
    await expect(below(page).getByRole("button", { name: "Nuevo atajo" })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/phone-create-none.png` });
    await page.keyboard.press("Escape");
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    const more = page.getByRole("button", { name: "Más", exact: true });
    await more.tap();
    await page.getByRole("menuitem", { name: "Poner en el «+»" }).tap();
    await expect(page.locator(".toast")).toContainText("«Libros» ya está en el «+»");
    await more.tap();
    await expect(page.getByRole("menuitem", { name: "Quitar del «+»" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inicio/ })
      .tap();
    await page.locator(".m-fab").tap();
    await below(page).locator(".m-capture", { hasText: "Libros" }).tap();
    const form = sheet(page);
    await expect(form.locator(".m-title")).toHaveText("Libros");
    // Its columns in order, none folded away.
    await expect(form.locator(".field-label")).toHaveText([
      /^Título/,
      "Estado",
      "Páginas",
      "Terminado",
      "Relacionado",
    ]);
    await expect(form.getByRole("checkbox", { name: "Favorito" })).not.toBeChecked();
    await form.getByLabel("Título").fill("Pedro Páramo");
    await form.getByRole("radio", { name: "Leyendo" }).tap();
    await form.getByLabel("Páginas").fill("124");
    await page.screenshot({ path: `${SHOTS}/phone-quick-form.png` });
    await form.getByRole("button", { name: "Guardar", exact: true }).tap();
    await expect(form).toHaveCount(0);
    const [saved, ...rest] = await sent(page, "POST api/v1/actions");
    expect(rest).toEqual([]);
    expect(saved).toMatchObject({
      action: "capture-t_libro",
      values: { f_titulo: "Pedro Páramo", f_estado: "o_leyendo", f_paginas: 124 },
    });
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(() => sent(page, `DELETE api/v1/actions/${saved.client_id}`)).toHaveLength(1);
  });

  test("D-177 · in English too: how to switch one on, the form in the «+», and everything fits", async ({
    page,
  }) => {
    await openApp(page, "/?still", { noForms: true, language: "en" });
    const fits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    await page.locator(".m-fab").tap();
    await expect(below(page)).toContainText("switch on “Quick form” in a collection's page");
    expect(await fits()).toBe(true);
    await page.keyboard.press("Escape");
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.getByRole("button", { name: "More", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Put in the “+”" }).tap();
    await expect(page.locator(".toast")).toContainText("Libros");
    await page.locator(".m-tabs").getByRole("button", { name: /^Home/ }).tap();
    await page.locator(".m-fab").tap();
    await below(page).locator(".m-capture", { hasText: "Libros" }).tap();
    await expect(sheet(page).locator(".m-title")).toHaveText("Libros");
    expect(await fits()).toBe(true);
  });

  test("D-177 · with several forms the «+» has each one, and a new shortcut says which it fills", async ({
    page,
  }) => {
    await openApp(page, "/?still", { quick: { t_libro: { on: true, label: "Apuntar libro" } } });
    await page.locator(".m-fab").tap();
    await expect(below(page).locator(".m-capture")).toHaveText(["Apuntar gasto", "Apuntar libro"]);
    await below(page).getByRole("button", { name: "Nuevo atajo" }).tap();
    const editor = sheet(page);
    await editor.getByRole("button", { name: "Apuntar libro" }).tap();
    await expect(editor.getByLabel("Importe")).toHaveCount(0);
    await editor.getByLabel("Nombre").fill("Por leer");
    await editor.getByRole("radio", { name: "Pendiente" }).tap();
    await page.screenshot({ path: `${SHOTS}/phone-shortcut-form.png` });
    await editor.getByRole("button", { name: "Crear atajo" }).tap();
    await expect(editor).toHaveCount(0);
    expect((await sent(page, "POST api/v1/shortcuts"))[0]).toMatchObject({
      label: "Por leer",
      screen: "capture-t_libro",
      values: { f_estado: "o_pendiente" },
    });
  });

  test("D-177 · with no network what is noted waits, and says so", async ({ page }) => {
    await openApp(page, "/?still", { action: "offline", quick: { t_libro: { on: true } } });
    await page.locator(".m-fab").tap();
    await below(page).locator(".m-capture", { hasText: "Libros" }).tap();
    await sheet(page).getByLabel("Título").fill("Pedro Páramo");
    const save = sheet(page).getByRole("button", { name: "Guardar", exact: true });
    // Its buttons stay at the bottom of the screen.
    const at = await save.boundingBox();
    expect((at?.y ?? 0) + (at?.height ?? 0)).toBeGreaterThan(800);
    await save.tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText("Sin conexión: se enviará al volver");
  });

  const later = (action: string, field_errors = {}) => ({
    request: {
      action,
      client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c22",
      values: { f_titulo: "Velas", f_paginas: 90, f_quitada: "algo" },
      created_at: "2026-12-20T10:00:00+01:00",
    },
    error: "Revisa los campos marcados",
    field_errors,
  });
  for (const [what, action] of [
    ["column", "capture-t_libro"],
    ["collection", "capture-t_nada"],
  ] as const)
    test(`D-177 · one that waited while its ${what} went is said; «Corregir» opens what is left, or says that there is nowhere`, async ({
      page,
    }) => {
      await openApp(page, "/?still", { refusedCaptures: [later(action)] });
      await page.locator(".toast").getByRole("button", { name: "Corregir" }).tap();
      if (what === "column") {
        await expect(sheet(page).getByLabel("Título")).toHaveValue("Velas");
        await expect(sheet(page).getByLabel("Páginas")).toHaveValue("90");
      } else {
        await expect(page.locator(".toast")).toContainText("Ya no está la colección");
        await expect(sheet(page)).toHaveCount(0);
      }
    });

  test("D-177 · one refused says it on its column, with what was typed kept", async ({ page }) => {
    await openApp(page, "/?still", { quick: { t_libro: { on: true } } });
    await page.evaluate(() => {
      (window as unknown as { __refuseCapture: unknown }).__refuseCapture = {
        f_estado: "Eso ya no está en la lista",
      };
    });
    await page.locator(".m-fab").tap();
    await below(page).locator(".m-capture", { hasText: "Libros" }).tap();
    await sheet(page).getByLabel("Título").fill("Pedro Páramo");
    await sheet(page).getByRole("radio", { name: "Leyendo" }).tap();
    await sheet(page).getByRole("button", { name: "Guardar", exact: true }).tap();
    await expect(sheet(page).locator(".field", { hasText: "Estado" })).toContainText(
      "Eso ya no está en la lista",
    );
    await expect(sheet(page).getByLabel("Título")).toHaveValue("Pedro Páramo");
  });
});
