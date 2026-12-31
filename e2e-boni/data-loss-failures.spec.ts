import { expect, type Locator, type Page, test } from "@playwright/test";
import { CARD_BOOK, CARD_EVENT, DONE } from "./agent-scenarios.ts";
import { AUTOMATIONS, BEFORE, CHAIN, head, nameBox, openCanvas, saved } from "./automations-kit.ts";
import {
  EXAMPLES,
  elsewhere,
  emit,
  type FakePage,
  fault,
  inBrowser,
  type Options,
  openApp,
  recorded,
} from "./fixtures.ts";

/**
 * What can go wrong in each screen of task 211 (docs/agents/conformance.md, T-27) that its other specs do not make
 * happen: the server refuses, there is no connection or no answer, another tab was faster, the page is loaded again
 * halfway, the keys, Undo when something changed since, a phone and English.
 */
const CUT = 400;
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: /^(Deshacer|Undo)$/ });
const asked = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const bodies = (page: Page, start: string) =>
  page.evaluate(
    (st) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
        b.startsWith(st),
      ),
    start,
  );
const focused = (l: Locator) => expect(l).toBeFocused();

/** Loads the page again and answers the browser's question by staying; nothing asked fails the test. */
async function reloadAsked(page: Page) {
  const question = page.waitForEvent("dialog");
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
}

// ---------- a collection's table and a row's page ----------
const inTree = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: /^(Páginas|Pages)$/ })
    .getByRole("button", { name, exact: true });
async function books(page: Page, opts: Options = {}, url = "/?still") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, url, opts);
  await inTree(page, "Libros").click();
  await expect(tableRows(page)).toHaveCount(3);
}
const tableRows = (page: Page) => page.locator(".db-table tbody tr");
const line = (page: Page, title: string) =>
  tableRows(page).filter({ has: page.locator("td.is-title", { hasText: title }) });
const pagesOf = (page: Page, title: string) => line(page, title).locator("td").nth(3);
const editor = (page: Page) => page.locator("input.db-input");
async function write(page: Page, cell: Locator, text: string, key = "Enter") {
  await cell.locator(".db-cell").click();
  await editor(page).fill(text);
  if (key) await editor(page).press(key);
}
const book = async (page: Page, id = "r1") =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<string, unknown>;
const notice = (page: Page) => page.getByTestId("stale-notice");
const rowTitle = (page: Page) => page.locator(".row-doc .doc-title");
/** A property of the row's page, its list open. */
async function property(page: Page, name: string) {
  const list = page.locator(".row-doc .row-props-toggle").first();
  if ((await list.getAttribute("aria-expanded")) === "false") await list.click();
  return page
    .locator(".row-prop")
    .filter({ has: page.locator(".row-prop-name", { hasText: name }) });
}
/** «Rayuela»'s number changed elsewhere to 700 and here to 612: the notice has it. */
async function conflict(page: Page) {
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 700 } });
  await write(page, pagesOf(page, "Rayuela"), "612");
  await expect(notice(page)).toContainText("Páginas: 612");
}

// ---------- «Papelera» ----------
const bin = (page: Page) => page.getByRole("dialog", { name: /^(Papelera|Trash)$/ });
const openBin = (page: Page, name = "Papelera") =>
  page.locator(".sidebar").getByRole("button", { name }).click();
const boxOf = (page: Page, name: string) =>
  page.locator(".db-table").getByRole("checkbox", { name: `Seleccionar: ${name}`, exact: true });
const CHATS = [{ id: "k_1", title: "Viaje a Lisboa", model: "", last: 1761900000000 }];
const WITH_CHAT = { "GET api/agent/conversations": [{ conversations: CHATS }] };
const FILES: Options = {
  images: { count: 2 },
  filesInTree: true,
  pages: [
    {
      id: "obra",
      title: "Obra",
      spec: {
        version: 1,
        blocks: [{ id: "b1", type: "file", file: "i1", name: "foto-01.png" }],
      },
    },
  ],
};
const chat = (page: Page) => page.locator(".chat-item").filter({ hasText: "Viaje a Lisboa" });

test("task 211 · «Papelera»: the server refuses a restore, a conversation's delete and the count of a file's pages: nothing goes, and it is said", async ({
  page,
}) => {
  await books(page, { ...FILES, agent: WITH_CHAT });
  await boxOf(page, "Ficciones").check({ force: true });
  await page.keyboard.press("Delete");
  await expect(tableRows(page)).toHaveCount(2);
  await openBin(page);
  const item = bin(page).locator(".find-row");
  await fault(page, { on: "POST api/data/rows/r2/restore", status: 500, error: "disk" });
  await item.getByRole("button", { name: "Restaurar" }).click();
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(item).toContainText("Ficciones");
  await fault(page, null);
  await item.getByRole("button", { name: "Restaurar" }).click();
  await expect(item).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(line(page, "Ficciones")).toHaveCount(1);

  // Not known in how many pages it is: the file is not deleted.
  await inTree(page, "Archivos").click();
  await fault(page, { on: "POST api/data/files/uses", status: 500, error: "disk" });
  await boxOf(page, "foto-01.png").check({ force: true });
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(boxOf(page, "foto-01.png")).toBeChecked();
  expect(await asked(page, "DELETE api/data/rows/i1")).toEqual([]);

  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await fault(page, { on: "DELETE api/agent/conversations/k_1", status: 500, error: "disk" });
  await chat(page).hover();
  await chat(page).getByRole("button", { name: "Eliminar" }).click();
  await expect.poll(() => asked(page, "DELETE api/agent/conversations/k_1")).toHaveLength(1);
  await expect(toast(page)).not.toContainText("en la papelera");
  await expect(chat(page)).toHaveCount(1);
});

