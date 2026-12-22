import { expect, type Page, test } from "@playwright/test";
import { type FakePage, type Options, openApp, openInTree } from "./fixtures.ts";

/**
 * Where the caret goes in a page with the keyboard alone: to the change after Ctrl+Z and Ctrl+Shift+Z, between the
 * page's name and its text with the arrows, and Tab inside a block of code (task 220; the numbers are the test
 * campaign's problems).
 */
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const NOTES = (blocks: Record<string, unknown>[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const texts = (page: Page) => lines(page).evaluateAll((els) => els.map((e) => e.textContent ?? ""));
const title = (page: Page) => page.locator(".doc-title");
/** The caret's line and its place in it; null when the keys go to no line of text. */
const caret = (page: Page) =>
  page.evaluate(() => {
    const s = window.getSelection();
    if (!document.activeElement?.closest(".doc-run")) return null;
    const all = [...document.querySelectorAll(".doc-blocks .blk-input")];
    const line = all.find((l) => l.contains(s?.focusNode ?? null));
    if (!s?.focusNode || !line) return null;
    const r = document.createRange();
    r.selectNodeContents(line);
    r.setEnd(s.focusNode, s.focusOffset);
    return [all.indexOf(line), r.toString().length];
  });
/** The caret's place in the name, when it is there. */
const inTitle = (page: Page) =>
  title(page).evaluate((el: HTMLTextAreaElement) =>
    document.activeElement === el ? el.selectionStart : null,
  );

async function openNotes(page: Page, list: Record<string, unknown>[], more: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { ...NOTES(list), ...more });
  await openInTree(page, "Notas");
  await expect(title(page)).toHaveValue("Notas");
}
async function at(page: Page, line: number, edge: "Home" | "End") {
  await lines(page).nth(line).click();
  await page.keyboard.press(edge);
}
const undo = (page: Page) => page.keyboard.press("Control+z");
const redo = (page: Page) => page.keyboard.press("Control+Shift+z");

// ---------- 153: Undo and Redo ----------
test("problem 153 · Ctrl+Z and Ctrl+Shift+Z put the caret where the change was, in another line too, and what is typed goes there", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Primera"), TEXT("b2", "Segunda"), TEXT("b3", "Tercera")]);
  await at(page, 0, "End");
  await page.keyboard.type(" buena");
  await at(page, 1, "Home");
  await expect.poll(() => caret(page)).toEqual([1, 0]);
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Primera", "Segunda", "Tercera"]);
  await expect.poll(() => caret(page)).toEqual([0, 7]);
  await at(page, 2, "End");
  await redo(page);
  await expect.poll(() => texts(page)).toEqual(["Primera buena", "Segunda", "Tercera"]);
  await expect.poll(() => caret(page)).toEqual([0, 13]);
  await page.keyboard.type("!");
  await expect.poll(() => texts(page)).toEqual(["Primera buena!", "Segunda", "Tercera"]);
  // A word written over another one that ends in the same letter, in the middle of the line.
  await at(page, 1, "Home");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await page.keyboard.type("Una");
  await expect.poll(() => texts(page)).toEqual(["Primera buena!", "Una", "Tercera"]);
  await at(page, 2, "Home");
  await undo(page);
  await expect.poll(() => caret(page)).toEqual([1, 7]);
  await redo(page);
  await expect.poll(() => caret(page)).toEqual([1, 3]);
});

test("problem 153 · a line split, joined, nested, deleted or turned into another kind, undone from elsewhere: the caret is where it was before", async ({
  page,
}) => {
  await openNotes(page, [
    TEXT("b1", "Uno y dos"),
    { id: "b2", type: "bullet", text: "Punto" },
    TEXT("b3", "Final"),
  ]);
  // Split.
  await at(page, 0, "Home");
  await page.keyboard.press("Control+ArrowRight");
  const cut = (await caret(page))?.[1] as number;
  await page.keyboard.press("Enter");
  await expect(lines(page)).toHaveCount(4);
  await at(page, 3, "End");
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Uno y dos", "Punto", "Final"]);
  await expect.poll(() => caret(page)).toEqual([0, cut]);
  await redo(page);
  await expect(lines(page)).toHaveCount(4);
  await expect.poll(() => caret(page)).toEqual([1, 0]);
  await undo(page);
  // Joined with the one above.
  await at(page, 2, "Home");
  await page.keyboard.press("Backspace");
  await expect.poll(() => texts(page)).toEqual(["Uno y dos", "PuntoFinal"]);
  await at(page, 0, "Home");
  await undo(page);
  await expect.poll(() => caret(page)).toEqual([2, 0]);
  // Nested, and then turned into text: no letter changes.
  await at(page, 1, "End");
  await page.keyboard.press("Tab");
  await expect(page.locator(".blk-bullet")).toHaveCSS("margin-left", "26px");
  await at(page, 0, "Home");
  await undo(page);
  await expect(page.locator(".blk-bullet")).toHaveCSS("margin-left", "0px");
  await expect.poll(() => caret(page)).toEqual([1, 5]);
  // A whole block deleted with its keys (Esc, Supr) comes back with the caret at its end.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await expect.poll(() => texts(page)).toEqual(["Uno y dos", "Final"]);
  await at(page, 1, "Home");
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Uno y dos", "Punto", "Final"]);
  await expect.poll(() => caret(page)).toEqual([1, 5]);
});

