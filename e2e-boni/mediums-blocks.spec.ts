import { expect, type Locator, type Page, test } from "@playwright/test";
import { elsewhere, openApp, openInTree, recorded } from "./fixtures.ts";
import { MOV } from "./money-records.ts";

/**
 * A page's blocks as they are pasted, dragged, selected and changed in their panel, and what is written in them read as
 * it was meant (task 220; the numbers are the test campaign's problems).
 */
const TEXT = (id: string, text: string, more: object = {}) => ({ id, type: "text", text, ...more });
const NUMBER = (id: string, title: string, at?: object) => ({
  id,
  type: "number",
  title,
  collection: MOV,
  measure: "count",
  period: "all",
  bg: true,
  ...(at ? { at } : {}),
});
async function openPage(page: Page, blocks: Record<string, unknown>[], language?: "en") {
  await openApp(page, "/?still", {
    money: true,
    pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }],
    ...(language ? { language } : {}),
  });
  await expect(page.locator(".doc-blocks .blk").first()).toBeVisible();
}
const blk = (page: Page, id: string) => page.locator(`.doc-blocks [data-block="${id}"]`);
const input = (page: Page, id: string) => blk(page, id).locator(".blk-input");
/** What each block says, from the top of the screen to its bottom. */
const topDown = (page: Page) =>
  page.locator(".doc-blocks .blk").evaluateAll((els) =>
    els
      .map((e) => ({
        y: e.getBoundingClientRect().top,
        says: (e.querySelector(".blk-input, .kpi-label, .data-blk-name")?.textContent ?? "").trim(),
      }))
      .sort((a, b) => a.y - b.y)
      .map((b) => b.says),
  );
type Saved = { id: string; type: string; text?: string; indent?: number };
const saved = async (page: Page): Promise<Saved[]> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks;
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return b;
};

test("problem 107 · a line and a «Cifra» pasted at the end are there in order, twice, and Undo takes each paste", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openPage(page, [
    TEXT("a", "Resumen"),
    NUMBER("k1", "Cuántos", { row: "r1", col: 0, w: 3 }),
    TEXT("z", "Fin"),
  ]);
  await expect(blk(page, "k1").locator(".kpi-value")).toBeVisible();
  await input(page, "a").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+c");
  const original = ["Resumen", "Cuántos", "Fin"];
  const paste = async () => {
    await page.getByRole("button", { name: "Escribir al final de la página" }).click();
    await page.keyboard.press("Control+v");
  };
  await paste();
  await expect.poll(() => topDown(page)).toEqual([...original, "Resumen", "Cuántos", ""]);
  await paste();
  const twice = [...original, "Resumen", "Cuántos", "Resumen", "Cuántos", ""];
  await expect.poll(() => topDown(page)).toEqual(twice);
  // As it was saved, too: the page opened again shows the same.
  await expect.poll(async () => (await saved(page)).length).toBe(twice.length);
  const kept = await saved(page);
  await page.keyboard.press("Control+z");
  await expect.poll(() => topDown(page)).toEqual([...original, "Resumen", "Cuántos", ""]);
  await openPage(page, kept);
  await expect.poll(() => topDown(page)).toEqual(twice);
  // Duplicated with the keys, the two copies go together after them.
  await input(page, "a").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+d");
  await expect
    .poll(async () => (await topDown(page)).slice(0, 4))
    .toEqual(["Resumen", "Cuántos", "Resumen", "Cuántos"]);
});

/** Drags a block by its handle over a place of another (`y`: of its height), without letting go. */
async function drag(page: Page, id: string, over: Locator, y: number) {
  await blk(page, id).hover();
  const h = await box(blk(page, id).locator(".blk-handle"));
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  const to = await box(over);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * y, { steps: 6 });
  await page.mouse.move(to.x + to.width / 2 + 2, to.y + to.height * y);
}