test("task 211 · «Papelera»: no connection to open it, and a restore and a conversation's delete that are never answered: all stays, and goes once it is back", async ({
  page,
}) => {
  await books(page, { agent: WITH_CHAT });
  await boxOf(page, "Ficciones").check({ force: true });
  await page.keyboard.press("Delete");
  await expect(tableRows(page)).toHaveCount(2);
  await fault(page, { on: "GET api/pages-trash" });
  await openBin(page);
  await expect(toast(page)).toContainText("No se pudo abrir la página");
  await expect(bin(page)).toHaveCount(0);
  await fault(page, null);
  await openBin(page);
  const item = bin(page).locator(".find-row");
  await fault(page, { on: "POST api/data/rows/r2/restore", cutAfter: CUT });
  await item.getByRole("button", { name: "Restaurar" }).click();
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(item).toContainText("Ficciones");
  await fault(page, null);
  await item.getByRole("button", { name: "Restaurar" }).click();
  await expect(item).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(line(page, "Ficciones")).toHaveCount(1);
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await fault(page, { on: "DELETE api/agent/conversations/k_1", cutAfter: CUT });
  await chat(page).hover();
  await chat(page).getByRole("button", { name: "Eliminar" }).click();
  await expect(toast(page)).toContainText("Sin conexión");
  await expect(chat(page)).toHaveCount(1);
});

test("task 211 · a file in use whose deletion is refused or cut after «Borrar» stays, and a conversation whose «Deshacer» does not arrive is still in «Papelera»", async ({
  page,
}) => {
  await books(page, { ...FILES, agent: WITH_CHAT });
  await inTree(page, "Archivos").click();
  const ask = page.getByRole("dialog", { name: "Fichero en uso" });
  await boxOf(page, "foto-01.png").check({ force: true });
  // The question itself with no connection: how many pages is not known, and nothing is deleted.
  await fault(page, { on: "POST api/data/files/uses", cutAfter: CUT });
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(ask).toHaveCount(0);
  for (const way of [{ status: 500, error: "disk" }, { cutAfter: CUT }]) {
    // The notice before says the same: the one of this deletion is another.
    await toast(page).evaluate((el) => el.setAttribute("data-old", ""));
    await fault(page, { on: "DELETE api/data/rows/i1", ...way });
    await page.keyboard.press("Delete");
    await ask.getByRole("button", { name: "Borrar" }).click();
    await expect(page.locator(".toast:not([data-old])")).toContainText(
      "No se pudo guardar el cambio",
    );
    await expect(boxOf(page, "foto-01.png")).toHaveCount(1);
  }
  expect(await asked(page, "DELETE api/data/rows/i1")).toHaveLength(2);

  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  for (const way of [{ status: 500, error: "disk" }, {}]) {
    await fault(page, null);
    await chat(page).hover();
    await chat(page).getByRole("button", { name: "Eliminar" }).click();
    await expect(toast(page)).toContainText("Conversación en la papelera");
    await fault(page, { on: "POST api/agent/conversations/k_1/restore", ...way });
    await undo(page).click();
    await expect(toast(page)).not.toContainText("Conversación en la papelera");
    await expect(toast(page)).toContainText(/\S/);
    await expect(chat(page)).toHaveCount(0);
    await fault(page, null);
    await openBin(page);
    await bin(page)
      .locator(".find-row")
      .filter({ hasText: "Viaje a Lisboa" })
      .getByRole("button", { name: "Restaurar" })
      .click();
    await expect(toast(page)).toHaveText("Conversación restaurada");
    await page.keyboard.press("Escape");
    await expect(chat(page)).toHaveCount(1);
  }
});

test("task 211 · «Papelera»: a conversation deleted with a message half written, and the page loaded again: the message is there when it is opened", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still", {
    agent: {
      ...WITH_CHAT,
      "GET api/agent/conversations/k_1": [{ conversation: CHATS[0], turns: [] }],
    },
  });
  const open = async () => {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: /^Conversación/ })
      .click();
    await chat(page).getByRole("button", { name: "Viaje a Lisboa" }).click();
  };
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await open();
  await box.fill("y si llueve");
  await chat(page).hover();
  await chat(page).getByRole("button", { name: "Eliminar" }).click();
  await expect(chat(page)).toHaveCount(0);
  await expect(box).toHaveValue("");
  // The fake's server starts again with the page: the conversation is back, as after «Restaurar».
  await page.reload();
  await open();
  await expect(box).toHaveValue("y si llueve");
});

test("task 211 · «Papelera»: over fifty, the first fifty and «Cargar más» brings the rest", async ({
  page,
}) => {
  await books(page);
  for (let i = 0; i < 53; i++) {
    const made = await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
      values: { f_titulo: `Libro ${i}` },
    });
    await elsewhere(page, "DELETE", `api/data/rows/${made.body.row.id}`);
  }
  await openBin(page);
  const items = bin(page).locator(".find-row");
  const more = bin(page).getByRole("button", { name: "Cargar más" });
  await expect(items).toHaveCount(50);
  await more.click();
  await expect(items).toHaveCount(53);
  await expect(more).toHaveCount(0);
  await expect(items.last()).toContainText("Libro 0");
});

