/**
 * The steps that join automations on the screen (docs/automatizaciones.md §5.9, phase F18): «Llamar automatización»
 * chosen and filled, «La llaman», «Falla una automatización», «Esperar» and «Por tandas», and how «Ejecuciones» says who
 * started a run and what it waits for. What the server decides (who may be called, how deep, what waits) is
 * apps/server/src/automations/calls.test.ts's; here, what is seen and what is sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step, testOf } from "./automation-data.ts";
import {
  BEFORE,
  card,
  head,
  lastDraft,
  openCanvas,
  openStep,
  optionsIn,
  panel,
  param,
  pick,
  press,
  SHOTS,
  salida,
  view,
} from "./automations-kit.ts";
import { elsewhere, type FakeRun, fault, type Options, openApp } from "./fixtures.ts";

const CLOSE = "a_01jx9cierre7n9q2r4t6v8w0y1";
const CHECK = "a_01jx9revisa7n9q2r4t6v8w0y1";
const ALONE = "a_01jx9sola5m7n9q2r4t6v8w0y1";
const WARN = "a_01jx9avisa5m7n9q2r4t6v8w0y";
/** A name as someone may write it: painted letter by letter (A-01). */
const MARKUP = "<b>Revisar</b> **un mes** con un nombre largo que no cabe en una línea del panel";
const row = (steps: ReturnType<typeof step>[]) => ({
  steps,
  arrows: steps.slice(1).map((s, i) => arrow(steps[i]?.id ?? "", s.id)),
  places: steps.map((s, i) => ({ step: s.id, x: i * 300, y: 0 })),
});
const start = (params: Record<string, unknown> = {}) =>
  step("s_inicio", "Disparado por el usuario", "manual", params);
/** The one that calls: it finds books and calls «Revisar un mes» for them. */
const closing = (over: Record<string, unknown> = {}, call: Record<string, unknown> = {}) => ({
  id: CLOSE,
  name: "Cerrar el mes",
  updated: 1761900000000,
  ...row([
    start(),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      action: "find",
      collection: "libros",
      limit: 10,
    }),
    step("s_01jllamar", "Llamar automatización", "call", call),
  ]),
  ...over,
});
/** The one that may be called: it asks a month and the most pages. */
const checking = (over: Record<string, unknown> = {}) => ({
  id: CHECK,
  name: "Revisar un mes",
  updated: 1761800000000,
  ...row([
    start({
      fields: [
        { key: "mes", name: "Mes", type: "text" },
        { key: "tope", name: "Tope de páginas", type: "number" },
      ],
      startFrom: ["automation"],
    }),
    step("s_01jdevolver", "Devolver", "return"),
  ]),
  published: { versions: 1 },
  ...over,
});
/** Published, and closed to the others. */
const alone = {
  id: ALONE,
  name: "Copia de seguridad",
  updated: 1761700000000,
  ...row([start(), step("s_01jfiltrar", "Filtrar", "filter")]),
  published: { versions: 1 },
};
const open = (page: Page, automations: Options["automations"], more: Partial<Options> = {}) =>
  openApp(page, "/?still", { automations, agent: BEFORE(), ...more });
const chosen = (page: Page) => param(page, "automation").locator("select");
const inside = (page: Page) =>
  view(page).evaluate((el) => {
    const w = document.documentElement.clientWidth;
    return [...el.querySelectorAll(".auto-param *")].filter((x) => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && (r.right > w + 0.5 || r.left < -0.5);
    }).length;
  });