test("problem 159 · a block dragged into a «Desplegable» or a nested list falls inside, where its line shows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPage(page, [
    { id: "t", type: "toggle", text: "Desplegable", open: true },
    TEXT("in", "Dentro", { indent: 1 }),
    { id: "q", type: "quote", text: "Cita" },
    { id: "l", type: "bullet", text: "Lista" },
    { id: "l1", type: "bullet", text: "Punto", indent: 1 },
    TEXT("z", "Final"),
  ]);
  await drag(page, "q", blk(page, "in"), 0.25);
  await expect(blk(page, "in")).toHaveClass(/drop-above/);
  await page.mouse.up();
  await expect
    .poll(() => topDown(page))
    .toEqual(["Desplegable", "Cita", "Dentro", "Lista", "Punto", "Final"]);
  await expect.poll(async () => (await saved(page)).find((b) => b.id === "q")?.indent).toBe(1);
  await blk(page, "t").getByRole("button", { name: "Plegar" }).click();
  await expect.poll(() => topDown(page)).toEqual(["Desplegable", "Lista", "Punto", "Final"]);
  await blk(page, "t").getByRole("button", { name: "Desplegar" }).click();

  // After a list's last nested item: one more of them.
  await drag(page, "z", blk(page, "l1"), 0.8);
  await expect(blk(page, "l1")).toHaveClass(/drop-below/);
  await page.mouse.up();
  await expect(blk(page, "z")).toHaveCSS("margin-left", "26px");
  await page.keyboard.press("Control+z");
  await expect(blk(page, "z")).toHaveCSS("margin-left", "0px");

  // Below the item itself: after what it holds, and the line is there, as far out as the item.
  await drag(page, "z", blk(page, "t"), 0.8);
  await expect(blk(page, "in")).toHaveClass(/drop-below/);
  const line = await blk(page, "in").evaluate((e) => {
    const s = getComputedStyle(e, "::after");
    return [s.left, s.width];
  });
  expect(line).toEqual(["-26px", "26px"]);
  await page.mouse.up();
  await expect
    .poll(() => topDown(page))
    .toEqual(["Desplegable", "Cita", "Dentro", "Final", "Lista", "Punto"]);
  await expect(blk(page, "z")).toHaveCSS("margin-left", "0px");
});

test("problem 156 · a backslash keeps a multiplication's asterisks and a bracket as they are, and is not shown away from the caret", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPage(page, [TEXT("a", "")]);
  await input(page, "a").click();
  const typed = "Cuenta 5\\*3 y 2\\*4 = 23, \\[a](b) y *cursiva*";
  await page.keyboard.type(typed);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Otra");
  const shown = () =>
    input(page, "a").evaluate((e) =>
      [...e.childNodes]
        .filter((n) => !(n instanceof Element && getComputedStyle(n).fontSize === "0px"))
        .map((n) => n.textContent)
        .join(""),
    );
  await expect.poll(shown).toBe("Cuenta 5*3 y 2*4 = 23, [a](b) y cursiva");
  await expect(input(page, "a").locator(".md-em")).toHaveText("cursiva");
  await expect(input(page, "a").locator(".md-link")).toHaveCount(0);
  await expect.poll(async () => (await saved(page))[0]?.text).toBe(typed);
  // With the caret beside it, the backslash shows, dimmed, to be taken off.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(shown).toBe("Cuenta 5\\*3 y 2*4 = 23, [a](b) y cursiva");
});

