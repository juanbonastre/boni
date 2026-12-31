import { expect, type Page, test } from "@playwright/test";
import { PROPOSALS } from "./agent-scenarios.ts";
import {
  elsewhere,
  type FakePage,
  fault,
  inBrowser,
  inFull,
  type Options,
  openApp,
  openInTree,
  openLog,
  recorded,
} from "./fixtures.ts";

/**
 * What the second round of usability found that did something else than it said (task 384): Tab that led to the bin of
 * the row just written, a chart born broken, a refused proposal with no way back, places «Buscar» did not know and
 * «Entrar» that left its window over the app.
 */
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const TABLE = {
  id: "t",
  type: "database",
  source: "t_libro",
  view: { layout: "table", hide: ["f_estado", "f_fin", "f_fav", "f_relacionado"] },
};
const notes = (...blocks: Record<string, unknown>[]): FakePage[] => [
  { id: "p1", title: "Notas", spec: { version: 1, blocks } },
];
const blk = (page: Page, id: string) => page.locator(`.doc-blocks [data-block="${id}"]`);
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));

// ---------- Tab in a table ----------
const rows = (page: Page) => page.locator(".db-table tbody tr[data-row]");
const line = (page: Page, title: string) =>
  rows(page).filter({ has: page.locator("td.is-title", { hasText: title }) });
const titleOf = (page: Page, title: string) => line(page, title).locator(".db-title-open");
const pagesOf = (page: Page, title: string) =>
  line(page, title).getByRole("button", { name: /^Páginas: / });
const naming = (page: Page) => page.locator(".db-table td.is-title .db-input");
const books = async (page: Page, opts: Options = {}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: notes(TABLE), ...opts });
  await expect(rows(page)).toHaveCount(3);
};

