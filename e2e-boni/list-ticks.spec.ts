import { expect, type Locator, type Page, test } from "@playwright/test";
import { elsewhere, fault, openApp, openInTree, recorded, setLayout } from "./fixtures.ts";

/**
 * Any collection as a list whose box marks a row done (task 416, D-168): chosen as one more view, by the box he wants,
 * the same on the phone. The collection is a shopping list with no role: nothing goes by what a collection is called.
 */
const NOW = new Date("2026-12-21T10:00:00+01:00");
const item = (id: string, f_t: string, more: object = {}) => ({ id, values: { f_t, ...more } });
const SHOP = {
  inTree: true,
  type: {
    id: "t_01m7compra",
    key: "compra",
    name: "Compra",
    titleField: "f_t",
    fields: [
      { id: "f_t", key: "titulo", name: "Título", type: "text" },
      { id: "f_n", key: "cantidad", name: "Cantidad", type: "number" },
      { id: "f_ok", key: "comprado", name: "Comprado", type: "checkbox" },
      { id: "f_of", key: "oferta", name: "En oferta", type: "checkbox" },
    ],
    rowUi: { open: false, hidden: [] as string[] } as Record<string, unknown>,
  },
  rows: [
    item("s1", "Tomates", { f_n: 6 }),
    item("s2", "Aceite", { f_n: 1, f_of: true }),
    item("s3", "Pan", { f_ok: true }),
    item("s4", "Leche", { f_ok: false }),
  ],
};
const AGENDA = {
  inTree: true,
  type: {
    id: "t_01m7agenda",
    key: "agenda",
    name: "Agenda",
    titleField: "f_t",
    done: "f_h",
    events: true,
    roles: { date: "f_d", done: "f_h" },
    fields: [
      { id: "f_t", key: "titulo", name: "Título", type: "text" },
      { id: "f_d", key: "dia", name: "Día", type: "date" },
      { id: "f_h", key: "hecha", name: "Hecha", type: "checkbox" },
    ],
    rowUi: { open: false, hidden: [] as string[] },
  },
  rows: [
    item("g1", "Reunión", { f_d: "2026-12-22" }),
    item("g2", "Entregar informe", { f_d: "2026-12-21", f_h: false }),
  ],
};
const VIEWS = [
  { id: "v_ejemplo1", name: "Lista", layout: "list", box: "f_ok" },
  { id: "v_ejemplo2", name: "Tabla", layout: "table" },
];
const shopWith = (views: object[]) => ({
  ...SHOP,
  type: { ...SHOP.type, rowUi: { ...SHOP.type.rowUi, views } },
});

const rows = (page: Page) => page.locator(".db-list-row");
const names = (page: Page) => page.locator(".db-list-row .db-card-title .db-cell");
const shows = (page: Page) => page.getByRole("tablist", { name: "Qué ver" });
const tick = (where: Page | Locator, name: string) =>
  where.locator(".db-list").getByRole("checkbox", { name });
const toast = (page: Page) => page.locator(".toast");
const sent = async (page: Page, what: RegExp) =>
  (await recorded(page)).requests.filter((r) => what.test(r));

async function shop(page: Page, opts: Parameters<typeof openApp>[2] = {}, query = "/?still") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, query, { collections: [SHOP], ...opts });
  await openInTree(page, "Compra");
}

