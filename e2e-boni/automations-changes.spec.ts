/**
 * What starts an automation when his own data changes, on the screen (docs/automatizaciones.md §5.9, phase F18):
 * «Cuando cambia una colección» (AU-113) and «Al subir un archivo» (AU-117) chosen, filled and tried with a row, and how
 * «Ejecuciones» and «Publicar» say it. What starts them, and its limits, is apps/server/src/automations/changes.test.ts's;
 * here, what is seen and what is sent.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { arrow, step, testOf } from "./automation-data.ts";
import {
  BEFORE,
  card,
  entrada,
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
  saved,
  testGo,
  testsAsked,
  view,
} from "./automations-kit.ts";
import { type FakeRun, fault, type Options, openApp } from "./fixtures.ts";

const ID = "a_01jx9cambia5m7n9q2r4t6v8w0";
const HOUR = 3_600_000;
const row = (steps: ReturnType<typeof step>[]) => ({
  steps,
  arrows: steps.slice(1).map((s, i) => arrow(steps[i]?.id ?? "", s.id)),
  places: steps.map((s, i) => ({ step: s.id, x: 0, y: i * 160 })),
});
const LONG = { where: [{ field: "paginas", op: "gt", value: 300 }] };
const changes = (params: Record<string, unknown> = {}) =>
  step("s_01jcambia", "Cuando cambia Libros", "change", { collection: "libros", ...params });
const tells = step("s_01javisar", "Avisar", "notify", {
  text: { expr: "{{ $json.titulo }}" },
  mode: "perRow",
});
/** «Avisar de los libros largos»: the notice of the criterion, over the books of the samples. */
const longBooks = (over: Record<string, unknown> = {}) => ({
  id: ID,
  name: "Avisar de los libros largos",
  updated: 1761990000000,
  ...row([changes({ on: ["created"], ...LONG }), tells]),
  ...over,
});
const open = (page: Page, automations: Options["automations"], more: Partial<Options> = {}) =>
  openApp(page, "/?still", { automations, agent: BEFORE(), ...more });
const trigger = async (page: Page) => (await lastDraft(page, ID))?.steps[0]?.params;
const row1 = (page: Page) => entrada(page).getByLabel("Fila", { exact: true });
const inside = (page: Page) =>
  view(page).evaluate((el) => {
    const w = document.documentElement.clientWidth;
    return [...el.querySelectorAll(".auto-param *, .auto-test-data *")].filter((x) => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && (r.right > w + 0.5 || r.left < -0.5);
    }).length;
  });

test("AU-113 · «Cuando cambia una colección» is chosen and filled: the collection names it, «Se modifica» asks which fields, and its conditions take only fixed values", async ({
  page,
}) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }]);
  await openCanvas(page, "Vacía", 0);
  await pick(page, "Cuando cambia una colección");
  await expect(view(page)).toBeVisible();
  // Born hearing new rows, and nothing asked about fields yet.
  const on = param(page, "on");
  await expect(on.getByLabel("Se crea una fila")).toBeChecked();
  await expect(on.getByLabel("Se modifica una fila")).not.toBeChecked();
  await expect(param(page, "fields")).toHaveCount(0);
  await param(page, "collection").locator("select").selectOption({ label: "Libros" });
  await on.getByLabel("Se modifica una fila").check();
  await expect(param(page, "fields")).toContainText("Solo si cambian estos campos");
  await param(page, "fields").getByRole("button", { name: "Añadir" }).click();
  const field = param(page, "fields").locator("select");
  await expect.poll(() => optionsIn(field)).toContain("Páginas");
  await field.selectOption({ label: "Páginas" });
  const where = param(page, "where");
  await expect(where).toContainText("Solo estas filas");
  await where.getByRole("button", { name: "Añadir filtro" }).click();
  await expect(where.locator(".auto-value")).toHaveCount(0);
  await expect
    .poll(() => trigger(page))
    .toMatchObject({
      collection: "libros",
      on: ["created", "updated"],
      fields: [{ field: "paginas" }],
    });
  await expect(param(page, "fields").locator(".auto-entry-line").first()).toContainText("Páginas");
  expect(await inside(page)).toBe(0);
  await page.screenshot({ path: `${SHOTS}/cambia.png` });
  await view(page).getByRole("button", { name: "Cerrar" }).click();
  await expect(page.locator(".auto-card-name")).toHaveText(["Cuando cambia Libros"]);
  // It always hears something: the last one left cannot be taken off.
  await page.locator(".auto-card").dblclick();
  await on.getByLabel("Se crea una fila").uncheck();
  await expect(on.getByLabel("Se modifica una fila")).toBeDisabled();
});

