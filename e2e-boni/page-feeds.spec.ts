/**
 * The rest of a page connected to the automations (docs/automatizaciones.md §5.11, phase F17), as the owner uses it: a
 * block that takes its data from an automation (AU-135), a table's row that starts one (AU-138), «Abrir página» (AU-134)
 * and a block's name (AU-130). What the server decides is apps/server/src/automations/pages.test.ts's; here, what is seen
 * and what is sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import { BEFORE } from "./automations-kit.ts";
import { elsewhere, emit, type FakePage, fault, openApp, recorded } from "./fixtures.ts";
import { F, MOV } from "./money-records.ts";

/** The market of today, among the first the table shows. */
const MOVEMENT = "e_01m6mv000001";

const TOTAL = "a_01jx8tota5m7n9q2r4t6v8w0y1";
const CALC = "a_01jx8calc5m7n9q2r4t6v8w0y1";
const NOTE = "a_01jx8note5m7n9q2r4t6v8w0y1";
const GO = "a_01jx8goto5m7n9q2r4t6v8w0y1";
const month = { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-11" };
const number = {
  id: "b_total",
  type: "number",
  title: "Total",
  collection: MOV,
  measure: "count",
  period: "all",
};
const graph = {
  id: "b_grafica",
  type: "graph",
  title: "Por cuenta",
  collection: MOV,
  measure: "count",
  groupBy: F.account,
  period: "all",
  shape: "bar",
};
const table = { id: "b_tabla", type: "database", source: MOV, view: { layout: "table" } };
const feed = { flow: TOTAL, inputs: { mes: "$b_mes" } };
const spending = (...blocks: Record<string, unknown>[]): FakePage => ({
  id: "p_gastos",
  title: "Gastos",
  spec: { version: 1, blocks: [month, ...blocks] },
});
const euros = (value: number) => ({
  as: "number",
  value,
  of: { key: "a", name: "Importe", type: "money", measure: "sum", unit: "EUR" },
});
const auto = (
  id: string,
  name: string,
  fields: Record<string, unknown>[],
  steps: ReturnType<typeof step>[],
  over: Record<string, unknown> = {},
) => ({
  id,
  name,
  updated: 1761900000000,
  steps: [step("s_inicio", "Inicio", "manual", { fields, startFrom: ["page"] }), ...steps],
  arrows: steps.map((s, i) => arrow(i ? (steps[i - 1]?.id as string) : "s_inicio", s.id)),
  published: { versions: 1 },
  ...over,
});
const mes = { key: "mes", name: "Mes", type: "text" };
const total = (over: Record<string, unknown> = {}) =>
  auto(
    TOTAL,
    "Total del mes",
    [mes],
    [step("s_buscar", "Buscar", "collection", { action: "find", collection: "movimiento" })],
    { feeds: { "2026-11": euros(25.5), "": euros(40) }, ...over },
  );
/** One that shows something in the graph: no block takes its data from it. */
const calc = () =>
  auto(
    CALC,
    "Gasto por tipo",
    [mes],
    [
      step("s_mostrar", "Mostrar", "pageShow", {
        page: "p_gastos",
        block: "b_grafica",
        as: "chart",
      }),
    ],
  );
const open = (page: Page, over: Record<string, unknown> = {}) =>
  openApp(page, "/?still", {
    money: true,
    pages: [spending(number, graph)],
    automations: [total(), calc()],
    agent: BEFORE({ flows: [] }),
    ...over,
  } as never);
const block = (page: Page, id: string) => page.locator(`.blk[data-block="${id}"]`);
const noted = async (page: Page, what: string) =>
  (await page.evaluate((k) => (window as unknown as Record<string, string[]>)[k] ?? [], what)).map(
    (x) => JSON.parse(x),
  );
async function settings(page: Page, id: string) {
  await block(page, id).hover();
  await block(page, id)
    .getByRole("button", { name: /^Mover o modificar/ })
    .click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  return page.locator(".side-panel");
}
/** A finger held on the screen until its menu comes. */
async function held(page: Page, el: ReturnType<typeof block>) {
  const b = (await el.boundingBox()) as { x: number; y: number; height: number };
  const cdp = await page.context().newCDPSession(page);
  const touchPoints = [{ x: b.x + 40, y: b.y + b.height / 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  await page.waitForTimeout(700);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
/** The page as it was last saved. */
const savedBlocks = async (page: Page): Promise<Record<string, unknown>[]> => {
  const last = (await recorded(page)).requests
    .filter((r) => r.startsWith("PUT api/pages/p_gastos "))
    .at(-1);
  return last ? JSON.parse(last.split(" ").slice(2).join(" ")).spec.blocks : [];
};
const savedBlock = async (page: Page, id: string) =>
  (await savedBlocks(page)).find((b) => b.id === id);

test("AU-135 · a block that takes its data from an automation is up to date as the page opens and as a control changes, with nobody pressing anything", async ({
  page,
}) => {
  await open(page, { pages: [spending({ ...number, feed }, graph)] });
  const kpi = block(page, "b_total");
  await expect(kpi.locator(".kpi-value")).toHaveText(/25,50\s€/);
  await expect(kpi.locator(".blk-shown-foot")).toContainText("Total del mes");
  // It is no result to put away, and a click on it lists no rows of the collection it had.
  await expect(kpi.getByRole("button", { name: /^Quitar resultado/ })).toHaveCount(0);
  await kpi.locator(".kpi-value").click();
  await expect(page.locator(".side-panel")).toHaveCount(0);
  await page.getByLabel("Mes", { exact: true }).fill("2026-10");
  await expect(kpi.locator(".kpi-value")).toHaveText(/40,00\s€/);
  await expect(kpi).not.toContainText("Con otros valores");
  // Each month it asked with, once or again as the app finished starting (the server shares those: AU-135).
  const months = (await noted(page, "__fed")).map((f) => f.values[0]);
  expect(months.filter((m, i) => m !== months[i - 1])).toEqual(["2026-11", "2026-10"]);
  // The server read the page with what he had just put.
  const asked = (await recorded(page)).requests.filter((r) => /^(PUT|POST) api\/pages/.test(r));
  const did = asked.map((r) => r.split(" ")[0]);
  expect(did.filter((m, i) => m !== did[i - 1])).toEqual(["POST", "PUT", "POST"]);
  // Nothing of a run is said or left.
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("AU-135 · with the server failing, the block keeps the last it had and says so; back, it is asked again by itself", async ({
  page,
}) => {
  await open(page, { pages: [spending({ ...number, feed })] });
  const kpi = block(page, "b_total");
  await expect(kpi.locator(".kpi-value")).toHaveText(/25,50\s€/);
  await fault(page, { on: "POST api/pages/p_gastos/feed", status: 500, error: "disk" });
  await page.getByLabel("Mes", { exact: true }).fill("2026-10");
  await expect(kpi).toContainText("La automatización ha fallado.");
  await expect(kpi.locator(".kpi-value")).toHaveText(/25,50\s€/);
  await fault(page, null);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(kpi.locator(".kpi-value")).toHaveText(/40,00\s€/);
  await expect(kpi).not.toContainText("ha fallado");
});

for (const [why, over, words] of [
  ["off", { published: { versions: 1, enabled: false } }, "Automatización apagada"],
  ["not published", { published: undefined }, "Automatización sin publicar"],
  [
    "more than reading",
    { steps: [...total().steps, step("s_avisar", "Avisar", "notify", { text: "Hola" })] },
    "ya no solo lee",
  ],
] as const)
  test(`AU-135 · a block says why it has no data: its automation is ${why}, and «Modifícalo» goes to its choice`, async ({
    page,
  }) => {
    await open(page, {
      pages: [spending({ ...number, feed })],
      automations: [total(over as Record<string, unknown>)],
    });
    await expect(block(page, "b_total")).toContainText(words);
    await block(page, "b_total").getByRole("button", { name: "Modifícalo" }).click();
    const side = page.locator(".side-panel");
    await expect(
      side.getByRole("combobox", { name: "Automatización" }).locator("option:checked"),
    ).toContainText("Total del mes");
  });

test("AU-135 · «Datos» of a block offers a collection or an automation: only the ones that read; what it had of its collection is back without it, and with Undo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const side = await settings(page, "b_grafica");
  const from = side.getByRole("group", { name: "De dónde salen los datos" });
  await expect(from.getByRole("button", { name: "Una colección" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await from.getByRole("button", { name: "Una automatización" }).click();
  // Nothing of the page changes until there is one.
  await expect(side.getByRole("combobox", { name: "Colección" })).toHaveCount(0);
  await expect(side.getByText("Solo algunas filas")).toHaveCount(0);
  const starts = side.getByRole("combobox", { name: "Automatización" });
  await expect(starts.locator("option")).toHaveText(["—", "Total del mes"]);
  await expect(side).toContainText("«Gasto por tipo» ya no podrá mostrar nada en este bloque.");
  expect(await savedBlocks(page)).toEqual([]);
  await starts.selectOption({ label: "Total del mes" });
  await expect(side.getByRole("combobox", { name: "Mes" })).toHaveValue("$b_mes");
  await expect.poll(() => savedBlock(page, "b_grafica")).toMatchObject({ feed, collection: MOV });
  // Its look is still his, and what it had of its collection comes back with it.
  await expect(side.getByRole("textbox", { name: "Nombre" })).toHaveValue("Por cuenta");
  await from.getByRole("button", { name: "Una colección" }).click();
  await expect.poll(() => savedBlock(page, "b_grafica")).toEqual(graph);
  await expect(block(page, "b_grafica").locator(".data-blk-chart")).toBeVisible();
  await expect(side.getByRole("combobox", { name: "Colección" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(() => savedBlock(page, "b_grafica")).toMatchObject({ feed });
});

test("AU-133 · AU-135 · with none that reads, the block's panel says what one needs and makes it from the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { automations: [calc()] });
  const side = await settings(page, "b_total");
  await side.getByRole("button", { name: "Una automatización" }).click();
  await expect(side).toContainText("Ninguna sirve todavía");
  await side.getByRole("button", { name: "Nueva automatización" }).click();
  await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
    "Total",
  );
  await expect
    .poll(async () => Object.keys((await savedBlock(page, "b_total")) ?? {}))
    .toContain("feed");
});

test("AU-130 · a block's name is in the head of its panel, says how lists call a second one, and a table has one of its own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [spending(number, graph, table)] });
  let side = await settings(page, "b_grafica");
  const name = side.getByRole("textbox", { name: "Nombre" });
  await expect(name).toHaveCount(1);
  // The first field of the panel, where the keyboard starts (problem 141).
  await expect(side.locator("input, select, textarea").first()).toHaveValue("Por cuenta");
  await expect(name).toBeFocused();
  await name.fill("total");
  await expect(side).toContainText("En las listas se llama «total 2»");
  await name.fill("Por tipo");
  await expect(side).not.toContainText("En las listas");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  side = await settings(page, "b_tabla");
  const own = side.getByRole("textbox", { name: "Nombre" });
  await expect(own).toHaveValue("");
  await own.fill("Lo gordo");
  await expect(block(page, "b_tabla").locator(".db-name")).toContainText("Lo gordo");
  await expect.poll(() => savedBlock(page, "b_tabla")).toEqual({ ...table, name: "Lo gordo" });
  // Without one it is its collection's again, and the page keeps no empty name.
  await own.fill("");
  await expect.poll(() => savedBlock(page, "b_tabla")).toEqual(table);
});

const gasto = { key: "gasto", name: "Gasto", type: "row", collection: "movimiento" };
const noting = (fields: Record<string, unknown>[] = [gasto], over: Record<string, unknown> = {}) =>
  auto(NOTE, "Apuntar aparte", fields, [step("s_limitar", "Limitar", "limit", { count: 1 })], {
    run: {
      gives: {
        line: {
          writes: [{ collection: "movimiento", name: null, action: "create", n: 1 }],
          asked: [],
          outside: false,
        },
      },
    },
    ...over,
  });
const rows = (page: Page) => block(page, "b_tabla").locator("tr[data-row]");

test("AU-138 · a row's menu starts with it the automations that ask for one of its collection, asking first what else they need", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const note = { key: "nota", name: "Nota", type: "text" };
  const other = { ...gasto, collection: "categoria" };
  await open(page, {
    pages: [spending(table)],
    automations: [
      noting(),
      { ...noting([gasto, note]), id: CALC, name: "Con nota" },
      { ...noting([other]), id: GO, name: "De una categoría" },
      total(),
    ],
  });
  // The page asks nothing of the automations until a menu is open (A-15).
  await expect(rows(page).first()).toBeVisible();
  const asks = async () =>
    (await recorded(page)).requests.filter((r) => r.includes("automations/pages")).length;
  expect(await asks()).toBe(0);
  const id = (await rows(page).first().getAttribute("data-row")) as string;
  await rows(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
  const list = page.getByRole("menu", { name: "Ejecutar automatización" });
  await expect(list.getByRole("menuitem")).toHaveText([
    "Apuntar aparte",
    "Con nota",
    "Nueva automatización",
  ]);
  await list.getByRole("menuitem", { name: "Apuntar aparte" }).click();
  await expect(page.locator(".toast")).toContainText("Apuntar aparte: ");
  expect(await noted(page, "__autoRuns")).toEqual([{ trigger: "s_inicio", fields: { gasto: id } }]);
  await rows(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
  await page.getByRole("menuitem", { name: "Con nota" }).click();
  await page.getByLabel("Nota", { exact: true }).fill("Del viaje");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await noted(page, "__autoRuns")).at(-1).fields)
    .toEqual({ gasto: id, nota: "Del viaje" });
});

test("AU-138 · what he has just written in the row reaches the server before the automation that reads it; what does not, starts nothing and it is said (task 258)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const at = `api/data/rows/${MOVEMENT}`;
  await open(page, {
    pages: [spending(table)],
    automations: [noting()],
    slow: { path: at, ms: 1_500, method: "PUT" },
  });
  const row = block(page, "b_tabla").locator(`tr[data-row="${MOVEMENT}"]`);
  const start = async (amount: string) => {
    await row.getByRole("button", { name: /^Importe: -/ }).click();
    await row.getByLabel("Importe", { exact: true }).fill(amount);
    await page.keyboard.press("Enter");
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
    await page.getByRole("menuitem", { name: "Apuntar aparte" }).click();
  };
  const runs = async () => (await noted(page, "__autoRuns")).length;
  await start("-140");
  const saved = async () => (await recorded(page)).answered.includes(`PUT ${at}`);
  await expect
    .poll(async () => {
      const [ran, put] = [await runs(), await saved()];
      if (ran && !put) throw new Error("it ran before the row was saved");
      return ran;
    })
    .toBe(1);
  await expect(page.locator(".toast")).toContainText("Apuntar aparte: ");
  await fault(page, { on: `PUT ${at}` });
  await start("-150");
  await expect(page.locator(".toast")).toContainText("no se ha iniciado");
  expect(await runs()).toBe(1);
});

test("AU-111 · AU-138 · pressed again after its answer was lost, a button and a row's automation are the run they had started (task 258)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, {
    pages: [spending(table, { ...button, flow: NOTE })],
    automations: [{ ...noting([]) }, { ...noting(), id: CALC, name: "Con su fila" }],
  });
  const toast = page.locator(".toast");
  const twice = async (on: string, press: () => Promise<void>, seen: string) => {
    await fault(page, { on, lost: true });
    await press();
    await expect(toast).toContainText("conexión");
    await fault(page, null);
    await press();
    await expect(toast).toContainText(seen);
    const words = (await recorded(page)).requests
      .filter((r) => r.startsWith(on) && r.includes('"once"'))
      .map((r) => JSON.parse(r.slice(r.indexOf("{"))).once);
    expect(words).toHaveLength(2);
    expect(new Set(words).size).toBe(1);
  };
  await twice(
    "POST api/agent/press",
    () => page.getByRole("button", { name: "Ver detalle" }).click(),
    "Ver detalle: ",
  );
  expect(await noted(page, "__pressed")).toHaveLength(1);
  await twice(
    `POST api/agent/automations/${CALC}/run`,
    async () => {
      await rows(page).first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
      await page.getByRole("menuitem", { name: "Con su fila" }).click();
    },
    "Con su fila: ",
  );
});

test("AU-138 · «Nueva automatización» of a row's menu asks for a row of its collection and reads it; one that is refused says why", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, {
    pages: [spending(table)],
    automations: [noting([gasto], { run: { refused: "no-row" } })],
  });
  await rows(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
  await page.getByRole("menuitem", { name: "Apuntar aparte" }).click();
  await expect(page.locator(".toast")).toContainText("La fila ya no existe");
  await rows(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
  await page.getByRole("menuitem", { name: "Nueva automatización" }).click();
  await expect(page.locator(".auto-card")).toHaveCount(2);
  const made = (await recorded(page)).requests.find((r) =>
    r.startsWith("POST api/agent/automations "),
  );
  const { steps } = JSON.parse((made as string).split(" ").slice(2).join(" ")).automation;
  expect(steps[0].params.fields).toMatchObject([{ type: "row", collection: "movimiento" }]);
  expect(steps[1]).toMatchObject({
    type: "collection",
    params: {
      action: "get",
      collection: "movimiento",
      row: { expr: `{{ $json.${steps[0].params.fields[0].key} }}` },
    },
  });
});

const going = auto(
  GO,
  "Ir al detalle",
  [],
  [step("s_abrir", "Abrir página", "pageOpen", { page: "p_detalle" })],
  {
    run: {
      gives: {
        steps: {
          s_abrir: {
            state: "done",
            in: { main: 1 },
            out: { main: 1 },
            ms: 5,
            retries: 0,
            failed: 0,
            asked: 0,
            pageOpen: { page: "p_detalle", open: true },
          },
        },
      },
    },
  },
);
const button = { id: "b_ir", type: "action", label: "Ver detalle", does: "flow", flow: GO };
const detail: FakePage = {
  id: "p_detalle",
  title: "Detalle",
  spec: {
    version: 1,
    onOpen: { flow: TOTAL },
    blocks: [{ id: "b_d", type: "text", text: "Lo del mes" }],
  },
};

test("AU-134 · D-79 · «Abrir página» opens it in front of him at the end of the run, where it starts nothing by itself; gone elsewhere meanwhile, it is offered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [spending(button), detail], automations: [total(), going] });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.locator(".doc")).toContainText("Lo del mes");
  // Longer than a page waits before it starts what it starts as it opens.
  await page.waitForTimeout(1_200);
  expect(await noted(page, "__pressed")).toEqual([{ button: "b_ir", fields: {} }]);
  // Come to by his own hand, it does.
  await page
    .getByRole("treeitem", { name: "Gastos" })
    .or(page.locator(".sidebar").getByText("Gastos", { exact: true }))
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Ver detalle" })).toBeVisible();
  await page.locator(".sidebar").getByText("Detalle", { exact: true }).first().click();
  await expect.poll(async () => (await noted(page, "__pressed")).at(-1).event).toBe("open");
  await page.locator(".sidebar").getByText("Gastos", { exact: true }).first().click();
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await page.locator(".sidebar").getByText("Hoy", { exact: true }).first().click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Página preparada: «Detalle»");
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(page.locator(".doc")).toContainText("Lo del mes");
});

const asking = () =>
  auto(
    GO,
    "Ir al detalle",
    [],
    [
      step("s_ask", "Preguntar", "ask", { text: "¿Lo abro?", answer: "yesNo" }),
      step("s_abrir", "Abrir página", "pageOpen", { page: "p_detalle" }),
    ],
    {
      run: {
        gives: {
          state: "waiting",
          until: Date.now() + 3_600_000,
          steps: { s_ask: { state: "waiting", in: { main: 1 }, out: {}, ms: 5 } },
          asks: [
            {
              step: "s_ask",
              answer: "yesNo",
              until: Date.now() + 3_600_000,
              mayAnswer: true,
              questions: [{ text: "¿Lo abro?", options: [], answered: false }],
            },
          ],
          goesOn: { state: "done", asks: [], until: null, steps: going.run.gives.steps },
        },
      },
    },
  );

/** One whose called automation opens the page: at once, or after an hour it waits for. */
const callsOpener = (gives: Record<string, unknown> = {}) =>
  auto(GO, "Ir al detalle", [], [step("s_llamar", "Llamar", "call", { automation: CALC })], {
    run: { gives: { steps: CALLED, opens: "p_detalle", ...gives } },
  });
const CALLED = { s_llamar: { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 5 } };
test("AU-134 · AU-112 · the page that the one it called opened opens in front of him (task 263)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [spending(button), detail], automations: [total(), callsOpener()] });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.locator(".doc")).toContainText("Lo del mes");
});
test("AU-134 · AU-112 · that page opens too when they waited before (task 263)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const waits = {
    state: "waiting",
    until: Date.now() + 6_000,
    line: { writes: [], asked: [], outside: false, waits: "time" },
    goesOn: { state: "done", until: null },
  };
  await open(page, {
    pages: [spending(button), detail],
    automations: [total(), callsOpener(waits)],
  });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.locator(".toast")).toContainText("Ver detalle: ");
  await expect(page.locator(".doc")).not.toContainText("Lo del mes");
  await expect(page.locator(".doc")).toContainText("Lo del mes", { timeout: 12_000 });
});

