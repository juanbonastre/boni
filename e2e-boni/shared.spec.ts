import { expect, type Page, test } from "@playwright/test";
import { MAX_TEXT } from "../packages/entities/src/values.ts";
import { elsewhere, fault, grown, inBrowser, openApp, recorded } from "./fixtures.ts";
import type { SharedSeed, SharesSeed } from "./shared-rules.ts";

/**
 * A collection shared between two accounts of one server (docs/datos.md §12.3, DT-56 and DT-57, D-139), on the screen of
 * who receives it and of who shares it. Who may see what is the server's: `apps/server/src/shared.test.ts`.
 */
const LIST = (level: "read" | "propose" | "write", text = false): SharedSeed => ({
  collection: {
    owner: { id: 2, name: "berta" },
    id: "t_compras",
    name: "Compras",
    level,
    title: "f_que",
    text,
    fields: [
      { id: "f_que", name: "Qué", type: "text" },
      { id: "f_hecho", name: "Comprado", type: "checkbox" },
      { id: "f_cuantos", name: "Cuántos", type: "number" },
      {
        id: "f_tienda",
        name: "Tienda",
        type: "select",
        options: [
          { id: "o_mercado", name: "Mercado" },
          { id: "o_farmacia", name: "Farmacia" },
        ],
      },
    ],
  },
  rows: [
    { id: "s1", values: { f_que: "Pan", f_tienda: "o_mercado" }, body: "Del día." },
    { id: "s2", values: { f_que: "Tiritas", f_cuantos: 2, f_tienda: "o_farmacia" } },
    { id: "s3", values: { f_que: "Café", f_hecho: true } },
  ],
});
const TWO: Partial<SharesSeed> = {
  people: [
    { id: 2, name: "berta" },
    { id: 3, name: "carlos" },
  ],
};
const PHONE = { width: 390, height: 800 };

async function openShared(page: Page, seed: SharedSeed, path = "/") {
  await openApp(page, path, { shared: [seed] });
  await page
    .getByRole("list", { name: "Compartido contigo" })
    .getByRole("button", { name: /Compras/ })
    .click();
  await expect(page.getByRole("heading", { name: "Compras" })).toBeVisible();
}
const line = (page: Page, id: string) => page.locator(`[data-shared-row="${id}"]`);
const form = (page: Page) => page.locator(".modal.shared");
const toast = (page: Page) => page.locator(".toast");
const row = "api/shared/2/t_compras/rows";
const sent = async (page: Page, what: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(what));

test("D-139 · what someone shares is in the sidebar: added by its name, ticked, changed, deleted and each undone", async ({
  page,
}) => {
  await openShared(page, LIST("write", true));
  await expect(page.locator(".shared-by")).toHaveText("De berta. Puedes cambiarla.");
  await expect(line(page, "s2")).toContainText("Farmacia");
  await page.screenshot({ path: "e2e-boni/screenshots/shared.png" });

  await page.getByRole("textbox", { name: "Añadir…" }).fill("Leche");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-shared-row]").first()).toContainText("Leche");
  // Ready for the next one, as a list is written.
  await expect(page.getByRole("textbox", { name: "Añadir…" })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Añadir…" })).toHaveValue("");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator("[data-shared-row]")).toHaveCount(3);

  const box = page.getByRole("checkbox", { name: "Comprado: Pan" });
  await box.click();
  await expect(box).toBeChecked();
  await expect.poll(() => sent(page, `PUT ${row}/s1`)).toHaveLength(1);
  await box.click();
  await expect(box).not.toBeChecked();

  await page.getByRole("button", { name: "Tiritas" }).click();
  await grown(form(page));
  await page.screenshot({ path: "e2e-boni/screenshots/shared-form.png" });
  await form(page).getByLabel("Cuántos").fill("3,5");
  await form(page).getByLabel("Tienda").selectOption({ label: "Mercado" });
  await form(page).getByLabel("Texto de la página").fill("Las grandes.");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(line(page, "s2")).toContainText("3,5");
  await expect(line(page, "s2")).toContainText("Mercado");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(line(page, "s2")).toContainText("Farmacia");
  await expect(toast(page)).toHaveText("Deshecho");

  await page.getByRole("button", { name: "Tiritas" }).click();
  await expect(form(page).getByLabel("Texto de la página")).toHaveValue("");
  await form(page).getByRole("button", { name: "Borrar" }).click();
  await expect(line(page, "s2")).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(line(page, "s2")).toContainText("Tiritas");
});