const HEAD = Array.from({ length: 18 }, (_, i) => `Columna ${i + 1}`);
const WIDE = [
  `| ${HEAD.join(" | ")} |`,
  `|${HEAD.map(() => "---").join("|")}|`,
  ...[1, 2, 3].map(
    (r) => `| ${HEAD.map((_, i) => (i ? `valor ${r}-${i + 1}` : `**fila ${r}**`)).join(" | ")} |`,
  ),
].join("\n");
const NOTE = `Antes de la tabla\n\n${WIDE}\n\nDespués de la tabla\n`;
async function openNote(page: Page) {
  await openApp(page, "/?still", { rayuelaBody: NOTE });
  await openInTree(page, "Libros");
  await page.locator(".db-table tbody tr").first().locator(".db-title-open").click();
  await expect(page.locator(".doc-blocks .md-table")).toBeVisible();
}
const noteBody = async (page: Page) =>
  (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body as string;

test("problem 272 · a note's Markdown table is painted as a table that scrolls sideways, and written in as its text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openNote(page);
  const table = page.locator(".doc-blocks .md-table");
  await expect(table.locator("th")).toHaveCount(18);
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.locator("td").first().locator(".md-strong")).toHaveText("fila 1");
  await expect(page.locator(".doc-blocks .blk").nth(1).locator(".blk-input")).toBeHidden();
  const scroll = table.locator(".md-table-scroll");
  const [inside, outside] = await scroll.evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(inside).toBeGreaterThan(outside as number);
  // Each of its lines is one line of the screen.
  expect((await box(table.locator("tbody tr").first())).height).toBeLessThan(40);

  // The arrows go into it from the line above: its text shows, and painted again once they leave.
  const text = page.locator(".doc-blocks .blk").nth(1).locator(".blk-input");
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("ArrowDown");
  await expect(text).toBeVisible();
  await expect(table).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(table).toBeVisible();
  // Looked at, clicked and left: not written.
  expect((await recorded(page)).requests.filter((r) => /^PUT .*rows\/r1/.test(r))).toEqual([]);
  expect(await noteBody(page)).toBe(NOTE);

  // A click in a cell writes at its end; only that changes in the note.
  await table.locator("tbody tr").nth(1).locator("td").nth(1).click();
  await expect(text).toBeVisible();
  await page.keyboard.type(" y más");
  await page.locator(".doc-blocks .blk-input").last().click();
  await expect(table.locator("tbody tr").nth(1).locator("td").nth(1)).toHaveText("valor 2-2 y más");
  await expect.poll(() => noteBody(page)).toBe(NOTE.replace("valor 2-2", "valor 2-2 y más"));
  // From below too, and Undo.
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(text).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect.poll(() => noteBody(page)).toBe(NOTE);
  // The text left, it is a table again.
  await page.locator(".doc-title").click();
  await expect(table).toBeVisible();
});

test("problem 272 · what is pressed under a table being written in does not move until the pointer lifts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPage(page, [TEXT("t", WIDE), TEXT("z", "Fin")]);
  const table = page.locator(".doc-blocks .md-table");
  await table.locator("td").nth(1).click();
  await expect(input(page, "t")).toBeVisible();
  await blk(page, "z").hover();
  const handle = blk(page, "z").getByRole("button", { name: /^Mover o modificar/ });
  const before = await box(handle);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  // The caret has left the text, and the screen has been drawn since.
  await expect(page.locator(".doc-run").first()).not.toBeFocused();
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect((await box(handle)).y).toBe(before.y);
  await page.mouse.up();
  await expect(page.getByRole("menuitem", { name: "Duplicar" })).toBeVisible();
  await expect(table).toBeVisible();
});

test("problem 272 · a table pasted in a page is one, tinted when a selection takes it whole; a mention in a cell opens with Ctrl+click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPage(page, [TEXT("a", "Antes"), TEXT("z", "")]);
  await input(page, "z").click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData(
      "text/plain",
      "| Libro | Nota |\n|---|---|\n| a \\| b | `[[x` \\| [[Rayuela]] y [[Nadie]] |\nfuera\n\nDespués",
    );
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  const table = page.locator(".doc-blocks .md-table");
  await expect(table.locator("tbody td")).toHaveText([
    "a | b",
    "[[x | Rayuela y Nadie",
    "fuera",
    "",
  ]);
  // From the line before to the one after, by the keys: the table is taken with them.
  await input(page, "a").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(table).toHaveCount(0);
  await page.keyboard.press("Shift+Control+End");
  await expect(table).toHaveClass(/taken/);
  await page.keyboard.press("ArrowRight");
  await table
    .locator(".md-mention")
    .first()
    .click({ modifiers: ["Control"] });
  await expect(page.locator(".row-view, .row-page, .doc-title").first()).toHaveValue("Rayuela");
});

test("problem 266 · a «Cifra» reached with the arrows is tinted and outlined, and Intro opens its panel; Esc comes back to it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPage(page, [
    TEXT("a", "Resumen"),
    NUMBER("k1", "Cuántos", { row: "r1", col: 0, w: 3 }),
    TEXT("z", "Fin"),
  ]);
  const card = blk(page, "k1");
  await expect(card.locator(".kpi-value")).toBeVisible();
  await input(page, "a").click();
  await page.keyboard.press("ArrowDown");
  await expect(card).toHaveClass(/ selected/);
  const over = await card.evaluate((e) => {
    const s = getComputedStyle(e, "::after");
    return [s.backgroundColor, s.zIndex, getComputedStyle(e).outlineWidth];
  });
  expect(over).toEqual([expect.stringMatching(/^rgba\(.*0\.\d+\)$/), "1", "2px"]);
  await page.keyboard.press("Enter");
  const panel = page.locator(".side-panel");
  await expect(panel.getByLabel("Nombre")).toBeFocused();
  // Then where its data comes from (AU-135), a collection or an automation, and which: there once the server has said
  // that it knows of it.
  const from = panel.getByRole("button", { name: "Una colección" });
  await expect(from).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(from).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(panel.getByLabel("Colección")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(card).toHaveClass(/ selected/);
  // The keys go on in the page: the next block, and its text.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("al");
  await expect(input(page, "z")).toHaveText("Final");
});