test("AU-113 · AU-94 · it is tried with the last row that would count, or with the one chosen, which stays for the next try", async ({
  page,
}) => {
  await open(
    page,
    [{ ...longBooks(), test: testOf({ s_01jcambia: { out: { main: 1 } }, s_01javisar: {} }) }],
    { agenda: true },
  );
  await openCanvas(page, "Avisar de los libros largos", 2);
  // Nothing asked first: it is the server that finds the row.
  await testGo(page).click();
  await expect.poll(async () => (await testsAsked(page)).at(-1)).toMatchObject({ fields: {} });
  await openStep(page, "s_01jcambia");
  await expect(entrada(page)).toContainText(
    "Sin elegir ninguna, se prueba con la última que valdría",
  );
  await expect.poll(async () => (await optionsIn(row1(page))).length).toBeGreaterThan(1);
  const id = await row1(page).locator("option").nth(1).getAttribute("value");
  await row1(page).selectOption(id);
  await page.screenshot({ path: `${SHOTS}/cambia-fila.png` });
  await press(page, "Escape");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await testGo(page).click();
  await expect.poll(async () => (await testsAsked(page)).at(-1)?.fields.id).toBe(id);
  await openStep(page, "s_01jcambia");
  await expect(row1(page)).toHaveValue(id ?? "");
  // Of another collection it is no row: the server finds one again.
  await param(page, "collection").locator("select").selectOption({ label: "Tareas" });
  await expect(row1(page)).toHaveValue("");
});

test("AU-113 · AU-94 · with no connection for the rows, «Fila» offers none and it is tried with the last one all the same", async ({
  page,
}) => {
  await open(page, [longBooks()]);
  await openCanvas(page, "Avisar de los libros largos", 2);
  await fault(page, { on: "GET api/data/types/" });
  await openStep(page, "s_01jcambia");
  await expect(row1(page)).toHaveAttribute("aria-busy", "true");
  await expect.poll(() => optionsIn(row1(page))).toEqual(["—"]);
  await view(page).getByRole("button", { name: "Probar paso" }).first().click();
  await expect.poll(async () => (await testsAsked(page)).at(-1)).toMatchObject({ fields: {} });
});

test("AU-113 · a step after it can use what happened and what a field held before, by their names", async ({
  page,
}) => {
  await open(page, [
    {
      ...longBooks(),
      ...row([changes({ on: ["updated"] }), step("s_01jfiltrar", "Filtrar", "filter")]),
    },
  ]);
  await openCanvas(page, "Avisar de los libros largos", 2);
  await openStep(page, "s_01jfiltrar");
  await param(page, "where").getByRole("button", { name: "Añadir filtro" }).click();
  const names = await optionsIn(param(page, "where").locator("select").first());
  expect(names).toEqual(expect.arrayContaining(["Páginas", "Qué pasó", "Páginas (antes)"]));
});

test("AU-117 · «Al subir un archivo» asks the collection and the kind of file", async ({
  page,
}) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }]);
  await openCanvas(page, "Vacía", 0);
  await pick(page, "Al subir un archivo");
  await expect(param(page, "kind").locator("select")).toHaveValue("any");
  await param(page, "kind").locator("select").selectOption({ label: "PDF" });
  await param(page, "collection").locator("select").selectOption({ label: "Libros" });
  await expect.poll(() => trigger(page)).toMatchObject({ collection: "libros", kind: "pdf" });
  await view(page).getByRole("button", { name: "Cerrar" }).click();
  await expect(page.locator(".auto-card-name")).toHaveText(["Al subir un archivo a Libros"]);
  await expect(page.locator(".auto-card")).toContainText("PDF");
});

