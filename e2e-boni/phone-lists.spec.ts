import { expect, type Locator, type Page, test } from "@playwright/test";
import { FILTER_REPLY, filterTurn, TEXT_REPLY } from "./agent-scenarios.ts";
import { elsewhere, emit, fault, openApp, recorded, TEMPLATE, touch } from "./fixtures.ts";

/**
 * The phone's lists and what is around them (task 221; docs/design-guide.md, «El móvil»): what each record says, their
 * search, views and order, a collection inside a page, a record's properties, «Papelera», and the phone held sideways.
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const NOW = new Date("2026-12-21T10:00:00+01:00");
const text = (id: string, name: string) => ({ id, key: id, name, type: "text" });

const MOVEMENTS = {
  type: {
    id: "t_01m7movimiento",
    key: "movimiento",
    name: "Movimiento",
    titleField: "f_t",
    roles: { date: "f_d", amount: "f_a" },
    fields: [
      text("f_t", "Título"),
      { id: "f_d", key: "fecha", name: "Fecha", type: "date" },
      { id: "f_a", key: "importe", name: "Importe", type: "number" },
      {
        id: "f_c",
        key: "categoria",
        name: "Categoría",
        type: "relation",
        relation: { target: "t_cat", many: false },
      },
      { id: "f_b", key: "conciliado", name: "Conciliado", type: "checkbox" },
      { id: "f_x", key: "fijo", name: "Fijo", type: "checkbox" },
    ],
  },
  rows: [
    {
      id: "mv1",
      values: { f_t: "2025-12-30-01-118", f_d: "2025-12-30", f_a: -2.4, f_c: "c2", f_b: false },
    },
    {
      id: "mv2",
      values: {
        f_t: "2026-12-21-62-662",
        f_d: "2026-12-21",
        f_a: -106.46,
        f_c: "c1",
        f_b: true,
        f_x: false,
      },
    },
  ],
  titles: { c1: "comida/super", c2: "bebida/cafe" },
};
const event = (id: string, title: string, day: string, time?: string) => ({
  id,
  values: { f_t: title, f_d: day, ...(time ? { f_h: time } : {}) },
});
const AGENDA = {
  type: {
    id: "t_01m7agenda",
    key: "agenda",
    name: "Agenda",
    titleField: "f_t",
    calendar: true,
    roles: { date: "f_d", time: "f_h" },
    fields: [
      text("f_t", "Título"),
      { id: "f_d", key: "fecha", name: "Fecha", type: "date" },
      { id: "f_h", key: "hora", name: "Hora", type: "time" },
    ],
  },
  rows: [
    event("a1", "Tutoría", "2026-11-07"),
    event("a2", "Cena", "2026-12-21", "21:00"),
    event("a3", "Viaje", "2027-01-04"),
    event("a4", "Dentista", "2026-12-21", "09:00"),
    event("a5", "Ensayo", "2026-12-20"),
  ],
};
const PEOPLE = {
  type: {
    id: "t_01m7persona",
    key: "persona",
    name: "Personas",
    titleField: "f_t",
    fields: [
      text("f_t", "Nombre"),
      { id: "f_n", key: "nacimiento", name: "Nacimiento", type: "date" },
    ],
  },
  rows: [
    { id: "p1", values: { f_t: "Zoe Ejemplo", f_n: "2001-05-02" } },
    { id: "p2", values: { f_t: "Álvaro Ejemplo", f_n: "1970-05-02" } },
    { id: "p3", values: { f_t: "berta ejemplo", f_n: "1990-05-02" } },
  ],
};
const view = (id: string, name: string, more: object = {}) => ({
  id,
  name,
  layout: "table",
  ...more,
});
const TASKS = {
  type: {
    id: "t_01m7tarea",
    key: "tarea",
    name: "Tareas",
    titleField: "f_t",
    done: "f_h",
    roles: { date: "f_d", done: "f_h" },
    fields: [
      text("f_t", "Título"),
      { id: "f_d", key: "dia", name: "Día", type: "date" },
      { id: "f_h", key: "hecha", name: "Hecha", type: "checkbox" },
    ],
    rowUi: {
      open: false,
      hidden: [],
      views: [
        view("v_ejemplo1", "Todo"),
        view("v_ejemplo2", "Huerto", {
          filter: [{ field: "f_t", op: "contains", value: "huerto" }],
          sort: { field: "f_t", desc: true },
        }),
        view("v_ejemplo3", "Terminadas", { filter: [{ field: "f_h", op: "checked" }] }),
      ],
    },
  },
  rows: [
    { id: "k1", values: { f_t: "Agua del huerto", f_d: "2026-12-23" } },
    { id: "k2", values: { f_t: "Vallar el huerto", f_d: "2026-12-22" } },
    { id: "k3", values: { f_t: "Llamar a Ana", f_d: "2026-12-01" } },
    { id: "k4", values: { f_t: "Pagar la luz", f_d: "2026-12-02", f_h: true } },
  ],
};
const collections = [MOVEMENTS, AGENDA, PEOPLE, TASKS];

const main = (page: Page, name: string) =>
  page.locator(".m-item-main").filter({
    has: page.locator(".m-item-title", { hasText: new RegExp(`^${name}$`) }),
  });
const titles = (page: Page) => page.locator(".m-swipe-row .m-item-title");
const subs = (page: Page) => page.locator(".m-swipe-row .m-item-sub");
/** In whole pixels: a layout of 48 px measures 47.99998. */
const height = async (el: Locator) => Math.round((await el.boundingBox())?.height ?? 0);
async function openList(page: Page, name: string, opts: Parameters<typeof openApp>[2] = {}) {
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { collections, ...opts });
  await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
  await main(page, name).tap();
}

