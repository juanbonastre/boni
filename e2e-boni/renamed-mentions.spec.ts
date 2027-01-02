/**
 * A mention `[[Título]]` of a record that was renamed (task 341, D-71), as he sees it: the note shows the name of now
 * and opens it, without a letter of the note written. Which record had a title is worked out by the server
 * (packages/store/src/formerTitles.test.ts, apps/server/src/related.test.ts «D-71 · …»).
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

const SHOTS = "e2e-boni/screenshots";
const BODY =
  "Ver [[Ficciones]] y **antes [[Ficciones]]**, también [[Ficciones|los cuentos]].\n\n| Libro | Estado |\n| --- | --- |\n| [[Ficciones]] | Leído |\n\nOtra línea.\n";
const doc = (page: Page) => page.locator(".row-doc");
const text = (page: Page) => doc(page).locator(".blk-input").first();
const mentions = (page: Page) => text(page).locator(".md-mention");
const bar = (page: Page) => page.locator(".fmt-bar");
const rename = (page: Page, id: string, title: string) =>
  elsewhere(page, "PUT", `api/data/rows/${id}`, { values: { f_titulo: title } });
const written = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1"));
const FOLLOWS = { timeout: 12_000 };
// It waits for the app to ask what changed, and bounds no time.
test.beforeEach(({ page }) => hurry(page));
const NOW = "Ficciones, edición anotada";

async function open(page: Page, opts: Options = {}) {
  await openApp(page, "/?still", { changes: true, rayuelaBody: BODY, ...opts });
  await openInTree(page, "Libros");
  await page.locator('.main .db [data-row="r1"] .db-title-open').click();
  await expect(doc(page)).toBeVisible();
  await entered(page);
}

test.describe("on the computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("D-71 · task 341 · renamed elsewhere with the note open, its mentions say the new name by themselves and open it; the note is not written", async ({
    page,
  }) => {
    await open(page);
    await expect(mentions(page)).toHaveText(["Ficciones", "Ficciones", "los cuentos"]);
    await rename(page, "r2", NOW);
    // Also in a table and in bold; an alias is the writer's own word, and stays.
    await expect(mentions(page)).toHaveText([NOW, NOW, "los cuentos"], FOLLOWS);
    await expect(mentions(page).nth(1)).toHaveCSS("font-weight", "650");
    await expect(doc(page).locator(".md-table .md-mention")).toHaveText(NOW);
    await expect(mentions(page).first()).toHaveAttribute("title", "En el texto: Ficciones");
    await page.screenshot({ path: `${SHOTS}/mention-renamed.png` });
    await mentions(page)
      .first()
      .click({ modifiers: ["Control"] });
    await expect(doc(page).locator(".doc-title")).toHaveValue(NOW);
    expect(await written(page)).toEqual([]);
  });

  test("D-71 · task 341 · with the caret in it, what is written shows, with the name of now beside it; what is typed around it keeps it as it was written", async ({
    page,
  }) => {
    await open(page);
    await rename(page, "r2", NOW);
    await expect(mentions(page).first()).toHaveText(NOW, FOLLOWS);
    await mentions(page).first().click();
    await expect(mentions(page).first()).toHaveText("Ficciones");
    await expect(bar(page).getByText(`Ahora: ${NOW}`)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/mention-renamed-caret.png` });
    // Home, and past it with the arrows: the caret goes through it as through any mention.
    await page.keyboard.press("Home");
    await expect(mentions(page).first()).toHaveText(NOW);
    await page.keyboard.type("Hoy: ");
    await expect(text(page)).toContainText(`Hoy: Ver `);
    await expect(mentions(page).first()).toHaveText(NOW);
    await expect.poll(async () => (await written(page)).length, FOLLOWS).toBeGreaterThan(0);
    const row = (await elsewhere(page, "GET", "api/data/rows/r1")).body.row;
    expect(row.body).toBe(`Hoy: ${BODY}`);
  });

  test("D-71 · task 341 · called again as it was, or with another of that title, the mention says what is written; which of the two is asked", async ({
    page,
  }) => {
    await open(page);
    await rename(page, "r2", NOW);
    await expect(mentions(page).first()).toHaveText(NOW, FOLLOWS);
    await rename(page, "r2", "Ficciones");
    await expect(mentions(page).first()).toHaveText("Ficciones", FOLLOWS);
    await rename(page, "r2", NOW);
    await expect(mentions(page).first()).toHaveText(NOW, FOLLOWS);
    await rename(page, "r3", "Ficciones");
    await expect(mentions(page).first()).toHaveText("Ficciones", FOLLOWS);
    await mentions(page)
      .first()
      .click({ modifiers: ["Control"] });
    const choices = bar(page).getByRole("list", { name: "2 con este título" }).getByRole("button");
    await expect(choices).toHaveCount(2);
    await expect(choices.nth(1)).toContainText(`${NOW} · Libros`);
    await expect(choices.nth(1)).toContainText("Se llamaba así");
    await page.screenshot({ path: `${SHOTS}/mention-renamed-two.png` });
    await choices.nth(1).click();
    await expect(doc(page).locator(".doc-title")).toHaveValue(NOW);
    expect(await written(page)).toEqual([]);
  });

  test("D-71 · task 341 · a server that fails leaves the mention as it is written; asked again when it answers, in the next note opened too", async ({
    page,
  }) => {
    await open(page);
    await fault(page, { on: "POST api/data/named", status: 500, error: "internal" });
    await rename(page, "r2", NOW);
    await expect
      .poll(
        async () =>
          (await recorded(page)).requests.filter((r) => r.startsWith("POST api/data/named")).length,
        FOLLOWS,
      )
      .toBeGreaterThan(1);
    await expect(mentions(page).first()).toHaveText("Ficciones");
    await expect(page.locator(".toast")).toHaveCount(0);
    await fault(page, null);
    await expect(mentions(page).first()).toHaveText(NOW, { timeout: 30_000 });
    // The next one, with what the last was answered still there.
    await elsewhere(page, "PUT", "api/data/rows/r3", { body: `Otra vez [[${NOW}]].\n` });
    await rename(page, "r2", "Cuentos");
    await fault(page, { on: "POST api/data/named", status: 500, error: "internal" });
    await page.locator('.main .db [data-row="r3"] .db-title-open').click();
    await expect(mentions(page)).toHaveText([NOW]);
    await page.waitForTimeout(1500);
    await fault(page, null);
    await expect(mentions(page)).toHaveText(["Cuentos"], { timeout: 30_000 });
  });

  test("D-71 · task 341 · what is chosen, copied, typed and undone over a name of now is the text as it was written", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await inFull(page);
    // Its line is one in any font: Home and End go to the ends of what is seen, and with a wider letter it was two.
    await page.addStyleTag({ content: ".row-doc .blk-input { white-space: pre }" });
    await rename(page, "r2", NOW);
    await expect(mentions(page).first()).toHaveText(NOW, FOLLOWS);
    await mentions(page).first().click();
    await expect(mentions(page).first()).toHaveText("Ficciones");
    await mentions(page).first().dblclick();
    expect("[[Ficciones]]").toContain(
      await page.evaluate(() => getSelection()?.toString() || "nothing chosen"),
    );
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Control+c");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(BODY.split("\n")[0]);
    await page.keyboard.press("Home");
    await page.keyboard.type("Hoy ");
    await expect(mentions(page).first()).toHaveText(NOW);
    await page.keyboard.press("Control+z");
    await expect(text(page)).not.toContainText("Hoy");
    await expect(mentions(page).first()).toHaveText(NOW);
    await expect(mentions(page).nth(1)).toHaveText(NOW);
  });

  test("D-71 · task 341 · with one in the trash that was called that too, the one left is offered and not opened, saying why", async ({
    page,
  }) => {
    await open(page);
    await rename(page, "r2", NOW);
    await rename(page, "r3", "Ficciones");
    await rename(page, "r3", "Otro libro");
    await elsewhere(page, "DELETE", "api/data/rows/r3");
    await mentions(page)
      .first()
      .click({ modifiers: ["Control"] });
    await expect(bar(page).getByText("Hay otro en la papelera que se llamó así")).toBeVisible();
    await expect(bar(page).getByText("Se llamaba así")).toBeVisible();
    await expect(doc(page).locator(".doc-title")).toHaveValue("Rayuela");
  });
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("D-71 · task 341 · the name of now shows in the note opened after the renaming, and a tap says both", async ({
    page,
  }) => {
    await openApp(page, "/?still", { changes: true, rayuelaBody: BODY, language: "en" });
    await rename(page, "r2", NOW);
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.getByRole("button", { name: /Libros/ }).tap();
    await page.getByText("Rayuela", { exact: true }).first().click();
    await expect(mentions(page)).toHaveText([NOW, NOW, "los cuentos"], FOLLOWS);
    await mentions(page).first().tap();
    await expect(bar(page).getByText(`Now: ${NOW}`)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/mention-renamed-phone.png` });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(wide).toBeLessThanOrEqual(0);
  });
});
