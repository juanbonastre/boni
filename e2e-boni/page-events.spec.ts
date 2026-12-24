/**
 * What a page starts by itself (docs/automatizaciones.md AU-116, phase F17), as the owner uses it: he changes the month and
 * the chart is drawn again, or opens the page and it is there; an automation reads and puts the values of its controls.
 * What starts nothing, however it is asked, is apps/server/src/automations/pages.test.ts's; here, what is seen and sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import {
  panel as adding,
  BEFORE,
  card,
  lastDraft,
  openCanvas,
  openStep,
  optionsIn,
  param,
  pick,
  salida,
  view,
} from "./automations-kit.ts";
import {
  elsewhere,
  type FakePage,
  type FakeRun,
  fault,
  inBrowser,
  openApp,
  recorded,
} from "./fixtures.ts";
import { CATS, F, MOV } from "./money-records.ts";

const [COFFEE, SUPER] = CATS.map(([id]) => id) as [string, string];
const DRAW = "a_01jx8draw5m7n9q2r4t6v8w0y1";
const MINUTE = 60_000;
const SAVES = "a_01jx8save5m7n9q2r4t6v8w0y1";
const asks = { fields: [{ key: "mes", name: "Mes", type: "text" }], startFrom: ["page"] };
const chart = {
  as: "chart",
  points: [{ label: "Fijo", value: 20 }],
  label: { key: "kind", name: "Tipo", type: "select" },
  value: { key: "sum_amount", name: "Importe", type: "money", measure: "sum", unit: "EUR" },
};
const starts = (flow: string, more = {}) => ({ flow, inputs: { mes: "$b_mes" }, ...more });
/** His page: a month, a category and a text to look for, and the chart an automation draws. */
const gastos = (
  onChange?: Record<string, unknown>,
  onOpen?: Record<string, unknown>,
): FakePage => ({
  id: "p_gastos",
  title: "Gastos",
  spec: {
    version: 1,
    ...(onOpen ? { onOpen } : {}),
    blocks: [
      {
        id: "b_mes",
        type: "control",
        name: "Mes",
        kind: "month",
        value: "2026-11",
        ...(onChange ? { onChange } : {}),
      },
      {
        id: "b_cat",
        type: "control",
        name: "Categoría",
        kind: "option",
        collection: MOV,
        field: F.category,
        value: COFFEE,
      },
      {
        id: "b_grafica",
        type: "graph",
        title: "Gasto por tipo",
        collection: MOV,
        measure: "count",
        groupBy: F.account,
        period: "all",
        shape: "bar",
      },
    ],
  },
});
const automation = (
  id: string,
  name: string,
  second: ReturnType<typeof step>,
  gives: Partial<FakeRun>,
  over: Record<string, unknown> = {},
) => ({
  id,
  name,
  updated: 1761900000000,
  steps: [step("s_inicio", "Disparado por el usuario", "manual", asks), second],
  arrows: [arrow("s_inicio", second.id)],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: second.id, x: 300, y: 0 },
  ],
  published: { versions: 1 },
  run: { gives },
  ...over,
});
const drawing = (gives: Partial<FakeRun> = {}, over: Record<string, unknown> = {}) =>
  automation(
    DRAW,
    "Dibujar el mes",
    step("s_01jmostrar", "Mostrar en un bloque", "pageShow", {
      page: "p_gastos",
      block: "b_grafica",
      as: "chart",
    }),
    { shows: [{ block: "b_grafica", content: chart }], ...gives },
    over,
  );
const putting = (over: Record<string, unknown> = {}) =>
  automation(
    DRAW,
    "Ir al súper",
    step("s_01jponer", "Poner valor", "pageSet", {
      page: "p_gastos",
      control: "b_mes",
      value: "2026-12",
    }),
    { sets: [{ block: "b_mes", value: "2026-12" }] },
    over,
  );
