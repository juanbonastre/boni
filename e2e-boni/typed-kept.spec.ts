import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  elsewhere,
  emit,
  type FakePage,
  inBrowser,
  inFull,
  type Options,
  openApp,
  recorded,
} from "./fixtures.ts";

/**
 * What is typed in a cell, a property or a title when its editor goes without being left (task 211): the phone's Back
 * and sheets, a cell taken off the screen with something that does not read, one that opens with what waits in the
 * notice; and what the page's undo and caret do beside a table.
 */
const inTree = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true });
const line = (page: Page, title: string) =>
  page
    .locator(".db-table tbody tr")
    .filter({ has: page.locator("td.is-title", { hasText: title }) });
/** The cell of a row under a column. */
async function cellOf(page: Page, title: string, column: string) {
  const heads = await page.locator(".db-table thead th").allInnerTexts();
  const i = heads.findIndex((h) => h.trim() === column);
  expect(i, `${column} in ${heads.join("|")}`).toBeGreaterThan(-1);
  return line(page, title).locator("td").nth(i);
}
const editor = (page: Page) => page.locator(".db-input");
const notice = (page: Page) => page.getByTestId("stale-notice");
const toast = (page: Page) => page.locator(".toast");
const rowTitle = (page: Page) => page.locator(".row-doc .doc-title");
const book = async (page: Page) =>
  (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.values as Record<string, unknown>;
const texts = (page: Page) =>
  page
    .locator(".doc-blocks .blk-input")
    .evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\u00a0/g, " ")));

/** «Libros» with more columns, and values of theirs in «Rayuela», there before the app reads its collections. */
async function books(
  page: Page,
  columns: [name: string, type: string][] = [],
  values: Record<string, unknown> = {},
  opts: Options = {},
) {
  await page.setViewportSize({ width: 1700, height: 900 });
  await openApp(page, "/?still", opts);
  for (const [name, type] of columns)
    await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name, type });
  if (Object.keys(values).length) await elsewhere(page, "PUT", "api/data/rows/r1", { values });
  if (columns.length) await emit(page, { type: "refresh" });
  await inTree(page, "Libros").click();
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  for (const [name] of columns)
    await expect(page.locator(".db-table th", { hasText: name })).toBeVisible();
}

test("task 211 · a cell and a title that open with what waits in the notice are not written over by leaving them, nor by «Descartar»; Enter writes it", async ({
  page,
}) => {
  await books(page);
  const pages = await cellOf(page, "Rayuela", "Páginas");
  const conflict = async () => {
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 700 } });
    await pages.locator(".db-cell").click();
    await editor(page).fill("612");
    await editor(page).press("Enter");
    await expect(notice(page)).toContainText("Páginas: 612");
    await pages.locator(".db-cell").click();
    await expect(editor(page)).toHaveValue("612");
    await expect(editor(page)).toBeFocused();
  };
  await conflict();
  await page.keyboard.press("Tab");
  await expect(editor(page)).toHaveCount(0);
  await expect(pages).toHaveText("700");
  await pages.locator(".db-cell").click();
  await notice(page).getByRole("button", { name: "Descartar" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(pages).toHaveText("700");
  expect((await book(page)).f_paginas).toBe(700);
  await pages.locator(".db-cell").click();
  await editor(page).fill("500");
  await editor(page).press("Enter");
  await expect.poll(async () => (await book(page)).f_paginas).toBe(500);
  await conflict();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await book(page)).f_paginas).toBe(612);
  await expect(notice(page)).toHaveCount(0);

  // The title, renamed in the table and written in the row's page.
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
  await line(page, "Rayuela").locator(".db-title-open").dblclick();
  await editor(page).fill("Rayuela B");
  await editor(page).press("Enter");
  await expect(notice(page)).toContainText("Título: Rayuela B");
  await line(page, "Rayuela A").locator(".db-title-open").dblclick();
  await expect(editor(page)).toHaveValue("Rayuela B");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(line(page, "Rayuela A")).toHaveCount(1);
  await line(page, "Rayuela A").locator(".db-title-open").click();
  await expect(rowTitle(page)).toHaveValue("Rayuela A");
  await rowTitle(page).click();
  await expect(rowTitle(page)).toHaveValue("Rayuela B");
  await page.keyboard.press("Tab");
  await expect(rowTitle(page)).toHaveValue("Rayuela A");
  expect((await book(page)).f_titulo).toBe("Rayuela A");
  await rowTitle(page).click();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await book(page)).f_titulo).toBe("Rayuela B");
  await expect(notice(page)).toHaveCount(0);
});