test("task 211 · «Papelera» and the file-in-use dialog: Tab stays inside, Esc changes nothing and the focus goes back where it was", async ({
  page,
}) => {
  await books(page, FILES);
  await elsewhere(page, "DELETE", "api/data/rows/r2");
  await openBin(page);
  const close = bin(page).getByRole("button", { name: "Cerrar" });
  const restore = bin(page).getByRole("button", { name: "Restaurar" });
  const empty = bin(page).getByRole("button", { name: "Vaciar" });
  const forever = bin(page).getByRole("button", { name: "Borrar para siempre" });
  await focused(bin(page));
  for (const next of [empty, close, restore, forever, empty]) {
    await page.keyboard.press("Tab");
    await focused(next);
  }
  await page.keyboard.press("Shift+Tab");
  await focused(forever);
  await page.keyboard.press("Escape");
  await expect(bin(page)).toHaveCount(0);
  await focused(page.locator(".sidebar").getByRole("button", { name: "Papelera" }));
  expect(await asked(page, "POST api/data/rows/r2/restore")).toEqual([]);

  await inTree(page, "Archivos").click();
  await boxOf(page, "foto-01.png").check({ force: true });
  await focused(boxOf(page, "foto-01.png"));
  await page.keyboard.press("Delete");
  const ask = page.getByRole("dialog", { name: "Fichero en uso" });
  const cancel = ask.locator(".modal-actions").getByRole("button", { name: "Cancelar" });
  // The one that keeps the file: an Enter pressed at once deletes nothing.
  await focused(cancel);
  await page.keyboard.press("Tab");
  await focused(ask.getByRole("button", { name: "Borrar" }));
  await page.keyboard.press("Tab");
  await focused(ask.locator(".modal-head button"));
  await page.keyboard.press("Tab");
  await focused(cancel);
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await focused(boxOf(page, "foto-01.png"));
  expect(await asked(page, "DELETE api/data/rows/i1")).toEqual([]);
});

test("task 211 · «Papelera»: something restored in another tab meanwhile: «Restaurar» and «Deshacer» bring back the rest and keep what was changed there", async ({
  page,
}) => {
  await books(page);
  const back = async () => {
    await elsewhere(page, "POST", "api/data/rows/r1/restore", {});
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
  };
  await boxOf(page, "Rayuela").check({ force: true });
  await boxOf(page, "Ficciones").check({ force: true });
  await page.keyboard.press("Delete");
  await expect(tableRows(page)).toHaveCount(1);
  await back();
  await undo(page).click();
  await expect(tableRows(page)).toHaveCount(3);
  await expect(line(page, "Rayuela A")).toHaveCount(1);
  await expect(line(page, "Ficciones")).toHaveCount(1);
  await expect(toast(page)).toHaveCount(0);

  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await openBin(page);
  const item = bin(page).locator(".find-row");
  await expect(item).toContainText("Rayuela A");
  await back();
  await item.getByRole("button", { name: "Restaurar" }).click();
  await expect(toast(page)).toHaveText("Elemento restaurado");
  await expect(item).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(line(page, "Rayuela A")).toHaveCount(1);
});

test("task 211 · «Papelera» in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en", agent: WITH_CHAT });
  await elsewhere(page, "DELETE", "api/pages/gastos");
  await elsewhere(page, "DELETE", "api/agent/conversations/k_1");
  await openBin(page, "Trash");
  const items = bin(page).locator(".find-row");
  await expect(items.locator(".trash-where")).toHaveText([
    /^Conversation · today, \d\d:\d\d$/i,
    /^Page · today, \d\d:\d\d$/i,
  ]);
  await items.first().getByRole("button", { name: "Restore" }).click();
  await expect(toast(page)).toHaveText("Conversation restored");
  await items.first().getByRole("button", { name: "Restore" }).click();
  await expect(toast(page)).toHaveText("Page restored");
  await expect(bin(page)).toContainText("The trash is empty.");
});

test("task 211 · a table's cell and a row's page: a server that fails keeps what was typed until it goes, one that refuses it says so; no connection and no answer the same", async ({
  page,
}) => {
  await books(page);
  const cell = pagesOf(page, "Rayuela");
  const PUT = "PUT api/data/rows/r1";
  // Refused: the value the server has comes back.
  await fault(page, { on: PUT, status: 400, error: "bad-value" });
  await write(page, cell, "611");
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(cell).toHaveText("600");
  // Failing, never answered, cut: it stays on the screen and goes once it can.
  const ways = [{ on: PUT, status: 500, error: "disk" }, { on: PUT, cutAfter: CUT }, { on: PUT }];
  for (const [i, way] of ways.entries()) {
    await fault(page, way);
    await write(page, cell, `${612 + i}`);
    await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
    await expect(cell).toHaveText(`${612 + i}`);
    expect((await book(page)).f_paginas).toBe(i ? 611 + i : 600);
    await fault(page, null);
    await emit(page, { type: "tick", minute: 1 });
    await expect.poll(async () => (await book(page)).f_paginas).toBe(612 + i);
  }
  // Its page: the title the same; refused, it is said and never left looking saved.
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect(rowTitle(page)).toHaveValue("Rayuela");
  // Never answered, and with no connection: it stays, and goes once it can.
  for (const [i, way] of [{ cutAfter: CUT }, {}].entries()) {
    await fault(page, { on: PUT, ...way });
    await rowTitle(page).fill(`Rayuela C${i}`);
    await rowTitle(page).press("Enter");
    await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
    await expect(rowTitle(page)).toHaveValue(`Rayuela C${i}`);
    await fault(page, null);
    await emit(page, { type: "tick", minute: 1 });
    await expect.poll(async () => (await book(page)).f_titulo).toBe(`Rayuela C${i}`);
  }
  await fault(page, { on: PUT, status: 400, error: "bad-value" });
  await rowTitle(page).fill("Rayuela B");
  await rowTitle(page).press("Enter");
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(rowTitle(page)).toHaveValue("Rayuela C1");
  expect((await book(page)).f_titulo).toBe("Rayuela C1");
});

