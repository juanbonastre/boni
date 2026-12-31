/**
 * Ajustes → Correo as a person uses it (task 366): the collections go together, what fails is said in words, what is
 * typed is not lost, disconnecting is asked twice, and what the server does meanwhile is shown without going out and in.
 */
import { expect, type Page, test } from "@playwright/test";
import { GUIDE, MAIL, VISIBILITY } from "./agent-scenarios.ts";
import { fault, inBrowser, openApp, recorded } from "./fixtures.ts";

const modal = (page: Page) => page.locator(".modal");
const tab = (page: Page, name: string) => modal(page).getByRole("tab", { name, exact: true });
const button = (page: Page, name: string) => modal(page).getByRole("button", { name, exact: true });
const mark = (page: Page, name: string) => modal(page).getByRole("checkbox", { name, exact: true });
const asked = async (page: Page, what: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(what));

const NEW = { mail: { ...MAIL.mail, collections: [] as string[] } };
const RUNNING = { mail: { ...MAIL.mail, automation: "leer-correo" } };

async function mailbox(page: Page, agent: Record<string, unknown[]>) {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [MAIL],
      "GET api/mail/guide": [GUIDE],
      ...agent,
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await tab(page, "Correo").click();
}

test("the collections marked wait for one press and go together, with what was typed in the guide; then «Leer correo» shows by itself", async ({
  page,
}) => {
  await mailbox(page, {
    // Read as the tab opens, twice; then what the server made of it.
    "GET api/mail": [NEW, NEW, RUNNING],
    "PUT api/mail": [{ mail: { ...MAIL.mail, collections: ["t_proyecto", "t_movimiento"] } }],
    "PUT api/mail/guide": [GUIDE],
  });
  await expect(button(page, "Empezar a leer")).toBeDisabled();
  await mark(page, "Proyectos").check();
  await mark(page, "Movimientos").check();
  await expect(modal(page).getByRole("button", { name: /Colecciones de destino/ })).toContainText(
    "Sin guardar: ",
  );
  await modal(page)
    .getByRole("button", { name: /Guía de lectura/ })
    .click();
  await modal(page).locator("#mail-guide-text").fill("Solo lo de mis alumnos.");
  // Ajustes closed with Esc and opened again: neither the marks nor the words are lost, and nothing was sent.
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await tab(page, "Correo").click();
  await expect(mark(page, "Proyectos")).toBeChecked();
  await expect(mark(page, "Movimientos")).toBeChecked();
  expect(await asked(page, "PUT api/mail")).toEqual([]);
  await button(page, "Empezar a leer").click();
  await expect(modal(page).getByRole("button", { name: "Abrir", exact: true })).toBeVisible({
    timeout: 10_000,
  });
  expect(await asked(page, "PUT api/mail")).toEqual([
    'PUT api/mail/guide {"instructions":"Solo lo de mis alumnos."}',
    'PUT api/mail {"collections":["t_proyecto","t_movimiento"]}',
  ]);
});

test("the words sent with the collections are no longer a draft: what another device writes in the guide after is what shows", async ({
  page,
}) => {
  await mailbox(page, {
    "GET api/mail": [NEW],
    "PUT api/mail": [MAIL],
    "GET api/mail/guide": [
      GUIDE,
      { guide: { ...GUIDE.guide, instructions: "Lo de otro dispositivo." } },
    ],
    "PUT api/mail/guide": [GUIDE],
  });
  const guide = modal(page).getByRole("button", { name: /Guía de lectura/ });
  await guide.click();
  await modal(page).locator("#mail-guide-text").fill("Solo lo de mis alumnos.");
  await mark(page, "Proyectos").check();
  await button(page, "Empezar a leer").click();
  await guide.click();
  await expect(modal(page).locator("#mail-guide-text")).toHaveValue("Lo de otro dispositivo.");
  // The next change of the collections sends them alone.
  await mark(page, "Movimientos").check();
  await button(page, "Guardar colecciones").click();
  await expect(button(page, "Guardar colecciones")).toBeDisabled();
  expect(await asked(page, "PUT api/mail/guide")).toHaveLength(1);
});