test("a movement says its amount, what it was and its day, in its list and on its page (126, 291)", async ({
  page,
}) => {
  await openList(page, "Movimiento");
  // The latest first; the year of one that is not of this one.
  await expect(titles(page)).toHaveText(["−106,46 € · comida/super", "−2,40 € · bebida/cafe"]);
  await expect(subs(page)).toHaveText(["21 dic", "30 dic 2025"]);
  await titles(page).first().tap();
  // Each chip says which field it is; a box only when it is ticked.
  await expect(page.locator(".m-row-chips .m-chip")).toHaveText([
    "Fecha 21 dic",
    "Importe −106,46 €",
    "Categoría comida/super",
    "Conciliado",
    "Propiedades",
  ]);
});

test("«Propiedades»: what hides a field says so, and its value has the whole width (290)", async ({
  page,
}) => {
  await openList(page, "Movimiento");
  await titles(page).first().tap();
  await page.locator(".m-chip.ghost").tap();
  const prop = page.locator(".m-bottom-sheet .row-prop").filter({ hasText: "Importe" });
  const hide = prop.getByRole("button", { name: "Ocultar «Importe»" });
  await expect(hide).toHaveText("Ocultar");
  expect(await height(hide)).toBeGreaterThanOrEqual(48);
  const place = await prop.evaluate((el) => {
    const [name, value] = [".row-prop-name", ".row-prop-value"].map((x) =>
      el.querySelector(x)?.getBoundingClientRect(),
    );
    return { under: (value?.top ?? 0) >= (name?.bottom ?? 0), width: value?.width ?? 0 };
  });
  expect(place.under).toBe(true);
  expect(place.width).toBeGreaterThan(320);
  await hide.tap();
  await page.locator(".m-bottom-sheet .row-hidden-toggle").tap();
  await expect(page.getByRole("button", { name: "Mostrar «Importe»" })).toHaveText("Mostrar");
});

test("a list with days opens at today, one without goes by title (139)", async ({ page }) => {
  await openList(page, "Agenda");
  await expect(page.locator(".m-screen .m-label")).toHaveText(["Próximos", "Anteriores"]);
  await expect(titles(page)).toHaveText(["Dentista", "Cena", "Viaje", "Ensayo", "Tutoría"]);
  await expect(subs(page)).toHaveText(["21 dic", "21 dic", "4 ene 2027", "20 dic", "7 nov"]);
  await page.getByRole("button", { name: "Atrás" }).tap();
  await main(page, "Personas").tap();
  await expect(titles(page)).toHaveText(["Álvaro Ejemplo", "berta ejemplo", "Zoe Ejemplo"]);
});