test("AU-112 · «Llamar automatización»: only those that let others start them are listed, by name; the chosen one's fields are filled by name, it opens from there, and another keeps what both ask for", async ({
  page,
}) => {
  const other = {
    ...checking(),
    id: "a_01jx9otra5m7n9q2r4t6v8w0y1",
    name: MARKUP,
    ...row([
      start({ fields: [{ key: "mes", name: "Mes", type: "text" }], startFrom: ["automation"] }),
    ]),
  };
  await open(page, [closing(), checking(), other, alone]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jllamar");
  await expect(param(page, "fields")).toContainText("Elige antes una automatización");
  // Neither itself nor the one closed to the others; a name is text, never HTML.
  await expect.poll(() => optionsIn(chosen(page))).toEqual(["Elegir…", MARKUP, "Revisar un mes"]);
  await chosen(page).selectOption({ label: "Revisar un mes" });
  await param(page, "fields").getByLabel("Mes", { exact: true }).fill("2026-11");
  await param(page, "fields").getByLabel("Tope de páginas", { exact: true }).fill("300");
  await press(page, "Tab");
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params)
    .toMatchObject({
      automation: CHECK,
      fields: [
        { key: "mes", value: "2026-11" },
        { key: "tope", value: 300 },
      ],
    });
  await chosen(page).selectOption({ label: MARKUP });
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params)
    .toMatchObject({ automation: other.id, fields: [{ key: "mes", value: "2026-11" }] });
  expect(await inside(page)).toBe(0);
  await page.screenshot({ path: `${SHOTS}/llamar.png` });
  await param(page, "automation").getByRole("button", { name: "Abrir" }).click();
  await expect(head(page).getByRole("textbox")).toHaveValue(MARKUP);
});

test("AU-112 · AU-138 · one that asks for a row of a collection is given it from a list of its rows, by name", async ({
  page,
}) => {
  const libro = { key: "libro", name: "Libro", type: "row", collection: "libros" };
  await open(page, [
    closing({}, { automation: CHECK }),
    checking(row([start({ fields: [libro], startFrom: ["automation"] })])),
  ]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jllamar");
  const rows = param(page, "fields").locator("select");
  await expect.poll(async () => (await optionsIn(rows)).length).toBeGreaterThan(1);
  const id = await rows.locator("option").nth(1).getAttribute("value");
  await rows.selectOption(id);
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params.fields)
    .toEqual([{ key: "libro", value: id }]);
});

test("AU-112 · a chain that would come back is not offered, one gone is said, and a field it no longer asks for is said and taken out", async ({
  page,
}) => {
  const call = (to: string, fields: unknown[] = []) => ({ automation: to, fields });
  // «Revisar un mes» calls «Cerrar el mes»: calling it back would close a circle.
  const back = checking(
    row([
      start({ startFrom: ["automation"] }),
      step("s_01jvuelve", "Llamar automatización", "call", call(CLOSE)),
    ]),
  );
  await open(page, [closing({}, call("a_01jx9nohay0000000000000000")), back]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jllamar");
  await expect.poll(() => optionsIn(chosen(page))).toEqual(["Ya no existe"]);
  await expect(chosen(page)).toHaveAttribute("aria-invalid", "true");

  await open(page, [
    closing(
      {},
      call(CHECK, [
        { key: "viejo", value: "x" },
        { key: "mes", value: "2026-11" },
      ]),
    ),
    checking(),
  ]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jllamar");
  await expect(param(page, "fields")).toContainText("Un campo que ya no pide");
  await param(page, "fields").getByRole("button", { name: "Borrar" }).click();
  await expect(param(page, "fields")).not.toContainText("ya no pide");
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params.fields)
    .toEqual([{ key: "mes", value: "2026-11" }]);
});

test("AU-116 · «La llaman» lists the automations that call this one, and each opens; «Publicar» says what the caller calls", async ({
  page,
}) => {
  await open(page, [
    // Its draft is not the version that runs: with the same one, «Publicar» rests.
    closing(
      { published: { versions: 1, docs: { 1: { arrows: [] } } }, updated: 1 },
      { automation: CHECK },
    ),
    checking(),
  ]);
  await openCanvas(page, "Revisar un mes", 2);
  await openStep(page, "s_inicio");
  const by = param(page, "startFrom").locator(".auto-started-by");
  await expect(by).toContainText("La llaman");
  await by.getByRole("button", { name: "Cerrar el mes" }).click();
  await expect(head(page).getByRole("textbox")).toHaveValue("Cerrar el mes");
  await expect(card(page, "s_01jllamar")).toContainText("Revisar un mes");
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".auto-modal")).toContainText(
    "Llama a «Revisar un mes», que hace lo suyo con su propio permiso",
  );
  await page.screenshot({ path: `${SHOTS}/publicar-llama.png` });
});

