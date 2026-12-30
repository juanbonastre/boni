/**
 * Boni Calendar on a phone (task 218): the bar fits, the detail is a sheet for fingers that leaves its event in sight,
 * several events are selected with taps, and Settings goes by tabs.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Ev, ev, open, PHONE, stored } from "./calendar-page.ts";

test.use(PHONE);

const late: Ev = { title: "Cena", day: "2025-09-17", from: "21:00", to: "22:00" };
const morning: Ev = { title: "Dentista", day: "2025-09-18", from: "10:00", to: "11:00" };
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not painted");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};
/** A finger rests on it until its menu opens. */
async function hold(page: Page, l: Locator) {
  const b = await box(l);
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await expect(async () => {
    await page.waitForTimeout(500);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".ctx")).toBeVisible({ timeout: 1000 });
  }).toPass();
}

for (const locale of ["es", "en"] as const)
  test(`the top bar fits at 360 px in every view (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, [], { settings: { locale } });
    for (const key of ["3", "w", "m", "d"]) {
      await page.keyboard.press(key);
      const buttons = page.locator(".topbar button:visible");
      const edges = await buttons.evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right, wide: r.width, high: r.height };
        }),
      );
      expect(edges).toHaveLength(5);
      for (const [i, e] of edges.entries()) {
        expect(e.left).toBeGreaterThanOrEqual(edges[i - 1]?.right ?? 0);
        expect(e.right).toBeLessThanOrEqual(360);
        expect(e.high).toBeGreaterThanOrEqual(48);
        expect(e.wide).toBeGreaterThanOrEqual(44);
      }
      // The month is still said, in short.
      await expect(page.locator(".title-month")).toHaveText(locale === "es" ? "Sept" : "Sep");
      const cut = await page.locator(".title-month").evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(cut).toBeLessThanOrEqual(0);
    }
  });

test("the month says what each event is", async ({ page }) => {
  await open(page, [morning]);
  await page.keyboard.press("m");
  await expect(ev(page, "Dentista").locator(".mchip-title")).toBeVisible();
  const seen = await ev(page, "Dentista")
    .locator(".mchip-title")
    .evaluate((e) => e.clientWidth);
  expect(seen).toBeGreaterThan(20);
});

test("a tap anywhere on an event opens it, its edges too", async ({ page }) => {
  await open(page, [morning]);
  const b = await box(ev(page, "Dentista"));
  for (const y of [b.y + 3, b.bottom - 3]) {
    await page.touchscreen.tap(b.x + b.width / 2, y);
    await expect(page.locator(".popover .title-input")).toHaveValue("Dentista");
    await page.locator(".popover").getByTitle("Cerrar").tap();
    await expect(page.locator(".popover")).toHaveCount(0);
  }
  expect(await stored(page)).toEqual([["Dentista", "2025-09-18T08:00", "2025-09-18T09:00"]]);
});

test("the tap that opens the sheet touches nothing of it", async ({ page }) => {
  const days = ["2025-09-16", "2025-09-17", "2025-09-18", "2025-09-19"];
  await open(
    page,
    days.map((day) => ({ title: "Guardia", day, from: "00:30", to: "23:30" })),
  );
  await page.touchscreen.tap(250, 400);
  const allDay = page.locator(".popover").getByLabel("Todo el día");
  const at = await box(allDay);
  await page.locator(".popover").getByTitle("Cerrar").tap();
  await expect(page.locator(".popover")).toHaveCount(0);
  // Its label's words, which tick it too, are over the first day.
  await page.touchscreen.tap(at.right + 30, at.y + at.height / 2);
  await expect(page.locator(".popover")).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.locator(".popover").getByLabel("Todo el día")).not.toBeChecked();
  expect((await stored(page)).every((e) => e[1].includes("T"))).toBe(true);
});

test("the sheet is made for fingers, leaves its event in sight and never loses «Cerrar»", async ({
  page,
}) => {
  await open(page, [late]);
  await page.locator(".fab").tap();
  const sheet = page.locator(".popover");
  const made = page.locator(".ev.selected:visible").first();
  // The new event, whole, over the sheet.
  await expect
    .poll(async () => (await box(made)).bottom - (await box(sheet)).y)
    .toBeLessThanOrEqual(1);
  expect((await box(made)).y).toBeGreaterThan((await box(page.locator(".body"))).y - 1);
  await sheet.getByRole("textbox", { name: "Título del evento" }).fill("Compra");
  await page.keyboard.press("Enter");

  const small = await sheet
    .locator(
      ".detail-head button, .prop-row :is(button, input), .when-row :is(button, .time-input)",
    )
    .evaluateAll((els) =>
      els
        .filter(
          (e) =>
            (e as HTMLElement).offsetParent && !e.matches("input[type=checkbox], input[type=date]"),
        )
        .filter((e) => e.getBoundingClientRect().height < 47.5)
        .map((e) => e.outerHTML.slice(0, 120)),
    );
  expect(small).toEqual([]);
  const fonts = await sheet
    .locator("input, textarea")
    .evaluateAll((els) => els.map((e) => Number.parseFloat(getComputedStyle(e).fontSize)));
  expect(Math.min(...fonts)).toBeGreaterThanOrEqual(16);

  // With the keyboard out there is little height left; scrolled to its end the head stays.
  await page.setViewportSize({ width: 390, height: 480 });
  await sheet.evaluate((e) => e.scrollTo(0, 9999));
  await expect(sheet.getByTitle("Cerrar")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });

  // Another hour, out of sight: the grid goes there.
  await sheet.evaluate((e) => e.scrollTo(0, 0));
  await sheet.getByRole("textbox", { name: "Inicio" }).fill("23:00");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await box(ev(page, "Compra"))).y + 20 - (await box(sheet)).y)
    .toBeLessThan(0);
});

test("the sheet's head pulled down closes it, with what was typed saved; a little, it stays", async ({
  page,
}) => {
  await open(page, [morning]);
  await ev(page, "Dentista").tap();
  const sheet = page.locator(".popover");
  await sheet.getByRole("textbox", { name: "Título del evento" }).fill("Dentista nueva");
  const pull = async (by: number) => {
    const b = await box(sheet);
    const cdp = await page.context().newCDPSession(page);
    const at = (y: number) => [{ x: b.x + 60, y: b.y + 8 + y }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: at((by * i) / 8),
      });
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(80);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const y = (await box(sheet)).y;
  await pull(30);
  await expect.poll(async () => Math.round((await box(sheet)).y)).toBe(Math.round(y));
  await pull(200);
  await expect(sheet).toHaveCount(0);
  expect((await stored(page)).map((e) => e[0])).toEqual(["Dentista nueva"]);

  // A text over its limit is not lost by it: the sheet stays, with the text to be shortened.
  await ev(page, "Dentista nueva").tap();
  await sheet.getByRole("textbox", { name: "Título del evento" }).fill("a".repeat(10_001));
  await pull(200);
  await expect(sheet.locator(".field-limit")).toBeVisible();
  await expect(sheet.locator(".title-input")).toBeFocused();
  await expect.poll(async () => Math.round((await box(sheet)).y)).toBe(Math.round(y));
});

test("every third Thursday of the month is picked with a finger and fits, in English (task 306)", async ({
  page,
}) => {
  await open(page, [morning], { settings: { locale: "en" } });
  await ev(page, "Dentista").tap();
  const row = page.locator(".popover .prop-row", { hasText: "Repeat" });
  await row.locator(".choice-btn").tap();
  const menu = page.locator(".choice-menu");
  await menu.getByRole("menuitemradio", { name: "Every month, on the third Thursday" }).tap();
  await expect(row).toContainText("Every month, on the third Thursday");
  await row.locator(".choice-btn").tap();
  await menu.getByRole("menuitemradio", { name: "Custom…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Custom recurrence" });
  await expect(dialog.getByRole("radio", { name: "on the third Thursday" })).toBeChecked();
  for (const l of [dialog, row]) {
    const b = await box(l);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeLessThanOrEqual(390);
    expect(await l.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toHaveCount(0);
  await page.screenshot({ path: "e2e/screenshots/recurrence-nth-phone.png" });
  await row.locator(".choice-btn").tap();
  await menu.getByRole("menuitemradio", { name: "Custom…" }).tap();
  await dialog.getByRole("radio", { name: "on day 18" }).tap();
  await dialog.getByRole("button", { name: "Save" }).tap();
  await expect(row).toContainText(/Every month$/);
});

test("D-116 · several days of the month are picked with a finger and fit, in English (task 365)", async ({
  page,
}) => {
  await open(page, [morning], { settings: { locale: "en" } });
  await ev(page, "Dentista").tap();
  const row = page.locator(".popover .prop-row", { hasText: "Repeat" });
  await row.locator(".choice-btn").tap();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Custom…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Custom recurrence" });
  await dialog.locator(".select").selectOption("monthly");
  const fits = async () => {
    expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    for (const b of await dialog.locator(".month-pick button").all()) {
      const at = await box(b);
      expect(Math.min(at.width, at.height)).toBeGreaterThanOrEqual(36);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.right).toBeLessThanOrEqual(390);
    }
  };
  await dialog.getByRole("radio", { name: "several Thursdays" }).tap();
  await dialog.getByRole("button", { name: "first Thursday" }).tap();
  await fits();
  await page.screenshot({ path: "e2e/screenshots/recurrence-several-phone.png" });
  await dialog.getByRole("radio", { name: "several days" }).tap();
  await dialog.getByRole("button", { name: "4th", exact: true }).tap();
  await fits();
  await page.screenshot({ path: "e2e/screenshots/recurrence-several-days-phone.png" });
  await dialog.getByRole("button", { name: "Save" }).tap();
  await expect(row).toContainText("Every month, on the 4th and the 18th");
});

test("the month, the sheet, the selection and the server's notice, in English", async ({
  page,
}) => {
  await open(page, [morning], { settings: { locale: "en" } });
  await page.keyboard.press("m");
  await expect(ev(page, "Dentista").locator(".mchip-title")).toBeVisible();
  await page.keyboard.press("3");
  await ev(page, "Dentista").tap();
  const sheet = page.locator(".popover");
  for (const name of ["Event title", "Location", "Start", "End"])
    await expect(sheet.getByRole("textbox", { name, exact: true })).toBeVisible();
  await sheet.getByTitle("Close").tap();
  await hold(page, ev(page, "Dentista"));
  await page.locator(".ctx").getByRole("menuitem", { name: "Select", exact: true }).tap();
  await expect(page.locator(".selbar")).toContainText("1 selected");
  // Esc ends it, as with a keyboard at hand.
  await page.keyboard.press("Escape");
  await expect(page.locator(".selbar")).toHaveCount(0);
  // Logged out by the server, its notice goes to the form where one logs in again.
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.setState({
      source: "server",
      collections: [],
      remote: { status: "login" },
    }),
  );
  await page.getByRole("button", { name: "Open settings" }).tap();
  await expect(page.getByRole("tab", { name: "Data" })).toHaveAttribute("aria-selected", "true");
});

test("several events are selected with taps, from the menu of one", async ({ page }) => {
  await open(page, [
    morning,
    { title: "Taller", day: "2025-09-19", from: "10:00", to: "11:00" },
    { title: "Paseo", day: "2025-09-17", from: "10:00", to: "11:00" },
  ]);
  await hold(page, ev(page, "Dentista"));
  // No keys to press on a phone.
  await expect(page.locator(".ctx kbd:visible")).toHaveCount(0);
  await page.locator(".ctx").getByRole("menuitem", { name: "Seleccionar" }).tap();
  const bar = page.locator(".selbar");
  await expect(bar).toContainText("1 seleccionado");
  await ev(page, "Taller").tap();
  await ev(page, "Paseo").tap();
  await expect(bar).toContainText("3 seleccionados");
  await expect(page.locator(".popover")).toHaveCount(0);
  await ev(page, "Paseo").tap();
  await expect(bar).toContainText("2 seleccionados");
  await expect(bar).not.toContainText("Ctrl");
  expect((await box(bar)).height).toBeLessThanOrEqual(56);
  await bar.getByRole("button", { name: "Eliminar" }).tap();
  expect((await stored(page)).map((e) => e[0])).toEqual(["Paseo"]);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  expect(await stored(page)).toHaveLength(3);
  await expect(bar).toHaveCount(0);
  // Selecting is over: a tap opens again.
  await ev(page, "Paseo").tap();
  await expect(page.locator(".popover")).toBeVisible();
});

for (const [locale, name, tabs] of [
  ["es", "Ajustes", ["Apariencia", "Tiempo", "Datos", "Calendarios externos", "Avisos", "General"]],
  ["en", "Settings", ["Appearance", "Time", "Data", "External calendars", "Reminders", "General"]],
] as const)
  test(`Settings goes by tabs, for fingers (${locale})`, async ({ page }) => {
    await open(page, [], { settings: { locale } });
    await page.locator(".topbar .icon-btn").first().tap();
    await page.getByRole("button", { name, exact: true }).tap();
    const modal = page.getByRole("dialog", { name });
    await expect(modal.getByRole("tab")).toHaveText([...tabs]);
    for (const tab of tabs) {
      await modal.getByRole("tab", { name: tab }).tap();
      await expect(modal.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
      await expect(modal.getByRole("tab", { name: tab })).toBeInViewport({ ratio: 1 });
      const bad = await modal
        .locator("button, select, input:not([type=checkbox])")
        .evaluateAll((els) =>
          els
            .filter((e) => {
              const r = e.getBoundingClientRect();
              const small = Number.parseFloat(getComputedStyle(e).fontSize) < 16;
              return r.height < 47.5 || (e.matches("input, select") && small);
            })
            .map((e) => e.outerHTML.slice(0, 120)),
        );
      expect(bad).toEqual([]);
      const { over } = await modal
        .locator(".modal-body")
        .evaluate((e) => ({ over: e.scrollWidth - e.clientWidth }));
      expect(over).toBeLessThanOrEqual(0);
    }
  });
