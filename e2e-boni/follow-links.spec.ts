/**
 * From a record to what it is linked to (task 344): the names of a relation open their records, the rest of its cell
 * changes it, and «Relacionado» gives all of a group. With the app's real store and the real server, what is gone,
 * moved or not on the device: apps/boni-web/src/offline/links.test.ts («task 344 · …»).
 */
import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  entered,
  fault,
  grown,
  inBrowser,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
  setLayout,
} from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
const line = (page: Page, id: string) => page.locator(`.main .db [data-row="${id}"]`);
const doc = (page: Page) => page.locator(".row-doc");
const title = (page: Page) => doc(page).locator(".doc-title");
const relation = (page: Page) => doc(page).locator('[data-prop="f_relacionado"]');
const name = (at: ReturnType<Page["locator"]>, of: string) =>
  at.getByRole("button", { name: `Abrir ${of} · Relacionado`, exact: true });
const change = (at: ReturnType<Page["locator"]>) =>
  at.getByRole("button", { name: /^Relacionado: / });
const list = (page: Page) => page.locator(".menu-list");
const put = (page: Page, id: string, values: Record<string, unknown>) =>
  elsewhere(page, "PUT", `api/data/rows/${id}`, { values });
const related = async (page: Page, id: string) =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values.f_relacionado;

async function books(page: Page, opts: Options = {}) {
  await openApp(page, "/?still", { changes: true, relatedMade: true, ...opts });
  await openInTree(page, "Libros");
}
async function open(page: Page, id: string, opts: Options = {}) {
  await books(page, opts);
  await line(page, id).locator(".db-title-open").click();
  await expect(doc(page)).toBeVisible();
  await entered(page);
}

