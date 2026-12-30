import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  fault,
  inBrowser,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * A property that is in sight is changed where it is seen (D-21, task 354): on the phone, a tap on its chip under the
 * title; on the computer and beside the table, a click on its value. Never by way of the list of them all.
 */
const COLUMNS: Options["bookColumns"] = [
  ["Hecha", "checkbox", true],
  ["Entrega", "date", "2026-12-28"],
];
/** What was changed elsewhere is asked for every few seconds. */
const FOLLOWS = { timeout: 12_000 };
/** A collection with hours, days and a relation, whose record x1 Rayuela names (`rayuelaNames`). */
const sessions = (more: Record<string, unknown> = {}): NonNullable<Options["collections"]> => [
  {
    inTree: true,
    type: {
      id: "t_sesion",
      key: "sesion",
      name: "Sesiones",
      icon: "",
      titleField: "f_nombre",
      count: 1,
      level: "visible",
      fields: [
        { id: "f_nombre", key: "nombre", name: "Nombre", type: "text" },
        { id: "f_dia", key: "dia", name: "Día", type: "date" },
        { id: "f_de", key: "de", name: "Empieza", type: "time" },
        { id: "f_a", key: "a", name: "Acaba", type: "time" },
        { id: "f_dias", key: "dias", name: "Repasos", type: "dates" },
        {
          id: "f_libro",
          key: "libro",
          name: "Libro",
          type: "relation",
          relation: { target: "t_libro" },
        },
      ],
      roles: { date: "f_dia", time: "f_de", endTime: "f_a" },
      rowUi: { open: true, hidden: [] },
      ...more,
    },
    rows: [
      {
        id: "x1",
        values: {
          f_nombre: "Sesión inventada",
          f_dia: "2026-12-28",
          f_de: "10:00",
          f_a: "11:30",
          f_dias: ["2026-12-29"],
          f_libro: "r2",
        },
      },
    ],
    titles: { r2: "Ficciones" },
  },
];
const chips = (page: Page) => page.locator(".m-row-chips .m-chip");
const chip = (page: Page, name: string) => chips(page).filter({ hasText: name });
const sheet = (page: Page) => page.locator(".m-bottom-sheet");
const toast = (page: Page) => page.locator(".toast");
const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1"));
const kept = async (page: Page, id = "r1") =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<string, unknown>;

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36",
  });

  const book = async (page: Page, opts: Options = {}, words = ["Páginas", "Libros"]) => {
    await openApp(page, "/?still", { bookColumns: COLUMNS, ...opts });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: new RegExp(`^${words[0]}`) })
      .tap();
    await page.locator(".m-item-main", { hasText: words[1] }).tap();
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  };

  test("D-21 · a box is unticked by one tap, with nothing opened; it stays there to be ticked again, and the notice undoes it", async ({
    page,
  }) => {
    await book(page);
    const done = chip(page, "Hecha");
    await expect(done).toHaveAttribute("aria-pressed", "true");
    await done.tap();
    await expect(done).toHaveAttribute("aria-pressed", "false");
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator(".pop-box")).toHaveCount(0);
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(false);
    await expect(toast(page)).toContainText("Has cambiado «Hecha»");
    // The same tap again, and the notice's «Deshacer» of that one.
    await done.tap();
    await expect(done).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(true);
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(done).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(false);
  });

  test("D-21 · an option opens its own list and a relation its records; emptied, the chip is still there to choose again", async ({
    page,
  }) => {
    await book(page);
    await chip(page, "Estado").tap();
    const list = page.getByRole("dialog", { name: "Estado" });
    await expect(sheet(page)).toHaveCount(0);
    await list.getByRole("menuitemradio", { name: "Ninguno" }).tap();
    await expect(list).toHaveCount(0);
    await expect(chip(page, "Estado")).toHaveText("Estado: Vacío");
    await expect.poll(async () => (await kept(page)).f_estado ?? null).toBeNull();
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(chip(page, "Estado")).toHaveText("Estado Leyendo");
    await expect.poll(async () => (await kept(page)).f_estado).toBe("o_leyendo");
    await chip(page, "Relacionado").tap();
    const records = page.getByRole("dialog", { name: "Relacionado" });
    await expect(records.getByRole("menuitemcheckbox", { checked: true })).toHaveText(/Ficciones/);
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(records).toHaveCount(0);
  });

  test("D-21 · a day and a number are written in a sheet of their own: a day chosen is taken at once, Esc leaves the value as it was", async ({
    page,
  }) => {
    await book(page);
    await chip(page, "Entrega").tap();
    await expect(sheet(page).locator(".row-prop")).toHaveCount(1);
    const field = sheet(page).locator("input.db-input");
    await expect(field).toBeFocused();
    // As the phone's calendar gives it: a whole day, with no key pressed.
    await field.fill("2026-12-31");
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Entrega")).toContainText("31 dic");
    await expect.poll(async () => (await kept(page)).f_entrega).toBe("2026-12-31");
    await chip(page, "Páginas").tap();
    await expect(field).toBeFocused();
    await field.fill("5");
    await field.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Páginas")).toHaveText("Páginas 600");
    await expect(chip(page, "Páginas")).toBeFocused();
    await chip(page, "Páginas").tap();
    await field.fill("712");
    await field.press("Enter");
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Páginas")).toHaveText("Páginas 712");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(chip(page, "Páginas")).toHaveText("Páginas 600");
    await expect.poll(async () => (await kept(page)).f_paginas).toBe(600);
    // Not a number: said, and the value it had.
    await chip(page, "Páginas").tap();
    await field.fill("doce");
    await field.press("Enter");
    await expect(toast(page)).toContainText("Número no válido");
    await expect(chip(page, "Páginas")).toHaveText("Páginas 600");
  });

  test("task 354 · Back, or a tap outside, saves what was being written in a property's sheet and leaves the record open", async ({
    page,
  }) => {
    await inBrowser(page);
    await page.goto("about:blank");
    await book(page);
    const field = sheet(page).locator("input.db-input");
    await chip(page, "Páginas").tap();
    await field.fill("701");
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Páginas")).toHaveText("Páginas 701");
    // Back that comes as the sheet does, in the same frame, is not lost.
    await chip(page, "Páginas").evaluate((el: HTMLElement) => {
      el.click();
      history.back();
    });
    await page.waitForTimeout(100);
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
    await chip(page, "Páginas").tap();
    await field.fill("702");
    await page.locator(".m-scrim").tap({ position: { x: 20, y: 20 } });
    // The tap is the sheet's alone: nothing under it is pressed.
    await expect(page.locator(".row-doc .doc-title")).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Páginas")).toHaveText("Páginas 702");
    await expect.poll(async () => (await kept(page)).f_paginas).toBe(702);
  });

  test("task 354 · refused by the server, the chip says again what it had and why; with no answer, it keeps the change", async ({
    page,
  }) => {
    await book(page);
    const done = chip(page, "Hecha");
    await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-value" });
    await done.tap();
    await expect(done).toHaveAttribute("aria-pressed", "true");
    await expect(toast(page)).not.toContainText("Has cambiado");
    await expect(toast(page)).toContainText("No se pudo guardar el cambio");
    // Undoing another change does not bring back an Undo of the one that was refused.
    await fault(page, null);
    await chip(page, "Entrega").tap();
    await sheet(page).locator("input.db-input").fill("2026-12-31");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(chip(page, "Entrega")).toContainText("28 dic");
    await expect(toast(page)).toHaveCount(0);
    // One that takes seconds and is cut: the change is there from the start, and stays.
    await fault(page, { on: "PUT api/data/rows/r1", cutAfter: 1500 });
    await done.tap();
    await expect(done).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(2000);
    await expect(done).toHaveAttribute("aria-pressed", "false");
    await fault(page, null);
  });

  test("task 354 · changed in another tab meanwhile, what is written over it waits in its notice, and nothing offers to undo a change that was not made", async ({
    page,
  }) => {
    await book(page);
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 90 } });
    await chip(page, "Páginas").tap();
    const field = sheet(page).locator("input.db-input");
    await field.fill("712");
    await field.press("Enter");
    const notice = page.getByTestId("stale-notice");
    await expect(notice).toContainText("712");
    await expect(chip(page, "Páginas")).toHaveText("Páginas 90");
    await expect(toast(page)).toHaveCount(0);
    expect((await kept(page)).f_paginas).toBe(90);
    // What it did not touch is changed and undone alone.
    await chip(page, "Hecha").tap();
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(false);
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(true);
    expect((await kept(page)).f_paginas).toBe(90);
  });

  test("task 354 · a chip tapped just before a reload, with the network cut, is changed when Boni opens again and is sent", async ({
    page,
  }) => {
    await inBrowser(page);
    await page.goto("about:blank");
    await book(page, { sharedPages: true });
    await fault(page, { on: "PUT api/data/rows/r1", nothing: true });
    await chip(page, "Hecha").tap();
    await expect(chip(page, "Hecha")).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await expect.poll(async () => (await puts(page)).length, FOLLOWS).toBeGreaterThan(0);
    await expect.poll(async () => (await kept(page)).f_hecha).toBe(false);
  });

  test("D-21 · an hour is taken as the phone's clock gives it and takes its end with it; undone from another record, both go back; several days open their own list", async ({
    page,
  }) => {
    await book(page, { changes: true, collections: sessions(), rayuelaNames: ["x1"] });
    // By its name in Rayuela: its collection's list was never on the screen.
    await chip(page, "Propiedades").tap();
    await sheet(page)
      .getByRole("button", { name: /^Abrir Sesión inventada/ })
      .tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Sesión inventada");
    await chip(page, "Repasos").tap();
    const days = page.getByRole("dialog", { name: "Repasos" });
    await expect(days.getByRole("button", { name: "Añadir un día" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(days).toHaveCount(0);
    await chip(page, "Empieza").tap();
    await sheet(page).locator("input.db-input").fill("12:00");
    await expect(sheet(page)).toHaveCount(0);
    await expect(chip(page, "Acaba")).toHaveText("Acaba 13:30");
    await expect.poll(async () => (await kept(page, "x1")).f_a).toBe("13:30");
    await page.locator(".m-top").getByRole("button", { name: "Atrás" }).tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(async () => (await kept(page, "x1")).f_a).toBe("11:30");
    expect((await kept(page, "x1")).f_de).toBe("10:00");
    await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  });

  test("task 354 · in a collection nobody changes, a chip opens its value to read, and a relation's name still opens its record", async ({
    page,
  }) => {
    await openApp(page, "/?still", { changes: true, collections: sessions({ readOnly: true }) });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Sesiones" }).tap();
    await page.locator(".m-item-main", { hasText: "Sesión inventada" }).tap();
    await chip(page, "Empieza").tap();
    await expect(sheet(page).locator(".db-ro")).toHaveText("10:00");
    await expect(sheet(page).locator("input")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await chip(page, "Libro").tap();
    await sheet(page)
      .getByRole("button", { name: /^Abrir Ficciones/ })
      .tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Ficciones");
    await expect(sheet(page)).toHaveCount(0);
  });

  test("task 354 · a tap outside a chip's list or the record's menu presses no chip under it, and a notice is never over the list", async ({
    page,
  }) => {
    await book(page);
    const done = chip(page, "Hecha");
    const under = (await done.boundingBox())!;
    await done.tap();
    await expect(done).toHaveAttribute("aria-pressed", "false");
    await chip(page, "Estado").tap();
    const list = page.getByRole("dialog", { name: "Estado" });
    await expect(list).toBeVisible();
    await expect
      .poll(async () => {
        const [said, top] = await page.evaluate(() => [
          document.querySelector(".toast")!.getBoundingClientRect().bottom,
          document.querySelector(".pop-box")!.getBoundingClientRect().top,
        ]);
        return said <= top;
      })
      .toBe(true);
    await page.touchscreen.tap(20, 20);
    await expect(list).toHaveCount(0);
    await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
    await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
    await expect(page.locator(".m-action-sheet")).toBeVisible();
    await page.touchscreen.tap(under.x + 20, under.y + 20);
    await expect(page.locator(".m-action-sheet")).toHaveCount(0);
    await expect(done).toHaveAttribute("aria-pressed", "false");
  });

  test("task 354 · in English, at 360 px: each chip a finger tall and inside the screen, and «Properties» still opens them all", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await book(page, { language: "en" }, ["Pages", "Libros"]);
    await chip(page, "Hecha").tap();
    await expect(toast(page)).toContainText("You changed “Hecha”");
    await page.screenshot({ path: "e2e-boni/screenshots/phone-chips.png" });
    const boxes = await chips(page).evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect()).map((b) => [b.height, b.left, b.right]),
    );
    for (const [height, left, right] of boxes) {
      expect(height).toBeGreaterThanOrEqual(44);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(360);
    }
    await chip(page, "Páginas").tap();
    await expect(sheet(page).locator("input.db-input")).toBeFocused();
    await page.screenshot({ path: "e2e-boni/screenshots/phone-chip-number.png" });
    await page.keyboard.press("Escape");
    await chip(page, "Properties").tap();
    await expect(sheet(page).locator(".row-prop-name")).toHaveText([
      "Estado",
      "Páginas",
      "Terminado",
      "Favorito",
      "Relacionado",
      "Hecha",
      "Entrega",
    ]);
  });
});

test("D-21 · on the computer, in full and beside its table: one click on a property's value changes it, and the rest stays as it was", async ({
  page,
}) => {
  await openApp(page, "/?still", { bookColumns: COLUMNS });
  await openInTree(page, "Libros");
  await page.locator('[data-row="r1"]').getByText("Rayuela").click();
  for (const full of [false, true]) {
    if (full) await inFull(page);
    const at = page.locator(full ? ".main .row-doc" : ".row-side");
    const lines = at.locator(".row-prop");
    await expect(lines.first()).toBeVisible();
    const before = await lines.count();
    const box = at.getByRole("checkbox", { name: "Hecha" });
    const was = await box.isChecked();
    await box.click();
    await expect(box).toBeChecked({ checked: !was });
    await at.getByRole("button", { name: /^Estado: / }).click();
    await expect(page.getByRole("dialog", { name: "Estado" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(lines).toHaveCount(before);
  }
  expect(await puts(page)).toHaveLength(2);
});