test("task 384 · a table filled with the keyboard: Tab after the last value makes the next row, and no row is deleted", async ({
  page,
}) => {
  await books(page);
  await page.locator(".db-add-row").click();
  for (const [title, n] of [
    ["Pan", "70"],
    ["Aceite", "12"],
  ]) {
    await expect(naming(page)).toBeFocused();
    await page.keyboard.type(title as string, { delay: 20 });
    await page.keyboard.press("Tab");
    await expect(pagesOf(page, title as string)).toBeFocused();
    await page.keyboard.type(n as string, { delay: 20 });
    await page.keyboard.press("Tab");
  }
  await expect(naming(page)).toBeFocused();
  await expect(rows(page)).toHaveCount(6);
  await expect(pagesOf(page, "Pan")).toHaveText("70");
  await expect(pagesOf(page, "Aceite")).toHaveText("12");
  // Nothing written in the last one: Enter keeps it, and Tab goes on to the rows there were, making none.
  await page.keyboard.press("Enter");
  await expect(rows(page).first().locator(".db-title-open")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    rows(page)
      .first()
      .getByRole("button", { name: /^Páginas: / }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(titleOf(page, "Aceite")).toBeFocused();
  expect(await requests(page, "POST api/data/types/t_libro/rows")).toHaveLength(3);
  expect(await requests(page, "DELETE")).toEqual([]);
});

test("task 384 · Tab goes from a row's last value to the next row's title, and out of the table at its end; the arrows still reach the bin", async ({
  page,
}) => {
  await books(page);
  const names = await rows(page).locator(".db-title-open").allTextContents();
  const [first, second, last] = names as [string, string, string];
  // With a value being written, it is saved on the way.
  await pagesOf(page, first).click();
  await page.keyboard.type("5", { delay: 20 });
  await page.keyboard.press("Tab");
  await expect(titleOf(page, second)).toBeFocused();
  await expect(pagesOf(page, first)).toContainText("5");
  // Gone through with nothing written, the end of the table is its end: no row is made.
  await pagesOf(page, last).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".db-add-row")).toBeFocused();
  expect(await requests(page, "POST api/data/types/t_libro/rows")).toEqual([]);
  // Written in the last one, Tab makes the next; Esc in its name leaves it, and the way out of the table is open.
  await pagesOf(page, last).focus();
  await page.keyboard.type("7", { delay: 20 });
  await page.keyboard.press("Tab");
  await expect(rows(page)).toHaveCount(4);
  await expect(naming(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(4);
  // The bin has no stop of Tab: the arrows go to it, and its Enter is one asked for.
  await pagesOf(page, second).focus();
  await page.keyboard.press("ArrowRight");
  await expect(line(page, second).getByRole("button", { name: /^Borrar/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(line(page, second)).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Deshacer");
});

test("task 384 · a day at a row's end: Tab goes through its parts, then to the next row, and a click elsewhere stays there", async ({
  page,
}) => {
  const view = { layout: "table", hide: ["f_estado", "f_paginas", "f_fav", "f_relacionado"] };
  await books(page, { pages: notes({ ...TABLE, view }) });
  const names = await rows(page).locator(".db-title-open").allTextContents();
  const [first, second, last] = names as [string, string, string];
  const day = (title: string) => line(page, title).getByRole("button", { name: /^Terminado: / });
  await day(first).click();
  const field = line(page, first).locator("input[type='date']");
  await expect(field).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
  for (let i = 0; i < 4 && (await field.count()); i++) await page.keyboard.press("Tab");
  await expect(titleOf(page, second)).toBeFocused();
  await day(first).click();
  await page.keyboard.press("Tab");
  await day(last).focus();
  await expect(day(last)).toBeFocused();
});

for (const [how, broken] of [
  ["the server refuses", { status: 500, error: "disk" }],
  ["no answer comes for", { cutAfter: 50 }],
] as const)
  test(`task 384 · a new row ${how} is said, and what was written stays under the pen`, async ({
    page,
  }) => {
    await books(page);
    const last = (await rows(page).locator(".db-title-open").last().textContent()) as string;
    await fault(page, { on: "POST api/data/types/t_libro/rows", ...broken });
    await pagesOf(page, last).focus();
    await page.keyboard.type("7", { delay: 20 });
    await page.keyboard.press("Tab");
    await expect(page.locator(".toast")).toBeVisible();
    // What was written is still under the pen, and Tab again, once the server answers, saves it and goes on.
    const field = line(page, last).getByRole("textbox", { name: "Páginas" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("7");
    await expect(rows(page)).toHaveCount(3);
    await fault(page, null);
    await page.keyboard.press("Tab");
    await expect(naming(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(4);
    await expect(pagesOf(page, last)).toHaveText("7");
  });

test("task 384 · typed at once after Tab, while the server makes the row, it goes in the new title and not in the cell before", async ({
  page,
}) => {
  await books(page, {
    slow: { path: "api/data/types/t_libro/rows", method: "POST", ms: 300 },
  });
  const last = (await rows(page).locator(".db-title-open").last().textContent()) as string;
  await pagesOf(page, last).focus();
  await page.keyboard.type("7", { delay: 20 });
  await page.keyboard.press("Tab");
  await page.keyboard.type("Aceitte", { delay: 10 });
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("e de oliva", { delay: 60 });
  await page.keyboard.press("Enter");
  await expect(line(page, "Aceite de oliva")).toHaveCount(1);
  await expect(pagesOf(page, last)).toHaveText("7");
});

test("task 384 · on a slow screen, Enter pressed as the new title takes the focus is the title's", async ({
  page,
}) => {
  await books(page);
  const last = (await rows(page).locator(".db-title-open").last().textContent()) as string;
  await pagesOf(page, last).focus();
  await page.keyboard.type("7", { delay: 20 });
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => frame(() => setTimeout(() => f(0), 400));
  });
  await page.keyboard.press("Tab");
  await expect(naming(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(naming(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(4);
});

test("task 384 · Tab makes a row only after what was written in the last one: a value picked counts, one taken back with Esc or written before does not", async ({
  page,
}) => {
  const view = { layout: "table", hide: ["f_paginas", "f_fin", "f_fav", "f_relacionado"] };
  await books(page, { pages: notes({ ...TABLE, view }) });
  const names = await rows(page).locator(".db-title-open").allTextContents();
  const [first, , last] = names as [string, string, string];
  const state = (title: string) => line(page, title).getByRole("button", { name: /^Estado: / });
  const made = () => requests(page, "POST api/data/types/t_libro/rows");
  await state(last).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Lei", { delay: 20 });
  await page.keyboard.press("Escape");
  await expect(page.locator(".pop-box")).toHaveCount(0);
  await expect(state(last)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".db-add-row")).toBeFocused();
  expect(await made()).toEqual([]);
  // Picked in the last row, then somewhere else: coming back through the table makes none.
  await state(last).click();
  await page.locator(".pop-box").getByRole("menuitemradio", { name: "Leído" }).click();
  await state(first).focus();
  await state(last).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".db-add-row")).toBeFocused();
  expect(await made()).toEqual([]);
  // Picked, and on.
  await state(last).click();
  await page.locator(".pop-box").getByRole("menuitemradio", { name: "Leyendo" }).click();
  await expect(state(last)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(naming(page)).toBeFocused();
  expect(await made()).toHaveLength(1);
});

test("task 384 · Tab stops at a group's head and at «Cargar más», and makes no row before the ones still to load", async ({
  page,
}) => {
  const view = { ...TABLE.view, hide: ["f_fin", "f_fav", "f_relacionado"], group: "f_estado" };
  await books(page, { pages: notes({ ...TABLE, view }) });
  const heads = page.locator(".db-group-head");
  const under = page.locator(".db-group-row:nth-of-type(n+2)");
  await expect(under.first()).toBeVisible();
  await page.locator(".db-table tbody tr[data-row]").first().locator("td.is-title").waitFor();
  const before = page.locator("tr[data-row]:has(+ .db-group-row)").first();
  await before.getByRole("button", { name: /^Páginas: / }).focus();
  await page.keyboard.press("Tab");
  await expect(heads.nth(1)).toBeFocused();
});

test("task 384 · with rows still to load, Tab in the last one shown makes none", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { books: 117, pages: notes(TABLE) });
  await expect(rows(page).first()).toBeVisible();
  const more = page.locator(".db-add-row", { hasText: "Cargar" });
  await more.scrollIntoViewIfNeeded();
  const end = rows(page)
    .last()
    .getByRole("button", { name: /^Páginas: / });
  await end.focus();
  await page.keyboard.type("7", { delay: 20 });
  await page.keyboard.press("Tab");
  // On out of the rows, with the value saved.
  await expect(page.locator("tr[data-row] :focus")).toHaveCount(0);
  await expect(end).toHaveText("7");
  expect(await requests(page, "POST api/data/types/t_libro/rows")).toEqual([]);
});

// ---------- Esc on a collection ----------
test("task 384 · Esc on a collection only closes what is open: a menu, the ticked rows, a row; with nothing open it stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  const name = page.locator(".cols-title");
  const esc = async (focus: "kept" | "nowhere" = "kept") => {
    if (focus === "nowhere")
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    // What a key changes is painted by the second frame.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  };
  await openInTree(page, "Libros");
  await expect(name).toContainText("Libros");
  await expect(rows(page)).toHaveCount(3);
  await esc();
  await esc("nowhere");
  await expect(name).toContainText("Libros");
  // A menu, then the ticked rows, one Esc each.
  await page.getByRole("checkbox", { name: "Seleccionar: Rayuela" }).click();
  await line(page, "Rayuela").locator("td.is-title").click({ button: "right" });
  const menu = page.locator(".pop-box");
  await expect(menu).toBeVisible();
  await esc();
  await expect(menu).toHaveCount(0);
  await esc("nowhere");
  await expect(page.getByRole("checkbox", { name: "Seleccionar: Rayuela" })).not.toBeChecked();
  await esc("nowhere");
  await expect(name).toContainText("Libros");
  // From a row it goes back to its table, and no further.
  await titleOf(page, "Rayuela").click();
  await inFull(page);
  await esc("nowhere");
  await expect(page.locator(".row-doc")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await esc("nowhere");
  await expect(name).toContainText("Libros");
});

test("task 384 · Esc on a collection inside another stays in it; its crumb goes up", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  const pages = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  await pages.locator(".tree-row", { hasText: "Libros" }).hover();
  await pages.getByRole("button", { name: "Más opciones: Libros" }).click();
  await page.getByRole("menuitem", { name: "Nueva colección dentro" }).click();
  await page.getByRole("textbox", { name: "Nombre de la colección" }).fill("Clásicos");
  await page.keyboard.press("Enter");
  const name = page.locator(".cols-title");
  await expect(name).toHaveText("Clásicos");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await expect(name).toHaveText("Clásicos");
  await page
    .locator(".topbar .crumbs")
    .getByRole("button", { name: /Libros/ })
    .click();
  await expect(name).toContainText("Libros");
});

// ---------- a new chart ----------
/** First by the alphabet, with no day nor list: what a new chart used to start on. */
const FILES = {
  type: {
    id: "t_archivos",
    key: "archivos",
    name: "Archivos",
    icon: "",
    titleField: "f_nombre",
    count: 0,
    level: "visible",
    fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text" }],
  },
  rows: [],
};
for (const language of ["es", "en"] as const)
  test(`D-138 · a new chart asks for its data, and the page is saved before and after choosing it (${language})`, async ({
    page,
  }) => {
    const l =
      language === "es"
        ? { find: "/gráfica", data: "Colección", group: "Agrupar", unset: "Sin datos elegidos" }
        : { find: "/chart", data: "Collection", group: "Group by", unset: "No data chosen" };
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", {
      language,
      collections: [FILES],
      pages: notes(TEXT("a", ""), TEXT("z", "Final")),
    });
    await blk(page, "a").locator(".blk-input").click();
    await page.keyboard.type(l.find, { delay: 20 });
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary", { name: /^(Gráfica|Chart|Control)$/ });
    const collection = panel.getByRole("combobox", { name: l.data, exact: true });
    await expect(collection).toHaveValue("");
    await expect(blk(page, "a")).toContainText(l.unset);
    // Named first, it is only that: nothing is chosen for it.
    await panel.getByRole("textbox").first().fill("Leído");
    await expect(blk(page, "a")).toContainText("Leído");
    await expect(blk(page, "a")).toContainText(l.unset);
    // What depends on it waits for it, and nothing is asked of the server for a block with nothing to count.
    await expect(panel.getByRole("combobox", { name: l.group, exact: true })).toHaveCount(0);
    const kept = async () =>
      (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks.find(
        (b: { id: string }) => b.id === "a",
      );
    await expect.poll(async () => (await kept()).type).toBe("graph");
    expect(await requests(page, "POST api/data/blocks")).toEqual([]);
    await expect(page.locator(".toast")).toHaveCount(0);
    // One with nothing to group by says that, and the page goes on being saved.
    await collection.selectOption("t_archivos");
    await expect(blk(page, "a")).toContainText("Archivos");
    await expect.poll(async () => (await kept()).collection).toBe("t_archivos");
    await collection.selectOption("t_libro");
    await expect.poll(async () => (await kept()).groupBy).toBe("@month");
    await expect(blk(page, "a").locator(".data-blk-bad")).toHaveCount(0);
    await expect(blk(page, "a").locator(".data-blk-chart")).toBeVisible();
    await expect(page.locator(".toast")).toHaveCount(0);
  });

test("D-138 · the blocks with nothing chosen take no place among the fifty that a page computes", async ({
  page,
}) => {
  const number = { type: "number", title: "", measure: "count", period: "all" };
  const blocks = Array.from({ length: 52 }, (_, i) => ({
    ...number,
    id: `n${i}`,
    collection: i < 2 ? "none" : "t_libro",
  }));
  await openApp(page, "/?still", { pages: notes(...blocks) });
  await expect(page.locator(".blk-number .kpi-value")).toHaveCount(50);
  await expect(page.locator(".doc-blocks")).not.toContainText("Máximo 50");
});

test("D-138 · a name emptied in the panel does not stop the page from being saved: the one it had stays until another is written", async ({
  page,
}) => {
  const month = { id: "m", type: "control", name: "Mes", kind: "month" };
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: notes(month, TEXT("z", "Final")) });
  await blk(page, "m").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  const name = page
    .getByRole("complementary", { name: /^(Gráfica|Chart|Control)$/ })
    .getByRole("textbox", { name: "Nombre", exact: true });
  await name.fill("");
  await expect(name).toHaveValue("");
  await blk(page, "z").locator(".blk-input").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" escrito", { delay: 20 });
  const kept = async () =>
    (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks as Record<
      string,
      unknown
    >[];
  await expect.poll(async () => (await kept())[1]?.text).toBe("Final escrito");
  expect((await kept())[0]?.name).toBe("Mes");
  await name.fill("Trimestre");
  await expect.poll(async () => (await kept())[0]?.name).toBe("Trimestre");
});

// ---------- a refused proposal ----------
const at = Date.UTC(2026, 9, 20, 9, 2);
const REFUSED = { id: "c7", at, title: "Reunión de ejemplo", collection: "Agenda" };
const refused = (more: object = {}) => ({
  "GET api/agent/runs": [{ runs: [], rejected: [REFUSED] }],
  "POST api/agent/proposals/:id/restore": [{}],
  ...more,
});
test("task 384 · a refused proposal goes back to the Bandeja from the «Registro», long after its notice", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: refused() });
  await openLog(page);
  await page.getByRole("button", { name: "Restaurar: Reunión de ejemplo" }).click();
  await expect(page.locator(".toast")).toContainText("De vuelta en la Bandeja");
  await expect(page.locator(".log-run")).toHaveCount(0);
  expect(await requests(page, "POST api/agent/proposals/c7/restore")).toHaveLength(1);
  await page.locator(".toast").getByRole("button", { name: "Ver" }).click();
  await expect(page.locator(".inbox-panel")).toBeVisible();
});

test("task 384 · one the server cannot bring back stays in the «Registro», and why is said", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: refused() });
  await openLog(page);
  const restore = page.getByRole("button", { name: /^Restaurar/ });
  const on = "POST api/agent/proposals/c7/restore";
  await fault(page, { on, status: 409, error: "cannot-undo" });
  await restore.click();
  await expect(page.locator(".toast")).toContainText("Propuesta cerrada: aceptada o rechazada.");
  await fault(page, { on, cutAfter: 50 });
  await restore.click();
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(restore).toHaveCount(1);
});