test("task 211 · a table's cell and a row's page: Enter and Esc leave the focus on the value, Tab saves and goes on", async ({
  page,
}) => {
  await books(page);
  const cell = pagesOf(page, "Rayuela");
  await write(page, cell, "612");
  await focused(cell.locator(".db-cell"));
  await write(page, cell, "613", "Escape");
  await expect(cell).toHaveText("612");
  await focused(cell.locator(".db-cell"));
  await write(page, cell, "614", "Tab");
  await expect(cell).toHaveText("614");
  await focused(line(page, "Rayuela").locator("td").nth(4).locator("button").first());

  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  const prop = await property(page, "Páginas");
  await write(page, prop, "615", "Escape");
  await expect(prop.locator(".db-cell")).toHaveText("614");
  await focused(prop.locator(".db-cell"));
  await write(page, prop, "615", "Tab");
  await expect(prop.locator(".db-cell")).toHaveText("615");
  // Out of the title with Tab, it is saved too.
  await rowTitle(page).fill("Rayuela B");
  await rowTitle(page).press("Tab");
  await expect.poll(() => book(page)).toMatchObject({ f_paginas: 615, f_titulo: "Rayuela B" });
});

test("task 211 · a table's cell and a row's page loaded again halfway: a value that reads is kept and sent, one that does not is asked about first", async ({
  page,
}) => {
  await inBrowser(page);
  await books(page);
  // Never answered before the page goes: only the device has it.
  await fault(page, { on: "PUT api/data/rows/r1", cutAfter: 60_000 });
  await write(page, pagesOf(page, "Rayuela"), "612", "");
  await page.reload();
  await expect.poll(async () => (await book(page)).f_paginas).toBe(612);

  await inTree(page, "Libros").click();
  await write(page, pagesOf(page, "Rayuela"), "doce", "");
  await reloadAsked(page);
  await expect(editor(page)).toHaveValue("doce");
  await editor(page).press("Escape");

  const long = "x".repeat(10_001);
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await rowTitle(page).fill(long);
  await reloadAsked(page);
  await expect(rowTitle(page)).toHaveValue(long);
  // Taken back, nothing is asked: the page loads.
  await rowTitle(page).press("Escape");
  await page.reload();
  await expect(inTree(page, "Libros")).toBeVisible();
});

test("task 211 · a row's page: its title and a property changed in another tab are not written over by what is typed here", async ({
  page,
}) => {
  await books(page);
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await rowTitle(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" B");
  await elsewhere(page, "PUT", "api/data/rows/r1", {
    values: { f_titulo: "Rayuela A", f_paginas: 700 },
  });
  await page.keyboard.press("Enter");
  await expect(notice(page)).toContainText("Título: Rayuela B");
  await expect(rowTitle(page)).toHaveValue("Rayuela A");
  const prop = await property(page, "Páginas");
  await write(page, prop, "612");
  await expect(notice(page)).toHaveCount(2);
  await expect(prop.locator(".db-cell")).toHaveText("700");
  expect(await book(page)).toMatchObject({ f_titulo: "Rayuela A", f_paginas: 700 });
  await notice(page)
    .filter({ hasText: "Páginas: 612" })
    .getByRole("button", { name: "Sobrescribir" })
    .click();
  await expect(prop.locator(".db-cell")).toHaveText("612");
  await expect.poll(() => book(page)).toMatchObject({ f_titulo: "Rayuela A", f_paginas: 612 });
});

// ---------- the form «Apuntar gasto» ----------
async function expense(page: Page) {
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("Enter");
  return {
    panel,
    amount: panel.getByLabel("Importe"),
    save: () => panel.getByRole("button", { name: "Guardar" }).click(),
  };
}

test("task 211 · «Apuntar gasto»: refused by the server or over its limit, it says why and keeps what was typed", async ({
  page,
}) => {
  await openApp(page, "/?still", { action: "invalid" });
  const { panel, amount, save } = await expense(page);
  await amount.fill("100.001");
  await save();
  await expect(panel.locator(".field-error")).toHaveText("Demasiado alto");
  expect(await asked(page, "POST api/v1/actions")).toEqual([]);
  await panel.getByLabel("Concepto").fill("c".repeat(250));
  await expect(panel.getByLabel("Concepto")).toHaveValue("c".repeat(200));
  await amount.fill("2.500");
  await save();
  await expect(panel).toContainText("Pon un importe mayor que 0");
  await expect(amount).toHaveValue("2.500");
  await fault(page, { on: "POST api/v1/actions", status: 500, error: "disk" });
  await save();
  await expect.poll(() => asked(page, "POST api/v1/actions")).toHaveLength(2);
  await expect(panel).not.toContainText("Pon un importe mayor que 0");
  await expect(panel.locator(".form-error")).toBeVisible();
  await expect(amount).toHaveValue("2.500");
});

test("task 211 · «Apuntar gasto» on a computer's browser: a reload with something typed is asked about first, and Tab goes from field to field", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still");
  const { panel, amount } = await expense(page);
  await amount.fill("12,50");
  await reloadAsked(page);
  await expect(amount).toHaveValue("12,50");
  await amount.focus();
  await page.keyboard.press("Tab");
  await focused(panel.getByRole("radio", { name: "Efectivo" }));
  await page.keyboard.press("Shift+Tab");
  await focused(amount);
  // Esc closes a computer's panel, as its «×» does; nothing is sent.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(await asked(page, "POST api/v1/actions")).toEqual([]);
});

test("task 211 · «Apuntar gasto» on a computer's browser: a reload in the very moment of the first letter is asked about too", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const amount = page.locator(".side-panel").getByLabel("Importe");
  const question = page.waitForEvent("dialog", { timeout: 5000 });
  // Typed and loaded again with nothing in between, as a slow machine may do.
  void amount
    .evaluate((el: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, "12,50");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      location.reload();
    })
    .catch(() => undefined);
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(amount).toHaveValue("12,50");
});

