import { expect, type Page, test } from "@playwright/test";
import { CARD_EVENT } from "./agent-scenarios.ts";
import { fault, openApp, recorded } from "./fixtures.ts";

/** Ajustes › Escritorio, «Las apps de este ordenador» (A-52): both desktop apps, updated with the password once. */
const HERE = { boni: "0.4.97", calendar: "0.8.29" };
const NEW = { boni: "0.4.98", calendar: "0.8.30" };
const server = (desktop: unknown) => ({ "GET api/data/server": [{ on: false, desktop }] });
const emit = (page: Page, e: unknown) =>
  page.evaluate((e) => (window as unknown as { __emit(e: unknown): void }).__emit(e), e);
/** What the shell says of the update, to every window. */
const goes = (page: Page, phase: string | null, percent = 0, error: string | null = null) =>
  emit(page, { type: "apps", state: { phase, percent, error } });
const calls = async (page: Page) =>
  (await recorded(page)).calls.filter((c) => c.startsWith("apps"));
const open = async (page: Page, o: Record<string, unknown>) => {
  await openApp(page, "/?still", o);
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: /^(Escritorio|Desktop)$/ }).click();
  return modal;
};

test("A-52 · a server with newer apps: said as Boni opens, updated from there, each step and the end", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: server(NEW), apps: { here: HERE } });
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Hay versión nueva: Boni 0.4.98 · Boni Calendar 0.8.30");
  await toast.getByRole("button", { name: "Ver" }).click();
  const modal = page.locator(".modal");
  await expect(modal.getByText("Versión nueva: Boni 0.4.98 · Boni Calendar 0.8.30")).toBeVisible();
  await expect(
    modal.getByText(/^Ahora tienes Boni 0\.4\.97 · Boni Calendar 0\.8\.29/),
  ).toBeVisible();
  const button = modal.getByRole("button", { name: "Actualizar" });
  await button.click();
  await goes(page, "downloading", 45);
  await expect(modal.getByText("Descargando… 45 %")).toBeVisible();
  // One at a time.
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await button.click({ force: true });
  await goes(page, "installing");
  await expect(modal.getByText(/^Instalando\. Escribe tu contraseña/)).toBeVisible();
  // The password's window could not show: said while it is asked for again, still one at a time (D-174).
  await goes(page, "again");
  await expect(
    modal.getByText(/^Boni vuelve a pedir la contraseña\. Si no ves su ventana/),
  ).toBeVisible();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  // Closed: said, and he can try again.
  await goes(page, null, 0, "cancelled");
  await expect(modal.getByRole("alert")).toHaveText(
    "Se cerró la ventana de la contraseña sin escribirla. No se ha cambiado nada, y al volver a intentarlo no se descarga otra vez.",
  );
  // By the keyboard: the tabs, then the first row's button.
  await modal.getByRole("tab", { name: "Escritorio" }).focus();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await goes(page, "downloading", 0);
  await expect(modal.getByRole("alert")).toHaveCount(0);
  // Installed, with nothing typed: Boni starts again at once.
  await goes(page, "restart");
  await expect
    .poll(() => calls(page))
    .toEqual([...Array(2).fill(`appsUpdate ${JSON.stringify(NEW)}`), "appsRestart"]);
});

test("A-52 · Ajustes closed or opened halfway: the update goes on, its step is there, and how it ended is said", async ({
  page,
}) => {
  const modal = await open(page, { agent: server(NEW), apps: { here: HERE } });
  await modal.getByRole("button", { name: "Actualizar" }).click();
  await goes(page, "downloading", 10);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await goes(page, "installing");
  await page.keyboard.press("Control+,");
  await modal.getByRole("tab", { name: "Escritorio" }).click();
  await expect(modal.getByText(/^Instalando\. Escribe tu contraseña/)).toBeVisible();
  await modal.getByRole("tab", { name: "Apariencia" }).click();
  await goes(page, null, 0, "partial");
  await expect(page.locator(".toast")).toContainText(
    "Solo se pudo instalar una de las dos. Prueba otra vez con la que falta.",
  );
  await modal.getByRole("tab", { name: "Escritorio" }).click();
  await expect(modal.getByRole("alert")).toHaveText(/^Solo se pudo instalar una/);
  await expect(modal.getByRole("button", { name: "Actualizar" })).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  // A window that opens meanwhile asks how it goes.
  const other = await page.context().newPage();
  const there = await open(other, {
    agent: server(NEW),
    apps: { here: HERE, state: { phase: "downloading", percent: 70, error: null } },
  });
  await expect(there.getByText("Descargando… 70 %")).toBeVisible();
});

