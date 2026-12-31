import { expect, type Page, test } from "@playwright/test";
import { elsewhere, type FakePage, fault, type Options, openApp, openInTree } from "./fixtures.ts";
import type { FakeOwnView } from "./own-views.ts";

/**
 * The views he builds by talking to Boni (docs/vistas.md §2, D-170; task 418), as he sees them: drawn in the conversation
 * with his rows and saved by his button, then a tab of its collection, a choice for any other, and the same on the phone.
 * What the server checks and keeps: ownViews.test.ts.
 */
const SPEC = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "portada", name: "Portada", kind: "image" },
    { id: "largo", name: "Páginas", kind: "number" },
    { id: "como", name: "Cómo va", kind: "option" },
    { id: "fin", name: "Terminado", kind: "date" },
  ],
  pieces: [
    { type: "image", slot: "portada", height: "s" },
    { type: "title" },
    { type: "bar", slot: "largo", of: 500, color: "green" },
    {
      type: "row",
      pieces: [
        { type: "value", slot: "como" },
        { type: "value", slot: "fin", look: "small" },
      ],
    },
  ],
};
const ID = "e_01mb5yhzbhk655snkp21nwq5y0";
const MINE: FakeOwnView = { id: ID, name: "Ficha con portada", spec: SPEC, version: 3 };
const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "personal" });
const drawn = (more: Record<string, unknown> = {}) => ({
  run: "run-vista",
  status: "done",
  replies: [
    { component: "text", data: { template: v("Así quedarían tus libros.") } },
    {
      component: "draft_view",
      data: Object.fromEntries(
        Object.entries({
          collection: "t_libro",
          title: "libros",
          id: ID,
          name: "Ficha con portada",
          view: JSON.stringify(SPEC),
          slots: JSON.stringify({ largo: "f_paginas", como: "f_estado" }),
          ...more,
        }).map(([k, x]) => [k, v(x)]),
      ),
    },
  ],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  changed: false,
});
const OTHER = "e_01mb5yhzbhk655snkp21nwq5y1";
async function ask(page: Page, text: string) {
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill(text);
  await page.keyboard.press("Enter");
  return win;
}
const tabs = async (page: Page) =>
  (await elsewhere(page, "GET", "api/data/types")).body.types.find(
    (t: { id: string }) => t.id === "t_libro",
  ).rowUi.views;

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test("D-170 · Boni draws it with his rows, he changes a slot and saves it, and it is a tab of the collection", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: { "POST api/agent/turn": [drawn()] } });
    const win = await ask(page, "hazme una vista de mis libros con la portada");
    const card = win.getByRole("region", { name: "Vista nueva: «Ficha con portada»" });
    await expect(card.locator(".own-item")).toHaveCount(3);
    await expect(card).toContainText("Aún no se ha guardado");
    await expect(card.getByRole("img", { name: /^Páginas: \d+ %$/ }).first()).toBeVisible();
    // Only to be looked at.
    await expect(card.locator(".own-item button, .own-item input")).toHaveCount(0);
    expect((await elsewhere(page, "GET", "api/views")).body.views).toEqual([]);
    await card.getByText("Huecos").click();
    await card.getByLabel("Terminado").selectOption({ label: "Terminado" });
    await expect(card.getByLabel("Portada")).toHaveText("Ninguna columna vale");
    await page.screenshot({ path: "e2e-boni/screenshots/own-view-draft.png" });
    await card.getByRole("button", { name: "Guardar vista" }).click();
    await expect(card).toContainText("Guardada en Libros.");
    expect(await tabs(page)).toMatchObject([
      { name: "Tabla", layout: "table" },
      {
        name: "Ficha con portada",
        layout: "own",
        own: { view: ID, slots: { largo: "f_paginas", como: "f_estado", fin: "f_fin" } },
      },
    ]);
    await card.getByRole("button", { name: "Abrir Libros" }).click();
    const tab = page.getByRole("tab", { name: "Ficha con portada" });
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const cards = page.locator(".main .own-item");
    await expect(cards).toHaveCount(3);
    await page.screenshot({ path: "e2e-boni/screenshots/own-view-tab.png" });
  });

  test("D-170 · what cannot be saved is said and the drawing stays; a change of one that changed elsewhere is offered as another", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      ownViews: [MINE],
      agent: {
        "POST api/agent/turn": [
          drawn({
            id: OTHER,
            view: JSON.stringify({ ...SPEC, shape: "rows" }),
            from: ID,
            version: 3,
          }),
        ],
      },
    });
    // Used in a tab of its collection: a change of it says so before it is saved.
    await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots: {} });
    const win = await ask(page, "ponla en filas");
    const card = win.getByRole("region", { name: "Cambios en «Ficha con portada»" });
    const save = card.getByRole("button", { name: "Guardar cambios" });
    await expect(card.locator(".own-rows .own-item")).toHaveCount(3);
    await expect(card).toContainText("Se usa en un sitio: ahí también cambia.");
    await fault(page, { on: `PUT api/views/${ID}`, status: 500 });
    await save.click();
    await expect(card.getByRole("alert")).toBeVisible();
    await expect(save).toBeEnabled();
    await fault(page, null);
    // Meanwhile, another device changes it.
    await elsewhere(page, "PUT", `api/views/${ID}`, { name: "Ficha", base: 3 });
    await save.click();
    await expect(card.getByRole("alert")).toHaveText(
      "La vista ha cambiado en otro sitio. No se ha guardado nada.",
    );
    await expect(save).toHaveCount(0);
    await card.getByRole("button", { name: "Guardar como otra" }).click();
    await expect(card).toContainText("Guardada en Libros.");
    expect((await elsewhere(page, "GET", "api/views")).body.views).toHaveLength(2);
  });

  test("D-170 · a view he has is a choice of any table: its slots fill themselves, «Huecos» changes them, and one that is gone is a gallery", async ({
    page,
  }) => {
    const table = (id: string, view: object) => ({
      id,
      type: "database",
      source: "t_libro",
      view,
    });
    const pages = [
      {
        id: "p1",
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [
            table("b_uno", { layout: "table" }),
            table("b_dos", { layout: "own", own: { view: "e_ya_no_esta", slots: {} } }),
          ],
        },
      },
    ] as unknown as FakePage[];
    await openApp(page, "/?still", { pages, ownViews: [MINE] });
    await openInTree(page, "Lecturas");
    const [one, two] = [
      page.locator('[data-block="b_uno"] .db'),
      page.locator('[data-block="b_dos"] .db'),
    ];
    await expect(two).toContainText("Esta vista ya no está");
    await expect(two.locator(".db-gallery .db-card")).toHaveCount(3);
    await one.getByRole("button", { name: "Diseño" }).click();
    await page.getByRole("menuitemradio", { name: "Ficha con portada" }).click();
    await expect(one.locator(".own-item")).toHaveCount(3);
    const kept = async () =>
      (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks[0].view;
    // The column called the same, or the only one that fits: a list and a relation do here, so he says which.
    await expect.poll(kept).toEqual({
      layout: "own",
      own: { view: ID, slots: { largo: "f_paginas", fin: "f_fin" } },
    });
    await one.getByRole("button", { name: "Ajustes de la vista" }).click();
    await page.getByRole("menuitem", { name: /Huecos/ }).click();
    await page.locator(".own-slots").getByLabel("Terminado").selectOption("");
    await page.locator(".own-slots").getByLabel("Cómo va").selectOption({ label: "Estado" });
    await expect
      .poll(async () => (await kept()).own.slots)
      .toEqual({ largo: "f_paginas", como: "f_estado" });
    await page.screenshot({ path: "e2e-boni/screenshots/own-view-page.png" });
  });

  test("D-170 · with no network, no answer or an answer lost, the drawing stays with why and is saved once; the keyboard goes through it", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: { "POST api/agent/turn": [drawn()] } });
    const win = await ask(page, "hazme una vista de mis libros");
    const card = win.getByRole("region", { name: "Vista nueva: «Ficha con portada»" });
    await expect(card.locator(".own-item")).toHaveCount(3);
    const views = async () => (await elsewhere(page, "GET", "api/views")).body.views;
    // Tab: the slots folded, then the one button; Enter unfolds and folds them.
    await card.locator("summary").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(card.getByLabel("Portada")).toBeFocused();
    await card.locator("summary").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const save = card.getByRole("button", { name: "Guardar vista" });
    await expect(save).toBeFocused();
    const on = "POST api/views";
    for (const how of [{ on }, { on, cutAfter: 300 }, { on, lost: true as const }]) {
      await fault(page, how);
      await save.press("Enter");
      await expect(card.getByRole("alert")).toBeVisible();
      await expect(save).toBeEnabled();
      await fault(page, null);
      await expect(card.locator(".own-item")).toHaveCount(3);
    }
    // The last one was kept, with its answer lost: pressed again, it is the same one.
    expect(await views()).toHaveLength(1);
    await save.focus();
    await page.keyboard.press("Enter");
    await expect(card).toContainText("Guardada en Libros.");
    await expect(card.getByRole("button", { name: "Abrir Libros" })).toBeFocused();
    expect(await views()).toHaveLength(1);
    expect(await tabs(page)).toHaveLength(2);
  });

  test("D-170 · with 100 views it says so and keeps the drawing", async ({ page }) => {
    const ownViews = Array.from({ length: 100 }, (_, i) => ({
      ...MINE,
      id: `e_01mb5yhzbhk655snkp21nwq${String(i).padStart(3, "0")}`,
      name: `Ficha ${i}`,
    }));
    await openApp(page, "/?still", { ownViews, agent: { "POST api/agent/turn": [drawn()] } });
    const win = await ask(page, "otra más");
    const card = win.getByRole("region", { name: "Vista nueva: «Ficha con portada»" });
    await card.getByRole("button", { name: "Guardar vista" }).click();
    await expect(card.getByRole("alert")).toHaveText("Ya tienes 100 vistas, que es el máximo.");
    await expect(card.locator(".own-item")).toHaveCount(3);
    await expect(card.getByRole("button", { name: "Guardar vista" })).toBeEnabled();
  });

  test("D-170 · a drawing opened again later is still there to be saved, without what no longer fits, or says that it was", async ({
    page,
  }) => {
    const talk = { id: "k_1", title: "Mis vistas", model: "", last: 1761900000000 };
    const kept = (more: object, id: string) => ({
      ...drawn(more),
      id,
      request: "hazme una vista",
      at: 1761900000000,
      pointed: [],
    });
    await openApp(page, "/?still", {
      ownViews: [{ ...MINE, id: OTHER, name: "Otra" }],
      agent: {
        "GET api/agent/conversations": [{ conversations: [talk] }],
        "GET api/agent/conversations/k_1": [
          {
            conversation: talk,
            turns: [
              kept({ slots: JSON.stringify({ largo: "f_ya_no", como: "f_estado" }) }, "t_1"),
              kept({ id: OTHER, name: "Otra" }, "t_2"),
            ],
          },
        ],
      },
    });
    await page.getByRole("button", { name: /^Conversación/ }).click();
    await page.locator(".chat-item").getByText("Mis vistas").click();
    await expect(page.getByRole("region", { name: "Vista nueva: «Otra»" })).toContainText(
      "Guardada en Libros.",
    );
    const card = page.getByRole("region", { name: "Vista nueva: «Ficha con portada»" });
    await expect(card).toContainText("Aún no se ha guardado");
    await card.getByRole("button", { name: "Guardar vista" }).click();
    await expect(card).toContainText("Guardada en Libros.");
    expect((await tabs(page)).at(-1).own.slots).toEqual({ como: "f_estado" });
  });

  test("D-170 · every piece shows its value and a value is changed in its place; an empty one leaves no gap, and a view of a newer Boni says so", async ({
    page,
  }) => {
    const spec = {
      version: 1,
      shape: "rows",
      slots: [
        { id: "cuanto", name: "Cuánto", kind: "number" },
        { id: "como", name: "Cómo va", kind: "option" },
        { id: "nada", name: "Nada", kind: "any" },
      ],
      pieces: [
        { type: "title" },
        { type: "note", text: "de mi biblioteca", look: "small" },
        { type: "line" },
        { type: "stars", slot: "cuanto", of: 5 },
        { type: "value", slot: "como", named: true },
        { type: "value", slot: "nada" },
      ],
    };
    const own = { view: ID, slots: { cuanto: "f_paginas", como: "f_estado" } };
    const pages = [
      {
        id: "p1",
        title: "Lecturas",
        spec: {
          version: 1,
          blocks: [
            { id: "b_uno", type: "database", source: "t_libro", view: { layout: "own", own } },
            {
              id: "b_dos",
              type: "database",
              source: "t_libro",
              view: { layout: "own", own: { view: OTHER, slots: {} } },
            },
          ],
        },
      },
    ] as unknown as FakePage[];
    await openApp(page, "/?still", {
      pages,
      ownViews: [
        { ...MINE, spec },
        { ...MINE, id: OTHER, name: "De otra versión", spec: { ...SPEC, version: 2 } },
      ],
    });
    await openInTree(page, "Lecturas");
    const one = page.locator('[data-block="b_uno"] .db');
    const [full, empty] = [
      one.locator('.own-item[data-row="r1"]'),
      one.locator('.own-item[data-row="r3"]'),
    ];
    await expect(full.getByText("de mi biblioteca")).toBeVisible();
    await expect(full.locator(".own-line")).toHaveCount(1);
    await expect(full.getByRole("img", { name: "600 de 5" })).toBeVisible();
    await expect(full.locator(".own-value")).toHaveCount(1);
    await expect(full.locator(".own-value")).toContainText("Estado");
    await expect(empty.locator(".own-stars")).toHaveCount(0);
    await one.getByRole("button", { name: "Ajustes de la vista" }).click();
    await expect(page.getByRole("menuitem", { name: /Huecos/ })).toContainText("2 de 3");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: /Huecos/ })).toHaveCount(0);
    await full.locator(".own-value").getByText("Leyendo").click();
    await page.getByRole("menu").getByText("Leído", { exact: true }).click();
    await expect(full.locator(".own-value")).toContainText("Leído");
    await expect(page.locator('[data-block="b_dos"] .db')).toContainText(
      "Esta vista la hizo una versión más nueva de Boni.",
    );
    await expect(page.locator('[data-block="b_dos"] .db-gallery .db-card')).toHaveCount(3);
  });
});