// ---------- the notice of a tab that is behind ----------
test("task 211 · the notice of a tab behind: «Sobrescribir» and «Restaurar» refused, cut or never answered keep what was typed", async ({
  page,
}) => {
  await books(page);
  await conflict(page);
  const overwrite = notice(page).getByRole("button", { name: "Sobrescribir" });
  await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-value" });
  await overwrite.click();
  await expect(toast(page)).toContainText("No se pudo guardar el cambio");
  await expect(notice(page)).toContainText("Páginas: 612");
  await expect(pagesOf(page, "Rayuela")).toHaveText("700");
  // With no connection it is the device that keeps it, as anything typed: on the screen, and sent later.
  await fault(page, { on: "PUT api/data/rows/r1", cutAfter: CUT });
  await overwrite.click();
  await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
  await expect(notice(page)).toHaveCount(0);
  await expect(pagesOf(page, "Rayuela")).toHaveText("612");
  await fault(page, null);
  await emit(page, { type: "tick", minute: 1 });
  await expect.poll(async () => (await book(page)).f_paginas).toBe(612);

  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await write(page, pagesOf(page, "Rayuela"), "613");
  await expect(notice(page)).toContainText("Fila borrada");
  const restore = notice(page).getByRole("button", { name: "Restaurar" });
  for (const way of [{ status: 500, error: "disk" }, { cutAfter: CUT }, {}]) {
    const before = (await asked(page, "POST api/data/rows/r1/restore")).length;
    await fault(page, { on: "POST api/data/rows/r1/restore", ...way });
    await restore.click();
    await expect
      .poll(async () => (await asked(page, "POST api/data/rows/r1/restore")).length)
      .toBe(before + 1);
    await expect(toast(page)).toContainText("No se pudo guardar el cambio");
    await expect(notice(page)).toContainText("Fila borrada");
    await expect(pagesOf(page, "Rayuela")).toHaveText("613");
  }
  await fault(page, null);
  await restore.click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page))?.f_paginas).toBe(613);
});

test("task 211 · the notice of a tab behind: Tab reaches its two buttons in order, and Esc does not take it away", async ({
  page,
}) => {
  await books(page);
  await conflict(page);
  await notice(page).getByRole("button", { name: "Sobrescribir" }).focus();
  await page.keyboard.press("Tab");
  await focused(notice(page).getByRole("button", { name: "Descartar" }));
  await page.keyboard.press("Escape");
  await expect(notice(page)).toContainText("Páginas: 612");
});

test("task 211 · the notice of a tab behind, loaded again undecided: a cell's conflict and what was typed in a deleted row are still there, and can be saved", async ({
  page,
}) => {
  await inBrowser(page);
  await books(page);
  await conflict(page);
  await page.reload();
  await expect(notice(page)).toContainText("Cambiado en otro sitio");
  await expect(notice(page)).toContainText("Páginas: 612");
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 700 } });
  await notice(page).getByRole("button", { name: "Sobrescribir" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page)).f_paginas).toBe(612);
  // Decided, it does not come back.
  await page.reload();
  await expect(inTree(page, "Libros")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);

  await inTree(page, "Libros").click();
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await write(page, pagesOf(page, "Rayuela"), "613");
  await expect(notice(page)).toContainText("Fila borrada");
  await page.reload();
  await expect(notice(page)).toContainText("Fila borrada");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect.poll(async () => (await book(page)).f_paginas).toBe(613);
});

test("task 211 · the notice of a tab behind: changed elsewhere again before «Sobrescribir», it is not written over: the notice stays with the newer value in the cell", async ({
  page,
}) => {
  await books(page);
  await conflict(page);
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 800 } });
  const overwrite = notice(page).getByRole("button", { name: "Sobrescribir" });
  await overwrite.click();
  await expect(pagesOf(page, "Rayuela")).toHaveText("800");
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText("Páginas: 612");
  expect((await book(page)).f_paginas).toBe(800);
  await overwrite.click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page)).f_paginas).toBe(612);
});

// ---------- the page editor ----------
const NOTES: FakePage = {
  id: "p_notas",
  title: "Notas",
  spec: {
    version: 1,
    blocks: [
      { id: "b1", type: "text", text: "Uno" },
      { id: "b2", type: "text", text: "Dos" },
    ],
  },
};
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
async function notes(page: Page) {
  await openApp(page, "/?still", { pages: [NOTES] });
  await inTree(page, "Notas").click();
  await expect(lines(page)).toHaveText(["Uno", "Dos"]);
}
const typeIn = async (page: Page, more: string) => {
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
};
const pageText = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p_notas")).body.page.spec.blocks);

test("task 211 · the page editor: a server that fails, one that never answers and no connection keep what was typed, which goes once it can", async ({
  page,
}) => {
  await notes(page);
  const PUT = "PUT api/pages/p_notas";
  let text = "Uno";
  for (const way of [{ status: 500, error: "disk" }, { cutAfter: CUT }, {}]) {
    await fault(page, { on: PUT, ...way });
    await typeIn(page, " más");
    text += " más";
    await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
    await expect(lines(page).first()).toHaveText(text);
    expect(await pageText(page)).not.toContain(text);
    await fault(page, null);
    await emit(page, { type: "tick", minute: 1 });
    await expect.poll(() => pageText(page)).toContain(text);
    await expect(lines(page).first()).toHaveText(text);
  }
});

test("task 211 · the page editor loaded again halfway: what was typed and never answered is there, and is sent", async ({
  page,
}) => {
  await inBrowser(page);
  await notes(page);
  await fault(page, { on: "PUT api/pages/p_notas", cutAfter: 60_000 });
  await typeIn(page, " y medio");
  await page.reload();
  await expect.poll(() => pageText(page)).toContain("Uno y medio");
  await inTree(page, "Notas").click();
  await expect(lines(page)).toHaveText(["Uno y medio", "Dos"]);
});

