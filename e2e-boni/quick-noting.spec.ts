// Task 332: what is noted down quickly (an expense, a shortcut, «+», the launcher) is there once, or Boni says why not.
import { expect, type Page, test } from "@playwright/test";
import { EXAMPLES, emit, fault, inBrowser, type Options, openApp, recorded } from "./fixtures.ts";

const POST = "POST api/v1/actions";
const SLOW = { path: "api/v1/actions", method: "POST" };
const ROWS = "api/data/types/t_libro/rows";
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const PERSON = JSON.parse(EXAMPLES["options-people.json"]!).options[0];
const sent = async (page: Page) =>
  (await requests(page, POST)).map((r) => JSON.parse(r.slice(r.indexOf("{"))));
const toast = (page: Page) => page.locator(".toast");
/** «Apuntar gasto» on the computer, filled. */
async function filled(page: Page, amount: string) {
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill(amount);
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(PERSON.label.slice(0, 3));
  await category.press("Enter");
  return { panel, save: () => panel.getByRole("button", { name: "Guardar" }).click() };
}

test("task 332 · Boni closed while an expense is being saved: opened again, it is sent, the same one", async ({
  page,
}) => {
  await page.clock.install();
  await inBrowser(page);
  await openApp(page, "/?still");
  await fault(page, { on: POST, cutAfter: 3_600_000 });
  const { save } = await filled(page, "12,50");
  await save();
  await expect.poll(() => sent(page)).toHaveLength(1);
  const [first] = await sent(page);
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await expect(page.locator(".doc-actions").getByRole("button")).not.toHaveCount(0);
  await page.clock.fastForward(61_000);
  await expect.poll(async () => (await sent(page)).at(-1)).toEqual(first);
  await expect
    .poll(() =>
      page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith("queue.json"))),
    )
    .toBe(false);
});

test("task 332 · the form closed before the server refuses the expense: it is said, and «Corregir» has it all", async ({
  page,
}) => {
  await openApp(page, "/?still", { action: "invalid", slow: { ...SLOW, ms: 600 } });
  const { panel, save } = await filled(page, "12,50");
  await panel.getByLabel("Concepto").fill("Menú");
  await save();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(toast(page)).toContainText("No se pudo guardar: Menú, 12,50");
  await toast(page).getByRole("button", { name: "Corregir" }).click();
  await expect(panel.getByLabel("Concepto")).toHaveValue("Menú");
  await expect(panel.getByLabel("Importe")).toHaveValue("12,5");
});

test("task 332 · another expense being typed when the first is saved stays", async ({ page }) => {
  await openApp(page, "/?still", { slow: { ...SLOW, ms: 800 } });
  const { panel, save } = await filled(page, "12,50");
  await save();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await filled(page, "7");
  await expect(toast(page)).toContainText("Guardado");
  await expect(panel.getByLabel("Importe")).toHaveValue("7");
});

test("task 332 · «Apuntar gasto» pressed again while one is being saved: the form goes with it, never left filled", async ({
  page,
}) => {
  await openApp(page, "/?still", { slow: { ...SLOW, ms: 800 } });
  const { panel, save } = await filled(page, "12,50");
  await save();
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  await expect(toast(page)).toContainText("Guardado");
  await expect(panel).toHaveCount(0);
  expect(await sent(page)).toHaveLength(1);
});

test("task 332 · his session over while an expense is being saved, refused by then: back, it is only in its form", async ({
  page,
}) => {
  await page.clock.install();
  await openApp(page, "/?still", { action: "invalid", slow: { ...SLOW, ms: 800 } });
  const session = (over: boolean) =>
    page.evaluate(async (sessionEnded) => {
      const app = window as unknown as {
        boniDesktop: { getSettings(): Promise<object> };
        __emit(e: unknown): void;
      };
      const settings = await app.boniDesktop.getSettings();
      app.__emit({ type: "settings", settings: { ...settings, sessionEnded } });
    }, over);
  const { panel, save } = await filled(page, "12,50");
  await save();
  await session(true);
  await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
  await expect
    .poll(async () => (await recorded(page)).answered.includes("POST api/v1/actions"))
    .toBe(true);
  await session(false);
  await expect(panel.getByLabel("Importe")).toHaveValue("12,50");
  // The minute's round sends what waits: nothing does.
  await page.clock.fastForward(61_000);
  await emit(page, { type: "tick" });
  await page.clock.runFor(1_000);
  expect(await sent(page)).toHaveLength(1);
});