test("AU-113 · AU-62 · refused by the server or with no connection, what is chosen stays and is saved when it is back; Esc keeps it and Ctrl+Z takes it back", async ({
  page,
}) => {
  await open(page, [longBooks()], { agenda: true });
  await openCanvas(page, "Avisar de los libros largos", 2);
  await openStep(page, "s_01jcambia");
  const collection = param(page, "collection").locator("select");
  const on = `PUT api/agent/automations/${ID}/draft`;
  await fault(page, { on, status: 500 });
  await param(page, "on").getByLabel("Se elimina una fila").check();
  await expect(saved(page)).toContainText("Sin guardar");
  await fault(page, { on });
  await collection.selectOption({ label: "Tareas" });
  await expect(saved(page)).toContainText("Sin guardar");
  // The first Esc leaves the field, the second the step: neither takes back what was chosen.
  await press(page, "Escape");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(card(page, "s_01jcambia")).toContainText("Cuando cambia Tareas");
  await fault(page, null);
  await saved(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(saved(page)).toHaveText("Guardado");
  expect(await trigger(page)).toMatchObject({ collection: "tareas", on: ["created", "trashed"] });
  await press(page, "Control+z");
  await expect(card(page, "s_01jcambia")).toContainText("Cuando cambia Libros");
  await expect.poll(async () => (await trigger(page))?.collection).toBe("libros");
});

const NO_WRITES = { writes: [], asked: [], outside: false };
const change = (what: string) => ({ what, collection: "libros", name: "Libros", row: "r_1" });
const runs = (): FakeRun[] => [
  {
    id: "r_01jquedan",
    at: Date.now() - HOUR,
    state: "missed",
    startedBy: "change",
    error: { message: "changes.many", step: null, left: 40 },
  },
  {
    id: "r_01jnueva",
    at: Date.now() - HOUR * 2,
    startedBy: "change",
    line: NO_WRITES,
    change: change("created"),
  },
];
test("AU-113 · «Ejecuciones» says which change started a run and how many rows were left out; its row opens, and nothing offers «Ejecutar»", async ({
  page,
}) => {
  await open(page, [longBooks({ published: { versions: 1 }, runs: runs() })]);
  await openCanvas(page, "Avisar de los libros largos", 2);
  await expect(head(page).getByRole("button", { name: "Ejecutar", exact: true })).toHaveCount(0);
  await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
  const items = page.locator(".auto-runs-item");
  await expect(items.nth(0)).toContainText("No corrió con 40 filas: cambiaron demasiadas a la vez");
  await expect(items.nth(0)).toContainText("Cambió una colección");
  await items.nth(0).click();
  await expect(page.locator(".auto-run-bar")).toContainText("No corrió con 40 filas");
  await expect(page.getByRole("button", { name: "Ver la fila" })).toHaveCount(0);
  await expect(items.nth(1)).toContainText("Fila nueva en Libros");
  await page.screenshot({ path: `${SHOTS}/cambia-ejecuciones.png` });
  await items.nth(1).click();
  await page.locator(".auto-run-bar").getByRole("button", { name: "Ver la fila" }).click();
  await expect(page.locator(".auto-head")).toHaveCount(0);
});

test("AU-113 · «Ver la fila» of one deleted meanwhile says so and stays in the run; with no connection its page says it, with «Reintentar»", async ({
  page,
}) => {
  await open(page, [longBooks({ published: { versions: 1 }, runs: runs() })]);
  await openCanvas(page, "Avisar de los libros largos", 2);
  await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
  await page.locator(".auto-runs-item").nth(1).click();
  const see = page.locator(".auto-run-bar").getByRole("button", { name: "Ver la fila" });
  await fault(page, { on: "GET api/data/rows/r_1", status: 404, error: "not-found" });
  await see.click();
  await expect(page.locator(".toast")).toContainText("Esa fila se borró");
  await expect(see).toBeVisible();
  await fault(page, { on: "GET api/data/rows/r_1" });
  await see.click();
  await expect(page.locator(".main")).toContainText("conexión");
  await expect(page.locator(".main").getByRole("button", { name: "Reintentar" })).toBeVisible();
});

test("AU-113 · AU-96 · «Publicar» says what its writes start, a circle and itself; a collection with no files is said in the step", async ({
  page,
}) => {
  const starts = [
    { collection: "libros", name: "Ordenar la estantería", back: true },
    { collection: "libros", name: null, back: true },
  ];
  const noFile = {
    code: "collection.noFile",
    severity: "error",
    step: "s_01jcambia",
    param: "collection",
  };
  await open(page, [longBooks({ publish: { starts, blocks: [noFile] } })]);
  await openCanvas(page, "Avisar de los libros largos", 2);
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  const modal = page.locator(".auto-modal");
  await expect(modal).toContainText("puede iniciar «Ordenar la estantería», y al revés");
  await expect(modal).toContainText("Lo que escriba en Libros no la inicia a ella misma");
  await expect(modal).toContainText("Esta colección no tiene ningún campo de archivo");
  await page.screenshot({ path: `${SHOTS}/cambia-publicar.png` });
});

test("AU-113 · AU-117 · with a server from before neither is offered, and one chosen on an empty canvas says so", async ({
  page,
}) => {
  await open(page, [longBooks(), { id: `${ID}v`, name: "Vacía", updated: 1 }], {
    beforeChanges: true,
  });
  await openCanvas(page, "Avisar de los libros largos", 2);
  await page.locator(".auto-add-top").click();
  await panel(page).getByRole("button", { name: "Añadir otro disparador" }).click();
  await expect(panel(page).locator(".auto-start-row")).toHaveText([
    "Disparado por el usuario",
    "Programada",
    "Falla una automatización",
  ]);
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }], { beforeChanges: true });
  await openCanvas(page, "Vacía", 0);
  await pick(page, "Cuando cambia una colección");
  await expect(page.locator(".toast")).toContainText("Este paso necesita un servidor más nuevo");
  await expect(page.locator(".auto-card")).toHaveCount(0);
});

