import { expect, type Page, test } from "@playwright/test";
import { type FakePage, openApp, recorded } from "./fixtures.ts";

/**
 * Ctrl+Z on a page wherever the focus was left: it takes back the page's last change and never the letters of its name
 * (problems 13 and 24: the browser's own undo did, with the focus on nothing), and the keys stay in the page after a
 * block's menu.
 */
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const values = (page: Page) =>
  lines(page).evaluateAll((els) => els.map((e) => e.textContent ?? ""));
const title = (page: Page) => page.locator(".doc-title");
const caretIn = (page: Page) => page.locator(".blk.caret .blk-input");
/** Whether the keys go to the page's blocks. */
const inPage = (page: Page) =>
  page.evaluate(() => Boolean(document.activeElement?.closest(".doc-blocks")));

/** The open page as the server has it: what every write to it left. */
async function saved(page: Page): Promise<{ title?: string; texts?: string[]; spec?: unknown }> {
  const bodies = await page.evaluate(
    () => (window as unknown as { __bodies?: string[] }).__bodies ?? [],
  );
  const all: { title?: string; spec?: { blocks: { text?: string; type: string }[] } } = {};
  for (const b of bodies) {
    const m = /^PUT api\/pages\/\S+ (.*)$/s.exec(b);
    if (m) Object.assign(all, JSON.parse(m[1] as string));
  }
  return { ...all, texts: all.spec?.blocks.map((b) => b.text ?? b.type) };
}

/** A new page named by typing its name, with these lines, one block each. */
async function pageWith(page: Page, texts: string[]) {
  await openApp(page, "/?still", { pages: [] });
  await page.locator(".welcome").getByRole("button", { name: "Nueva página" }).click();
  await page.keyboard.type("Bloques 27", { delay: 40 });
  for (const t of texts) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(t, { delay: 40 });
  }
  await expect.poll(() => values(page)).toEqual(texts);
}