test("a list is searched, by what its rows say too, and found so on the way back (139)", async ({
  page,
}) => {
  await openList(page, "Movimiento");
  const box = page.getByRole("searchbox", { name: "Buscar" });
  expect(await height(page.locator(".m-searchbar"))).toBeGreaterThanOrEqual(48);
  await box.tap();
  await box.pressSequentially("CAFÉ", { delay: 40 });
  await expect(titles(page)).toHaveText(["−2,40 € · bebida/cafe"]);
  await box.fill("106,46");
  await expect(titles(page)).toHaveText(["−106,46 € · comida/super"]);
  await titles(page).first().tap();
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(box).toHaveValue("106,46");
  await expect(titles(page)).toHaveCount(1);
  await box.fill("nada así");
  await expect(page.locator(".m-hint")).toHaveText("Sin resultados");
  await page.getByRole("button", { name: "Borrar la búsqueda" }).tap();
  await expect(titles(page)).toHaveCount(2);
});

test("a list with no saved views is filtered from its button, and the filter is the view's (139)", async ({
  page,
}) => {
  await openList(page, "Movimiento");
  const button = page.getByRole("button", { name: "Filtrar" });
  expect(await height(button)).toBeGreaterThanOrEqual(48);
  await button.tap();
  await page.getByRole("button", { name: "Añadir filtro" }).tap();
  await page.getByRole("menuitem", { name: "Conciliado" }).tap();
  await expect(titles(page)).toHaveText(["−106,46 € · comida/super"]);
  const editor = page.locator(".pop-box");
  await expect(editor).toBeVisible();
  const at = await editor.boundingBox();
  expect(at?.x).toBeGreaterThanOrEqual(0);
  expect((at?.x ?? 0) + (at?.width ?? 0)).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  // Put away, the button says there is one; gone back to, it is still there.
  await button.tap();
  await expect(page.locator(".db-bar")).toHaveCount(0);
  await expect(button).toHaveClass(/\bon\b/);
  await titles(page).first().tap();
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(titles(page)).toHaveCount(1);
  await expect
    .poll(async () => (await recorded(page)).requests.some((r) => /PUT .*row-ui/.test(r)))
    .toBe(true);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("a list has the collection's saved views, each with its filter and its order (139)", async ({
  page,
}) => {
  await openList(page, "Tareas");
  const chips = page.getByRole("tablist", { name: "Qué ver" });
  await expect(chips).toBeVisible();
  await expect(titles(page)).toHaveText(["Llamar a Ana", "Vallar el huerto", "Agua del huerto"]);
  const views = page.getByRole("tablist", { name: "Vistas" });
  await expect(views.getByRole("tab")).toHaveText(["Todo", "Huerto", "Terminadas"]);
  await views.getByRole("tab", { name: "Huerto" }).tap();
  await expect(titles(page)).toHaveText(["Vallar el huerto", "Agua del huerto"]);
  // A view that says which are done itself: what is to do would leave it empty.
  await views.getByRole("tab", { name: "Terminadas" }).tap();
  await expect(titles(page)).toHaveText(["Pagar la luz"]);
  await expect(chips).toHaveCount(0);
});

test("a collection inside a page is the phone's own list, its controls 48 px high (254)", async ({
  page,
}) => {
  const block = { id: "b1", type: "database", source: AGENDA.type.id, view: { layout: "table" } };
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", {
    collections,
    pages: [{ id: "dia", title: "Mi día", spec: { version: 1, blocks: [block] } }],
  });
  await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
  await main(page, "Mi día").tap();
  await expect(titles(page)).toHaveText(["Dentista", "Cena", "Viaje", "Ensayo", "Tutoría"]);
  await expect(subs(page).first()).toHaveText("21 dic");
  await expect(page.locator(".db-table")).toHaveCount(0);
  for (const b of await page.locator(".db button:visible").all())
    expect(await height(b), (await b.getAttribute("class")) ?? "").toBeGreaterThanOrEqual(48);
  expect(await page.locator(".db").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  // Back from a record, the page.
  await titles(page).first().tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(page.locator(".db")).toBeVisible();
});

test("«Papelera» and Boni's own pages are in «Páginas»; what was deleted comes back (252)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: [
      { id: "viaje", title: "Viaje", spec: { version: 1, blocks: [] } },
      TEMPLATE("uso-ia"),
      TEMPLATE("actividad"),
    ],
  });
  await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
  await expect(main(page, "Uso de la IA")).toBeVisible();
  await expect(main(page, "Actividad")).toBeVisible();
  await main(page, "Viaje").tap();
  await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
  await page.getByRole("menuitem", { name: "Mover a la papelera" }).tap();
  await expect(main(page, "Viaje")).toHaveCount(0);
  await main(page, "Papelera").tap();
  const bin = page.getByRole("dialog", { name: "Papelera" });
  await expect.poll(() => bin.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  const back = bin.getByRole("button", { name: "Restaurar" });
  expect(await height(back)).toBeGreaterThanOrEqual(48);
  await back.tap();
  await expect(page.locator(".toast")).toContainText("Página restaurada");
  await page.keyboard.press("Escape");
  await expect(bin).toHaveCount(0);
  await expect(main(page, "Viaje")).toBeVisible();
});

