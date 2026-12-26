import { expect, type Page, test } from "@playwright/test";
import { ACCURACY, EXTENSIONS, MODELS, MODELS_LIST, VISIBILITY } from "./agent-scenarios.ts";
import { elsewhere, fault, grown, openApp, recorded } from "./fixtures.ts";

/** Ajustes › Avisos: «Avisarme de lo que quedó sin hacer» (task 331), off until it is turned on. */
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
/** The hour the page's clock is held at. */
const NOW = new Date("2026-12-14T14:20:00+01:00");
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const modal = (page: Page) => page.locator(".modal");
const NAME = "Avisarme de lo que quedó sin hacer";
const onOff = (page: Page, name = NAME) => modal(page).getByRole("checkbox", { name });
const hour = (page: Page, name = "Hora") => modal(page).getByRole("combobox", { name });
const said = (page: Page) => modal(page).locator(".settings-pane").getByRole("status");
const toast = (page: Page) => page.locator(".toast");
const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/left-notice"));

async function openNotices(page: Page, name = "Avisos") {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).getByRole("tab", { name, exact: true }).click();
}

test("A-17 · task 331 · off until it is turned on; then its hour, and when the next one is; kept", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { agent: AGENT });
  await openNotices(page);
  await expect(onOff(page)).not.toBeChecked();
  await expect(hour(page)).toHaveCount(0);
  expect(await puts(page)).toEqual([]);
  await onOff(page).click();
  await expect(onOff(page)).toBeChecked();
  await expect(hour(page)).toHaveValue("09:00");
  // Past already today: tomorrow's.
  await expect(said(page)).toHaveText("Siguiente: 15 dic, 09:00");
  await hour(page).selectOption("20:30");
  await expect(said(page)).toHaveText("Siguiente: Hoy, 20:30");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/left-notice.png" });
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await openNotices(page);
  await expect(onOff(page)).toBeChecked();
  await expect(hour(page)).toHaveValue("20:30");
  await onOff(page).click();
  await expect(hour(page)).toHaveCount(0);
  await expect(onOff(page)).not.toBeChecked();
});

test("task 331 · refused or with no connection, the switch and the hour go back to what the server has, and it says why", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await openNotices(page);
  await onOff(page).click();
  await expect(said(page)).toContainText("Siguiente");
  for (const [f, why] of [
    [{ status: 500 }, "No se pudo cambiar"],
    [{}, /conexión|conectar/i],
    [{ status: 403 }, "No se pudo cambiar"],
  ] as const) {
    const before = (await puts(page)).length;
    await fault(page, { on: "PUT api/data/left-notice", ...f });
    await hour(page).selectOption("20:30");
    await expect.poll(async () => (await puts(page)).length).toBe(before + 1);
    await expect(toast(page)).toContainText(why);
    await expect(hour(page)).toHaveValue("09:00");
    await onOff(page).click();
    await expect.poll(async () => (await puts(page)).length).toBe(before + 2);
    await expect(onOff(page)).toBeChecked();
  }
  // The server had it and its answer was lost: what it has is what is shown.
  await fault(page, { on: "PUT api/data/left-notice", lost: true });
  await hour(page).selectOption("20:30");
  await expect(hour(page)).toHaveValue("20:30");
  await expect(said(page)).toContainText("20:30");
});

test("task 331 · another device changes the hour: turning it off and on here leaves that hour, and what is shown is the server's", async ({
  page,
}) => {
  const zone = "Europe/Madrid";
  const leftNotice = { on: true, at: "09:00", next: NOW.getTime(), zone };
  await openApp(page, "/?still", { agent: AGENT, leftNotice });
  await openNotices(page);
  await expect(hour(page)).toHaveValue("09:00");
  await elsewhere(page, "PUT", "api/data/left-notice", { at: "07:15" });
  await onOff(page).click();
  await expect(hour(page)).toHaveCount(0);
  await onOff(page).click();
  // One between the half hours the list has is in it too.
  await expect(hour(page)).toHaveValue("07:15");
});

test("task 331 · what cannot be read is said and asked again; a server of before says so", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await fault(page, { on: "GET api/data/left-notice" });
  await openNotices(page);
  await expect(onOff(page)).toHaveCount(0);
  await fault(page, null);
  await modal(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(onOff(page)).not.toBeChecked();
  const old = await page.context().newPage();
  await openApp(old, "/?still", { agent: AGENT, leftNotice: null });
  await openNotices(old);
  await expect(modal(old)).toContainText("El servidor es de una versión anterior");
  await expect(onOff(old)).toHaveCount(0);
});

test("task 331 · in English, by the keyboard, with the server in another zone: it says whose hour it is", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  const leftNotice = { on: false, at: "09:00", next: NOW.getTime(), zone: "Asia/Tokyo" };
  await openApp(page, "/?still", { agent: AGENT, language: "en", leftNotice });
  await openNotices(page, "Notifications");
  const name = "Tell me what was left undone";
  await onOff(page, name).focus();
  await page.keyboard.press("Space");
  await expect(onOff(page, name)).toBeChecked();
  await expect(modal(page)).toContainText("It is the time in Asia/Tokyo");
  await page.keyboard.press("Tab");
  await expect(hour(page, "Time")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(hour(page, "Time")).toHaveValue("09:30");
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("task 331 · its row and its hour fit, and what it says is whole", async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await openApp(page, "/?still", { agent: AGENT });
    await page.getByRole("button", { name: "Ajustes" }).first().tap();
    await modal(page).getByRole("tab", { name: "Avisos", exact: true }).tap();
    await onOff(page).tap();
    await expect(said(page)).toHaveText("Siguiente: 15 dic, 09:00");
    for (const el of [onOff(page), hour(page), said(page)])
      await expect(el).toBeInViewport({ ratio: 1 });
    const wide = await modal(page)
      .locator(".settings-pane")
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await grown(modal(page));
    await page.screenshot({ path: "e2e-boni/screenshots/left-notice-phone.png" });
  });

  test("task 331 · the notice's tap opens Inicio, where the day is, with what is left by then", async ({
    page,
  }) => {
    const day = (id: string, title: string) => ({
      ...{ id, type: "t_libro", collection: "Tareas", title, day: "2026-12-10", start: null },
      ...{ time: null, moves: true },
    });
    const left = [day("r1", "Llamar al taller"), day("r2", "Regar las plantas")];
    await openApp(page, "/?still", { today: [], left });
    const list = page.locator(".m-left");
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await page.locator(".m-tab").nth(1).tap();
    await expect(list).toHaveCount(0);
    // Done on another device after the notice came.
    await elsewhere(page, "POST", "api/data/today", {
      ...{ id: "r1", day: "2026-12-10", time: null, to: "done" },
    });
    await page.evaluate(() =>
      (window as unknown as { __emit(e: unknown): void }).__emit({
        ...{ type: "navigate", screen: "today" },
      }),
    );
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("Regar las plantas");
  });
});