test("AU-134 · AU-203 · an automation that asks first and opens a page at the end offers it once he answers in «Ejecuciones» (task 258)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [spending(button), detail], automations: [total(), asking()] });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  const toast = page.locator(".toast");
  await toast.getByRole("button", { name: "Ver" }).click();
  const asks = page.locator(".auto-run-asks");
  await asks.getByRole("button", { name: "Sí", exact: true }).click();
  await asks.getByRole("button", { name: "Enviar" }).click();
  await expect(toast).toContainText("Página preparada: «Detalle»");
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(page.locator(".doc")).toContainText("Lo del mes");
});

test("AU-134 · AU-203 · reloaded while it waits for his answer, the page is used as before, its question is in «Ejecuciones» and answering it ends the run; its page is not opened by itself (task 275)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const one = asking();
  // As the server keeps it for the window that opens again: the stand-in forgets what was started in the last one.
  const kept = { id: "r_01jantes", at: Date.now(), startedBy: "page", ...one.run.gives };
  await open(page, {
    pages: [spending(button), detail],
    automations: [total(), { ...one, runs: [kept] }],
  });
  const go = page.getByRole("button", { name: "Ver detalle" });
  await go.click();
  await expect(page.locator(".toast")).toContainText("Ver detalle: ");
  await page.reload();
  await expect(go).toBeEnabled();
  await expect(go).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".toast")).toHaveCount(0);
  await page.locator(".sidebar").getByText("Automatizaciones", { exact: true }).click();
  await page.getByText("Ir al detalle", { exact: true }).first().click();
  await page.getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(page.locator(".auto-runs-item")).toHaveCount(1);
  const asks = page.locator(".auto-run-asks");
  await asks.getByRole("button", { name: "Sí", exact: true }).click();
  await asks.getByRole("button", { name: "Enviar" }).click();
  await expect.poll(() => noted(page, "__autoAnswer")).toHaveLength(1);
  await page.waitForTimeout(700);
  await emit(page, { type: "run", automation: GO, run: kept.id, state: "done" });
  await expect(asks).toHaveCount(0);
  await expect(page.locator(".auto-runs-item")).not.toContainText("Esperando");
  await page.waitForTimeout(1_200);
  await expect(page.locator(".toast")).toHaveCount(0);
  // Reloading started nothing again.
  expect((await noted(page, "__pressed")) ?? []).toEqual([]);
});