// ---------- the automation's conflict line ----------
test("task 211 · an automation changed elsewhere: «Sobrescribir» refused, never answered or with no connection says «Sin guardar», keeps what was typed and goes with «Reintentar»", async ({
  page,
}) => {
  await openApp(page, "/?still", { automations: [...AUTOMATIONS, CHAIN], agent: BEFORE() });
  await openCanvas(page, CHAIN.name, 4);
  const PATH = `api/agent/automations/${CHAIN.id}`;
  const onServer = async () => (await elsewhere(page, "GET", PATH)).body;
  for (const [i, way] of [{ status: 500, error: "disk" }, { cutAfter: CUT }, {}].entries()) {
    const now = await onServer();
    await elsewhere(page, "PUT", `${PATH}/draft`, {
      automation: { ...now.automation, name: "Libros de la otra pestaña" },
      rev: now.rev,
    });
    const mine = `Libros por leer aquí ${i}`;
    await nameBox(page).fill(mine);
    await expect(saved(page)).toContainText("Cambiada en otro sitio");
    await fault(page, { on: `PUT ${PATH}/draft`, ...way });
    await saved(page).getByRole("button", { name: "Sobrescribir" }).click();
    await expect(saved(page)).toContainText("Sin guardar");
    await expect(nameBox(page)).toHaveValue(mine);
    expect((await onServer()).automation.name).toBe("Libros de la otra pestaña");
    // Mended and pressed at once: the editor tries again by itself two seconds after a failure, and mended before the
    // press, on a slow machine that one kept it and took the button away.
    await expect
      .poll(() =>
        saved(page).evaluate((el) => {
          const b = [...el.querySelectorAll("button")].find((x) => x.textContent === "Reintentar");
          if (!b) return false;
          (window as unknown as { __fault: unknown }).__fault = null;
          b.click();
          return true;
        }),
      )
      .toBe(true);
    await expect(saved(page)).toHaveText("Guardado");
    expect((await onServer()).automation.name).toBe(mine);
  }
});

test("task 211 · an automation changed elsewhere, in English: «Reload» and «Overwrite» by the keyboard, with no connection what was typed stays, and after «Reload» Ctrl+Z does not undo the other tab", async ({
  page,
}) => {
  await openApp(page, "/?still", { automations: [...AUTOMATIONS, CHAIN], agent: BEFORE() });
  await openCanvas(page, CHAIN.name, 4);
  // The language changed in Settings: the same editor, in English.
  await page.evaluate(() =>
    (
      window as unknown as {
        boniDesktop: { setSettings(p: unknown): Promise<unknown> };
      }
    ).boniDesktop.setSettings({ language: "en" }),
  );
  const name = page.getByRole("textbox", { name: "Automation name" });
  const PATH = `api/agent/automations/${CHAIN.id}`;
  const now = (await elsewhere(page, "GET", PATH)).body;
  await elsewhere(page, "PUT", `${PATH}/draft`, {
    automation: { ...now.automation, name: "Libros de la otra pestaña" },
    rev: now.rev,
  });
  await name.fill("Libros por leer aquí");
  await expect(saved(page)).toHaveText("Changed elsewhere · Reload · Overwrite");
  const reload = saved(page).getByRole("button", { name: "Reload" });
  await reload.focus();
  await page.keyboard.press("Tab");
  await focused(saved(page).getByRole("button", { name: "Overwrite" }));
  await fault(page, { on: `GET ${PATH}` });
  await reload.click();
  await expect(toast(page)).toContainText("Offline");
  await expect(name).toHaveValue("Libros por leer aquí");
  await expect(saved(page)).toContainText("Changed elsewhere");
  await fault(page, null);
  await reload.click();
  await expect(name).toHaveValue("Libros de la otra pestaña");
  await expect(saved(page)).toHaveText("Saved");
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 200 } });
  await page.keyboard.press("Control+z");
  await expect(name).toHaveValue("Libros de la otra pestaña");
  expect((await elsewhere(page, "GET", PATH)).body.automation.name).toBe(
    "Libros de la otra pestaña",
  );
});

test("task 211 · an automation changed elsewhere, loaded again undecided: the browser asks first, and what was typed is there", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still", { automations: [...AUTOMATIONS, CHAIN], agent: BEFORE() });
  await openCanvas(page, CHAIN.name, 4);
  const PATH = `api/agent/automations/${CHAIN.id}`;
  const now = (await elsewhere(page, "GET", PATH)).body;
  await elsewhere(page, "PUT", `${PATH}/draft`, {
    automation: { ...now.automation, name: "Libros de la otra pestaña" },
    rev: now.rev,
  });
  await nameBox(page).fill("Libros por leer aquí");
  await expect(saved(page)).toContainText("Cambiada en otro sitio");
  await reloadAsked(page);
  await expect(nameBox(page)).toHaveValue("Libros por leer aquí");
  await expect(head(page)).toContainText("Cambiada en otro sitio");
});

// ---------- the Bandeja's proposal card ----------
const ACCEPT = "POST api/agent/proposals/c7/accept";
async function correct(page: Page) {
  await openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  return openCorrect(page);
}
async function openCorrect(page: Page) {
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  return card;
}
const cardCell = (card: Locator, name: string) =>
  card
    .locator(".inbox-prop")
    .filter({ has: card.page().locator(".inbox-prop-name", { hasText: name }) });
async function correctTo(card: Locator, name: string, value: string, key = "Enter") {
  await cardCell(card, name).getByRole("button").click();
  await cardCell(card, name).locator("input").fill(value);
  await cardCell(card, name).locator("input").press(key);
}

