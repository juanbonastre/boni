import { expect, type Page, test } from "@playwright/test";
import { breakDrawing, expectFaults } from "../packages/faults/src/index.ts";
import { CARD_EVENT, DONE, REQUESTS } from "./agent-scenarios.ts";
import {
  EXAMPLES,
  elsewhere,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * A fault while something is drawn takes only its part (I-50, task 330): it says so with «Volver a intentar», the rest
 * goes on, and what was written is still there and is sent. The faults are put on purpose (`breakDrawing`).
 */
const PHONE = { width: 390, height: 844 };
const failed = (page: Page) => page.locator(".fault");
const again = (page: Page) => failed(page).getByRole("button", { name: "Volver a intentar" });
const NOTES: Options = {
  pages: [
    {
      id: "p1",
      title: "Notas",
      spec: {
        version: 1,
        blocks: [
          { id: "a", type: "text", text: "Hola" },
          { id: "d1", type: "database", source: "t_libro", view: { layout: "table" } },
          { id: "z", type: "text", text: "Final" },
        ],
      },
    },
  ] as FakePage[],
};
const line = (page: Page, id: string) => page.locator(`[data-block="${id}"] .blk-input`);
const saved = async (page: Page, id: string): Promise<string> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks.find(
    (b: { id: string }) => b.id === id,
  ).text;

test("I-50 · a test that did not expect a fault fails with it, though the rest of the screen goes on", async ({
  page,
}) => {
  await openApp(page, "/?still", NOTES);
  await expect(line(page, "a")).toBeVisible();
  await breakDrawing(page, "modal");
  await page.keyboard.press("Control+,");
  await expect(failed(page)).toBeVisible();
  await expect.poll(() => test.info().errors.length).toBe(1);
  test.fail(true, "packages/faults failed it, as it must");
});

for (const size of [undefined, PHONE])
  test(`I-50 · a page's block that fails is the only one gone: what is written beside it is saved, and it is drawn again once the cause is gone${size ? " (phone)" : ""}`, async ({
    page,
  }) => {
    expectFaults(page);
    if (size) await page.setViewportSize(size);
    await openApp(page, "/?still", { ...NOTES, changes: true });
    if (size) {
      await page.getByRole("button", { name: "Páginas" }).click();
      await page
        .getByRole("button", { name: /^Notas/ })
        .first()
        .click();
    }
    await expect(page.locator('[data-block="d1"] .db')).toBeVisible();
    await line(page, "a").click();
    await page.keyboard.press("End");
    await page.keyboard.type(", qué", { delay: 40 });
    // Drawn anew, it fails: the whole page is, as another one is opened and this one again.
    await breakDrawing(page, "db");
    await page.keyboard.type(" tal", { delay: 40 });
    if (size) {
      await page.getByRole("button", { name: "Atrás" }).click();
      await page
        .getByRole("button", { name: /^Notas/ })
        .first()
        .click();
    } else {
      await openInTree(page, "Libros");
      await page.locator(".sidebar .page-row").getByText("Notas").click();
    }
    const part = page.locator('[data-block="d1"] .fault');
    await expect(part).toContainText("Esta parte ha fallado");
    await expect(failed(page)).toHaveCount(1);
    await expect(line(page, "a")).toHaveText("Hola, qué tal");
    await line(page, "z").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" feliz", { delay: 40 });
    await expect.poll(() => saved(page, "a")).toBe("Hola, qué tal");
    await expect.poll(() => saved(page, "z")).toBe("Final feliz");
    // Another tab changes what it shows meanwhile: drawn again, it is of now.
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela, segunda" } });
    // Still broken it says so again, with the keyboard where it was.
    await again(page).focus();
    await page.keyboard.press("Enter");
    await expect(again(page)).toBeFocused();
    await breakDrawing(page, null);
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-block="d1"] .db')).toContainText("Rayuela, segunda");
    await expect(failed(page)).toHaveCount(0);
    await expect(page.locator('[data-block="d1"] > :focus')).toHaveCount(1);
  });

test("I-50 · a row's panel that fails keeps the table and its own way to close; a part of it that fails, the text being written", async ({
  page,
}) => {
  expectFaults(page);
  await openApp(page, "/?still", { rayuelaBody: "Acta\n" });
  await openInTree(page, "Libros");
  const side = page.locator(".row-side");
  const row = (id: string) => page.locator(`.main .db [data-row="${id}"] .db-title-open`);
  await breakDrawing(page, "row-doc");
  await row("r1").click();
  await expect(side.locator(".fault")).toBeVisible();
  await expect(row("r1")).toBeVisible();
  await side.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(side).toHaveCount(0);
  await breakDrawing(page, null);
  await row("r1").click();
  const text = side.locator(".doc-blocks .blk-input").first();
  await text.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" del lunes", { delay: 40 });
  // A property that fails as its list opens: the text is as it was, and goes on.
  await breakDrawing(page, "pop-box");
  await side.locator(".row-prop-value button").first().click();
  await expect(side.locator(".row-prop .fault")).toHaveCount(1);
  await text.click();
  await page.keyboard.press("End");
  await page.keyboard.type(", firmada", { delay: 40 });
  await expect(text).toHaveText("Acta del lunes, firmada");
  await expect(failed(page)).toHaveCount(1);
  await expect
    .poll(async () => (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body)
    .toContain("Acta del lunes, firmada");
});