test("task 211 · a link and a title that do not read, left by opening another place: said in a toast, and still there when they are opened again", async ({
  page,
}) => {
  await books(page, [["Web", "url"]]);
  let web = await cellOf(page, "Rayuela", "Web");
  await web.locator(".db-cell").click();
  await editor(page).fill("ejemplo punto com");
  await inTree(page, "Gastos").click();
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await expect(toast(page)).toContainText("Enlace no válido");
  await inTree(page, "Libros").click();
  web = await cellOf(page, "Rayuela", "Web");
  await web.locator(".db-cell").click();
  await expect(editor(page)).toHaveValue("ejemplo punto com");
  await expect(web.getByRole("alert")).toHaveText("Enlace no válido: escribe «ejemplo.com»");
  await editor(page).press("Escape");
  await web.locator(".db-cell").click();
  await expect(editor(page)).toHaveValue("");
  await expect(web.getByRole("alert")).toHaveCount(0);
  await editor(page).press("Escape");

  const long = "x".repeat(10_001);
  await line(page, "Rayuela").locator(".db-title-open").click();
  await rowTitle(page).fill(long);
  await inTree(page, "Libros").click();
  await expect(toast(page)).toContainText("Máximo 10.000 caracteres");
  await line(page, "Rayuela").locator(".db-title-open").click();
  await expect(rowTitle(page)).toHaveValue(long);
  await expect(page.locator(".row-doc").getByRole("alert")).toHaveText("Máximo 10.000 caracteres");
  await rowTitle(page).fill("Rayuela 2");
  await rowTitle(page).press("Enter");
  await expect.poll(async () => (await book(page)).f_titulo).toBe("Rayuela 2");
  expect((await book(page)).f_web ?? null).toBeNull();
});

test("task 211 · a long text and a text with lines keep their lines: Enter saves, Shift+Enter adds one, Esc goes back", async ({
  page,
}) => {
  await books(
    page,
    [
      ["Resumen", "longtext"],
      ["Nota", "text"],
    ],
    { f_resumen: "uno\ndos", f_nota: "a\nb" },
  );
  for (const [column, field, first] of [
    ["Resumen", "f_resumen", "uno\ndos"],
    ["Nota", "f_nota", "a\nb"],
  ] as const) {
    const cell = await cellOf(page, "Rayuela", column);
    await cell.locator(".db-cell").click();
    await expect(editor(page)).toHaveValue(first);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("tres");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await book(page))[field]).toBe(`${first}\ntres`);
    await cell.locator(".db-cell").click();
    await editor(page).fill("otra");
    await editor(page).press("Escape");
    await expect(editor(page)).toHaveCount(0);
    expect((await book(page))[field]).toBe(`${first}\ntres`);
  }
});