test("AU-113 · AU-117 · in English, all of it", async ({ page }) => {
  const starts = [{ collection: "libros", name: "Ordenar la estantería", back: true }];
  await open(
    page,
    [
      longBooks({
        published: { versions: 1, docs: { 1: { name: "Antes" } } },
        runs: runs(),
        publish: { starts },
      }),
    ],
    {
      language: "en",
    },
  );
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page
    .locator(".db-table tbody tr")
    .getByText("Avisar de los libros largos", { exact: true })
    .click();
  await openStep(page, "s_01jcambia");
  await expect(view(page)).toContainText("A row is created");
  await expect(view(page)).toContainText("Only these rows");
  await expect(view(page)).toContainText("it is tested with the last one that would count");
  await press(page, "Escape");
  await head(page).getByRole("tab", { name: "Runs" }).click();
  await expect(page.locator(".auto-runs-item").nth(0)).toContainText("Did not run with 40 rows");
  await expect(page.locator(".auto-runs-item").nth(1)).toContainText("New row in Libros");
  await page.locator(".auto-runs-item").nth(1).click();
  await expect(page.getByRole("button", { name: "See the row" })).toBeVisible();
  await head(page).getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".auto-modal")).toContainText("may start «Ordenar la estantería»");
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-113 · AU-74 · what starts it, its conditions and its runs are read whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const fields = [{ field: "paginas" }, { field: "titulo" }];
    await open(page, [
      longBooks({
        ...row([changes({ on: ["created", "updated", "trashed"], fields, ...LONG }), tells]),
        published: { versions: 1 },
        runs: runs(),
      }),
    ]);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText("Avisar de los libros largos", { exact: true }).first().tap();
    await page.getByRole("button", { name: "Encajar" }).tap();
    await card(page, "s_01jcambia").tap();
    await expect(param(page, "on")).toContainText("Se elimina una fila");
    expect(await inside(page)).toBe(0);
    await page.screenshot({ path: `${SHOTS}/cambia-movil.png` });
    await view(page).getByRole("button", { name: "Cerrar" }).tap();
    await head(page).getByRole("tab", { name: "Ejecuciones" }).tap();
    await expect(page.locator(".auto-runs-item").nth(0)).toContainText("No corrió con 40 filas");
    await expect(page.locator(".auto-runs-item").nth(1)).toContainText("Fila nueva en Libros");
    await page.screenshot({ path: `${SHOTS}/cambia-ejecuciones-movil.png` });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.locator(".auto-runs-item").nth(1).tap();
    await page.getByRole("button", { name: "Ver la fila" }).tap();
    await expect(page.locator(".auto-run-bar")).toHaveCount(0);
  });
});

