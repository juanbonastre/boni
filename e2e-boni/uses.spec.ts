import { expect, type Page, test } from "@playwright/test";
import { emit, fault, openApp, recorded } from "./fixtures.ts";

/** What the app counts of its own use (D-199): each part by its name, sent to his server now and then, nothing else. */
const START = Date.parse("2027-01-10T10:00:00+01:00");
const TODAY = "2027-01-10";
const sent = async (page: Page) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith("POST api/data/uses "))
    .map((r) => JSON.parse(r.slice("POST api/data/uses ".length)) as unknown);
/** A tick of the shell some minutes after it opened: the first ones are not for this. */
const tickAt = async (page: Page, minutes: number) => {
  await page.clock.setFixedTime(START + minutes * 60_000);
  await emit(page, { type: "tick", minute: minutes });
};
const kept = (page: Page) => page.evaluate(() => localStorage.getItem("boni:uses"));
const allPages = (page: Page) =>
  page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.clock.setFixedTime(START);
});

test("D-199 · what is opened is counted by its name alone and sent once, with no title nor search in it", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await allPages(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("turquesino");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await tickAt(page, 0.5);
  expect(await sent(page)).toEqual([]);
  await tickAt(page, 2);
  await expect.poll(() => sent(page)).toHaveLength(1);
  const [first] = (await sent(page)) as [{ days: Record<string, Record<string, number>> }];
  expect(Object.keys(first)).toEqual(["days"]);
  expect(Object.keys(first.days)).toEqual([TODAY]);
  expect(first.days[TODAY]).toMatchObject({
    "app.desktop": 1,
    "screen.all_pages": 1,
    "over.search": 2,
  });
  await expect.poll(() => kept(page)).toBeNull();
  // Nothing used since: nothing to send.
  await tickAt(page, 9);
  await page.keyboard.press("Control+,");
  await tickAt(page, 15);
  await expect.poll(() => sent(page)).toHaveLength(2);
  expect((await sent(page))[1]).toEqual({ days: { [TODAY]: { "over.settings": 1 } } });
});

test("D-199 · with no network what was counted waits, and a screen opened then is counted as such", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect.poll(() => kept(page)).toContain("screen.page");
  await fault(page, { on: "POST api/data/uses" });
  await tickAt(page, 2);
  await expect.poll(() => sent(page)).toHaveLength(1);
  expect(await kept(page)).toContain("app.desktop");
  await fault(page, null);
  await tickAt(page, 8);
  await expect.poll(() => sent(page)).toHaveLength(2);
  expect((await sent(page))[1]).toEqual((await sent(page))[0]);
  await expect.poll(() => kept(page)).toBeNull();
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await emit(page, { type: "refresh" });
  await expect(page.locator(".topbar")).toContainText(/Sin conexión/);
  await allPages(page);
  // Once it is sure: an app that is only connecting is not without the server.
  await expect.poll(() => kept(page), { timeout: 15_000 }).toContain("offline.read");
});

test("D-199 · a server from before it is asked once, and nobody notices", async ({ page }) => {
  await openApp(page, "/?still", { uses: null });
  await tickAt(page, 2);
  await expect.poll(() => sent(page)).toHaveLength(1);
  await expect.poll(async () => (await recorded(page)).answered).toContain("POST api/data/uses");
  await allPages(page);
  await tickAt(page, 9);
  await tickAt(page, 16);
  expect(await sent(page)).toHaveLength(1);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("D-199 · a widget on the computer counts that it is there and that Boni was opened from it", async ({
  page,
}) => {
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  await page.locator(".widget-card").waitFor();
  await page.locator(".widget-card").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Abrir/ }).click();
  const days = JSON.parse((await kept(page)) ?? "null") as { days: unknown };
  expect(days.days).toEqual({ [TODAY]: { "widget.desktop": 1, "widget.open": 1 } });
});
