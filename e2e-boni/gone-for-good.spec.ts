import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  elsewhere,
  emit,
  type FakePage,
  fault,
  type Options,
  openApp,
  recorded,
} from "./fixtures.ts";

/**
 * What was typed here over something deleted for good elsewhere, or refused once it reached the server, is never
 * trapped nor lost (task 244): the notice says it is gone for good and gives the text a place of its own; what
 * «Papelera» restores takes what was typed meanwhile; an expense refused can be corrected, tried again or discarded
 * with «Deshacer». Each where a server of before says less, too.
 */
const NOTES: FakePage = {
  id: "p_notas",
  title: "Acta",
  spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Reunión" }] },
};
const OTHER: FakePage = { ...NOTES, id: "p_otra", title: "Otra", spec: { version: 1, blocks: [] } };
const openPage = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true })
    .click();
const text = (page: Page) => page.locator(".doc-blocks .blk-input").first();
const notice = (page: Page) => page.getByTestId("stale-notice");
const toast = (page: Page) => page.locator(".toast");
const press = (page: Page, name: string | RegExp) =>
  notice(page).getByRole("button", { name }).click();
const offline = (page: Page, on: boolean) =>
  page.evaluate((v) => {
    (window as unknown as { __offline: boolean }).__offline = v;
  }, on);
const type = async (page: Page, more: string) => {
  await text(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
};
async function purge(page: Page, kind: "pages" | "data/rows", id: string) {
  expect((await elsewhere(page, "DELETE", `api/${kind}/${id}`)).status).toBe(200);
  expect((await elsewhere(page, "DELETE", `api/pages-trash/${id}`)).status).toBe(200);
}
async function openActa(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: [NOTES, OTHER], ...opts });
  await openPage(page, "Acta");
  await expect(text(page)).toHaveText("Reunión");
}
async function openBooks(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await openPage(page, "Libros");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
}
const line = (page: Page, title: string) =>
  page
    .locator(".db-table tbody tr")
    .filter({ has: page.locator("td.is-title", { hasText: title }) });
const cell = (page: Page, title: string, column: number) =>
  line(page, title).locator("td").nth(column).locator(".db-cell");
const book = async (page: Page, id: string) =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<string, unknown>;

for (const purgeUnsaid of [false, true])
  test(`t01-01, t04-07 · written without a network in a page deleted for good${purgeUnsaid ? ", with a server of before" : ""}: it stays in sight and is saved as a new page`, async ({
    page,
  }) => {
    await openActa(page, { purgeUnsaid });
    await fault(page, { on: "" });
    await type(page, " con el vecino");
    await expect(page.locator(".topbar")).toContainText("Sin conexión");
    await purge(page, "pages", "p_notas");
    await fault(page, null);
    await emit(page, { type: "tick", minute: 1 });
    await expect(notice(page)).toContainText("Página borrada para siempre · Acta");
    await expect(notice(page).getByRole("button", { name: "Restaurar" })).toHaveCount(0);
    await expect(text(page)).toHaveText("Reunión con el vecino");
    await press(page, "Guardar como página nueva");
    await expect(notice(page)).toHaveCount(0);
    await expect(text(page)).toHaveText("Reunión con el vecino");
    const pages = async () =>
      (await elsewhere(page, "GET", "api/pages")).body.pages as { id: string; title: string }[];
    await expect
      .poll(async () => (await pages()).map((p) => p.title).sort())
      .toEqual(["Acta", "Otra"]);
    const made = (await pages()).find((p) => p.title === "Acta")!;
    expect(made.id).not.toBe("p_notas");
    const saved = async () =>
      JSON.stringify((await elsewhere(page, "GET", `api/pages/${made.id}`)).body);
    await expect.poll(saved).toContain("Reunión con el vecino");
  });

test("t01-01 · the lists read again while he types in a page deleted for good, before his words are sent: it stays in sight", async ({
  page,
}) => {
  await openActa(page);
  await purge(page, "pages", "p_notas");
  await type(page, " con el vecino");
  await emit(page, { type: "refresh" });
  await expect(notice(page)).toContainText("Página borrada para siempre · Acta");
  await expect(text(page)).toHaveText("Reunión con el vecino");
});