test("collections sent when «Leer correo» already runs, started from another device: said, and shown as it is", async ({
  page,
}) => {
  await mailbox(page, {
    "GET api/mail": [NEW, RUNNING],
    "PUT api/mail": [{ __status: 409, error: "mail-automation" }],
  });
  await mark(page, "Proyectos").check();
  await button(page, "Empezar a leer").click();
  await expect(page.locator(".toast")).toContainText(
    "«Leer correo» ya está en marcha: cámbialo en sus pasos.",
  );
  await expect(button(page, "Abrir")).toBeVisible();
});

test("a mailbox disconnected from another device is said in words, and the form to connect comes back", async ({
  page,
}) => {
  await mailbox(page, {
    "GET api/mail": [MAIL, { mail: null }],
    "POST api/mail/check": [{ __status: 404, error: "not-configured" }],
  });
  await button(page, "Comprobar ahora").click();
  await expect(page.locator(".toast")).toContainText("El buzón ya no está conectado.");
  await expect(modal(page).getByLabel("Servidor IMAP")).toBeVisible();
});

test("why it does not connect is said in words, a folder that is not there and an error with no words too", async ({
  page,
}) => {
  await mailbox(page, {
    "GET api/mail": [{ mail: null }],
    "PUT api/mail": [
      { __status: 400, error: "bad-folder" },
      { __status: 500, error: "server" },
    ],
  });
  await modal(page).getByLabel("Servidor IMAP").fill("imap.example.com");
  await modal(page).getByLabel("Usuario", { exact: true }).last().fill("ejemplo@example.com");
  await modal(page).getByLabel("Contraseña de aplicación").fill("abcdabcdabcdabcd");
  await button(page, "Conectar").click();
  await expect(modal(page).getByRole("alert")).toHaveText("Revisa la carpeta.");
  await button(page, "Conectar").click();
  await expect(modal(page).getByRole("alert")).toHaveText("No se ha podido.");
});

test("D-73 · «Desconectar» is pressed twice: it forgets the password and has no «Deshacer»; with no connection it stays", async ({
  page,
}) => {
  await mailbox(page, { "POST api/mail/forget": [{ mail: null }] });
  await button(page, "Más opciones").click();
  await button(page, "Desconectar").click();
  const sure = button(page, "¿Seguro? Pulsa otra vez");
  await expect(sure).toBeFocused();
  expect(await asked(page, "POST api/mail/forget")).toEqual([]);
  // Leaving it takes the question back.
  await modal(page).getByLabel("Días").focus();
  await expect(sure).toHaveCount(0);
  // No connection, and a server that never answers (the app cuts it at its limit).
  for (const broken of [
    { on: "POST api/mail/forget" },
    { on: "POST api/mail/forget", cutAfter: 200 },
  ]) {
    await fault(page, broken);
    await button(page, "Desconectar").click();
    await sure.click();
    await expect(page.locator(".toast")).toContainText("Sin conexión.");
    await expect(modal(page)).toContainText("Conectado: ejemplo@example.com");
    await expect(button(page, "Desconectar")).toBeVisible();
  }
  await fault(page, null);
  await button(page, "Desconectar").click();
  await sure.click();
  await expect(modal(page).getByLabel("Servidor IMAP")).toBeVisible();
});

test("the first check ends by itself on the screen: the mails brought in, and the servers «Autenticación» can name", async ({
  page,
}) => {
  const never = {
    mail: { ...NEW.mail, state: { ...NEW.mail.state, lastCheck: 0, count: 0, type: null } },
  };
  await mailbox(page, {
    "GET api/mail": [never, NEW],
    "GET api/mail/authserv": [
      { servers: [], trusted: null, seen: false },
      { servers: [{ id: "mx.ejemplo.net", count: 12 }], trusted: null, seen: false },
    ],
  });
  await expect(modal(page)).toContainText("Todavía no se ha comprobado");
  const servers = modal(page).getByRole("combobox", { name: "Autenticación" });
  await expect(servers).toBeDisabled();
  await expect(modal(page)).toContainText("12 correos", { timeout: 10_000 });
  await expect(servers).toBeEnabled();
  await expect(servers.locator("option")).toHaveText(["Ninguno", "mx.ejemplo.net · 12"]);
});

