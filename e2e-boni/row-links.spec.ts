/**
 * What links records, as he sees it (task 334): a row's relations and «Relacionado» follow what changes elsewhere while
 * it is open, and the list a relation picks from has every record, tells two of one title apart and lets go of one that
 * is in another collection now. With the app's real store and the real server: apps/boni-web/src/offline/links.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  entered,
  fault,
  hurry,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

const line = (page: Page, id: string) => page.locator(`.main .db [data-row="${id}"]`);
const doc = (page: Page) => page.locator(".row-doc");
const counts = (page: Page) => doc(page).locator(".row-related-counts");
/** What it says; pressed on its pencil's side, it opens the list. */
const relation = (page: Page) => doc(page).locator('[data-prop="f_relacionado"] .row-prop-value');
const change = (page: Page) => relation(page).locator(".db-cell > svg");
const list = (page: Page) => page.locator(".menu-list");
const choices = (page: Page) => list(page).getByRole("menuitemcheckbox");
const put = (page: Page, id: string, values: Record<string, unknown>) =>
  elsewhere(page, "PUT", `api/data/rows/${id}`, { values });
const related = async (page: Page, id: string) =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values.f_relacionado;
const FOLLOWS = { timeout: 12_000 };
// It waits for the app to ask what changed, and bounds no time.
test.beforeEach(({ page }) => hurry(page));

async function open(page: Page, id: string, opts: Options = {}) {
  await openApp(page, "/?still", { changes: true, relatedMade: true, ...opts });
  await openInTree(page, "Libros");
  await line(page, id).locator(".db-title-open").click();
  await expect(doc(page)).toBeVisible();
  await entered(page);
}
const PEOPLE = {
  type: {
    id: "t_persona",
    key: "persona",
    name: "Personas",
    titleField: "f_nombre",
    fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text" }],
  },
  rows: [{ id: "x1", values: { f_nombre: "Ana Ejemplo" } }],
};

test.describe("on the computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("A-63 · task 334 · beside its table and in full, a row says at once what points to it and the new name of what it points to", async ({
    page,
  }) => {
    await open(page, "r2");
    await expect(counts(page)).toHaveText("Libros 1");
    await put(page, "r3", { f_relacionado: ["r2"] });
    await expect(counts(page)).toHaveText("Libros 2", FOLLOWS);
    await inFull(page);
    await put(page, "r1", { f_relacionado: [] });
    await expect(counts(page)).toHaveText("Libros 1", FOLLOWS);
    // The other way round: what it points to is renamed, and another is added to it.
    await put(page, "r2", { f_relacionado: ["r1"] });
    await expect(relation(page)).toHaveText("Rayuela", FOLLOWS);
    await put(page, "r1", { f_titulo: "Rayuela anotada" });
    await expect(relation(page)).toHaveText("Rayuela anotada", FOLLOWS);
  });

  test("A-63 · task 334 · with no network what points to it stays on the screen, and what changed comes when it is back", async ({
    page,
  }) => {
    await open(page, "r2");
    await expect(counts(page)).toHaveText("Libros 1");
    await fault(page, { on: "GET api/data/rows/r2/related", status: 500, error: "internal" });
    await put(page, "r3", { f_relacionado: ["r2"] });
    await expect
      .poll(
        async () =>
          (await recorded(page)).requests.filter((r) => r.endsWith("api/data/rows/r2/related"))
            .length,
        FOLLOWS,
      )
      .toBeGreaterThan(1);
    await expect(counts(page)).toHaveText("Libros 1");
    await expect(page.locator(".toast")).toHaveCount(0);
    await fault(page, null);
    await expect(counts(page)).toHaveText("Libros 2", { timeout: 25_000 });
  });

  test("task 334 · two of one title are told apart in a relation's list, and Enter picks neither for him", async ({
    page,
  }) => {
    await open(page, "r1");
    await put(page, "r3", { f_titulo: "Ficciones", f_estado: "o_leido" });
    await change(page).click();
    await page.keyboard.type("ficciones", { delay: 30 });
    await expect(choices(page)).toHaveCount(2);
    const said = await choices(page).locator(".menu-sub").allTextContents();
    expect(new Set(said).size).toBe(2);
    // Nor with only the first letters of it.
    for (const typed of ["Ficciones", "ficci"]) {
      await list(page).getByRole("textbox").fill(typed);
      await page.keyboard.press("Enter");
      expect(await related(page, "r1")).toEqual(["r2"]);
      await expect(choices(page)).toHaveCount(2);
    }
    await list(page).getByRole("menuitemcheckbox", { checked: false }).click();
    await expect.poll(() => related(page, "r1")).toEqual(["r2", "r3"]);
    // Esc closes the list and leaves the row where it was.
    await page.keyboard.press("Escape");
    await expect(list(page)).toHaveCount(0);
    await expect(relation(page)).toHaveText("Ficciones, Ficciones");
    await page.keyboard.press("Control+z");
    await expect.poll(() => related(page, "r1")).toEqual(["r2"]);
    await expect(relation(page)).toHaveText("Ficciones");
  });

  test("task 334 · one that is in another collection now is listed as such and can be taken off; Undo cannot name it again, and says so", async ({
    page,
  }) => {
    await open(page, "r1", { collections: [PEOPLE], rayuelaNames: ["x1", "r2"] });
    await expect(relation(page)).toHaveText("Ana Ejemplo, Ficciones");
    await change(page).click();
    const moved = choices(page).filter({ hasText: "Ana Ejemplo (ahora en Personas)" });
    await expect(moved).toHaveAttribute("aria-checked", "true");
    await moved.click();
    await expect.poll(() => related(page, "r1")).toEqual(["r2"]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    // As one in the trash: no write names anew what the relation does not take. Nothing shows as put back.
    await expect(page.locator(".toast")).toBeVisible();
    expect(await related(page, "r1")).toEqual(["r2"]);
    await expect(relation(page)).toHaveText("Ficciones");
  });

  test("task 334 · a relation's list has the records past the first two thousand", async ({
    page,
  }) => {
    await open(page, "r1", { books: 2200 });
    await change(page).click();
    await list(page).getByRole("textbox").fill("ejemplo 2199");
    await expect(choices(page)).toHaveText(["Libro de ejemplo 2199"]);
    await page.keyboard.press("Enter");
    await expect.poll(() => related(page, "r1")).toEqual(["r2", "b2199"]);
  });
});