/** Another collection, whose photo is a file of «Archivos»: the same view fits it. */
const GAMES: Options = {
  images: { count: 2, width: 320, height: 200 },
  filesInTree: true,
  collections: [
    {
      type: {
        id: "t_juego",
        key: "juegos",
        name: "Juegos",
        icon: "🎲",
        titleField: "f_nombre",
        level: "visible",
        count: 3,
        fields: [
          { id: "f_nombre", key: "nombre", name: "Nombre", type: "text" },
          {
            id: "f_foto",
            key: "foto",
            name: "Foto",
            type: "relation",
            relation: { target: "t_archivo", many: false },
          },
          { id: "f_horas", key: "horas", name: "Horas", type: "number" },
        ],
        rowUi: { open: true, hidden: [] },
      },
      rows: [
        { id: "g1", values: { f_nombre: "Senderos de tinta", f_foto: "i1", f_horas: 120 } },
        { id: "g2", values: { f_nombre: "El faro y la bruma, edición del lector", f_foto: "i2" } },
        { id: "g3", values: { f_nombre: "Cantera", f_horas: 480 } },
      ],
      inTree: true,
    },
  ],
};
test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-170 · a view he has is used in another collection from the conversation: its cards have their photos, fit and open their rows", async ({
    page,
  }) => {
    const same = {
      id: OTHER,
      collection: "t_juego",
      title: "juegos",
      slots: JSON.stringify({ portada: "f_foto", largo: "f_horas" }),
      from: ID,
      version: 3,
      same: true,
    };
    await openApp(page, "/?still", {
      ...GAMES,
      ownViews: [MINE],
      agent: { "POST api/agent/turn": [drawn(same)] },
    });
    await page.getByRole("button", { name: "Boni", exact: true }).click();
    await page.getByRole("textbox", { name: "Escribe a Boni…" }).fill("mis juegos con mi ficha");
    await page.getByRole("button", { name: "Enviar" }).click();
    const card = page.getByRole("region", { name: "Tu vista «Ficha con portada» en Juegos" });
    await card.getByRole("button", { name: "Usar en Juegos" }).click();
    await expect(card).toContainText("Guardada en Juegos.");
    await card.getByRole("button", { name: "Abrir Juegos" }).click();
    const cards = page.locator(".own-item");
    await expect(page.getByRole("heading", { name: "Juegos" })).toBeVisible();
    await expect(cards).toHaveCount(3);
    await expect(cards.locator(".own-image img")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: "e2e-boni/screenshots/own-view-phone.png" });
    await cards.first().locator(".own-title").click();
    await expect(cards).toHaveCount(0);
  });

  test("D-170 · a collection takes one of his views on the phone, beside its list, and says so when it is gone; in English", async ({
    page,
  }) => {
    await openApp(page, "/?still", { ...GAMES, ownViews: [MINE], language: "en" });
    await page.getByRole("button", { name: "Pages", exact: true }).click();
    await page.getByRole("button", { name: /Juegos/ }).click();
    await expect(page.getByRole("heading", { name: "Juegos" })).toBeVisible();
    await page.getByRole("button", { name: "Your views" }).click();
    await page.getByRole("menuitemradio", { name: "Ficha con portada" }).click();
    const cards = page.locator(".own-item");
    await expect(cards).toHaveCount(3);
    await expect(page.getByRole("tab", { name: "Ficha con portada" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Its photo and the hours fit alone; he takes one out.
    await expect(cards.locator(".own-image img")).toHaveCount(2);
    await expect(cards.locator(".own-bar")).toHaveCount(2);
    await page.getByRole("button", { name: "Your views" }).click();
    await page.getByLabel("Páginas").selectOption({ label: "None" });
    await page.screenshot({ path: "e2e-boni/screenshots/own-view-phone-slots.png" });
    await page.keyboard.press("Escape");
    await expect(cards.locator(".own-bar")).toHaveCount(0);
    // Its list is still there.
    await page.getByRole("tab", { name: "Table" }).click();
    await expect(cards).toHaveCount(0);
    await expect(page.getByText("Cantera")).toBeVisible();
  });
});
