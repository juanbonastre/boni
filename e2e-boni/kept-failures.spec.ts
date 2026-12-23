import { expect, type Page, test } from "@playwright/test";
import { CARD_EVENT, MODELS, MODELS_LIST } from "./agent-scenarios.ts";
import {
  elsewhere,
  type FakePage,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
} from "./fixtures.ts";

/**
 * What the screens of kept-text.spec.ts and kept-tables.spec.ts do when it goes wrong (task 217, T-27): the server
 * refuses it, there is no network, the page is loaded again halfway, and the same on a phone and in English.
 */
const REFUSED = { status: 500, error: "disk" };
const OFFLINE = { cutAfter: 0 };
const toast = (page: Page) => page.locator(".toast");
const rows = (page: Page) => page.locator(".db-table tbody tr");
const head = (page: Page) => page.locator(".db-head");
const NOTES: FakePage[] = [
  {
    id: "p1",
    title: "Notas",
    spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Acta" }] },
  },
];
async function books(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await page
    .locator(".sidebar")
    .getByRole("list", { name: /^(Páginas|Pages)$/ })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await expect(rows(page)).toHaveCount(3);
}
const drop = (page: Page, name: string) =>
  page.evaluate((n) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(20)], n));
    const at = document.querySelector(".doc-blocks .blk") as HTMLElement;
    const r = at.getBoundingClientRect();
    const init = { dataTransfer: data, bubbles: true, cancelable: true };
    at.dispatchEvent(new DragEvent("drop", { ...init, clientX: r.x + 20, clientY: r.y + 5 }));
  }, name);

for (const [what, way] of [
  ["the server refuses it", REFUSED],
  ["no network", OFFLINE],
] as const) {
  test(`task 217 · ${what}: «Nuevo» makes no row and says so, and the next press makes one`, async ({
    page,
  }) => {
    await books(page);
    const make = head(page).getByRole("button", { name: "Nuevo" });
    await fault(page, { on: "POST api/data/types/t_libro/rows", ...way });
    await make.click();
    await expect(toast(page)).toContainText("No se pudo guardar el cambio");
    await expect(rows(page)).toHaveCount(3);
    await fault(page, null);
    await make.click();
    await expect(rows(page)).toHaveCount(4);
  });

  test(`task 217 · ${what}: a new view says it was not saved and stays on the screen; the next change saves both`, async ({
    page,
  }) => {
    await books(page);
    const add = async (name: string) => {
      await head(page).getByRole("button", { name: "Añadir vista" }).click();
      await page
        .getByRole("dialog", { name: "Añadir vista" })
        .getByRole("button", { name })
        .click();
    };
    await fault(page, { on: "PUT api/data/types/t_libro/row-ui", ...way });
    await add("Tablero");
    await expect(toast(page)).toContainText("No se pudo guardar el cambio");
    await expect(head(page).getByRole("tab", { name: "Tablero" })).toBeVisible();
    await fault(page, null);
    await add("Lista");
    await expect
      .poll(async () =>
        (
          (await elsewhere(page, "PUT", "api/data/types/t_libro/row-ui", {})).body.views as
            | { name: string }[]
            | undefined
        )?.map((v) => v.name),
      )
      .toEqual(["Tabla", "Tablero", "Lista"]);
  });

  test(`task 217 · ${what}: a deleted column that cannot come back leaves what was typed in the notice`, async ({
    page,
  }) => {
    await books(page);
    await rows(page).first().locator("td").nth(3).locator(".db-cell").click();
    await page.locator("input.db-input").fill("712");
    await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_paginas");
    await page.locator("input.db-input").press("Enter");
    const notice = page.getByTestId("stale-notice");
    const restore = notice.getByRole("button", { name: "Restaurar" });
    await fault(page, { on: "POST api/data/types/t_libro/fields/f_paginas/restore", ...way });
    await restore.click();
    await expect(toast(page)).toBeVisible();
    await expect(notice).toContainText("Columna borrada · Páginas: 712");
    await fault(page, null);
    await restore.click();
    await expect(notice).toHaveCount(0);
    await expect
      .poll(async () => (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.values)
      .toMatchObject({ f_paginas: 712 });
  });

  test(`task 217 · ${what}: the budget and a conversation's name stay as typed, open, with why`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", {
      agent: {
        "GET api/agent/models": [MODELS],
        "GET api/agent/models/list": [MODELS_LIST],
        "GET api/agent/conversations": [
          { conversations: [{ id: "k_1", title: "Hoy", model: "", last: 1761900000000 }] },
        ],
      },
    });
    await page.getByRole("button", { name: /^Conversación/ }).click();
    await fault(page, { on: "PUT api/agent/conversations/k_1", ...way });
    const rename = page.locator(".chat-list").getByRole("textbox", { name: "Cambiar el nombre" });
    await page.locator(".chat-item").hover();
    await page.locator(".chat-item").getByRole("button", { name: "Cambiar el nombre" }).click();
    await rename.fill("Lista de lecturas");
    await rename.press("Enter");
    await expect(toast(page)).toBeVisible();
    await expect(rename).toHaveValue("Lista de lecturas");
    await rename.press("Escape");
    await expect(page.locator(".chat-item")).toContainText("Hoy");

    await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
    await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
    await page.getByRole("button", { name: "Cambiar el presupuesto" }).click();
    await fault(page, { on: "PUT api/agent/models/budget", ...way });
    const month = page.getByRole("textbox", { name: "Al mes (€)" });
    await month.fill("25");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(toast(page)).toBeVisible();
    await expect(month).toHaveValue("25");
  });
}

