import { expect, type Page, test } from "@playwright/test";
import { openApp } from "./fixtures.ts";

/**
 * The browser's own Back on a phone (problem 28, docs/design-guide.md «El móvil»): Boni in a tab, with no app around
 * it. It closes the top thing by the same path as «Atrás», Esc and Android's button (android.spec.ts), and from
 * Inicio it leaves the site.
 */
test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

const BEFORE = "about:blank";

/** Boni in a plain browser, reached from another page: `openApp`'s stand-in answers `fetch`, not a desktop shell. */
async function openInBrowser(page: Page, url = "/?still") {
  await page.addInitScript(() => {
    if (location.protocol === "about:") return;
    type Shell = {
      request(
        method: string,
        path: string,
        body?: unknown,
      ): Promise<{ ok: boolean; status: number; body: string }>;
    };
    let shell: Shell | undefined;
    Object.defineProperty(window, "boniDesktop", {
      get: () => undefined,
      set: (v: Shell) => {
        shell = v;
      },
    });
    localStorage.setItem("boni:token", "invented");
    localStorage.setItem(
      "boni:settings",
      JSON.stringify({ serverUrl: location.origin, user: "ejemplo", device: "navegador" }),
    );
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = String(input);
      if (!shell || !path.startsWith("/api/")) return real(input, init);
      const a = await shell.request(
        init?.method ?? "GET",
        path.slice(1),
        init?.body ? JSON.parse(String(init.body)) : undefined,
      );
      if (!a.ok) throw new TypeError("offline");
      return new Response(a.status === 204 ? null : a.body, { status: a.status });
    };
  });
  await page.goto(BEFORE);
  await openApp(page, url);
  await expect(title(page)).toHaveText("Inicio");
}

const title = (page: Page) => page.locator(".m-large h1");
const below = (page: Page) => page.locator(".m-bottom-sheet");
const sheet = (page: Page) => page.locator(".m-sheet");
const question = (page: Page) => page.getByRole("menu", { name: "¿Descartar lo que has escrito?" });
/** The history entry the page is on: how many things Back has to close, once it has followed the screen. */
const steps = (page: Page, n: number) =>
  expect
    .poll(() => page.evaluate(() => (history.state as { boniBack?: number } | null)?.boniBack ?? 0))
    .toBe(n);
const leaves = async (page: Page) => {
  await steps(page, 0);
  await page.goBack();
  await expect(page).toHaveURL(BEFORE);
};
const openNote = async (page: Page) => {
  await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  await steps(page, 3);
};

test("problem 28 · Back over a half-written «Apuntar gasto» asks before discarding it, and never leaves Boni", async ({
  page,
}) => {
  await openInBrowser(page);
  await page.locator(".m-fab").tap();
  await below(page).locator(".m-capture").tap();
  const amount = sheet(page).getByLabel("Importe");
  await amount.tap();
  await page.keyboard.type("12,50", { delay: 60 });

  await page.goBack();
  await expect(question(page)).toBeVisible();
  await steps(page, 2);
  await question(page).getByRole("button", { name: "Seguir editando" }).tap();
  await expect(question(page)).toHaveCount(0);
  await expect(amount).toHaveValue("12,50");
  await steps(page, 1);

  // Back on the question itself keeps editing, as Android's button does.
  await page.goBack();
  await expect(question(page)).toBeVisible();
  await steps(page, 2);
  await page.goBack();
  await expect(question(page)).toHaveCount(0);
  await expect(amount).toHaveValue("12,50");

  await page.goBack();
  await question(page).getByRole("menuitem", { name: "Descartar" }).tap();
  await expect(sheet(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Inicio");
  await leaves(page);
});

test("problem 28 · Back from a note closes it, then its collection, then «Páginas», and only from Inicio leaves", async ({
  page,
}) => {
  await openInBrowser(page);
  await openNote(page);
  // With the caret in its text too: the note, not the text's own Esc.
  await page.locator(".row-doc .blk-input").first().tap();
  await page.goBack();
  await expect(page.locator(".row-doc")).toHaveCount(0);
  await expect(title(page)).toHaveText("Libros");
  await page.goBack();
  await expect(title(page)).toHaveText("Páginas");
  await page.goBack();
  await expect(title(page)).toHaveText("Inicio");
  await leaves(page);
});

test("problem 28 · what is closed by its own button leaves no Back behind; at Inicio, Back leaves Boni", async ({
  page,
}) => {
  await openInBrowser(page);
  await page.locator(".m-fab").tap();
  await steps(page, 1);
  await below(page).locator(".m-sheet-head .m-icon").tap();
  await expect(below(page)).toHaveCount(0);
  await openNote(page);
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(title(page)).toHaveText("Libros");
  await steps(page, 2);
  await page.locator(".m-tabs").getByRole("button", { name: "Inicio" }).tap();
  await expect(title(page)).toHaveText("Inicio");
  await leaves(page);
});

test("problem 28 · a reload over an open note starts at Inicio with no old Back to swallow", async ({
  page,
}) => {
  await openInBrowser(page);
  await openNote(page);
  await page.reload();
  await expect(title(page)).toHaveText("Inicio");
  await leaves(page);
});

test("problem 28 · with something typed, leaving the page whole (a reload) is asked by the browser", async ({
  page,
}) => {
  await openInBrowser(page);
  await page.locator(".m-fab").tap();
  await below(page).locator(".m-capture").tap();
  const amount = sheet(page).getByLabel("Importe");
  await amount.tap();
  await page.keyboard.type("7", { delay: 60 });
  const asked = page.waitForEvent("dialog");
  // Never awaited to its end: the answer is to stay.
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(amount).toHaveValue("7");
});

test("problem 28 · in the desktop shell's narrow window the history is left alone", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const before = await page.evaluate(() => history.length);
  await page.locator(".m-fab").tap();
  await below(page).locator(".m-capture").tap();
  await expect(sheet(page)).toBeVisible();
  expect(await page.evaluate(() => [history.length, history.state])).toEqual([before, null]);
});