test("«Auditoría»'s six kinds of who are read whole (128)", async ({ page }) => {
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await openApp(page, "/?still");
    await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
    await page.getByRole("button", { name: "Conversaciones" }).tap();
    await page.locator(".chat-drawer-foot").getByRole("button", { name: "Auditoría" }).tap();
    const kinds = page.locator(".audit-filters .segmented button");
    await expect(kinds).toHaveText([
      "Todos",
      "Modelos",
      "MCP",
      "Boni",
      "Automatizaciones",
      "Personas",
    ]);
    for (const k of await kinds.all()) {
      expect(await k.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await height(k)).toBeGreaterThanOrEqual(48);
    }
  }
});

test("a phone held sideways is still the phone, with what was open (328)", async ({ page }) => {
  await openList(page, "Movimiento");
  await titles(page).first().tap();
  await page.locator(".m-chip.ghost").tap();
  const sheet = page.locator(".m-bottom-sheet");
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(sheet).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sheet).toBeVisible();
  expect((await recorded(page)).requests.filter((r) => /^PUT(?!.*language)/.test(r))).toEqual([]);
});

test("a list or a page's collection the server does not give says so in its place, in English too, and loads when asked (139, 254)", async ({
  page,
}) => {
  const block = { id: "b1", type: "database", source: AGENDA.type.id, view: { layout: "table" } };
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", {
    language: "en",
    collections,
    pages: [{ id: "dia", title: "Mi día", spec: { version: 1, blocks: [block] } }],
  });
  const failed = page.locator(".load-failed:visible");
  const again = failed.getByRole("button", { name: "Try again" });
  await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
  await fault(page, { on: "GET api/data/types/t_01m7persona/rows", status: 500, error: "disk" });
  await main(page, "Personas").tap();
  await expect(failed).toContainText("Couldn't load it");
  await expect(titles(page)).toHaveCount(0);
  await fault(page, null);
  await again.tap();
  await expect(titles(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Back" }).tap();
  // In a page, with no answer at all.
  await fault(page, { on: "POST api/data/blocks/rows" });
  await main(page, "Mi día").tap();
  await expect(failed).toContainText("Offline");
  await fault(page, null);
  await again.tap();
  await expect(titles(page).first()).toHaveText("Dentista");
  await expect(subs(page).first()).toHaveText("21 Dec");
});

