/**
 * Boni Calendar in the hand (task 273): the phone's Back closes what is open before leaving the app, the drawer and
 * the search are for fingers, and the detail is seen while it is written, also with the phone on its side.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Ev, open, PHONE } from "./calendar-page.ts";

test.use(PHONE);

const late: Ev = { title: "Cena", day: "2025-09-17", from: "21:00", to: "22:00" };

/** The page as the Android app loads it, with nothing to answer. */
async function inAndroid(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.boniAndroid = {
      call: (id: string) => setTimeout(() => (w.__boniReply as (id: string) => void)(id)),
      take: () => JSON.stringify({ ok: true, value: null }),
    };
  });
}
/** What the app asks when Back is pressed (MainActivity.kt); false sends it to the background. */
const back = (page: Page) =>
  page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());

test("Back closes the menu, the drawer, a dialog and the detail, and only then leaves", async ({
  page,
}) => {
  await inAndroid(page);
  await open(page, [late]);
  expect(await back(page)).toBe(false);

  await page.locator(".topbar .pill").first().tap();
  await expect(page.locator(".view-menu")).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.locator(".view-menu")).toHaveCount(0);

  await page.locator(".topbar .icon-btn").first().tap();
  await expect(page.locator(".sidebar")).toBeVisible();
  // One of the drawer's own dialogs goes first, and the drawer stays.
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes", exact: true }).tap();
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toHaveCount(0);
  await expect(page.locator(".sidebar")).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.locator(".sidebar")).toHaveCount(0);

  await page.locator(".fab").tap();
  await expect(page.locator(".popover")).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.locator(".popover")).toHaveCount(0);
  expect(await back(page)).toBe(false);
});

/** The controls lower or narrower than a finger needs, by their markup. */
const small = (controls: Locator, high: number, wide = 36) =>
  controls.evaluateAll(
    (els, [high, wide]) =>
      els
        .map((e) => ({ r: e.getBoundingClientRect(), html: e.outerHTML.slice(0, 90) }))
        .filter(({ r }) => r.height < high - 0.5 || r.width < wide - 0.5)
        .map(({ r, html }) => `${Math.round(r.width)}x${Math.round(r.height)} ${html}`),
    [high, wide] as const,
  );

test("the drawer and the search are for fingers", async ({ page }) => {
  await open(page, [late]);
  await page.locator(".topbar .icon-btn").first().tap();
  const drawer = page.locator(".sidebar");
  await expect(drawer).toBeVisible();
  expect(await small(drawer.locator("button:not(.mini-day):visible"), 48)).toEqual([]);
  expect(await small(drawer.locator(".mini-day"), 40)).toEqual([]);
  // The calendars keep room under the month on a small phone.
  await page.setViewportSize({ width: 360, height: 640 });
  expect((await drawer.locator(".sidebar-scroll").boundingBox())?.height).toBeGreaterThan(140);

  await drawer.getByRole("button", { name: "Buscar" }).tap();
  const items = page.locator(".palette-item");
  await expect(items.first()).toBeVisible();
  expect(await small(items, 48)).toEqual([]);
  // No keys to press on a phone.
  await expect(page.locator(".palette kbd:visible")).toHaveCount(0);
});

test("a calendar's colours are for fingers", async ({ page }) => {
  await open(page);
  await page.locator(".topbar .icon-btn").first().tap();
  await page.locator(".sidebar .gear").first().tap();
  const colours = page.locator(".modal .swatches .swatch");
  await expect(colours.first()).toBeVisible();
  expect(await small(colours, 36)).toEqual([]);
});

test("the zone over the hours is read whole, also a long one", async ({ page }) => {
  for (const tz of ["Europe/Madrid", "Asia/Kolkata"]) {
    await open(page, []);
    await page.evaluate((tz) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const s = (window as any).__app.getState();
      s.set({ settings: { ...s.settings, tz } });
    }, tz);
    const label = page.locator(".tz-label");
    await expect(label).toHaveText(tz === "Asia/Kolkata" ? "GMT+5:30" : "GMT+2");
    expect((await label.boundingBox())?.x).toBeGreaterThanOrEqual(0);
  }
});

test("on its side with the keyboard up, the title being written is seen", async ({ page }) => {
  await open(page, []);
  await page.setViewportSize({ width: 800, height: 390 });
  await page.locator(".app:not(.compact)").waitFor();
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    const at = Date.parse("2025-09-17T23:00:00+02:00");
    const when = { kind: "timed", start: at, end: at + 3_600_000, tz: "Europe/Madrid" };
    const id = s.addEvent({ title: "", when, calendarId: "health" });
    s.showEvent(id, Math.floor(Date.parse("2025-09-17T00:00Z") / 86_400_000));
  });
  const title = page.locator(".popover .title-input");
  await title.tap();
  await page.setViewportSize({ width: 800, height: 170 });
  await title.pressSequentially("Paseo");
  await expect(title).toHaveValue("Paseo");
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".popover")).toHaveCSS("opacity", "1");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(title).toHaveValue("Paseo");
});