test("t01-01 · the window loaded again, what was typed in the page deleted for good is still said by its name and saved as a new page", async ({
  page,
}) => {
  await openActa(page, { sharedPages: true });
  await purge(page, "pages", "p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toContainText("Página borrada para siempre · Acta");
  await page.reload();
  await expect(notice(page)).toContainText("Página borrada para siempre · Acta");
  await press(page, "Guardar como página nueva");
  await expect(text(page)).toHaveText("Reunión de hoy");
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await openPage(page, "Acta");
  await expect(text(page)).toHaveText("Reunión de hoy");
  await expect(notice(page)).toHaveCount(0);
});

test("t01-01 · the cross of the only copy asks for a second press; left, the question goes and the text is still there", async ({
  page,
}) => {
  await openActa(page);
  await purge(page, "pages", "p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toContainText("Página borrada para siempre");
  await press(page, "Descartar");
  await expect(notice(page).getByRole("button")).toHaveText(["¿Perder lo escrito? Pulsa otra vez"]);
  await text(page).click();
  await expect(
    notice(page).getByRole("button", { name: "Guardar como página nueva" }),
  ).toBeVisible();
  await press(page, "Descartar");
  await press(page, "¿Perder lo escrito? Pulsa otra vez");
  await expect(notice(page)).toHaveCount(0);
  await expect(page.locator(".sidebar")).not.toContainText("Acta");
});

test("t01-09 · a page open here and deleted for good elsewhere, nothing typed: no «Restaurar»; a notice that took it for trash learns it", async ({
  page,
}) => {
  await openActa(page);
  await elsewhere(page, "DELETE", "api/pages/p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toContainText("Página en la papelera");
  await elsewhere(page, "DELETE", "api/pages-trash/p_notas");
  await press(page, "Restaurar");
  await expect(toast(page)).toContainText("Se borró para siempre");
  await expect(notice(page)).toContainText("Página borrada para siempre");
  await expect(notice(page).getByRole("button", { name: "Restaurar" })).toHaveCount(0);
  await expect(text(page)).toHaveText("Reunión de hoy");
});

test("t04-07 · what was typed in a row deleted for good is copied from its notice, by the names of its properties", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openBooks(page);
  await purge(page, "data/rows", "r1");
  await cell(page, "Rayuela", 3).click();
  await page.locator("input.db-input").fill("612");
  await page.locator("input.db-input").press("Enter");
  await expect(notice(page)).toContainText("Fila borrada para siempre · Rayuela");
  await expect(notice(page).getByRole("button", { name: "Restaurar" })).toHaveCount(0);
  await press(page, "Copiar lo escrito");
  await expect(toast(page)).toContainText("Copiado lo que escribiste");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Páginas: 612");
  await expect(notice(page)).toBeVisible();
});

test("t01-03 · «Restaurar» of «Papelera» sends what was typed in a page or a row while it was there, and its notice goes", async ({
  page,
}) => {
  const restore = async () => {
    await page.locator(".sidebar").getByRole("button", { name: "Papelera" }).click();
    const bin = page.getByRole("dialog", { name: "Papelera" });
    await bin.getByRole("button", { name: "Restaurar" }).click();
    await expect(toast(page)).toContainText(/restaurad/);
    await page.keyboard.press("Escape");
  };
  await openActa(page);
  await elsewhere(page, "DELETE", "api/pages/p_notas");
  await type(page, " de hoy");
  await expect(notice(page)).toBeVisible();
  await restore();
  await expect(notice(page)).toHaveCount(0);
  await expect
    .poll(async () => JSON.stringify((await elsewhere(page, "GET", "api/pages/p_notas")).body))
    .toContain("Reunión de hoy");

  await openPage(page, "Libros");
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await cell(page, "Rayuela", 3).click();
  await page.locator("input.db-input").fill("612");
  await page.locator("input.db-input").press("Enter");
  await expect(notice(page)).toContainText("Fila borrada · Rayuela");
  await restore();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page, "r1")).f_paginas).toBe(612);
});

test("t04-09 · a row whose collection was deleted too is said to come back with it, by its name", async ({
  page,
}) => {
  await openBooks(page);
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  // What the server answers then (apps/server/src/trash.test.ts, t04-09).
  await page.evaluate(() => {
    type Ask = (m: string, p: string, b?: unknown) => Promise<{ body: string }>;
    const shell = (window as unknown as { boniDesktop: { request: Ask } }).boniDesktop;
    const real = shell.request;
    shell.request = async (m, p, b) => {
      const r = await real(m, p, b);
      return p.endsWith("/r1/restore") ? { ...r, body: '{"collection":"Recetas"}' } : r;
    };
  });
  await page.locator(".sidebar").getByRole("button", { name: "Papelera" }).click();
  const bin = page.getByRole("dialog", { name: "Papelera" });
  await bin.getByRole("button", { name: "Restaurar" }).click();
  await expect(toast(page)).toHaveText("Restaurado con su colección, Recetas");
  await expect(bin.getByRole("button", { name: "Restaurar" })).toHaveCount(0);
});