/** Whether a box shows the words it holds: measured in its own letter, beside its arrow. */
const readWhole = (box: Locator) =>
  box.evaluate((el: HTMLSelectElement | HTMLInputElement) => {
    const s = getComputedStyle(el);
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) return "no canvas";
    pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const words = "selectedOptions" in el ? (el.selectedOptions[0]?.text ?? "") : el.value;
    const room =
      el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
    return pen.measureText(words).width + 16 <= room ? "whole" : `«${words}» in ${room} px`;
  });

test("D-194 · a condition of «Cuando cambia una colección» is read whole: its field, «menor que» and a negative figure, each in its box", async ({
  page,
}) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }]);
  await openCanvas(page, "Vacía", 0);
  await pick(page, "Cuando cambia una colección");
  await param(page, "collection").locator("select").selectOption({ label: "Libros" });
  const where = param(page, "where");
  await where.getByRole("button", { name: "Añadir filtro" }).click();
  await where.getByRole("combobox", { name: "Propiedad" }).selectOption({ label: "Páginas" });
  await where.getByRole("combobox", { name: "Condición" }).selectOption({ label: "menor que" });
  await where.getByRole("spinbutton").fill("-1250");
  // A day against today has one box more: the third goes under, as the figure does, never beside them.
  await where.getByRole("button", { name: "Añadir filtro" }).click();
  const day = where.locator(".db-filter-row").nth(1);
  await day.getByRole("combobox", { name: "Propiedad" }).selectOption({ label: "Terminado" });
  const [op, value] = [day.locator(".input").nth(1), day.locator(".input").nth(2)];
  await expect(value).toBeVisible();
  const ends = (r: { y: number; height: number } | null) => (r ? r.y + r.height : Number.NaN);
  expect((await value.boundingBox())?.y).toBeGreaterThanOrEqual(ends(await op.boundingBox()));
  const boxes = await where.locator(".db-filter-row").locator("select.input, input.input").all();
  expect(boxes.length).toBeGreaterThanOrEqual(6);
  for (const box of boxes) expect(await readWhole(box)).toBe("whole");
});

test("D-194 · a field of «Buscar por» is read whole on a computer's screen: its name goes over it", async ({
  page,
}) => {
  const keeps = step("s_01jguarda", "Guardar libro", "collection", {
    action: "upsert",
    collection: "libros",
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, [{ id: ID, name: "Guarda", updated: 1, ...row([changes(), keeps]) }]);
  await openCanvas(page, "Guarda", 2);
  await openStep(page, keeps.id);
  const by = param(page, "match");
  await by.getByRole("button", { name: "Añadir" }).click();
  const field = by.locator(".auto-entry-body select");
  await expect.poll(async () => (await optionsIn(field)).length).toBeGreaterThan(1);
  // The name of a field of eighteen letters, as «Última modificación»: no sample has one so long.
  await field.evaluate((el: HTMLSelectElement) => {
    el.add(new Option("Última modificación", "x", true, true));
  });
  expect(await readWhole(field)).toBe("whole");
});
