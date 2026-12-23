import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/** Ajustes › Servidor (A-51): the server's newest version, installed with the owner's one-time code. */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const RELEASE = {
  version: "0.8.132",
  commit: "a".repeat(40),
  date: "2026-12-24",
  needs: "- The server first.\n- <b>Nothing</b> else.",
  ci: "green",
};
const VIEW = {
  on: true,
  current: "0.8.131",
  release: RELEASE,
  lookedAt: 1798040000000,
  lookError: null,
  run: null,
};
const run = (more: Record<string, unknown>) => ({
  id: "u1",
  version: "0.8.132",
  previous: "0.8.131",
  phase: "done",
  outcome: null,
  reason: null,
  startedAt: 1798040000000,
  endedAt: null,
  ...more,
});
const open = async (page: Page, agent: Record<string, unknown[]>, more = {}) => {
  await openApp(page, "/?still", { agent, ...more });
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: /^(Servidor|Server)$/ }).click();
  return modal;
};
const sent = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));

test("A-51 · the new version, his code as the app of codes shows it, and each step until it is installed, also while the server does not answer", async ({
  page,
}) => {
  const modal = await open(page, {
    "GET api/data/server": [
      VIEW,
      { ...VIEW, run: run({ phase: "building" }) },
      {
        ...VIEW,
        current: "0.8.132",
        release: null,
        run: run({ outcome: "installed", endedAt: 1798040300000 }),
      },
    ],
    "POST api/data/server/install": [{ id: "u1" }],
  });
  await expect(modal.getByText("Versión 0.8.131")).toBeVisible();
  await expect(modal.getByText("Hay una versión nueva: 0.8.132")).toBeVisible();
  await modal.getByRole("button", { name: /^Qué necesita/ }).click();
  await expect(modal.locator(".server-needs")).toHaveText(RELEASE.needs);
  const code = modal.getByRole("textbox", { name: "Código de 6 cifras" });
  // Too short: said, and nothing is asked.
  await code.fill("123");
  await code.press("Enter");
  await expect(modal.getByRole("alert")).toHaveText("El código son 6 cifras.");
  expect(await sent(page, "POST api/data/server/install")).toEqual([]);
  await code.fill("123 456");
  await expect(code).toHaveValue("123456");
  await page.screenshot({ path: `${SHOTS}/settings-server.png` });
  await modal.getByRole("button", { name: "Actualizar" }).click();
  await expect(modal.getByText("Actualizando a la 0.8.132")).toBeVisible();
  await expect(modal.getByText(/Preparándola/)).toBeVisible();
  // One update at a time: neither the code nor «Buscar ahora» while it goes on.
  await expect(code).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "Buscar ahora" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await fault(page, { on: "GET api/data/server" });
  await expect(modal.getByText(/El servidor no responde ahora mismo/)).toBeVisible();
  await fault(page, null);
  await expect(modal.getByText(/^Actualizado de la 0\.8\.131 a la 0\.8\.132 el/)).toBeVisible();
  await expect(modal.getByText("Versión 0.8.132")).toBeVisible();
  expect(await sent(page, "POST api/data/server/install")).toEqual([
    `POST api/data/server/install ${JSON.stringify({ version: "0.8.132", commit: RELEASE.commit, code: "123456" })}`,
  ]);
});

test("A-51 · a code that was not good, an update that went back and one that could not start are said, and he can try again", async ({
  page,
}) => {
  const modal = await open(page, {
    "GET api/data/server": [
      { ...VIEW, run: run({ id: "u0", outcome: "rolled-back", reason: "did-not-start" }) },
      { ...VIEW, run: run({ outcome: "refused", reason: "code" }) },
    ],
    "POST api/data/server/install": [{ id: "u1" }],
  });
  await expect(modal.getByRole("status")).toHaveText(
    "La 0.8.132 no se quedó: no arrancó. Vuelve a funcionar la 0.8.131, con tus datos de antes de actualizar.",
  );
  const code = modal.getByRole("textbox", { name: "Código de 6 cifras" });
  await code.fill("654321");
  await code.press("Enter");
  // Under the field, as every error of the code, and gone as he types the next one.
  await expect(modal.getByRole("alert")).toHaveText(
    /^El código no valió, y no se ha cambiado nada/,
  );
  await expect(code).toHaveValue("");
  await code.fill("1");
  await expect(modal.getByRole("alert")).toHaveCount(0);
  // The server says no: the piece beside it does not answer.
  await fault(page, {
    on: "POST api/data/server/install",
    status: 409,
    error: "update-nobody",
  });
  await code.fill("111111");
  await modal.getByRole("button", { name: "Actualizar" }).click();
  await expect(modal.getByRole("alert")).toHaveText(
    "La pieza que instala las versiones no responde en el servidor. No se ha cambiado nada.",
  );
  // With no connection, the same: said, and the code asked again.
  await fault(page, { on: "POST api/data/server/install" });
  await code.fill("222222");
  await modal.getByRole("button", { name: "Actualizar" }).click();
  await expect(modal.getByRole("alert")).toHaveText(/Sin conexión/);
  await expect(code).toHaveValue("");
});

