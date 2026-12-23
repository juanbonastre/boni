import { expect, type Page, test } from "@playwright/test";
import { FLOWS } from "./agent-scenarios.ts";
import { step, TESTED, testOf } from "./automation-data.ts";
import { BEFORE, head, list, openCanvas, openStep, param, view } from "./automations-kit.ts";
import { fault, openApp, recorded } from "./fixtures.ts";

/**
 * «Automatizaciones» as its list and its screens are used (task 222): what each row offers, the order it keeps, the
 * deleted ones, the versions, a step's values in words, and all of it on the phone, where it is looked at.
 */

const NOW = Date.now();
/** Boni's «Aviso del presupuesto»: only Boni's code starts it, and its text cites what arrives. */
const NOTICE = {
  id: "a_01jx9a0t2v4x6z8b0d2f4h6k01",
  name: "Aviso del presupuesto",
  updated: 1761990000000,
  boni: true,
  steps: [
    step("s_gasto", "El gasto llega al aviso", "boni.spending"),
    step("s_avisar", "Avisar", "notify", {
      text: {
        expr: "Llevas {{ $('El gasto llega al aviso').first().spent }} € de {{ $json.limit }} €",
      },
    }),
  ],
  arrows: [{ from: { step: "s_gasto", output: "main" }, to: { step: "s_avisar", input: "main" } }],
  places: [
    { step: "s_gasto", x: 0, y: 0 },
    { step: "s_avisar", x: 300, y: 0 },
  ],
  published: { versions: 1, enabled: true },
};
const MINE = { ...TESTED, published: { versions: 3, enabled: true } };
const open = (page: Page, automations: unknown[] = [NOTICE, MINE], more = {}) =>
  openApp(page, "/?still", { automations, agent: BEFORE(), ...more } as Parameters<
    typeof openApp
  >[2]);