test("D-139 · Undo of a change that was changed since says so and leaves it", async ({ page }) => {
  await openShared(page, LIST("write"));
  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page).getByLabel("Cuántos").fill("5");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(line(page, "s2")).toContainText("5");
  await elsewhere(page, "PUT", `${row}/s2`, { values: { f_cuantos: 9 } });
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(toast(page)).toContainText("No se puede deshacer");
  expect((await elsewhere(page, "GET", `${row}/s2`)).body.row.values.f_cuantos).toBe(9);
});

test("D-139 · to see it only: nothing to write in, and what is proposed is said to be its owner's to decide", async ({
  page,
}) => {
  await openShared(page, LIST("read"));
  await expect(page.locator(".shared-by")).toHaveText("De berta. Puedes verla.");
  await expect(page.locator(".shared-add")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Comprado: Pan" })).toBeDisabled();
  await page.getByRole("button", { name: "Pan" }).click();
  await expect(form(page)).toContainText("Mercado");
  await expect(form(page).getByRole("textbox")).toHaveCount(0);
  await expect(form(page).getByRole("button", { name: "Guardar" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(form(page)).toHaveCount(0);

  await elsewhere(page, "PUT", "api/__shared", { level: "propose" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("textbox", { name: "Proponer algo nuevo…" }).fill("Leche");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("Propuesto a berta, que decide");
  await expect(page.locator("[data-shared-row]")).toHaveCount(3);
  await page.getByRole("checkbox", { name: "Comprado: Pan" }).click();
  await expect(page.getByRole("checkbox", { name: "Comprado: Pan" })).not.toBeChecked();
});

test("D-139 · what another person changed meanwhile is shown beside what is written, and saving again puts it", async ({
  page,
}) => {
  await openShared(page, LIST("write", true));
  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page).getByLabel("Cuántos").fill("4");
  await form(page).getByLabel("Texto de la página").fill("Las mías.");
  await elsewhere(page, "PUT", `${row}/s2`, { values: { f_cuantos: 6 }, body: "Las suyas." });
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toContainText("Otra persona lo ha cambiado: ahora dice «6»");
  await expect(form(page).getByLabel("Cuántos")).toHaveValue("4");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toContainText("ahora dice «Las suyas.»");
  await expect(form(page).getByLabel("Texto de la página")).toHaveValue("Las mías.");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(line(page, "s2")).toContainText("4");
  expect((await elsewhere(page, "GET", `${row}/s2`)).body.row.body).toBe("Las mías.");
});

test("D-139 · refused, with no network or with no answer, what was written stays; the same new one is not made twice", async ({
  page,
}) => {
  await openShared(page, LIST("write"));
  const add = page.getByRole("textbox", { name: "Añadir…" });
  await fault(page, { on: `POST ${row}`, status: 500 });
  await add.fill("Leche");
  await page.keyboard.press("Enter");
  await expect(page.locator(".shared-add")).toContainText("No se ha podido guardar.");
  await expect(add).toHaveValue("Leche");
  await fault(page, { on: `POST ${row}`, lost: true });
  await page.keyboard.press("Enter");
  await expect(page.locator(".shared-add [role=alert]")).toBeVisible();
  await expect(add).toHaveValue("Leche");
  await fault(page, null);
  await page.keyboard.press("Enter");
  await expect(add).toHaveValue("");
  await expect(page.locator("[data-shared-row]").filter({ hasText: "Leche" })).toHaveCount(1);

  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page).getByLabel("Cuántos").fill("doce");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page).getByLabel("Cuántos")).toHaveAttribute("aria-invalid", "true");
  await expect(form(page).getByLabel("Cuántos")).toBeFocused();
  await form(page).getByLabel("Cuántos").fill("12");
  await fault(page, { on: `PUT ${row}/s2`, cutAfter: 200 });
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page).locator(".form-error")).toBeVisible();
  await expect(form(page).getByLabel("Cuántos")).toHaveValue("12");
  // Closed and opened again, it is as it was left, and the list says it.
  await page.keyboard.press("Escape");
  await expect(line(page, "s2")).toContainText("Sin guardar");
  await expect(page.getByRole("button", { name: /Tiritas/ })).toBeFocused();
  await page.getByRole("button", { name: /Tiritas/ }).click();
  await expect(form(page).getByLabel("Cuántos")).toHaveValue("12");
  await form(page).getByRole("button", { name: "Descartar" }).click();
  await expect(form(page).getByLabel("Cuántos")).toHaveValue("2");
});