test("task 217 · the server refuses a file: the notice says that, not that there is no connection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: NOTES });
  await openInTree(page, "Notas");
  await fault(page, { on: "POST api/data/files", ...REFUSED });
  await drop(page, "nota.txt");
  await expect(toast(page)).toContainText("No se guardó «nota.txt» (algo falló al guardarlo)");
  await expect(toast(page).getByRole("button", { name: "Reintentar" })).toHaveCount(0);
});

test("task 217 · loading the page again with a proposal half corrected asks first, on any screen; decided, it asks nothing", async ({
  page,
}) => {
  await inBrowser(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }],
      "POST api/agent/proposals/:id/reject": [{}],
    },
  });
  const inbox = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await inbox.click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  await card.getByRole("textbox", { name: "Título" }).fill("Otro título");
  // The panel closed: what was corrected waits, and so does the question.
  await inbox.click();
  await expect(card).toHaveCount(0);
  const question = page.waitForEvent("dialog");
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await inbox.click();
  await expect(card.getByRole("textbox", { name: "Título" })).toHaveValue("Otro título");
  await card.getByRole("button", { name: "Rechazar" }).click();
  await expect(card).toHaveCount(0);
  let asked = 0;
  page.on("dialog", (d) => {
    asked++;
    void d.accept();
  });
  await page.reload();
  await expect(page.locator(".app")).toBeVisible();
  expect(asked).toBe(0);
});