test("A-52 · something typed that is saved nowhere: Boni does not start again until he says so", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: server(HERE),
    apps: { here: HERE },
  });
  const toast = page.locator(".toast");
  // A form's panel.
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  await page.locator(".side-panel").getByLabel("Importe").fill("12,50");
  await goes(page, "downloading", 5);
  await goes(page, "restart");
  await expect(toast).toContainText("Falta volver a abrir Boni");
  expect(await calls(page)).toEqual([]);
  await toast.getByRole("button", { name: "Reiniciar ahora" }).click();
  await expect.poll(() => calls(page)).toEqual(["appsRestart"]);
  // A proposal being corrected (as a cell that cannot be read: core/leaving.ts), and Ajustes open: its row says it.
  const other = await page.context().newPage();
  await openApp(other, "/?still", {
    agenda: true,
    agent: { ...server(HERE), "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }] },
    apps: { here: HERE },
  });
  await other
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = other.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  await card.getByRole("textbox", { name: "Título" }).fill("Otro título");
  await other.keyboard.press("Control+,");
  const modal = other.locator(".modal");
  await modal.getByRole("tab", { name: "Escritorio" }).click();
  await goes(other, "restart");
  await expect(modal.getByText(/^Instalada\. Falta volver a abrir Boni/)).toBeVisible();
  expect(await calls(other)).toEqual([]);
  await modal.getByRole("button", { name: "Reiniciar ahora" }).click();
  await expect.poll(() => calls(other)).toEqual(["appsRestart"]);
});

test("A-52 · up to date, refused, with no connection or from a server that does not say: only the versions; an app that is not here is not named", async ({
  page,
}) => {
  const modal = await open(page, {
    agent: server({ boni: "0.4.97", calendar: "0.8.30" }),
    apps: { here: { boni: "0.4.97", calendar: null } },
  });
  await expect(modal.getByText("Boni 0.4.97 · al día con tu servidor")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Actualizar" })).toHaveCount(0);
  for (const how of [{}, { status: 403 }]) {
    await fault(page, { on: "GET api/data/server", ...how });
    await modal.getByRole("tab", { name: "Apariencia" }).click();
    await modal.getByRole("tab", { name: "Escritorio" }).click();
    await expect(modal.getByText("Boni 0.4.97", { exact: true })).toBeVisible();
  }
  const before = await page.context().newPage();
  const old = await open(before, { agent: server(undefined), apps: { here: HERE } });
  await expect(old.getByText("Boni 0.4.97 · Boni Calendar 0.8.29", { exact: true })).toBeVisible();
});

test("A-52 · in English and in a narrow window; one left half installed; a shell from before has none", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openApp(page, "/?still", {
    language: "en",
    agent: server(NEW),
    apps: { here: { boni: "0.4.97", calendar: "0.0.0" } },
  });
  await page.locator(".m-avatar").click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Desktop" }).click();
  await expect(
    modal.getByText(/^You have Boni 0\.4\.97 · Boni Calendar half installed/),
  ).toBeVisible();
  const button = modal.getByRole("button", { name: "Update" });
  const b = await button.boundingBox();
  expect(b && b.x >= 0 && b.x + b.width <= 412).toBe(true);
  await button.click();
  await goes(page, null, 0, "download");
  await expect(modal.getByRole("alert")).toHaveText(
    "It could not be downloaded from GitHub. Nothing has changed.",
  );
  await goes(page, "again");
  await expect(modal.getByText(/^Boni is asking for the password again\./)).toBeVisible();
  await goes(page, null, 0, "reopen");
  await expect(modal.getByRole("alert")).toHaveText(
    /^This Boni opened by itself after the last update/,
  );
  // The longest: whole in a narrow window.
  await goes(page, null, 0, "unseen");
  await expect(modal.getByRole("alert")).toHaveText(/^The password's window never showed/);
  const a = await modal.getByRole("alert").boundingBox();
  expect(a && a.x >= 0 && a.x + a.width <= 412).toBe(true);
  const before = await page.context().newPage();
  const old = await open(before, { agent: server(NEW) });
  await expect(old.getByText("Abrir al iniciar sesión")).toBeVisible();
  await expect(old.getByText(/apps de este ordenador|Versión nueva/)).toHaveCount(0);
});