test("A-51 · another version published meanwhile is shown before he decides again; an answer that never came does not hide that the update began", async ({
  page,
}) => {
  const next = { ...RELEASE, version: "0.8.133", commit: "b".repeat(40) };
  const modal = await open(page, {
    "GET api/data/server": [
      VIEW,
      { ...VIEW, release: next },
      // Asked at once after the answer that never came, before the update is there.
      { ...VIEW, release: next },
      { ...VIEW, release: next, run: run({ version: "0.8.133", phase: "downloading" }) },
    ],
  });
  const code = modal.getByRole("textbox", { name: "Código de 6 cifras" });
  await fault(page, { on: "POST api/data/server/install", status: 409, error: "update-changed" });
  await code.fill("123456");
  // From the code, the keyboard goes on to the button.
  await code.press("Tab");
  await expect(modal.getByRole("button", { name: "Actualizar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(modal.getByRole("alert")).toHaveText(
    "Se acaba de publicar otra versión: mírala antes de actualizar.",
  );
  await expect(modal.getByText("Hay una versión nueva: 0.8.133")).toBeVisible();
  // Typing again takes the error away.
  await code.fill("1");
  await expect(modal.getByRole("alert")).toHaveCount(0);
  // Another device began one: the same, said.
  await fault(page, { on: "POST api/data/server/install", status: 409, error: "update-running" });
  await code.fill("333333");
  await code.press("Enter");
  await expect(modal.getByRole("alert")).toHaveText("Ya hay una actualización en marcha.");

  await fault(page, { on: "POST api/data/server/install", cutAfter: 200 });
  await code.fill("222222");
  await code.press("Enter");
  await expect(modal.getByText("Actualizando a la 0.8.133")).toBeVisible();
  await expect(modal.getByRole("alert")).toHaveCount(0);
});

test("A-51 · «Buscar ahora» asks GitHub again; a version whose tests have not passed is shown and cannot be installed", async ({
  page,
}) => {
  const modal = await open(page, {
    "GET api/data/server": [
      { ...VIEW, release: null },
      { ...VIEW, lookedAt: 1798040900000, release: { ...RELEASE, ci: "running" } },
      {
        ...VIEW,
        lookedAt: 1798041000000,
        release: { ...RELEASE, ci: "red" },
        run: run({ outcome: "broken", reason: "did-not-start" }),
      },
    ],
    "POST api/data/server/look": [{}],
  });
  await expect(modal.getByText(/^Es la última publicada/)).toBeVisible();
  await modal.getByRole("button", { name: "Buscar ahora" }).click();
  await expect(modal.getByText("Hay una versión nueva: 0.8.132")).toBeVisible();
  await expect(modal.getByText(/^Sus pruebas aún no han terminado/)).toBeVisible();
  await expect(modal.getByRole("button", { name: "Actualizar" })).toHaveCount(0);
  expect(await sent(page, "POST api/data/server/look")).toHaveLength(1);
  await modal.getByRole("button", { name: "Buscar ahora" }).click();
  await expect(modal.getByText(/^Sus pruebas han fallado/)).toBeVisible();
  await expect(modal.getByRole("button", { name: "Actualizar" })).toHaveCount(0);
  await expect(modal.getByRole("status")).toHaveText(/no se pudo volver del todo a la 0\.8\.131/);
});

test("A-51 · Esc with a code typed closes Ajustes, and the code is not kept", async ({ page }) => {
  const modal = await open(page, { "GET api/data/server": [VIEW] });
  const code = modal.getByRole("textbox", { name: "Código de 6 cifras" });
  await code.fill("123456");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await page.keyboard.press("Control+,");
  await modal.getByRole("tab", { name: "Servidor" }).click();
  await expect(code).toHaveValue("");
  expect(await sent(page, "POST api/data/server")).toEqual([]);
});

test("A-51 · reloaded or opened again halfway, the update is still there; a server with no such piece says it is updated by hand", async ({
  page,
}) => {
  const modal = await open(page, {
    "GET api/data/server": [{ ...VIEW, run: run({ phase: "copying" }) }],
  });
  await expect(modal.getByText(/^Copiando tus datos/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await page.keyboard.press("Control+,");
  await modal.getByRole("tab", { name: "Servidor" }).click();
  await expect(modal.getByText(/^Copiando tus datos/)).toBeVisible();
  await page.reload();
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal.getByRole("tab", { name: "Servidor" }).click();
  await expect(modal.getByText(/^Copiando tus datos/)).toBeVisible();

  const other = await page.context().newPage();
  const byHand = await open(other, { "GET api/data/server": [{ on: false }] });
  await expect(byHand.getByText(/^Este servidor se actualiza a mano/)).toBeVisible();
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("A-51 · the code and its button fit the phone, in English, with the numbers' keyboard", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: { "GET api/data/server": [VIEW] },
    });
    await page.locator(".m-avatar").tap();
    const modal = page.locator(".modal");
    await modal.getByRole("tab", { name: "Server" }).tap();
    await expect(modal.getByText("There is a new version: 0.8.132")).toBeVisible();
    const code = modal.getByRole("textbox", { name: "6-digit code" });
    await expect(code).toHaveAttribute("inputmode", "numeric");
    const button = modal.getByRole("button", { name: "Update" });
    for (const l of [code, button]) {
      const b = await l.boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= 412).toBe(true);
    }
    await page.screenshot({ path: `${SHOTS}/settings-server-phone.png` });
  });
});