for (const purgeUnsaid of [false, true])
  test(`t01-05 · a relation of several that names one deleted for good${purgeUnsaid ? ", with a server of before" : ""} is changed, and the gone one can be taken off`, async ({
    page,
  }) => {
    await openBooks(page, { purgeUnsaid, changes: true });
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_relacionado: ["r2"] } });
    await expect(line(page, "Rayuela").locator("td").nth(6)).toContainText("Ficciones");
    await purge(page, "data/rows", "r2");
    await expect(line(page, "Ficciones")).toHaveCount(0);
    await cell(page, "Rayuela", 6).locator("> svg").click();
    const list = page.locator(".menu-list");
    await list.getByRole("menuitemcheckbox", { name: "Pedro Páramo" }).click();
    const named = async () => (await book(page, "r1")).f_relacionado;
    // A server of before takes no change that names one gone: it is sent without it.
    await expect.poll(named).toEqual(purgeUnsaid ? ["r3"] : ["r2", "r3"]);
    const gone = list.getByRole("menuitemcheckbox", { name: "Borrado para siempre" });
    if (!purgeUnsaid) await gone.click();
    await expect.poll(named).toEqual(["r3"]);
    await expect(gone).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
  });

test("t01-05 · one only in the trash is listed as such, kept when another is chosen, and can be taken off", async ({
  page,
}) => {
  await openBooks(page, { changes: true });
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_relacionado: ["r2"] } });
  await elsewhere(page, "DELETE", "api/data/rows/r2");
  await expect(line(page, "Ficciones")).toHaveCount(0);
  await cell(page, "Rayuela", 6).locator("> svg").click();
  const list = page.locator(".menu-list");
  await list.getByRole("menuitemcheckbox", { name: "Pedro Páramo" }).click();
  const named = async () => (await book(page, "r1")).f_relacionado;
  await expect.poll(named).toEqual(["r2", "r3"]);
  await list.getByRole("menuitemcheckbox", { name: "Ficciones (en la papelera)" }).click();
  await expect.poll(named).toEqual(["r3"]);
});

test("t01-02 · Ctrl+Z on a row deleted for good says it once and goes on to the change before", async ({
  page,
}) => {
  await openBooks(page);
  await cell(page, "Rayuela", 3).click();
  await page.locator("input.db-input").fill("612");
  await page.locator("input.db-input").press("Enter");
  await expect.poll(async () => (await book(page, "r1")).f_paginas).toBe(612);
  await page
    .locator(".db-table")
    .getByRole("checkbox", { name: "Seleccionar: Ficciones", exact: true })
    .check({ force: true });
  await page.keyboard.press("Delete");
  await expect(line(page, "Ficciones")).toHaveCount(0);
  await elsewhere(page, "DELETE", "api/pages-trash/r2");
  await page.keyboard.press("Control+z");
  await expect(toast(page)).toContainText("Se borró para siempre");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await book(page, "r1")).f_paginas).not.toBe(612);
  const asked = (await recorded(page)).requests.filter((r) =>
    r.startsWith("POST api/data/rows/r2/restore"),
  );
  expect(asked).toHaveLength(1);
});

const refuse = (page: Page, why: Record<string, string> | null) =>
  page.evaluate((x) => {
    (window as unknown as { __refuseCapture: unknown }).__refuseCapture = x;
  }, why);
const captures = async (page: Page) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith("POST api/v1/actions"))
    .map((r) => JSON.parse(r.slice(r.indexOf("{"))) as { client_id: string; values: object });

test("t04-01, t04-08 · an expense refused when the network returns is said, still counts, and is corrected in its form; discarded, it comes back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await expect(page.locator(".doc-actions").getByRole("button")).not.toHaveCount(0);
  await offline(page, true);
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("21");
  await panel.getByLabel("Concepto").fill("Cajas");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill("a");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(toast(page)).toContainText("Sin conexión: se enviará al volver");
  await page.locator(".sidebar").getByRole("button", { name: "Hoy", exact: true }).click();

  await refuse(page, { category: "Eso ya no está en la lista" });
  await offline(page, false);
  await emit(page, { type: "tick", minute: 1 });
  await expect(toast(page)).toContainText(/No se pudo guardar: Cajas, 21/);
  const chip = page.locator(".topbar .status", { hasText: "sin enviar" });
  await expect(chip).toHaveText("1 sin enviar");
  await chip.click();
  const item = page.locator(".rejected-item");
  await expect(item).toContainText("Categoría: Eso ya no está en la lista");
  await item.getByRole("button", { name: "Descartar" }).click();
  await expect(chip).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(chip).toHaveText("1 sin enviar");

  // Tried again as it is, it is refused again and stays.
  await chip.click();
  await item.getByRole("button", { name: "Reintentar" }).click();
  await expect(toast(page)).toContainText("No se pudo guardar: Cajas");
  await expect(chip).toHaveText("1 sin enviar");

  await chip.click();
  await item.getByRole("button", { name: "Corregir" }).click();
  await expect(panel.getByLabel("Concepto")).toHaveValue("Cajas");
  await expect(panel.getByLabel("Importe")).toHaveValue("21");
  await expect(panel.locator(".field", { hasText: "Categor" })).toContainText(
    "Eso ya no está en la lista",
  );
  await refuse(page, null);
  await panel.getByLabel("Concepto").fill("Cajas de mudanza");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(toast(page)).toContainText("Guardado: Cajas de mudanza");
  await expect(chip).toHaveCount(0);
  const sent = await captures(page);
  expect(new Set(sent.map((x) => x.client_id)).size).toBe(1);
  expect(sent.at(-1)!.values).toMatchObject({ amount: 21, concept: "Cajas de mudanza" });
});

