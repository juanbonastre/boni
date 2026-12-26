/**
 * Settings said in words (task 218): each control has its name, a server's address is completed, and what goes wrong
 * with a server or an external calendar is said in the app's language with what to look at.
 */
import { expect, type Page, test } from "@playwright/test";
import { open } from "./calendar-page.ts";

const form = (page: Page) => page.locator(".server-form");

test("every control of Settings says its name", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+,");
  const s = page.getByRole("dialog", { name: "Ajustes" });
  await expect(s.getByRole("radiogroup", { name: "Tema" })).toBeVisible();
  await expect(s.getByRole("combobox", { name: "Zona horaria", exact: true })).toBeVisible();
  await expect(s.getByRole("textbox", { name: "Dirección del servidor" })).toBeVisible();
  await expect(s.getByRole("textbox", { name: "Usuario" })).toBeVisible();
  await expect(s.getByRole("textbox", { name: "Contraseña" })).toBeVisible();
  await expect(s.getByRole("textbox", { name: "Nombre de este dispositivo" })).toHaveValue(
    "navegador",
  );
  await s.getByRole("button", { name: "Añadir calendario externo" }).click();
  const nameless = await s
    .locator("input, select, [role=radiogroup]")
    .evaluateAll(
      (els) =>
        els.filter(
          (e) =>
            !e.ariaLabel &&
            !e.getAttribute("aria-labelledby") &&
            !(e as HTMLInputElement).labels?.length,
        ).length,
    );
  expect(nameless).toBe(0);
});

test("«Conectar» completes the address, or says what is missing and goes to its field", async ({
  page,
}) => {
  await open(page);
  const asked: string[] = [];
  await page.route("**/api/login", (r) => {
    asked.push(r.request().url());
    return r.fulfill({ status: 404, body: "<h1>nada</h1>", contentType: "text/html" });
  });
  await page.keyboard.press("Control+,");
  const connect = form(page).getByRole("button", { name: "Conectar" });
  const url = form(page).getByRole("textbox", { name: "Dirección del servidor" });
  await connect.click();
  await expect(form(page).getByRole("alert")).toContainText("Escribe la dirección");
  await expect(url).toBeFocused();
  await url.fill("boni.example.com");
  await page.keyboard.press("Enter");
  await expect(form(page).getByRole("alert")).toHaveText("Escribe el usuario y la contraseña");
  await expect(url).toHaveValue("https://boni.example.com");
  await expect(form(page).getByRole("textbox", { name: "Usuario" })).toBeFocused();
  await page.keyboard.type("elena");
  await form(page).getByRole("textbox", { name: "Contraseña" }).fill("ejemplo");
  await page.keyboard.press("Enter");
  await expect(form(page).getByRole("alert")).toHaveText(
    "En boni.example.com no hay un servidor de Boni: comprueba la dirección",
  );
  expect(asked[0]).toMatch(/^https:\/\/boni\.example\.com\//);
});

for (const [locale, said] of [
  ["es", "192.0.2.7:8787 no responde: comprueba la dirección y que el servidor esté encendido"],
  ["en", "192.0.2.7:8787 isn't responding: check the address and that the server is on"],
] as const)
  test(`a server that does not answer is said without technical words (${locale})`, async ({
    page,
  }) => {
    await open(page, [], { settings: { locale } });
    await page.route("**/api/login", (r) => r.abort("connectionrefused"));
    await page.keyboard.press("Control+,");
    const inputs = form(page).locator("input");
    await inputs.nth(0).fill("192.0.2.7:8787");
    await inputs.nth(1).fill("elena");
    await inputs.nth(2).fill("ejemplo");
    await page.keyboard.press("Enter");
    await expect(form(page).getByRole("alert")).toHaveText(said);
  });

test("the device's name in English on a phone: whole on the screen, taken up to 80 characters, and left empty it is the one offered (task 329)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, [], { settings: { locale: "en" } });
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().set({ settingsOpen: true }),
  );
  const asked: string[] = [];
  await page.route("**/api/login", (r) => {
    asked.push(r.request().postDataJSON().device);
    return r.abort("connectionrefused");
  });
  const name = form(page).getByRole("textbox", { name: "This device's name" });
  await page.getByRole("tab", { name: "Data" }).click();
  await name.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e/screenshots/device-name-390-en.png" });
  const box = await name.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(390);
  const inputs = form(page).locator("input");
  await inputs.nth(0).fill("192.0.2.7:8787");
  await inputs.nth(1).fill("elena");
  await inputs.nth(2).fill("ejemplo");
  await name.pressSequentially("x".repeat(90), { delay: 0 });
  await page.keyboard.press("Enter");
  await expect.poll(() => asked).toHaveLength(1);
  expect(asked[0]).toHaveLength(80);
  // Until the first is answered the form sends nothing more.
  const connect = form(page).getByRole("button", { name: "Connect" });
  await expect(connect).toBeEnabled();
  await name.fill("");
  await page.keyboard.press("Enter");
  await expect.poll(() => asked.slice(1)).toEqual(["navegador"]);
  // Between the password and «Connect»; Esc closes Settings.
  await expect(connect).toBeEnabled();
  await inputs.nth(2).focus();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(connect).toBeFocused();
  await name.focus();
  await page.keyboard.press("Escape");
  await expect(form(page)).toHaveCount(0);
  // In, it says which one it is.
  await page.evaluate(() => {
    localStorage.setItem("boni-calendar:device-name", "x".repeat(80));
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const app = (window as any).__app.getState();
    const server = { url: "https://boni.example.com", user: "elena" };
    app.set({
      settings: { ...app.settings, server },
      remote: { status: "live" },
      settingsOpen: true,
    });
  });
  await page.getByRole("tab", { name: "Data" }).click();
  const line = page.locator(".modal .setting", { hasText: "Connected as elena · xxx" });
  // A name with no spaces goes on below, not off the screen.
  const label = line.locator(".setting-label");
  await expect
    .poll(() => label.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(0);
  await expect(line.getByRole("button", { name: "Log out" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "e2e/screenshots/device-name-in-390-en.png" });
});

test("an external calendar that is not downloaded says why, also in the list", async ({ page }) => {
  await page.addInitScript(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's downloader
    (window as any).boniNet = {
      fetchText: async (url: string) => ({
        ok: false,
        code: "fetch",
        message: url.includes("casa")
          ? "The address is not public"
          : "getaddrinfo ENOTFOUND example.invalid",
      }),
    };
  });
  await open(page);
  await page.locator(".add-account").click();
  const ext = page.locator(".ext-form");
  await ext.getByRole("textbox").first().fill("Colegio");
  await ext.getByRole("textbox").nth(1).fill("https://example.invalid/cal.ics");
  await ext.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.locator(".ext-settings")).toContainText("no se encuentra example.invalid");
  await expect(page.locator(".ext-settings")).not.toContainText("ENOTFOUND");
  await page.keyboard.press("Escape");
  const row = page.locator(".cal-row", { hasText: "Colegio" });
  await row.getByRole("button", { name: /Colegio: .*no se encuentra example\.invalid/ }).click();
  await expect(page.locator(".ext-settings")).toBeInViewport();
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().setSettings({ locale: "en" }),
  );
  await expect(page.locator(".ext-settings")).toContainText("example.invalid was not found");
});
