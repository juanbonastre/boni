import { expect, type Page, test } from "@playwright/test";
import { elsewhere, type FakePage, fault, openApp, openInTree } from "./fixtures.ts";
import type { FakeOwnView } from "./own-views.ts";

/**
 * «Tus vistas» (docs/vistas.md §3, D-170; task 418): where each view he built is used, the drawings it had, its name, the
 * Papelera and «Solo aquí». What the server checks and keeps: ownViews.test.ts.
 */
const SPEC = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "largo", name: "Páginas", kind: "number" },
    { id: "fin", name: "Terminado", kind: "date" },
  ],
  pieces: [
    { type: "title" },
    { type: "bar", slot: "largo", of: 500, color: "green" },
    { type: "value", slot: "fin", look: "small" },
  ],
};
/** The drawing it had before: with no bar. */
const BEFORE = {
  ...SPEC,
  slots: [SPEC.slots[1]],
  pieces: [SPEC.pieces[0], SPEC.pieces[2]],
};
const ID = "e_01mb5yhzbhk655snkp21nwq5y0";
const AT = Date.parse("2026-03-02T10:00:00Z");
const MINE: FakeOwnView = {
  id: ID,
  name: "Ficha",
  spec: SPEC,
  version: 3,
  madeFor: "t_libro",
  versions: [
    { seq: 12, at: AT, name: "Ficha", spec: BEFORE },
    { seq: 11, at: AT - 86_400_000, name: "Lecturas", spec: BEFORE },
  ],
};
const ALONE: FakeOwnView = { ...MINE, id: ID.replace(/0$/, "1"), name: "Sin sitio", versions: [] };
const slots = { largo: "f_paginas", fin: "f_fin" };
const PAGES = [
  {
    id: "p1",
    title: "Mi semana",
    spec: {
      version: 1,
      blocks: [
        {
          id: "b_uno",
          type: "database",
          source: "t_libro",
          view: { layout: "own", own: { view: ID, slots } },
        },
      ],
    },
  },
] as unknown as FakePage[];
/** Two places use the first one: a tab of its collection and a page's table. */
async function open(page: Page, more: Parameters<typeof openApp>[2] = {}) {
  await openApp(page, "/?still", { pages: PAGES, ownViews: [MINE, ALONE], ...more });
  await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots });
}
const views = async (page: Page) => (await elsewhere(page, "GET", "api/views")).body.views;

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });
  const find = async (page: Page) => {
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: /Buscar/ }).fill("tus vistas");
    await page.keyboard.press("Enter");
    return page.getByRole("dialog", { name: "Tus vistas" });
  };

  test("D-170 · each says where it is used and opens it, and goes back to a drawing it had once he has seen it", async ({
    page,
  }) => {
    await open(page);
    const win = await find(page);
    const list = win.getByRole("navigation", { name: "Tus vistas" });
    await expect(list.getByRole("button", { name: /Ficha/ })).toContainText("Se usa en 2 sitios");
    await expect(list.getByRole("button", { name: /Sin sitio/ })).toContainText("No se usa");
    const one = win.getByRole("region", { name: "Ficha" });
    await expect(one.locator(".own-item")).toHaveCount(3);
    await expect(one.locator(".own-bar").first()).toBeVisible();
    await expect(one.getByRole("button", { name: /^Libros/ })).toContainText("pestaña «Ficha»");
    await page.screenshot({ path: "e2e-boni/screenshots/your-views.png" });
    // The one of before is only looked at until he says so.
    await one.getByRole("button", { name: /2 mar/ }).click();
    await expect(one.locator(".own-bar")).toHaveCount(0);
    await expect(one).toContainText("Así era el");
    expect((await views(page))[0].version).toBe(3);
    await one.getByRole("button", { name: "Volver a esta" }).click();
    await expect(one.getByRole("button", { name: "Volver a esta" })).toHaveCount(0);
    await expect(one.locator(".own-item")).toHaveCount(3);
    await expect(one.locator(".own-bar")).toHaveCount(0);
    expect((await views(page)).find((v: { id: string }) => v.id === ID)).toMatchObject({
      version: 4,
      spec: BEFORE,
    });
    await one.getByRole("button", { name: /Mi semana/ }).click();
    await expect(win).toHaveCount(0);
    await expect(page.locator('[data-block="b_uno"] .own-item')).toHaveCount(3);
    await expect(page.locator('[data-block="b_uno"] .own-bar')).toHaveCount(0);
  });

  test("D-170 · a new name, one changed elsewhere, the server or the network failing: it is said and nothing is lost", async ({
    page,
  }) => {
    await open(page);
    const win = await find(page);
    const one = win.getByRole("region").first();
    const rename = async (name: string) => {
      await one.getByRole("button", { name: "Cambiar nombre" }).click();
      await one.getByRole("textbox").fill(name);
      await page.keyboard.press("Enter");
    };
    // Esc leaves the name as it was, and the window open.
    await one.getByRole("button", { name: "Cambiar nombre" }).click();
    await one.getByRole("textbox").fill("A medias");
    await page.keyboard.press("Escape");
    await expect(one.getByRole("heading", { name: "Ficha", exact: true })).toBeVisible();
    // Last in the list now, it is still the one beside it.
    await rename("Zeta");
    await expect(win.getByRole("navigation").getByRole("button").last()).toContainText("Zeta");
    await expect(one.getByRole("heading", { name: "Zeta" })).toBeVisible();
    await rename("Ficha corta");
    await expect(one.getByRole("heading", { name: "Ficha corta" })).toBeVisible();
    await fault(page, { on: `PUT api/views/${ID}`, status: 500 });
    await rename("Otra");
    await expect(one.getByRole("alert")).toBeVisible();
    await expect(one.getByRole("heading", { name: "Ficha corta" })).toBeVisible();
    await fault(page, null);
    await elsewhere(page, "PUT", `api/views/${ID}`, { name: "De otro sitio", base: 5 });
    await rename("Otra");
    await expect(one.getByRole("alert")).toHaveText(
      "La vista ha cambiado en otro sitio. No se ha guardado nada.",
    );
    await expect(one.getByRole("heading", { name: "De otro sitio" })).toBeVisible();
    // Its details cannot be read: said in their place, and asked again there.
    await fault(page, { on: "GET api/views/", status: 500 });
    await win.getByRole("button", { name: /Sin sitio/ }).click();
    await expect(one.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await fault(page, null);
    await one.getByRole("button", { name: "Reintentar" }).click();
    await expect(one).toContainText("En ningún sitio");
    // Esc closes the window alone.
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
  });

  test("D-170 · deleting one says where it is used; its places say it is gone, and «Deshacer» or the Papelera brings it back to them", async ({
    page,
  }) => {
    await open(page);
    await openInTree(page, "Mi semana");
    const block = page.locator('[data-block="b_uno"]');
    await expect(block.locator(".own-item")).toHaveCount(3);
    let tried = false;
    const remove = async () => {
      const win = await find(page);
      const one = win.getByRole("region").first();
      await one.getByRole("button", { name: "Borrar vista" }).click();
      await expect(one.getByRole("alert")).toContainText("Se usa en 2 sitios");
      if (!tried) {
        // The server failing: it is said there, and the view stays.
        await fault(page, { on: "DELETE api/views/", status: 500 });
        await one.getByRole("button", { name: "A la papelera" }).click();
        await expect(one.locator(".draft-why")).toBeVisible();
        await expect(one.getByRole("heading", { name: "Ficha" })).toBeVisible();
        await fault(page, null);
        await one.getByRole("button", { name: "Borrar vista" }).click();
        tried = true;
      }
      await one.getByRole("button", { name: "A la papelera" }).click();
      await expect(win.getByRole("button", { name: /Ficha/ })).toHaveCount(0);
      await expect(win).not.toContainText("Esa vista ya no está");
      await page.keyboard.press("Escape");
      await expect(block).toContainText("Esta vista ya no está");
    };
    await remove();
    await page.getByRole("button", { name: "Deshacer" }).click();
    await expect(block.locator(".own-item")).toHaveCount(3);
    await remove();
    await page.getByRole("button", { name: "Papelera", exact: true }).click();
    const trash = page.getByRole("dialog", { name: "Papelera" });
    const row = trash.locator(".find-row", { hasText: "Ficha" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Vista");
    await row.getByRole("button", { name: "Restaurar" }).click();
    await page.keyboard.press("Escape");
    await expect(block.locator(".own-item")).toHaveCount(3);
  });

  test("D-170 · one deleted elsewhere while it is looked at is said, and with none left, how to ask for one; the list that fails is asked again", async ({
    page,
  }) => {
    await open(page);
    await fault(page, { on: "GET api/views", status: 500 });
    const win = await find(page);
    await expect(win.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await fault(page, null);
    await win.getByRole("button", { name: "Reintentar" }).click();
    await expect(win.getByRole("region", { name: "Ficha" })).toBeVisible();
    const front = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await elsewhere(page, "DELETE", `api/views/${ID}?base=3`);
    await front();
    await expect(win.getByRole("status")).toHaveText("Esa vista ya no está.");
    await expect(win.getByRole("region", { name: "Sin sitio" })).toBeVisible();
    await win.getByRole("button", { name: /Sin sitio/ }).click();
    await expect(win.getByRole("status")).toHaveCount(0);
    await elsewhere(page, "DELETE", `api/views/${ALONE.id}?base=3`);
    await front();
    await expect(win).toContainText("Esa vista ya no está.");
    await expect(win).toContainText("Pídesela a Boni");
  });

  test("D-170 · «Solo aquí» leaves one place with its own, from its slots or from a change in the conversation", async ({
    page,
  }) => {
    const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "personal" });
    const said = {
      collection: "t_juego",
      title: "juegos",
      id: "e_01mb5yhzbhk655snkp21nwq5y5",
      name: "Ficha",
      view: JSON.stringify(BEFORE),
      slots: "{}",
      from: ID,
      version: 3,
    };
    const drawn = {
      run: "run-vista",
      status: "done",
      replies: [
        {
          component: "draft_view",
          data: Object.fromEntries(Object.entries(said).map(([k, x]) => [k, v(x)])),
        },
      ],
      pending: null,
      proposals: [],
      notices: [],
      error: null,
      changed: false,
    };
    const tab = { id: "v_ficha", name: "Ficha", layout: "own", own: { view: ID, slots: {} } };
    const games = {
      type: {
        id: "t_juego",
        key: "juegos",
        name: "Juegos",
        icon: "🎲",
        titleField: "f_nombre",
        level: "visible",
        count: 1,
        fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text" }],
        rowUi: { open: true, hidden: [], views: [tab] },
      },
      rows: [{ id: "g1", values: { f_nombre: "Senderos de tinta" } }],
      inTree: true,
    };
    await openApp(page, "/?still", {
      pages: PAGES,
      ownViews: [MINE, ALONE],
      collections: [games],
      agent: { "POST api/agent/turn": [drawn] },
    } as Parameters<typeof openApp>[2]);
    await openInTree(page, "Mi semana");
    const used = async () => (await views(page)).map((x: { uses: number }) => x.uses);
    expect(await used()).toEqual([2, 0]);
    await page.keyboard.press("Control+e");
    const win = page.getByRole("dialog", { name: "Boni" });
    await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill("quítale la barra");
    await page.keyboard.press("Enter");
    const card = win.getByRole("region", { name: "Cambios en «Ficha»" });
    await expect(card.getByRole("button", { name: "Cambiar en los 2" })).toBeVisible();
    await card.getByRole("button", { name: "Solo en Juegos" }).click();
    await expect(card).toContainText("Guardada en Juegos.");
    // By name: «Ficha», «Ficha 2» and «Sin sitio».
    expect(await used()).toEqual([1, 1, 0]);
    await page.keyboard.press("Escape");
    // The page goes on with the one it had; and from its slots it gets its own too, once another place has it.
    const block = page.locator('[data-block="b_uno"]');
    await expect(block.locator(".own-bar").first()).toBeVisible();
    await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots });
    await block.getByRole("button", { name: "Ajustes de la vista" }).click();
    await page.getByRole("menuitem", { name: /Huecos/ }).click();
    await page.getByRole("menuitem", { name: /Solo aquí/ }).click();
    await expect.poll(used).toEqual([1, 1, 1, 0]);
    await expect(block.locator(".own-bar").first()).toBeVisible();
  });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-170 · first the list, then the view, and back a step at a time; in English", async ({
    page,
  }) => {
    await open(page, { language: "en" });
    await page.getByRole("button", { name: "Pages", exact: true }).click();
    await page.getByRole("button", { name: /Libros/ }).click();
    await page.getByRole("button", { name: "Your views" }).click();
    await page.getByRole("menuitem", { name: "See all" }).click();
    const win = page.getByRole("dialog", { name: "Your views" });
    await win.getByRole("button", { name: /Ficha/ }).click();
    const one = win.getByRole("region", { name: "Ficha" });
    await expect(one.locator(".own-item")).toHaveCount(3);
    await expect(one).toContainText("Where it is used");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: "e2e-boni/screenshots/your-views-phone.png" });
    // Android's Back, as the browser's: from the view to the list, and from the list to where he was.
    const back = () =>
      page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());
    await back();
    await expect(one).toHaveCount(0);
    await expect(win.getByRole("button", { name: /Sin sitio/ })).toBeVisible();
    await back();
    await expect(win).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Libros" })).toBeVisible();
  });
});
