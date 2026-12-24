/**
 * What can go wrong with a page's blocks fed by automations and with a row that starts one (docs/automatizaciones.md
 * §5.11, AU-135 and AU-138, phase F17): no network, another tab, a reload, the keyboard; and the editor's two pieces,
 * a field that asks for a row and «Abrir página» (AU-134). The usual use is page-feeds.spec.ts's.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import {
  panel as adding,
  BEFORE,
  lastDraft,
  openCanvas,
  openStep,
  optionsIn,
  param,
  pick,
  view,
} from "./automations-kit.ts";
import { elsewhere, type FakePage, fault, openApp } from "./fixtures.ts";
import { MOV } from "./money-records.ts";

const TOTAL = "a_01jx8tota5m7n9q2r4t6v8w0y1";
const NOTE = "a_01jx8note5m7n9q2r4t6v8w0y1";
const euros = (value: number) => ({
  as: "number",
  value,
  of: { key: "a", name: "Importe", type: "money", measure: "sum", unit: "EUR" },
});
const auto = (id: string, name: string, fields: unknown[], over: Record<string, unknown> = {}) => ({
  id,
  name,
  steps: [step("s_inicio", "Disparado por el usuario", "manual", { fields, startFrom: ["page"] })],
  arrows: [],
  places: [{ step: "s_inicio", x: 0, y: 0 }],
  published: { versions: 1 },
  ...over,
});
const total = () =>
  auto(TOTAL, "Total del mes", [{ key: "mes", name: "Mes", type: "text" }], {
    feeds: { "2026-11": euros(25.5), "2026-10": euros(40) },
  });
const noting = () =>
  auto(NOTE, "Apuntar aparte", [
    { key: "gasto", name: "Gasto", type: "row", collection: "movimiento" },
  ]);
const gastos: FakePage = {
  id: "p_gastos",
  title: "Gastos",
  spec: {
    version: 1,
    blocks: [
      { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-11" },
      {
        id: "b_total",
        type: "number",
        title: "Total",
        collection: MOV,
        measure: "count",
        period: "all",
        feed: { flow: TOTAL, inputs: { mes: "$b_mes" } },
      },
      { id: "b_tabla", type: "database", source: MOV, view: { layout: "table" } },
    ],
  },
};
const open = async (page: Page, over: Record<string, unknown> = {}) => {
  const { size = { width: 1440, height: 900 }, ...rest } = over as {
    size?: { width: number; height: number };
  };
  await page.setViewportSize(size);
  await openApp(page, "/?still", {
    money: true,
    pages: [gastos],
    automations: [total(), noting()],
    agent: BEFORE({ flows: [] }),
    ...rest,
  } as never);
};
/** One that a button starts and shows a figure in another block, or opens pages. */
const GO = "a_01jx8goto5m7n9q2r4t6v8w0y1";
const going = (gives: Record<string, unknown>, ...pages: string[]) => {
  const steps = pages.map((p, i) => step(`s_${i}`, `Abrir ${i}`, "pageOpen", { page: p }));
  const all = auto(GO, "Calcular", []);
  return {
    ...all,
    steps: [...all.steps, ...steps],
    arrows: steps.map((s, i) => arrow(i ? `s_${i - 1}` : "s_inicio", s.id)),
    run: {
      gives: { ...gives, steps: Object.fromEntries(pages.map((p, i) => [`s_${i}`, opening(p)])) },
    },
  };
};
const button = { id: "b_ir", type: "action", label: "Calcular ya", does: "flow", flow: GO };
const other = {
  id: "b_otro",
  type: "number",
  title: "Otro",
  collection: MOV,
  measure: "count",
  period: "all",
};
const withBlocks = (...more: Record<string, unknown>[]) =>
  ({
    ...gastos,
    spec: {
      ...(gastos.spec as object),
      blocks: [...(gastos as never as Spec).spec.blocks, ...more],
    },
  }) as FakePage;