/** Loads the page again and stays when the browser asks; nothing asked fails the test. */
async function reloadAsked(page: Page) {
  const question = page.waitForEvent("dialog", { timeout: 5000 });
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
}
test("task 217 · loading the page again asks first with a budget or a chart half changed, and with a note over its limit on any screen", async ({
  page,
}) => {
  await inBrowser(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta",
    agent: { "GET api/agent/models": [MODELS], "GET api/agent/models/list": [MODELS_LIST] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await page.getByRole("button", { name: "Cambiar el presupuesto" }).click();
  await page.getByRole("textbox", { name: "Al mes (€)" }).fill("25");
  await reloadAsked(page);
  await expect(page.getByRole("textbox", { name: "Al mes (€)" })).toHaveValue("25");
  await page.locator(".models-form").getByRole("button", { name: "Cancelar" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);

  const chart = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" }).first();
  await chart.hover();
  await chart.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: /^Editar…/ }).click();
  const title = page.locator(".editor-form .title-input");
  await title.fill("Otro título");
  await reloadAsked(page);
  await expect(title).toHaveValue("Otro título");
  // More than a title takes, pasted: what did not fit is said.
  await title.fill("");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((t) => navigator.clipboard.writeText(t), "n".repeat(100));
  await title.press("Control+V");
  await expect(title).toHaveValue("n".repeat(80));
  await expect(toast(page)).toContainText("Texto cortado: aquí caben 80 caracteres");
  await page.locator(".side-panel").getByRole("button", { name: "Cancelar" }).click();

  await openInTree(page, "Libros");
  await rows(page).first().locator(".db-title-open").click();
  await page.locator(".row-doc .blk-input").first().click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", `${"Palabra tras palabra. ".repeat(100)}\n\n`.repeat(460));
    (document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(page.locator(".row-unsaved")).toBeVisible();
  await openInTree(page, "Gastos");
  await expect(page.locator(".row-unsaved")).toHaveCount(0);
  await reloadAsked(page);
});

test("task 217 · a message over the limit is still there after loading the page again", async ({
  page,
}) => {
  await inBrowser(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  const box = page.locator(".chat-composer textarea");
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const text = "Lee esto. ".repeat(850);
  await box.fill(text);
  await expect(page.locator(".over-limit-count")).toBeVisible();
  // Past the moment a burst of keys waits before it is kept (store.ts).
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(localStorage).includes("Lee esto. Lee esto.")))
    .toBe(true);
  await page.reload();
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await expect(box).toHaveValue(text);
});

test("task 217 · in English: a name too long, a file, a deleted column and the budget say it in English", async ({
  page,
}) => {
  await books(page, {
    language: "en",
    pages: NOTES,
    agent: { "GET api/agent/models": [MODELS], "GET api/agent/models/list": [MODELS_LIST] },
  });
  await rows(page).first().locator("td").nth(3).locator(".db-cell").click();
  await page.locator("input.db-input").fill("712");
  await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_paginas");
  await page.locator("input.db-input").press("Enter");
  await expect(page.getByTestId("stale-notice")).toContainText("Column deleted · Páginas: 712");
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: "Notas", exact: true })
    .click();
  await fault(page, { on: "POST api/data/files", ...OFFLINE });
  await drop(page, "note.txt");
  await expect(toast(page)).toContainText("Not saved: “note.txt” (there is no connection).");
  await expect(toast(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await page.locator(".doc-title").click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((t) => navigator.clipboard.writeText(t), "n".repeat(300));
  await page.keyboard.press("Control+v");
  await expect(page.locator(".doc-unsaved")).toHaveText(
    "Not saved: the name is over 120 characters",
  );
  await page.locator(".sidebar").getByRole("button", { name: "Settings" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Models" }).click();
  await page.getByRole("button", { name: "Change the budget" }).click();
  await page.getByRole("textbox", { name: "Per month (€)" }).fill("20000");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".models-form .field-error")).toContainText("From €0 to €10,000");
  await page.locator(".models-items .models-item").first().click();
  const tags = page.getByRole("region", { name: "Tags" });
  await tags.getByRole("combobox").fill("barato");
  await tags.getByRole("button", { name: "Add tag" }).click();
  await expect(tags.page().locator(".modal")).toContainText("It already has the tag “Barato”");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
  await page.getByRole("button", { name: /^Conversation/ }).click();
  await page.locator(".chat-composer textarea").fill("Read this. ".repeat(800));
  await expect(page.locator(".over-limit-count")).toHaveText("8,799 of 8,000 characters");
});

test("task 217 · on a phone: a long message says how long it is, and a deleted column's notice fits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openApp(page, "/?still", { pages: NOTES });
  const tab = (name: string) => page.locator(".m-tabs").getByRole("button", { name });
  await tab("Boni").click();
  const box = page.locator(".chat-composer textarea");
  await box.fill("Lee esto. ".repeat(850));
  const count = page.locator(".over-limit-count");
  await expect(count).toHaveText("8499 de 8000 caracteres");
  const seen = await count.boundingBox();
  expect((seen?.x ?? 0) + (seen?.width ?? 999)).toBeLessThanOrEqual(412);
  // The bar below gives its room to what is being written.
  await box.blur();
  await tab("Páginas").click();
  await page.locator(".m-item-main", { hasText: "Libros" }).click();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").click();
  await page.locator(".m-row-chips .m-chip").last().click();
  await page
    .locator(".m-bottom-sheet .row-prop")
    .filter({ has: page.locator(".row-prop-name", { hasText: "Páginas" }) })
    .locator(".db-cell")
    .click();
  await page.locator("input.db-input").fill("712");
  await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_paginas");
  await page.locator("input.db-input").press("Enter");
  const notice = page.getByTestId("stale-notice");
  await expect(notice).toContainText("Columna borrada · Páginas: 712");
  const at = await notice.boundingBox();
  expect((at?.x ?? 0) + (at?.width ?? 999)).toBeLessThanOrEqual(412);
  // A page's text: lines pasted are a block each, and a file that cannot be kept is said.
  await page.keyboard.press("Escape");
  await expect(page.locator(".m-bottom-sheet")).toHaveCount(0);
  await tab("Páginas").click();
  await page.locator(".m-item-main", { hasText: "Notas" }).click();
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", " uno\ndos\ntres");
    (document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  await expect(page.locator(".doc-blocks .blk")).toHaveCount(3);
  await fault(page, { on: "POST api/data/files", ...OFFLINE });
  await drop(page, "nota.txt");
  await expect(toast(page)).toContainText("No se guardó «nota.txt» (no hay conexión)");
});