test("AU-118 · AU-119 · «Falla una automatización» starts an empty one with a list of the chosen by name; «Esperar» and «Por tandas» keep only what each choice asks", async ({
  page,
}) => {
  await open(page, [
    { id: WARN, name: "Avisar de los fallos", updated: 1761990000000 },
    checking(),
    alone,
  ]);
  await openCanvas(page, "Avisar de los fallos", 0);
  await pick(page, "Falla una automatización");
  await expect(view(page)).toBeVisible();
  await expect(view(page)).toContainText("Se prueba con el último fallo");
  await param(page, "which").getByRole("combobox").selectOption({ label: "Solo estas" });
  await param(page, "automations")
    .getByRole("button", { name: /Añadir/ })
    .click();
  await param(page, "automations").locator("select").selectOption({ label: "Copia de seguridad" });
  const first = async () => (await lastDraft(page, WARN))?.steps[0]?.params;
  await expect.poll(first).toEqual({ which: "some", automations: [{ automation: ALONE }] });
  await page.screenshot({ path: `${SHOTS}/falla.png` });
  await param(page, "which").getByRole("combobox").selectOption({ label: "Todas" });
  await expect.poll(async () => (await first())?.automations).toBeUndefined();
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(panel(page)).toBeVisible();
  await pick(page, "Esperar");
  await expect(param(page, "amount")).toContainText("Como mucho, 30 días");
  await param(page, "how").getByRole("combobox").selectOption({ label: "Hasta una hora" });
  await expect(param(page, "amount")).toHaveCount(0);
  await expect(param(page, "day")).toContainText("Sin día, la próxima vez que sea esa hora");
  await param(page, "at").locator("input").first().fill("08:30");
  await page.screenshot({ path: `${SHOTS}/esperar.png` });
  await press(page, "Tab");
  await expect
    .poll(async () => (await lastDraft(page, WARN))?.steps[1]?.params)
    .toEqual({ how: "until", at: "08:30" });
});

const HOUR = 3_600_000;
const NO_WRITES = { writes: [], asked: [], outside: false };
/** «Cerrar el mes» with a run that waits for an hour, one that waits for the other, and one that made two calls. */
const runs = (): FakeRun[] => [
  {
    id: "r_01jhora",
    at: Date.now() - HOUR,
    state: "waiting",
    until: Date.now() + HOUR,
    line: { ...NO_WRITES, waits: "time" },
  },
  {
    id: "r_01jotra",
    at: Date.now() - HOUR * 2,
    state: "waiting",
    until: Date.now() + HOUR,
    line: { ...NO_WRITES, waits: "automation" },
  },
  {
    id: "r_01jhecha",
    at: Date.now() - HOUR * 3,
    line: NO_WRITES,
    steps: {
      s_01jllamar: {
        state: "done",
        in: { main: 2 },
        out: { main: 2 },
        ms: 40,
        called: { automation: CHECK, times: 2, runs: ["r_01jprimera", "r_01jsegunda"] },
      },
    },
  },
];
const from = { automation: CLOSE, name: "Cerrar el mes", run: "r_01jhecha" };
const calledRuns = (): FakeRun[] => [
  {
    id: "r_01jprimera",
    at: Date.now() - HOUR * 3,
    startedBy: "automation",
    from,
    line: NO_WRITES,
    steps: { s_inicio: { state: "done", in: {}, out: { main: 1 } } },
  },
  {
    id: "r_01jsegunda",
    at: Date.now() - HOUR * 3 + 1,
    startedBy: "automation",
    from,
    line: NO_WRITES,
    steps: { s_inicio: { state: "done", in: {}, out: { main: 1 } } },
  },
];
const withRuns = () => [
  closing(
    { published: { versions: 1, docs: { 1: { name: "Antes" } } }, runs: runs() },
    { automation: CHECK, mode: "perRow" },
  ),
  checking({ runs: calledRuns() }),
];
const items = (page: Page) => page.locator(".auto-runs-item");