const saving = () =>
  automation(
    SAVES,
    "Apuntar el mes",
    step("s_01jcrear", "Crear una fila", "collection", { action: "create", collection: "libros" }),
    {
      line: {
        writes: [{ collection: "libros", name: "Libros", action: "create", n: 1 }],
        asked: [],
      },
    } as Partial<FakeRun>,
  );
const open = (page: Page, over: Record<string, unknown> = {}) =>
  openApp(page, "/?still", {
    money: true,
    pages: [gastos(starts(DRAW))],
    automations: [drawing(), saving()],
    agent: BEFORE({ flows: [] }),
    ...over,
  } as never);
const block = (page: Page, id: string) => page.locator(`.blk[data-block="${id}"]`);
const pressed = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __pressed?: string[] }).__pressed ?? []).map((x) => JSON.parse(x)),
  );
const month = (page: Page) => block(page, "b_mes").locator("input");
/** Long enough for anything that waits to have started. */
const quiet = (page: Page) => page.waitForTimeout(1_500);
async function settings(page: Page, id: string) {
  await block(page, id).hover();
  await block(page, id)
    .getByRole("button", { name: /^Mover o modificar/ })
    .click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  return page.locator(".side-panel");
}
const lastSpec = async (page: Page) => {
  const last = (await recorded(page)).requests
    .filter((r) => r.startsWith("PUT api/pages/p_gastos "))
    .at(-1);
  return last ? JSON.parse(last.split(" ").slice(2).join(" ")).spec : undefined;
};

test("AU-116 · changing a control starts its automation once his hand is still, with the last value, and the control is used meanwhile", async ({
  page,
}) => {
  await open(page);
  for (const m of ["2026-10", "2026-09", "2026-08"]) await month(page).fill(m);
  await expect(block(page, "b_mes").locator(".control-field")).toHaveAttribute("aria-busy", "true");
  await expect(month(page)).toBeEnabled();
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo");
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  expect(await pressed(page)).toEqual([
    { event: "change", button: "b_mes", fields: { mes: "2026-08" } },
  ]);
  // Seen in the page, so nothing else says it.
  await expect(page.locator(".toast")).toHaveCount(0);
  // Changed and put back, or another control: nothing starts.
  await month(page).fill("2026-07");
  await month(page).fill("2026-08");
  await page.getByLabel("Categoría", { exact: true }).selectOption(SUPER);
  await quiet(page);
  expect(await pressed(page)).toHaveLength(1);
});

test("AU-116 · changes made while it runs start it once more at its end, and an undo starts nothing", async ({
  page,
}) => {
  await open(page);
  await month(page).fill("2026-10");
  await expect.poll(() => pressed(page)).toHaveLength(1);
  await month(page).fill("2026-09");
  await quiet(page);
  await month(page).fill("2026-08");
  await expect.poll(() => pressed(page), { timeout: 15_000 }).toHaveLength(2);
  expect((await pressed(page))[1].fields).toEqual({ mes: "2026-08" });
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0, {
    timeout: 15_000,
  });
  await page.locator(".page-title, h1").first().click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(month(page)).toHaveValue("2026-09");
  await quiet(page);
  expect(await pressed(page)).toHaveLength(2);
});

test("AU-116 · AU-134 · an automation that puts a value in the control that started it is seen in the page and does not start itself", async ({
  page,
}) => {
  await open(page, { automations: [putting()] });
  await month(page).fill("2026-10");
  await expect(month(page)).toHaveValue("2026-12", { timeout: 15_000 });
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  await quiet(page);
  expect(await pressed(page)).toHaveLength(1);
  // His next change is made on that page, and is kept.
  await month(page).fill("2026-10");
  await expect.poll(() => pressed(page)).toHaveLength(2);
});