test("D-139 · a reload asks first while something written there is not saved", async ({ page }) => {
  // The apps hide their window instead of closing it: only a browser can lose it.
  await inBrowser(page);
  await openShared(page, LIST("write"));
  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page).getByLabel("Cuántos").fill("7");
  await page.keyboard.press("Escape");
  const asked = page.waitForEvent("dialog", { timeout: 5000 });
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(line(page, "s2")).toContainText("Sin guardar");
});

test("D-139 · once it is not shared any more, it says so and leaves the sidebar", async ({
  page,
}) => {
  await openShared(page, LIST("write"));
  await elsewhere(page, "PUT", "api/__shared", { stop: true });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator(".shared-page")).toContainText("Ya no está compartida contigo.");
  await expect(page.locator("[data-shared-row]")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Compartido contigo" })).toHaveCount(0);
});

test("D-139 · on the phone it is among the lists, each with its box, its name and the rest under it", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openApp(page, "/", { shared: [LIST("write")] });
  await page.getByRole("button", { name: "Páginas" }).click();
  await page.getByRole("button", { name: /Compras/ }).click();
  await expect(line(page, "s2")).toContainText("2 · Farmacia");
  await page.screenshot({ path: "e2e-boni/screenshots/shared-phone.png" });
  await page.getByRole("checkbox", { name: "Comprado: Pan" }).click();
  await expect(line(page, "s1").locator(".m-item-title")).toHaveClass(/done/);
  await line(page, "s2").getByRole("button").click();
  await grown(form(page));
  await page.screenshot({ path: "e2e-boni/screenshots/shared-phone-form.png" });
  await form(page).getByLabel("Cuántos").fill("8");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(line(page, "s2")).toContainText("8 · Farmacia");
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(page.getByRole("heading", { name: "Compartido contigo" })).toBeVisible();
});

