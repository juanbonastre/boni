/**
 * Dates typed in quick create (Ctrl+K): one that does not exist stays in the title, English reads month/day, and the
 * preview says the year when it is not this one.
 */
import { expect, type Page, test } from "@playwright/test";

/** Opens the calendar on Tuesday 22 December 2026, in `locale`, and types `line` in the palette. */
async function type(page: Page, locale: "es" | "en", line: string) {
  await page.addInitScript(
    (locale) => localStorage.setItem("boni-calendar:settings", JSON.stringify({ locale })),
    locale,
  );
  await page.goto("/?now=2026-12-22T09:00&tz=Europe/Madrid");
  await page.waitForSelector(".grid-head");
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill(line);
}

/** The preview's chips: the time, the day. */
const chips = (page: Page) => page.locator(".palette-preview .chip");

/** The created events with this title: [title, start in UTC]. */
const created = (page: Page, title: string) =>
  page.evaluate((title) => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const { events } = (window as any).__app.getState().data;
    return events
      .filter((e: { title: string }) => e.title === title)
      .map((e: { when: { start: number } }) => new Date(e.when.start).toISOString());
  }, title);

test("a date that does not exist stays in the title and the event is today", async ({ page }) => {
  await type(page, "es", "cita 12/25 18:00");
  await expect(chips(page)).toHaveText(["18:00–19:00", /^mar, 22 dic$/]);
  await expect(page.locator(".palette-item").first()).toContainText("cita 12/25");
  await expect(page.locator(".palette-item", { hasText: "Ir al " })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("cita 12/25");
  expect(await created(page, "cita 12/25")).toEqual(["2026-12-22T17:00:00.000Z"]);
});

test("English reads month/day", async ({ page }) => {
  await type(page, "en", "dentist 12/31 10am");
  await expect(chips(page).nth(1)).toHaveText(/^Thu, Dec 31$/);
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("dentist");
  expect(await created(page, "dentist")).toEqual(["2026-12-31T09:00:00.000Z"]);
});

test("the preview says the year when the date is next year's", async ({ page }) => {
  await type(page, "es", "cita 3/11 18:00");
  await expect(chips(page).nth(1)).toHaveText(/^mié, 3 nov 2027$/);
  await expect(page.locator(".palette-item").nth(1)).toContainText("3 nov 2027");
});

test("Esc and a reload leave nothing made of the line typed; Tab goes to what Enter would make, and Ctrl+Z takes it back", async ({
  page,
}) => {
  const line = "cita 31/02 18:00";
  await type(page, "es", line);
  const palette = page.locator(".palette");
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  expect(await created(page, "cita 31/02")).toEqual([]);
  // The keyboard is the calendar's again, and the line starts empty.
  await page.keyboard.press("n");
  await expect(page.locator(".palette-input")).toHaveValue("");
  await page.locator(".palette-input").fill(line);
  await page.reload();
  await page.waitForSelector(".grid-head");
  await expect(palette).toHaveCount(0);
  expect(await created(page, "cita 31/02")).toEqual([]);

  await page.keyboard.press("n");
  await page.locator(".palette-input").fill(line);
  await page.keyboard.press("Tab");
  await expect(page.locator(".palette-item").first()).toBeFocused();
  // Esc closes it from there too.
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill(line);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("cita 31/02");
  expect(await created(page, "cita 31/02")).toHaveLength(1);
  // Changed since: the first Ctrl+Z takes back the change, the second the event, whole.
  await page.locator(".popover .title-input").fill("cita cambiada");
  await page.locator(".popover .title-input").press("Enter");
  await expect.poll(() => created(page, "cita cambiada")).toHaveLength(1);
  await page.keyboard.press("Control+z");
  await expect.poll(() => created(page, "cita 31/02")).toHaveLength(1);
  await page.keyboard.press("Control+z");
  await expect.poll(() => created(page, "cita 31/02")).toEqual([]);
  await expect(page.locator(".ev", { hasText: "cita" })).toHaveCount(0);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("a date that does not exist stays in the title, the year is said, and a tap makes the event", async ({
    page,
  }) => {
    await type(page, "en", "dentist 2/30 10am");
    await expect(chips(page)).toHaveText(["10:00–11:00", /^Tue, Dec 22$/]);
    const input = page.locator(".palette-input");
    await input.fill("dentist 3/11 10am");
    await expect(chips(page).nth(1)).toHaveText(/^Thu, Mar 11, 2027$/);
    const items = page.locator(".palette-item");
    await expect(items.first()).toHaveText("Create event: dentist");
    await expect(items.nth(1)).toHaveText(/^Go to .*2027$/);
    const box = await page.locator(".palette").boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 412).toBe(true);
    await input.fill("dentist 2/30 10am");
    await items.first().tap();
    await expect(page.locator(".popover .title-input")).toHaveValue("dentist 2/30");
    expect(await created(page, "dentist 2/30")).toEqual(["2026-12-22T09:00:00.000Z"]);
  });
});