test("problem 153 · with other blocks selected Ctrl+Z lets go of them; the ones it changes stay selected", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos"), TEXT("b3", "Tres")]);
  const selected = page.locator(".doc-blocks .blk.selected");
  await at(page, 0, "End");
  await page.keyboard.type("!");
  await at(page, 2, "End");
  await page.keyboard.press("Escape");
  await expect(selected).toHaveText(["Tres"]);
  await undo(page);
  await expect(selected).toHaveCount(0);
  await expect.poll(() => caret(page)).toEqual([0, 3]);
  // What is typed next no longer takes the place of the block that was selected.
  await page.keyboard.type("?");
  await expect.poll(() => texts(page)).toEqual(["Uno?", "Dos", "Tres"]);
  await at(page, 1, "Home");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Shift+ArrowDown");
  await expect.poll(() => texts(page)).toEqual(["Uno?", "Tres", "Dos"]);
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Uno?", "Dos", "Tres"]);
  await expect(selected).toHaveText(["Dos"]);
  // With the focus out of the page (a button of the sidebar) it stays there.
  await at(page, 0, "Home");
  const away = page.locator(".sidebar").getByRole("button", { name: "Notas" }).first();
  await away.focus();
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Uno", "Dos", "Tres"]);
  await expect(away).toBeFocused();
});

test("problem 153 · what comes back is not text, or is inside a closed toggle: the keys go to it", async ({
  page,
}) => {
  await openNotes(
    page,
    [
      TEXT("b1", "Antes"),
      { id: "f1", type: "file", file: "i1", name: "foto-01.png" },
      { id: "g1", type: "toggle", text: "Pliego", open: true },
      { id: "b3", type: "text", text: "Dentro", indent: 1 },
      { id: "c1", type: "chart", chart: "monthly-spending" },
      TEXT("b4", "Fin"),
    ],
    { images: { count: 1 } },
  );
  const image = page.locator('.doc-blocks .blk[data-block="f1"]');
  await expect(image.locator("img")).toBeVisible();
  // The image deleted and brought back is chosen, so typing goes after it.
  await at(page, 0, "End");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Delete");
  await expect(image).toHaveCount(0);
  await at(page, 3, "End");
  await undo(page);
  await expect(image).toHaveClass(/ProseMirror-selectednode/);
  // A chart, outside the text: selected whole when no text has the caret; a caret in the text stays.
  const chart = page.locator('.doc-blocks .blk[data-block="c1"]');
  await at(page, 3, "Home");
  await page.keyboard.press("ArrowUp");
  await expect(chart).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(chart).toHaveCount(0);
  await at(page, 0, "Home");
  await undo(page);
  await expect(chart).toBeVisible();
  await expect.poll(() => caret(page)).toEqual([0, 0]);
  await redo(page);
  await expect(chart).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await undo(page);
  await expect(chart).toHaveClass(/selected/);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.className))
    .toMatch(/doc-blocks/);
  // Written inside the toggle, which is then closed: the line that is not on the screen takes no caret.
  await at(page, 2, "End");
  await page.keyboard.type("!");
  await page.locator(".blk-fold").click();
  await expect(lines(page)).toHaveCount(3);
  await undo(page);
  await expect(lines(page)).toHaveCount(4);
  await page.locator(".blk-fold").click();
  await undo(page);
  await undo(page);
  await expect(lines(page)).toHaveCount(4);
  await expect.poll(() => caret(page)).toEqual([2, 6]);
});