test("task 332 · saved again after the server failed, the expense is the same one, never a second", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await fault(page, { on: POST, status: 502 });
  const { panel, save } = await filled(page, "12,50");
  await save();
  await expect(panel.locator(".form-error")).toBeVisible();
  await fault(page, null);
  await save();
  await expect(panel).toHaveCount(0);
  const [one, two] = await sent(page);
  expect(two.client_id).toBe(one.client_id);
  // The same expense another time is another one.
  await (await filled(page, "12,50")).save();
  await expect(panel).toHaveCount(0);
  expect((await sent(page))[2].client_id).not.toBe(one.client_id);
});

test("task 332 · a form left open over midnight is saved on the day it is saved; a day chosen stays", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2027-01-12T23:58:00+01:00") });
  await openApp(page, "/?still");
  const { panel, save } = await filled(page, "3");
  await page.clock.fastForward(5 * 60_000);
  await expect(panel.locator("input[type=date]")).toHaveValue("2027-01-13");
  await expect(panel.locator(".segmented .on")).toHaveText("Hoy");
  await save();
  await expect(panel).toHaveCount(0);
  await filled(page, "4");
  await panel.getByRole("button", { name: "Ayer", exact: true }).click();
  await page.clock.fastForward(24 * 3_600_000);
  await save();
  await expect(panel).toHaveCount(0);
  expect((await sent(page)).map((r) => r.values.date)).toEqual(["2027-01-13", "2027-01-12"]);
});