test("AU-116 · opening the page starts what it says, once; reading it again or being elsewhere starts nothing", async ({
  page,
}) => {
  await open(page, {
    pages: [
      gastos(undefined, starts(DRAW)),
      { id: "p_otra", title: "Otra", spec: { version: 1, blocks: [] } },
    ],
  });
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo", {
    timeout: 15_000,
  });
  expect(await pressed(page)).toEqual([{ event: "open", fields: { mes: "2026-11" } }]);
  await month(page).fill("2026-10");
  await quiet(page);
  expect(await pressed(page)).toHaveLength(1);
  await expect(page.locator(".toast")).toHaveCount(0);
  const side = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  await side.getByText("Otra", { exact: true }).click();
  await expect(page.locator(".doc-title, .title").first()).toContainText("Otra");
  await quiet(page);
  expect(await pressed(page)).toHaveLength(1);
  await side.getByText("Gastos", { exact: true }).click();
  await expect.poll(() => pressed(page)).toHaveLength(2);
});

test("AU-116 · a page shown as the device kept it, which another device made to start something since, starts it once read, and once (task 263)", async ({
  page,
}) => {
  await open(page, {
    pages: [gastos(undefined, starts(DRAW))],
    files: {
      "last-page.json": JSON.stringify({ page: gastos() }),
      "pages.json": JSON.stringify({ pages: [{ id: "p_gastos", title: "Gastos" }] }),
    },
  });
  await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo", {
    timeout: 15_000,
  });
  await quiet(page);
  expect(await pressed(page)).toEqual([{ event: "open", fields: { mes: "2026-11" } }]);
});

test("AU-116 · with no connection a page opened as the device has it starts nothing; once back, it starts what was set elsewhere meanwhile (task 263)", async ({
  page,
}) => {
  const network = async (on: boolean) => {
    await page.evaluate((off) => {
      (window as unknown as { __offline: boolean }).__offline = off;
    }, !on);
    await page.context().setOffline(!on);
  };
  await inBrowser(page);
  await open(page, {
    pages: [gastos(), { id: "p_otra", title: "Otra", spec: { version: 1, blocks: [] } }],
  });
  const side = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  await expect(month(page)).toHaveValue("2026-11");
  await side.getByText("Otra", { exact: true }).click();
  await expect(month(page)).toHaveCount(0);
  const { spec } = gastos(undefined, starts(DRAW));
  await elsewhere(page, "PUT", "api/pages/p_gastos", { spec });
  await network(false);
  await side.getByText("Gastos", { exact: true }).click();
  await expect(month(page)).toHaveValue("2026-11");
  await quiet(page);
  expect(await pressed(page)).toEqual([]);
  await network(true);
  await expect.poll(() => pressed(page), { timeout: 15_000 }).toHaveLength(1);
  await quiet(page);
  expect(await pressed(page)).toEqual([{ event: "open", fields: { mes: "2026-11" } }]);
});