test("D-168 · a collection opens as its table; «Lista» is one more view, where ticking the box takes the row out of «Pendientes» and «Deshacer» brings it back", async ({
  page,
}) => {
  await shop(page);
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(4);
  await expect(shows(page)).toHaveCount(0);
  // A row of the table pressed is only pressed.
  await page.locator('.db-table tr[data-row="s2"] td').nth(1).click();
  await expect(page.locator(".db-table .done")).toHaveCount(0);
  expect(await sent(page, /^PUT api\/data\/rows/)).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Añadir vista" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lista" }).click();
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  await expect(shows(page).getByRole("tab", { name: "Pendientes" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await tick(page, "Comprado: Aceite").click();
  await expect(names(page)).toHaveText(["Leche", "Tomates"]);
  await expect(toast(page)).toContainText("Hecha: Aceite");
  expect((await sent(page, /^PUT api\/data\/rows\/s2 /)).at(-1)).toContain('"f_ok":true');
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  // As it was: a box nobody had touched is not left as one unticked.
  await expect
    .poll(async () => (await sent(page, /^PUT api\/data\/rows\/s2 /)).at(-1))
    .toContain('"f_ok":null');
  await shows(page).getByRole("tab", { name: "Hechas" }).click();
  await expect(names(page)).toHaveText(["Pan"]);
  await expect(names(page).first()).toHaveCSS("text-decoration-line", "line-through");
  await shows(page).getByRole("tab", { name: "Todas" }).click();
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Pan", "Tomates"]);
  // Kept as the box it goes by, and the table still first and as it was.
  await expect
    .poll(async () => (await sent(page, /^PUT .*row-ui/)).at(-1) ?? "")
    .toContain('"layout":"list","box":"f_ok"');
  await page.getByRole("tab", { name: "Tabla" }).click();
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(4);
  await expect(shows(page)).toHaveCount(0);
});

test("D-168 · with several boxes he says which one the list goes by, or none; a filter over it leaves nothing to choose", async ({
  page,
}) => {
  await shop(page, { collections: [shopWith(VIEWS)] });
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  const pick = async (name: string) => {
    await page.getByRole("button", { name: "Ajustes de la vista" }).click();
    const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
    await box.getByRole("menuitem", { name: /^Casilla/ }).click();
    await box.getByRole("menuitemradio", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  };
  await pick("En oferta");
  await expect(names(page)).toHaveText(["Leche", "Pan", "Tomates"]);
  // The other box is one more of its values.
  await expect(rows(page).first().getByRole("checkbox")).toHaveCount(2);
  await pick("Ninguna");
  await expect(rows(page)).toHaveCount(4);
  await expect(shows(page)).toHaveCount(0);
  await expect(page.locator(".db-tick")).toHaveCount(0);
  await pick("Comprado");
  await expect(rows(page)).toHaveCount(3);
});

test("D-168 · «Casilla» chosen and refused, or never heard of, is said; Esc puts the settings away and gives the focus back", async ({
  page,
}) => {
  await shop(page, { collections: [shopWith(VIEWS)] });
  const settings = page.getByRole("button", { name: "Ajustes de la vista" });
  const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
  for (const way of [{ status: 400, error: "bad-views" }, {}]) {
    await fault(page, { on: `PUT api/data/types/${SHOP.type.id}/row-ui`, ...way });
    await settings.click();
    await box.getByRole("menuitem", { name: /^Casilla/ }).click();
    await box.getByRole("menuitemradio", { name: way.status ? "En oferta" : "Ninguna" }).click();
    await expect(toast(page)).toContainText("No se pudo guardar el cambio");
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(settings).toBeFocused();
  }
});

test("D-168 · by the keyboard: ticked with the space bar, the next row's box has the focus, and with none left what the list shows", async ({
  page,
}) => {
  await shop(page, { collections: [shopWith(VIEWS)] });
  await expect(names(page)).toHaveCount(3);
  // Tab goes from the chips to the first box, and from it to its row's name.
  await shows(page).getByRole("tab", { name: "Todas" }).focus();
  await page.keyboard.press("Tab");
  await expect(tick(page, "Comprado: Aceite")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(rows(page).first().locator(":focus")).toHaveCount(1);
  await tick(page, "Comprado: Aceite").focus();
  await page.keyboard.press("Space");
  await expect(tick(page, "Comprado: Leche")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tick(page, "Comprado: Tomates")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator(".db-hint")).toHaveText("Nada con estos filtros");
  await expect(shows(page).getByRole("tab", { name: "Pendientes" })).toBeFocused();
});

test("D-168 · a tick the server refuses, or never hears of, is not lost in silence: refused, the row is back and it is said why", async ({
  page,
}) => {
  await shop(page, { collections: [shopWith(VIEWS)] });
  await fault(page, { on: "PUT api/data/rows/s2", status: 400, error: "bad-value" });
  await tick(page, "Comprado: Aceite").click();
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  await expect(tick(page, "Comprado: Aceite")).not.toBeChecked();
  await expect(toast(page)).toBeVisible();
  await expect(toast(page)).not.toContainText("Hecha: Aceite");
  // With no connection it waits to be sent, ticked meanwhile.
  await fault(page, { on: "PUT api/data/rows/s2" });
  await tick(page, "Comprado: Aceite").click();
  await expect(names(page)).toHaveText(["Leche", "Tomates"]);
  await shows(page).getByRole("tab", { name: "Hechas" }).click();
  await expect(names(page)).toHaveText(["Aceite", "Pan"]);
});

test("D-168 · «Nuevo» in the list is to do, and stays in sight with its name being written", async ({
  page,
}) => {
  await shop(page, { collections: [shopWith(VIEWS)] });
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await expect(page.locator(".db-list-row .db-input")).toBeFocused();
  await page.keyboard.type("Queso");
  await page.keyboard.press("Enter");
  await expect(names(page).filter({ hasText: "Queso" })).toHaveCount(1);
  await expect(tick(page, "Comprado: Queso")).not.toBeChecked();
});

test("D-168 · a book ticked in another window leaves «Pendientes» here", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { changes: true });
  await openInTree(page, "Libros");
  await setLayout(page, page.locator(".db"), "Lista");
  await expect(tick(page, "Favorito: Rayuela")).toBeVisible();
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_fav: true } });
  await expect(tick(page, "Favorito: Rayuela")).toHaveCount(0, { timeout: 20_000 });
});

