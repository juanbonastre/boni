import { expect, type Page, test } from "@playwright/test";
import { elsewhere, fault, grown, openApp, recorded } from "./fixtures.ts";

/** Ajustes › Cuenta › «Dispositivos» (D-137): who is in the account, and closing a lost phone's session. */
const NOW = new Date("2026-12-14T14:20:00+01:00");
const HOUR = 3_600_000;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const devices = [
  {
    id: "d-phone",
    name: "movil de ejemplo",
    lastSeen: NOW.getTime() - HOUR,
    sessions: 2,
    apps: ["boni" as const, "calendar" as const],
  },
  {
    id: "d-key",
    name: "asistente de ejemplo",
    lastSeen: NOW.getTime() - HOUR * 2,
    assistant: true,
  },
  { id: "d-old", name: "navegador", lastSeen: NOW.getTime() - HOUR * 24 * 40 },
];
/** The other app of a computer, which gives it a name of its own. */
const calendar = {
  id: "d-calendar",
  name: "Escritorio",
  lastSeen: NOW.getTime() - HOUR * 3,
  apps: ["calendar" as const],
};
const modal = (page: Page) => page.locator(".modal");
const list = (page: Page, name = "Dispositivos") => modal(page).getByRole("region", { name });
const row = (page: Page, name: string) =>
  modal(page).locator(".devices").getByRole("listitem").filter({ hasText: name });
const button = (page: Page, name: string) => row(page, name).getByRole("button");
/** Where the next row is, and the room of this one's words: neither changes as its button asks, or a press is lost. */
const places = (page: Page) =>
  modal(page)
    .locator(".devices li, .devices .setting-label")
    .evaluateAll((all) =>
      all.map((el) => [(el as HTMLElement).offsetTop, (el as HTMLElement).offsetWidth]),
    );
const toast = (page: Page) => page.locator(".toast");
const closings = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("DELETE api/data/devices/"));

async function openAccount(page: Page) {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).locator(".devices").waitFor();
}

test("D-137, DT-58 · every device with a session is listed, this one apart; a lost phone's is closed with two presses", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { devices: [...devices, calendar] });
  await openAccount(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(5);
  await expect(row(page, "portatil")).toContainText("Boni · Este dispositivo");
  // What tells the server which app a session of before is of (task 395): Boni asks for it as it opens, in a browser too.
  expect((await recorded(page)).requests).toContain("GET api/v1/home");
  await expect(button(page, "portatil")).toHaveCount(0);
  await expect(row(page, "movil de ejemplo")).toContainText(
    "Boni y Boni Calendar · 2 sesiones · Último uso: Hoy, 13:20",
  );
  await expect(row(page, "Escritorio")).toContainText("Boni Calendar · Último uso: Hoy, 11:20");
  await expect(row(page, "asistente de ejemplo")).toContainText(
    "Asistente · Último uso: Hoy, 12:20",
  );
  await expect(row(page, "navegador")).toContainText("Último uso: 4 nov, 14:20");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/devices.png" });
  const close = button(page, "movil de ejemplo");
  await expect(close).toHaveAccessibleName("Cerrar sesión: movil de ejemplo");
  const before = await places(page);
  await close.click();
  await expect(close).toHaveText("¿Cerrarla? Pulsa otra vez");
  expect(await places(page)).toEqual(before);
  // Left without the second press, nothing is closed.
  await page.keyboard.press("Tab");
  await expect(close).toHaveText("Cerrar sesión");
  expect(await closings(page)).toEqual([]);
  await close.click();
  await close.click();
  await expect(row(page, "movil de ejemplo")).toHaveCount(0);
  await expect(toast(page)).toContainText("Sesión cerrada en movil de ejemplo");
  expect(await closings(page)).toEqual(["DELETE api/data/devices/d-phone"]);
  await expect(list(page).getByRole("listitem")).toHaveCount(4);
  // The row that had the focus is gone: it goes to the list, and Esc still closes the window.
  await expect(list(page).getByRole("heading")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
});

test("D-137 · refused or with no connection the device stays in the list, and it says why; an answer that was lost is asked for", async ({
  page,
}) => {
  await openApp(page, "/?still", { devices });
  await openAccount(page);
  const close = button(page, "movil de ejemplo");
  for (const [f, why] of [
    [{ status: 500 }, "No se pudo cerrar la sesión"],
    [{}, /conexión|conectar/i],
  ] as const) {
    const before = (await closings(page)).length;
    await fault(page, { on: "DELETE api/data/devices/d-phone", ...f });
    await close.click();
    await close.click();
    await expect.poll(async () => (await closings(page)).length).toBe(before + 1);
    await expect(toast(page)).toContainText(why);
    await expect(close).toHaveText("Cerrar sesión");
  }
  await fault(page, { on: "DELETE api/data/devices/d-phone", lost: true });
  await close.click();
  await close.click();
  await expect(row(page, "movil de ejemplo")).toHaveCount(0);
});