test("task 285 · a row ticked in a list that goes by its box stays under the finger, also when it is refused, and is put in order on leaving the rows", async ({
  page,
}) => {
  const views = [view("v_ejemplo1", "Todo", { sort: { field: "f_h", desc: false } })];
  const tasks = { ...TASKS, type: { ...TASKS.type, rowUi: { ...TASKS.type.rowUi, views } } };
  await openList(page, "Tareas", { collections: [tasks] });
  const chips = page.getByRole("tablist", { name: "Qué ver" });
  const all = chips.getByRole("tab", { name: "Todas" });
  await all.tap();
  const before = ["Agua del huerto", "Vallar el huerto", "Llamar a Ana", "Pagar la luz"];
  await expect(titles(page)).toHaveText(before);
  const first = page.locator(".m-swipe-row").first();
  // Where the next tap goes: on the same row, to take it back.
  await first.getByRole("button", { name: "Hecha" }).tap();
  await expect(first.locator(".m-item-title.done")).toHaveText("Agua del huerto");
  await expect(titles(page)).toHaveText(before);
  for (const way of [{ status: 400, error: "bad-value" }, {}]) {
    await fault(page, { on: "PUT api/data/rows/k2", ...way });
    await page.locator(".m-swipe-row").nth(1).getByRole("button", { name: "Hecha" }).tap();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(titles(page)).toHaveText(before);
    await fault(page, null);
  }
  // Taken back and ticked again from the menu a long press opens, which is drawn over the list.
  for (const said of ["Sin hacer", "Hecha"]) {
    await touch(page, first, { holdMs: 700 });
    const sheet = page.locator(".m-bottom-sheet");
    await sheet.getByRole("button", { name: said }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(titles(page)).toHaveText(before);
  }
  await all.tap();
  await expect(titles(page).first()).not.toHaveText("Agua del huerto");
});

test("D-113 · «Pendientes» goes with what he writes to Boni from the list, and «Todas» leaves nothing out", async ({
  page,
}) => {
  await openList(page, "Tareas", { agent: { "POST api/agent/turn": [TEXT_REPLY] } });
  await expect(titles(page).first()).toBeVisible();
  const tab = (name: RegExp) => page.locator(".m-tabs").getByRole("button", { name });
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  const sent = async (words: string) => {
    await tab(/^Boni/).tap();
    await box.fill(words);
    await box.press("Enter");
    const find = async () =>
      (await recorded(page)).requests.find(
        (r) => r.startsWith("POST api/agent/turn ") && r.includes(words),
      ) ?? "";
    await expect.poll(find).not.toBe("");
    // The keyboard away: the tabs are back.
    await box.blur();
    return JSON.parse((await find()).split(" ").slice(2).join(" ")).screen.open;
  };
  const list = { kind: "collection", id: "t_01m7tarea", before: true };
  expect(await sent("cuántas quedan")).toMatchObject({
    ...list,
    filter: [{ field: "f_h", op: "unchecked" }],
  });
  await tab(/^Páginas/).tap();
  await main(page, "Tareas").tap();
  await page.getByRole("tablist", { name: "Qué ver" }).getByRole("tab", { name: "Todas" }).tap();
  const all = await sent("y en total");
  expect(all).toMatchObject(list);
  expect(all).not.toHaveProperty("filter");
});

test("a task ticked in the phone's list that the server refuses is not left ticked (254)", async ({
  page,
}) => {
  await openList(page, "Tareas");
  const row = page.locator(".m-swipe-row", { hasText: "Vallar el huerto" });
  const tick = row.getByRole("button", { name: "Hecha" });
  await fault(page, { on: "PUT api/data/rows/k2", status: 400, error: "bad-value" });
  await tick.tap();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(row.locator(".m-item-title.done")).toHaveCount(0);
  await expect(tick).toBeVisible();
});

/** Asked in «Boni», the phone's third tab; the collection it filters opens in «Páginas». */
async function askBoni(page: Page, text: string) {
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
  const box = page.locator("textarea").first();
  await box.fill(text);
  await box.press("Enter");
}
const DONE_REPLY = filterTurn("tarea", [{ field: "f_h", op: "checked" }], "Terminadas");

test("«enséñame las terminadas» (F9, task 293): the phone's list is what Boni filters, as the computer's table; the bar says it, a record opened comes back to it, × takes it off and «Guardar en la vista» keeps it", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", {
    collections,
    agent: { "POST api/agent/turn": [DONE_REPLY, DONE_REPLY] },
  });
  await askBoni(page, "enséñame las terminadas");
  const bar = page.locator(".boni-filter");
  const chips = page.getByRole("tablist", { name: "Qué ver" });
  await expect(bar).toContainText("Filtrado por Boni: Hecha");
  // What is to do, the list's own first choice, would leave it empty.
  await expect(titles(page)).toHaveText(["Pagar la luz"]);
  await expect(chips).toHaveCount(0);
  const [off, keep] = ["Quitar el filtro de Boni", "Guardar en la vista"].map((name) =>
    bar.getByRole("button", { name }),
  ) as [Locator, Locator];
  expect(await height(off)).toBeGreaterThanOrEqual(48);
  expect(await height(keep)).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: "e2e-boni/screenshots/phone-boni-filter.png" });
  // A record opens over its list, and Back finds it as it was.
  await titles(page).first().tap();
  await expect(titles(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(bar).toBeVisible();
  await expect(titles(page)).toHaveText(["Pagar la luz"]);
  // Temporary, never in the view: off, the list is the one before.
  const kept = async () =>
    (await recorded(page)).requests.filter((r) => /PUT .*row-ui/.test(r)).length;
  expect(await kept()).toBe(0);
  await off.tap();
  await expect(bar).toHaveCount(0);
  await expect(chips).toBeVisible();
  await expect(titles(page)).toHaveText(["Llamar a Ana", "Vallar el huerto", "Agua del huerto"]);
  // Kept, it is the view's, with the same rows.
  await askBoni(page, "enséñame las terminadas");
  await keep.tap();
  await expect(bar).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Pagar la luz"]);
  await expect.poll(kept).toBe(1);
  // Somewhere else, it is over.
  await page.getByRole("button", { name: "Atrás" }).tap();
  await expect(bar).toHaveCount(0);
});