test("AU-112 · AU-119 · «Ejecuciones» says who called and what a run waits for, and goes from the caller's run to the called one's and back", async ({
  page,
}) => {
  await open(page, withRuns());
  await openCanvas(page, "Cerrar el mes", 3);
  await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(items(page).nth(0)).toContainText("Esperando · hasta");
  await expect(items(page).nth(1)).toContainText("Esperando a otra automatización");
  await items(page).nth(2).click();
  await page.locator('.auto-run-canvas .auto-card[data-step="s_01jllamar"]').dblclick();
  await expect(salida(page)).toContainText("Llamó a «Revisar un mes»");
  await expect(salida(page)).toContainText("2 veces");
  await page.screenshot({ path: `${SHOTS}/llamo.png` });
  await salida(page).getByRole("button", { name: "Ver la ejecución 2" }).click();
  await expect(head(page).getByRole("textbox")).toHaveValue("Revisar un mes");
  await expect(page.locator(".auto-runs-item.active, .auto-runs-item[aria-current]")).toContainText(
    "La llamó «Cerrar el mes»",
  );
  await page.screenshot({ path: `${SHOTS}/la-llamo.png` });
  await page.locator(".auto-run-bar").getByRole("button", { name: "Ver esa ejecución" }).click();
  await expect(head(page).getByRole("textbox")).toHaveValue("Cerrar el mes");
});

/** «Cerrar el mes» with two runs that wait for an hour and had saved a row. */
const savedAndWaits = () => {
  const now = Date.now();
  const line = {
    writes: [{ collection: "libros", name: "Libros", action: "create", n: 1 }],
    asked: [],
    outside: false,
    waits: "time" as const,
  };
  const waiting = (id: string, ago: number): FakeRun => ({
    id,
    at: now - ago,
    state: "waiting",
    until: now + HOUR,
    line,
    wrote: true,
  });
  const at = { published: { versions: 1 }, runs: [waiting("r_01juna", 1), waiting("r_01jdos", 2)] };
  return [closing(at, { automation: CHECK, mode: "perRow" }), checking()];
};
test("AU-119 · AU-203 · a run that waits having saved something offers both: «Cancelar la espera» leaves what it saved, to be undone or not (task 263)", async ({
  page,
}) => {
  await open(page, savedAndWaits());
  await openCanvas(page, "Cerrar el mes", 3);
  await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
  const bar = page.locator(".auto-run-bar");
  const stop = bar.getByRole("button", { name: "Cancelar la espera" });
  const undo = bar.getByRole("button", { name: "Deshacer lo que hizo" });
  await expect(undo).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/cancelar-o-deshacer.png` });
  // Refused or with no connection it still waits, and it is said.
  const on = "POST api/agent/automations/";
  await fault(page, { on, status: 500, error: "disk" });
  await stop.click();
  await expect(page.locator(".toast")).toContainText("el servidor de Boni ha fallado");
  await fault(page, { on });
  await stop.click();
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(items(page).nth(0)).toContainText("Esperando · hasta");
  await fault(page, null);
  await stop.click();
  await expect(page.locator(".toast")).toContainText("Espera cancelada");
  await expect(items(page).nth(0)).toContainText("Cancelada");
  await expect(stop).toHaveCount(0);
  await undo.click();
  await expect(page.locator(".toast")).toContainText("Ejecución deshecha");
  await expect(undo).toHaveCount(0);
  // Its wait ended while he looked at it: said, and nothing is undone.
  await items(page).nth(1).click();
  await expect(stop).toBeVisible();
  await elsewhere(page, "POST", `api/agent/automations/${CLOSE}/runs/r_01jdos/undo`, {
    wait: true,
  });
  await stop.click();
  await expect(page.locator(".toast")).toContainText("Ya no esperaba");
  await expect(undo).toBeVisible();
  expect(
    await page.evaluate(() => (window as never as { __autoUndo: string[] }).__autoUndo),
  ).toEqual(["r_01juna wait", "r_01juna", "r_01jdos wait", "r_01jdos wait"]);
});

test("AU-119 · AU-203 · with a server of before, a run that waits having saved nothing is stopped with «Cancelar la espera»; one whose wait ended meanwhile is left as it is", async ({
  page,
}) => {
  await open(page, withRuns(), { beforeStop: true });
  await openCanvas(page, "Cerrar el mes", 3);
  await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
  const bar = page.locator(".auto-run-bar");
  const stop = bar.getByRole("button", { name: "Cancelar la espera" });
  await expect(stop).toBeVisible();
  await expect(bar.getByRole("button", { name: "Deshacer lo que hizo" })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/cancelar-la-espera.png` });
  await press(page, "Tab");
  await stop.focus();
  await press(page, "Enter");
  await expect(page.locator(".toast")).toContainText("Espera cancelada");
  await expect(items(page).nth(0)).toContainText("Cancelada");
  await expect(stop).toHaveCount(0);
  // The second one is stopped in another tab while he looks at it: only that one asks for it.
  await items(page).nth(1).click();
  await expect(stop).toBeVisible();
  await elsewhere(page, "POST", `api/agent/automations/${CLOSE}/runs/r_01jotra/undo`);
  await stop.click();
  await expect(page.locator(".toast")).toContainText("Ya no esperaba");
  await expect(items(page).nth(1)).not.toContainText("Esperando");
  expect(
    await page.evaluate(() => (window as never as { __autoUndo: string[] }).__autoUndo),
  ).toEqual(["r_01jhora", "r_01jotra"]);
});