/** A row of a block's handle menu. */
async function fromMenu(page: Page, block: ReturnType<Page["locator"]>, name: string) {
  await block.hover();
  await block.getByRole("button", { name: /^Mover o modificar/ }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("problem 13 · Ctrl+Z after «Duplicar» or «Borrar» from a block's menu undoes it, and the page's name stays whole", async ({
  page,
}) => {
  await pageWith(page, ["Uno", "Dos"]);
  const blk = (i: number) => page.locator(".doc-blocks .blk").nth(i);
  // Duplicated: the caret is in the copy; Ctrl+Z with no click takes it away, Ctrl+Shift+Z brings it back.
  await fromMenu(page, blk(0), "Duplicar");
  await expect.poll(() => values(page)).toEqual(["Uno", "Uno", "Dos"]);
  await expect(blk(1)).toHaveClass(/caret/);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  await expect(title(page)).toHaveValue("Bloques 27");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Uno", "Dos"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  // Deleted: the caret goes to the line before it; Ctrl+Z brings it back.
  await fromMenu(page, blk(1), "Borrar");
  await expect.poll(() => values(page)).toEqual(["Uno"]);
  await expect(caretIn(page)).toHaveText("Uno");
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  // The first one deleted, and then a letter typed: it goes on in the page.
  await fromMenu(page, blk(0), "Borrar");
  await expect(caretIn(page)).toHaveText("Dos");
  await page.keyboard.type("A", { delay: 40 });
  await expect.poll(() => values(page)).toEqual(["ADos"]);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  // Moved too.
  await fromMenu(page, blk(0), "Bajar");
  await expect.poll(() => values(page)).toEqual(["Dos", "Uno"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  await expect(title(page)).toHaveValue("Bloques 27");
  await expect
    .poll(() => saved(page))
    .toMatchObject({ title: "Bloques 27", texts: ["Uno", "Dos"] });
});

test("problem 13 · a chart duplicated or deleted from its menu, and the focus on nothing or on a button: Ctrl+Z is the page's; in the name it is the name's", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: [
      {
        id: "p1",
        title: "Bloques t",
        spec: {
          version: 1,
          blocks: [
            { id: "b1", type: "chart", chart: "spending-by-category" },
            { id: "b2", type: "chart", chart: "monthly-spending" },
          ],
        },
      },
    ],
  });
  const charts = page.locator(".doc-blocks .blk-chart");
  if (!(await charts.first().isVisible()))
    await page
      .locator(".sidebar")
      .getByRole("list", { name: "Páginas" })
      .getByRole("button", { name: "Bloques t", exact: true })
      .click();
  await expect(charts).toHaveCount(2);
  await title(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type("27", { delay: 40 });
  await fromMenu(page, charts.first(), "Duplicar");
  await expect(charts).toHaveCount(3);
  await expect(charts.nth(1)).toHaveClass(/selected/);
  await page.keyboard.press("Control+z");
  await expect(charts).toHaveCount(2);
  await fromMenu(page, charts.first(), "Borrar");
  await expect(charts).toHaveCount(1);
  await expect.poll(() => inPage(page)).toBe(true);
  // The focus on nothing: still the page's undo, and with nothing left to undo, nothing.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Control+z");
  await expect(charts).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(title(page)).toHaveValue("Bloques t27");
  // On a button of the page.
  await page.locator(".doc-add-icon").focus();
  await page.keyboard.press("Control+y");
  await expect(charts).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(charts).toHaveCount(2);
  await expect(title(page)).toHaveValue("Bloques t27");
  // In another field with nothing of its own to undo (the search): the name stays.
  await page.keyboard.press("Control+k");
  const find = page.locator(".find-box input");
  await expect(find).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(title(page)).toHaveValue("Bloques t27");
  await expect(find).toBeFocused();
  await page.keyboard.press("Escape");
  // With the caret in the name, its own undo.
  await title(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type("x", { delay: 40 });
  await expect(title(page)).toHaveValue("Bloques t27x");
  await page.keyboard.press("Control+z");
  await expect(title(page)).not.toHaveValue("Bloques t27x");
  await expect(title(page)).toHaveValue(/^Bloques t/);
  await expect(charts).toHaveCount(2);
});

test("problem 24 · the first line selected and deleted: the caret stays at the page's start, Ctrl+Z brings it back and the name stays whole, also opened again", async ({
  page,
}) => {
  await pageWith(page, ["Uno", "Dos", "Tres"]);
  await lines(page).first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Delete");
  await expect.poll(() => values(page)).toEqual(["Dos", "Tres"]);
  await expect(page.locator(".doc-blocks .doc-run")).toBeFocused();
  await expect(caretIn(page)).toHaveText("Dos");
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres"]);
  await expect(title(page)).toHaveValue("Bloques 27");
  await expect(page.locator(".doc-blocks .doc-run")).toBeFocused();
  // Every line deleted at once: the caret stays, and Ctrl+Z brings them back.
  await lines(page).first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Control+Shift+End");
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await values(page)).join("")).toBe("");
  await expect(page.locator(".doc-blocks .doc-run")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres"]);
  await expect(title(page)).toHaveValue("Bloques 27");
  await expect
    .poll(() => saved(page))
    .toMatchObject({ title: "Bloques 27", texts: ["Uno", "Dos", "Tres"] });
  // Loaded again from what the server has.
  const now = await saved(page);
  await openApp(page, "/?still", {
    pages: [{ id: "p1", title: now.title as string, spec: now.spec as FakePage["spec"] }],
  });
  const open = page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Bloques 27", exact: true });
  await open.click();
  await expect(title(page)).toHaveValue("Bloques 27");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres"]);
  // Deleted there, and a letter typed: it goes at the start of the page.
  await lines(page).first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Delete");
  await page.keyboard.type("A", { delay: 40 });
  await expect.poll(() => values(page)).toEqual(["ADos", "Tres"]);
});

test("problems 13 and 24 · a row's page: its title is safe from Ctrl+Z in its text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { rayuelaBody: "Uno\n\nDos\n" });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  await title(page).click();
  await page.keyboard.press("End");
  // Its own undo while the caret is in it.
  await page.keyboard.type("x", { delay: 40 });
  await page.keyboard.press("Control+z");
  await expect(title(page)).toHaveValue("Rayuela");
  await page.keyboard.type(" 27", { delay: 40 });
  await expect(title(page)).toHaveValue("Rayuela 27");
  const blk = page.locator(".doc-blocks .blk");
  await fromMenu(page, blk.first(), "Duplicar");
  await expect.poll(() => values(page)).toEqual(["Uno", "Uno", "Dos"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  await lines(page).first().click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Delete");
  await expect.poll(() => values(page)).toEqual(["Dos"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos"]);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Control+z");
  // Once it has been painted: looked at before, a title taken back passed as kept.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(title(page)).toHaveValue("Rayuela 27");
  const writes = (await recorded(page)).requests.filter((r) =>
    r.startsWith("PUT api/data/rows/r1"),
  );
  const titles = writes.filter((r) => r.includes("f_titulo"));
  expect(titles).toHaveLength(1);
  expect(titles[0]).toContain("Rayuela 27");
});