test("what Boni filters on the phone is looked for in every row of a large collection, in English too (task 293)", async ({
  page,
}) => {
  const late = filterTurn(
    "libros",
    [{ field: "f_titulo", op: "contains", value: "ejemplo 4999" }],
    "The last one",
  );
  await openApp(page, "/?still", {
    language: "en",
    books: 4997,
    agent: { "POST api/agent/turn": [late] },
  });
  await askBoni(page, "show me the last one");
  await expect(page.locator(".boni-filter")).toContainText("Filtered by Boni:");
  await expect(titles(page)).toHaveText(["Libro de ejemplo 4999"]);
  await expect(page.locator(".db-left")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Boni's filter" })).toBeVisible();
});

test("no connection halfway: the list Boni filters says where it looked, asks once, and «Cargar el resto» goes on (task 293)", async ({
  page,
}) => {
  const late = filterTurn(
    "libros",
    [{ field: "f_titulo", op: "contains", value: "ejemplo 4999" }],
    "El último",
  );
  await openApp(page, "/?still", { books: 4997, agent: { "POST api/agent/turn": [late] } });
  const parts = (how: "cut" | null) =>
    page.evaluate((h) => {
      (window as unknown as Record<string, unknown>).__parts = h;
    }, how);
  const asked = async () =>
    (await recorded(page)).requests.filter((r) => r.includes("rows?after=")).length;
  await parts("cut");
  await askBoni(page, "enséñame el último");
  const left = page.locator(".db-left");
  await expect(left).toContainText("Cargar el resto");
  await expect(page.locator(".m-hint")).toHaveText("Sin resultados");
  // Without a connection it does not go on asking by itself: once for the filter, once for the button.
  expect(await asked()).toBe(1);
  const rest = left.getByRole("button", { name: "Cargar el resto" });
  await rest.tap();
  await expect.poll(asked).toBe(2);
  await expect(rest).toBeVisible();
  await parts(null);
  await rest.tap();
  await expect(titles(page)).toHaveText(["Libro de ejemplo 4999"]);
  await expect(left).toHaveCount(0);
});

test("a book read on another device joins the list Boni filters, and a filter the server does not keep says so and stays (task 293)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    changes: true,
    agent: { "POST api/agent/turn": [FILTER_REPLY] },
  });
  await askBoni(page, "enséñame los leídos");
  await expect(titles(page)).toHaveText(["Ficciones"]);
  await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
    values: { f_titulo: "Zama", f_estado: "o_leido" },
  });
  await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
    values: { f_titulo: "Otro sin leer", f_estado: "o_pendiente" },
  });
  await expect(titles(page)).toHaveText(["Ficciones", "Zama"], { timeout: 15_000 });
  await fault(page, { on: "PUT api/data/types/t_libro/row-ui", status: 500, error: "disk" });
  await page.getByRole("button", { name: "Guardar en la vista" }).tap();
  await expect(page.locator(".toast")).toContainText("No se pudo guardar el cambio");
  await expect(titles(page)).toHaveText(["Ficciones", "Zama"]);
});

test("the name of a home-screen widget's view opens that view in its collection, over what was open (task 364)", async ({
  page,
}) => {
  await openList(page, "Movimiento");
  // What its press sends the app (ListWidget.kt): `ListRules.View.target`.
  await emit(page, { type: "navigate", screen: "view:t_01m7tarea:v_ejemplo2" });
  const views = page.getByRole("tablist", { name: "Vistas" });
  await expect(views.getByRole("tab", { name: "Huerto" })).toHaveAttribute("aria-selected", "true");
  await expect(titles(page)).toHaveText(["Vallar el huerto", "Agua del huerto"]);
  // One that was deleted: its collection, on the first of those it has.
  await emit(page, { type: "navigate", screen: "view:t_01m7tarea:v_eliminada" });
  await expect(views.getByRole("tab", { name: "Todo" })).toHaveAttribute("aria-selected", "true");
});