test("AU-119 · a test says until when it would wait and how many groups it would make", async ({
  page,
}) => {
  const waits = {
    ...closing(),
    ...row([
      start(),
      step("s_01jesperar", "Esperar", "wait", { how: "for", amount: 2, unit: "hours" }),
      step("s_01jtandas", "Por tandas", "batch", { size: 10 }),
    ]),
  };
  const one = {
    rows: { "in:main": [{ json: {}, label: {} }], "out:main": [{ json: {}, label: {} }] },
  };
  const steps = {
    s_inicio: one,
    s_01jesperar: { ...one, wait: { until: Date.now() + HOUR * 2 } },
    s_01jtandas: { ...one, batch: { size: 10, groups: 3 } },
  };
  await open(page, [testOf(steps, { kept: 60_000 }, waits)]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jesperar");
  await expect(salida(page)).toContainText("Esperaría hasta el");
  await press(page, "Escape");
  await openStep(page, "s_01jtandas");
  await expect(salida(page)).toContainText("3 tandas");
});

test("AU-112 · AU-119 · with a server from before them none of it is offered, and a choice made on an empty canvas says so", async ({
  page,
}) => {
  await open(page, [closing(row([start()])), { id: WARN, name: "Vacía", updated: 1 }], {
    beforeCalls: true,
  });
  await openCanvas(page, "Cerrar el mes", 1);
  await openStep(page, "s_inicio");
  await expect(param(page, "startFrom")).toContainText("Páginas");
  await expect(param(page, "startFrom")).not.toContainText("Otras automatizaciones");
  await press(page, "Escape");
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(panel(page)).toBeVisible();
  for (const name of ["Esperar", "Por tandas", "Llamar automatización", "Devolver"])
    await expect(panel(page).getByRole("button", { name, exact: true })).toHaveCount(0);
});

// An empty canvas asks the server nothing until one is chosen (AU-61): both servers of before, the one with F17 and the
// one with no route at all, are told then.
for (const before of ["beforeCalls", "beforePages"] as const)
  test(`AU-118 · chosen on an empty canvas with a server from before (${before}), «Falla una automatización» says so and adds nothing`, async ({
    page,
  }) => {
    await open(page, [{ id: WARN, name: "Vacía", updated: 1 }], { [before]: true });
    await openCanvas(page, "Vacía", 0);
    await pick(page, "Falla una automatización");
    await expect(page.locator(".toast")).toContainText("Este paso necesita un servidor más nuevo");
    await expect(page.locator(".auto-card")).toHaveCount(0);
    await pick(page, "Disparado por el usuario");
    await expect(page.locator(".auto-card")).toHaveCount(1);
  });

test("AU-112 · AU-119 · with none to call the list says how to open one; what is past the limit is said in its step; Esc keeps what was chosen and leaves the keys on the step", async ({
  page,
}) => {
  const past = (id: string, key: string) => ({
    code: "param.value",
    severity: "error",
    step: id,
    param: key,
  });
  const steps = [
    start(),
    step("s_01jllamar", "Llamar automatización", "call", {}),
    step("s_01jesperar", "Esperar", "wait", { how: "for", amount: 2, unit: "days" }),
    step("s_01jtandas", "Por tandas", "batch", { size: 10 }),
  ];
  await open(page, [
    {
      ...closing(row(steps)),
      publish: { blocks: [past("s_01jesperar", "amount"), past("s_01jtandas", "size")] },
    },
    alone,
  ]);
  await openCanvas(page, "Cerrar el mes", 4);
  await openStep(page, "s_01jllamar");
  await expect(view(page)).toContainText(
    "Ninguna se puede llamar: publica una con «Otras automatizaciones» en «La pueden iniciar»",
  );
  await press(page, "Escape");
  await openStep(page, "s_01jesperar");
  await param(page, "amount").locator("input").first().fill("31");
  await press(page, "Tab");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await openStep(page, "s_01jesperar");
  await expect(param(page, "amount").locator("input").first()).toHaveValue("31");
  await press(page, "Escape");
  await openStep(page, "s_01jtandas");
  await param(page, "size").locator("input").first().fill("1001");
  await press(page, "Tab");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  // The keys go on working on the step it left: Enter opens it again.
  await press(page, "Enter");
  await expect(param(page, "size").locator("input").first()).toHaveValue("1001");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps.map((s) => s.params))
    .toMatchObject([{}, {}, { amount: 31 }, { size: 1001 }]);
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".auto-modal").getByText("Este valor no vale aquí")).toHaveCount(2);
  await press(page, "Escape");
  await expect(page.locator(".auto-modal")).toHaveCount(0);
  for (const id of ["s_01jesperar", "s_01jtandas"])
    await expect(
      card(page, id).getByRole("img", { name: "Este valor no vale aquí" }),
    ).toBeVisible();
});