test("task 211 · the inbox's card: refused, cut, never answered or decided in another tab, it says so and keeps what was corrected", async ({
  page,
}) => {
  const card = await correct(page);
  await correctTo(card, "Hora de inicio", "19:30");
  const accept = card.getByRole("button", { name: "Aceptar" });
  const ways = [
    { status: 500, error: "disk", says: "" },
    { cutAfter: CUT, says: "Sin conexión" },
    { says: "Sin conexión" },
    { status: 400, error: "no-such-proposal", says: "" },
  ];
  for (const [i, { says, ...way }] of ways.entries()) {
    // The other tab was faster: it waits no more on the server either, or it would be let accept again (D-146).
    if (way.error === "no-such-proposal")
      await elsewhere(page, "POST", "api/agent/proposals/c7/reject", {});
    await fault(page, { on: ACCEPT, ...way });
    await accept.click();
    await expect.poll(() => asked(page, ACCEPT)).toHaveLength(i + 1);
    await expect(card.locator(".decide-error")).toContainText(says || /\S/);
    await expect(cardCell(card, "Hora de inicio")).toContainText("19:30");
    await expect(cardCell(card, "Hora de fin")).toContainText("20:30");
  }
  // Decided there: it cannot be accepted again, only taken out.
  await expect(accept).toBeDisabled();
  await expect(card.getByRole("button", { name: "Quitar" })).toBeVisible();
});

test("task 211 · the inbox's card: Esc keeps the value before, «Deshacer cambios» puts back all of them, and a reload with corrections is asked about first", async ({
  page,
}) => {
  await inBrowser(page);
  const card = await correct(page);
  await correctTo(card, "Hora de inicio", "19:30", "Escape");
  await expect(cardCell(card, "Hora de inicio")).toContainText("17:00");
  await focused(cardCell(card, "Hora de inicio").getByRole("button"));
  await correctTo(card, "Hora de inicio", "19:30");
  await expect(cardCell(card, "Hora de fin")).toContainText("20:30");
  await focused(cardCell(card, "Hora de inicio").getByRole("button"));
  await page.keyboard.press("Tab");
  await focused(cardCell(card, "Hora de fin").getByRole("button"));
  await reloadAsked(page);
  await expect(cardCell(card, "Hora de fin")).toContainText("20:30");
  await card.getByRole("button", { name: "Deshacer cambios" }).click();
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect.poll(() => asked(page, ACCEPT)).toHaveLength(1);
  expect((await asked(page, ACCEPT))[0]).not.toContain("19:30");
});

test("task 211 · the inbox's card: over a limit, the title stops at it and a property says it and is not taken", async ({
  page,
}) => {
  await books(page, { agent: { "GET api/agent/proposals": [{ proposals: [CARD_BOOK] }] } });
  await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name: "Nota", type: "text" });
  await emit(page, { type: "refresh" });
  await expect(page.locator(".db-table th", { hasText: "Nota" })).toBeVisible();
  const card = await openCorrect(page);
  const title = card.locator(".inbox-correct .input").first();
  await title.fill("t".repeat(350));
  await expect(title).toHaveValue("t".repeat(300));
  await card.getByRole("button", { name: "Propiedades" }).click();
  const long = "x".repeat(10_001);
  await correctTo(card, "Nota", long);
  const nota = cardCell(card, "Nota");
  await expect(nota.getByRole("alert")).toHaveText("Máximo 10.000 caracteres");
  await expect(nota.locator("input")).toHaveValue(long);
  // Not accepted without it, folded or not: its field is there with what was typed.
  const accept = card.getByRole("button", { name: "Aceptar" });
  await accept.click();
  await focused(nota.locator("input"));
  await card.getByRole("button", { name: "Propiedades" }).click();
  await expect(nota).toHaveCount(0);
  await accept.click();
  await expect(nota.locator("input")).toHaveValue(long);
  await focused(nota.locator("input"));
  await expect(nota.getByRole("alert")).toHaveText("Máximo 10.000 caracteres");
  expect(await asked(page, `POST api/agent/proposals/${CARD_BOOK.id}/accept`)).toEqual([]);
});