test("I-50 · a row's sheet that fails on the phone is closed, and its text under it goes on (phone)", async ({
  page,
}) => {
  expectFaults(page);
  await page.setViewportSize(PHONE);
  await openApp(page, "/?still");
  await page.getByRole("button", { name: "Páginas" }).click();
  await page.locator(".m-item-main", { hasText: "Libros" }).click();
  const row = page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main");
  await row.click();
  const text = page.locator(".doc-blocks .blk-input").first();
  await expect(text).toBeVisible();
  await breakDrawing(page, "row-props");
  await page.getByRole("button", { name: "Propiedades" }).click();
  await expect(failed(page)).toHaveCount(1);
  await page.locator(".m-bottom-sheet").getByRole("button", { name: "Cerrar" }).click();
  await expect(failed(page)).toHaveCount(0);
  await expect(text).toBeVisible();
  await breakDrawing(page, null);
  await page.getByRole("button", { name: "Propiedades" }).click();
  await expect(page.locator(".m-bottom-sheet .row-props")).toBeVisible();
});

test("I-50 · an answer half written in a card of the Bandeja is there when the card is drawn again, and is sent; the whole panel that fails is closed", async ({
  page,
}) => {
  expectFaults(page);
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [] }],
      "GET api/agent/requests": [REQUESTS],
      "POST api/agent/requests/:id/answer": [DONE],
    },
  });
  const top = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await top.click();
  const card = page.locator(".inbox-panel .request-card", { hasText: "34,99" });
  await card.getByRole("textbox").pressSequentially("Un libro", { delay: 40 });
  // The server refuses it, and what says so fails.
  await fault(page, { on: "POST api/agent/requests", status: 500 });
  await breakDrawing(page, "decide-error");
  await card.getByRole("button", { name: "Enviar" }).click();
  await expect(failed(page)).toHaveCount(1);
  await expect(page.locator(".inbox-panel .request-card")).toHaveCount(3);
  await fault(page, null);
  await breakDrawing(page, null);
  await again(page)
    .click({ timeout: 2_000 })
    .catch(() => undefined);
  await expect(card.getByRole("textbox")).toHaveValue("Un libro");
  await card.getByRole("button", { name: "Enviar" }).click();
  await expect(card).toHaveCount(0);
  // The panel itself.
  await page.keyboard.press("Escape");
  await expect(page.locator(".inbox-panel")).toHaveCount(0);
  await breakDrawing(page, "inbox-panel");
  await top.click();
  await expect(failed(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(failed(page)).toHaveCount(0);
  await breakDrawing(page, null);
  await top.click();
  await expect(page.locator(".inbox-panel")).toBeVisible();
});

test("I-50 · a field of a form that fails leaves what the others hold, and it is sent with them", async ({
  page,
}) => {
  expectFaults(page);
  await openApp(page, "/?still");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("12,50");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  // The list it opens as it is typed in.
  await breakDrawing(page, "options");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await expect(panel.locator(".fault")).toHaveCount(1);
  await expect(panel.getByLabel("Importe")).toHaveValue("12,50");
  await breakDrawing(page, null);
  await again(page).click();
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("ArrowDown");
  await category.press("ArrowUp");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel).toHaveCount(0);
  const sent = (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  expect(sent).toHaveLength(1);
  expect(JSON.parse(sent[0]!.split(" ").slice(2).join(" ")).values.amount).toBe(12.5);
});