const more = async (page: Page, item: string) => {
  await head(page).getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const toast = (page: Page) => page.locator(".toast");

test.describe("on the computer", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("problem 129 · one that only Boni starts offers no «Ejecutar», in its row nor in its editor; the rest do", async ({
    page,
  }) => {
    await open(page);
    const rows = await list(page);
    await expect(rows.filter({ hasText: MINE.name })).toHaveCount(1);
    await expect(page.getByRole("button", { name: `Ejecutar: ${MINE.name}` })).toHaveCount(1);
    await expect(page.getByRole("button", { name: `Ejecutar: ${NOTICE.name}` })).toHaveCount(0);
    await openCanvas(page, NOTICE.name, 2).catch(() => {});
    await expect(head(page)).toBeVisible();
    await head(page).getByRole("button", { name: "Más" }).click();
    const items = await page.locator(".pop-box .menu-item").allTextContents();
    expect(items).toContain("Versiones");
    expect(items).not.toContain("Ejecutar");
  });

  test("problem 281 · the card of a step that tells says its text with each value's name, never the code of a citation", async ({
    page,
  }) => {
    await open(page);
    const rows = await list(page);
    await rows.getByText(NOTICE.name, { exact: true }).click();
    const summary = page.locator('.auto-card[data-step="s_avisar"] .auto-card-summary');
    await expect(summary).toHaveText(/^Llevas .+ € de .+ €/);
    await expect(summary).not.toContainText("{{");
    await expect(summary).not.toContainText("$");
  });

  test("problem 244 · a row whose name is changed only in its editor does not offer «Cambiar nombre»; a flow of before does", async ({
    page,
  }) => {
    const mine = { ...FLOWS.flows[0], id: "mis-lecturas", name: "Mis lecturas", by: "user" };
    await open(page, [NOTICE, MINE], { agent: BEFORE({ flows: [mine] }) });
    const rows = await list(page);
    const menu = async (name: string) => {
      await rows.getByText(name, { exact: true }).click({ button: "right" });
      const box = page.locator(".pop-box, [role=menu]").last();
      await expect(box.getByText("Copiar enlace")).toBeVisible();
      return box;
    };
    await expect((await menu(MINE.name)).getByText("Cambiar nombre")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect((await menu("Mis lecturas")).getByText("Cambiar nombre")).toHaveCount(1);
  });

  test("problem 245 · the order chosen in the list is kept: the views go with ids the server takes, and it is there after coming back", async ({
    page,
  }) => {
    await open(page);
    await list(page);
    const names = page.locator(".db-table tbody tr .db-title-open");
    await expect(names).toHaveCount(3);
    const before = await names.allInnerTexts();
    const up = [...before].sort((a, z) => a.localeCompare(z, "es"));
    await page.locator(".db-head").getByRole("button", { name: "Ordenar" }).click();
    await page
      .getByRole("dialog", { name: "Ordenar" })
      .getByRole("menuitem", { name: "Nombre" })
      .click();
    await expect(names).toHaveText(up);
    const sent = async () =>
      (await recorded(page)).requests.filter((r) => /PUT api\/data\/types\/[^/]+\/row-ui/.test(r));
    await expect.poll(async () => (await sent()).length).toBeGreaterThan(0);
    const body = JSON.parse((await sent()).at(-1)?.split(" ").slice(2).join(" ") ?? "{}") as {
      views: { id: string; sort?: unknown }[];
    };
    // The server's own check of a view's id (packages/views/src/page.ts): one it does not take loses them all.
    for (const v of body.views) expect(v.id).toMatch(/^v_[a-z0-9]{1,24}$/);
    expect(body.views.some((v) => !!v.sort)).toBe(true);
    await expect(toast(page)).toHaveCount(0);
  });

  test("problem 122 · deleting one says its name, with Undo; among the deleted ones a long name is cut and «Recuperar» stays in the window", async ({
    page,
  }) => {
    const long = {
      ...TESTED,
      id: "a_01jx9a0t2v4x6z8b0d2f4h6k02",
      name: `Una automatización con ${"un nombre larguísimo ".repeat(12)}`.trim(),
      deleted: true,
    };
    await page.setViewportSize({ width: 1200, height: 800 });
    await open(page, [MINE, long]);
    const rows = await list(page);
    await rows.getByText(MINE.name, { exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Borrar" }).click();
    await expect(toast(page)).toContainText(`«${MINE.name}» eliminada`);
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(rows.getByText(MINE.name, { exact: true })).toHaveCount(1);
    await page.setViewportSize({ width: 660, height: 800 });
    await page.locator(".flows-head").getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Eliminadas", exact: true }).click();
    const item = page.locator(".auto-deleted-item").first();
    await expect(item).toBeVisible();
    const recover = await item.getByRole("button", { name: "Recuperar" }).boundingBox();
    expect((recover?.x ?? 999) + (recover?.width ?? 999)).toBeLessThanOrEqual(660);
  });

  test("problem 246 · in «Crear una fila» a value has the width of its row, and what is written in it is read", async ({
    page,
  }) => {
    await open(page);
    await openCanvas(page, MINE.name, TESTED.steps.length);
    await openStep(page, "s_01jcrear");
    const row = param(page, "fields").locator(".auto-field-row").first();
    const all = await row.boundingBox();
    const value = await row.locator("> *").nth(1).boundingBox();
    expect(value?.width ?? 0).toBeGreaterThan((all?.width ?? 0) * 0.75);
  });

  test("problem 247 · what a step gave is said in words: a related record by its title, Sí or No, and a day as a day; «JSON» stays raw", async ({
    page,
  }) => {
    const json = {
      titulo: "Enviar actas",
      proyecto: "e_01jproyecto",
      hecha: false,
      fecha: "2026-12-31",
      personas: ["e_01jana", "e_01jluis"],
    };
    const run = {
      id: "r_01jpalabras",
      at: NOW - 3_600_000,
      version: 3,
      trigger: "s_inicio",
      steps: {
        s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
        s_01jbuscar: { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 5 },
      },
      rows: { s_01jbuscar: { "in:main": [{ json: {} }], "out:main": [{ json }] } },
      titles: { e_01jproyecto: "Fin de curso", e_01jana: "Ana Ejemplo", e_01jluis: "Luis Ejemplo" },
    };
    await open(page, [{ ...MINE, runs: [run] }]);
    await openCanvas(page, MINE.name, TESTED.steps.length);
    await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
    await page.locator('.auto-run-canvas .auto-card[data-step="s_01jbuscar"]').dblclick();
    const out = view(page).getByRole("region", { name: "Salida" });
    await expect(out).toContainText("Enviar actas");
    await expect(out).toContainText("Fin de curso");
    await expect(out).toContainText("31 dic 2026");
    await expect(out).not.toContainText("e_01j");
    await expect(out).not.toContainText("false");
    await out
      .getByRole("tab", { name: "JSON" })
      .or(out.getByRole("radio", { name: "JSON" }))
      .click();
    await expect(out).toContainText("e_01jproyecto");
    await expect(out).toContainText("false");
  });

  test("problem 248 · over the versions, «Volver al editor» is a button of one line and the newest version is under it", async ({
    page,
  }) => {
    await open(page);
    await openCanvas(page, MINE.name, TESTED.steps.length);
    await more(page, "Versiones");
    const back = page.locator(".auto-vers-list .auto-runs-back");
    const first = page.locator(".auto-vers-item").first();
    await expect(first).toContainText("Versión 3");
    const b = await back.boundingBox();
    const f = await first.boundingBox();
    expect(b?.height ?? 999).toBeLessThan(48);
    expect((f?.y ?? 999) - ((b?.y ?? 0) + (b?.height ?? 0))).toBeLessThan(80);
  });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const enter = async (page: Page) => {
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
  };

  test("problem 133 · the list fits the screen, each one with its name, what starts it and its state; a step says «Solo lectura» and its ✕ is at the top right", async ({
    page,
  }) => {
    await open(page);
    await enter(page);
    const row = page.locator(".flows-page .db-list-row").filter({ hasText: MINE.name });
    await expect(row).toContainText("Disparado por el usuario");
    await expect(row).toContainText("Encendida");
    await expect(page.locator(".flows-page .db-table")).toHaveCount(0);
    const wide = await page
      .locator(".flows-page")
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    const box = await row.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    await page.locator(".flows-page").getByText(NOTICE.name, { exact: true }).tap();
    await page.locator('.auto-card[data-step="s_avisar"]').tap();
    await expect(view(page).locator(".auto-look-only")).toHaveText("Solo lectura");
    const sheet = await view(page).boundingBox();
    const close = await view(page).getByRole("button", { name: "Cerrar" }).first().boundingBox();
    const right = (sheet?.x ?? 0) + (sheet?.width ?? 0);
    expect(right - ((close?.x ?? 0) + (close?.width ?? 0))).toBeLessThan(24);
    expect((close?.y ?? 999) - (sheet?.y ?? 0)).toBeLessThan(24);
  });

  test("problem 259 · switched with a tap it says so with «Deshacer», which switches it back; refused by the server it stays as it was", async ({
    page,
  }) => {
    await open(page);
    await enter(page);
    await page.locator(".flows-page").getByText(MINE.name, { exact: true }).tap();
    const toggle = head(page).locator('input[data-boni-action="automations.enable"]');
    await expect(toggle).toBeChecked();
    await toggle.tap();
    await expect(toggle).not.toBeChecked();
    await expect(toast(page)).toContainText("Apagada");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect(toggle).toBeChecked();
    // Undone, it offers nothing more to undo.
    await expect(toast(page).getByRole("button", { name: "Deshacer" })).toHaveCount(0);
    await fault(page, { on: "api/agent/automations", status: 503, error: "down" });
    await toggle.tap();
    await expect(toggle).toBeChecked();
  });
});

test("a tested step's rows are said the same way with no titles at all (an older server)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    automations: [
      testOf(
        {
          s_01jbuscar: {
            rows: { "out:main": [{ json: { titulo: "Rayuela", fav: true }, label: {} }] },
            ms: 5,
          },
        },
        { kept: 60_000 },
      ),
    ],
    agent: BEFORE(),
  } as Parameters<typeof openApp>[2]);
  await openCanvas(page, TESTED.name, TESTED.steps.length);
  await openStep(page, "s_01jbuscar");
  await expect(view(page).getByRole("region", { name: "Salida" })).toContainText("Sí");
});
