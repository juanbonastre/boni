/**
 * Boni Calendar in the hand (task 273): the phone's Back closes what is open before leaving the app, the drawer and
 * the search are for fingers, and the detail is seen while it is written, also with the phone on its side.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Ev, open, PHONE } from "./calendar-page.ts";
import { withPhoneVault } from "./phone-vault.ts";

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
  await withPhoneVault(page);
}
/**
 * What the app asks when Back is pressed (MainActivity.kt); false sends it to the background. The page sets it last, a
 * little after its grid is there.
 */
const back = async (page: Page) => {
  await page.waitForFunction(() => "__boniBack" in window);
  return page.evaluate(() => (window as unknown as { __boniBack: () => boolean }).__boniBack());
};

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

test("on its side the week keeps its seven columns, with controls for a finger", async ({
  page,
}) => {
  await open(page, [late]);
  await page.setViewportSize({ width: 800, height: 360 });
  await page.locator(".app:not(.compact)").waitFor();
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    s.setView("week");
    if (s.sidebarOpen) s.toggleSidebar();
  });
  await expect(page.locator(".day-head:visible")).not.toHaveCount(0);
  await expect(page.locator(".week-list")).toHaveCount(0);
  expect(await small(page.locator(".topbar button:visible"), 48)).toEqual([]);

  await page.locator(".topbar .pill").first().tap();
  const items = page.locator(".view-menu .menu-item");
  await expect(items.first()).toBeVisible();
  expect(await small(items, 48)).toEqual([]);
  await page.keyboard.press("Escape");

  // The sidebar scrolls whole: its calendars are reached under the month.
  await page.locator(".topbar .icon-btn").first().tap();
  const side = page.locator(".sidebar");
  await expect(side).toBeVisible();
  expect(await small(side.locator("button:not(.mini-day):visible"), 48)).toEqual([]);
  await side.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await expect(side.getByRole("button", { name: "Ajustes", exact: true })).toBeInViewport();
  await expect(side.locator(".cal-main").last()).toBeInViewport();
  await side.getByRole("button", { name: "Ajustes", exact: true }).tap();
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await expect(settings).toBeVisible();
  expect(await small(settings.locator(".segmented label:visible"), 47)).toEqual([]);
  await settings.getByRole("button", { name: "Cerrar" }).tap();

  // The detail, whole in the window.
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    const id = s.data.events.find((e: { title: string }) => e.title === "Cena").id;
    s.showEvent(id, Math.floor(Date.parse("2025-09-17T00:00Z") / 86_400_000));
  });
  const detail = page.locator(".popover:not(.is-hidden)");
  await expect(detail).toBeVisible();
  expect(await small(detail.locator(".detail-head button, .date-btn, .time-input"), 48)).toEqual(
    [],
  );
  const box = await detail.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 800 && box.y >= 0).toBe(true);
});

test("on its side an event moves to another calendar from its menu, whose list opens inside", async ({
  page,
}) => {
  await open(page, [late]);
  await page.setViewportSize({ width: 800, height: 360 });
  await page.locator(".app:not(.compact)").waitFor();
  // At the right of the screen, where the list has no room beside the menu.
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    const id = s.data.events.find((e: { title: string }) => e.title === "Cena").id;
    s.set({ ctxMenu: { x: 700, y: 200, target: { kind: "event", id } } });
  });
  const menu = page.locator(".ctx");
  await menu.getByRole("menuitem", { name: /Mover a calendario/ }).tap();
  const other = menu.locator(".ctx-sub").getByRole("menuitemradio").last();
  await other.scrollIntoViewIfNeeded();
  await expect(other).toBeInViewport({ ratio: 0.9 });
  const sizes = await menu.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { aside: e.scrollWidth - e.clientWidth, top: r.top, bottom: r.bottom };
  });
  expect(sizes.aside).toBe(0);
  expect(sizes.top).toBeGreaterThanOrEqual(0);
  expect(sizes.bottom).toBeLessThanOrEqual(360);
  await other.tap();
  await expect(menu).toHaveCount(0);
});

test("on its side the month shows its events, in the weeks that fit, and upright all of them", async ({
  page,
}) => {
  const end: Ev = { title: "Cierre", day: "2025-09-30", from: "10:00", to: "11:00" };
  const lunch: Ev = { ...late, title: "Comida", from: "14:00", to: "15:00" };
  await open(page, [{ ...late, title: "Clase", from: "09:00", to: "10:00" }, lunch, late, end]);
  await page.setViewportSize({ width: 800, height: 360 });
  await page.locator(".app:not(.compact)").waitFor();
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    if (s.sidebarOpen) s.toggleSidebar();
    s.setView("month");
  });
  const title = page.locator(".topbar");
  const chip = (name: string) => page.locator(".mchip", { hasText: name });
  for (const name of ["Clase", "Comida", "Cena"])
    await expect(chip(name)).toBeInViewport({ ratio: 1 });
  await expect(chip("Cierre")).not.toBeInViewport();

  // The last day of the month is seen without leaving the month.
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().goTo(Date.parse("2025-09-30T00:00Z") / 86_400_000, false);
  });
  await expect(chip("Cierre")).toBeInViewport({ ratio: 1 });
  await expect(title).toContainText("Septiembre");
  await title.getByRole("button", { name: "Siguiente" }).tap();
  await expect(title).toContainText("Octubre");
  await title.getByRole("button", { name: "Anterior" }).tap();
  await expect(title).toContainText("Septiembre");

  await page.setViewportSize(PHONE.viewport);
  await expect(page.locator(".app.compact")).toBeVisible();
  await expect(chip("Cena")).toBeInViewport({ ratio: 1 });
  await expect(chip("Cierre")).toBeInViewport({ ratio: 1 });
  await expect(title).toContainText(/Sept/);
});

test("in the month, turning the phone on its side keeps the open event and its week", async ({
  page,
}) => {
  await open(page, [{ title: "Cierre", day: "2025-09-30", from: "10:00", to: "11:00" }]);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().setView("month");
  });
  const chip = page.locator(".mchip", { hasText: "Cierre" });
  await chip.tap();
  const detail = page.locator(".popover:not(.is-hidden)");
  await expect(detail).toBeVisible();
  await page.setViewportSize({ width: 800, height: 360 });
  await page.locator(".app:not(.compact)").waitFor();
  await expect(chip).toBeInViewport();
  await expect(detail).toBeVisible();
  // The weeks that do not fit are a swipe away.
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().goTo(Date.parse("2025-09-01T00:00Z") / 86_400_000, false);
  });
  await expect(chip).not.toBeInViewport();
  const s = await page.context().newCDPSession(page);
  const touch = (type: string, y?: number) =>
    s.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: y === undefined ? [] : [{ x: 400, y }],
    });
  await touch("touchStart", 340);
  for (let y = 320; y >= 100; y -= 20) await touch("touchMove", y);
  await touch("touchEnd");
  await expect(chip).toBeInViewport();
});

test("an external calendar's fields take the whole line under their names", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().set({ settingsOpen: true, settingsFocus: "external" });
  });
  const form = page.locator(".ext-form");
  await expect(form).toBeVisible();
  const lines = await form.locator(".setting").evaluateAll((els) =>
    els
      .map((e) => [e, e.querySelector("input")] as const)
      .filter(([, field]) => field)
      .map(([line, field]) => {
        const a = line.getBoundingClientRect();
        const b = (field as HTMLElement).getBoundingClientRect();
        return [Math.round(b.left - a.left), Math.round(a.right - b.right)];
      }),
  );
  expect(lines).toEqual([
    [0, 0],
    [0, 0],
  ]);
});