test("AU-116 · «Al abrir» he sets himself on a page shown as the device has it starts nothing once the server's copy is read (task 275)", async ({
  page,
}) => {
  const network = async (on: boolean) => {
    await page.evaluate((off) => {
      (window as unknown as { __offline: boolean }).__offline = off;
    }, !on);
    await page.context().setOffline(!on);
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await inBrowser(page);
  await open(page, {
    pages: [gastos(), { id: "p_otra", title: "Otra", spec: { version: 1, blocks: [] } }],
  });
  const side = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  const panel = page.locator(".side-panel");
  const which = panel.getByRole("combobox", { name: "Iniciar una automatización" });
  const opening = async () => {
    await page.getByRole("button", { name: "Más opciones", exact: true }).click();
    await page.getByRole("menuitem", { name: "Al abrir" }).click();
  };
  // Looked at with the network, so the app knows what may be started.
  await opening();
  await expect(which.locator("option", { hasText: "Dibujar el mes" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await side.getByText("Otra", { exact: true }).click();
  await expect(month(page)).toHaveCount(0);
  await network(false);
  await side.getByText("Gastos", { exact: true }).click();
  await expect(month(page)).toHaveValue("2026-11");
  await opening();
  await which.selectOption({ label: "Dibujar el mes" });
  await network(true);
  await expect
    .poll(async () => (await lastSpec(page))?.onOpen?.flow, { timeout: 15_000 })
    .toBe(DRAW);
  await quiet(page);
  expect(await pressed(page)).toEqual([]);
  await expect(which.locator("option:checked")).toHaveText("Dibujar el mes");
});

test("AU-116 · a control's panel sets what it starts, fills it from the page, and one that changes his data starts only once ticked", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos()] });
  const side = await settings(page, "b_mes");
  await expect(side.getByRole("heading", { name: "Al cambiar" })).toBeVisible();
  const which = side.getByRole("combobox", { name: "Iniciar una automatización" });
  await expect(which.locator("option:checked")).toHaveText("Ninguna");
  await which.selectOption({ label: "Dibujar el mes" });
  await expect(side.getByRole("combobox", { name: "Mes" })).toHaveValue("$b_mes");
  await expect(side.locator(".acts-on li")).toHaveText(["Gasto por tipo"]);
  await expect(block(page, "b_grafica")).toHaveClass(/acted-on/);
  await expect(side.getByRole("checkbox")).toHaveCount(0);
  await which.selectOption({ label: "Apuntar el mes" });
  await expect(side).toContainText("Esta automatización cambia tus datos.");
  const tick = side.getByRole("checkbox", { name: "Iniciarla sin que yo pulse nada" });
  await expect(tick).not.toBeChecked();
  await month(page).fill("2026-10");
  await expect(page.locator(".toast")).toContainText("No se inicia sola");
  expect(await pressed(page)).toEqual([]);
  await side.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(side).toHaveCount(0);
  // «Ver» goes to where it is ticked.
  await page.locator(".toast").getByRole("button", { name: "Ver" }).click();
  await tick.check();
  await expect
    .poll(async () => (await lastSpec(page))?.blocks[0].onChange)
    .toEqual({ flow: SAVES, inputs: { mes: "$b_mes" }, acts: true });
  await month(page).fill("2026-09");
  await expect.poll(() => pressed(page)).toHaveLength(1);
  // It wrote: that is said, with whose it was.
  await expect(page.locator(".toast")).toContainText("Mes: Creó 1 fila en Libros", {
    timeout: 15_000,
  });
  // Another automation takes the word away: it was given for that one.
  await which.selectOption({ label: "Dibujar el mes" });
  await expect.poll(async () => (await lastSpec(page))?.blocks[0].onChange.acts).toBeUndefined();
  await which.selectOption({ label: "Ninguna" });
  await expect.poll(async () => (await lastSpec(page))?.blocks[0].onChange).toBeUndefined();
});

test("AU-116 · «Al abrir» is set from the page's menu; setting it starts nothing, Ctrl+Z takes it off, and the editor says who starts it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("menuitem", { name: "Al abrir" }).click();
  const side = page.locator(".side-panel");
  await expect(side.getByRole("heading", { name: "Al abrir" })).toBeVisible();
  const which = side.getByRole("combobox", { name: "Iniciar una automatización" });
  await expect(which).toBeFocused();
  await which.selectOption({ label: "Dibujar el mes" });
  await expect
    .poll(async () => (await lastSpec(page))?.onOpen)
    .toEqual({ flow: DRAW, inputs: { mes: "$b_mes" } });
  await expect(block(page, "b_grafica")).toHaveClass(/acted-on/);
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await lastSpec(page))?.onOpen).toBeUndefined();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await lastSpec(page))?.onOpen?.flow).toBe(DRAW);
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("menuitem", { name: "Al abrir" }).click();
  // The page's width is another thing of the page: it keeps this one.
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Ancho completo" }).click();
  await expect.poll(async () => (await lastSpec(page))?.full).toBe(true);
  expect((await lastSpec(page)).onOpen.flow).toBe(DRAW);
  await quiet(page);
  expect(await pressed(page)).toEqual([]);
  await side.getByRole("button", { name: "Abrir", exact: true }).click();
  await openStep(page, "s_inicio");
  const from = param(page, "startFrom");
  await expect(from.getByRole("button", { name: "Al abrir «Gastos»" })).toBeVisible();
  await from.getByRole("button", { name: "Control «Mes» de «Gastos»" }).click();
  await expect(month(page)).toBeVisible();
});