test("problem 153 · in English, a note's text (a row's) does the same", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en", rayuelaBody: "Uno\n\nDos\n" });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect.poll(() => texts(page)).toEqual(["Uno", "Dos"]);
  await at(page, 0, "End");
  await page.keyboard.type(" más");
  await at(page, 1, "Home");
  await undo(page);
  await expect.poll(() => texts(page)).toEqual(["Uno", "Dos"]);
  await expect.poll(() => caret(page)).toEqual([0, 3]);
  // 157 there too: its name and its text.
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => inTitle(page)).toBe("Rayuela".length);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => caret(page)).toEqual([0, 0]);
});

// ---------- 154: a whole page written over ----------
for (const how of ["every block selected", "the text selected"])
  test(`problem 154 · the whole page written over (${how}) and undone: the caret comes back and Ctrl+Z and Ctrl+Shift+Z go on`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await openNotes(page, [
      { id: "b1", type: "heading", level: 1, text: "Uno" },
      TEXT("b2", "Dos"),
      { id: "b3", type: "todo", text: "Tres" },
    ]);
    await at(page, 2, "End");
    await page.keyboard.type("!");
    if (how === "every block selected") {
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Control+a");
      await expect(page.locator(".doc-blocks .blk.selected")).toHaveCount(3);
    } else {
      await at(page, 0, "Home");
      await page.keyboard.press("Control+Shift+End");
    }
    await page.keyboard.type("s!");
    await expect.poll(() => texts(page)).toEqual(["s!"]);
    // Every step from here with no click: the letters, the page back, the change before.
    for (let i = 0; i < 3; i++) {
      await undo(page);
      if ((await texts(page)).length === 3) break;
    }
    await expect.poll(() => texts(page)).toEqual(["Uno", "Dos", "Tres!"]);
    await expect.poll(() => caret(page)).toEqual([2, 5]);
    await undo(page);
    await expect.poll(() => texts(page)).toEqual(["Uno", "Dos", "Tres"]);
    await expect.poll(() => caret(page)).toEqual([2, 4]);
    for (let i = 0; i < 4; i++) await redo(page);
    await expect.poll(() => texts(page)).toEqual(["s!"]);
    await expect.poll(() => caret(page)).toEqual([0, 2]);
    await page.keyboard.type("?");
    await expect.poll(() => texts(page)).toEqual(["s!?"]);
    expect(errors).toEqual([]);
  });

test("problem 154 · the first line of an empty page undone and redone: the keys stay in the page", async ({
  page,
}) => {
  await openNotes(page, []);
  await title(page).click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hola");
  await undo(page);
  await undo(page);
  await expect(lines(page)).toHaveCount(0);
  await redo(page);
  await redo(page);
  await expect.poll(() => texts(page)).toEqual(["Hola"]);
  await expect.poll(() => caret(page)).toEqual([0, 4]);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("problem 153 · the bar's Undo puts the caret where the change was", async ({ page }) => {
    await openApp(page, "/?still", NOTES([TEXT("b1", "Primera"), TEXT("b2", "Segunda")]));
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.getByRole("button", { name: "Notas", exact: true }).first().tap();
    await lines(page).first().tap();
    await page.keyboard.press("End");
    await page.keyboard.type(" más");
    await lines(page).nth(1).tap();
    await page.keyboard.press("Home");
    await expect.poll(() => caret(page)).toEqual([1, 0]);
    await page.locator(".m-keybar").getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(() => texts(page)).toEqual(["Primera", "Segunda"]);
    await expect.poll(() => caret(page)).toEqual([0, 7]);
    await expect(page.locator(".m-keybar")).toBeVisible();
  });
});

// ---------- 157: the name and the text ----------
test("problem 157 · the arrows go from the page's name to its text and back", async ({ page }) => {
  await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos")]);
  await title(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => caret(page)).toEqual([0, 0]);
  for (const key of ["ArrowUp", "ArrowLeft", "Backspace"]) {
    await page.keyboard.press(key);
    await expect.poll(() => inTitle(page)).toBe(5);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => caret(page)).toEqual([0, 0]);
  }
  // Nothing was changed on the way, and inside the name the arrows are its own.
  expect(await texts(page)).toEqual(["Uno", "Dos"]);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => inTitle(page)).toBe(5);
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(title(page)).toBeFocused();
  // Backspace held down stops at the text's start: it never goes on into the name.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  for (let i = 0; i < 8; i++) await page.keyboard.down("Backspace");
  await page.keyboard.up("Backspace");
  await expect.poll(() => texts(page)).toEqual(["", "Dos"]);
  await expect(title(page)).toHaveValue("Notas");
});