const dialog = (page: Page) => page.getByRole("dialog", { name: "Compartir «Libros»" });
async function openShare(page: Page) {
  await page.locator(".tree-row", { hasText: "Libros" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Compartir…" }).click();
}

test("D-139 · «Compartir»: who, what they may do and which columns; the text only when it is ticked, and never a link", async ({
  page,
}) => {
  await openApp(page, "/", { shares: TWO });
  await openShare(page);
  await expect(dialog(page).getByRole("checkbox", { name: "Título" })).toBeDisabled();
  await expect(
    dialog(page).getByRole("checkbox", { name: "Texto de la página" }),
  ).not.toBeChecked();
  await expect(dialog(page).getByRole("checkbox", { name: "Relacionado" })).toHaveCount(0);
  await expect(dialog(page)).toContainText("Relacionado");
  await grown(dialog(page));
  await page.screenshot({ path: "e2e-boni/screenshots/share.png" });
  // Nobody is chosen for him when there is more than one.
  const share = dialog(page).getByRole("button", { name: "Compartir", exact: true });
  await expect(share).toBeDisabled();
  await share.focus();
  await page.keyboard.press("Enter");
  expect(await sent(page, "PUT api/shares")).toEqual([]);
  await dialog(page).getByLabel("Con quién").selectOption({ label: "berta" });
  await dialog(page).getByRole("button", { name: "Cambiar", exact: true }).click();
  await dialog(page).getByRole("checkbox", { name: "Páginas" }).uncheck();
  await dialog(page).getByRole("button", { name: "Compartir", exact: true }).click();
  await expect(toast(page)).toHaveText("Compartida con berta");
  await expect(dialog(page).locator(".share-people")).toContainText("berta");
  const [put] = await sent(page, "PUT api/shares/t_libro/2");
  expect(put).toContain('"level":"write"');
  expect(put).not.toContain("f_paginas");
  expect(put).not.toContain("$body");

  // Its server refuses: nothing changed, and it says so.
  await fault(page, { on: "DELETE api/shares/t_libro/2", status: 500 });
  await dialog(page).getByRole("button", { name: "Dejar de compartir con berta" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("No se ha podido guardar.");
  await expect(dialog(page).locator(".share-people")).toContainText("berta");
  await fault(page, null);
  await dialog(page).getByRole("button", { name: "Dejar de compartir con berta" }).click();
  await expect(toast(page)).toContainText("Ya no se comparte con berta");
  await expect(dialog(page).locator(".share-people")).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(dialog(page).locator(".share-people")).toContainText("berta");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await page.locator(".tree-row", { hasText: "Libros" }).first().click();
  await expect(page.locator(".shared-pill")).toHaveText("Compartida con berta");
});

test("D-139 · with no other account «Compartir» says what has to be there first, and on the phone it is in «…»", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openApp(page, "/", {});
  await page.getByRole("button", { name: "Páginas" }).click();
  await page.getByRole("button", { name: /Libros/ }).click();
  await page.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: "Compartir…" }).click();
  await expect(dialog(page)).toContainText("En este servidor no hay más cuentas.");
  await expect(dialog(page).getByRole("button", { name: "Compartir", exact: true })).toHaveCount(0);
});

test("D-139 · Undo of something added takes away nothing that was written in it since", async ({
  page,
}) => {
  await openShared(page, LIST("write", true));
  await page.getByRole("textbox", { name: "Añadir…" }).fill("Leche");
  await page.keyboard.press("Enter");
  const made = page.locator("[data-shared-row]").first();
  await expect(made).toContainText("Leche");
  const id = await made.getAttribute("data-shared-row");
  await elsewhere(page, "PUT", `${row}/${id}`, { values: { f_cuantos: 6 } });
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(toast(page)).toContainText("No se puede deshacer");
  expect((await elsewhere(page, "GET", `${row}/${id}`)).status).toBe(200);
});

test("D-139 · what was half written when it stopped being shared is still there to copy, until it is thrown away", async ({
  page,
}) => {
  await openShared(page, LIST("write"));
  await page.getByRole("textbox", { name: "Añadir…" }).fill("Leche de avena");
  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page).getByLabel("Cuántos").fill("7");
  await form(page).getByLabel("Tienda").selectOption({ label: "Mercado" });
  await page.keyboard.press("Escape");
  await elsewhere(page, "PUT", "api/__shared", { stop: true });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const left = page.getByRole("region", { name: "Lo que habías escrito y no se ha guardado" });
  await expect(left.getByRole("textbox")).toHaveCount(2);
  await expect(left.getByRole("textbox").first()).toHaveValue("Qué: Leche de avena");
  await expect(left.getByRole("textbox").last()).toHaveValue("Cuántos: 7\nTienda: Mercado");
  await page.screenshot({ path: "e2e-boni/screenshots/shared-left.png" });
  // From another screen, the sidebar still has the way to it.
  const mine = page.getByRole("list", { name: "Compartido contigo" });
  await page.locator(".tree-row", { hasText: "Libros" }).first().click();
  await expect(left).toHaveCount(0);
  await mine.getByRole("button", { name: /Compras/ }).click();
  await expect(left.getByRole("textbox")).toHaveCount(2);
  await left.getByRole("button", { name: "Descartar" }).first().click();
  await left.getByRole("button", { name: "Descartar" }).click();
  await expect(left).toHaveCount(0);
  await expect(mine).toHaveCount(0);
});