const LATER = {
  request: {
    action: "expenses.capture",
    client_id: "3f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21",
    values: { kind: "gasto", amount: 21, account: "efectivo", category: "ida", concept: "Cajas" },
    created_at: "2026-12-20T10:00:00+01:00",
  },
  error: "Revisa los campos marcados",
  field_errors: { category: "Esa categoria no esta en la lista" },
};
for (const language of ["es", "en"] as const)
  test(`task 332 · an expense the server said it kept and refused since is said, corrected and sent as the same one (${language})`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { refusedCaptures: [LATER], language });
    await expect(toast(page)).toContainText(
      language === "es" ? "No se pudo guardar: Cajas, 21" : "Could not be saved: Cajas",
    );
    await expect
      .poll(() => requests(page, "DELETE api/v1/actions/"))
      .toEqual([`DELETE api/v1/actions/${LATER.request.client_id}?refused=1`]);
    await toast(page)
      .getByRole("button", { name: language === "es" ? "Corregir" : "Correct" })
      .click();
    const panel = page.locator(".side-panel");
    await expect(panel.locator(".field-error")).toHaveText("Esa categoria no esta en la lista");
    const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
    await category.fill(PERSON.label.slice(0, 3));
    await category.press("Enter");
    await panel.locator("button[type=submit]").click();
    await expect(panel).toHaveCount(0);
    expect(await sent(page)).toMatchObject([
      { client_id: LATER.request.client_id, created_at: LATER.request.created_at },
    ]);
    // Told again while open, by the live connection: nothing is left, and nothing is said.
    await emit(page, { type: "changed", what: "captures" });
    await expect.poll(() => requests(page, "GET api/v1/actions/refused")).toHaveLength(2);
    await expect(page.locator(".topbar .status", { hasText: /sin enviar|not sent/ })).toHaveCount(
      0,
    );
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const sheet = (page: Page) => page.locator(".m-sheet");
  const cafe = async (page: Page) => {
    await page.locator(".m-fab").tap();
    await page.locator(".m-shortcut-main", { hasText: "Café" }).tap();
  };
  const books = async (page: Page) => {
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  };
  const launcher = (page: Page, screen: string) => emit(page, { type: "navigate", screen });

  test("task 332 · a shortcut that saves at once, tapped again while the server answers, is one expense", async ({
    page,
  }) => {
    await openApp(page, "/?still", { slow: { ...SLOW, ms: 1500 } });
    await cafe(page);
    await expect(toast(page)).toContainText("Apuntando «Café»…");
    await cafe(page);
    await expect(toast(page)).toContainText("«Café» apuntado");
    expect(await sent(page)).toHaveLength(1);
    // Once it is said, another is another.
    await cafe(page);
    await expect.poll(() => sent(page)).toHaveLength(2);
  });

  test("task 332 · the launcher's shortcut, over an expense half typed, saves its own and leaves that one; one that opens asks first", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await launcher(page, "capture");
    await sheet(page).getByLabel("Importe").fill("45");
    await launcher(page, "shortcut:cafe");
    await expect(toast(page)).toContainText("«Café» apuntado");
    await launcher(page, "capture");
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("45");
    await launcher(page, "shortcut:comida-con-pablo");
    const keep = page.getByRole("button", { name: "Seguir editando" });
    await keep.tap();
    await expect(keep).toHaveCount(0);
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("45");
    await launcher(page, "shortcut:comida-con-pablo");
    await page.getByRole("menuitem", { name: "Descartar" }).tap();
    await expect(sheet(page).locator(".m-title")).toHaveText("Comida con Pablo");
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("");
    await expect(sheet(page).locator("input.switch")).toBeChecked();
  });

  test("task 332 · a shortcut refused over an expense half typed: that one stays, and the refused is corrected after", async ({
    page,
  }) => {
    await openApp(page, "/?still", { action: "invalid" });
    await launcher(page, "capture");
    await sheet(page).getByLabel("Importe").fill("45");
    await launcher(page, "shortcut:cafe");
    await expect(toast(page)).toContainText("No se pudo guardar: Cafe");
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("45");
    await toast(page).getByRole("button", { name: "Corregir" }).tap();
    await page.getByRole("menuitem", { name: "Descartar" }).tap();
    await expect(sheet(page).getByLabel("Importe")).not.toHaveValue("45");
  });

  for (const language of ["es", "en"] as const)
    test(`task 346 · an expense corrected after the server failed goes in the place of the first, once (${language})`, async ({
      page,
    }) => {
      await openApp(page, "/?still", { language });
      await launcher(page, "capture");
      const amount = sheet(page).locator('input[inputmode="decimal"]').first();
      await amount.fill("12,50");
      const category = sheet(page).locator(".field", { hasText: "Categor" }).locator("input");
      await category.fill(PERSON.label.slice(0, 3));
      await category.press("Enter");
      const save = () => sheet(page).locator("button[type=submit]").tap();
      await fault(page, { on: POST, status: 500 });
      await save();
      await expect(sheet(page).locator(".form-error")).toBeVisible();
      await expect(amount).toHaveValue("12,50");
      await fault(page, null);
      await amount.fill("21,50");
      await save();
      await expect(sheet(page)).toHaveCount(0);
      const [first, second, ...more] = await sent(page);
      expect(more).toEqual([]);
      expect(second).toMatchObject({ values: { amount: 21.5 }, replaces: [first.client_id] });
      expect(second.client_id).not.toBe(first.client_id);
      // The next one is another: it takes the place of none.
      await launcher(page, "shortcut:cafe");
      await expect.poll(() => sent(page)).toHaveLength(3);
      expect((await sent(page))[2]).not.toHaveProperty("replaces");
    });

  test("task 332 · one shortcut's form after another's has its own data", async ({ page }) => {
    const list = JSON.parse(EXAMPLES["shortcuts.json"]!);
    const [coffee] = list.shortcuts;
    list.shortcuts.push({
      ...coffee,
      id: "taxi",
      label: "Taxi",
      mode: "open",
      values: { amount: 9 },
    });
    list.shortcuts.push({
      ...coffee,
      id: "pan",
      label: "Pan",
      mode: "open",
      values: { amount: 2 },
    });
    const examples = { "shortcuts.json": JSON.stringify(list) };
    await openApp(page, "/?still", { examples } satisfies Options);
    await page.locator(".m-fab").tap();
    await expect(page.locator(".m-shortcut-main", { hasText: "Taxi" })).toBeVisible();
    await page.keyboard.press("Escape");
    await launcher(page, "shortcut:taxi");
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("9");
    await launcher(page, "shortcut:pan");
    await expect(sheet(page).getByLabel("Importe")).toHaveValue("2");
  });

  test("task 332 · «+» touched twice while the server answers makes one row", async ({ page }) => {
    await openApp(page, "/?still", { slow: { path: ROWS, method: "POST", ms: 700 } });
    await books(page);
    const add = page.getByRole("button", { name: "Nuevo aquí" });
    await add.tap();
    await add.tap();
    await expect(page.locator(".row-doc")).toBeVisible();
    expect(await requests(page, `POST ${ROWS}`)).toHaveLength(1);
  });

  test("task 332 · gone elsewhere before «+» has its row, he stays there and no empty row is left", async ({
    page,
  }) => {
    await openApp(page, "/?still", { slow: { path: ROWS, method: "POST", ms: 700 } });
    await books(page);
    await page.getByRole("button", { name: "Nuevo aquí" }).tap();
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inicio/ })
      .tap();
    await expect.poll(async () => (await recorded(page)).answered).toContain(`POST ${ROWS}`);
    await expect.poll(() => requests(page, "DELETE api/data/rows/")).toHaveLength(1);
    await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  });
});
