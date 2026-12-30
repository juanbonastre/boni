/**
 * Boni Calendar with nobody signed in (A-64, task 360): the way in and nothing else, in the build of the tests as in a
 * published one, which has not even the invented calendar (`published.test.ts`). Signing in and out for real, over
 * the server, is in `server.spec.ts`.
 */
import { expect, type Page, test } from "@playwright/test";
import { NOW, PHONE } from "./calendar-page.ts";

/** Every piece of the calendar, wherever it is drawn. */
const calendar = (page: Page) =>
  page.locator(".ev, .bar, .mchip, .wl-ev, .cal-row, .sidebar, .topbar, .grid-head, .fab, .modal");
const open = async (page: Page, settings: object = {}) => {
  await page.addInitScript((s) => {
    localStorage.setItem("boni-calendar:settings", JSON.stringify(s));
    // Whatever is drawn on the way, for an instant too.
    new MutationObserver(() => {
      if (document.querySelector(".ev, .bar, .mchip, .wl-ev, .cal-row"))
        document.documentElement.dataset.flashed = "yes";
    }).observe(document, { childList: true, subtree: true });
  }, settings);
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(page.locator(".sign-in .server-form")).toBeVisible();
};

test("A-64 · with nobody in there is only the way in, and no key opens anything else", async ({
  page,
}) => {
  // A calendar this device had of its own waits, unseen.
  await open(page, {
    externals: [
      { id: "ext-a1b2c3d4", name: "Festivos", url: "https://example.com/a.ics", color: "#3b82f6" },
    ],
  });
  for (const key of ["Control+k", "Control+,", "n", "?", "m", "Control+z", "Delete"])
    await page.keyboard.press(key);
  await expect(calendar(page)).toHaveCount(0);
  await expect(page.locator(".app")).not.toContainText("Festivos");
  await expect(page.locator("html")).not.toHaveAttribute("data-flashed");
  await page.screenshot({ path: "e2e/screenshots/signed-out.png" });
  // By keyboard, from the address to the button, and a wrong server is said there.
  const form = page.locator(".sign-in .server-form");
  await page.route("**/api/login", (r) => r.abort("connectionrefused"));
  await form.locator("input").nth(0).fill("192.0.2.7:8787");
  await page.keyboard.press("Tab");
  await page.keyboard.type("elena");
  await page.keyboard.press("Tab");
  await page.keyboard.type("ejemplo");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: "Conectar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(form.getByRole("alert")).toContainText("192.0.2.7:8787 no responde");
  await page.keyboard.press("Escape");
  await expect(form.locator("input").nth(1)).toHaveValue("elena");
  await expect(calendar(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("A-64 · the way in fits, and its language can be changed there", async ({ page }) => {
    await open(page);
    await page.locator(".sign-in").getByText("English").tap();
    await expect(page.locator(".sign-in")).toContainText("Log in to your account");
    await expect(page.locator(".sign-in").getByRole("button", { name: "Connect" })).toBeVisible();
    const over = await page
      .locator(".app")
      .evaluate((el) =>
        Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
      );
    expect(over).toBe(0);
    await page.screenshot({ path: "e2e/screenshots/signed-out-390-en.png" });
    await expect(calendar(page)).toHaveCount(0);
    // In little height, as with the keyboard up, it scrolls.
    await page.setViewportSize({ width: 390, height: 320 });
    const connect = page.locator(".sign-in").getByRole("button", { name: "Connect" });
    await connect.scrollIntoViewIfNeeded();
    await expect(connect).toBeInViewport({ ratio: 1 });
  });
});
