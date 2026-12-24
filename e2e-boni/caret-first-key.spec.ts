import { expect, type Page, test } from "@playwright/test";
import { type FakePage, type Options, openApp, openInTree } from "./fixtures.ts";

/**
 * The first key pressed as a text takes the focus is never lost (task 271). The engine puts its caret back 20 ms after
 * the focus, and the browser tells where a key moved it only some milliseconds after the key: when the timer came due
 * between the two, the caret went back and what was typed next went to the wrong place. It happened one time in ten or
 * in a hundred, so here the timer comes due exactly then, each time.
 */
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const NOTES = (blocks: Record<string, unknown>[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const texts = (page: Page) => lines(page).evaluateAll((els) => els.map((e) => e.textContent ?? ""));
const title = (page: Page) => page.locator(".doc-title");

/**
 * From now on a timer of 20 ms waits, and comes due between what a key pressed in the text did and the
 * browser telling it.
 */
const dueBeforeTold = (page: Page) =>
  page.evaluate(() => {
    const due = new Map<number, () => void>();
    const set = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    window.setTimeout = ((run: () => void, ms?: number, ...more: unknown[]) => {
      if (ms !== 20) return set(run, ms, ...more);
      const id = set(() => {}, 0);
      due.set(id, run);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined) due.delete(id);
      clear(id);
    }) as typeof window.clearTimeout;
    let moved = false;
    window.addEventListener(
      "keydown",
      (e) => {
        if ((e.target as Element).closest(".doc-run")) moved = true;
      },
      true,
    );
    window.addEventListener(
      "selectionchange",
      () => {
        if (!moved) return;
        const now = [...due.values()];
        due.clear();
        for (const run of now) run();
      },
      true,
    );
  });

/** The browser has told where the last key left the caret: it does with the next frame. */
const told = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

async function openNotes(page: Page, blocks: Record<string, unknown>[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", NOTES(blocks));
  await openInTree(page, "Notas");
  await expect(title(page)).toHaveValue("Notas");
}

for (const { keys, says } of [
  { keys: ["ArrowDown", "End", "x"], says: ["Unox", "Dos"] },
  { keys: ["ArrowDown", "ArrowRight", "x"], says: ["Uxno", "Dos"] },
  { keys: ["ArrowDown", "ArrowDown", "x"], says: ["Uno", "xDos"] },
  { keys: ["ArrowDown", "x"], says: ["xUno", "Dos"] },
  { keys: ["Enter", "Shift+End", "x"], says: ["x", "Dos"] },
  { keys: ["Tab", "End", "x"], says: ["Unox", "Dos"] },
])
  test(`task 271 · from the page's name, ${keys.join(", ")} at once: each key does its work`, async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos")]);
    await title(page).click();
    await page.keyboard.press("End");
    await dueBeforeTold(page);
    for (const key of keys) {
      await page.keyboard.press(key);
      await told(page);
    }
    await expect.poll(() => texts(page)).toEqual(says);
  });

test("task 271 · back to the start of the text right after it takes the focus: the caret stays there", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos")]);
  await title(page).click();
  await page.keyboard.press("End");
  for (const key of ["ArrowDown", "End", "Home", "x"]) await page.keyboard.press(key);
  await expect.poll(() => texts(page)).toEqual(["xUno", "Dos"]);
});

test("task 271 · Tab back into the text goes on where its caret was, with a key at once too", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos")]);
  await title(page).click();
  await page.keyboard.press("End");
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
  await title(page).click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("x");
  await expect.poll(() => texts(page)).toEqual(["Uno", "Doxs"]);
});
