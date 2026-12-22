import { expect, type Page, test } from "@playwright/test";
import { openApp } from "./fixtures.ts";

/**
 * Backspace near a line's start in the page editor (task 211, problem 23): what is deleted up to a line's start (its
 * first word, its first letter) goes and the line stays a line of its kind; only a Backspace pressed with the caret
 * already at the start joins it to the one above or takes its kind away. With real keys, and with the deletion a
 * phone's keyboard makes (the text changed with no key the page can read).
 */
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const values = (page: Page) =>
  lines(page).evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\u00a0/g, " ")));
/** The caret's line and its place in it. */
const caret = (page: Page) =>
  page.evaluate(() => {
    const s = window.getSelection();
    const all = [...document.querySelectorAll(".doc-blocks .blk-input")];
    const line = all.find((l) => l.contains(s?.focusNode ?? null));
    if (!s?.focusNode || !line) return null;
    const r = document.createRange();
    r.selectNodeContents(line);
    r.setEnd(s.focusNode, s.focusOffset);
    return [all.indexOf(line), r.toString().length];
  });

/** A page with «primera línea» and a second line typed after `mark` (its Markdown shortcut), the caret at its start. */
async function pageWith(page: Page, mark = "") {
  await openApp(page, "/?still", { pages: [] });
  await page.locator(".welcome").getByRole("button", { name: "Nueva página" }).click();
  await page.keyboard.type("Apuntes", { delay: 10 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("primera línea", { delay: 10 });
  await page.keyboard.press("Enter");
  await page.keyboard.type(`${mark}segunda palabra más`, { delay: 10 });
  await expect.poll(() => values(page)).toEqual(["primera línea", "segunda palabra más"]);
  await page.keyboard.press("Home");
  await expect.poll(() => caret(page)).toEqual([1, 0]);
}

async function right(page: Page, times: number) {
  for (let i = 1; i <= times; i++) {
    await page.keyboard.press("ArrowRight", { delay: 20 });
    await expect.poll(() => caret(page)).toEqual([1, i]);
  }
}

const KINDS = [
  { name: "a line of text", mark: "", css: ".blk-text" },
  { name: "a list item", mark: "- ", css: ".blk-bullet" },
  { name: "a task", mark: "[] ", css: ".blk-todo" },
  { name: "a heading", mark: "## ", css: ".blk-h2" },
  { name: "a quote", mark: '" ', css: ".blk-quote" },
  { name: "a toggle", mark: "> ", css: ".blk-toggle" },
];

for (const kind of KINDS)
  test(`problem 23 · Ctrl+Backspace after the first word deletes only the word: ${kind.name}`, async ({
    page,
  }) => {
    await pageWith(page, kind.mark);
    const second = page.locator(kind.css).filter({ hasText: "palabra más" });
    await expect(second).toHaveCount(1);
    await right(page, "segunda".length);
    await page.keyboard.press("Control+Backspace", { delay: 30 });
    await expect.poll(() => values(page)).toEqual(["primera línea", " palabra más"]);
    await expect(second).toHaveCount(1);
    await expect.poll(() => caret(page)).toEqual([1, 0]);
    // Typing goes on where the word was.
    await page.keyboard.type("otra", { delay: 30 });
    await expect.poll(() => values(page)).toEqual(["primera línea", "otra palabra más"]);
    await expect(second).toHaveCount(1);
  });

test("problem 23 · Backspace after the first letter deletes only the letter; pressed again at the start it takes the kind away, then joins the line", async ({
  page,
}) => {
  await pageWith(page, "- ");
  await right(page, 1);
  await page.keyboard.press("Backspace", { delay: 30 });
  await expect.poll(() => values(page)).toEqual(["primera línea", "egunda palabra más"]);
  await expect(page.locator(".blk-bullet")).toHaveCount(1);
  await expect.poll(() => caret(page)).toEqual([1, 0]);
  await page.keyboard.press("Backspace", { delay: 30 });
  await expect(page.locator(".blk-bullet")).toHaveCount(0);
  await expect.poll(() => values(page)).toEqual(["primera línea", "egunda palabra más"]);
  await expect.poll(() => caret(page)).toEqual([1, 0]);
  await page.keyboard.press("Backspace", { delay: 30 });
  await expect.poll(() => values(page)).toEqual(["primera líneaegunda palabra más"]);
  await expect.poll(() => caret(page)).toEqual([0, "primera línea".length]);
});

test("problem 23 · Ctrl+Backspace held stops at the line's start: the line above keeps its words", async ({
  page,
}) => {
  await pageWith(page);
  await right(page, "segunda palabra".length);
  // Held: the key goes down again and again before it is let go.
  await page.keyboard.down("Control");
  for (const left of ["segunda  más", " más", " más", " más"]) {
    await page.keyboard.down("Backspace");
    await expect.poll(() => values(page)).toEqual(["primera línea", left]);
  }
  await page.keyboard.up("Backspace");
  await page.keyboard.up("Control");
  await expect.poll(() => caret(page)).toEqual([1, 0]);
  // A Backspace alone, pressed there, does join the line.
  await page.keyboard.press("Backspace", { delay: 30 });
  await expect.poll(() => values(page)).toEqual(["primera línea más"]);
  await expect.poll(() => caret(page)).toEqual([0, "primera línea".length]);
});

test("problem 23 · Ctrl+Delete and Delete before a line's last word and letter delete only them", async ({
  page,
}) => {
  await pageWith(page);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  for (let i = 0; i < "línea".length; i++) await page.keyboard.press("ArrowLeft", { delay: 20 });
  await expect.poll(() => caret(page)).toEqual([0, "primera ".length]);
  await page.keyboard.press("Control+Delete", { delay: 30 });
  await expect.poll(() => values(page)).toEqual(["primera ", "segunda palabra más"]);
  await page.keyboard.press("ArrowLeft", { delay: 20 });
  await expect.poll(() => caret(page)).toEqual([0, "primera".length]);
  await page.keyboard.press("Delete", { delay: 30 });
  await expect.poll(() => values(page)).toEqual(["primera", "segunda palabra más"]);
});

const ENGINES = [
  { name: "on a computer", use: {} },
  {
    // The engine reads the browser's name to take its own path for Android's keyboards.
    name: "as Android's Chrome",
    use: {
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    },
  },
];
for (const on of ENGINES)
  test.describe(on.name, () => {
    test.use(on.use);
    test(`problem 23 · a deletion with no key (a phone's keyboard, ${on.name}) up to a line's start stays in the line; at the start it takes the kind away`, async ({
      page,
    }) => {
      const blocks = [
        { id: "b1", type: "text", text: "primera línea" },
        { id: "b2", type: "bullet", text: "segunda palabra más" },
      ];
      await openApp(page, "/?still", {
        pages: [{ id: "apuntes", title: "Apuntes", spec: { version: 1, blocks } }],
      });
      const list = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
      await list.getByRole("button", { name: "Apuntes", exact: true }).click();
      await lines(page).nth(1).click();
      await page.keyboard.press("Home");
      await expect.poll(() => caret(page)).toEqual([1, 0]);
      await right(page, 1);
      // The browser's own deletion, with its beforeinput and no keydown.
      const erase = () => page.evaluate(() => document.execCommand("delete"));
      await erase();
      await expect.poll(() => values(page)).toEqual(["primera línea", "egunda palabra más"]);
      await expect(page.locator(".blk-bullet")).toHaveCount(1);
      await expect.poll(() => caret(page)).toEqual([1, 0]);
      await erase();
      await expect(page.locator(".blk-bullet")).toHaveCount(0);
      await expect.poll(() => values(page)).toEqual(["primera línea", "egunda palabra más"]);
    });
  });