test("task 384 · restored with the keyboard, the focus goes to the next one refused", async ({
  page,
}) => {
  const rejected = [REFUSED, { ...REFUSED, id: "c8", at: at - 1000, title: "Cena de ejemplo" }];
  const runs = [{ runs: [], rejected }];
  await openApp(page, "/?still", { agent: refused({ "GET api/agent/runs": runs }) });
  await openLog(page);
  await page.getByRole("button", { name: "Restaurar: Reunión de ejemplo" }).press("Enter");
  await expect(page.getByRole("button", { name: "Restaurar: Cena de ejemplo" })).toBeFocused();
});

test("task 384 · one brought back already on another device is where it was asked to be", async ({
  page,
}) => {
  const waiting = { ...(PROPOSALS.proposals[0] as object), id: "c7" };
  const proposals = [{ proposals: [waiting] }];
  await openApp(page, "/?still", { agent: refused({ "GET api/agent/proposals": proposals }) });
  await openLog(page);
  const on = "POST api/agent/proposals/c7/restore";
  await fault(page, { on, status: 404, error: "no-such-proposal" });
  await page.getByRole("button", { name: /^Restaurar/ }).click();
  await expect(page.locator(".toast")).toContainText("De vuelta en la Bandeja");
  await expect(page.locator(".log-run")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("task 384 · in English, the refused one is restored with a finger and «Search» opens Privacy", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", agent: refused() });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Conversations" }).tap();
    const drawer = page.getByRole("dialog", { name: "Conversations" });
    await drawer.getByRole("button", { name: "Log" }).tap();
    const restore = page.getByRole("button", { name: "Restore: Reunión de ejemplo" });
    await expect(restore).toBeInViewport({ ratio: 1 });
    await restore.tap();
    await expect(page.locator(".toast")).toContainText("Back in the Inbox");
    await page.locator(".toast").getByRole("button", { name: "See it" }).tap();
    await expect(page.locator(".m-tabs").getByRole("button", { name: "Inbox" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.locator(".m-searchbar").tap();
    await page.locator(".find-input input").fill("privacy");
    const row = page.locator(".find-row").filter({ hasText: "Settings" });
    await expect(row).toBeInViewport({ ratio: 1 });
    await row.tap();
    await expect(page.getByRole("heading", { name: "Privacy", exact: true }).first()).toBeVisible();
  });
  test("task 384 · in English, once in on the phone the window goes too", async ({ page }) => {
    await openApp(page, "/?still", { language: "en", legacy: true });
    await page.getByRole("button", { name: "Log in with your user" }).tap();
    const form = page.getByRole("dialog", { name: "Settings" });
    await form.getByLabel("User").fill("ejemplo");
    await form.getByLabel("Password").fill("una-contrasena-larga");
    await form.getByRole("button", { name: "Log in" }).tap();
    await expect(form).toHaveCount(0);
    await expect(page.locator(".m-tabs")).toBeVisible();
  });
  test("task 384 · a new chart on the phone says what it lacks, and its button opens what to choose", async ({
    page,
  }) => {
    const chart = {
      id: "g",
      type: "graph",
      title: "Gráfica",
      collection: "none",
      shape: "bar",
      groupBy: "@month",
      measure: "count",
      period: "12m",
    };
    await openApp(page, "/?still", { language: "en", pages: notes(chart, TEXT("z", "Final")) });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.getByRole("button", { name: "Notas", exact: true }).tap();
    await expect(blk(page, "g")).toContainText("No data chosen");
    await blk(page, "g").getByRole("button", { name: "Choose data" }).tap();
    await expect(page.getByRole("combobox", { name: "Collection", exact: true })).toHaveValue("");
  });
});

// ---------- «Buscar» ----------
test("task 384 · «Buscar» finds the sections of Ajustes by their names, and «Exportar» where it is", async ({
  page,
}) => {
  // Only the browser has «Exportar todo»: the desktop app keeps its own copies.
  await inBrowser(page);
  await openApp(page, "/?still");
  await expect(page.locator(".doc-blocks")).toBeVisible();
  for (const [typed, name, beside] of [
    ["privacidad", "Privacidad", "Ajustes"],
    ["avisos", "Avisos", "Ajustes"],
    ["exportar", "Tus datos", "Ajustes · Exportar todo"],
  ] as const) {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(typed, { delay: 20 });
    const row = page.locator(".find-row").filter({ hasText: name }).first();
    await expect(row).toContainText(beside);
    await row.click();
    const settings = page.getByRole("dialog", { name: "Ajustes" });
    await expect(settings.getByRole("tab", { name, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
  }
});

// ---------- «Entrar» ----------
test("task 384 · with no answer from the server, the window of «Entrar» stays with what was written", async ({
  page,
}) => {
  await inBrowser(page);
  await page.addInitScript(() => localStorage.removeItem("boni:token"));
  await openApp(page, "/?still");
  await page.locator(".main").getByRole("button", { name: "Entrar" }).click();
  await fault(page, { on: "POST api/v1/login", cutAfter: 50 });
  const form = page.getByRole("dialog", { name: "Ajustes" });
  await form.getByLabel("Usuario").fill("ejemplo");
  await form.getByLabel("Contraseña").fill("una-contrasena-larga");
  await form.getByRole("button", { name: "Entrar" }).click();
  await expect(form.getByRole("alert")).toHaveText("Sin conexión");
  await expect(form.getByLabel("Contraseña")).toHaveValue("una-contrasena-larga");
});

test("task 384 · once in, the window it was asked in goes and the app is there; refused, it stays with why", async ({
  page,
}) => {
  await openApp(page, "/?still", { legacy: true });
  await page.getByRole("button", { name: "Entra con tu usuario" }).click();
  const form = page.getByRole("dialog", { name: "Ajustes" });
  await form.getByLabel("Usuario").fill("ejemplo");
  await form.getByLabel("Contraseña").fill("no-es-la-buena");
  await form.getByRole("button", { name: "Entrar" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Contraseña").fill("una-contrasena-larga");
  await form.getByRole("button", { name: "Entrar" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator(".sidebar").getByRole("button", { name: "Mis datos" })).toBeVisible();
});