/** One that waits as `waits` says before it opens the page: for an hour, or for one it calls. */
const later = (before: ReturnType<typeof step>, waits: string, until: number) =>
  auto(
    GO,
    "Ir al detalle",
    [],
    [before, step("s_abrir", "Abrir página", "pageOpen", { page: "p_detalle" })],
    {
      run: {
        gives: {
          state: "waiting",
          until,
          line: { writes: [], asked: [], outside: false, waits },
          steps: { [before.id]: { state: "waiting", in: { main: 1 }, out: {}, ms: 5 } },
          goesOn: { state: "done", until: null, steps: going.run.gives.steps },
        },
      },
    },
  );
test("AU-134 · AU-119 · one that waits for its hour and opens a page at the end opens it when it goes on (task 261)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const wait = step("s_esperar", "Esperar", "wait", { how: "for", amount: 1, unit: "minutes" });
  await open(page, {
    pages: [spending(button), detail],
    automations: [total(), later(wait, "time", Date.now() + 6_000)],
  });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.locator(".toast")).toContainText("Ver detalle: ");
  await expect(page.locator(".doc")).not.toContainText("Lo del mes");
  await expect(page.locator(".doc")).toContainText("Lo del mes", { timeout: 12_000 });
});
test("AU-134 · AU-112 · one that waits for another automation offers its page once he answers what that one asked (task 261)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const call = step("s_llamar", "Llamar", "call", { automation: CALC });
  const { run, ...asker } = asking();
  const other = {
    ...asker,
    id: CALC,
    name: "Preguntar antes",
    runs: [
      {
        id: "r_01jpagina0001.1",
        at: Date.now(),
        startedBy: "automation",
        ...run.gives,
        goesOn: { state: "done", asks: [], until: null },
      },
    ],
  };
  const caller = later(call, "automation", Date.now() + 3_600_000);
  await open(page, {
    pages: [spending(button), detail],
    automations: [total(), caller, other],
  });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Esperando a otra automatización");
  await page.locator(".sidebar").getByText("Automatizaciones", { exact: true }).click();
  await page.getByText("Preguntar antes", { exact: true }).first().click();
  await page.getByRole("tab", { name: "Ejecuciones" }).click();
  const asks = page.locator(".auto-run-asks");
  await asks.getByRole("button", { name: "Sí", exact: true }).click();
  await asks.getByRole("button", { name: "Enviar" }).click();
  await expect(toast).toContainText("Página preparada: «Detalle»");
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(page.locator(".doc")).toContainText("Lo del mes");
});