test("a mailbox never checked is read again for a minute, and then no more", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+01:00") });
  await mailbox(page, {
    "GET api/mail": [{ mail: { ...NEW.mail, state: { ...NEW.mail.state, lastCheck: 0 } } }],
  });
  await expect(modal(page)).toContainText("Todavía no se ha comprobado");
  for (let i = 0; i < 25; i++) await page.clock.runFor(3000);
  const after = (await asked(page, "GET api/mail")).filter((r) => r === "GET api/mail").length;
  expect(after).toBeGreaterThan(15);
  expect(after).toBeLessThanOrEqual(22);
  for (let i = 0; i < 10; i++) await page.clock.runFor(3000);
  expect((await asked(page, "GET api/mail")).filter((r) => r === "GET api/mail")).toHaveLength(
    after,
  );
});

test("D-173 · in an account with no collection, it says where they are made and goes there, instead of a list with nothing to mark", async ({
  page,
}) => {
  await mailbox(page, {
    "GET api/agent/visibility": [{ types: [] }],
    "GET api/mail": [NEW],
  });
  await expect(modal(page)).toContainText("No hay ninguna colección que la IA pueda usar");
  await button(page, "Mis datos").click();
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator(".all-pages, .my-data").first()).toBeVisible();
});

test("a reload with collections marked and not sent asks first; marked back as they are saved, it does not wait", async ({
  page,
}) => {
  await inBrowser(page);
  await mailbox(page, {});
  await modal(page)
    .getByRole("button", { name: /Colecciones de destino/ })
    .click();
  await mark(page, "Movimientos").check();
  const asks = page.waitForEvent("dialog");
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await asks;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(mark(page, "Movimientos")).toBeChecked();
  await mark(page, "Movimientos").uncheck();
  await expect(button(page, "Guardar colecciones")).toBeDisabled();
});

test("a rule the server refuses leaves what was typed to be mended, and the words of the guide outlive another tab", async ({
  page,
}) => {
  await mailbox(page, { "PUT api/mail/guide": [{ __status: 400, error: "bad-rule" }] });
  const guide = modal(page).getByRole("button", { name: /Guía de lectura/ });
  await guide.click();
  await modal(page).getByLabel("Dirección o @dominio").fill("ana@");
  await button(page, "Añadir").click();
  await expect(modal(page).getByRole("alert")).toContainText("Escribe una dirección");
  await expect(modal(page).getByLabel("Dirección o @dominio")).toHaveValue("ana@");
  await modal(page).locator("#mail-guide-text").fill("A medias");
  await tab(page, "Cuenta").click();
  await tab(page, "Correo").click();
  await guide.click();
  await expect(modal(page).locator("#mail-guide-text")).toHaveValue("A medias");
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test("D-173 · with no collection yet, the line that says so, with no button, as a phone has no «Mis datos»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: { "GET api/agent/visibility": [{ types: [] }], "GET api/mail": [NEW] },
    });
    await page.getByRole("button", { name: "Settings" }).tap();
    await tab(page, "Mail").tap();
    await expect(modal(page)).toContainText("There is no collection the AI may use");
    await expect(button(page, "My data")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });

  test("what the pane says and asks is in English and fits: not saved, start, pressed twice, disconnected elsewhere", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: {
        "GET api/agent/visibility": [VISIBILITY],
        "GET api/mail": [NEW, { mail: null }],
        "GET api/mail/guide": [GUIDE],
        "PUT api/mail": [{ __status: 400, error: "not-configured" }],
      },
    });
    await page.getByRole("button", { name: "Settings" }).tap();
    await tab(page, "Mail").tap();
    await mark(page, "Proyectos").tap();
    await expect(modal(page).locator(".disclosure-head").first()).toContainText(
      "Not saved: Proyectos",
    );
    await button(page, "More options").tap();
    await button(page, "Disconnect").tap();
    const sure = button(page, "Sure? Press again");
    expect(await sure.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await button(page, "Start reading").tap();
    await expect(page.locator(".toast")).toContainText("The mailbox is no longer connected.");
    await expect(modal(page).getByLabel("IMAP server")).toBeVisible();
  });
});