test("D-139 · a long list comes whole, and what others change in it comes by itself in fifteen seconds", async ({
  page,
}) => {
  await page.clock.install();
  const seed = LIST("read");
  for (let i = 0; i < 2100; i++)
    seed.rows.push({ id: `n${i}`, values: { f_que: `Cosa ${i}`, f_cuantos: i } });
  await openShared(page, seed);
  await page.getByRole("searchbox", { name: "Buscar" }).fill("cosa 2099");
  await expect(page.locator("[data-shared-row]")).toHaveCount(1);
  expect(await sent(page, `GET ${row}?after=`)).toHaveLength(1);
  await elsewhere(page, "PUT", "api/__shared", { level: "write" });
  await elsewhere(page, "PUT", `${row}/n2099`, { values: { f_cuantos: 5 } });
  await page.clock.runFor(16_000);
  await expect(line(page, "n2099")).toContainText("5");
  // Nothing changed since: only its mark is asked for, and no part of it again.
  const parts = await sent(page, `GET ${row}?after=`);
  await page.clock.runFor(16_000);
  await expect
    .poll(async () => (await sent(page, `GET ${row}?mark=`)).length)
    .toBeGreaterThanOrEqual(2);
  expect(await sent(page, `GET ${row}?after=`)).toHaveLength(parts.length);
});

test("D-139 · opened with no network it says so, and comes with «Reintentar»", async ({ page }) => {
  await openApp(page, "/", { shared: [LIST("write")] });
  await fault(page, { on: `GET ${row}` });
  await page
    .getByRole("list", { name: "Compartido contigo" })
    .getByRole("button", { name: /Compras/ })
    .click();
  const again = page.locator(".shared-page").getByRole("button", { name: "Reintentar" });
  await expect(again).toBeVisible();
  await fault(page, null);
  await again.click();
  await expect(line(page, "s1")).toContainText("Pan");
});

test("D-139 · with a server from before nothing is shared, and «Compartir» says so", async ({
  page,
}) => {
  await openApp(page, "/", { shared: null });
  await expect(page.locator(".tree-row", { hasText: "Libros" }).first()).toBeVisible();
  await expect(page.getByRole("list", { name: "Compartido contigo" })).toHaveCount(0);
  await openShare(page);
  await expect(dialog(page)).toContainText("Tu servidor de Boni es anterior");
  await expect(dialog(page).getByRole("button", { name: "Compartir", exact: true })).toHaveCount(0);
});

