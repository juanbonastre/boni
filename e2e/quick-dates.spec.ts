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
  await page.goto("/?sample&now=2026-12-22T09:00&tz=Europe/Madrid");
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
  await expect(chips(page)).toHaveText(["18:00–19:00", "Mar 22 dic"]);
  await expect(page.locator(".palette-item").first()).toContainText("cita 12/25");
  await expect(page.locator(".palette-item", { hasText: "Ir al " })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("cita 12/25");
  expect(await created(page, "cita 12/25")).toEqual(["2026-12-22T17:00:00.000Z"]);
});

test("English reads month/day", async ({ page }) => {
  await type(page, "en", "dentist 12/31 10am");
  await expect(chips(page).nth(1)).toHaveText("Thu 31 Dec");
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("dentist");
  expect(await created(page, "dentist")).toEqual(["2026-12-31T09:00:00.000Z"]);
});

test("the preview says the year when the date is next year's", async ({ page }) => {
  await type(page, "es", "cita 3/11 18:00");
  await expect(chips(page).nth(1)).toHaveText("Mié 3 nov 2027");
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

/** The created all-day events with this title: [first day, last day]. */
const lasting = (page: Page, title: string) =>
  page.evaluate((title) => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const { events } = (window as any).__app.getState().data;
    const iso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
    return events
      .filter((e: { title: string }) => e.title === title)
      .map((e: { when: { startDay: number; endDay: number } }) =>
        [e.when.startDay, e.when.endDay].map(iso),
      );
  }, title);

test("D-162 · «del 28/12 al 3/1» is one event of all those days, «media hora» how long it lasts, and what may be two things stays in the title", async ({
  page,
}) => {
  await type(page, "es", "viaje del 28/12 al 3/1");
  await expect(chips(page)).toHaveText(["Todo el día", "Lun 28 dic – Dom 3 ene 2027"]);
  const input = page.locator(".palette-input");
  await input.fill("clase de lunes a viernes a las 9");
  await expect(chips(page)).toHaveText(["09:00–10:00", "Mar 22 dic"]);
  await expect(page.locator(".palette-item").first()).toContainText("clase de lunes a viernes");
  await input.fill("correr mañana a las 9 media hora");
  await expect(chips(page)).toHaveText(["09:00–09:30", "Mié 23 dic"]);
  await input.fill("viaje del 28/12 al 3/1");
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("viaje");
  expect(await lasting(page, "viaje")).toEqual([["2026-12-28", "2027-01-03"]]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(() => lasting(page, "viaje")).toEqual([]);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("D-162 · several days fit in the preview, and a tap makes them", async ({ page }) => {
    await type(page, "en", "trip from dec 28 to jan 3");
    await expect(chips(page)).toHaveText(["All day", "Mon 28 Dec – Sun 3 Jan 2027"]);
    const chip = await chips(page).nth(1).boundingBox();
    expect(chip && chip.x >= 0 && chip.x + chip.width <= 412).toBe(true);
    await page.locator(".palette-item").first().tap();
    await expect(page.locator(".popover .title-input")).toHaveValue("trip");
    expect(await lasting(page, "trip")).toEqual([["2026-12-28", "2027-01-03"]]);
  });

  test("a date that does not exist stays in the title, the year is said, and a tap makes the event", async ({
    page,
  }) => {
    await type(page, "en", "dentist 2/30 10am");
    await expect(chips(page)).toHaveText(["10:00–11:00", "Tue 22 Dec"]);
    const input = page.locator(".palette-input");
    await input.fill("dentist 3/11 10am");
    await expect(chips(page).nth(1)).toHaveText("Thu 11 Mar 2027");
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