for (const size of [undefined, PHONE])
  test(`I-50 · a card of the Bandeja that fails leaves the others to be answered${size ? " (phone)" : ""}`, async ({
    page,
  }) => {
    expectFaults(page);
    if (size) await page.setViewportSize(size);
    await openApp(page, "/?still", {
      agenda: true,
      agent: {
        "GET api/agent/proposals": [{ proposals: [CARD_EVENT, { ...CARD_EVENT, id: "c8" }] }],
        "POST api/agent/proposals/:id/accept": [DONE],
      },
    } as Options);
    const open = size
      ? page.locator(".m-tabs").getByRole("button", { name: /^Bandeja/ })
      : page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
    await open.click();
    await expect(page.getByRole("button", { name: "Aceptar" })).toHaveCount(2);
    // «Corregir» of the first one fails as it opens.
    await breakDrawing(page, "inbox-correct");
    await page.getByRole("button", { name: "Corregir" }).first().click();
    await expect(failed(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Aceptar" }).click();
    await expect
      .poll(async () =>
        (await recorded(page)).requests.some((r) =>
          r.startsWith("POST api/agent/proposals/c8/accept"),
        ),
      )
      .toBe(true);
    // With what the server says next it is drawn again by itself, or else as it is asked for.
    await breakDrawing(page, null);
    await again(page)
      .click({ timeout: 2_000 })
      .catch(() => undefined);
    await expect(page.getByRole("button", { name: "Corregir" })).toHaveCount(1);
    await expect(failed(page)).toHaveCount(0);
  });

test("I-50 · a desktop widget whose card fails says so and keeps its menu", async ({ page }) => {
  expectFaults(page);
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  await expect(page.locator(".widget .card-title")).toHaveText("Gasto por mes");
  // Its period is chosen: the card is drawn with another class.
  await breakDrawing(page, "controls-open");
  await page.locator(".widget").hover();
  await page.locator(".card-controls").getByRole("button", { name: "Periodo" }).click();
  await expect(failed(page)).toContainText("Esta parte ha fallado");
  await failed(page).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Abrir en Boni" })).toBeVisible();
  await page.keyboard.press("Escape");
  await breakDrawing(page, null);
  await again(page).click();
  await expect(page.locator(".widget .card-title")).toHaveText("Gasto por mes");
});

test("I-50 · a dialog that fails is closed with Esc, and the screen under it goes on", async ({
  page,
}) => {
  expectFaults(page);
  await openApp(page, "/?still", NOTES);
  await line(page, "a").click();
  await breakDrawing(page, "modal");
  await page.keyboard.press("Control+,");
  await expect(failed(page)).toBeVisible();
  await expect(again(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(failed(page).getByRole("button", { name: "Cerrar" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(failed(page)).toHaveCount(0);
  // The keyboard is where it was: the text goes on.
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect.poll(() => saved(page, "a")).toBe("Hola!");
  // Boni's window too, which is always there: closed, it opens again.
  await breakDrawing(page, "boni-window");
  await page.keyboard.press("Control+e");
  await expect(failed(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(failed(page)).toHaveCount(0);
  await breakDrawing(page, null);
  await page.keyboard.press("Control+e");
  await expect(page.locator(".boni-window")).toBeVisible();
});

for (const [language, whole, reload] of [
  ["es", "Algo ha fallado y Boni no puede seguir.", "Volver a cargar"],
  ["en", "Something failed and Boni can't go on.", "Reload"],
] as const)
  test(`I-50 · a fault above every part is never a blank window: it says so and loads again (${language})`, async ({
    page,
  }) => {
    expectFaults(page);
    await openApp(page, "/?still", { ...NOTES, language, sharedPages: true });
    await expect(page.locator(".sidebar")).toBeVisible();
    // The frame of the window itself, as a line is being written: its class changes as the sidebar folds.
    await breakDrawing(page, "app no-sidebar");
    await line(page, "a").click();
    await page.keyboard.press("End");
    await page.keyboard.type(", qué tal");
    await page.setViewportSize({ width: 800, height: 800 });
    await expect(page.locator(".stopped")).toContainText(whole);
    // What was typed is sent all the same, and is there.
    await expect.poll(() => saved(page, "a")).toBe("Hola, qué tal");
    await page.getByRole("button", { name: reload }).click();
    await expect(line(page, "a")).toHaveText("Hola, qué tal");
    await expect(page.locator(".stopped")).toHaveCount(0);
  });

test("I-50 · a part that failed says so in English too, at a phone's size", async ({ page }) => {
  expectFaults(page);
  await page.setViewportSize(PHONE);
  await openApp(page, "/?still", { ...NOTES, language: "en" });
  await page.getByRole("button", { name: "Pages" }).click();
  await breakDrawing(page, "db");
  await page
    .getByRole("button", { name: /^Notas/ })
    .first()
    .click();
  await expect(failed(page)).toContainText("This part failed");
  const retry = failed(page).getByRole("button", { name: "Try again" });
  await expect(retry).toHaveCSS("min-height", "44px");
  await breakDrawing(page, null);
  await retry.click({ timeout: 2_000 }).catch(() => undefined);
  await expect(failed(page)).toHaveCount(0);
  await expect(line(page, "a")).toHaveText("Hola");
});

test("I-50 · a window that cannot start says so, with «Volver a cargar»", async ({ page }) => {
  expectFaults(page);
  await page.addInitScript(() => {
    let shell: { getSettings: () => Promise<unknown> } | undefined;
    const refuse = !sessionStorage.getItem("started");
    sessionStorage.setItem("started", "1");
    Object.defineProperty(window, "boniDesktop", {
      get: () => shell,
      set: (v) => {
        shell = refuse ? { ...v, getSettings: () => Promise.reject(new Error("no answer")) } : v;
      },
    });
  });
  await openApp(page, "/?still");
  await expect(page.locator(".stopped")).toBeVisible();
  await page.getByRole("button", { name: "Volver a cargar" }).click();
  await expect(page.locator(".sidebar")).toBeVisible();
});