interface Spec {
  spec: { blocks: Record<string, unknown>[] };
}
const opening = (page: string) => ({
  state: "done",
  in: { main: 1 },
  out: { main: 1 },
  ms: 5,
  retries: 0,
  failed: 0,
  asked: 0,
  pageOpen: { page, open: true },
});
const named = (id: string, title: string): FakePage => ({
  id,
  title,
  spec: { version: 1, blocks: [{ id: "b_d", type: "text", text: `Dentro de ${title}` }] },
});
const kpi = (page: Page) => page.locator('.blk[data-block="b_total"]');
const back = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const net = (page: Page, off: boolean) =>
  page.evaluate((v) => {
    (window as unknown as { __offline: boolean }).__offline = v;
  }, off);

test("AU-135 · with no network a fed block keeps the last it had and says so; back, it is up to date by itself", async ({
  page,
}) => {
  await open(page);
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
  await net(page, true);
  await page.getByLabel("Mes", { exact: true }).fill("2026-10");
  await expect(kpi(page)).toContainText("Sin conexión: sin datos nuevos.");
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
  await net(page, false);
  await back(page);
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/40,00\s€/, { timeout: 15_000 });
  await expect(kpi(page)).not.toContainText("Sin conexión");
});

test("AU-135 · a control changed in another tab brings its data here, and an automation deleted there is said in the block", async ({
  page,
}) => {
  await open(page, { changes: true });
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
  const { spec } = gastos as unknown as { spec: { blocks: Record<string, unknown>[] } };
  await elsewhere(page, "PUT", "api/pages/p_gastos", {
    spec: {
      ...spec,
      blocks: spec.blocks.map((b) => (b.id === "b_mes" ? { ...b, value: "2026-10" } : b)),
    },
  });
  await back(page);
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/40,00\s€/, { timeout: 15_000 });
  await elsewhere(page, "DELETE", `api/agent/automations/${TOTAL}`);
  await page.getByLabel("Mes", { exact: true }).fill("2026-11");
  await expect(kpi(page)).toContainText("La automatización ya no existe");
});

test("AU-135 · reloaded just after a control changes, the change is kept and the block has its data", async ({
  page,
}) => {
  await open(page, { sharedPages: true });
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
  await page.getByLabel("Mes", { exact: true }).fill("2026-10");
  await page.reload();
  await expect(page.getByLabel("Mes", { exact: true })).toHaveValue("2026-10");
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/40,00\s€/, { timeout: 15_000 });
});

test("AU-138 · with the keyboard: the list of a row's menu takes the focus, and so does what one asks; Esc closes it and the table has it again", async ({
  page,
}) => {
  const note = { key: "nota", name: "Nota", type: "text" };
  const gasto = { key: "gasto", name: "Gasto", type: "row", collection: "movimiento" };
  const withNote = auto("a_01jx8nota5m7n9q2r4t6v8w0y1", "Con nota", [gasto, note]);
  await open(page, { automations: [total(), noting(), withNote] });
  await page.locator('.blk[data-block="b_tabla"] tr[data-row]').first().click({ button: "right" });
  const item = (name: string) => page.getByRole("menuitem", { name });
  // Greyed until the server says which there are.
  await expect(item("Ejecutar automatización…")).toBeEnabled();
  await item("Ejecutar automatización…").focus();
  await page.keyboard.press("Enter");
  await expect(item("Apuntar aparte")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item("Con nota")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Nota", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Ejecutar", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".pop-box")).toHaveCount(0);
  expect(
    await page.evaluate(() => !!document.activeElement?.closest('.blk[data-block="b_tabla"]')),
  ).toBe(true);
});

test("AU-138 · in the editor a field that asks for a row says of which collection, and «Probar» takes one of its rows", async ({
  page,
}) => {
  const draft = { published: undefined };
  await open(page, { automations: [auto(NOTE, "Apuntar aparte", [], draft)] });
  await openCanvas(page, "Apuntar aparte", 1);
  await openStep(page, "s_inicio");
  const fields = param(page, "fields");
  await fields.getByRole("button", { name: /Añadir/ }).click();
  await fields.getByRole("textbox", { name: "Nombre" }).fill("Gasto");
  await expect(fields.getByRole("combobox", { name: "Colección" })).toHaveCount(0);
  await fields.getByRole("combobox", { name: "Tipo" }).selectOption("Fila de una colección");
  await fields.getByRole("combobox", { name: "Colección" }).selectOption({ label: "Movimientos" });
  await expect
    .poll(async () => (await lastDraft(page, NOTE))?.steps[0]?.params.fields)
    .toMatchObject([{ name: "Gasto", type: "row", collection: "movimiento" }]);
  await page.keyboard.press("Escape");
  if (await view(page).count()) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Probar", exact: true }).first().click();
  const row = page.locator(".auto-trial-box").getByRole("combobox", { name: "Gasto" });
  await expect.poll(async () => (await optionsIn(row)).length).toBeGreaterThan(1);
  await row.selectOption({ index: 1 });
  await expect(row).not.toHaveValue("");
});

