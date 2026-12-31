import { expect, type Page, test } from "@playwright/test";
import {
  addFilter,
  EXAMPLES,
  emit,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  recorded,
  setLayout,
} from "./fixtures.ts";

/**
 * «Nuevo» in the collection of the money (D-144, task 391): on the computer and on the phone it opens the form that
 * asks first whether it is spent or earned, never an empty row whose amount would be kept as income. That what is saved
 * lowers the balance, over a real store: `apps/boni-web/src/offline/newExpense.test.ts`.
 */
const CATEGORY = JSON.parse(EXAMPLES["options-people.json"]!).options[0] as {
  value: string;
  label: string;
};
const MONEY: NonNullable<Options["collections"]>[number] = {
  type: {
    id: "t_cuentas",
    key: "cuentas",
    name: "Cuentas",
    titleField: "f_title",
    form: "capture-expense",
    roles: { date: "f_date", amount: "f_amount" },
    rules: [],
    fields: [
      { id: "f_title", key: "title", name: "Título", type: "text" },
      { id: "f_date", key: "date", name: "Día", type: "date" },
      { id: "f_amount", key: "amount", name: "Importe", type: "number" },
      {
        id: "f_account",
        key: "account",
        name: "Cuenta",
        type: "select",
        options: [
          { id: "o_ef", name: "efectivo" },
          { id: "o_ing", name: "ing" },
        ],
      },
    ],
  },
  rows: [
    {
      id: "m1",
      values: { f_title: "Cine", f_date: "2026-12-01", f_amount: -9, f_account: "o_ef" },
    },
  ],
  inTree: true,
};
const sent = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));
const captured = async (page: Page) =>
  (await sent(page, "POST api/v1/actions")).map(
    (r) => JSON.parse(r.slice(r.indexOf("{"))).values as Record<string, unknown>,
  );
const panel = (page: Page) => page.locator(".side-panel");
const amount = (page: Page) => panel(page).getByLabel("Importe");
const save = (page: Page) => panel(page).getByRole("button", { name: "Guardar" }).click();
const press = (page: Page) =>
  page.locator(".db-head").getByRole("button", { name: "Nuevo", exact: true }).click();
async function open(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { collections: [MONEY], ...opts });
  await openInTree(page, "Cuentas");
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(1);
}
/** The session of this device is over, as closed from another one, or the same account signs in again. */
const session = (page: Page, over: boolean) =>
  page.evaluate(async (sessionEnded) => {
    const app = window as unknown as {
      boniDesktop: { getSettings(): Promise<object> };
      __emit(e: unknown): void;
    };
    const settings = await app.boniDesktop.getSettings();
    app.__emit({ type: "settings", settings: { ...settings, sessionEnded } });
  }, over);
async function choose(page: Page) {
  const category = panel(page).locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(CATEGORY.label.slice(0, 3));
  await category.press("Enter");
}

test("D-144 · «Nuevo» of the money's table on the computer asks Gasto or Ingreso, with the day and the account set, and makes no empty row", async ({
  page,
}) => {
  await open(page);
  await press(page);
  await expect(panel(page).getByRole("radio", { name: "Gasto" })).toBeChecked();
  await expect(panel(page).getByRole("radio", { name: "Efectivo" })).toBeChecked();
  await expect(panel(page).getByLabel("Fecha")).not.toHaveValue("");
  await expect(amount(page)).toBeFocused();
  await page.keyboard.type("14,50");
  // Pressed again, also under the rows, what is typed stays.
  await press(page);
  await page.locator(".db-add-row").click();
  await expect(amount(page)).toHaveValue("14,50");
  await choose(page);
  await save(page);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toBeVisible();
  expect(await captured(page)).toEqual([
    expect.objectContaining({ kind: "gasto", amount: 14.5, account: "efectivo" }),
  ]);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(() => sent(page, "DELETE api/v1/actions/")).toHaveLength(1);
  // From the tree as well.
  await page.locator(".sidebar").getByRole("button", { name: "Nueva nota: Cuentas" }).click();
  await expect(amount(page)).toHaveValue("");
  expect(await sent(page, "POST api/data/types/t_cuentas/rows")).toEqual([]);
});