test("D-137 · closed meanwhile from another device, it goes from the list with no error", async ({
  page,
}) => {
  await openApp(page, "/?still", { devices });
  await openAccount(page);
  await elsewhere(page, "DELETE", "api/data/devices/d-phone");
  await elsewhere(page, "DELETE", "api/data/devices/d-old");
  const close = button(page, "movil de ejemplo");
  await close.click();
  await close.click();
  await expect(toast(page)).toContainText("Sesión cerrada en movil de ejemplo");
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
});

test("D-137 · another session with this device's name is a row of its own, closed without leaving this one", async ({
  page,
}) => {
  const same = { id: "d-this", name: "portatil", lastSeen: NOW.getTime() };
  await openApp(page, "/?still", { devices: [same] });
  await openAccount(page);
  const items = list(page).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("Este dispositivo");
  const close = items.last().getByRole("button");
  await close.click();
  await close.click();
  await expect(items).toHaveCount(1);
  await expect(modal(page)).toContainText("Conectado como ejemplo · portatil");
});

test("D-137 · an answer that comes late does not bring back a device closed since, and says it with Ajustes closed", async ({
  page,
}) => {
  await openApp(page, "/?still", { devices });
  await openAccount(page);
  // The first one's answer is held on its way back; the second's comes before it.
  await page.evaluate(() => {
    type Shell = { request(m: string, p: string, b?: unknown): Promise<unknown> };
    const w = window as unknown as { boniDesktop: Shell; __let: () => void };
    const real = w.boniDesktop.request;
    const go = new Promise<void>((r) => {
      w.__let = r;
    });
    w.boniDesktop.request = async (m, p, b) => {
      const answer = await real(m, p, b);
      if (p.endsWith("/d-phone")) await go;
      return answer;
    };
  });
  for (const name of ["movil de ejemplo", "navegador"]) {
    await button(page, name).click();
    await button(page, name).click();
  }
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __let: () => void }).__let());
  await expect(toast(page)).toContainText("Sesión cerrada en movil de ejemplo");
  await openAccount(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
});

test("D-137 · a list that cannot be read says so and is asked again; a server of before or a shared device shows none", async ({
  page,
}) => {
  await openApp(page, "/?still", { devices });
  await fault(page, { on: "GET api/data/devices" });
  await openAccount(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(0);
  await fault(page, null);
  await list(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(4);
  for (const opts of [{ devices: null }, { devices, sharedDevice: true }]) {
    const other = await page.context().newPage();
    await openApp(other, "/?still", opts);
    await other.locator(".topbar").waitFor();
    await other.keyboard.press("Control+,");
    await expect(modal(other)).toContainText("Conectado como ejemplo");
    await expect(modal(other).locator(".devices")).toHaveCount(0);
    await other.close();
  }
});

test("D-137 · in English, by the keyboard alone", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { devices, language: "en" });
  await openAccount(page);
  await expect(row(page, "portatil")).toContainText("This device");
  await expect(row(page, "movil de ejemplo")).toContainText(
    "Boni and Boni Calendar · 2 sessions · Last used: Today, 13:20",
  );
  await modal(page).getByRole("button", { name: "Log out", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "movil de ejemplo")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "movil de ejemplo")).toHaveText("End it? Press again");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Logged out on movil de ejemplo");
  await expect(list(page, "Devices").getByRole("listitem")).toHaveCount(3);
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("D-137 · each device and its button fit, also with a name as long as it may be", async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    const long = { id: "d-long", name: "m".repeat(80), lastSeen: NOW.getTime() - HOUR };
    await openApp(page, "/?still", { devices: [...devices, long] });
    await page.getByRole("button", { name: "Ajustes" }).first().tap();
    const pane = modal(page).locator(".settings-pane");
    await expect(list(page).getByRole("listitem")).toHaveCount(5);
    expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await grown(modal(page));
    await page.screenshot({ path: "e2e-boni/screenshots/devices-phone.png" });
    const close = button(page, "movil de ejemplo");
    // A finger's size.
    expect((await close.boundingBox())?.height).toBeGreaterThanOrEqual(40);
    // The question's room takes width only.
    expect((await modal(page).locator(".devices .room").first().boundingBox())?.height).toBe(0);
    const before = await places(page);
    await close.tap();
    await expect(close).toHaveText("¿Cerrarla? Pulsa otra vez");
    expect(await places(page)).toEqual(before);
    expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await close.tap();
    await expect(row(page, "movil de ejemplo")).toHaveCount(0);
  });
});