// ---------- a phone, in English ----------
test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const EN: Options = { language: "en" };
  const tab = (page: Page, name: string) =>
    page
      .locator(".m-tabs")
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .tap();
  const below = (page: Page) => page.locator(".m-bottom-sheet");
  /** Inside the screen from side to side. */
  async function fits(l: Locator) {
    const b = await l.boundingBox();
    if (!b) throw new Error("not on the screen");
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(412);
  }
  async function collection(page: Page, name: string) {
    await tab(page, "Pages");
    await page.locator(".m-item-main", { hasText: name }).first().tap();
  }
  async function rayuela(page: Page) {
    await collection(page, "Libros");
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    await expect(rowTitle(page)).toHaveValue("Rayuela");
  }

  test("task 211 · the file-in-use dialog and a deleted conversation's notice", async ({
    page,
  }) => {
    await openApp(page, "/?still", { ...EN, ...FILES, agent: WITH_CHAT });
    await collection(page, "Archivos");
    await page.locator(".m-swipe-row", { hasText: "foto-01.png" }).locator(".m-item-main").tap();
    await page.locator(".m-top").getByRole("button", { name: "More" }).tap();
    await page.getByRole("menuitem", { name: "Move to the trash" }).tap();
    const ask = page.getByRole("dialog", { name: "File in use" });
    await expect(ask).toContainText("On 1 page");
    await fits(ask);
    await ask.locator(".modal-actions").getByRole("button", { name: "Cancel" }).tap();
    await expect(ask).toHaveCount(0);
    expect(await asked(page, "DELETE api/data/rows/")).toEqual([]);

    await tab(page, "Boni");
    const list = page.locator(".m-top").getByRole("button", { name: "Conversations" });
    // There, the open one is the one with its buttons.
    await list.tap();
    await chat(page).getByRole("button", { name: "Viaje a Lisboa" }).tap();
    await list.tap();
    await chat(page).getByRole("button", { name: "Delete" }).tap();
    await expect(toast(page)).toContainText("Conversation moved to the trash");
    await fits(toast(page));
    await undo(page).tap();
    await expect(chat(page)).toHaveCount(1);
  });

  test("task 211 · a cell and a title that do not read, in a row's page", async ({ page }) => {
    await openApp(page, "/?still", EN);
    await rayuela(page);
    await page.locator(".m-row-chips .m-chip").last().tap();
    const prop = below(page)
      .locator(".row-prop")
      .filter({ has: page.locator(".row-prop-name", { hasText: "Páginas" }) });
    await prop.locator(".db-cell").tap();
    await editor(page).fill("twelve");
    await editor(page).press("Enter");
    await expect(toast(page)).toContainText("Invalid number");
    await expect(prop.locator(".db-cell")).toHaveText("600");
    await page.keyboard.press("Escape");
    await expect(below(page)).toHaveCount(0);
    await rowTitle(page).fill("x".repeat(10_001));
    await rowTitle(page).press("Enter");
    const why = page.locator(".row-doc").getByRole("alert");
    await expect(why).toHaveText("Maximum 10,000 characters");
    await fits(why);
    expect(await bodies(page, "PUT api/data/rows/r1")).toEqual([]);
  });

  test("task 211 · the notice of a tab behind", async ({ page }) => {
    await openApp(page, "/?still", EN);
    await rayuela(page);
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
    await rowTitle(page).fill("Rayuela B");
    await rowTitle(page).press("Enter");
    await expect(notice(page)).toContainText("Changed elsewhere");
    await expect(notice(page)).toContainText("Rayuela B");
    await fits(notice(page));
    await notice(page).getByRole("button", { name: "Overwrite" }).tap();
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(async () => (await book(page)).f_titulo).toBe("Rayuela B");
    await elsewhere(page, "DELETE", "api/data/rows/r1");
    await rowTitle(page).fill("Rayuela C");
    await rowTitle(page).press("Enter");
    await expect(notice(page)).toContainText("Row deleted");
    await fits(notice(page));
    await expect(notice(page).getByRole("button", { name: "Dismiss" })).toBeVisible();
    await notice(page).getByRole("button", { name: "Restore" }).tap();
    await expect(toast(page)).toContainText("Item restored");
    await expect.poll(async () => (await book(page)).f_titulo).toBe("Rayuela C");
  });

  test("task 211 · the page editor: a block deleted from its menu comes back with «Undo»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { ...EN, pages: [NOTES] });
    await collection(page, "Notas");
    const lines = page.locator(".doc-blocks .blk-input");
    await expect(lines).toHaveText(["Uno", "Dos"]);
    await lines.first().tap();
    await page
      .locator(".doc-blocks .blk")
      .first()
      .getByRole("button", { name: /^Move or modify/ })
      .tap();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).tap();
    await expect(lines).toHaveText(["Dos"]);
    await expect(toast(page)).toContainText("Block deleted");
    await fits(toast(page));
    await undo(page).tap();
    await expect(lines).toHaveText(["Uno", "Dos"]);
    await expect(page.locator(".doc-title")).toHaveValue("Notas");
  });

  test("task 211 · the inbox's card: an end before its start", async ({ page }) => {
    await openApp(page, "/?still", {
      ...EN,
      agenda: true,
      agent: {
        "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }],
        "POST api/agent/proposals/:id/accept": [DONE],
      },
    });
    await tab(page, "Inbox");
    const card = page.locator(".inbox-card").first();
    await card.getByRole("button", { name: "Correct" }).tap();
    await cardCell(card, "Hora de fin").getByRole("button").tap();
    await cardCell(card, "Hora de fin").locator("input").fill("16:00");
    await cardCell(card, "Hora de fin").locator("input").press("Enter");
    const why = cardCell(card, "Hora de fin").getByRole("alert");
    await expect(why).toHaveText("End before start");
    await fits(why);
    await expect(cardCell(card, "Hora de fin").getByRole("button")).toHaveText("18:00");
    await expect(card.getByRole("button", { name: "Undo changes" })).toBeVisible();
  });

  test("task 211 · «Apuntar gasto» and the browser's Back: an amount that does not read, and the question before discarding", async ({
    page,
  }) => {
    await inBrowser(page, "en");
    await openApp(page, "/?still");
    await page.locator(".m-fab").tap();
    await below(page).locator(".m-capture").tap();
    const sheet = page.locator(".m-sheet");
    const amount = sheet.getByLabel("Importe");
    await amount.fill("1.23.4");
    await sheet.getByRole("button", { name: "Guardar", exact: true }).tap();
    await expect(sheet.locator(".field-error").filter({ hasText: "Not a number" })).toBeVisible();
    await page.goBack();
    const question = page.getByRole("menu", { name: "Discard what you typed?" });
    await expect(question).toBeVisible();
    await fits(question);
    await question.getByRole("button", { name: "Keep editing" }).tap();
    await expect(amount).toHaveValue("1.23.4");
    // The question's own entry is taken back first (browserBack.ts), as in mobile-back.spec.ts.
    await expect
      .poll(() => page.evaluate(() => (history.state as { boniBack?: number } | null)?.boniBack))
      .toBe(1);
    await page.goBack();
    await question.getByRole("menuitem", { name: "Discard" }).tap();
    await expect(sheet).toHaveCount(0);
  });
});