/** Its height as laid out: what it measures while its screen comes in is a little less. */
const tall = (b: Locator) => b.evaluate((el) => (el as HTMLElement).offsetHeight);
const phone = async (browser: Browser, options: Options) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openApp(page, "/?still", options);
  return page;
};
test("t04-01 · on the phone one refused before (an app of before kept it) reads by its field's name, whole at 390 px, and is sent once corrected", async ({
  browser,
}) => {
  const request = {
    action: "expenses.capture",
    client_id: "00000000-0000-4000-8000-000000000001",
    values: {
      kind: "expense",
      amount: 21,
      concept: "Cajas",
      account: "card",
      people: ["e_ida"],
      date: "2026-12-20",
    },
    created_at: "2026-12-20T10:00:00+01:00",
  };
  const page = await phone(browser, {
    files: {
      "queue.json": JSON.stringify([
        { request, error: "Revisa los campos marcados; category: Eso ya no está en la lista" },
      ]),
    },
  });
  const item = page.locator(".m-card.rejected .rejected-item");
  await expect(item).toContainText("Categoría: Eso ya no está en la lista");
  await expect(page.locator(".m-status").first()).toHaveText("1 sin enviar");
  const box = (await item.boundingBox())!;
  for (const name of ["Corregir", "Reintentar", "Descartar"]) {
    const button = item.getByRole("button", { name });
    expect(await tall(button)).toBeGreaterThanOrEqual(44);
    const b = (await button.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  // From any place, by the bar: its form opens over it, and leaving it keeps the expense.
  await page.locator(".m-status.refused").tap();
  const listed = page.getByRole("dialog", { name: "No se pudieron guardar" });
  await listed.getByRole("button", { name: "Corregir" }).tap();
  const sheet = page.locator(".m-sheet");
  await expect(sheet.getByLabel("Concepto")).toHaveValue("Cajas");
  // Someone deleted since is not asked for again, nor shown by an id.
  await expect(sheet).not.toContainText("e_ida");
  await expect(sheet.locator(".field", { hasText: "Categor" })).toContainText(
    "Eso ya no está en la lista",
  );
  await sheet.getByRole("button", { name: "Cerrar" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".m-status").first()).toHaveText("1 sin enviar");
  await item.getByRole("button", { name: "Reintentar" }).tap();
  await expect(toast(page)).toContainText(/Guardado: Cajas, 21/);
  await expect(page.locator(".rejected-item")).toHaveCount(0);
  await expect(page.locator(".m-status")).toHaveCount(0);
  expect((await captures(page)).at(-1)).toEqual(request);
  await page.context().close();
});

test("t01-01 · at 390 px the notice of a page deleted for good and its question fit, with their buttons at a finger's size", async ({
  browser,
}) => {
  const page = await phone(browser, {
    pages: [NOTES, OTHER],
    files: {
      "unsent.json": JSON.stringify([
        {
          path: "api/pages/p_x",
          at: 1,
          id: "p_x",
          kind: "page",
          patch: { title: "Acta de la comunidad de vecinos" },
          gone: true,
          purged: true,
        },
      ]),
    },
  });
  const fits = async () => {
    for (const b of await notice(page).getByRole("button").all()) {
      expect(await tall(b)).toBeGreaterThanOrEqual(44);
      const box = (await b.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    expect((await notice(page).locator(".stale-text").boundingBox())!.width).toBeGreaterThan(90);
  };
  await expect(notice(page)).toContainText("Acta de la comunidad de vecinos");
  await fits();
  await notice(page).getByRole("button", { name: "Descartar" }).tap();
  await expect(notice(page)).toContainText("¿Perder lo escrito? Pulsa otra vez");
  await fits();
  await page.context().close();
});
