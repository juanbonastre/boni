import { expect, type Page, test } from "@playwright/test";
import { elsewhere, fault, openApp, openInTree } from "./fixtures.ts";
import type { FakeOwnView } from "./own-views.ts";

/**
 * The calculations and the buttons of a view he built (docs/vistas.md §4, D-170; task 418): drawn in the conversation with
 * their code, worked out for his rows, and pressed in his collection. What the code box and the server refuse:
 * ownCalcs.test.ts.
 */
const SPEC = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "largo", name: "Páginas", kind: "number" },
    { id: "fin", name: "Terminado", kind: "date" },
  ],
  calcs: [
    { id: "mas", name: "Diez más", code: "$json.largo + 10" },
    { id: "ritmo", name: "Tardes", code: "Math.ceil($json.largo / 40)" },
  ],
  pieces: [
    { type: "title" },
    { type: "value", slot: "ritmo", named: true },
    { type: "value", slot: "largo" },
    {
      type: "row",
      pieces: [
        { type: "button", label: "+10 páginas", set: { largo: { calc: "mas" } } },
        { type: "button", label: "Leído hoy", set: { fin: { today: true } } },
      ],
    },
  ],
};
const ID = "e_01mb5yhzbhk655snkp21nwq5y0";
const MINE: FakeOwnView = { id: ID, name: "Con botones", spec: SPEC, version: 1 };
const slots = { largo: "f_paginas", fin: "f_fin" };
/** One with its pages written. */
const card = (page: Page) => page.locator(".own-item", { hasText: "Rayuela" });
/** The books' page, on the tab drawn with it. */
async function books(page: Page, spec: object = SPEC, its: object = slots) {
  await openApp(page, "/?still", { ownViews: [{ ...MINE, spec }] } as Parameters<
    typeof openApp
  >[2]);
  await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots: its });
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test("D-170 · drawn in the conversation with its code, saved, and a button pressed changes its row, with one «Deshacer»", async ({
    page,
  }) => {
    const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "personal" });
    const said = {
      collection: "t_libro",
      title: "libros",
      id: ID,
      name: "Con botones",
      view: JSON.stringify(SPEC),
      slots: JSON.stringify(slots),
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
    await openApp(page, "/?still", { agent: { "POST api/agent/turn": [drawn] } } as Parameters<
      typeof openApp
    >[2]);
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.keyboard.press("Control+e");
    const win = page.getByRole("dialog", { name: "Boni" });
    await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill("una ficha con botones");
    await page.keyboard.press("Enter");
    const draft = win.getByRole("region", { name: /Con botones/ });
    await expect(draft.locator(".own-item").first()).toContainText(/Tardes\s*\d+/);
    // Only shown: its buttons change nothing yet, and its code is there to be read.
    await expect(draft.getByRole("button", { name: "+10 páginas" }).first()).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await draft.getByText("Cálculos", { exact: true }).click();
    await expect(draft).toContainText("Math.ceil($json.largo / 40)");
    await page.screenshot({ path: "e2e-boni/screenshots/own-calcs-draft.png" });
    await draft.getByRole("button", { name: "Guardar vista" }).click();
    await draft.getByRole("button", { name: /Abrir/ }).click();
    await page.keyboard.press("Escape");
    const one = page.locator(".main .own-item, main .own-item").first();
    const pages = async () => Number(((await one.innerText()).match(/\d+/g) ?? [])[1]);
    const was = await pages();
    await one.getByRole("button", { name: "+10 páginas" }).click();
    await expect.poll(pages).toBe(was + 10);
    // What was worked out follows the value; pressed again, ten more.
    await one.getByRole("button", { name: "+10 páginas" }).click();
    await expect.poll(pages).toBe(was + 20);
    await page.screenshot({ path: "e2e-boni/screenshots/own-calcs.png" });
    await page.getByRole("button", { name: "Deshacer" }).last().click();
    await expect.poll(pages).toBe(was + 10);
    const today = one.getByRole("button", { name: "Leído hoy" });
    await today.click();
    await expect(today).toHaveAttribute("aria-disabled", "true");
  });

  test("D-170 · a calculation that fails says why and the rest is drawn; the server failing is said, and asked again", async ({
    page,
  }) => {
    const [mas] = SPEC.calcs;
    await books(page, {
      ...SPEC,
      calcs: [mas, { id: "ritmo", name: "Tardes", code: "$json.largo.toUpperCase()" }],
    });
    await fault(page, { on: "POST api/views/calc", status: 503, error: "no-box" });
    await openInTree(page, "Libros");
    await page.getByRole("tab", { name: "Con botones" }).click();
    await expect(page.getByText("El servidor no puede hacer ahora los cálculos.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "+10 páginas" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(card(page).getByRole("button", { name: "Leído hoy" })).toBeVisible();
    await fault(page, null);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText(/«Tardes» no se puede calcular en alguna fila/)).toBeVisible();
    await expect(card(page).getByRole("button", { name: "+10 páginas" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
    // Refused by the server: the value goes back, and nothing says it was done.
    await fault(page, { on: "PUT api/data/rows/", status: 400, error: "bad-value" });
    const before = await card(page).innerText();
    await card(page).getByRole("button", { name: "+10 páginas" }).click();
    await expect(page.locator(".toast").first()).toBeVisible();
    await expect(page.getByText("«+10 páginas»: hecho")).toHaveCount(0);
    expect(await card(page).innerText()).toBe(before);
  });

  test("D-170 · a button of two values, one an hour that takes its end: all in one «Deshacer», and refused, none is changed", async ({
    page,
  }) => {
    const spec = {
      version: 1,
      shape: "cards",
      size: "m",
      slots: [
        { id: "de", name: "Hora de inicio", kind: "date" },
        { id: "a", name: "Hora de fin", kind: "date" },
        { id: "que", name: "Título", kind: "text" },
      ],
      pieces: [
        { type: "title" },
        { type: "value", slot: "a" },
        { type: "button", label: "A las 18", set: { de: "18:00", que: "Por la tarde" } },
      ],
    };
    await openApp(page, "/?still", {
      agenda: true,
      ownViews: [{ ...MINE, spec }],
    } as Parameters<typeof openApp>[2]);
    const was = { f_et: "Reunión", f_efecha: "2026-10-29", f_ehora: "10:00", f_ehfin: "11:30" };
    const made = await elsewhere(page, "POST", "api/data/types/t_eventos/rows", { values: was });
    const kept = async () =>
      (await elsewhere(page, "GET", `api/data/rows/${made.body.row.id}`)).body.row.values;
    await elsewhere(page, "POST", `api/views/${ID}/tab`, {
      type: "t_eventos",
      slots: { de: "f_ehora", a: "f_ehfin", que: "f_et" },
    });
    await openInTree(page, "Eventos");
    await page.getByRole("tab", { name: "Con botones" }).click();
    const one = page.locator(".own-item");
    const button = one.getByRole("button", { name: "A las 18" });
    await fault(page, { on: "PUT api/data/rows/", status: 400, error: "bad-value" });
    await button.click();
    await expect(page.locator(".toast").first()).toBeVisible();
    await expect(page.getByText("«A las 18»: hecho")).toHaveCount(0);
    await expect(one).toContainText("Reunión");
    expect(await kept()).toMatchObject(was);
    await fault(page, null);
    await button.click();
    await expect(page.getByText("«A las 18»: hecho")).toBeVisible();
    await expect(one).toContainText("Por la tarde");
    await expect(one).toContainText("19:30");
    expect(await kept()).toMatchObject({
      f_et: "Por la tarde",
      f_ehora: "18:00",
      f_ehfin: "19:30",
    });
    await page.getByRole("button", { name: "Deshacer" }).last().click();
    await expect(one).toContainText("11:30");
    await expect.poll(kept).toMatchObject(was);
    // Gone elsewhere: nothing says that it was done.
    await fault(page, { on: "PUT api/data/rows/", status: 404, error: "not-found" });
    await button.click();
    await expect(page.getByText("Fila borrada para siempre")).toBeVisible();
    await expect(page.getByText("«A las 18»: hecho")).toHaveCount(0);
  });

  test("D-170 · the rows not worked out keep saying so, with «Reintentar», while another is; pressed with no connection, the value waits and is not said to be done", async ({
    page,
  }) => {
    await books(page);
    await fault(page, { on: "POST api/views/calc", status: 500, error: "server" });
    await openInTree(page, "Libros");
    await page.getByRole("tab", { name: "Con botones" }).click();
    const said = page.getByText("Los cálculos no se han podido hacer.");
    await expect(said).toBeVisible();
    await fault(page, null);
    const one = card(page);
    await one.locator(".db-cell", { hasText: /^\d+$/ }).first().click();
    await one.locator("input").fill("90");
    await one.locator("input").press("Enter");
    await expect(one).toContainText(/Tardes\s*3/);
    await expect(said).toBeVisible();
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(said).toHaveCount(0);
    await fault(page, { on: "PUT api/data/rows/" });
    await one.getByRole("button", { name: "+10 páginas" }).click();
    await expect(one).toContainText("100");
    await expect(page.getByText("«+10 páginas»: hecho")).toHaveCount(0);
  });

  test("D-170 · stars and a bar out of a calculation wait in their place; with no connection it is said; «Tus vistas» shows the code", async ({
    page,
  }) => {
    const calcs = [{ id: "sobre", name: "Sobre cinco", code: "Math.min(5, $json.largo / 100)" }];
    const pieces = [
      { type: "title" },
      { type: "stars", slot: "sobre" },
      { type: "bar", slot: "sobre", of: 5 },
    ];
    await books(
      page,
      { ...SPEC, slots: SPEC.slots.slice(0, 1), calcs, pieces },
      { largo: slots.largo },
    );
    await fault(page, { on: "POST api/views/calc" });
    await openInTree(page, "Libros");
    await page.getByRole("tab", { name: "Con botones" }).click();
    await expect(page.getByText("Sin conexión no se hacen los cálculos.")).toBeVisible();
    await expect(card(page).locator(".own-stars")).toHaveText("…");
    await expect(card(page).locator(".own-bar")).toHaveText("…");
    await fault(page, null);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(card(page).locator(".own-stars svg.on").first()).toBeVisible();
    await expect(card(page).locator(".own-bar")).toContainText("%");
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: /Buscar/ }).fill("tus vistas");
    await page.keyboard.press("Enter");
    const win = page.getByRole("dialog", { name: "Tus vistas" });
    await win.getByText("Cálculos", { exact: true }).click();
    await expect(win).toContainText("Math.min(5, $json.largo / 100)");
    await expect(win.locator(".own-bar").first()).toContainText("%");
  });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-170 · its buttons are pressed there too, and nothing goes off the screen", async ({
    page,
  }) => {
    await books(page);
    await page.getByRole("button", { name: "Páginas", exact: true }).click();
    await page.getByRole("button", { name: /Libros/ }).click();
    await page.getByRole("tab", { name: "Con botones" }).click();
    const today = card(page).getByRole("button", { name: "Leído hoy" });
    await expect(card(page)).toContainText(/Tardes\s*\d+/);
    await today.tap();
    await expect(today).toHaveAttribute("aria-disabled", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: "e2e-boni/screenshots/own-calcs-phone.png" });
  });
});