test("AU-116 · what the server refuses and what never leaves is said once, and the change is kept", async ({
  page,
}) => {
  await open(page);
  const toast = page.locator(".toast");
  await fault(page, { on: "POST api/agent/press", status: 429, error: "too-often" });
  await month(page).fill("2026-10");
  await expect(toast).toContainText("Demasiados inicios seguidos");
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  await fault(page, null);
  await expect(month(page)).toHaveValue("2026-10");
  // With no connection it is kept too, on this device, and nothing starts when it comes back.
  const net = (off: boolean) =>
    page.evaluate((v) => {
      (window as unknown as { __offline: boolean }).__offline = v;
    }, off);
  await net(true);
  await month(page).fill("2026-09");
  await expect(toast).toContainText("«Mes»: sin guardar, así que no ha iniciado su automatización");
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  await quiet(page);
  await net(false);
  await quiet(page);
  await expect(month(page)).toHaveValue("2026-09");
  expect(await pressed(page)).toEqual([]);
});

test("AU-116 · a control changed in another tab is seen here and starts nothing; an automation deleted there is said here", async ({
  page,
}) => {
  await open(page, { changes: true });
  await expect(month(page)).toHaveValue("2026-11");
  const { spec } = gastos(starts(DRAW)) as { spec: { blocks: Record<string, unknown>[] } };
  await elsewhere(page, "PUT", "api/pages/p_gastos", {
    spec: {
      ...spec,
      blocks: spec.blocks.map((b) => (b.id === "b_mes" ? { ...b, value: "2026-05" } : b)),
    },
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(month(page)).toHaveValue("2026-05", { timeout: 15_000 });
  await quiet(page);
  expect(await pressed(page)).toEqual([]);
  await elsewhere(page, "DELETE", `api/agent/automations/${DRAW}`);
  await month(page).fill("2026-06");
  await expect(page.locator(".toast")).toContainText("La automatización ya no existe");
  await expect(month(page)).toHaveValue("2026-06");
  expect(await pressed(page)).toEqual([]);
});

test("AU-116 · reloaded before it starts, the change and what the panel set are kept, and nothing starts until he changes it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { sharedPages: true, pages: [gastos()] });
  const side = await settings(page, "b_mes");
  const which = side.getByRole("combobox", { name: "Iniciar una automatización" });
  await which.selectOption({ label: "Dibujar el mes" });
  await month(page).fill("2026-10");
  await page.reload();
  await expect(month(page)).toHaveValue("2026-10");
  await quiet(page);
  expect(await pressed(page)).toEqual([]);
  await settings(page, "b_mes");
  await expect(which.locator("option:checked")).toHaveText("Dibujar el mes");
  await month(page).fill("2026-09");
  await expect.poll(() => pressed(page)).toHaveLength(1);
  // And what the page starts as it opens, reloaded right after choosing it.
  const opening = async () => {
    await page.getByRole("button", { name: "Más opciones", exact: true }).click();
    await page.getByRole("menuitem", { name: "Al abrir" }).click();
  };
  await opening();
  await which.selectOption({ label: "Dibujar el mes" });
  await page.reload();
  await opening();
  await expect(which.locator("option:checked")).toHaveText("Dibujar el mes");
});

test("AU-116 · with the keyboard: Tab goes from the automation to its word, Esc closes the panel with what was set, and Ctrl+Z takes it off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos()] });
  const side = await settings(page, "b_mes");
  const which = side.getByRole("combobox", { name: "Iniciar una automatización" });
  await which.selectOption({ label: "Apuntar el mes" });
  await which.focus();
  await page.keyboard.press("Tab");
  await expect(side.getByRole("checkbox")).toBeFocused();
  await page.keyboard.press("Space");
  await expect
    .poll(async () => (await lastSpec(page))?.blocks[0].onChange)
    .toEqual({ flow: SAVES, inputs: { mes: "$b_mes" }, acts: true });
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await expect(page.locator(".acted-on")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await lastSpec(page))?.blocks[0].onChange)
    .toEqual({ flow: SAVES, inputs: { mes: "$b_mes" } });
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await lastSpec(page))?.blocks[0].onChange).toBeUndefined();
});