test("D-139 · what another device closed meanwhile is not opened again by what was chosen before", async ({
  page,
}) => {
  await openApp(page, "/", { shares: TWO });
  const fields = ["f_titulo", "f_paginas"];
  await elsewhere(page, "PUT", "api/shares/t_libro/3", { level: "write", fields });
  await openShare(page);
  await dialog(page).getByRole("button", { name: "Cambiar lo que ve carlos" }).click();
  await dialog(page).getByRole("checkbox", { name: "Texto de la página" }).check();
  await expect(dialog(page)).toContainText("El texto lo ve tal como está escrito");
  await elsewhere(page, "PUT", "api/shares/t_libro/3", { level: "read", fields: ["f_titulo"] });
  await dialog(page).getByRole("button", { name: "Guardar" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Esto se ha cambiado en otro");
  await expect(dialog(page).locator(".share-people")).toContainText("Ver · 1 columna");
  const { shares } = (await elsewhere(page, "GET", "api/shares")).body;
  expect(shares).toMatchObject([{ level: "read", fields: ["f_titulo"] }]);
});

test("D-139 · what someone shares, or stops sharing, meanwhile is in the sidebar as the window comes back", async ({
  page,
}) => {
  await openApp(page, "/", { shared: [LIST("read")], changes: true });
  const mine = page.getByRole("list", { name: "Compartido contigo" });
  await expect(mine).toContainText("Compras");
  const back = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await elsewhere(page, "PUT", "api/__shared", { stop: true });
  await back();
  await expect(mine).toHaveCount(0);
  await elsewhere(page, "PUT", "api/__shared", { again: true });
  await back();
  await expect(mine).toContainText("Compras");
});

test("D-144 · a new record with an amount asks if it was spent or earned, and that gives it its sign (task 397)", async ({
  page,
}) => {
  const seed = LIST("write");
  const money = { id: "f_importe", name: "Importe", type: "number" };
  Object.assign(seed.collection, { signed: money.id, fields: [...seed.collection.fields, money] });
  await openShared(page, seed);
  // Never by its name alone, which would leave out whether it was spent.
  await expect(page.locator(".shared-add input")).toHaveCount(0);
  const choice = (name: string) => form(page).getByRole("button", { name, exact: true });
  const pressed = (name: string) => expect(choice(name)).toHaveAttribute("aria-pressed", "true");
  const note = async (name: string, amount: string, kind?: string) => {
    await page.locator(".shared-add").getByRole("button", { name: "Añadir…" }).click();
    await pressed("Gasto");
    if (kind) await choice(kind).click();
    await form(page).getByLabel("Qué").fill(name);
    await form(page).getByLabel("Importe").fill(amount);
    if (kind) await pressed(kind);
    await form(page).getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(form(page)).toHaveCount(0);
  };
  await note("Cena", "14,50");
  await note("Vuelta", "3", "Ingreso");
  await note("Taxi", "-8");
  const made = (await sent(page, `POST ${row}`)).map((r) => JSON.parse(r.slice(r.indexOf("{"))));
  expect(made.map((m) => m.values.f_importe)).toEqual([-14.5, 3, -8]);
  // One there is with no amount is asked the same (task 406); with one, it says it as it is, with nothing to choose.
  await line(page, "s1").getByRole("button", { name: "Pan" }).click();
  await pressed("Gasto");
  await form(page).getByLabel("Importe").fill("1,20");
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toHaveCount(0);
  const saved = (await sent(page, `PUT ${row}/s1`)).at(-1) as string;
  expect(JSON.parse(saved.slice(saved.indexOf("{"))).values.f_importe).toBe(-1.2);
  await line(page, "s1").getByRole("button", { name: "Pan" }).click();
  await expect(form(page).getByLabel("Importe")).toHaveValue("-1,2");
  await expect(choice("Gasto")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // An amount somebody else puts while he writes something else has its sign: nothing to ask of it any more.
  await line(page, "s2").getByRole("button", { name: "Tiritas" }).click();
  await pressed("Gasto");
  await form(page).getByLabel("Qué").fill("Tiritas grandes");
  await elsewhere(page, "PUT", `${row}/s2`, { values: { f_que: "Vendas", f_importe: 2000 } });
  await form(page).getByRole("button", { name: "Guardar" }).click();
  await expect(form(page)).toContainText("Otra persona lo ha cambiado");
  await expect(form(page).getByLabel("Importe")).toHaveValue("2000");
  await expect(choice("Gasto")).toHaveCount(0);
});

test("D-144 · on the phone and in English, one refused keeps whether it was earned, also closed and opened again (task 397)", async ({
  page,
}) => {
  const seed = LIST("write");
  const money = { id: "f_importe", name: "Importe", type: "number" };
  Object.assign(seed.collection, { signed: money.id, fields: [...seed.collection.fields, money] });
  await page.setViewportSize(PHONE);
  await openApp(page, "/", { shared: [seed], language: "en" });
  await page.getByRole("button", { name: "Pages" }).click();
  await page.getByRole("button", { name: /Compras/ }).click();
  const earned = form(page).getByRole("button", { name: "Income", exact: true });
  const add = page.locator(".shared-add").getByRole("button", { name: "Add…" });
  await add.click();
  await earned.click();
  await form(page).getByLabel("Qué").fill("Vuelta");
  await form(page).getByLabel("Importe").fill("3");
  await fault(page, { on: `POST ${row}`, status: 500 });
  await form(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(form(page).locator(".form-error")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form(page)).toHaveCount(0);
  await add.click();
  await expect(earned).toHaveAttribute("aria-pressed", "true");
  await expect(form(page).getByLabel("Importe")).toHaveValue("3");
  await fault(page, null);
  await form(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(form(page)).toHaveCount(0);
  const last = (await sent(page, `POST ${row}`)).at(-1) as string;
  expect(JSON.parse(last.slice(last.indexOf("{"))).values.f_importe).toBe(3);
});

test("D-139 · in English", async ({ page }) => {
  await openApp(page, "/?still", { shared: [LIST("propose")], shares: TWO, language: "en" });
  await page
    .getByRole("list", { name: "Shared with you" })
    .getByRole("button", { name: /Compras/ })
    .click();
  await expect(page.locator(".shared-by")).toHaveText(
    "From berta. What you change is proposed to them, and they decide.",
  );
  await page.getByRole("textbox", { name: "Propose something new…" }).fill("Milk");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("Proposed to berta, who decides");
  await page.locator(".tree-row", { hasText: "Libros" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Share…" }).click();
  const share = page.getByRole("dialog", { name: "Share “Libros”" });
  await expect(share).toContainText("They see it and change nothing.");
  await expect(share.getByRole("checkbox", { name: "Page text" })).not.toBeChecked();
});

test("D-139 · over a limit, the name too long stays written and it says so; too many proposals waiting, too", async ({
  page,
}) => {
  await openShared(page, LIST("propose"));
  await page.getByRole("button", { name: "Tiritas" }).click();
  await form(page)
    .getByLabel("Qué")
    .fill("x".repeat(MAX_TEXT + 1));
  await form(page).getByRole("button", { name: "Proponer", exact: true }).click();
  await expect(form(page).getByRole("alert")).toContainText("10.000");
  await expect(form(page).getByLabel("Qué")).toHaveValue("x".repeat(MAX_TEXT + 1));
  await form(page).getByLabel("Qué").fill("Tiritas grandes");
  await fault(page, { on: `PUT ${row}/s2`, status: 400, error: "too-many", max: 100 });
  await form(page).getByRole("button", { name: "Proponer", exact: true }).click();
  await expect(form(page).getByRole("alert")).toHaveText(
    "Hay demasiadas propuestas tuyas esperando a que berta decida.",
  );
  await expect(form(page).getByLabel("Qué")).toHaveValue("Tiritas grandes");
});

test("D-139 · «Compartir» with no network says so and shows what another device did meanwhile once it is back", async ({
  page,
}) => {
  await openApp(page, "/", { shares: TWO });
  await fault(page, { on: "GET api/shares" });
  await openShare(page);
  await expect(dialog(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
  await elsewhere(page, "PUT", "api/shares/t_libro/3", { level: "read", fields: ["f_titulo"] });
  await fault(page, null);
  await dialog(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(dialog(page).locator(".share-people")).toContainText("carlos");
  // An answer that never comes: what was chosen stays, and nothing is said to be done.
  await dialog(page).getByRole("button", { name: "Cambiar lo que ve carlos" }).click();
  await fault(page, { on: "PUT api/shares", cutAfter: 200 });
  await dialog(page).getByRole("button", { name: "Proponer", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Guardar" }).click();
  await expect(dialog(page).getByRole("alert")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Proponer", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