test.describe("on the computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("task 344 · in a table the name opens the record beside it and the rest of the cell changes it, by mouse and by keyboard", async ({
    page,
  }) => {
    await books(page);
    const cell = line(page, "r1")
      .locator("td")
      .filter({ has: page.locator(".db-rel-cell") });
    await name(cell, "Ficciones").click();
    await expect(title(page)).toHaveValue("Ficciones");
    await expect(line(page, "r1")).toBeVisible();
    await expect(list(page)).toHaveCount(0);
    // Beside the name: the list, with nothing opened.
    const box = (await cell.boundingBox())!;
    await page.mouse.click(box.x + box.width - 14, box.y + box.height / 2);
    await expect(list(page)).toBeVisible();
    await expect(title(page)).toHaveValue("Ficciones");
    await page.keyboard.press("Escape");
    await expect(list(page)).toHaveCount(0);
    // The arrows and a letter are the cell's, as in any other; Tab goes to the name, and Enter opens it.
    await line(page, "r1").locator(".db-title-open").click();
    await expect(title(page)).toHaveValue("Rayuela");
    await change(cell).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await expect(change(cell)).toBeFocused();
    await page.keyboard.type("pedro");
    await expect(list(page).getByRole("textbox")).toHaveValue("pedro");
    await expect(list(page).getByRole("menuitemcheckbox")).toHaveText(["Pedro Páramo"]);
    await page.keyboard.press("Enter");
    await expect.poll(() => related(page, "r1")).toEqual(["r2", "r3"]);
    await page.keyboard.press("Escape");
    await expect(change(cell)).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(name(cell, "Pedro Páramo")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveValue("Pedro Páramo");
    await entered(page);
    await cell.hover();
    await page.screenshot({ path: `${SHOTS}/link-in-table.png` });
  });

  test("task 344 · in the panel it opens there with the table in sight; in full, as a page; its Undo is the change's", async ({
    page,
  }) => {
    await open(page, "r1");
    await name(relation(page), "Ficciones").click();
    await expect(title(page)).toHaveValue("Ficciones");
    await expect(line(page, "r1")).toBeVisible();
    await line(page, "r1").locator(".db-title-open").click();
    await expect(title(page)).toHaveValue("Rayuela");
    await inFull(page);
    await grown(page.locator(".page-doc"));
    await relation(page).hover();
    await page.screenshot({ path: `${SHOTS}/link-in-full.png` });
    await change(relation(page)).click();
    await list(page).getByRole("menuitemcheckbox").filter({ hasText: "Pedro Páramo" }).click();
    await page.keyboard.press("Escape");
    await expect.poll(() => related(page, "r1")).toEqual(["r2", "r3"]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => related(page, "r1")).toEqual(["r2"]);
    await name(relation(page), "Ficciones").click();
    await expect(title(page)).toHaveValue("Ficciones");
    await expect(page.locator(".main .db")).toHaveCount(0);
  });

  test("task 344 · the browser's Back returns to the row the link was in", async ({ page }) => {
    await inBrowser(page);
    await page.goto("about:blank");
    await open(page, "r1");
    await inFull(page);
    await name(relation(page), "Ficciones").click();
    await expect(title(page)).toHaveValue("Ficciones");
    await page.goBack();
    await expect(title(page)).toHaveValue("Rayuela");
  });

  test("task 344 · one that is in the trash, or that the server does not give, says so and the row stays", async ({
    page,
  }) => {
    await open(page, "r1");
    await elsewhere(page, "DELETE", "api/data/rows/r2");
    await relation(page).locator(".db-rel-open").first().click();
    await expect(page.locator(".toast")).toContainText("Esa fila se borró");
    await expect(page.locator(".toast").getByRole("button", { name: "Papelera" })).toBeVisible();
    await expect(title(page)).toHaveValue("Rayuela");
    await fault(page, { on: "GET api/data/rows/r2", status: 500, error: "internal" });
    await relation(page).locator(".db-rel-open").first().click();
    await expect(page.locator(".toast")).toHaveText("No se pudo cargar");
    await expect(title(page)).toHaveValue("Rayuela");
  });

  test("task 344 · a relation with hundreds of records: a page of them in the row, the rest with a press; one line in its table", async ({
    page,
  }) => {
    const ids = Array.from({ length: 300 }, (_, i) => `b${i + 4}`);
    await openApp(page, "/?still", { changes: true, relatedMade: true, books: 300 });
    await put(page, "r1", { f_relacionado: ids });
    await openInTree(page, "Libros");
    await line(page, "r1").locator(".db-title-open").click();
    const names = relation(page).locator(".db-rel-open:not(.more)");
    await expect(names).toHaveCount(20);
    await expect(line(page, "r1").locator(".db-rel-open")).toHaveCount(20);
    expect((await line(page, "r1").boundingBox())!.height).toBeLessThan(40);
    // The first name is read whole, and one with no room for it shows while the keyboard is on it.
    const cell = line(page, "r1").locator(".db-rel-names");
    const seen = (n: number) =>
      cell.evaluate((el, n) => {
        const [box, at] = [el, el.querySelectorAll(".db-rel-open")[n]!].map((x) =>
          x.getBoundingClientRect(),
        );
        return at!.top >= box!.top - 1 && at!.bottom <= box!.bottom + 1 && at!.width > 60;
      }, n);
    expect([await seen(0), await seen(9)]).toEqual([true, false]);
    await cell.locator(".db-rel-open").nth(9).focus();
    expect(await seen(9)).toBe(true);
    await relation(page).locator(".db-rel-open").first().focus();
    expect([await seen(0), await seen(9)]).toEqual([true, false]);
    await page.screenshot({ path: `${SHOTS}/link-many.png` });
    await relation(page).getByRole("button", { name: "y 280 más" }).click();
    await expect(names).toHaveCount(300);
  });

  test("task 344 · with a server from before, «Relacionado» says how many are missing, with nothing to press", async ({
    page,
  }) => {
    await open(page, "r2", { books: 100, booksName: "r2" });
    await page.evaluate(() => {
      type Ask = (m: string, p: string, b?: unknown) => Promise<unknown>;
      const shell = (window as unknown as { boniDesktop: { request: Ask } }).boniDesktop;
      const real = shell.request;
      shell.request = (m, p, b) => real(m, p.replace(/\?show=.*/, ""), b);
    });
    await doc(page).locator(".row-related-toggle").click();
    await doc(page).locator(".row-related-more").click();
    await expect(doc(page).locator(".row-related-more")).toHaveCount(0);
    await expect(doc(page).locator(".row-related")).toContainText("y 51 más");
    await expect(doc(page).locator(".row-related-row")).toHaveCount(50);
  });

  test("task 344 · a long name is cut in the table and whole in its page; from a card it opens beside too", async ({
    page,
  }) => {
    const long =
      "Un título de los que no caben en una línea ni en dos de las del panel, con su subtítulo";
    await books(page);
    await put(page, "r2", { f_titulo: long });
    const cut = line(page, "r1").locator(".db-rel-open");
    await expect(cut).toHaveText(long);
    await put(page, "r1", { f_relacionado: ["r2", "r3"] });
    await expect(cut).toHaveText([`${long},`, "Pedro Páramo"]);
    await cut.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/link-cut.png` });
    await put(page, "r1", { f_relacionado: ["r2"] });
    await expect(cut).toHaveCount(1);
    expect((await line(page, "r1").boundingBox())!.height).toBeLessThan(40);
    await line(page, "r1").locator(".db-title-open").click();
    await entered(page);
    const link = relation(page).locator(".db-rel-open");
    await expect(link).toHaveText(long);
    expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/link-long.png` });
    await page.locator(".row-side").getByRole("button", { name: "Cerrar" }).click();
    await expect(doc(page)).toHaveCount(0);
    for (const layout of ["Lista", "Galería"]) {
      await setLayout(page, page.locator(".db").first(), layout);
      await line(page, "r1").locator(".db-rel-open").click();
      await expect(title(page)).toHaveValue(long);
      await expect(line(page, "r1")).toBeVisible();
      await page.screenshot({
        path: `${SHOTS}/link-${layout === "Lista" ? "list" : "gallery"}.png`,
      });
      await page.locator(".row-side").getByRole("button", { name: "Cerrar" }).click();
      await expect(doc(page)).toHaveCount(0);
    }
  });

  test("task 344 · «Relacionado» gives all of a group: more each time, still there when something changes and on coming back", async ({
    page,
  }) => {
    await open(page, "r2", { books: 900, booksName: "r2" });
    await doc(page).locator(".row-related-toggle").click();
    const rows = doc(page).locator(".row-related-row");
    const more = doc(page).locator(".row-related-more");
    await expect(rows).toHaveCount(50);
    await expect(more).toHaveText("Cargar más (851 más)");
    // The server does not answer: what there is stays, it says so, and the button is there to press again.
    await fault(page, { on: "GET api/data/rows/r2/related", status: 500, error: "internal" });
    await more.click();
    await expect(page.locator(".toast")).toHaveText("No se pudo cargar");
    await expect(rows).toHaveCount(50);
    await fault(page, null);
    await more.click();
    await expect(rows).toHaveCount(200);
    await more.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/related-more.png` });
    await put(page, "r3", { f_relacionado: ["r2"] });
    await expect(more).toHaveText("Cargar más (702 más)", { timeout: 12_000 });
    await expect(rows).toHaveCount(200);
    await more.click();
    await expect(rows).toHaveCount(800);
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(rows).toHaveCount(902);
    await expect(more).toHaveCount(0);
    // The last ones came and the button went: the keyboard goes on at the first of them.
    await expect(rows.nth(800)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(title(page)).not.toHaveValue("Ficciones");
    await line(page, "r2").locator(".db-title-open").click();
    await expect(rows).toHaveCount(902);
    expect(
      (await recorded(page)).requests.filter((r) => r.includes("rows/r2/related?show=")).length,
    ).toBeGreaterThan(3);
  });
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("task 344 · in the properties a tap on the name opens it and one on the pencil changes it, each a finger wide", async ({
    page,
  }) => {
    await openApp(page, "/?still", { changes: true, relatedMade: true, language: "en" });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.getByRole("button", { name: /Libros/ }).tap();
    await page.getByText("Rayuela", { exact: true }).first().click();
    await expect(title(page)).toHaveValue("Rayuela");
    await page.locator(".m-row-chips").getByRole("button", { name: "Properties" }).tap();
    const sheet = page.locator(".m-bottom-sheet");
    const at = sheet.locator('[data-prop="f_relacionado"]');
    const link = at.getByRole("button", { name: "Open Ficciones · Relacionado" });
    await expect(link).toBeVisible();
    await grown(sheet);
    await page.screenshot({ path: `${SHOTS}/link-phone.png` });
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await at.locator(".db-rel-cell > .db-cell > svg").tap();
    await expect(list(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list(page)).toHaveCount(0);
    // The pencil's side, a finger wide.
    const [cell, names] = [at.locator(".db-rel-cell"), at.locator(".db-rel-names")];
    const [whole, taken] = [(await cell.boundingBox())!, (await names.boundingBox())!];
    expect(whole.x + whole.width - (taken.x + taken.width)).toBeGreaterThanOrEqual(44);
    // One that does not open leaves the sheet as it was.
    await fault(page, { on: "GET api/data/rows/r2", status: 500, error: "internal" });
    await link.tap();
    await expect(page.locator(".toast, .m-toast").first()).toHaveText("Couldn't load it");
    await expect(sheet).toBeVisible();
    await fault(page, null);
    await link.tap();
    await expect(title(page)).toHaveValue("Ficciones");
    await expect(sheet).toHaveCount(0);
  });
});
