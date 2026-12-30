/**
 * A fault while something of the calendar is drawn takes only its part (I-50, task 330): it says so with «Volver a
 * intentar», and the rest goes on. The faults are put on purpose (`breakDrawing`).
 */
import { expect, type Page, test } from "@playwright/test";
import { breakDrawing, expectFaults } from "../packages/faults/src/index.ts";
import { type Ev, ev, open, PHONE, stored } from "./calendar-page.ts";

const dentist: Ev = { title: "Dentista", day: "2025-09-17", from: "10:00", to: "11:00" };
const failed = (page: Page) => page.locator(".fault");
const again = (page: Page) => failed(page).getByRole("button", { name: "Volver a intentar" });
const described = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    return s.data.events.find((e: { calendarId: string }) => e.calendarId === "health").description;
  });

/** The view fails as an event is opened, with `classes`; what is written of it meanwhile is kept. */
async function viewFails(page: Page, classes: string, tap: () => Promise<void>) {
  await breakDrawing(page, classes);
  await tap();
  const part = page.locator(".stage > .fault");
  await expect(part).toContainText("Esta parte ha fallado");
  const box = page.locator(".popover").getByRole("textbox", { name: "Descripción" });
  await box.click();
  await page.keyboard.type("Llevar la tarjeta", { delay: 40 });
  await expect(box).toHaveValue("Llevar la tarjeta");
  await expect(failed(page)).toHaveCount(1);
  await page.locator(".popover").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.locator(".popover")).toHaveCount(0);
  await expect.poll(() => described(page)).toBe("Llevar la tarjeta");
}