test("D-168 · the list follows the box its collection says that means done, and a list from before is as it was", async ({
  page,
}) => {
  const views = [
    { id: "v_ejemplo1", name: "Lista", layout: "list", box: true },
    { id: "v_ejemplo2", name: "Antes", layout: "list" },
  ];
  const type = { ...shopWith(views).type, done: "f_of", roles: { done: "f_of" } };
  await shop(page, { collections: [{ ...SHOP, type }] });
  await expect(names(page)).toHaveText(["Leche", "Pan", "Tomates"]);
  await expect(tick(page, "En oferta: Leche")).toBeVisible();
  await page.getByRole("tab", { name: "Antes" }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(shows(page)).toHaveCount(0);
  await expect(page.locator(".db-tick")).toHaveCount(0);
});

test("D-173 · in a list, what is done looks as its collection says; one that goes by another box of its own strikes it through", async ({
  page,
}) => {
  const views = [
    { id: "v_ejemplo1", name: "Oferta", layout: "list", box: true },
    { id: "v_ejemplo2", name: "Comprado", layout: "list", box: "f_ok" },
  ];
  const more = { done: "f_of", roles: { done: "f_of" }, doneLook: "dim" };
  await shop(page, { collections: [{ ...SHOP, type: { ...shopWith(views).type, ...more } }] });
  const struck = (where: Locator) =>
    where.evaluate((e) => getComputedStyle(e).textDecorationLine.includes("line-through"));
  await shows(page).getByRole("tab", { name: "Hechas" }).click();
  await expect(names(page)).toHaveText(["Aceite"]);
  await expect(rows(page)).toHaveClass(/look-dim/);
  expect(await struck(names(page))).toBe(false);
  await page.getByRole("tab", { name: "Comprado" }).click();
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  await shows(page).getByRole("tab", { name: "Hechas" }).click();
  await expect(names(page)).toHaveText(["Pan"]);
  await expect.poll(() => struck(names(page))).toBe(true);
});

test("D-140 · where the collection keeps events too, the list opens on all of it and an event has no box", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { collections: [AGENDA] });
  await openInTree(page, "Agenda");
  await setLayout(page, page.locator(".db"), "Lista");
  await expect(names(page)).toHaveText(["Entregar informe", "Reunión"]);
  await expect(page.locator(".db-tick")).toHaveCount(1);
  await shows(page).getByRole("tab", { name: "Pendientes" }).click();
  await expect(names(page)).toHaveText(["Entregar informe"]);
  // One made while it shows what is to do is a task, with its box.
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await expect(page.locator(".db-list-row .db-input")).toBeFocused();
  await page.keyboard.type("Llamar");
  await page.keyboard.press("Enter");
  await expect(tick(page, "Hecha: Llamar")).not.toBeChecked();
  expect((await sent(page, /^POST api\/data/)).at(-1)).toContain('"f_h":false');
});

