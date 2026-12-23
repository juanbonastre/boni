import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/** A page's images and files, and the page too large to be saved (task 223; the test campaign's numbers). */
type Blk = Record<string, unknown>;
const TEXT = (id: string, text: string): Blk => ({ id, type: "text", text });
const IMAGE: Blk = { id: "im", type: "file", file: "i1", name: "foto-01.png" };
const PAGE = (blocks: Blk[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const image = (page: Page) => page.locator(".doc-file-image img").first();
const toast = (page: Page) => page.locator(".toast");
const saved = async (page: Page): Promise<Blk[]> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks;
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));

async function openNotes(page: Page, list: Blk[], more: Options = {}, name = "Notas") {
  await openApp(page, "/?still", { ...PAGE(list), ...more });
  await openInTree(page, name);
  await expect(page.locator(".doc-blocks .blk").first()).toBeVisible();
}
/** Files pasted where the caret is, each with a letter in it (an empty one, with none). */
const paste = (page: Page, files: { name: string; empty?: boolean }[]) =>
  page.evaluate((files) => {
    const data = new DataTransfer();
    for (const f of files) data.items.add(new File(f.empty ? [] : ["x"], f.name));
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, files);

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("problem 334 · files with a dot before, a slash or a very long name are kept under one the server takes; one that is not kept says which and why", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Acta")]);
    await lines(page).first().click();
    await page.keyboard.press("End");
    const long = `${"n".repeat(201)}.txt`;
    await paste(page, [
      { name: ".oculto.txt" },
      { name: long },
      { name: "vacio.txt", empty: true },
    ]);
    await expect.poll(async () => (await sent(page, "POST api/data/files")).length).toBe(2);
    await expect
      .poll(async () => JSON.stringify(await saved(page)))
      .toMatch(/"oculto\.txt".*"n{176}\.txt"/);
    await expect(toast(page)).toContainText("vacio.txt");
    await expect(toast(page)).toContainText("está vacío");
    // The server refusing them: each one named as it was dropped, with its reason, and offered again.
    await fault(page, { on: "POST api/data/files", status: 500 });
    await paste(page, [{ name: ".uno.txt" }, { name: ".dos.txt" }]);
    await expect(toast(page)).toContainText("«.uno.txt» (algo falló al guardarlo)");
    await expect(toast(page)).toContainText("«.dos.txt» (algo falló al guardarlo)");
    // With no connection, they are offered again and go under the same names.
    await fault(page, { on: "POST api/data/files" });
    await paste(page, [{ name: ".tres.txt" }]);
    await expect(toast(page)).toContainText("«.tres.txt» (no hay conexión)");
    await fault(page, null);
    await toast(page).getByRole("button", { name: "Reintentar" }).click();
    await expect.poll(async () => JSON.stringify(await saved(page))).toContain('"tres.txt"');
  });

  test("problem 344 · a large image closed with Esc gives the keyboard back to the image, and to the text when it was there", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Acta"), IMAGE], { images: { count: 2 } });
    const viewer = page.locator(".image-viewer");
    await expect(image(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await image(page).click();
    await expect(viewer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(image(page)).toBeFocused();
    // Writing before, it goes on being written.
    await lines(page).first().click();
    await expect(image(page)).not.toHaveAttribute("tabindex");
    await image(page).click();
    await expect(viewer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".doc-blocks .ProseMirror")).toBeFocused();
  });

  test("problem 386 · Esc closes an image's right-button menu and nothing else", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Acta"), IMAGE], { images: { count: 2 } });
    await lines(page).first().click();
    await image(page).click({ button: "right" });
    const menu = page.locator(".pop-box");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(page.locator(".blk.selected")).toHaveCount(0);
    await expect(page.locator(".topbar")).toContainText("Notas");
  });

  test("problem 545 · a page the server finds too large says so on the page, is not sent again until it changes, and nothing typed is lost", async ({
    page,
  }) => {
    await page.clock.install();
    await openNotes(page, [TEXT("b1", "Acta")]);
    await fault(page, { on: "PUT api/pages/p1", status: 413, error: "too-large" });
    await lines(page).first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" enorme");
    await page.clock.runFor(2_000);
    await expect(toast(page)).toHaveText(/Sin guardar: la página pasa de 8 MB/);
    await expect(toast(page).getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    await expect(page.locator(".doc-unsaved")).toHaveText(/la página pasa de 8 MB/);
    const before = (await sent(page, "PUT api/pages/p1")).length;
    expect(before).toBe(1);
    await page.clock.runFor(5 * 60_000);
    expect(await sent(page, "PUT api/pages/p1")).toHaveLength(before);
    await expect(lines(page).first()).toHaveText("Acta enorme");
    // Smaller, it goes, and it is said no more.
    await fault(page, null);
    await lines(page).first().click();
    await page.keyboard.press("End");
    await page.keyboard.type("!");
    await page.clock.runFor(2_000);
    await expect.poll(async () => (await saved(page))[0]?.text).toBe("Acta enorme!");
    await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  });
});

test("in English on a phone · a page the server finds too large says so", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { ...PAGE([TEXT("b1", "Acta")]), language: "en" });
  await page.getByRole("button", { name: "Notas", exact: true }).first().click();
  await fault(page, { on: "PUT api/pages/p1", status: 413, error: "too-large" });
  await lines(page).first().click();
  await page.keyboard.type("x");
  await expect(page.locator(".doc-unsaved")).toHaveText(/Not saved: the page is over 8 MB/);
});