test("AU-134 · AU-203 · answered in the Bandeja, over the page he started it from, it opens in front of him (task 258)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const run = "r_01jpagina0001";
  const says = (value: string) => ({ t: "v", value, integrity: "user", sources: [], marks: [] });
  const request = {
    id: "q_lo_abro",
    run,
    view: {
      kind: "ask",
      id: "q_lo_abro",
      control: "yesno",
      prompt: says("¿Lo abro?"),
      options: [],
      automation: { automation: GO, run, step: "s_ask", i: 0, answer: "yesNo" },
    },
    created: Date.now(),
    expires: Date.now() + 3_600_000,
    about: null,
    open: null,
    automation: { id: GO, name: "Ir al detalle" },
  };
  await open(page, {
    pages: [spending(button), detail],
    automations: [total(), asking()],
    agent: {
      ...BEFORE({ flows: [] }),
      "GET api/agent/proposals": [{ proposals: [] }],
      "GET api/agent/requests": [{ requests: [request] }],
      "POST api/agent/requests/:id/answer": [
        { run, status: "done", replies: [], proposals: [], notices: [] },
      ],
    },
  });
  await page.getByRole("button", { name: "Ver detalle" }).click();
  await expect(page.locator(".toast")).toContainText("Ver detalle: ");
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await page.locator(".request-card").getByRole("button", { name: "Sí", exact: true }).click();
  // What the answer does to the run in the server.
  await elsewhere(page, "POST", `api/agent/automations/${GO}/runs/${run}/answer`, {
    step: "s_ask",
    i: 0,
  });
  await expect(page.locator(".doc")).toContainText("Lo del mes");
});

