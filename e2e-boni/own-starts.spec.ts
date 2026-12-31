import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import { elsewhere, fault, openApp, openInTree } from "./fixtures.ts";
import type { FakeOwnView } from "./own-views.ts";

/**
 * A button of a view he built that starts an automation with its row (docs/vistas.md §5, D-170; task 418): which one is
 * picked by his hand, in «Huecos». What the server checks: ownViews.test.ts and automations/pages.test.ts.
 */
const PREPARE = "a_01jx8prep5m7n9q2r4t6v8w0y1";
const book = { key: "libro", name: "Libro", type: "row", collection: "libros" };
const note = { key: "nota", name: "Nota", type: "text" };
const auto = (id: string, name: string, fields: object[]) => ({
  id,
  name,
  updated: 1761900000000,
  steps: [
    step("s_inicio", "Inicio", "manual", { fields, startFrom: ["page"] }),
    step("s_limitar", "Limitar", "limit", { count: 1 }),
  ],
  arrows: [arrow("s_inicio", "s_limitar")],
  published: { versions: 1 },
});
const SPEC = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [{ id: "prepara", name: "Preparar", kind: "automation" }],
  pieces: [{ type: "title" }, { type: "button", label: "Preparar la charla", run: "prepara" }],
};
const ID = "e_01mb5yhzbhk655snkp21nwq5y0";
const MINE: FakeOwnView = { id: ID, name: "Con charla", spec: SPEC, version: 1 };

async function open(page: Page, more: object = {}) {
  await openApp(page, "/?still", {
    automations: [
      auto(PREPARE, "Preparar una charla", [book]),
      auto(PREPARE.replace(/1$/, "2"), "Con nota", [book, note]),
      auto(PREPARE.replace(/1$/, "3"), "De un gasto", [{ ...book, collection: "movimiento" }]),
    ],
    ...more,
  } as Parameters<typeof openApp>[2]);
}
const runs = async (page: Page) =>
  (
    await page.evaluate(() => (window as unknown as { __autoRuns?: string[] }).__autoRuns ?? [])
  ).map((x) => JSON.parse(x));

test("D-170 · drawn in the conversation its automation is his to pick; saved, a press starts it with that row, and one no longer there is said", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "personal" });
  const said = {
    collection: "t_libro",
    title: "libros",
    id: ID,
    name: "Con charla",
    view: JSON.stringify(SPEC),
    slots: "{}",
  };
  const data = Object.fromEntries(Object.entries(said).map(([k, x]) => [k, v(x)]));
  const drawn = {
    run: "run-vista",
    status: "done",
    replies: [{ component: "draft_view", data }],
    pending: null,
    proposals: [],
    notices: [],
    error: null,
    changed: false,
  };
  await open(page, { agent: { "POST api/agent/turn": [drawn] } });
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill("un botón que la prepare");
  await page.keyboard.press("Enter");
  const draft = win.getByRole("region", { name: /Con charla/ });
  await expect(draft.getByRole("button", { name: "Preparar la charla" }).first()).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  const which = draft.getByRole("combobox", { name: "Preparar" });
  await expect(which).toBeVisible();
  await expect(which.locator("option")).toHaveText(["Ninguna", "Preparar una charla"]);
  await page.screenshot({ path: "e2e-boni/screenshots/own-starts-draft.png" });
  await which.selectOption({ label: "Preparar una charla" });
  await draft.getByRole("button", { name: "Guardar vista" }).click();
  await draft.getByRole("button", { name: /Abrir/ }).click();
  await page.keyboard.press("Escape");
  const card = page.locator(".own-item[data-row]", { hasText: "Rayuela" });
  const row = await card.getAttribute("data-row");
  await card.getByRole("button", { name: "Preparar la charla" }).click();
  await expect(page.locator(".toast")).toContainText("Preparar una charla: ");
  expect(await runs(page)).toEqual([{ trigger: "s_inicio", fields: { libro: row } }]);
  await page.screenshot({ path: "e2e-boni/screenshots/own-starts.png" });
  // The network failing is said, and nothing starts.
  await fault(page, { on: "GET api/agent/automations/pages" });
  await card.getByRole("button", { name: "Preparar la charla" }).click();
  await expect(page.locator(".toast")).not.toContainText("Preparar una charla: ");
  expect(await runs(page)).toHaveLength(1);
});

/** The books' page on the tab drawn with it, its slot filled so. */
async function books(page: Page, slots: object) {
  await open(page, { ownViews: [MINE] });
  await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots });
}

test("D-170 · with none picked the button is not there", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await books(page, {});
  await openInTree(page, "Libros");
  await page.getByRole("tab", { name: "Con charla" }).click();
  await expect(page.locator(".own-item").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Preparar la charla" })).toHaveCount(0);
});

test("D-170 · one not published by now starts nothing, and says so; «Huecos» keeps it in sight", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const its = { ...auto(PREPARE, "Preparar una charla", [book]), published: undefined };
  await open(page, { ownViews: [MINE], automations: [its] });
  const slots = { prepara: PREPARE };
  await elsewhere(page, "POST", `api/views/${ID}/tab`, { type: "t_libro", slots });
  await openInTree(page, "Libros");
  await page.getByRole("tab", { name: "Con charla" }).click();
  await page.getByRole("button", { name: "Preparar la charla" }).first().click();
  await expect(page.locator(".toast")).toContainText("Automatización sin publicar");
  expect(await runs(page)).toEqual([]);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-170 · one that asks for more than the row by now starts nothing, and says to pick another", async ({
    page,
  }) => {
    await books(page, { prepara: PREPARE.replace(/1$/, "2") });
    await page.getByRole("button", { name: "Páginas", exact: true }).click();
    await page.getByRole("button", { name: /Libros/ }).click();
    await page.getByRole("tab", { name: "Con charla" }).click();
    await page.getByRole("button", { name: "Preparar la charla" }).first().tap();
    await expect(page.locator(".toast")).toContainText("Elige otra en «Huecos»");
    expect(await runs(page)).toEqual([]);
  });
});