test("AU-116 · emptying a control starts it with everything; one that already runs from elsewhere is waited for, and starts after", async ({
  page,
}) => {
  await open(page);
  await month(page).fill("");
  await expect.poll(() => pressed(page)).toHaveLength(1);
  expect((await pressed(page))[0].fields).toEqual({ mes: null });
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0, {
    timeout: 15_000,
  });
  // Another window's, under way.
  await elsewhere(page, "POST", "api/agent/press", {
    page: "p_gastos",
    block: "b_mes",
    event: "change",
  });
  await month(page).fill("2026-10");
  await expect.poll(() => pressed(page), { timeout: 15_000 }).toHaveLength(3);
  expect((await pressed(page))[2].fields).toEqual({ mes: "2026-10" });
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("AU-116 · with a server that never answers a change says it and its control stops waiting; a page that opens says nothing, nor on another's device", async ({
  page,
}) => {
  await open(page);
  await fault(page, { on: "POST api/agent/press", cutAfter: 800 });
  await month(page).fill("2026-10");
  await expect(block(page, "b_mes").locator(".control-field")).toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  await expect(month(page)).toHaveValue("2026-10");
  const opens = { pages: [gastos(undefined, starts(SAVES))] };
  for (const shared of [false, true]) {
    const other = await page.context().newPage();
    await open(other, { ...opens, ...(shared ? { sharedDevice: true } : {}) });
    if (!shared) await fault(other, { on: "POST api/agent/press", cutAfter: 300 });
    await expect(month(other)).toHaveValue("2026-11");
    await quiet(other);
    await expect(other.locator(".toast")).toHaveCount(0);
    await other.close();
  }
});

test("AU-116 · AU-134 · what he is writing in a control stays as an automation puts another value in it, and is kept as he leaves it", async ({
  page,
}) => {
  const p = gastos();
  const { blocks } = p.spec as { blocks: Record<string, unknown>[] };
  const text = {
    id: "b_busca",
    type: "control",
    name: "Busca",
    kind: "text",
    onChange: starts(DRAW),
  };
  await open(page, {
    pages: [{ ...p, spec: { version: 1, blocks: [text, ...blocks] } }],
    automations: [putting({ run: { gives: { sets: [{ block: "b_busca", value: "Ana" }] } } })],
  });
  const box = block(page, "b_busca").locator("input");
  await box.fill("ana");
  await box.press("Enter");
  await expect.poll(() => pressed(page)).toHaveLength(1);
  await box.fill("ana maría");
  const busy = page.locator('.control-field[aria-busy="true"]');
  await expect(busy).toHaveCount(0, { timeout: 15_000 });
  await expect(box).toHaveValue("ana maría");
  await box.press("Enter");
  await expect
    .poll(async () => (await lastSpec(page))?.blocks[0].value, { timeout: 15_000 })
    .toBe("ana maría");
});

test("AU-133 · «Nueva automatización» of a control and of the page's opening is made from the page and starts from there", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos()] });
  const side = await settings(page, "b_mes");
  await side.getByRole("button", { name: "Nueva automatización" }).click();
  const name = page.getByRole("textbox", { name: "Nombre de la automatización" });
  await expect(name).toHaveValue("Mes");
  const onChange = (await lastSpec(page)).blocks[0].onChange;
  expect(onChange.flow).toMatch(/^a_/);
  expect(Object.values(onChange.inputs)).toEqual(["$b_mes", "$b_cat"]);
  expect(onChange).not.toHaveProperty("acts");
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByText("Gastos", { exact: true })
    .click();
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("menuitem", { name: "Al abrir" }).click();
  await side.getByRole("button", { name: "Nueva automatización" }).click();
  await expect(name).toHaveValue("Gastos");
  expect((await lastSpec(page)).onOpen.flow).not.toBe(onChange.flow);
});