test("AU-130 · AU-135 · AU-138 · with a server from before, none of it is offered and a page asks for nothing new", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { pages: [spending(number, table)], beforeFeeds: true });
  const side = await settings(page, "b_total");
  await expect(side.getByRole("combobox", { name: "Colección" })).toBeVisible();
  await expect
    .poll(async () => (await recorded(page)).requests.some((r) => r.includes("automations/pages")))
    .toBe(true);
  await expect(side.getByRole("group", { name: "De dónde salen los datos" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await rows(page).first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Copiar enlace" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Ejecutar automatización/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const own = await settings(page, "b_tabla");
  await expect(own.getByRole("textbox", { name: "Nombre" })).toHaveCount(0);
  expect((await recorded(page)).requests.filter((r) => r.includes("/feed"))).toEqual([]);
});

test("AU-135 · AU-138 · in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, {
    language: "en",
    pages: [spending({ ...number, feed }, table)],
    automations: [total({ published: { versions: 1, enabled: false } }), noting()],
  });
  await expect(block(page, "b_total")).toContainText("Automation turned off");
  await rows(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Run an automation…" }).click();
  await expect(page.getByRole("menuitem", { name: "New automation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await fault(page, { on: "PUT api/data/rows/" });
  const row = rows(page).first();
  await row.getByRole("button", { name: /^Importe: -/ }).click();
  await row.getByLabel("Importe", { exact: true }).fill("-150");
  await page.keyboard.press("Enter");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Run an automation…" }).click();
  await page.getByRole("menuitem", { name: "Apuntar aparte" }).click();
  await expect(page.locator(".toast")).toContainText("has not started");
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-135 · AU-138 · a fed block is read whole, and a record held down starts an automation from its sheet", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, {
      pages: [spending({ ...number, feed }, table)],
      automations: [total(), noting()],
    });
    await page.getByRole("button", { name: "Páginas" }).tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    await expect(block(page, "b_total").locator(".kpi-value")).toHaveText(/25,50\s€/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    const row = block(page, "b_tabla").locator(".m-swipe-row").first();
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);
    await held(page, row);
    await page.getByRole("button", { name: "Ejecutar automatización" }).tap();
    const sheet = page.getByRole("menu", { name: "Ejecutar automatización" });
    // The phone makes none (AU-74).
    await expect(sheet.getByRole("menuitem")).toHaveText(["Apuntar aparte"]);
    await sheet.getByRole("menuitem").tap();
    await expect(page.locator(".toast, .m-toast").first()).toContainText("Apuntar aparte: ");
  });
});