test("problem 157 · a name of two lines, a page that begins with a chart, and one with nothing written", async ({
  page,
}) => {
  const long = "Un nombre que no cabe en una sola línea de la página y sigue en la segunda";
  const page1 = (id: string, name: string, blocks: Record<string, unknown>[]) =>
    ({ id, title: name, spec: { version: 1, blocks } }) as FakePage;
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    pages: [
      page1("p1", long, [TEXT("b1", "Uno")]),
      page1("p2", "Gráficos", [{ id: "c1", type: "chart", chart: "monthly-spending" }]),
      page1("p3", "Nada", []),
    ],
  });
  await openInTree(page, long);
  await title(page).click();
  await page.keyboard.press("Control+Home");
  // ↓ in its first line goes to its second; from the end of its last one, to the text.
  await page.keyboard.press("ArrowDown");
  await expect(title(page)).toBeFocused();
  await expect.poll(() => inTitle(page)).toBeGreaterThan(0);
  await page.keyboard.press("Control+End");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => caret(page)).toEqual([0, 0]);
  await openInTree(page, "Gráficos");
  const chart = page.locator(".doc-blocks .blk-chart");
  await expect(chart).toBeVisible();
  await title(page).click();
  await page.keyboard.press("ArrowDown");
  await expect(chart).toHaveClass(/selected/);
  await page.keyboard.press("ArrowUp");
  await expect(chart).not.toHaveClass(/selected/);
  await expect.poll(() => inTitle(page)).toBe("Gráficos".length);
  await openInTree(page, "Nada");
  await expect(title(page)).toHaveValue("Nada");
  await title(page).click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("Ya");
  await expect.poll(() => texts(page)).toEqual(["Ya"]);
});

// ---------- 106: Tab in code ----------
test("problem 106 · Tab in a block of code indents the line and Shift+Tab takes it out; Ctrl+Z undoes it and Esc is the way out", async ({
  page,
}) => {
  await openNotes(page, [
    TEXT("b1", "Antes"),
    { id: "k1", type: "code", text: "" },
    TEXT("b2", "Fin"),
  ]);
  const code = page.locator(".blk-code");
  const text = () => code.locator(".blk-input").evaluate((e) => e.textContent);
  await at(page, 1, "End");
  await page.keyboard.type("if (a) {");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("b();");
  await expect.poll(text).toBe("if (a) {\n  b();");
  await expect(code).toHaveCSS("margin-left", "0px");
  // With the caret anywhere in the line.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  await expect.poll(text).toBe("if (a) {\n    b();");
  await undo(page);
  await expect.poll(text).toBe("if (a) {\n  b();");
  await page.keyboard.press("Shift+Tab");
  await expect.poll(text).toBe("if (a) {\nb();");
  await page.keyboard.press("Shift+Tab");
  await expect.poll(text).toBe("if (a) {\nb();");
  await page.keyboard.type("x");
  await expect.poll(text).toBe("if (a) {\nb()x;");
  // Several lines at once; they stay selected.
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect.poll(text).toBe("    if (a) {\n    b()x;");
  await page.keyboard.press("Shift+Tab");
  await expect.poll(text).toBe("  if (a) {\n  b()x;");
  await expect(lines(page)).toHaveCount(3);
  // Out with the keyboard: Esc selects the block (Tab there nests it, as any block), Esc again lets go, Tab goes on.
  await page.keyboard.press("Escape");
  await expect(code).toHaveClass(/selected/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest(".doc-run"))).toBe(false);
  await expect.poll(text).toBe("  if (a) {\n  b()x;");
});

// ---------- 332 ----------
test("problem 332 · Ctrl+Supr at the start of a line with letters deletes one word and the line stays, in every kind of block", async ({
  page,
}) => {
  const kinds = [
    { type: "text" },
    { type: "heading", level: 2 },
    { type: "bullet" },
    { type: "numbered" },
    { type: "todo" },
    { type: "toggle", open: true },
    { type: "quote" },
    { type: "callout", icon: "💡" },
    { type: "code" },
  ];
  await openNotes(
    page,
    kinds.map((k, i) => ({ id: `b${i}`, ...k, text: `Palabra número ${i}` })),
  );
  const want = kinds.map((_, i) => `Palabra número ${i}`);
  for (let i = 0; i < kinds.length; i++) {
    await at(page, i, "Home");
    await page.keyboard.press("Control+Delete");
    await expect.poll(async () => (await texts(page))[i]?.trim()).toBe(`número ${i}`);
    want[i] = `número ${i}`;
    expect((await texts(page)).map((x) => x.trim())).toEqual(want);
    await expect.poll(() => caret(page)).toEqual([i, 0]);
  }
});