test("AU-112 · with the server down while it is chosen the change stays, and goes once it is back", async ({
  page,
}) => {
  await open(page, [closing(), checking()]);
  await openCanvas(page, "Cerrar el mes", 3);
  await openStep(page, "s_01jllamar");
  await expect.poll(async () => (await optionsIn(chosen(page))).length).toBe(2);
  await fault(page, { on: `PUT api/agent/automations/${CLOSE}/draft`, nothing: true });
  await chosen(page).selectOption({ label: "Revisar un mes" });
  await expect(param(page, "fields").getByLabel("Mes", { exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);
  await fault(page, null);
  await param(page, "fields").getByLabel("Mes", { exact: true }).fill("2026-11");
  await press(page, "Tab");
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params, { timeout: 15_000 })
    .toMatchObject({ automation: CHECK, fields: [{ key: "mes", value: "2026-11" }] });
});

test("AU-112 · Ctrl+Z gives the step the automation it had, one deleted in another tab says it is gone, and what the server refuses to publish is said in the step", async ({
  page,
}) => {
  const other = { ...checking(), id: "a_01jx9otra5m7n9q2r4t6v8w0y1", name: "Revisar un año" };
  const closed = {
    code: "automation.closed",
    severity: "error",
    step: "s_01jllamar",
    param: "automation",
  };
  await open(page, [
    closing({ publish: { blocks: [closed] } }, { automation: CHECK }),
    checking(),
    other,
  ]);
  await openCanvas(page, "Cerrar el mes", 3);
  const call = card(page, "s_01jllamar");
  await openStep(page, "s_01jllamar");
  await chosen(page).selectOption({ label: "Revisar un año" });
  await view(page).getByRole("button", { name: "Cerrar" }).click();
  await expect(call).toContainText("Revisar un año");
  await press(page, "Control+z");
  await expect(call).toContainText("Revisar un mes");
  await expect
    .poll(async () => (await lastDraft(page, CLOSE))?.steps[2]?.params.automation)
    .toBe(CHECK);
  await elsewhere(page, "DELETE", `api/agent/automations/${CHECK}`);
  await openStep(page, "s_01jllamar");
  await expect(chosen(page).locator("option:checked")).toHaveText("Ya no existe");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".auto-modal")).toContainText("No deja que otras la llamen");
});

test("AU-112 · AU-118 · in English, all of it", async ({ page }) => {
  await open(page, withRuns(), { language: "en" });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText("Cerrar el mes", { exact: true }).click();
  await card(page, "s_01jllamar").dblclick();
  await expect(view(page)).toContainText("Once per row");
  await press(page, "Escape");
  await head(page).getByRole("tab", { name: "Runs" }).click();
  await expect(items(page).nth(1)).toContainText("Waiting for another automation");
  await head(page).getByRole("tab", { name: "Editor" }).click();
  await head(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".auto-modal")).toContainText("Revisar un mes");
  await expect(page.locator(".auto-modal")).not.toContainText("Llama a");
});