test("AU-134 · «Abrir página» chooses a page by its name, and its card says it", async ({
  page,
}) => {
  const draft = { published: undefined };
  await open(page, { automations: [auto(NOTE, "Ir a los gastos", [], draft)] });
  await openCanvas(page, "Ir a los gastos", 1);
  await page.locator(".auto-card").first().hover();
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(adding(page).getByText("Abrir página")).toBeVisible();
  await pick(page, "Abrir página");
  const which = param(page, "page").getByRole("combobox");
  await expect.poll(() => optionsIn(which)).toContain("Gastos");
  await which.selectOption({ label: "Gastos" });
  await expect
    .poll(async () => (await lastDraft(page, NOTE))?.steps.at(-1)?.params)
    .toEqual({ page: "p_gastos" });
  await page.keyboard.press("Escape");
  if (await view(page).count()) await page.keyboard.press("Escape");
  await expect(page.locator(".auto-card").last()).toContainText("Gastos");
});

test("AU-134 · AU-135 · what a button shows in another block is painted though what feeds the first never answers", async ({
  page,
}) => {
  await open(page, {
    pages: [withBlocks(button, other)],
    automations: [total(), going({ shows: [{ block: "b_otro", content: euros(7) }] })],
  });
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
  await fault(page, { on: "POST api/pages/p_gastos/feed", cutAfter: 20_000 });
  await page.getByRole("button", { name: "Calcular ya" }).click();
  await expect(page.locator('.blk[data-block="b_otro"] .kpi-value')).toHaveText(/7,00\s€/, {
    timeout: 10_000,
  });
  await expect(kpi(page).locator(".kpi-value")).toHaveText(/25,50\s€/);
});

test("AU-135 · on a device that is not his own a fed block says so", async ({ page }) => {
  await open(page, { sharedDevice: true });
  await expect(kpi(page)).toContainText("Solo se actualiza en tus equipos personales.");
});

test("AU-130 · a button's name emptied stays the one it had until another is written, and Undo brings the first back", async ({
  page,
}) => {
  await open(page, { pages: [withBlocks(button)], automations: [total(), going({})] });
  const pressed = page.locator('.blk[data-block="b_ir"]');
  await pressed.hover();
  await pressed.getByRole("button", { name: /^Mover o modificar/ }).click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  const name = page.locator(".side-panel .block-name input");
  await name.fill("");
  await expect(name).toHaveValue("");
  await expect(pressed).toContainText("Calcular ya");
  await name.blur();
  await expect(name).toHaveValue("Calcular ya");
  await name.fill("Hazlo");
  await expect(pressed).toContainText("Hazlo");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(pressed).toContainText("Calcular ya");
});

test("AU-134 · «Abrir página» of two opens the last, and not from under what he is writing", async ({
  page,
}) => {
  const both = going({}, "p_uno", "p_dos");
  await open(page, {
    pages: [
      withBlocks(button, { id: "b_num", type: "control", name: "Tope", kind: "number" }),
      named("p_uno", "Uno"),
      named("p_dos", "Dos"),
    ],
    automations: [total(), both],
  });
  await page.getByRole("button", { name: "Calcular ya" }).click();
  await page.getByLabel("Tope", { exact: true }).pressSequentially("12");
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Página preparada: «Dos»");
  await expect(page.getByLabel("Tope", { exact: true })).toHaveValue("12");
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(page.locator(".doc")).toContainText("Dentro de Dos");
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-134 · «Abrir página» opens it with a finger too", async ({ page }) => {
    await open(page, {
      pages: [withBlocks(button), named("p_uno", "Uno")],
      automations: [total(), going({}, "p_uno")],
      size: { width: 360, height: 740 },
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    await page.getByRole("button", { name: "Calcular ya" }).tap();
    await expect(page.getByText("Dentro de Uno")).toBeVisible();
  });
});