test("D-168 · «Todas» goes from today on, and what is past after it, as on the phone; what is to do, the soonest first", async ({
  page,
}) => {
  const old = [
    item("g3", "Hace años", { f_d: "2019-03-01", f_h: false }),
    item("g4", "Ayer", { f_d: "2026-12-20", f_h: true }),
  ];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { collections: [{ ...AGENDA, rows: [...AGENDA.rows, ...old] }] });
  await openInTree(page, "Agenda");
  await setLayout(page, page.locator(".db"), "Lista");
  await expect(names(page)).toHaveText(["Entregar informe", "Reunión", "Ayer", "Hace años"]);
  await shows(page).getByRole("tab", { name: "Pendientes" }).click();
  await expect(names(page)).toHaveText(["Hace años", "Entregar informe"]);
});

test("D-168 · two lists of one page: each shows what was chosen in it, and the keyboard stays in its own; one with all the rules a filter takes still loads", async ({
  page,
}) => {
  const full = Array.from({ length: 20 }, () => ({ field: "f_t", op: "not_empty" }));
  const blocks = [
    { id: "b1", type: "database", source: SHOP.type.id, view: { layout: "list", box: "f_ok" } },
    {
      id: "b2",
      type: "database",
      source: SHOP.type.id,
      view: { layout: "list", box: "f_of", filter: full },
    },
  ];
  await page.setViewportSize({ width: 1440, height: 1200 });
  await openApp(page, "/?still", {
    collections: [SHOP],
    pages: [{ id: "casa", title: "Casa", spec: { version: 1, blocks } }],
  });
  await openInTree(page, "Casa");
  const [first, second] = [page.locator(".db").nth(0), page.locator(".db").nth(1)];
  const of = (db: Locator) => db.locator(".db-list-row .db-card-title .db-cell");
  await expect(of(second)).toHaveText(["Leche", "Pan", "Tomates"]);
  // The filter is full: the box's rule is not one more of what is asked.
  const asked = await sent(page, /"not_empty"/);
  expect(asked.length).toBeGreaterThan(0);
  for (const a of asked) expect(a).not.toContain('"f_of"');
  await first.getByRole("tab", { name: "Hechas" }).click();
  await expect(of(first)).toHaveText(["Pan"]);
  await expect(of(second)).toHaveText(["Leche", "Pan", "Tomates"]);
  for (const name of ["Leche", "Pan", "Tomates"]) {
    await tick(second, `En oferta: ${name}`).focus();
    await page.keyboard.press("Space");
    await expect(tick(second, `En oferta: ${name}`)).toHaveCount(0);
  }
  await expect(second.getByRole("tab", { name: "Pendientes" })).toBeFocused();
});

test("D-168 · a page's table as a list asks the server for what is to do; loaded again, it goes by the same box", async ({
  page,
}) => {
  const block = { id: "b1", type: "database", source: SHOP.type.id, view: { layout: "table" } };
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    collections: [SHOP],
    sharedPages: true,
    pages: [{ id: "casa", title: "Casa", spec: { version: 1, blocks: [block] } }],
  });
  await openInTree(page, "Casa");
  await setLayout(page, page.locator(".db"), "Lista");
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
  expect((await sent(page, /"unchecked"/)).length).toBeGreaterThan(0);
  await expect
    .poll(async () => (await sent(page, /^PUT api\/pages\/casa/)).at(-1) ?? "")
    .toContain('"box":"f_ok"');
  await page.reload();
  await openInTree(page, "Casa");
  await expect(names(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
});