test("AU-116 · what the server does not save of the panels stays set here, and is said", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos()] });
  const side = await settings(page, "b_mes");
  await fault(page, { on: "PUT api/pages/p_gastos", status: 500, error: "disk" });
  const which = side.getByRole("combobox", { name: "Iniciar una automatización" });
  await which.selectOption({ label: "Dibujar el mes" });
  await expect(page.locator(".toast")).toBeVisible();
  await expect(which.locator("option:checked")).toHaveText("Dibujar el mes");
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("menuitem", { name: "Al abrir" }).click();
  await which.selectOption({ label: "Dibujar el mes" });
  await expect(which.locator("option:checked")).toHaveText("Dibujar el mes");
  await fault(page, null);
  await month(page).fill("2026-10");
  await expect.poll(async () => (await lastSpec(page))?.onOpen?.flow).toBe(DRAW);
  expect((await lastSpec(page)).blocks[0].onChange.flow).toBe(DRAW);
});

test("AU-116 · AU-134 · «Ejecuciones» says the control and the opening that started each run, what it put and why it stayed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const from = (event: string, button: string) => ({
    page: "p_gastos",
    title: "Gastos",
    block: event === "open" ? "" : "b_mes",
    button,
    event,
  });
  const ran = { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 1, retries: 0, failed: 0 };
  const run = (id: string, minutes: number, more: Partial<FakeRun>) =>
    ({
      id,
      at: Date.now() - MINUTE * minutes,
      version: 1,
      steps: { s_inicio: ran, s_01jponer: ran },
      ...more,
    }) as FakeRun;
  await open(page, {
    automations: [
      putting({
        runs: [
          run("r_01jcambio0001", 1, {
            page: from("change", "Mes"),
            sets: [{ block: "b_mes", value: "2026-12" }],
          }),
          run("r_01jabrir00001", 2, {
            page: from("open", "Gastos"),
            sets: [{ block: "b_mes", value: "2026-10", kept: true }],
          }),
        ],
      }),
    ],
  });
  await openCanvas(page, "Ir al súper", 2);
  await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(page.getByText("Control «Mes» de «Gastos»").first()).toBeVisible();
  await page.locator(".auto-runs-item").filter({ hasText: "Al abrir «Gastos»" }).click();
  await card(page, "s_01jponer").click();
  await expect(
    page.getByRole("region", { name: "«Mes» se quedó como lo cambiaste" }),
  ).toBeVisible();
});

test("AU-116 · with its automation turned off a control goes on being one, and says nothing", async ({
  page,
}) => {
  await open(page, { automations: [drawing({}, { published: { versions: 1, enabled: false } })] });
  await month(page).fill("2026-10");
  await quiet(page);
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(page.locator('.control-field[aria-busy="true"]')).toHaveCount(0);
  await expect.poll(async () => (await lastSpec(page))?.blocks[0].value).toBe("2026-10");
});

test("AU-130 · AU-134 · «Poner valor» chooses a page, one of its controls by name and a value as the page gives it; «Leer valores», a page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, {
    automations: [
      drawing(
        {},
        {
          steps: [step("s_inicio", "Disparado por el usuario", "manual", asks)],
          arrows: [],
          places: [{ step: "s_inicio", x: 0, y: 0 }],
          published: undefined,
        },
      ),
    ],
  });
  await openCanvas(page, "Dibujar el mes", 1);
  await page.locator(".auto-card").first().hover();
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(adding(page).getByText("Leer valores")).toBeVisible();
  await pick(page, "Poner valor");
  const control = param(page, "control").getByRole("combobox");
  await expect(control).toBeDisabled();
  await param(page, "page").getByRole("combobox").selectOption({ label: "Gastos" });
  await expect.poll(() => optionsIn(control)).toEqual(["Elegir…", "Mes", "Categoría"]);
  await control.selectOption({ label: "Categoría" });
  await param(page, "value").getByRole("combobox").selectOption({ label: "comida/super" });
  await expect
    .poll(async () => (await lastDraft(page, DRAW))?.steps.at(-1)?.params)
    .toEqual({ page: "p_gastos", control: "b_cat", value: SUPER });
  await page.keyboard.press("Escape");
  if (await view(page).count()) await page.keyboard.press("Escape");
  await expect(page.locator(".auto-card").last()).toContainText(
    "Gastos · Categoría · comida/super",
  );
});