test.describe("on the computer", () => {
  test("I-50 · the week that fails leaves the bar, the sidebar and the event being written; another view and a new try draw it", async ({
    page,
  }) => {
    expectFaults(page);
    await open(page, [dentist]);
    await viewFails(page, "ev selected", () => ev(page, "Dentista").click());
    await expect(page.locator(".sidebar")).toBeVisible();
    // Another device changes it meanwhile: drawn again, it is of now.
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const s = (window as any).__app.getState();
      const own = s.data.events.find((e: { calendarId: string }) => e.calendarId === "health");
      s.updateEvent(own.id, { title: "Dentista, a las diez" });
    });
    await breakDrawing(page, null);
    await again(page).click();
    await expect(ev(page, "Dentista, a las diez")).toBeVisible();
    await expect(failed(page)).toHaveCount(0);
    // Broken again, the keys go on and the month is drawn.
    await breakDrawing(page, "ev selected");
    await ev(page, "Dentista").click();
    await expect(failed(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await page.keyboard.press("m");
    await expect(page.locator(".mchip", { hasText: "Dentista" })).toBeVisible();
    await expect(failed(page)).toHaveCount(0);
  });

  test("I-50 · a field of the detail that fails is the only one gone, and the detail that fails is closed with Esc", async ({
    page,
  }) => {
    expectFaults(page);
    await open(page, [dentist]);
    await breakDrawing(page, "when-row");
    await ev(page, "Dentista").click();
    const detail = page.locator(".popover");
    await expect(detail.locator(".fault")).toHaveCount(1);
    await detail.getByRole("textbox", { name: "Título del evento" }).fill("Dentista nueva");
    await breakDrawing(page, null);
    await detail.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect
      .poll(() => stored(page))
      .toEqual([["Dentista nueva", "2025-09-17T08:00", "2025-09-17T09:00"]]);
    await breakDrawing(page, "detail-head");
    await ev(page, "Dentista nueva").click();
    await expect(failed(page)).toBeVisible();
    await expect(again(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(failed(page).getByRole("button", { name: "Cerrar" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(failed(page)).toHaveCount(0);
    await expect(ev(page, "Dentista nueva")).toBeVisible();
  });

  for (const [language, whole, reload] of [
    ["es", "Algo ha fallado y Boni Calendar no puede seguir.", "Volver a cargar"],
    ["en", "Something failed and Boni Calendar can't go on.", "Reload"],
  ] as const)
    test(`I-50 · a fault above every part is never a blank window: it says so and loads again (${language})`, async ({
      page,
    }) => {
      expectFaults(page);
      await open(page, [dentist], { settings: { locale: language } });
      await ev(page, "Dentista").click();
      await page.locator(".popover .title-input").fill("Dentista nueva");
      // Still being written as the window fails.
      await breakDrawing(page, "app no-sidebar");
      await page.evaluate(() => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        (window as any).__app.getState().toggleSidebar();
      });
      await expect(page.locator(".stopped")).toContainText(whole);
      // What was typed is saved all the same, as when a field is left.
      await expect.poll(async () => (await stored(page))[0]?.[0]).toBe("Dentista nueva");
      await page.getByRole("button", { name: reload }).click();
      await expect(page.locator(".grid-head")).toBeVisible();
      await expect(page.locator(".stopped")).toHaveCount(0);
    });

  test("I-50 · a file of the app that cannot be read says so, and it opens once it can", async ({
    page,
  }) => {
    expectFaults(page);
    let refuse = true;
    await page.route(/\/assets\/App-[^/]*\.js$/, (r) => (refuse ? r.abort() : r.continue()));
    await page.goto("/?sample");
    await expect(page.locator(".stopped")).toBeVisible();
    refuse = false;
    await page.locator(".stopped").getByRole("button").click();
    await expect(page.locator(".grid-head")).toBeVisible();
    // In the language chosen before.
    await page.evaluate(() =>
      localStorage.setItem("boni-calendar:settings", JSON.stringify({ locale: "en" })),
    );
    refuse = true;
    await page.reload();
    await expect(page.locator(".stopped").getByRole("button", { name: "Reload" })).toBeVisible();
    // Inside another app, that app's page stays as it is.
    await page.goto("/embed.html?sample&shadow=0");
    await expect(page.locator(".stopped")).toBeVisible();
    await page.locator("#host-input").fill("de la otra app");
    refuse = false;
    await page.locator(".stopped").getByRole("button").click();
    await expect(page.locator(".grid-head")).toBeVisible();
    await expect(page.locator("#host-input")).toHaveValue("de la otra app");
  });

  test("I-50 · inside another app only the calendar is made again: that app's page is never loaded anew", async ({
    page,
  }) => {
    expectFaults(page);
    await page.goto("/embed.html?sample&now=2025-09-17T14:29&tz=Europe/Madrid");
    await page.locator(".ev").first().waitFor();
    await page.locator("#host-input").fill("de la otra app");
    await page.locator(".title").click();
    await breakDrawing(page, "app no-sidebar");
    await page.keyboard.press("[");
    await expect(page.locator(".stopped")).toBeVisible();
    await breakDrawing(page, null);
    await page.locator(".stopped").getByRole("button").click();
    await expect(page.locator(".ev").first()).toBeVisible();
    await expect(page.locator("#host-input")).toHaveValue("de la otra app");
  });
});

test.describe("on the phone", () => {
  test.use(PHONE);
  test("I-50 · the days that fail leave the event's sheet to be written, and are drawn again (phone)", async ({
    page,
  }) => {
    expectFaults(page);
    await open(page, [dentist]);
    await viewFails(page, "ev selected", () => ev(page, "Dentista").tap());
    expect((await again(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await breakDrawing(page, null);
    await again(page).tap();
    await expect(ev(page, "Dentista")).toBeVisible();
    await expect(failed(page)).toHaveCount(0);
  });

  test("I-50 · a view that failed says so in English too (phone)", async ({ page }) => {
    expectFaults(page);
    await open(page, [dentist], { settings: { locale: "en" } });
    await breakDrawing(page, "ev selected");
    await ev(page, "Dentista").tap();
    await expect(failed(page)).toContainText("This part failed");
    await breakDrawing(page, null);
    await failed(page).getByRole("button", { name: "Try again" }).tap();
    await expect(ev(page, "Dentista")).toBeVisible();
  });
});