test("D-168 · the list in English, at a narrow window too", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await openApp(page, "/?still", { language: "en", collections: [shopWith(VIEWS)] });
  await page.getByRole("button", { name: /^Show the sidebar/ }).click();
  await openInTree(page, "Compra");
  const what = page.getByRole("tablist", { name: "What to show" });
  await expect(what.getByRole("tab")).toHaveText(["To do", "Done", "All"]);
  await page.getByRole("button", { name: "View settings" }).click();
  await expect(page.getByRole("menuitem", { name: /^Checkbox/ })).toContainText("Comprado");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: /^Checkbox/ })).toHaveCount(0);
  await tick(page, "Comprado: Aceite").click();
  await expect(toast(page)).toContainText("Done: Aceite");
  expect(await page.locator(".db").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const main = (page: Page, name: string) =>
    page.locator(".m-item-main").filter({
      has: page.locator(".m-item-title", { hasText: new RegExp(`^${name}$`) }),
    });
  const titles = (page: Page) => page.locator(".m-swipe-row .m-item-title");
  const open = async (page: Page, name: string, opts: Parameters<typeof openApp>[2]) => {
    await page.clock.setFixedTime(NOW);
    await openApp(page, "/?still", opts);
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await main(page, name).tap();
  };

  test("D-168 · the list made on the computer is the phone's too, by its box, in a collection with no role", async ({
    page,
  }) => {
    await open(page, "Compra", { collections: [shopWith(VIEWS)] });
    await expect(titles(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
    await page
      .locator(".m-swipe-row", { hasText: "Aceite" })
      .getByRole("button", { name: "Hecha" })
      .tap();
    await expect(titles(page)).toHaveText(["Leche", "Tomates"]);
    await expect(toast(page)).toContainText("Hecha: Aceite");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(titles(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
    // Its table there is as it was: every row, with nothing to tick.
    await page.getByRole("tablist", { name: "Vistas" }).getByRole("tab", { name: "Tabla" }).tap();
    await expect(titles(page)).toHaveCount(4);
    await expect(shows(page)).toHaveCount(0);
  });

  test("D-168 · the phone's list in English: refused it is back, not heard of it waits, and what another device ticks leaves", async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    await openApp(page, "/?still", { language: "en", collections: [shopWith(VIEWS)] });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await main(page, "Compra").tap();
    const chips = page.getByRole("tablist", { name: "What to show" });
    await expect(chips.getByRole("tab")).toHaveText(["To do", "Done", "All"]);
    const done = page
      .locator(".m-swipe-row", { hasText: "Aceite" })
      .getByRole("button", { name: "Done" });
    await fault(page, { on: "PUT api/data/rows/s2", status: 400, error: "bad-value" });
    await done.tap();
    await expect(titles(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
    await expect(toast(page)).not.toContainText("Done: Aceite");
    await fault(page, { on: "PUT api/data/rows/s2" });
    await done.tap();
    await expect(titles(page)).toHaveText(["Leche", "Tomates"]);
  });

  test("D-168 · a list that cannot be changed shows its boxes and ticks none", async ({ page }) => {
    const { type, ...rest } = shopWith(VIEWS);
    await open(page, "Compra", { collections: [{ ...rest, type: { ...type, readOnly: true } }] });
    const own = page
      .locator(".m-swipe-row", { hasText: "Aceite" })
      .getByRole("button", { name: "Hecha" });
    await expect(own).toHaveCount(1);
    await expect(own).toBeDisabled();
  });

  test("D-168 · in a page, a list has its box and what it shows, 48 px high", async ({ page }) => {
    const view = { layout: "list", box: "f_ok" };
    const block = { id: "b1", type: "database", source: SHOP.type.id, view };
    await open(page, "Casa", {
      collections: [SHOP],
      pages: [{ id: "casa", title: "Casa", spec: { version: 1, blocks: [block] } }],
    });
    await expect(titles(page)).toHaveText(["Aceite", "Leche", "Tomates"]);
    const done = shows(page).getByRole("tab", { name: "Hechas" });
    expect(Math.round((await done.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(48);
    await done.tap();
    await expect(titles(page)).toHaveText(["Pan"]);
  });
});