test.describe("a server that fails", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("task 334 · with the rest of a relation's list not coming, what came is there, it says how much, and Enter waits", async ({
    page,
  }) => {
    await open(page, "r1", { books: 2200, collections: [PEOPLE], rayuelaNames: ["x1", "r2"] });
    await page.evaluate(() => {
      (window as unknown as { __parts?: string }).__parts = "cut";
    });
    await change(page).click();
    await expect(list(page).getByRole("status")).toHaveText("Solo se ha mirado en 2000 de 2203");
    await expect(
      choices(page).filter({ hasText: "Ana Ejemplo (ahora en Personas)" }),
    ).toBeVisible();
    await list(page).getByRole("textbox").fill("ejemplo 42");
    await page.keyboard.press("Enter");
    expect(await related(page, "r1")).toEqual(["x1", "r2"]);
    await choices(page)
      .filter({ hasText: /ejemplo 42$/ })
      .click();
    await expect.poll(() => related(page, "r1")).toEqual(["x1", "r2", "b42"]);
  });

  test("A-63 · task 334 · what points to a row fails as it opens: it is asked again, and the row follows what changes", async ({
    page,
  }) => {
    await openApp(page, "/?still", { changes: true, relatedMade: true });
    await openInTree(page, "Libros");
    await fault(page, { on: "GET api/data/rows/r2/related", status: 500, error: "internal" });
    await line(page, "r2").locator(".db-title-open").click();
    await expect(doc(page)).toBeVisible();
    await expect(counts(page)).toHaveCount(0);
    await fault(page, null);
    await expect(counts(page)).toHaveText("Libros 1", { timeout: 20_000 });
  });
});

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("task 334 · what tells two of one title apart, and the one moved, fit in the sheet", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      changes: true,
      collections: [PEOPLE],
      rayuelaNames: ["x1", "r2"],
    });
    await put(page, "r3", { f_titulo: "Ficciones" });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.getByRole("button", { name: /Libros/ }).tap();
    await page.getByText("Rayuela", { exact: true }).first().click();
    // Its chip opens its list at once (task 354).
    await page.locator(".m-row-chips .m-chip").filter({ hasText: "Ficciones" }).click();
    await expect(choices(page).filter({ hasText: "Ana Ejemplo (now in Personas)" })).toBeVisible();
    const twins = choices(page).filter({ hasText: "Ficciones" });
    await expect(twins).toHaveCount(2);
    // Both measured at once: the sheet may still be coming up.
    for (const one of await twins.all()) {
      const [under, height] = await one.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const sub = el.querySelector(".menu-sub")!.getBoundingClientRect();
        return [box.bottom - sub.bottom, box.height];
      });
      expect(under).toBeGreaterThanOrEqual(0);
      expect(height).toBeGreaterThan(47.5);
    }
  });
});
