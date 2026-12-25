import { expect, type Page, test } from "@playwright/test";
import { CARD_DETAILED } from "./agent-scenarios.ts";
import { sent } from "./automations-kit.ts";
import {
  elsewhere,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  PAGE_FROM_HOME,
} from "./fixtures.ts";

/**
 * Boni with the keyboard alone (task 221): a dialog takes, keeps and gives back the focus, the sidebar's tree is one
 * stop of Tab with the arrows inside, nothing leaves the focus on nothing; and the top bar and Boni's window fit a
 * narrow window.
 */
const LONG = "Presupuesto y papeles de la reforma de la cocina con todas las medidas "
  .repeat(2)
  .trim();
const page1 = (id: string, title: string, parent: string | null = null) => ({
  ...PAGE_FROM_HOME,
  id,
  title,
  parent,
  spec: { version: 1 as const, blocks: [] },
});
const PAGES = [page1("casa", "Casa"), page1("obra", "Obra", "casa"), page1("viaje", "Viaje")];
const INBOX = { agent: { "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }] } };

/** What has the focus, as a screen reader would name it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return "nothing";
    return el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
  });
const inside = (page: Page, box: string) =>
  page.evaluate((b) => !!document.activeElement?.closest(b), box);
test("problem 140 · «Buscar» keeps Tab inside, Esc closes it from a result and the focus goes back", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  await page.locator(".foot-btn").focus();
  await page.keyboard.press("Control+k");
  const find = page.getByRole("dialog", { name: "Buscar" });
  await expect(find.getByRole("combobox")).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(page, ".find-box")).toBe(true);
  }
  await find.getByRole("option", { name: "Viaje" }).focus();
  await page.keyboard.press("Escape");
  await expect(find).toHaveCount(0);
  expect(await focused(page)).toBe("Ajustes");
});

test("problems 232 and 265 · «Ajustes» takes the focus, keeps it through «Entrar» and gives it back", async ({
  page,
}) => {
  await openApp(page, "/?still", { legacy: true, pages: PAGES });
  await page.locator(".foot-btn").focus();
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog", { name: "Ajustes" });
  await expect(modal).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await inside(page, ".modal")).toBe(true);
  await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("Cerrar");
  await modal.getByLabel("Usuario").fill("ejemplo");
  await modal.getByLabel("Contraseña").fill("una-contrasena-larga");
  await modal.getByRole("button", { name: "Entrar" }).press("Enter");
  await expect(modal).toContainText("Conectado como ejemplo · portatil");
  await expect.poll(() => inside(page, ".modal")).toBe(true);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  expect(await focused(page)).toBe("Ajustes");
});

test("task 287 · unlocking a private collection and its parts' levels keep Tab inside, Esc closes only the one on top and the focus goes back", async ({
  page,
}) => {
  await openApp(page, "/?still", { agenda: true });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Documentos", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Documentos");
  const pill = page.locator(".protect-pill");
  await pill.click();
  await page.getByRole("menuitem", { name: "Desbloquear…" }).click();
  const unlock = page.getByRole("dialog", { name: "Desbloquear «Documentos»" });
  await expect(unlock).toBeFocused();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(page, ".unlock-box")).toBe(true);
  }
  await unlock.getByRole("textbox").fill("Docu");
  await page.keyboard.press("Escape");
  await expect(unlock).toHaveCount(0);
  await expect(page.locator(".topbar h1")).toHaveText("Documentos");
  await expect(pill).toBeFocused();
  await pill.click();
  await page.getByRole("menuitem", { name: "Una parte con otro nivel…" }).click();
  const parts = page.getByRole("dialog", { name: "Partes de «Documentos» con otro nivel" });
  await expect(parts).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(page, ".rules-box")).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(parts).toHaveCount(0);
  await expect(pill).toBeFocused();
});

/** A collection whose two rules lost their column: one closes, the other opened a part of it. */
const RECETAS = {
  type: {
    id: "t_receta",
    key: "receta",
    name: "Recetas",
    icon: "",
    titleField: "f_nombre",
    count: 1,
    level: "opaque",
    fields: [
      { id: "f_nombre", key: "nombre", name: "Nombre", type: "text" },
      { id: "f_tipo", key: "tipo", name: "Tipo de plato", type: "text" },
    ],
    rowUi: { open: true, hidden: [] },
    rules: [
      {
        id: "r_1",
        filter: [{ field: "f_tipo", op: "is", value: "o_familia" }],
        level: "restricted",
        holds: "all",
      },
      {
        id: "r_2",
        filter: [{ field: "f_quitada", op: "is", value: "x" }],
        level: "visible",
        holds: "none",
      },
      { id: "r_3", filter: [{ field: "f_tipo", op: "is", value: "Postre" }], level: "visible" },
    ],
  },
  rows: [{ id: "rec1", values: { f_nombre: "Tarta de ejemplo", f_tipo: "Postre" } }],
  inTree: true,
};
const SAID = {
  es: [
    "Una columna suya ha cambiado: vale para todos los elementos",
    "no abre ningún elemento hasta",
  ],
  en: ["A column of it has changed: it holds for every item", "it opens no item until"],
} as const;
for (const [language, width] of [
  ["es", 1280],
  ["es", 390],
  ["en", 390],
] as const)
  test(`D-100 · a rule of «Partes con otro nivel» whose column changed says whole what it does now (${language}, ${width} px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const table = {
      id: "b_t",
      type: "database",
      source: "t_receta",
      view: { layout: "table" },
    };
    const cocina = { id: "cocina", title: "Cocina", spec: { version: 1, blocks: [table] } };
    await openApp(page, "/?still", { language, collections: [RECETAS], pages: [cocina] });
    // A phone has the level's button in a page's table.
    if (width === 390) {
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^(Páginas|Pages)$/ })
        .click();
      await page.locator(".m-item-main", { hasText: "Cocina" }).click();
    } else await openInTree(page, "Recetas");
    await page.locator(".protect-pill").click();
    await page.getByRole("menuitem", { name: /^(Partes con otro|Parts with)/ }).click();
    const rows = page.locator(".rules-box .rule-row");
    await expect(rows).toHaveCount(3);
    for (const i of [0, 1] as const) {
      const said = rows.nth(i).locator(".rule-when > span");
      await expect(said).toContainText(SAID[language][i]);
      const cut = await said.evaluate((e) => {
        const box = e.getBoundingClientRect();
        const around = (e.closest(".rules-box") as HTMLElement).getBoundingClientRect();
        return e.scrollWidth > e.clientWidth || box.right > around.right || box.width < 100;
      });
      expect(cut).toBe(false);
    }
    // What it asked for has no word of his any more: never its id.
    await expect(rows.nth(0)).toContainText(
      language === "es" ? "algo que ya no está" : "something no longer there",
    );
    await expect(rows.nth(0)).not.toContainText("o_familia");
    await expect(rows.nth(2).locator(".rule-when > span")).toHaveCount(0);
  });

const LONG_ONES: NonNullable<Options["bookRules"]>[number] = {
  filter: [{ field: "f_paginas", op: "gt", value: 300 }],
  level: "restricted",
};
/** «Partes de Libros con otro nivel», open, with these set already. On a phone, from a page's table. */
const partsOfBooks = async (page: Page, rules: (typeof LONG_ONES)[], more: Options = {}) => {
  const table = { id: "b_t", type: "database", source: "t_libro", view: { layout: "table" } };
  const lee = { id: "lee", title: "Lecturas", spec: { version: 1, blocks: [table] } };
  await openApp(page, "/?still", { changes: true, bookRules: rules, pages: [lee], ...more });
  if (page.viewportSize()?.width === 390) {
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^(Páginas|Pages)$/ })
      .click();
    await page.locator(".m-item-main", { hasText: "Lecturas" }).click();
  } else await openInTree(page, "Libros");
  await page.locator(".protect-pill").click();
  await page.getByRole("menuitem", { name: /^(Partes con otro|Parts with)/ }).click();
  const box = page.locator(".rules-box");
  await expect(box.locator(".rule-row")).toHaveCount(rules.length);
  return box;
};

test("D-100 · another condition of a private rule asks to unlock it, says what it does, and Esc leaves it as it was", async ({
  page,
}) => {
  const box = await partsOfBooks(page, [{ ...LONG_ONES, level: "private" }]);
  await box.getByRole("button", { name: "Editar" }).click();
  await box.locator('.db-filters input[type="number"]').fill("500");
  const save = box.getByRole("button", { name: "Guardar regla" });
  await save.click();
  const unlock = page.getByRole("dialog", { name: "Desbloquear «Libros»" });
  await expect(unlock).toContainText("con otra condición");
  // It chooses no level: the rule goes on being private.
  await expect(unlock.locator("select")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(unlock).toHaveCount(0);
  const saved = "PUT api/data/rules/r_b0 ";
  expect(await sent(page, saved)).toEqual([]);
  await save.click();
  await unlock.getByRole("textbox").fill("Libros");
  await unlock.getByRole("button", { name: "Desbloquear" }).click();
  await expect(unlock).toHaveCount(0);
  await expect(box.locator(".rule-row")).toContainText("500");
  expect(await sent(page, saved)).toEqual([
    { filter: [{ ...LONG_ONES.filter[0], value: 500 }], level: "private", unlock: true },
  ]);
});

test("D-100 · a rule made private elsewhere, or no connection: its new condition is not saved, it says so and stays in the form; a reload halfway saves nothing", async ({
  page,
}) => {
  const box = await partsOfBooks(page, [LONG_ONES]);
  await box.getByRole("button", { name: "Editar" }).click();
  const pages = box.locator('.db-filters input[type="number"]');
  await pages.fill("500");
  const save = box.getByRole("button", { name: "Guardar regla" });
  const toast = page.locator(".toast");
  await fault(page, { on: "PUT api/data/rules/" });
  await save.click();
  await expect(toast).toContainText("No se pudo guardar");
  await expect(pages).toHaveValue("500");
  await fault(page, null);
  // Another device made it private: the server refuses the new condition, which this window did not know to ask for.
  await elsewhere(page, "PUT", "api/data/rules/r_b0", { ...LONG_ONES, level: "private" });
  await save.click();
  await expect(toast).toContainText("Está bloqueada");
  await expect(pages).toHaveValue("500");
  await page.reload();
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(box).toHaveCount(0);
  expect(await sent(page, "PUT api/data/rules/r_b0 ")).toEqual([]);
});

test("D-100 · from a page's table, on a phone in English, a private rule keeps its condition and it says where to unlock it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rule = { ...LONG_ONES, level: "private" };
  const box = await partsOfBooks(page, [rule], { language: "en" });
  await box.getByRole("button", { name: "Edit" }).click();
  await box.locator('.db-filters input[type="number"]').fill("500");
  await box.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("It is locked: unlock it from its own page.")).toBeVisible();
  expect(await sent(page, "PUT api/data/rules/r_b0 ")).toEqual([]);
  await expect(box.locator('.db-filters input[type="number"]')).toHaveValue("500");
});

test("D-100 · with the window of parts open, a column another device changes is said there, and what was being changed is kept", async ({
  page,
}) => {
  const read = { filter: [{ field: "f_estado", op: "is", value: "o_leido" }], level: "opaque" };
  const box = await partsOfBooks(page, [LONG_ONES, read]);
  const rows = box.locator(".rule-row");
  await rows.nth(1).getByRole("button", { name: "Editar" }).click();
  await box.locator(".rule-level select").selectOption("private");
  await elsewhere(page, "PUT", "api/data/types/t_libro/fields/f_paginas", { type: "text" });
  await expect(rows.first()).toContainText(SAID.es[0], { timeout: 10_000 });
  await expect(box.locator(".rule-level select")).toHaveValue("private");
  // The column of the one being changed, gone: its level is still saved, and it says what it does now.
  await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_estado");
  await expect(box.locator(".db-filters")).not.toContainText("Leído", { timeout: 10_000 });
  await box.getByRole("button", { name: "Guardar regla" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText(SAID.es[0]);
  await expect(rows.nth(1)).toContainText("Privada");
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("problem 261 · a sheet takes the focus and keeps Tab; Esc in «¿En qué colección?» goes back to «Crear»", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await page.locator(".m-fab").tap();
    const create = page.getByRole("dialog", { name: "Crear" });
    const where = page.getByRole("dialog", { name: "¿En qué colección?" });
    await expect(create).toBeFocused();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await inside(page, ".m-bottom-sheet")).toBe(true);
    }
    await create.getByRole("button", { name: "En una colección…" }).tap();
    await expect(where).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(create).toBeVisible();
    await create.getByRole("button", { name: "En una colección…" }).tap();
    await where.getByRole("button", { name: "Cerrar" }).tap();
    await expect(page.locator(".m-bottom-sheet")).toHaveCount(0);
    await expect(page.locator(".m-fab")).toBeFocused();
  });
  test("problem 261 · the browser's Back goes from «¿En qué colección?» to «Crear», and then closes it", async ({
    page,
  }) => {
    await inBrowser(page);
    await page.goto("about:blank");
    await openApp(page, "/?still");
    await page.locator(".m-fab").tap();
    const create = page.getByRole("dialog", { name: "Crear" });
    await create.getByRole("button", { name: "En una colección…" }).tap();
    await expect
      .poll(() => page.evaluate(() => (history.state as { boniBack?: number } | null)?.boniBack))
      .toBe(2);
    await page.goBack();
    await expect(create).toBeVisible();
    await page.goBack();
    await expect(create).toHaveCount(0);
    await expect(page.locator(".m-fab")).toBeVisible();
  });
});

test("problems 143 and 264 · «Páginas» is one stop of Tab: the arrows go through it and fold it, F2 renames, Supr deletes with «Deshacer»", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  const pages = page.getByRole("list", { name: "Páginas" });
  await expect(pages.locator(".chart-row.active")).toHaveText("Casa");
  await expect(pages.locator("button[tabindex='0']")).toHaveCount(3);
  for (let i = 0; i < 30 && !(await inside(page, "[aria-label='Páginas']")); i++)
    await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("Casa");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Obra");
  // Its own buttons are the next stops, and then what follows the tree.
  await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("Más opciones: Obra");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await focused(page)).toBe("Papelera");
  await pages.getByRole("button", { name: "Obra", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  expect(await focused(page)).toBe("Casa");
  await page.keyboard.press("ArrowLeft");
  await expect(pages.getByRole("button", { name: "Obra", exact: true })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect(await focused(page)).toBe("Obra");
  await page.keyboard.press("End");
  expect(await focused(page)).toBe("Boni");
  await page.keyboard.press("ArrowRight");
  await expect(pages.locator(".page-toggle.open")).toHaveCount(2);
  await page.keyboard.press("ArrowLeft");
  await expect(pages.locator(".page-toggle.open")).toHaveCount(1);
  await page.keyboard.press("Home");
  expect(await focused(page)).toBe("Casa");

  // Problem 263: the name kept or not, the focus is the row's again.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("F2");
  await expect(page.locator(".tree-rename")).toBeFocused();
  await page.keyboard.type("Reforma", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect.poll(() => focused(page)).toBe("Reforma");
  await page.keyboard.press("F2");
  await expect(page.locator(".tree-rename")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect.poll(() => focused(page)).toBe("Reforma");

  await page.keyboard.press("Delete");
  await expect(page.locator(".toast")).toContainText("Deshacer");
  await expect(pages.getByRole("button", { name: "Reforma", exact: true })).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe("Viaje");
  await page.locator(".toast button").click();
  await expect(pages.getByRole("button", { name: "Reforma", exact: true })).toBeVisible();
});

test("problem 264 · «Saltar al contenido» is the first stop and goes over the sidebar", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: PAGES,
    slow: { path: "api/pages/casa", ms: 1500, method: "GET" },
  });
  const skip = page.getByRole("button", { name: "Saltar al contenido" });
  await expect(skip).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  // Pressed while the page still loads, it is where the page then shows: Tab goes on from there.
  await expect(page.locator(".page-loading")).toBeVisible();
  await expect(page.locator(".doc-title")).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await inside(page, "main > :not(.topbar)")).toBe(true);
});

test("problem 142 · the right button's menu on a page takes the focus and gives it back", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  await page.locator(".page-row", { hasText: "Viaje" }).click({ button: "right" });
  const menu = page.getByRole("dialog", { name: "Más opciones: Viaje" });
  await expect(menu).toBeFocused();
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Cambiar nombre");
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Añadir subpágina");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe("Viaje");
});

test("problem 142 · the right button's menus of a view and of a row take the arrows too, up and down, and Enter does it", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  await openInTree(page, "Libros");
  const view = page.locator(".db-view-tab").first();
  await view.focus();
  await view.click({ button: "right" });
  await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("Cambiar nombre");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  expect(await focused(page)).toBe("Cambiar nombre");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pop-box")).toHaveCount(0);
  const row = page.locator(".db-table tbody tr", { hasText: "Rayuela" });
  await row.locator(".db-cell").first().focus();
  await row.locator(".db-cell").first().click({ button: "right" });
  await expect(page.getByRole("dialog", { name: "Opciones de la fila" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.locator(".pop-box")).toHaveCount(0);
  // The last of the menu: deleted, with its «Deshacer».
  await expect(row).toHaveCount(0);
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toBeVisible();
});

test("problem 262 · hidden from the keyboard, the sidebar leaves the focus on the button that shows it", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  await page.getByRole("button", { name: "Ocultar la barra lateral ([)" }).press("Enter");
  await expect(page.getByRole("button", { name: "Mostrar la barra lateral ([)" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Ocultar la barra lateral ([)" })).toBeFocused();
});

test("problems 282 and 283 · at 800 px with the Bandeja open the sidebar comes over the page, and Boni's window leaves some of it in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openApp(page, "/?still", { pages: PAGES, ...INBOX });
  await page.locator(".inbox-btn").click();
  const side = page.locator(".sidebar");
  await expect(side).toHaveCount(0);
  await page.getByRole("button", { name: "Mostrar la barra lateral ([)" }).click();
  await expect(side).toBeVisible();
  await expect(page.locator(".inbox-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await expect(page.locator(".inbox-panel")).toBeVisible();
  await page.keyboard.press("[");
  await side.getByRole("button", { name: "Viaje", exact: true }).click();
  await expect(side).toHaveCount(0);
  await expect(page.locator(".crumb.current")).toHaveText("Viaje");

  await page.keyboard.press("Control+e");
  await expect
    .poll(() => page.locator(".boni-window").evaluate((el) => el.getBoundingClientRect().left))
    .toBeGreaterThan(80);
  // The panel gone, the sidebar has its place again where it fits.
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.locator(".inbox-btn").click();
  await expect(page.locator(".sidebar:not(.over)")).toBeVisible();
});

test("problem 283 · Boni's button and its window stay beside a block's panel, never over it", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: PAGES });
  await page.locator(".sidebar").getByRole("button", { name: "Viaje", exact: true }).click();
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/Cifra", { delay: 20 });
  await page.locator(".slash-menu").getByRole("menuitem", { name: "Cifra", exact: true }).click();
  const panel = page.locator(".side-panel");
  await expect(panel).toBeVisible();
  const gap = async (what: string) => {
    const it = await page.locator(what).boundingBox();
    const side = await panel.boundingBox();
    return it && side ? side.x - (it.x + it.width) : -1;
  };
  await expect.poll(() => gap(".boni-circle")).toBeGreaterThan(0);
  await page.locator(".boni-circle").click();
  await expect.poll(() => gap(".boni-window")).toBeGreaterThan(0);
});

test("problem 102 · a page's long name is cut, and «Bandeja» keeps its size", async ({ page }) => {
  await openApp(page, "/?still", { pages: [page1("larga", LONG)], ...INBOX });
  const button = page.locator(".inbox-btn");
  await expect(button).toHaveText("Bandeja (1)");
  for (const width of [1280, 800]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(page.locator(".crumb.current")).toBeVisible();
    expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect((await button.locator("svg").boundingBox())?.width).toBe(14);
  }
});