test("D-144 · the form starts with what the view asks for: the filter's account, the calendar's day", async ({
  page,
}) => {
  await open(page);
  await addFilter(page, page.locator(".db"), "Cuenta", "ing");
  await press(page);
  await expect(panel(page).getByRole("radio", { name: "ING", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await setLayout(page, page.locator(".db"), "Calendario");
  const days = page.locator(".db-calendar").getByRole("button", { name: /^Nuevo/ });
  await days.nth(10).click({ force: true });
  const first = await panel(page).getByLabel("Fecha").inputValue();
  // Another day pressed with nothing typed: that one.
  await days.nth(12).click({ force: true });
  await expect(panel(page).getByLabel("Fecha")).not.toHaveValue(first);
});

test("D-144 · refused by the server or over its limit, the form says why and keeps what was typed; with no network it waits to be sent", async ({
  page,
}) => {
  await open(page, { action: "invalid" });
  await press(page);
  await choose(page);
  await amount(page).fill("100.001");
  await save(page);
  await expect(panel(page).locator(".field-error")).toHaveText("Demasiado alto");
  await amount(page).fill("14,50");
  await save(page);
  await expect(panel(page)).toContainText("Pon un importe mayor que 0");
  await expect(amount(page)).toHaveValue("14,50");
  await fault(page, { on: "POST api/v1/actions" });
  await save(page);
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(panel(page)).toHaveCount(0);
});

test("D-144 · Tab after the last value of a movement goes out of the table: it makes no row and opens no form", async ({
  page,
}) => {
  const type = { ...MONEY.type, fields: MONEY.type.fields.filter((f) => f.id !== "f_account") };
  await open(page, { collections: [{ ...MONEY, type }] });
  const cell = page.locator(".db-table tbody").getByRole("button", { name: /^Importe: / });
  await cell.focus();
  await page.keyboard.type("7", { delay: 20 });
  await page.keyboard.press("Tab");
  await expect(cell).toHaveText("7");
  await expect(page.locator(".db-add-row")).toBeFocused();
  await expect(panel(page)).toHaveCount(0);
  expect(await sent(page, "POST api/data/types/t_cuentas/rows")).toEqual([]);
});

test("D-144 · a reload with an expense typed is asked about first; Tab goes to the account and Esc closes with nothing sent", async ({
  page,
}) => {
  await inBrowser(page);
  await open(page);
  await press(page);
  await amount(page).fill("14,50");
  const question = page.waitForEvent("dialog");
  void page.reload().catch(() => undefined);
  await (await question).dismiss();
  await expect(amount(page)).toHaveValue("14,50");
  await amount(page).focus();
  await page.keyboard.press("Tab");
  await expect(panel(page).getByRole("radio", { name: "Efectivo" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  expect(await captured(page)).toEqual([]);
});

test("A-61 · half filled over its table as the session is over: the same account back, it is there (task 397)", async ({
  page,
}) => {
  await open(page);
  await press(page);
  await amount(page).fill("14,50");
  await session(page, true);
  await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
  await expect(amount(page)).toBeHidden();
  await session(page, false);
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(1);
  await expect(amount(page)).toHaveValue("14,50");
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true });
  test("D-144 · the + inside the money's collection opens the same form, in English too", async ({
    page,
  }) => {
    await openApp(page, "/?still", { collections: [MONEY], language: "en" });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.locator(".m-item-main", { hasText: "Cuentas" }).tap();
    await page.getByRole("button", { name: "New here" }).tap();
    const sheet = page.locator(".m-sheet");
    await expect(sheet.getByRole("radio", { name: "Gasto" })).toBeChecked();
    await expect(sheet.getByRole("button", { name: "Save as shortcut" })).toBeVisible();
    expect(await sent(page, "POST api/data/types/t_cuentas/rows")).toEqual([]);
  });

  test("A-61 · an expense half filled over a row, its session over: the same account back, both are there (task 397)", async ({
    page,
  }) => {
    await openApp(page, "/?still", { collections: [MONEY] });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Cuentas" }).tap();
    await page.getByText("Cine").first().tap();
    await expect(page.locator(".row-doc .doc-title")).toHaveText("Cine");
    await emit(page, { type: "navigate", screen: "capture" });
    const typed = page.locator(".m-sheet").getByLabel("Importe");
    await typed.fill("14,50");
    await session(page, true);
    await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
    await expect(typed).toBeHidden();
    await session(page, false);
    await expect(page.locator(".row-doc .doc-title")).toHaveText("Cine");
    await expect(typed).toHaveValue("14,50");
  });
});
