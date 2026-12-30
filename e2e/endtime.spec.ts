/**
 * The times typed in an event's detail: correcting a wrong end also takes back the day it added, and «24:00» is the
 * same midnight however often it is typed, as the end or as the start.
 */
import { expect, type Page, test } from "@playwright/test";

/** A one-hour event of tomorrow made from the palette, its detail open; the fields its end is read from. */
async function newEvent(page: Page) {
  await page.goto("/?sample&now=2026-12-22T09:00&tz=Europe/Madrid");
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill("Feq 23/12 10-11");
  await expect(page.locator(".palette-item").first()).toContainText("Feq");
  await page.keyboard.press("Enter");
  const times = page.locator(".time-input");
  await expect(times).toHaveCount(2);
  await expect(times.first()).toHaveValue("10:00");
  await expect(times.last()).toHaveValue("11:00");
  return {
    end: times.last(),
    duration: page.locator(".duration"),
    nextDay: page.locator(".date-field.end:not(.same)"),
    typeEnd: async (time: string) => {
      await times.last().fill(time);
      await times.last().press("Enter");
    },
  };
}

test("correcting a wrong end time takes back the day it added", async ({ page }) => {
  const { end, duration, nextDay, typeEnd } = await newEvent(page);
  await expect(duration).toHaveText("1h");
  await typeEnd("9:00");
  await expect(duration).toHaveText("23h");
  await expect(nextDay).toContainText("24 dic");
  await typeEnd("11:00");
  await expect(end).toHaveValue("11:00");
  await expect(duration).toHaveText("1h");
  await expect(nextDay).toHaveCount(0);
});

test("24:00 typed twice as the end is the same midnight", async ({ page }) => {
  const { duration, nextDay, typeEnd } = await newEvent(page);
  await typeEnd("24:00");
  await expect(duration).toHaveText("14h");
  await expect(nextDay).toContainText("24 dic");
  await typeEnd("24:00");
  // The next edit is read after the repeated one, so a day added by it would show here.
  await typeEnd("23:00");
  await expect(duration).toHaveText("13h");
  await typeEnd("24:00");
  await expect(duration).toHaveText("14h");
  await expect(nextDay).toContainText("24 dic");
});

test("24:00 typed twice as the start moves the event one day, not two", async ({ page }) => {
  const { duration } = await newEvent(page);
  const start = page.locator(".time-input").first();
  const day = page.locator(".date-line .date-btn").first();
  for (let i = 0; i < 2; i++) {
    await start.fill("24:00");
    await start.press("Enter");
    await expect(day).toContainText("24 dic");
  }
  await expect(start).toHaveValue("00:00");
  await expect(duration).toHaveText("1h");
});

test("a time past 24:00 or with 60 minutes is not taken: the field and the event stay as they were", async ({
  page,
}) => {
  const { end, duration, typeEnd } = await newEvent(page);
  for (const wrong of ["25:00", "24:01", "11:60"]) {
    await typeEnd(wrong);
    await expect(end).toHaveValue("11:00");
  }
  await expect(duration).toHaveText("1h");
});