for (const language of ["es", "en"] as const)
  test(`problem 141 · a block put in with «/» opens its panel with the focus in its first field; closed, it is back on the block (${language})`, async ({
    page,
  }) => {
    const l =
      language === "es"
        ? { find: "/cifra", panel: "Cifra", name: "Nombre", close: "Cerrar", remove: /^Quitar/ }
        : {
            find: "/numbers and",
            panel: "Number",
            name: "Name",
            close: "Close",
            remove: /^Remove/,
          };
    await page.setViewportSize({ width: 1280, height: 900 });
    await openPage(page, [TEXT("a", "")], language === "en" ? "en" : undefined);
    await input(page, "a").click();
    await page.keyboard.type(l.find);
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary", { name: l.panel });
    const name = panel.getByLabel(l.name, { exact: true });
    await expect(name).toBeFocused();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Total");
    await expect(blk(page, "a").locator(".data-blk-name")).toHaveText("Total");
    // The button before it closes it, and the block has the keys: what is typed goes in a line after it.
    await page.keyboard.press("Shift+Tab");
    await expect(panel.getByRole("button", { name: l.close })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(blk(page, "a")).toHaveClass(/ selected/);
    await page.keyboard.type("Sigue");
    await expect.poll(async () => (await topDown(page)).slice(0, 2)).toEqual(["Total", "Sigue"]);

    // «Modificar…» from its menu, and the block taken away in the panel: the page has the keys, and Undo its block.
    await blk(page, "a").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^(Modificar…|Modify…|Change…)$/ }).click();
    await expect(name).toBeFocused();
    await panel.getByRole("button", { name: l.remove }).press("Enter");
    await expect(blk(page, "a")).toHaveCount(0);
    await expect(page.locator(".doc-blocks")).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect(blk(page, "a")).toBeVisible();
  });

test("problem 141 · a block put in at the end of a long page stays in sight as its panel opens and the charts over it grow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The first page's charts: narrower beside the panel, each is taller.
  await openApp(page, "/?still");
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/cifra");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("complementary", { name: "Cifra" }).getByLabel("Nombre"),
  ).toBeFocused();
  const put = page.locator(".blk-number").last();
  await expect(put).toBeInViewport({ ratio: 1 });
  // Once everything has its size too.
  await page.waitForTimeout(700);
  await expect(put).toBeInViewport({ ratio: 1 });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("problem 272 · a wide table scrolls inside the screen, and a tap on a cell writes there", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      pages: [
        {
          id: "p1",
          title: "Notas",
          spec: { version: 1, blocks: [TEXT("a", "Antes"), TEXT("t", WIDE)] },
        },
      ],
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByRole("button", { name: "Notas" }).first().tap();
    const table = page.locator(".doc-blocks .md-table");
    await expect(table).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      412,
    );
    await table.locator("td").nth(1).tap();
    await expect(input(page, "t")).toBeVisible();
    await page.keyboard.type("!");
    await expect.poll(async () => (await saved(page))[1]?.text).toContain("| valor 1-2! |");
  });

  test("problem 141 · a block's panel takes the focus without opening the keyboard, and gives it back", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      money: true,
      pages: [
        { id: "p1", title: "Notas", spec: { version: 1, blocks: [NUMBER("k1", "Cuántos")] } },
      ],
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByRole("button", { name: "Notas" }).first().tap();
    await blk(page, "k1").dispatchEvent("contextmenu", { clientX: 100, clientY: 200 });
    await page.getByRole("menuitem", { name: "Modificar…" }).tap();
    const sheet = page.locator(".m-sheet");
    await expect(sheet).toBeFocused();
    await sheet.getByRole("button", { name: "Cerrar" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator(".doc-blocks")).toBeFocused();
  });
});