const NOTES = (blocks: Record<string, unknown>[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const TEXT = (id: string, text: string) => ({ id, type: "text", text });

test("problem 166 · Ctrl+Z after a cell of a page's table or a property is edited takes that value back and leaves the page's text alone (task 211)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const table = { id: "d1", type: "database", source: "t_libro", view: { layout: "table" } };
  await openApp(page, "/?still", {
    ...NOTES([TEXT("b1", "Uno"), table]),
    rayuelaBody: "Acta\n",
  });
  await inTree(page, "Notas").click();
  await expect(line(page, "Rayuela")).toHaveCount(1);
  const text = page.locator(".doc-blocks .blk-input").first();
  const type = async (more: string) => {
    await text.click();
    await page.keyboard.press("End");
    await page.keyboard.type(more, { delay: 20 });
  };
  await type(" y medio");
  const pages = await cellOf(page, "Rayuela", "Páginas");
  await pages.locator(".db-cell").click();
  await editor(page).fill("612");
  await page.keyboard.press("Enter");
  await expect(pages.locator(".db-cell")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(pages.locator(".db-cell")).toHaveText("600");
  // The focus on nothing after a cell: still the table's, with nothing left of it to undo.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Control+z");
  await expect(text).toHaveText("Uno y medio");
  // Back in the text, it is the page's.
  await text.click();
  await page.keyboard.press("Control+z");
  await expect(text).toHaveText("Uno");
  expect((await book(page)).f_paginas).toBe(600);

  await line(page, "Rayuela").locator(".db-title-open").click();
  await inFull(page);
  await expect(text).toHaveText("Acta");
  await type(" de hoy");
  const list = page.locator(".row-doc .row-props-toggle").first();
  if ((await list.getAttribute("aria-expanded")) === "false") await list.click();
  const prop = page
    .locator(".row-prop")
    .filter({ has: page.locator(".row-prop-name", { hasText: "Páginas" }) });
  await prop.locator(".db-cell").click();
  await editor(page).fill("613");
  await page.keyboard.press("Enter");
  await expect(prop.locator(".db-cell")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(text).toHaveText("Acta de hoy");
  await expect(prop.locator(".db-cell")).toHaveText("600");
  // And what was undone can be done again.
  await page.keyboard.press("Control+Shift+z");
  await expect(prop.locator(".db-cell")).toHaveText("613");
});

test("task 211 · a deleted chart brought back with Ctrl+Z leaves the caret in the paragraph it was in", async ({
  page,
}) => {
  await openApp(
    page,
    "/?still",
    NOTES([
      TEXT("b1", "Uno"),
      { id: "c1", type: "chart", chart: "monthly-spending" },
      TEXT("b2", "Dos"),
      TEXT("b3", "Tres"),
    ]),
  );
  await inTree(page, "Notas").click();
  const chart = page.locator(".doc-blocks .blk-chart");
  await expect(chart).toHaveCount(1);
  await chart.hover();
  await chart.getByRole("button", { name: /^Mover o modificar/ }).click();
  await page.getByRole("menuitem", { name: "Borrar", exact: true }).click();
  await expect(chart).toHaveCount(0);
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+z");
  await expect(chart).toHaveCount(1);
  await page.keyboard.type("x", { delay: 40 });
  await expect.poll(() => texts(page)).toEqual(["Unox", "Dos", "Tres"]);
});

test("task 211 · in «Apuntar gasto» an amount pasted with its sign or with a space in its thousands is taken", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const actions = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  for (const [i, [pasted, shown, sent]] of (
    [
      ["45,90 €", "45,90", 45.9],
      ["1 250,50", "1 250,50", 1250.5],
    ] as const
  ).entries()) {
    await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
    const panel = page.locator(".side-panel");
    const amount = panel.getByLabel("Importe");
    await amount.focus();
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      const el = document.activeElement as HTMLElement;
      if (el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true })))
        document.execCommand("insertText", false, text);
    }, pasted);
    await expect(amount).toHaveValue(shown);
    const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
    await category.fill("a");
    await category.press("Enter");
    await panel.getByRole("button", { name: "Guardar" }).click();
    await expect.poll(async () => (await actions()).length).toBe(i + 1);
    expect((await actions())[i]).toContain(`"amount":${sent}`);
    await expect(panel).toHaveCount(0);
  }
});