test("AU-134 · a test of «Poner valor» says what it would put, and puts nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const said = (more: Record<string, unknown>) => ({
    page: "p_gastos",
    control: "b_mes",
    held: "2026-12",
    said: "2026-12",
    ...more,
  });
  await open(page, {
    automations: [
      putting({
        test: {
          steps: {
            s_inicio: { state: "done", rows: {} },
            s_01jponer: { state: "done", rows: {}, pageSet: said({ set: false }) },
          },
          kept: Date.now(),
        },
      }),
    ],
  });
  await openCanvas(page, "Ir al súper", 2);
  await openStep(page, "s_01jponer");
  await expect(salida(page).getByRole("region", { name: "Pondría en «Mes»" })).toContainText(
    "2026-12",
  );
});

test("AU-116 · with a server that does not know it, nothing of it is offered and a control is as it was; and in English", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [gastos()], beforeEvents: true });
  const side = await settings(page, "b_mes");
  await expect(side.getByRole("textbox", { name: "Nombre" })).toBeVisible();
  await expect(side.getByRole("heading", { name: "Al cambiar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "Ancho completo" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Al abrir" })).toHaveCount(0);
});

test("AU-116 · all of it in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { language: "en", pages: [gastos(starts(SAVES))] });
  await month(page).fill("2026-10");
  await expect(page.locator(".toast")).toContainText("It does not start by itself");
  // «See» goes to where it is ticked.
  await page.locator(".toast").getByRole("button", { name: "See" }).click();
  await expect(
    page.locator(".side-panel").getByRole("heading", { name: "On change" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "More options", exact: true }).click();
  await page.getByRole("menuitem", { name: "On opening" }).click();
  const side = page.locator(".side-panel");
  await side
    .getByRole("combobox", { name: "Start an automation" })
    .selectOption({ label: "Apuntar el mes" });
  await expect(side).toContainText("This automation changes your data.");
  await expect(
    side.getByRole("checkbox", { name: "Start it without me pressing anything" }),
  ).not.toBeChecked();
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-116 · a control changed with a finger starts it, and «Al abrir» is set from the page's sheet", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.locator(".m-tabs, nav").getByText("Páginas").first().tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    await month(page).fill("2026-10");
    await expect(block(page, "b_grafica").locator(".blk-shown")).toContainText("Fijo", {
      timeout: 15_000,
    });
    await page.locator(".m-top").getByRole("button", { name: "Más", exact: true }).last().tap();
    await page.getByText("Al abrir", { exact: true }).tap();
    const sheet = page.getByRole("dialog", { name: "Al abrir" });
    await sheet
      .getByRole("combobox", { name: "Iniciar una automatización" })
      .selectOption({ label: "Dibujar el mes" });
    await expect.poll(async () => (await lastSpec(page))?.onOpen?.flow).toBe(DRAW);
    const field = sheet.getByRole("combobox", { name: "Iniciar una automatización" });
    expect((await field.boundingBox())?.x).toBeGreaterThanOrEqual(12);
  });

  test("AU-74 · AU-134 · «Poner valor» is there to read with a finger, and nothing of it can be changed", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, { automations: [putting()] });
    await page.locator(".m-tabs, nav").getByText("Páginas").first().tap();
    await page.getByText("Automatizaciones", { exact: true }).first().tap();
    await page.getByText("Ir al súper", { exact: true }).first().tap();
    await card(page, "s_01jponer").tap();
    await expect(param(page, "control").getByRole("combobox")).toBeDisabled();
    await expect(param(page, "control").locator("option:checked")).toHaveText("Mes");
  });
});