/** The ones that hear a failure, wait and make groups, in one row. */
const hearing = {
  id: WARN,
  name: "Avisar de los fallos",
  updated: 1761990000000,
  ...row([
    step("s_01joye", "Falla una automatización", "failure", {
      which: "some",
      automations: [{ automation: ALONE }],
    }),
    step("s_01jesperar", "Esperar", "wait", { how: "until", at: "08:30" }),
    step("s_01jtandas", "Por tandas", "batch", { size: 10 }),
  ]),
};
test("AU-118 · AU-119 · in English, the failure, the wait and the groups", async ({ page }) => {
  await open(page, [hearing, alone], { language: "en" });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText(hearing.name, { exact: true }).click();
  await openStep(page, "s_01joye");
  await expect(view(page)).toContainText("Tested with the last failure");
  await press(page, "Escape");
  await openStep(page, "s_01jesperar");
  await expect(view(page)).toContainText(
    "With no day, the next time it is that hour. 30 days at most",
  );
  await press(page, "Escape");
  await openStep(page, "s_01jtandas");
  await expect(view(page)).toContainText("Rows per");
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-119 · AU-203 · in English, a run that waits is stopped, and what it saved undone, within the screen (task 263)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, savedAndWaits(), { language: "en" });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText("Cerrar el mes", { exact: true }).first().tap();
    await page.getByRole("tab", { name: "Runs" }).tap();
    await items(page).first().tap();
    const stop = page.getByRole("button", { name: "Stop waiting" });
    const undo = page.getByRole("button", { name: "Undo what it did" });
    for (const b of [stop, undo]) {
      const box = await b.boundingBox();
      expect((box?.x ?? 999) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    }
    await stop.tap();
    await expect(page.locator(".toast")).toContainText("Wait cancelled");
    await expect(stop).toHaveCount(0);
    await undo.tap();
    await expect(page.locator(".toast")).toContainText("Run undone");
  });
  test("AU-118 · AU-119 · the failure, the wait and the groups are read whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    // Two cards are what the canvas of a phone fits: each of the three is opened from one of its own.
    const [oye, esperar, tandas] = hearing.steps;
    const cards = [
      ["s_01joye", oye, "Copia de seguridad"],
      ["s_01jesperar", esperar, "Como mucho, 30 días"],
      ["s_01jtandas", tandas, "Filas por tanda"],
    ] as const;
    for (const [id, one, text] of cards) {
      if (!one) throw new Error(id);
      await open(page, [{ ...hearing, ...row(id === "s_01joye" ? [one] : [start(), one]) }, alone]);
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Páginas/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
      await page.getByText(hearing.name, { exact: true }).first().tap();
      await page.getByRole("button", { name: "Encajar" }).tap();
      await card(page, id).tap();
      await expect(view(page)).toContainText(text);
      expect(await inside(page)).toBe(0);
      await page.screenshot({ path: `${SHOTS}/movil-${id}.png` });
    }
  });
  test("AU-112 · AU-119 · a call, its fields and its runs are read whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const asked = { automation: CHECK, fields: [{ key: "mes", value: "2026-11" }] };
    await open(page, [
      closing({
        ...row([start(), step("s_01jllamar", "Llamar automatización", "call", asked)]),
        published: { versions: 1 },
        runs: runs(),
      }),
      checking({ name: MARKUP, runs: calledRuns() }),
    ]);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText("Cerrar el mes", { exact: true }).first().tap();
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await page.getByRole("button", { name: "Encajar" }).tap();
    await card(page, "s_01jllamar").tap();
    await expect(param(page, "automation")).toContainText(MARKUP);
    await expect(param(page, "fields")).toContainText("Tope de páginas");
    expect(await inside(page)).toBe(0);
    const value = param(page, "fields").getByLabel("Tope de páginas", { exact: true });
    await value.scrollIntoViewIfNeeded();
    expect((await value.boundingBox())?.width).toBeGreaterThan(120);
    await page.screenshot({ path: `${SHOTS}/llamar-movil.png` });
    await view(page).getByRole("button", { name: "Cerrar" }).tap();
    await head(page).getByRole("tab", { name: "Ejecuciones" }).tap();
    await expect(items(page).nth(1)).toContainText("Esperando a otra automatización");
    await page.screenshot({ path: `${SHOTS}/ejecuciones-movil.png` });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });
});