test("task 244 · «Apuntar gasto»: Enter on a name not taken never sends the form, a name taken leaves the box empty, and what was made elsewhere is in the list", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const sent = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions")).length;
  const openForm = () =>
    page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  await openForm();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("11");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill("a");
  await category.press("Enter");
  await expect(category).toHaveValue("");
  const people = panel.locator(".field", { hasText: "Con quién" }).locator("input");
  await people.fill("zanjax");
  await people.press("Enter");
  await expect(panel.getByText("Nada coincide")).toBeVisible();
  expect(await sent()).toBe(0);
  // Made meanwhile on another device: the next time the list opens it has it.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__options = {
      people: [
        { value: "e_zanja", label: "Zanjax Nueva", hint: null },
        { value: "e_otra", label: "Otra", hint: null },
      ],
    };
  });
  await panel.getByRole("button", { name: "Cerrar" }).first().click();
  const discard = page.getByRole("button", { name: "Descartar" });
  if (await discard.isVisible()) await discard.click();
  await expect(panel).toHaveCount(0);
  await openForm();
  await panel.getByLabel("Importe").fill("11");
  await category.fill("a");
  await category.press("Enter");
  await people.fill("zanjax");
  await expect(panel.getByRole("option", { name: "Zanjax Nueva" })).toBeVisible();
  await people.press("Enter");
  await expect(people).toHaveValue("");
  await expect(panel.locator(".picked-chip", { hasText: "Zanjax Nueva" })).toBeVisible();
  expect(await sent()).toBe(0);
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect.poll(sent).toBe(1);
  expect(
    (await recorded(page)).requests.find((r) => r.startsWith("POST api/v1/actions")),
  ).toContain('"people":["e_zanja"]');
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const below = (page: Page) => page.locator(".m-bottom-sheet");
  async function rayuela(page: Page, columns: [string, string][] = []) {
    await inBrowser(page);
    await openApp(page, "/?still");
    for (const [name, type] of columns)
      await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name, type });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).first().tap();
    await open(page);
  }
  async function open(page: Page) {
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    await expect(rowTitle(page)).toHaveValue(/^Rayuela/);
  }
  async function property(page: Page, name: string): Promise<Locator> {
    await page.locator(".m-row-chips .m-chip.ghost").tap();
    const prop = below(page)
      .locator(".row-prop")
      .filter({ has: page.locator(".row-prop-name", { hasText: name }) });
    await prop.locator(".db-cell").tap();
    return prop;
  }

  test("task 211 · a property being typed is saved when its sheet is closed by the dark area or by «Cerrar», or when Back leaves it (the sheet, one more), and Esc goes back to the value before", async ({
    page,
  }) => {
    await rayuela(page);
    const ways = [
      () => page.locator(".m-scrim").tap({ position: { x: 200, y: 20 } }),
      // The first leaves only what is being written (problem 123).
      async () => {
        await page.goBack();
        await expect(editor(page)).toHaveCount(0);
        await expect(below(page)).toHaveCount(1);
        await page.goBack();
      },
      () => below(page).getByRole("button", { name: "Cerrar" }).tap(),
    ];
    for (const [i, close] of ways.entries()) {
      await property(page, "Páginas");
      await editor(page).fill(`${612 + i}`);
      await close();
      await expect(below(page)).toHaveCount(0);
      await expect.poll(async () => (await book(page)).f_paginas).toBe(612 + i);
      await expect(page.locator(".row-doc")).toBeVisible();
    }
    const prop = await property(page, "Páginas");
    await editor(page).fill("700");
    await editor(page).press("Escape");
    await expect(below(page)).toHaveCount(1);
    await expect(prop.locator(".db-cell")).toHaveText("614");
    expect((await book(page)).f_paginas).toBe(614);
  });

  test("task 211 · a link that does not read, its sheet closed over it: said, and there again", async ({
    page,
  }) => {
    await rayuela(page, [["Web", "url"]]);
    await property(page, "Web");
    await editor(page).fill("ejemplo punto com");
    await page.locator(".m-scrim").tap({ position: { x: 200, y: 20 } });
    await expect(below(page)).toHaveCount(0);
    await expect(toast(page)).toContainText("Enlace no válido");
    const web = await property(page, "Web");
    await expect(editor(page)).toHaveValue("ejemplo punto com");
    await expect(web.getByRole("alert")).toHaveText("Enlace no válido: escribe «ejemplo.com»");
    expect((await book(page)).f_web ?? null).toBeNull();
  });

  test("task 211 · Back while a record's title is written saves it", async ({ page }) => {
    await rayuela(page);
    await rowTitle(page).fill("Rayuela, de Cortázar");
    await page.goBack();
    await expect(page.locator(".row-doc")).toHaveCount(0);
    await expect(page.locator(".m-swipe-row", { hasText: "Rayuela, de Cortázar" })).toBeVisible();
    await expect.poll(async () => (await book(page)).f_titulo).toBe("Rayuela, de Cortázar");
  });

  test("task 211 · a page whose parent is in the trash is listed", async ({ page }) => {
    const spec = { version: 1 as const, blocks: [] };
    await openApp(page, "/?still", {
      pages: [
        { id: "viajes", title: "Viajes", spec },
        { id: "sierra", title: "Ruta de la sierra", parent: "viajes", spec },
        { id: "costa", title: "Ruta de la costa", parent: "ya-no-esta", spec },
      ],
    });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await expect(page.locator(".m-item-main", { hasText: "Viajes" })).toBeVisible();
    await expect(page.locator(".m-item-main", { hasText: "Ruta de la costa" })).toBeVisible();
    await expect(page.locator(".m-item-main", { hasText: "Ruta de la sierra" })).toHaveCount(0);
  });
});

for (const phone of [false, true])
  test.describe(phone ? "a phone" : "a computer", () => {
    test.use(
      phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1280, height: 800 } },
    );
    test(`D-194 · on a ${phone ? "phone" : "computer"}, with something already chosen, the list opens under the box and what is typed is seen`, async ({
      page,
    }) => {
      await openApp(page, "/?still");
      if (phone) {
        await page.locator(".m-fab").tap();
        await page.locator(".m-capture").first().tap();
      } else
        await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
      const field = page.locator(".field", { hasText: "Categor" });
      const box = field.locator("input");
      await box.fill("a");
      await box.press("Enter");
      await expect(field.locator(".picked-chip")).toBeVisible();
      await box.fill("zanjax");
      const list = field.getByRole("listbox");
      await expect(list).toBeVisible();
      // Both read at once: the form moves while it opens.
      const under = () =>
        field.evaluate((f) => {
          const input = f.querySelector("input")!.getBoundingClientRect();
          const top = document.elementFromPoint(input.x + 40, input.y + input.height / 2);
          return [
            top?.tagName,
            f.querySelector(".options")!.getBoundingClientRect().y >= input.bottom,
          ];
        });
      await expect.poll(under).toEqual(["INPUT", true]);
    });
  });
