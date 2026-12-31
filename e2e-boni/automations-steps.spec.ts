/**
 * «Automatizaciones» on the screen, F14b (docs/automatizaciones.md §5.7, §5.8), its second half: adding a step, the
 * step's view, dragging a field, a sea of options and «Probar». The list and the canvas are automations.spec.ts, which
 * says how these tests are written; what both use is automations-kit.ts. Two files so that each runs on its own
 * machine in CI (docs/principios.md, T-21; task 206).
 */
import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { CATALOGUE, paramsOf } from "../packages/automations/src/catalogue.ts";
import { breakDrawing, expectFaults } from "../packages/faults/src/index.ts";
import { ALL_DONE, arrow, books, step, TESTED, testOf } from "./automation-data.ts";
import {
  asked,
  at,
  BEFORE,
  bar,
  CANVAS,
  CHAIN,
  CITED,
  CONDITIONS,
  card,
  cards,
  choose,
  citedTested,
  countOn,
  drag,
  dragOnto,
  entrada,
  exprOf,
  FIVE_MIN,
  head,
  KINDS,
  lastDraft,
  list,
  logLine,
  middle,
  NONE_PASS,
  nameBox,
  nameIn,
  openCanvas,
  openStep,
  optionsIn,
  panel,
  param,
  paramRows,
  pick,
  press,
  rowsAsked,
  SEA,
  SHOTS,
  SI_FAILS,
  salida,
  samplesAsked,
  saved,
  schemaField,
  serverDown,
  settled,
  showAs,
  stateOf,
  testBar,
  testGo,
  testsAsked,
  VIEWED,
  view,
} from "./automations-kit.ts";
import { openApp } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("adding a step", () => {
  test("AU-69 · the panel is on the right with its search on top: on an empty canvas it asks «Disparador» and lists the triggers; then the three categories of F14b by what one wants to do, and «Añadir otro disparador» last; «Colección» shows its actions as phrases", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: BEFORE() });
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    // On an empty canvas: «Disparador» and the triggers («Programada» since F14d S3), at the right, the search on
    // top.
    const p = panel(page);
    await expect(p.locator("h2")).toHaveText(["Disparador", "Plantillas"]);
    await expect(p.locator("> ul .auto-start-row")).toHaveText([
      "Disparado por el usuario",
      "Programada",
      "Cuando cambia una colección",
      "Al subir un archivo",
      "Falla una automatización",
      "Llega un correo",
    ]);
    await expect(
      p.locator("> *").first().getByRole("textbox", { name: "Buscar un paso" }),
    ).toBeVisible();
    const canvas = await page.locator(".auto-canvas").boundingBox();
    const side = await p.boundingBox();
    expect(
      Math.abs((side?.x ?? 0) + (side?.width ?? 0) - ((canvas?.x ?? 0) + (canvas?.width ?? 0))),
    ).toBeLessThan(2);
    await p.getByRole("button", { name: "Disparado por el usuario", exact: true }).click();
    await expect(cards(page)).toHaveCount(1);
    await expect(panel(page)).toHaveCount(0);
    // The step chosen opens (AU-65); Esc closes its view.
    await expect(view(page)).toBeVisible();
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
    // Then: the categories built so far (F14b's three, F15's two and F17's «Actuar en una página»), said by what one
    // wants to do, each step in one; «Añadir otro disparador» last.
    await page.locator(".auto-add-top").click();
    await expect(p.locator("h3")).toHaveText([
      "Leer o escribir en una colección",
      "Transformar filas",
      "Decidir el camino",
      "Usar IA",
      "Preguntar o avisar",
      "Actuar en una página",
    ]);
    const all = await p.locator(".auto-start-row").allTextContents();
    expect(new Set(all).size).toBe(all.length);
    await expect(p.locator(".auto-panel-section").first().locator(".auto-start-row")).toHaveText([
      "Buscar filas",
      "Leer una fila",
      "Crear una fila",
      "Modificar filas",
      "Crear o modificar",
      "Eliminar filas",
      "Contar o sumar",
      "Consultar una web",
    ]);
    await expect(p.locator("> *").last()).toHaveText("Añadir otro disparador");
    await page.screenshot({ path: `${SHOTS}/automation-add.png` });
    await p.getByRole("button", { name: "Añadir otro disparador" }).click();
    await expect(p.locator(".auto-start-row")).toHaveText([
      "Disparado por el usuario",
      "Programada",
      "Cuando cambia una colección",
      "Al subir un archivo",
      "Falla una automatización",
    ]);
  });
  test("AU-69 · the search looks in every category at once by a step's name and its actions', and with nothing found says «Nada con «…»»; under 1100 px the panel goes over the canvas", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await page.locator(".auto-add-top").click();
    const find = panel(page).getByRole("textbox", { name: "Buscar un paso" });
    await expect(find).toBeFocused();
    // By a step's name, in every category at once.
    await find.pressSequentially("una", { delay: 60 });
    const rows = panel(page).locator(".auto-start-row");
    await expect(rows).toContainText(["Leer una fila", "Crear una fila", "Separar una lista"]);
    await expect(panel(page).locator("h3")).toHaveCount(0);
    // By an action's name: «Diferencia» is an action of «Fecha».
    await find.fill("");
    await find.pressSequentially("diferencia", { delay: 60 });
    await expect(rows).toHaveText(["Fecha"]);
    // Nothing found.
    await find.fill("");
    await find.pressSequentially("zzz", { delay: 60 });
    await expect(rows).toHaveCount(0);
    await expect(panel(page)).toContainText("Nada con «zzz»");
    // Under 1100 px: over the canvas, which keeps its width.
    await page.setViewportSize({ width: 1000, height: 800 });
    // Both read at once: the page's margin for Boni's circle follows the new width a moment later.
    const lost = await page
      .locator(".auto-canvas")
      .evaluate((el) => el.clientWidth - (el.querySelector(".auto-flow")?.clientWidth ?? 0));
    expect(Math.abs(lost)).toBeLessThan(3);
    const flow = await page.locator(".auto-flow").boundingBox();
    const over = await panel(page).boundingBox();
    expect(over?.x ?? 0).toBeLessThan((flow?.x ?? 0) + (flow?.width ?? 0));
    // Nothing goes sideways, down to a phone's width.
    for (const width of [1000, 390]) {
      await page.setViewportSize({ width, height: 800 });
      // Once the layout has followed the new width.
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBe(true);
    }
  });
  test("AU-69 · the step chosen in the panel opens in its view: the trigger of an empty canvas, and a step after it", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: BEFORE() });
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await pick(page, "Disparado por el usuario");
    await expect(cards(page)).toHaveCount(1);
    const trigger = (await cards(page).getAttribute("data-step")) as string;
    await expect(view(page)).toHaveAttribute("data-step", trigger);
    await expect(view(page).getByRole("region", { name: "Entrada" })).toContainText(
      "Datos de prueba",
    );
    await press(page, "Escape");
    await page.locator(".auto-add-top").click();
    await pick(page, "Buscar filas");
    await expect(view(page)).toBeVisible();
    await expect(nameIn(page)).toHaveValue("Buscar filas");
    await expect(view(page)).not.toHaveAttribute("data-step", trigger);
  });
  test("AU-86 · a new step is named by what it does («Buscar filas», «Buscar filas en Libros» with its collection); a second «Filtrar» is «Filtrar 2»; a step renamed keeps its name", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    // A collection's step named with it, as the server keeps it.
    await expect(card(page, "s_01jbuscar").locator(".auto-card-name")).toHaveText(
      "Buscar filas en Libros",
    );
    // New: by its action, with no collection yet; a name taken gets a number.
    await page.locator(".auto-add-top").click();
    await choose(page, "Buscar filas");
    await expect(page.locator(".auto-card.selected .auto-card-name")).toHaveText("Buscar filas");
    await page.locator(".auto-add-top").click();
    await choose(page, "Filtrar");
    const second = page.locator(".auto-card.selected");
    await expect(second.locator(".auto-card-name")).toHaveText("Filtrar 2");
    // Renamed on its card from «⋯»: the new name, saved; Esc leaves it as it was.
    await bar(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
    const box = page.getByRole("textbox", { name: "Cambiar nombre" });
    await expect(box).toBeFocused();
    await box.fill("Solo los pendientes");
    await box.press("Escape");
    await expect(second.locator(".auto-card-name")).toHaveText("Filtrar 2");
    await bar(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
    await box.pressSequentially("Solo los pendientes", { delay: 40 });
    await box.press("Enter");
    await expect(second.locator(".auto-card-name")).toHaveText("Solo los pendientes");
    await expect(saved(page)).toHaveText("Guardado");
    expect((await lastDraft(page, CHAIN.id))?.steps.map((s) => s.name)).toEqual([
      "Disparado por el usuario",
      "Buscar filas en Libros",
      "Filtrar",
      "Ordenar",
      "Buscar filas",
      "Solo los pendientes",
    ]);
  });
  test("AU-86 · the name follows the step's collection, chosen in its view, until the owner renames it", async ({
    page,
  }) => {
    // «agenda» brings Tareas, a second collection to choose.
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE(), agenda: true });
    await openCanvas(page, VIEWED.name, 5);
    const nueva = card(page, "s_01jnueva").locator(".auto-card-name");
    await openStep(page, "s_01jnueva");
    const collection = param(page, "collection").getByRole("combobox");
    await collection.selectOption({ label: "Tareas" });
    await expect(nueva).toHaveText("Buscar filas en Tareas");
    await expect(nameIn(page)).toHaveValue("Buscar filas en Tareas");
    // A name taken gets a number.
    await collection.selectOption({ label: "Libros" });
    await expect(nueva).toHaveText("Buscar filas en Libros 2");
    // Renamed in the header: the collection no longer names it.
    await nameIn(page).fill("Mis libros");
    await nameIn(page).press("Enter");
    await expect(nueva).toHaveText("Mis libros");
    await collection.selectOption({ label: "Tareas" });
    await expect(nueva).toHaveText("Mis libros");
    await expect(saved(page)).toHaveText("Guardado");
    const kept = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jnueva");
    expect(kept?.name).toBe("Mis libros");
    expect(kept?.params.collection).toBe("tareas");
  });
  test("AU-83 · another collection chosen leaves what named its fields marked and as it was: the card and the parameter say which field is missing, before any test; Ctrl+Z takes the mark off", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE(), agenda: true });
    await openCanvas(page, VIEWED.name, 5);
    await expect(page.locator(".auto-card.problem")).toHaveCount(0);
    await openStep(page, "s_01jbuscar");
    await param(page, "collection").getByRole("combobox").selectOption({ label: "Tareas" });
    // Its own condition names «Estado», which Tareas does not have: said, and still there with its value.
    const own = param(page, "where");
    await expect(own.locator(".auto-param-lost")).toHaveText(
      "La colección no tiene el campo «Estado»",
    );
    await expect(own.locator(".db-filter-row.bad")).toHaveCount(1);
    const chosen = (l: ReturnType<Page["locator"]>) =>
      l
        .locator("select")
        .evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).selectedOptions[0]?.text));
    expect(await chosen(own.locator(".db-filter-row"))).toEqual(["Estado", "es", "Pendiente"]);
    await press(page, "Escape");
    // The step after it, not touched, too.
    const after = card(page, "s_01jfiltrar");
    await expect(after).toHaveClass(/\bproblem\b/);
    await expect(after.locator(".auto-card-mark")).toHaveAttribute(
      "title",
      "Falta el campo «Páginas» en las filas que llegan",
    );
    await openStep(page, "s_01jfiltrar");
    const where = param(page, "where");
    await expect(where.locator(".auto-param-lost")).toHaveText(
      "Falta el campo «Páginas» en las filas que llegan",
    );
    await expect(where.getByRole("combobox", { name: "Propiedad" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(await chosen(where.locator(".db-filter-row"))).toEqual(["Páginas", "mayor que"]);
    await press(page, "Escape");
    // Nothing of what was chosen left the draft.
    await expect(saved(page)).toHaveText("Guardado");
    const kept = await lastDraft(page, VIEWED.id);
    expect(kept?.steps.find((s) => s.id === "s_01jfiltrar")?.params).toEqual(
      VIEWED.steps.find((s) => s.id === "s_01jfiltrar")?.params,
    );
    await press(page, "Control+z");
    await expect(page.locator(".auto-card.problem")).toHaveCount(0);
  });
  test("AU-83 · an option its field no longer has is marked and shown as gone, not as an empty choice (in English)", async ({
    page,
  }) => {
    const gone = {
      ...VIEWED,
      steps: VIEWED.steps.map((s) =>
        s.id === "s_01jbuscar"
          ? {
              ...s,
              params: { ...s.params, where: [{ field: "estado", op: "is", value: "o_vieja" }] },
            }
          : s,
      ),
    };
    await openApp(page, "/?still", { automations: [gone], agent: BEFORE(), language: "en" });
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Automations", exact: true })
      .click();
    await page.locator(".db-table tbody tr").getByText(VIEWED.name, { exact: true }).click();
    await expect(card(page, "s_01jbuscar")).toHaveClass(/\bproblem\b/);
    await openStep(page, "s_01jbuscar");
    const where = param(page, "where");
    await expect(where.locator(".auto-param-lost")).toHaveText("This value does not fit here");
    await expect(where.locator("select").last()).toHaveValue("o_vieja");
    await expect(where.locator("select").last().locator("option:checked")).toHaveText(
      "Removed option",
    );
  });
  test("AU-86 · renaming a step changes the chips that cite it (F: AU-21)", async ({ page }) => {
    await openApp(page, "/?still", { automations: [citedTested()], agent: BEFORE() });
    await openCanvas(page, CITED.name, 4);
    await openStep(page, "s_01jcrear");
    const fin = () => param(page, "fields").getByRole("textbox", { name: "Terminado" });
    await expect(fin().locator(".auto-chip")).toHaveText("Buscar filas en Libros › Título");
    await press(page, "Escape");
    await openStep(page, "s_01jbuscar");
    await nameIn(page).fill("Mis libros");
    await nameIn(page).press("Enter");
    await press(page, "Escape");
    await openStep(page, "s_01jcrear");
    await expect(fin().locator(".auto-chip")).toHaveText("Mis libros › Título");
    await expect(fin().locator(".auto-chip")).not.toHaveClass(/broken/);
    await expect.poll(() => exprOf(fin())).toBe("{{ $('Mis libros').first().titulo }}");
  });
  test("A-15 · with 200 steps, dragging a box, adding a step and «Ordenar» keep the canvas moving", async ({
    page,
  }, info) => {
    // A long automation: a trigger and 199 steps in a row, as Boni would place them.
    const many = Array.from({ length: 200 }, (_, i) =>
      i === 0
        ? step("s_inicio", "Disparado por el usuario", "manual")
        : step(`s_01jpaso${String(i).padStart(4, "0")}`, `Filtrar ${i + 1}`, "filter"),
    );
    const long = {
      id: "a_01jx8s6p8r0t2v4x6z8b0d2f4h",
      name: "Doscientos pasos",
      updated: 1761990000000,
      steps: many,
      arrows: many.slice(1).map((s, i) => arrow(many[i]?.id as string, s.id)),
    };
    await openApp(page, "/?still", { automations: [long], agent: BEFORE() });
    const rows = await list(page);
    await rows.getByText("Doscientos pasos", { exact: true }).click();
    await expect(cards(page)).toHaveCount(200);
    // The frames while a box is dragged at a person's pace.
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __run: boolean };
      w.__frames = [];
      w.__run = true;
      const tick = (t: number) => {
        w.__frames.push(t);
        if (w.__run) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const c = await middle(card(page, "s_inicio"));
    await drag(page, c, { x: c.x + 60, y: c.y + 200 });
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __run: boolean };
      w.__run = false;
      return w.__frames.slice(1).map((t, i) => t - (w.__frames[i] as number));
    });
    const worst = Math.max(...frames);
    const mean = frames.reduce((a, z) => a + z, 0) / frames.length;
    // A click and its change drawn: adding a step and «Ordenar».
    const timed = async (act: () => Promise<void>, done: () => Promise<void>) => {
      const t0 = clock();
      await act();
      await done();
      return clock() - t0;
    };
    const adding = await timed(
      async () => {
        await page.locator(".auto-add-top").click();
        await pick(page, "Limitar");
      },
      () => expect(cards(page)).toHaveCount(201),
    );
    await expect(view(page)).toBeVisible();
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
    const tidying = await timed(
      () => page.locator(".auto-zoom").getByRole("button", { name: "Ordenar" }).click(),
      () => expect.poll(() => at(page, "s_inicio")).toEqual({ x: 0, y: 0 }),
    );
    info.annotations.push({
      type: "A-15",
      description: `200 steps: drag ${frames.length} frames, mean ${mean.toFixed(1)} ms, worst ${worst.toFixed(1)} ms; adding a step ${adding} ms; «Ordenar» ${tidying} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // Measured here (2026-11-16, headless Chrome with no GPU, load 4 to 8 on 8 cores, on the clock): frames while
    // dragging a mean of 16.7 ms; adding a step 210 to 233 ms; «Ordenar» 99 to 113 ms. The margins are for CI.
    under(mean, 50, "clock", "the mean frame while a box is dragged among 200");
    under(adding, 2000, "clock", "adding a step to 200");
    under(tidying, 2000, "clock", "«Ordenar» with 200 steps");
  });
});

test.describe("the step's view", () => {
  test("AU-70 · a double click or Intro opens the step over the dimmed canvas in three columns, ENTRADA · «Parámetros | Ajustes» · SALIDA, with its icon, its name (edited there), «Probar paso» and close; Esc closes; there is no «Guardar»; a trigger's ENTRADA is its «Datos de prueba»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONDITIONS, VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jbuscar");
    // Over the canvas, which is dimmed behind it.
    const back = page.locator(".auto-view-back");
    const board = await page.locator(".auto-board").boundingBox();
    const dim = await back.boundingBox();
    expect(Math.abs((dim?.width ?? 0) - (board?.width ?? 0))).toBeLessThan(2);
    expect(await back.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
      "rgba(0, 0, 0, 0)",
    );
    // Three columns, in this order.
    const cols = view(page).locator(".auto-view-cols > .auto-view-col");
    await expect(cols).toHaveCount(3);
    const xs = await cols.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().x));
    expect([...xs].sort((a, z) => a - z)).toEqual(xs);
    await expect(cols.nth(0)).toHaveAttribute("aria-label", "Entrada");
    await expect(cols.nth(2)).toHaveAttribute("aria-label", "Salida");
    await expect(view(page).locator(".auto-view-col-head")).toHaveText(["Entrada", "Salida"]);
    await expect(cols.nth(1).getByRole("tab")).toHaveText(["Parámetros", "Ajustes"]);
    // The header: icon, name, «Probar paso» and close; no «Guardar».
    const header = view(page).locator(".auto-view-head");
    await expect(header.locator(".auto-card-icon svg")).toHaveCount(1);
    await expect(nameIn(page)).toHaveValue("Buscar filas en Libros");
    await expect(header.getByRole("button", { name: "Probar paso" })).toBeVisible();
    await expect(header.getByRole("button", { name: "Cerrar" })).toBeVisible();
    await expect(view(page).getByRole("button", { name: /Guardar/ })).toHaveCount(0);
    // Before any test: ENTRADA asks to test the steps before, SALIDA says «Sin probar».
    await expect(cols.nth(0)).toContainText("Sin datos de entrada");
    await expect(cols.nth(0).getByRole("button", { name: "Probar los anteriores" })).toBeVisible();
    await expect(cols.nth(2)).toContainText("Sin probar");
    await page.screenshot({ path: `${SHOTS}/automation-step-view.png` });
    // The name is edited there.
    await nameIn(page).fill("Libros pendientes");
    await nameIn(page).press("Enter");
    await expect(card(page, "s_01jbuscar").locator(".auto-card-name")).toHaveText(
      "Libros pendientes",
    );
    // Esc closes, the step still selected; Intro opens it again; «Cerrar» and a click on the dimmed canvas close.
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
    await expect(page.locator(".auto-card.selected")).toHaveAttribute("data-step", "s_01jbuscar");
    await press(page, "Enter");
    await expect(view(page)).toHaveAttribute("data-step", "s_01jbuscar");
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(view(page)).toHaveCount(0);
    await openStep(page, "s_01jbuscar");
    const edge = await back.boundingBox();
    await page.mouse.click((edge?.x ?? 0) + 6, (edge?.y ?? 0) + 6);
    await expect(view(page)).toHaveCount(0);
    // A trigger's ENTRADA: its «Datos de prueba».
    await openStep(page, "s_inicio");
    await expect(view(page).getByRole("region", { name: "Entrada" })).toContainText(
      "Datos de prueba",
    );
    await expect(view(page).getByRole("region", { name: "Entrada" })).toContainText(
      "No pide campos",
    );
    // One that asks fields lists them there.
    await press(page, "Escape");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, CONDITIONS.name, 6);
    await openStep(page, "s_inicio");
    const asked = view(page).getByRole("region", { name: "Entrada" });
    await expect(asked).toContainText("Datos de prueba");
    // E: each one a box to fill in for the next test (AU-94).
    await expect(asked.locator(".auto-trial-name")).toHaveText(["Mínimo"]);
    await expect(asked.getByRole("spinbutton", { name: "Mínimo" })).toBeVisible();
    await expect(asked).not.toContainText("No pide campos");
  });
  test("AU-71 · ENTRADA says which step its rows come from and how many, lets any earlier step of the path be chosen, and is seen as «Esquema» (first, each field with a sample value cut to a line), «Tabla» or «JSON»; with more than ten fields it has a search; a related row unfolds one level; empty, it says «Sin datos de entrada» with its button, which tests them; «Combinar» has a tab per input", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    // Empty: «Sin datos de entrada», and its button tests them.
    await openStep(page, "s_01jsi");
    const empty = entrada(page).locator('[data-in="untested"]');
    await expect(empty).toContainText("Sin datos de entrada");
    await empty.getByRole("button", { name: "Probar los anteriores" }).click();
    await expect(entrada(page).locator(".auto-in-from")).toHaveText(
      "De «Buscar filas en Libros» · 128 filas",
    );
    expect((await testsAsked(page)).at(-1)).toEqual({
      trigger: "s_inicio",
      fields: { minimo: 300 },
      step: "s_01jbuscar",
    });
    // «Esquema» first: each field with the first row's value, in one line; with thirteen, a search.
    await expect(showAs(entrada(page), "Esquema")).toHaveAttribute("aria-checked", "true");
    const fields = entrada(page).locator(".auto-schema-list:not(.nested) > .auto-schema-field");
    await expect(fields).toHaveCount(13);
    const title = fields.filter({ hasText: "Título" });
    await expect(title.locator(".auto-schema-value")).toHaveText("<b>Rayuela</b>");
    expect(
      await title.locator(".auto-schema-value").evaluate((el) => getComputedStyle(el).whiteSpace),
    ).toBe("nowrap");
    await expect(fields.filter({ hasText: "Páginas" }).locator(".auto-schema-value")).toHaveText(
      "201",
    );
    const find = entrada(page).getByRole("searchbox", { name: "Buscar un campo" });
    await find.pressSequentially("edit", { delay: 60 });
    await expect(fields).toHaveCount(1);
    await expect(fields.locator(".auto-schema-name")).toHaveText("editorial");
    await find.fill("zzz");
    await expect(entrada(page)).toContainText("Nada con «zzz»");
    await find.fill("");
    // A related row and a list unfold one level.
    const autor = fields.filter({ hasText: "autor" });
    await expect(autor.locator("summary .auto-schema-value")).toHaveText("2 campos");
    await autor.locator("summary").click();
    await expect(autor.locator(".nested .auto-schema-field")).toHaveText([
      "nombreAutora de ejemplo",
      "paisChile",
    ]);
    await expect(
      fields.filter({ hasText: "Relacionado" }).locator("summary .auto-schema-value"),
    ).toHaveText("2 elementos");
    // «Tabla» and «JSON».
    await showAs(entrada(page), "Tabla").click();
    await expect(entrada(page).locator(".auto-table tbody tr")).toHaveCount(50);
    await showAs(entrada(page), "JSON").click();
    const json = JSON.parse((await entrada(page).locator(".auto-rows-json").textContent()) ?? "[]");
    expect(json).toHaveLength(50);
    expect(json[0].titulo).toBe("<b>Rayuela</b>");
    // Any earlier step of the path.
    const source = entrada(page).getByRole("combobox", { name: "Ver los datos de" });
    expect(await optionsIn(source)).toEqual([
      "Lo que llega",
      "Buscar filas en Libros",
      "Disparado por el usuario",
    ]);
    await source.selectOption({ label: "Disparado por el usuario" });
    await expect(entrada(page).locator(".auto-in-from")).toHaveText(
      "De «Disparado por el usuario» · 1 fila",
    );
    // «Combinar»: a tab per input, with its count.
    await press(page, "Escape");
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(stateOf(page, "s_01jcombinar")).toHaveText("Completado");
    await openStep(page, "s_01jcombinar");
    const tabs = entrada(page).getByRole("tablist", { name: "Entrada" }).getByRole("tab");
    await expect(tabs).toHaveText(["A (3)", "B (125)"]);
    await expect(entrada(page).locator(".auto-in-from")).toHaveText(
      "De «Modificar filas en Libros» · 3 filas",
    );
    await tabs.nth(1).click();
    await expect(entrada(page).locator(".auto-in-from")).toHaveText(
      "De «Eliminar filas en Libros» · 125 filas",
    );
  });
  test("AU-71 · «Tabla» and «JSON» show the first 50 rows of a test of 3,000 and «N filas más» brings 50 more: the rows never arrive all at once; a table of 40 fields scrolls sideways with its cells cut to a line; a value that looks like HTML or a link is painted as text (A-01)", async ({
    page,
  }) => {
    const big = { count: 3000, fields: 40 };
    const steps = {
      ...ALL_DONE,
      s_01jbuscar: { rows: { "in:main": [{ json: { minimo: 300 }, label: {} }], "out:main": big } },
      s_01jsi: { rows: { "in:main": big, "out:yes": books(3), "out:no": big } },
    };
    await openApp(page, "/?still", {
      automations: [testOf(steps, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    await openStep(page, "s_01jsi");
    await expect(entrada(page).locator(".auto-in-from")).toHaveText(
      "De «Buscar filas en Libros» · 3000 filas",
    );
    await showAs(entrada(page), "Tabla").click();
    const rows = entrada(page).locator(".auto-table tbody tr");
    await expect(rows).toHaveCount(50);
    const inAsked = async () => (await rowsAsked(page)).filter((r) => r.includes(" in:"));
    expect(await inAsked()).toEqual(["s_01jsi in:main 0"]);
    const more = entrada(page).getByRole("button", { name: "2950 filas más" });
    await more.click();
    await expect(rows).toHaveCount(100);
    await expect(entrada(page).getByRole("button", { name: "2900 filas más" })).toBeVisible();
    expect(await inAsked()).toEqual(["s_01jsi in:main 0", "s_01jsi in:main 50"]);
    await expect(rows.nth(99).locator("td").first()).toHaveText("valor 100-1");
    // Forty fields: the table scrolls sideways in its own box, each cell in one line; the view does not.
    const wrap = entrada(page).locator(".auto-table-wrap");
    expect(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth + 100)).toBe(true);
    await expect(entrada(page).locator(".auto-table thead th")).toHaveCount(40);
    const cell = rows.first().locator("td").nth(3);
    expect(
      await cell.evaluate((el) => [
        getComputedStyle(el).whiteSpace,
        getComputedStyle(el).textOverflow,
      ]),
    ).toEqual(["nowrap", "ellipsis"]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(await view(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // «JSON» shows the rows that came, never all of them.
    await showAs(entrada(page), "JSON").click();
    const json = JSON.parse((await entrada(page).locator(".auto-rows-json").textContent()) ?? "[]");
    expect(json).toHaveLength(100);
    // A value like HTML or a link is text: no element of its own, no link.
    const yes = salida(page)
      .getByRole("tablist", { name: "Salida" })
      .getByRole("tab", { name: "sí (3)" });
    await yes.click();
    await showAs(salida(page), "Tabla").click();
    const out = salida(page).locator(".auto-table");
    await expect(out.locator("td", { hasText: "<b>Rayuela</b>" })).toHaveCount(1);
    await expect(
      out.locator("td", { hasText: "https://ejemplo.example.com/libros/1" }),
    ).toHaveCount(3);
    await expect(out.locator("b, a")).toHaveCount(0);
    // Full of rows, at 1100 px and over, at 1000 and at 640, only the tables' own boxes scroll sideways.
    await showAs(entrada(page), "Tabla").click();
    const sideways = () =>
      page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(".auto-view, .auto-view-col, .auto-rows, .auto-view-head"),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => (el as HTMLElement).className || el.tagName),
      );
    for (const width of [1280, 1100, 1000, 640]) {
      await page.setViewportSize({ width, height: 800 });
      if (width < 1100)
        for (const side of ["Entrada", "Salida"]) {
          await view(page)
            .locator(".auto-view-cols > .auto-view-col")
            .first()
            .getByRole("tab", { name: side, exact: true })
            .click();
          await expect.poll(sideways, { message: `${width} px, ${side}` }).toEqual([]);
        }
      else await expect.poll(sideways, { message: `${width} px` }).toEqual([]);
    }
  });
  test("AU-72 · SALIDA is seen as «Tabla» (first; «Esquema» with one row), «Esquema» or «JSON», with how many rows and a tab per output («sí (3)», «no (125)»); its foot says when it was tested and how long it took; untested it says «Sin probar» with «Probar paso», skipped «Saltado: sin filas de entrada», with no rows «0 filas»", async ({
    page,
  }) => {
    const none = testOf(
      NONE_PASS,
      { kept: FIVE_MIN },
      { id: "a_01jx8z2w4y6a8c0e2g4j6m8p0r", name: "Revisar largos" },
    );
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN }), none],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    // «Tabla» first, a tab per output with its count; how many rows; when and how long at the foot.
    await openStep(page, "s_01jsi");
    const tabs = salida(page).getByRole("tablist", { name: "Salida" }).getByRole("tab");
    await expect(tabs).toHaveText(["sí (3)", "no (125)"]);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(salida(page).locator(".auto-out-count")).toHaveText("3 filas");
    await expect(showAs(salida(page), "Tabla")).toHaveAttribute("aria-checked", "true");
    await expect(salida(page).locator(".auto-table tbody tr")).toHaveCount(3);
    await expect(salida(page).locator(".auto-out-foot")).toHaveText("probado hace 5 min · 0,0 s");
    await tabs.nth(1).click();
    await expect(salida(page).locator(".auto-out-count")).toHaveText("125 filas");
    await expect(salida(page).locator(".auto-table tbody tr")).toHaveCount(50);
    await expect(salida(page).getByRole("button", { name: "75 filas más" })).toBeVisible();
    await showAs(salida(page), "Esquema").click();
    await expect(
      salida(page).locator(".auto-schema-list:not(.nested) > .auto-schema-field"),
    ).toHaveCount(13);
    await showAs(salida(page), "JSON").click();
    await expect(salida(page).locator(".auto-rows-json")).toContainText('"titulo": "Libro 2"');
    // One row: «Esquema» first.
    await press(page, "Escape");
    await openStep(page, "s_01jbuscar");
    await press(page, "Escape");
    await openStep(page, "s_inicio");
    await expect(showAs(salida(page), "Esquema")).toHaveAttribute("aria-checked", "true");
    await expect(salida(page).locator(".auto-schema-field")).toHaveText(["Mínimo300"]);
    await expect(salida(page).locator(".auto-out-foot")).toHaveText("probado hace 5 min · 0,0 s");
    // Untested, skipped, no rows.
    await press(page, "Escape");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Revisar largos", 7);
    await openStep(page, "s_01jcombinar");
    const untested = salida(page).locator('[data-out="untested"]');
    await expect(untested).toContainText("Sin probar");
    await expect(untested.getByRole("button", { name: "Probar paso" })).toBeEnabled();
    await press(page, "Escape");
    await openStep(page, "s_01jmodificar");
    await expect(salida(page).locator('[data-out="skipped"]')).toHaveText(
      "Saltado: sin filas de entrada",
    );
    await press(page, "Escape");
    await openStep(page, "s_01jsi");
    await expect(salida(page).locator(".auto-out-count")).toHaveText("128 filas");
    await salida(page).getByRole("tab", { name: "sí (0)" }).click();
    await expect(salida(page).locator(".auto-out-count")).toHaveText("0 filas");
    await expect(salida(page).locator(".auto-rows")).toHaveCount(0);
  });
  test("AU-72 · a step that writes shows «Haría esto» in a test: a row per row written, each field that changes with its value before and after; creating, only after; deleting, the row as it was", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    // Changing: one row per row, the field that changes before and after, the rest as they are.
    await openStep(page, "s_01jmodificar");
    await expect(showAs(salida(page), "Haría esto")).toHaveAttribute("aria-checked", "true");
    const would = salida(page).locator(".auto-would tbody tr");
    await expect(would).toHaveCount(3);
    await expect(salida(page).locator(".auto-would thead th").first()).toHaveText("Haría esto");
    for (let i = 0; i < 3; i++) {
      const r = would.nth(i);
      await expect(r).toHaveAttribute("data-would", "update");
      await expect(r.locator("td").first()).toHaveText("Cambiaría");
      await expect(r.locator("td.changed")).toHaveCount(1);
      await expect(r.locator("td.changed del")).toHaveText("vacío");
      await expect(r.locator("td.changed ins")).toHaveText("Revisar");
    }
    await expect(would.first().locator("td.same").first()).toHaveText("Libro 126");
    // Deleting: to the trash, the row as it was.
    await press(page, "Escape");
    await openStep(page, "s_01jeliminar");
    await expect(showAs(salida(page), "Haría esto")).toHaveAttribute("aria-checked", "true");
    const gone = salida(page).locator(".auto-would tbody tr");
    await expect(gone).toHaveCount(50);
    await expect(gone.first()).toHaveAttribute("data-would", "trash");
    await expect(gone.first().locator("td").first()).toHaveText("A la papelera");
    await expect(gone.first().locator("td").nth(1)).toHaveText("<b>Rayuela</b>");
    await expect(salida(page).locator(".auto-would del, .auto-would ins")).toHaveCount(0);
    await expect(salida(page).getByRole("button", { name: "75 filas más" })).toBeVisible();
    // Creating: only the value after.
    await press(page, "Escape");
    await openStep(page, "s_01jcrear");
    const made = salida(page).locator(".auto-would tbody tr");
    await expect(made).toHaveCount(1);
    await expect(made).toHaveAttribute("data-would", "create");
    await expect(made.locator("td")).toHaveText([
      "Crearía",
      "Resumen de pendientes",
      "vacío",
      "vacío",
    ]);
    await expect(made.locator("del")).toHaveCount(0);
    // A step that only reads has no «Haría esto».
    await press(page, "Escape");
    await openStep(page, "s_01jbuscar");
    await expect(showAs(salida(page), "Haría esto")).toHaveCount(0);
  });
  test("AU-73 · «Probar paso» is at the top right; when it cannot be pressed it says why beside it: «Falta: Colección», by the names of the required parameters that are empty", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jnueva");
    const box = await view(page).boundingBox();
    const test = view(page).locator(".auto-view-head").getByRole("button", { name: "Probar paso" });
    const at = await test.boundingBox();
    expect((at?.x ?? 0) + (at?.width ?? 0)).toBeGreaterThan(
      (box?.x ?? 0) + (box?.width ?? 0) - 120,
    );
    expect((at?.y ?? 0) - (box?.y ?? 0)).toBeLessThan(40);
    await expect(test).toBeDisabled();
    const why = view(page).locator(".auto-view-why");
    await expect(why).toHaveText("Falta: Colección");
    expect((await why.boundingBox())?.x ?? 0).toBeLessThan(at?.x ?? 0);
    // With its collection nothing is missing, and it says the next thing: no start reaches it (problem 526).
    await param(page, "collection").getByRole("combobox").selectOption({ label: "Libros" });
    await expect(why).toHaveText("Ningún disparador llega a este paso");
  });
  test("AU-73 · while the step is tested, «Probando…» is said beside «Probar paso», in the step's bar, its menu and its view, and none can be pressed (AU-66, AU-91)", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE)],
      agent: BEFORE(),
      slow: { path: `api/agent/automations/${TESTED.id}/test`, ms: 900 },
    });
    await openCanvas(page, TESTED.name, 7);
    // From the step's bar.
    await card(page, "s_01jbuscar").click();
    const fromBar = bar(page).getByRole("button", { name: /Probar paso|Probando…/ });
    await expect(fromBar).toHaveText("Probar paso");
    await fromBar.click();
    await expect(fromBar).toHaveText("Probando…");
    await expect(fromBar).toBeDisabled();
    await expect(testGo(page)).toBeDisabled();
    await expect(fromBar).toHaveText("Probar paso");
    await expect(stateOf(page, "s_01jbuscar")).toHaveText("Completado");
    expect((await testsAsked(page)).at(-1)?.step).toBe("s_01jbuscar");
    // From the right click.
    await card(page, "s_01jsi").click({ button: "right" });
    await page.locator(".pop-box .menu-item", { hasText: "Probar paso" }).click();
    await expect.poll(async () => (await testsAsked(page)).at(-1)?.step).toBe("s_01jsi");
    await expect(stateOf(page, "s_01jsi")).toHaveText("Completado");
    // From the view: «Probando…» beside it, and it cannot be pressed.
    await openStep(page, "s_01jmodificar");
    const inView = view(page)
      .locator(".auto-view-head")
      .getByRole("button", { name: "Probar paso" });
    await inView.click();
    await expect(inView).toBeDisabled();
    await expect(view(page).locator(".auto-view-why")).toHaveText("Probando…");
    await expect(inView).toBeEnabled();
    await expect(view(page).locator(".auto-view-why")).toHaveCount(0);
    await expect(salida(page).locator(".auto-would tbody tr")).toHaveCount(3);
  });
  test("AU-74 · under 1100 px the step's view has two columns, «Entrada | Salida» as tabs on the left and «Parámetros | Ajustes» on the right, and nothing is cut or scrolls sideways", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await openApp(page, "/?still", { automations: [CONDITIONS, VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jbuscar");
    await expect(view(page)).toHaveClass(/\bnarrow\b/);
    const cols = view(page).locator(".auto-view-cols > .auto-view-col");
    await expect(cols).toHaveCount(2);
    await expect(cols.nth(0).getByRole("tab")).toHaveText(["Entrada", "Salida"]);
    await expect(cols.nth(1).getByRole("tab")).toHaveText(["Parámetros", "Ajustes"]);
    await expect(cols.nth(0)).toContainText("Sin datos de entrada");
    await cols.nth(0).getByRole("tab", { name: "Salida" }).click();
    await expect(cols.nth(0)).toContainText("Sin probar");
    // Nothing cut and nothing sideways, on each tab, down to 640 px: under it the app is the phone's,
    // with no editor (the phone's view, only to look, is G's).
    const sideways = () =>
      page.evaluate(() => {
        const wide = [
          document.documentElement,
          ...document.querySelectorAll(".auto-view, .auto-view-col, .auto-param, .auto-view-head"),
        ].filter((el) => el.scrollWidth > el.clientWidth + 1);
        return wide.map((el) => (el as HTMLElement).className || el.tagName);
      });
    for (const width of [1000, 640]) {
      await page.setViewportSize({ width, height: 800 });
      for (const tab of ["Parámetros", "Ajustes"]) {
        await view(page)
          .getByRole("tab", { name: new RegExp(`^${tab}`) })
          .click();
        await expect.poll(sideways, { message: `${width} px, ${tab}` }).toEqual([]);
      }
    }
    // The widest rows: conditions with their three controls.
    await page.setViewportSize({ width: 1000, height: 800 });
    await press(page, "Escape");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, CONDITIONS.name, 6);
    await openStep(page, "s_01jfiltrar");
    await expect.poll(sideways).toEqual([]);
  });
  test.describe("on the phone", () => {
    test.use({ hasTouch: true, isMobile: true });
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
    });
    /** Fingers on the screen, as a person moves them: pressed, moved in small steps over about a third of a second. */
    async function fingers(
      page: Page,
      from: { x: number; y: number }[],
      to: { x: number; y: number }[],
    ) {
      const cdp = await page.context().newCDPSession(page);
      const at = (k: number) =>
        from.map((f, i) => ({
          x: f.x + (((to[i] ?? f).x - f.x) * k) / 20,
          y: f.y + (((to[i] ?? f).y - f.y) * k) / 20,
          id: i,
        }));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
      for (let k = 1; k <= 20; k++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k) });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await cdp.detach();
    }
    const moved = (page: Page) =>
      page
        .locator(".auto-flow .react-flow__viewport")
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform))
        .then((m) => ({ x: Math.round(m.e), y: Math.round(m.f), zoom: m.a }));
    const sideways = (page: Page) =>
      page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll(".auto-view, .auto-view-col")]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => (el as HTMLElement).className || el.tagName),
      );
    async function openOnPhone(page: Page, name: string, steps: number) {
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Páginas/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
      await page.getByText(name, { exact: true }).first().tap();
      await expect(head(page).locator(".auto-name")).toHaveText(name);
      await expect(cards(page)).toHaveCount(steps);
      await settled(page);
    }

    test("I-50 · a step's view that fails on the phone is closed, and the canvas goes on", async ({
      page,
    }) => {
      expectFaults(page);
      await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
      await openOnPhone(page, TESTED.name, 7);
      await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).tap();
      await settled(page);
      await breakDrawing(page, "auto-view");
      await card(page, "s_01jsi").tap();
      const part = page.locator(".fault");
      await expect(part).toBeVisible();
      await part.getByRole("button", { name: "Cerrar" }).tap();
      await expect(part).toHaveCount(0);
      await breakDrawing(page, null);
      await card(page, "s_01jsi").tap();
      await expect(view(page)).toBeVisible();
    });

    test("AU-74 · on the phone the list is the collection's page and an automation opens its canvas to look at it and to test it: it pans and zooms with the fingers, a tap on a step opens it in one column with three tabs, «Entrada | Parámetros | Salida», with nothing to change; there is no «+», no step bar, no dragging, no menu that changes something and no «Probar paso»; «Probar» is there, and an ENTRADA or a SALIDA with no data says «Sin probar» with no button", async ({
      page,
    }) => {
      await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
      await openOnPhone(page, TESTED.name, 7);
      // The header: back and the name, as text; no «Guardado» and no «⋯».
      await expect(nameBox(page)).toHaveCount(0);
      await expect(head(page).getByRole("status")).toHaveCount(0);
      await expect(head(page).getByRole("button", { name: "Más" })).toHaveCount(0);
      // The canvas: no «+», no «Ordenar»; «Probar» and «Registro» at the bottom.
      await expect(page.locator(".auto-add-top, .auto-out-add, .auto-panel")).toHaveCount(0);
      await expect(page.locator(".auto-zoom").getByRole("button")).toHaveCount(3);
      await expect(page.getByRole("button", { name: "Ordenar" })).toHaveCount(0);
      await expect(testGo(page)).toBeEnabled();
      await expect(logLine(page)).toHaveText("Sin probar");
      expect(await sideways(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/phone-automation.png` });
      // One finger on the canvas moves it; two apart zoom it.
      const flow = await page.locator(".auto-flow").boundingBox();
      if (!flow) throw new Error("no canvas");
      const empty = { x: flow.x + 40, y: flow.y + 60 };
      const before = await moved(page);
      await fingers(page, [empty], [{ x: empty.x + 90, y: empty.y + 60 }]);
      await settled(page);
      const panned = await moved(page);
      expect(Math.abs(panned.x - before.x - 90)).toBeLessThan(12);
      expect(Math.abs(panned.y - before.y - 60)).toBeLessThan(12);
      const mid = { x: flow.x + flow.width / 2, y: flow.y + flow.height / 2 };
      await fingers(
        page,
        [
          { x: mid.x - 30, y: mid.y },
          { x: mid.x + 30, y: mid.y },
        ],
        [
          { x: mid.x - 90, y: mid.y },
          { x: mid.x + 90, y: mid.y },
        ],
      );
      await settled(page);
      expect((await moved(page)).zoom).toBeGreaterThan(panned.zoom * 1.5);
      await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).tap();
      await settled(page);
      // A finger on a card moves the canvas, never the card; a long press opens no menu.
      const si = await middle(card(page, "s_01jsi"));
      const place = await at(page, "s_01jsi");
      await fingers(page, [si], [{ x: si.x + 60, y: si.y + 40 }]);
      await settled(page);
      expect(await at(page, "s_01jsi")).toEqual(place);
      await card(page, "s_01jsi").dispatchEvent("contextmenu");
      await page.locator(".react-flow__pane").dispatchEvent("contextmenu");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page.locator(".auto-panel")).toHaveCount(0);
      // A tap on a step opens it: no step bar, one column, three tabs, «Parámetros» first.
      await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).tap();
      await settled(page);
      await card(page, "s_01jsi").tap();
      await expect(view(page)).toHaveAttribute("data-step", "s_01jsi");
      await expect(bar(page)).toHaveCount(0);
      await expect(view(page)).toHaveClass(/\bphone\b/);
      const tabs = view(page).getByRole("tab");
      await expect(tabs).toHaveText(["Entrada", "Parámetros", "Salida"]);
      await expect(view(page).getByRole("tab", { name: "Parámetros" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(view(page).locator(".auto-view-cols > .auto-view-col")).toHaveCount(1);
      // Its name is text, the parameters are read and nothing in them can be changed; no «Probar paso».
      await expect(nameIn(page)).toHaveCount(0);
      await expect(view(page).locator(".auto-view-head h2")).toHaveText("Si");
      await expect(param(page, "where")).toBeVisible();
      const controls = view(page).locator(
        "[role=tabpanel] :is(input, select, textarea, button):not([role=tab])",
      );
      expect(await controls.count()).toBeGreaterThan(0);
      for (const c of await controls.all()) await expect(c).toBeDisabled();
      await expect(view(page).locator("[contenteditable=true]")).toHaveCount(0);
      await expect(view(page).getByRole("button", { name: "Probar paso" })).toHaveCount(0);
      expect(await sideways(page)).toEqual([]);
      // The condition's trash is on its value's line, beside «{ }» (AU-20).
      // Both centres read at once and unrounded, until the layout is still: read in two calls and each rounded, two
      // centres 3.2 px apart can read 4, and the layout may move between the calls (task 143: it read exactly 4).
      const where = param(page, "where");
      await expect
        .poll(() =>
          where.evaluate((w) => {
            const mid = (q: string) => {
              const r = w.querySelector(q)?.getBoundingClientRect();
              return r ? r.top + r.height / 2 : Number.NaN;
            };
            return Math.abs(mid(".db-filter-row > .icon-btn") - mid(".auto-expr-toggle"));
          }),
        )
        .toBeLessThan(4);
      await page.screenshot({ path: `${SHOTS}/phone-automation-params.png` });
      // Not tested: ENTRADA and SALIDA say «Sin probar», and nothing else.
      for (const side of ["Entrada", "Salida"]) {
        await view(page).getByRole("tab", { name: side }).tap();
        const empty = view(page).locator(".auto-view-empty");
        await expect(empty).toHaveText("Sin probar");
        await expect(empty.getByRole("button")).toHaveCount(0);
        expect(await sideways(page)).toEqual([]);
      }
      await view(page).getByRole("button", { name: "Cerrar" }).tap();
      await expect(view(page)).toHaveCount(0);
      // «Probar»: the trigger's field asked with the last value, then the last test.
      await testGo(page).tap();
      const box = testBar(page).getByRole("dialog");
      await expect(box.getByRole("spinbutton", { name: "Mínimo" })).toHaveValue("300");
      await box.getByRole("button", { name: "Probar" }).tap();
      await expect(logLine(page)).toHaveText("Completada");
      await expect(logLine(page)).toHaveAttribute(
        "title",
        "Última prueba hace un momento · completada · 7 pasos · 0,4 s · no escribió nada · habría escrito 129 filas",
      );
      // Tested: a step shows what it got and what it gave.
      await card(page, "s_01jsi").tap();
      await view(page).getByRole("tab", { name: "Entrada" }).tap();
      await expect(entrada(page).locator(".auto-in-from")).toHaveText(
        "De «Buscar filas en Libros» · 128 filas",
      );
      await view(page).getByRole("tab", { name: "Salida" }).tap();
      await expect(salida(page).locator(".auto-out-count")).toHaveText("3 filas");
      await expect(salida(page)).toContainText("Libro 126");
      expect(await sideways(page)).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/phone-automation-step.png` });
      // Nothing of it was changed: no draft and no boxes sent.
      expect((await asked(page)).filter((a) => a.startsWith("PUT"))).toEqual([]);
    });
  });
  test("AU-20 · a field dropped on a text goes in at the caret and one dropped on a number replaces it; after a test the expression says what it gives and with which row («= 5 · con la fila 1 de 128»); typing in it asks the server for nothing", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    // On a number, the field replaces the value: «Si» keeps the books of more than 300 pages.
    await openStep(page, "s_01jsi");
    const where = param(page, "where");
    await expect(where.locator(".auto-value input")).toHaveValue("300");
    await dragOnto(page, schemaField(page, "Páginas"), where.locator(".auto-value").first());
    const cond = where.getByRole("textbox", { name: "Páginas" });
    await expect.poll(() => exprOf(cond)).toBe("{{ $json.paginas }}");
    await expect(cond.locator(".auto-chip")).toHaveText("Páginas");
    await expect(where.locator(".auto-preview")).toHaveText("= 201 · con la fila 1 de 128");
    // A drop leaves the caret after the field, to go on typing; Esc leaves it, the next one closes the view.
    await expect(cond).toBeFocused();
    await press(page, "Escape");
    await expect(cond).not.toBeFocused();
    await press(page, "Escape");
    // On a text, it goes in at the caret: «Rev|isar».
    await openStep(page, "s_01jmodificar");
    const fields = param(page, "fields");
    const notas = fields.getByRole("textbox", { name: "Valor" });
    await notas.click();
    await notas.press("Home");
    for (let i = 0; i < 3; i++) await notas.press("ArrowRight");
    await dragOnto(page, schemaField(page, "Título"), notas);
    const editor = fields.getByRole("textbox", { name: "Valor" });
    await expect.poll(() => exprOf(editor)).toBe("Rev{{ $json.titulo }}isar");
    await expect(fields.locator(".auto-preview")).toHaveText(
      "= RevLibro 126isar · con la fila 1 de 3",
    );
    // Typed at a person's pace, the preview follows each key and the server is asked nothing.
    const asked = {
      samples: (await samplesAsked(page)).length,
      rows: (await rowsAsked(page)).length,
      tests: (await testsAsked(page)).length,
    };
    await editor.click();
    await editor.press("Control+End");
    await editor.pressSequentially(" ya", { delay: 120 });
    await expect(fields.locator(".auto-preview")).toHaveText(
      "= RevLibro 126isar ya · con la fila 1 de 3",
    );
    await expect.poll(() => exprOf(editor)).toBe("Rev{{ $json.titulo }}isar ya");
    expect({
      samples: (await samplesAsked(page)).length,
      rows: (await rowsAsked(page)).length,
      tests: (await testsAsked(page)).length,
    }).toEqual(asked);
    await expect(saved(page)).toHaveText("Guardado");
    const kept = (await lastDraft(page, TESTED.id))?.steps.find((x) => x.id === "s_01jmodificar");
    expect(kept?.params.fields).toEqual([
      { field: "notas", value: { expr: "Rev{{ $json.titulo }}isar ya" } },
    ]);
  });
  test("AU-20 · every control of a value ends with «{ }», always in sight: it turns a fixed value into an expression keeping what was written, and back leaves the control empty; Ctrl+Z undoes either", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONDITIONS], agent: BEFORE() });
    await openCanvas(page, CONDITIONS.name, 6);
    await openStep(page, "s_01jbuscar");
    // Each value of the view has its «{ }», in sight: «Límite» and the condition's value.
    const values = view(page).locator(".auto-value");
    await expect(values).toHaveCount(2);
    for (const v of await values.all()) await expect(v.locator(".auto-expr-toggle")).toBeVisible();
    const limit = param(page, "limit");
    await expect(limit.getByRole("spinbutton", { name: "Límite" })).toHaveValue("50");
    // Fixed to an expression, keeping what was written.
    await limit.getByRole("button", { name: "Usar una expresión" }).click();
    const editor = limit.getByRole("textbox", { name: "Límite" });
    await expect.poll(() => exprOf(editor)).toBe("50");
    await expect(limit.getByRole("button", { name: "Usar un valor fijo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // And back: the control empty.
    await limit.getByRole("button", { name: "Usar un valor fijo" }).click();
    await expect(limit.getByRole("spinbutton", { name: "Límite" })).toHaveValue("");
    // Ctrl+Z undoes either.
    await press(page, "Control+z");
    await expect.poll(() => exprOf(limit.getByRole("textbox", { name: "Límite" }))).toBe("50");
    await press(page, "Control+z");
    await expect(limit.getByRole("spinbutton", { name: "Límite" })).toHaveValue("50");
  });
  test("AU-20 · «{ }» closes every value's row in one column: the same right edge, size and look on a text, a number, a date, a select, a checkbox and an expression, of a condition and of «Campo · Valor», also after a value goes to an expression and back; Tab goes from each control to its «{ }»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [KINDS], agent: BEFORE() });
    await openCanvas(page, KINDS.name, 2);
    await openStep(page, "s_01jmarcar");
    const values = view(page).locator(".auto-value");
    // The condition's value and the six of «Campo · Valor».
    await expect(values).toHaveCount(7);
    await expect(view(page).locator(".auto-expr")).toHaveCount(1);
    for (const kind of ["text", "number", "date", "checkbox"])
      await expect(view(page).locator(`.auto-value-fixed input[type="${kind}"]`)).toHaveCount(1);
    await expect(view(page).locator(".auto-value-fixed select")).toHaveCount(2);
    /** Each «{ }»'s right edge, width, height and look, as the screen draws it. */
    const toggles = () =>
      view(page)
        .locator(".auto-expr-toggle")
        .evaluateAll((all) =>
          all.map((b) => {
            const r = b.getBoundingClientRect();
            const c = getComputedStyle(b);
            // The row's trash, on the same line as «{ }».
            const trash = b
              .closest(".db-filter-row, .auto-field-row")
              ?.querySelector(":scope > .icon-btn")
              ?.getBoundingClientRect();
            return {
              trashBeside:
                !!trash && Math.abs(trash.top + trash.height / 2 - (r.top + r.height / 2)) < 4,
              right: Math.round(r.right),
              width: Math.round(r.width),
              height: Math.round(r.height),
              look: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderRadius} ${c.fontSize}`,
              on: b.classList.contains("on"),
            };
          }),
        );
    const oneColumn = async () => {
      const all = await toggles();
      expect(all).toHaveLength(7);
      for (const t of all) {
        expect(t.right).toBe(all[0]?.right);
        expect(t.width).toBe(all[0]?.width);
        expect(t.height).toBe(all[0]?.height);
        expect(t.look).toBe(all[0]?.look);
        expect(t.trashBeside).toBe(true);
      }
      // Pressed or not, it is the same button: only its colour says «Expresión».
      expect(all.filter((t) => t.on)).toHaveLength(await view(page).locator(".auto-expr").count());
    };
    await oneColumn();
    // A text and a number to an expression, and back: still one column.
    const fields = param(page, "fields");
    for (const name of ["Título", "Páginas"]) {
      const row = fields
        .locator(".auto-value")
        .filter({ has: page.getByLabel(name, { exact: true }) });
      await row.getByRole("button", { name: "Usar una expresión" }).click();
      await expect(row.locator(".auto-expr")).toHaveCount(1);
    }
    await oneColumn();
    for (const name of ["Título", "Páginas"]) {
      const row = fields
        .locator(".auto-value")
        .filter({ has: page.getByLabel(name, { exact: true }) });
      await row.getByRole("button", { name: "Usar un valor fijo" }).click();
      await expect(row.locator(".auto-expr")).toHaveCount(0);
    }
    await oneColumn();
    // Tab: from each control (a date's last part, too) to its own «{ }».
    for (const v of await values.all()) {
      const control = v.locator("input, select, [contenteditable]").first();
      await control.focus();
      for (let i = 0; i < 4; i++) {
        if (!(await control.evaluate((c) => c === document.activeElement))) break;
        await press(page, "Tab");
      }
      await expect(v.locator(".auto-expr-toggle")).toBeFocused();
    }
    // At 900 px, where the step's view has two columns (AU-74), still one column.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(view(page)).toHaveClass(/\bnarrow\b/);
    await oneColumn();
  });
  test("AU-21 · dragging a field from ENTRADA into a parameter writes its citation, painted as a chip with its step's icon and the field's name: of the step before, of an earlier step chosen in ENTRADA's header, and of a result («Suma de Importe», never its key); with two steps of the path that have a field of the same name the chip says the step too («Buscar gastos › Importe»); a citation of a step that is gone is a red chip", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [citedTested()], agent: BEFORE() });
    await openCanvas(page, CITED.name, 4);
    await openStep(page, "s_01jcrear");
    const fields = param(page, "fields");
    // Of a result: «Suma de Páginas», never its key; and a choice by its option's name.
    await expect(schemaField(page, "Suma de Páginas")).toBeVisible();
    await expect(entrada(page)).not.toContainText("sum_paginas");
    await expect(schemaField(page, "Estado").locator(".auto-schema-value")).toHaveText("Pendiente");
    const titulo = fields.getByRole("textbox", { name: "Título" });
    await titulo.click();
    await titulo.press("End");
    await titulo.pressSequentially(" ", { delay: 60 });
    await dragOnto(page, schemaField(page, "Suma de Páginas"), titulo);
    const editor = fields.getByRole("textbox", { name: "Título" });
    await expect.poll(() => exprOf(editor)).toBe("Resumen {{ $json.sum_paginas }}");
    const chip = editor.locator(".auto-chip");
    await expect(chip).toHaveText("Suma de Páginas");
    // The step's icon beside the field's name.
    await expect(chip.locator("svg")).toHaveCount(1);
    // Of an earlier step chosen in ENTRADA's header: after «Agrupar» it is that step's first row.
    await entrada(page)
      .getByRole("combobox", { name: "Ver los datos de" })
      .selectOption({ label: "Buscar filas en Libros" });
    // A long expression wraps: Ctrl+End is its end, past the chip.
    await editor.click();
    await editor.press("Control+End");
    await editor.pressSequentially(" ", { delay: 60 });
    await dragOnto(page, schemaField(page, "Título"), editor);
    await expect
      .poll(() => exprOf(editor))
      .toBe("Resumen {{ $json.sum_paginas }} {{ $('Buscar filas en Libros').first().titulo }}");
    // Two steps of the path have a «Título»: the chip says the step too.
    await expect(editor.locator(".auto-chip")).toHaveText([
      "Suma de Páginas",
      "Buscar filas en Libros › Título",
    ]);
    // What it gives, as text: a title that looks like HTML is read letter by letter (A-01).
    const preview = fields.locator(".auto-preview").first();
    await expect(preview).toHaveText("= Resumen 33856 <b>Rayuela</b> · con la fila 1 de 1");
    await expect(preview.locator("b")).toHaveCount(0);
    // A citation of a step that is gone is a red chip, with why.
    const gone = fields.getByRole("textbox", { name: "Estado" }).locator(".auto-chip");
    await expect(gone).toHaveClass(/broken/);
    // With what it cited: the step that is gone and its field.
    await expect(gone).toHaveText("Paso borrado › estado");
    await expect(gone).toHaveAttribute("title", "Ningún paso se llama «Paso borrado»");
    expect(await gone.evaluate((el) => getComputedStyle(el).color)).not.toBe(
      await chip.first().evaluate((el) => getComputedStyle(el).color),
    );
  });
  test("AU-71 · a field of ENTRADA's «Esquema», of the step before or of an earlier one chosen in its header, is dragged into a parameter (F: AU-21)", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    await openStep(page, "s_01jmodificar");
    const fields = param(page, "fields");
    // Of the step before («Si»): the row that comes in.
    await expect(entrada(page).locator(".auto-in-from")).toHaveText("De «Si» · 3 filas");
    await dragOnto(
      page,
      schemaField(page, "Páginas"),
      fields.getByRole("textbox", { name: "Valor" }),
    );
    const editor = fields.getByRole("textbox", { name: "Valor" });
    await expect.poll(() => exprOf(editor)).toBe("Revisar{{ $json.paginas }}");
    // Of an earlier one chosen in the header, a field inside a related row: «Si» keeps the rows, so it is their pair.
    await entrada(page)
      .getByRole("combobox", { name: "Ver los datos de" })
      .selectOption({ label: "Buscar filas en Libros" });
    const autor = schemaField(page, "autor");
    await autor.locator("summary").click();
    await dragOnto(page, autor.locator(".nested .auto-schema-field").first(), editor);
    await expect
      .poll(() => exprOf(editor))
      .toBe("Revisar{{ $json.paginas }}{{ $('Buscar filas en Libros').item.autor.nombre }}");
    await expect(editor.locator(".auto-chip")).toHaveText(["Páginas", "autor › nombre"]);
    await expect(saved(page)).toHaveText("Guardado");
    const kept = (await lastDraft(page, TESTED.id))?.steps.find((x) => x.id === "s_01jmodificar");
    expect(kept?.params.fields).toEqual([
      {
        field: "notas",
        value: {
          expr: "Revisar{{ $json.paginas }}{{ $('Buscar filas en Libros').item.autor.nombre }}",
        },
      },
    ]);
  });
  test("A-15 · with 200 steps, a step's view opens at once and each key typed in it is drawn at once", async ({
    page,
  }, info) => {
    const many = Array.from({ length: 200 }, (_, i) =>
      i === 0
        ? step("s_inicio", "Disparado por el usuario", "manual")
        : step(`s_01jpaso${String(i).padStart(4, "0")}`, `Limitar ${i + 1}`, "limit", { count: 5 }),
    );
    const long = {
      id: "a_01jx8x0t2v4x6z8b0d2f4h6k8n",
      name: "Doscientos límites",
      updated: 1761995000000,
      steps: many,
      arrows: many.slice(1).map((s, i) => arrow(many[i]?.id as string, s.id)),
      places: many.map((s, i) => ({ step: s.id, x: (i % 20) * 300, y: Math.floor(i / 20) * 200 })),
    };
    await openApp(page, "/?still", { automations: [long], agent: BEFORE() });
    const rows = await list(page);
    await rows.getByText("Doscientos límites", { exact: true }).click();
    await expect(cards(page)).toHaveCount(200);
    // Intro to the view drawn: from the key to the frame that shows it, polled in the page frame by frame.
    await card(page, "s_01jpaso0001").click();
    const pressed = clock();
    await press(page, "Enter");
    await page.waitForFunction(
      () => document.querySelector(".auto-view")?.getAttribute("data-step") === "s_01jpaso0001",
      null,
      { polling: "raf" },
    );
    const opening = clock() - pressed;
    // Each key typed at a person's pace, from the key to its frame; and the frames meanwhile.
    const count = param(page, "count").getByRole("spinbutton");
    await count.click();
    await press(page, "Control+a");
    await keysIn(page);
    await page.evaluate(() => {
      const w = window as unknown as { __keys: number[]; __frames: number[]; __run: boolean };
      w.__keys = [];
      w.__frames = [];
      w.__run = true;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name === "keydown") w.__keys.push(e.duration);
      }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
      const tick = (t: number) => {
        w.__frames.push(t);
        if (w.__run) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await count.pressSequentially("1234567", { delay: 120 });
    await expect(card(page, "s_01jpaso0001").locator(".auto-card-summary")).toHaveText(
      "Cuántas 1234567",
    );
    const worstKey = await worstOf(page, 7);
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __run: boolean };
      w.__run = false;
      return w.__frames.slice(1).map((t, i) => t - (w.__frames[i] as number));
    });
    const worstFrame = Math.max(...frames);
    const mean = frames.reduce((a, z) => a + z, 0) / frames.length;
    info.annotations.push({
      type: "A-15",
      description: `200 steps: the view opened in ${opening.toFixed(0)} ms; 7 keys typed, the worst drawn in ${worstKey.toFixed(1)} ms; frames meanwhile mean ${mean.toFixed(1)} ms, worst ${worstFrame.toFixed(1)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // Measured here (2026-11-16, headless Chrome with no GPU, load 4 to 8 on 8 cores, on the clock): opened in 57 to
    // 60 ms from the key; the worst key 56 to 72 ms as Event Timing gives it (from the key to the frame that shows it,
    // in steps of 8 ms); frames meanwhile a mean of 18 to 19 ms. A key redraws its own card only (it redrew all 200 on
    // the first key until a name that follows nothing stopped being renamed). The margins are for CI.
    under(opening, 400, "clock", "opening a step's view among 200");
    // The worst key's bound was in quarantine (task 160, then 182) from 2026-12-02 to 2026-12-03: on the laptop in
    // power-saver the key took a median of 104 ms and up to 168, while CI draws it in 32 ms. A bound fails only in CI
    // now (T-11, task 182); elsewhere a key over 120 ms is said and counted at the end of the run.
    under(worstKey, 120, "clock", "the worst key typed in a step among 200");
    under(mean, 45, "clock", "the mean frame while typing in a step among 200");
  });

  test("AU-21, A-15 · with 200 steps whose counts cite a field, each card says it by the field's name, as the view's header does; the canvas opens and each key typed in a step is drawn at once", async ({
    page,
  }, info) => {
    const many = Array.from({ length: 200 }, (_, i) =>
      i === 0
        ? step("s_inicio", "Disparado por el usuario", "manual")
        : i === 1
          ? step("s_01jbuscar", "Buscar filas en Libros", "collection", {
              action: "find",
              collection: "libros",
            })
          : step(`s_01jpaso${String(i).padStart(4, "0")}`, `Limitar ${i + 1}`, "limit", {
              count: i === 2 ? 5 : { expr: "{{ $json.paginas }}" },
            }),
    );
    const long = {
      id: "a_01jx8x0t2v4x6z8b0d2f4h6k8p",
      name: "Doscientas citas",
      updated: 1761995000000,
      steps: many,
      arrows: many.slice(1).map((s, i) => arrow(many[i]?.id as string, s.id)),
      places: many.map((s, i) => ({ step: s.id, x: (i % 20) * 300, y: Math.floor(i / 20) * 200 })),
    };
    await openApp(page, "/?still", { automations: [long], agent: BEFORE() });
    const rows = await list(page);
    // From the click on its row to the frame with its 200 cards, polled in the page frame by frame. The click is the
    // mouse's own: a locator's click() waits on its row first, which is not what the owner waits for.
    const at = await middle(rows.getByText("Doscientas citas", { exact: true }));
    const clicked = clock();
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => document.querySelectorAll(".auto-card").length >= 200, null, {
      polling: "raf",
    });
    const opening = clock() - clicked;
    await expect(cards(page)).toHaveCount(200);
    // Each card citing «paginas» of «Libros» says «Páginas», the name the collection gives it; the view's header too.
    const summary = (id: string) => card(page, id).locator(".auto-card-summary");
    await expect(summary("s_01jpaso0003")).toHaveText("Páginas");
    await expect(summary("s_01jpaso0199")).toHaveText("Páginas");
    await expect(summary("s_01jpaso0002")).toHaveText("Cuántas 5");
    await card(page, "s_01jpaso0199").dblclick();
    await expect(view(page).locator(".auto-view-summary")).toHaveText("Páginas");
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    // Each key typed at a person's pace in the one count that is a number, from the key to its frame.
    await card(page, "s_01jpaso0002").dblclick();
    const count = param(page, "count").getByRole("spinbutton");
    await count.click();
    await press(page, "Control+a");
    await keysIn(page);
    await page.evaluate(() => {
      const w = window as unknown as { __keys: number[] };
      w.__keys = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name === "keydown") w.__keys.push(e.duration);
      }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
    });
    await count.pressSequentially("1234567", { delay: 120 });
    await expect(summary("s_01jpaso0002")).toHaveText("Cuántas 1234567");
    await expect(summary("s_01jpaso0199")).toHaveText("Páginas");
    const worstKey = await worstOf(page, 7);
    info.annotations.push({
      type: "A-15",
      description: `200 cards citing a field: the canvas opened in ${opening.toFixed(0)} ms; 7 keys typed, the worst drawn in ${worstKey.toFixed(1)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // Measured here (2026-11-16, headless Chrome with no GPU, load 4 to 8 on 8 cores, on the clock): opened in 380 to
    // 389 ms from the mouse's click (347 to 360 ms in G1, measured in the page from the click event; naming 198
    // citations costs about 20 ms of it); the worst key 56 to 64 ms as Event Timing gives it. The margins are for CI,
    // as the view's test above.
    under(opening, 1100, "clock", "opening 200 cards that cite a field");
    under(worstKey, 120, "clock", "the worst key typed with 200 cards that cite a field");
  });
});

/** A frame and a little more: what Event Timing reports of the keys before it has arrived by then. */
const keysIn = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))));

/**
 * The worst of the keys typed since the page's observer of «keydown» started: from each key to the frame that shows
 * it, as the browser measures it (Event Timing), as `editor.spec.ts` does. Under 16 ms the browser does not report a
 * key: those count as 16.
 */
async function worstOf(page: Page, typed: number): Promise<number> {
  await keysIn(page);
  const keys = await page.evaluate(() => (window as unknown as { __keys: number[] }).__keys);
  expect(keys.length).toBeLessThanOrEqual(typed);
  return Math.max(16, ...keys);
}

test.describe("against a sea of options", () => {
  test("AU-75 · every step type of the catalogue, with each of its actions, paints seven rows at most in «Parámetros» before «Añadir opción»: the rows are counted on the screen, type by type and action by action; a list is one row, and what is inside one of its entries is seen only once it is opened", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [SEA, VIEWED], agent: BEFORE() });
    await openCanvas(page, SEA.name, SEA.steps.length);
    const counted: string[] = [];
    for (const s of SEA.steps) {
      await openStep(page, s.id);
      const shown = paramsOf(s as never).filter((p) => p.place === "shown").length;
      await expect(paramRows(page)).toHaveCount(shown);
      const rows = await paramRows(page).count();
      expect(rows, `${s.type} ${JSON.stringify(s.params)}`).toBeLessThanOrEqual(7);
      // «Añadir opción», when there is one, comes after them.
      const add = view(page).getByRole("button", { name: "Añadir opción" });
      if (await add.count())
        expect((await add.boundingBox())?.y ?? 0).toBeGreaterThan(
          (await paramRows(page).last().boundingBox())?.y ?? 0,
        );
      counted.push(`${s.type}${s.params.action ? `.${s.params.action}` : ""}: ${rows}`);
      await press(page, "Escape");
      await expect(view(page)).toHaveCount(0);
    }
    expect(new Set(SEA.steps.map((s) => s.type)).size).toBe(CATALOGUE.length);
    console.log(`AU-75 · rows in «Parámetros»: ${counted.join(", ")}`);
    // A list is one row; what is in its entry is seen once it is opened.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jbuscar");
    const sort = param(page, "sort");
    await expect(sort.locator(".auto-entry")).toHaveCount(1);
    await expect(sort.locator(".auto-entry-body")).toHaveCount(0);
    await sort.locator(".auto-entry-line").click();
    await expect(sort.locator(".auto-entry-body .auto-entry-field")).toHaveCount(2);
    await sort.locator(".auto-entry-line").click();
    await expect(sort.locator(".auto-entry-body")).toHaveCount(0);
  });
  test("AU-76 · «Añadir opción» lists the options of the action that are not there yet; an added one is a row that can be taken away, and is then its default again; with none left the button is not there", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jbuscar");
    const add = view(page).getByRole("button", { name: "Añadir opción" });
    await expect(param(page, "related")).toHaveCount(0);
    await add.click();
    await expect(page.locator(".pop-box .menu-item")).toHaveText(["Incluir relacionadas"]);
    await page.getByRole("menuitem", { name: "Incluir relacionadas" }).click();
    // A row of its own, on: with none left, no button.
    await expect(param(page, "related").getByRole("checkbox")).toBeChecked();
    await expect(add).toHaveCount(0);
    await expect(card(page, "s_01jbuscar").locator(".auto-card-labels")).toContainText(
      "Incluir relacionadas",
    );
    await expect(saved(page)).toHaveText("Guardado");
    const on = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jbuscar");
    expect(on?.params.related).toBe(true);
    // Taken away: its default again, and the button back.
    await view(page).getByRole("button", { name: "Quitar: Incluir relacionadas" }).click();
    await expect(param(page, "related")).toHaveCount(0);
    await expect(add).toBeVisible();
    await expect(card(page, "s_01jbuscar").locator(".auto-card-labels")).toHaveCount(0);
    await expect(saved(page)).toHaveText("Guardado");
    const off = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jbuscar");
    expect(off?.params).not.toHaveProperty("related");
    // A step with no options has no button.
    await press(page, "Escape");
    await openStep(page, "s_01jfiltrar");
    await expect(view(page).getByRole("button", { name: "Añadir opción" })).toHaveCount(0);
  });
  test("AU-78 · «Ajustes» has the same six rows in every step type: Si falla, Reintentos, Seguir sin filas, Solo la primera fila, Nota and Apagado", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [SEA], agent: BEFORE() });
    await openCanvas(page, SEA.name, SEA.steps.length);
    const seen = new Set<string>();
    for (const s of SEA.steps) {
      if (seen.has(s.type)) continue;
      seen.add(s.type);
      await openStep(page, s.id);
      await view(page)
        .getByRole("tab", { name: /^Ajustes/ })
        .click();
      await expect(view(page).locator(".auto-param[data-setting] .auto-param-name")).toHaveText([
        "Si falla",
        "Reintentos",
        "Seguir sin filas",
        "Solo la primera fila",
        "Nota",
        "Apagado",
      ]);
      await press(page, "Escape");
      await expect(view(page)).toHaveCount(0);
    }
    expect(seen.size).toBe(CATALOGUE.length);
  });
  test("AU-79 · every setting or option not at its default is a short label on the step's card («Si falla: seguir», «Reintenta 2 veces», «Sigue sin filas», «Solo la primera fila», «Nota», «Apagado», an option by its name), in a line under the summary, with the ones that do not fit joined in «+2», which says them on hover; the tab «Ajustes» counts what changed; the three that change the rows are said above SALIDA too; an off step's card is dimmed", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    const limitar = card(page, "s_01jlimitar");
    const labels = limitar.locator(".auto-card-labels");
    // What fits, then «+5», which says the rest on hover.
    await expect(labels.locator(".auto-label")).toHaveText(["Si falla: seguir", "+5"]);
    await expect(labels.locator(".auto-label.more")).toHaveAttribute(
      "title",
      "Reintenta 2 veces · Sigue sin filas · Solo la primera fila · Nota · Apagado",
    );
    // One line, under the summary.
    const line = await labels.boundingBox();
    const summary = await limitar.locator(".auto-card-summary").boundingBox();
    expect(line?.y ?? 0).toBeGreaterThanOrEqual((summary?.y ?? 0) + (summary?.height ?? 0) - 1);
    expect(await labels.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    // Off: dimmed.
    await expect(limitar).toHaveClass(/\boff\b/);
    expect(Number(await limitar.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(1);
    // In the view: «Ajustes (6)», and the three that change the rows above SALIDA.
    await openStep(page, "s_01jlimitar");
    const tab = view(page).getByRole("tab", { name: /^Ajustes/ });
    await expect(tab).toHaveText("Ajustes (6)");
    const out = view(page).getByRole("region", { name: "Salida" }).locator(".auto-label");
    await expect(out).toHaveText(["Sigue sin filas", "Solo la primera fila", "Apagado"]);
    // A change is on the card at once.
    await tab.click();
    await view(page).getByRole("checkbox", { name: "Seguir sin filas" }).uncheck();
    await expect(tab).toHaveText("Ajustes (5)");
    await expect(labels.locator(".auto-label.more")).toHaveText("+4");
    await expect(out).toHaveText(["Solo la primera fila", "Apagado"]);
    await view(page).getByRole("combobox", { name: "Si falla" }).selectOption({ label: "Parar" });
    await expect(labels.locator(".auto-label").first()).toHaveText("Reintenta 2 veces");
    await expect(tab).toHaveText("Ajustes (4)");
    // A step at its defaults has no labels.
    await expect(card(page, "s_01jfiltrar").locator(".auto-card-labels")).toHaveCount(0);
  });
  test("AU-81 · the conditions of «Filtrar», «Si», «Buscar filas», «Modificar filas» and «Eliminar filas» are the same control, the views' filter: «todas» by default, groups «y» or «o» of one level, operators by the field's type, and the value fixed or an expression", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONDITIONS], agent: BEFORE() });
    await openCanvas(page, CONDITIONS.name, 6);
    const where = () => param(page, "where");
    const ops = (row = 0) =>
      optionsIn(
        where().locator(".db-filter-row").nth(row).getByRole("combobox", { name: "Condición" }),
      );
    // The same control in the five.
    for (const id of [
      "s_01jbuscar",
      "s_01jfiltrar",
      "s_01jsi",
      "s_01jmodificar",
      "s_01jeliminar",
    ]) {
      await openStep(page, id);
      await expect(where().locator(".auto-conditions")).toHaveCount(1);
      await expect(where().getByRole("button", { name: "Añadir filtro" })).toBeVisible();
      await expect(where().getByRole("button", { name: "Filtro avanzado" })).toBeVisible();
      await press(page, "Escape");
      await expect(view(page)).toHaveCount(0);
    }
    // Operators by the field's type: a choice, a number with an expression for its value.
    await openStep(page, "s_01jbuscar");
    expect(await ops()).toEqual(["es", "no es", "está vacío", "no está vacío"]);
    await press(page, "Escape");
    await openStep(page, "s_01jfiltrar");
    expect(await ops()).toEqual(["es", "mayor que", "menor que", "está vacío", "no está vacío"]);
    // The value an expression, painted with its chip (F: AU-21).
    const expr = where().locator(".auto-expr");
    await expect.poll(() => exprOf(expr)).toBe("{{ $json.minimo }}");
    await expect(expr.locator(".auto-chip")).toHaveCount(1);
    // A run of keys in a condition's value is one step of Deshacer, and Ctrl+Y brings it back (AU-68).
    await expr.fill("");
    await expr.pressSequentially("{{ $json.maximo }}", { delay: 40 });
    await press(page, "Control+z");
    await expect.poll(() => exprOf(expr)).toBe("{{ $json.minimo }}");
    await press(page, "Control+y");
    await expect.poll(() => exprOf(expr)).toBe("{{ $json.maximo }}");
    await press(page, "Escape");
    await expect(expr).not.toBeFocused();
    await press(page, "Escape");
    // «Si» with none: «todas»; the fields are those of the rows that reach it.
    await openStep(page, "s_01jsi");
    await expect(where()).toContainText("Sin filtros: se ven todos.");
    await where().getByRole("button", { name: "Añadir filtro" }).click();
    const field = where()
      .locator(".db-filter-row")
      .first()
      .getByRole("combobox", { name: "Propiedad" });
    expect(await optionsIn(field)).toEqual(
      expect.arrayContaining(["Título", "Estado", "Páginas", "Terminado", "Favorito"]),
    );
    await field.selectOption({ label: "Favorito" });
    expect(await ops()).toEqual(["marcado", "sin marcar"]);
    await field.selectOption({ label: "Terminado" });
    expect(await ops()).toEqual([
      "es",
      "antes de",
      "hasta",
      "después de",
      "desde",
      "está vacío",
      "no está vacío",
    ]);
    // A group «y» or «o», of one level.
    await where().getByRole("button", { name: "Filtro avanzado" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    const si = (await lastDraft(page, CONDITIONS.id))?.steps.find((s) => s.id === "s_01jsi");
    const items = si?.params.where as { join?: string; rules?: unknown[] }[];
    expect(items).toHaveLength(2);
    expect(["and", "or"]).toContain(items[1]?.join);
    expect(Array.isArray(items[1]?.rules)).toBe(true);
  });
  test("AU-82 · changing a step's action keeps what the two share and a notice says what went, «Se quitó: Ordenar por, Límite · Deshacer»; its «Deshacer» brings it all back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jbuscar");
    await param(page, "action").getByRole("combobox").selectOption({ label: "Contar o sumar" });
    const notice = view(page).locator(".auto-view-notice");
    await expect(notice).toContainText("Se quitó: Ordenar por, Límite");
    await expect(param(page, "sort")).toHaveCount(0);
    await expect(param(page, "limit")).toHaveCount(0);
    // What the two share stays: the collection and the conditions.
    await expect(param(page, "collection").getByRole("combobox")).toHaveValue("libros");
    await expect(param(page, "where").locator(".db-filter-row")).toHaveCount(1);
    await expect(saved(page)).toHaveText("Guardado");
    const changed = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jbuscar");
    expect(changed?.params.action).toBe("aggregate");
    expect(changed?.params).not.toHaveProperty("sort");
    // «Deshacer» brings it all back.
    await notice.getByRole("button", { name: "Deshacer" }).click();
    await expect(notice).toHaveCount(0);
    await expect(param(page, "action").getByRole("combobox")).toHaveValue("find");
    await expect(param(page, "sort")).toHaveCount(1);
    await expect(param(page, "limit").getByRole("spinbutton")).toHaveValue("10");
    await expect(saved(page)).toHaveText("Guardado");
    const back = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jbuscar");
    expect(back?.params).toEqual(VIEWED.steps[1]?.params);
  });
  test("AU-83 · a required parameter left empty is not marked on opening the step; it is once the owner leaves it, with the mark on the step's card too", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jnueva");
    const row = param(page, "collection");
    await expect(row).not.toHaveClass(/\bmarked\b/);
    await expect(card(page, "s_01jnueva").locator(".auto-card-mark")).toHaveCount(0);
    // Left empty: marked, in the view and on the card.
    await row.getByRole("combobox").focus();
    await press(page, "Tab");
    await expect(row).toHaveClass(/\bmarked\b/);
    await expect(card(page, "s_01jnueva").locator(".auto-card-mark")).toHaveAttribute(
      "title",
      "Falta: Colección",
    );
    // Given a value, the mark goes.
    await row.getByRole("combobox").selectOption({ label: "Libros" });
    await expect(row).not.toHaveClass(/\bmarked\b/);
    await expect(card(page, "s_01jnueva").locator(".auto-card-mark")).toHaveCount(0);
  });
  test("AU-83 · after «Probar» or «Probar paso» every required parameter left empty is marked, on its card too (E: «Probar», AU-90, AU-91)", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CHAIN, VIEWED], agent: BEFORE() });
    // «Probar»: «Filtrar» and «Ordenar» lack what they need, and are marked before they are opened.
    await openCanvas(page, CHAIN.name, 4);
    await expect(page.locator(".auto-card-mark")).toHaveCount(0);
    await testGo(page).click();
    await expect(card(page, "s_01jfiltrar").locator(".auto-card-mark")).toHaveAttribute(
      "title",
      /Falta: /,
    );
    await expect(card(page, "s_01jordenar").locator(".auto-card-mark")).toHaveCount(1);
    await expect(card(page, "s_01jbuscar").locator(".auto-card-mark")).toHaveCount(0);
    await openStep(page, "s_01jfiltrar");
    await expect(param(page, "where")).toHaveClass(/\bmarked\b/);
    // «Probar paso» of another automation marks too.
    await press(page, "Escape");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, VIEWED.name, 5);
    await expect(card(page, "s_01jnueva").locator(".auto-card-mark")).toHaveCount(0);
    await card(page, "s_01jbuscar").click();
    await bar(page).getByRole("button", { name: "Probar paso" }).click();
    await expect(card(page, "s_01jnueva").locator(".auto-card-mark")).toHaveAttribute(
      "title",
      "Falta: Colección",
    );
    await openStep(page, "s_01jnueva");
    await expect(param(page, "collection")).toHaveClass(/\bmarked\b/);
  });
  test("AU-83 · the conditions editor and a row picker do not mark a required parameter while the owner is still in them: adding a condition and taking it away, a value's control taken out, a picker opened and left with Esc", async ({
    page,
  }) => {
    const picker = {
      ...CONDITIONS,
      steps: [
        ...CONDITIONS.steps,
        step("s_01jleer", "Leer una fila en Libros", "collection", {
          collection: "libros",
          action: "get",
        }),
      ],
      arrows: [...CONDITIONS.arrows, arrow("s_01jbuscar", "s_01jleer")],
      places: [...CONDITIONS.places, { step: "s_01jleer", x: 600, y: 220 }],
    };
    await openApp(page, "/?still", { automations: [picker], agent: BEFORE() });
    await openCanvas(page, CONDITIONS.name, 7);
    // «Si»: a condition added, its field chosen and taken away, all in the same control, marks nothing.
    await openStep(page, "s_01jsi");
    const where = param(page, "where");
    await where.getByRole("button", { name: "Añadir filtro" }).click();
    const field = where
      .locator(".db-filter-row")
      .first()
      .getByRole("combobox", { name: "Propiedad" });
    await field.selectOption({ label: "Favorito" });
    await where.getByRole("button", { name: "Quitar filtro" }).click();
    await page.waitForTimeout(300);
    await expect(where).not.toHaveClass(/\bmarked\b/);
    await expect(card(page, "s_01jsi").locator(".auto-card-mark")).toHaveCount(0);
    // Leaving it empty marks it.
    await nameIn(page).click();
    await expect(where).toHaveClass(/\bmarked\b/);
    await press(page, "Escape");
    await press(page, "Escape");
    // A row picker: opened and left with Esc marks nothing; leaving the row does.
    await openStep(page, "s_01jleer");
    const row = param(page, "row");
    const select = row.getByRole("combobox");
    await select.click();
    await press(page, "Escape");
    await page.waitForTimeout(300);
    await expect(row).not.toHaveClass(/\bmarked\b/);
    await expect(view(page)).toHaveAttribute("data-step", "s_01jleer");
    await select.focus();
    await press(page, "Tab");
    await expect(row).toHaveClass(/\bmarked\b/);
    await expect(card(page, "s_01jleer").locator(".auto-card-mark")).toHaveAttribute(
      "title",
      /Falta: Fila/,
    );
  });
  test("AU-84 · each empty, stale or failed state says what to do next: a list with nothing (with «Nueva»), an empty canvas, an ENTRADA with no data, a SALIDA never tested, a stale one, a failed step (with «Ir al parámetro», which opens that parameter), a search with nothing and a draft not saved", async ({
    page,
  }) => {
    // A list with nothing, with «Nueva»; an empty canvas; a search with nothing.
    const empty = await page.context().newPage();
    await empty.setViewportSize({ width: 1440, height: 900 });
    await openApp(empty, "/?still", { automations: [], agent: BEFORE() });
    await list(empty);
    const nueva = empty.getByRole("button", { name: "Nueva", exact: true });
    await expect(nueva.first()).toBeVisible();
    await nueva.first().click();
    await expect(panel(empty)).toContainText("Disparador");
    await panel(empty)
      .getByRole("textbox", { name: "Buscar un paso" })
      .pressSequentially("zzz", { delay: 40 });
    await expect(panel(empty)).toContainText("Nada con «zzz»");
    await empty.close();
    // ENTRADA with no data; SALIDA never tested.
    const fails = testOf(SI_FAILS, { state: "failed", failedAt: "s_01jsi" });
    await openApp(page, "/?still", { automations: [fails], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    await openStep(page, "s_01jsi");
    await expect(entrada(page).locator('[data-in="untested"]')).toContainText(
      "Sin datos de entrada",
    );
    await expect(
      entrada(page).getByRole("button", { name: "Probar los anteriores" }),
    ).toBeVisible();
    await expect(salida(page).locator('[data-out="untested"]')).toContainText("Sin probar");
    await expect(salida(page).getByRole("button", { name: "Probar paso" })).toBeVisible();
    // A failed step: why, and «Ir al parámetro», which opens that parameter.
    await view(page).getByRole("button", { name: "Probar paso" }).first().click();
    const failed = salida(page).locator('[data-out="failed"]');
    await expect(failed).toContainText("Un valor no es del tipo que hace falta");
    await view(page).getByRole("tab", { name: "Ajustes" }).click();
    await failed.getByRole("button", { name: "Ir al parámetro" }).click();
    await expect(param(page, "where").locator(":focus")).toHaveCount(1);
    // A stale one: «desactualizada» with «Probar paso». Esc in the field is the field's.
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    await openStep(page, "s_01jbuscar");
    await param(page, "limit").getByRole("spinbutton").fill("150");
    await expect(saved(page)).toHaveText("Guardado");
    const stale = salida(page).locator(".auto-out-stale");
    await expect(stale).toContainText("desactualizada");
    await expect(stale.getByRole("button", { name: "Probar paso" })).toBeEnabled();
    // A draft not saved: «Sin guardar · Reintentar».
    await serverDown(page, true);
    await param(page, "limit").getByRole("spinbutton").fill("120");
    await expect(head(page)).toContainText("Sin guardar");
    await expect(head(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
    await serverDown(page, false);
    await head(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
  });
});

test.describe("testing", () => {
  test("AU-90 · «Probar» runs the whole draft and «Registro» says how it went and that it wrote nothing; the step that would write shows what it would do and the collection is as it was", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    await testGo(page).click();
    const box = testBar(page).getByRole("dialog");
    await box.getByRole("button", { name: "Probar" }).click();
    await expect(logLine(page)).toHaveText("Completada");
    await expect(logLine(page)).toHaveAttribute(
      "title",
      /7 pasos · .* · no escribió nada · habría escrito 129 filas$/,
    );
    // The whole draft: no step named, the trigger and its fields.
    const asks = await testsAsked(page);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.step).toBeUndefined();
    expect(asks[0]).toMatchObject({ trigger: "s_inicio", fields: { minimo: 300 } });
    for (const id of TESTED.steps.map((s) => s.id))
      await expect(stateOf(page, id)).toHaveText("Completado");
    // The step that would write shows it; nothing was written to the collection.
    await openStep(page, "s_01jmodificar");
    await expect(showAs(salida(page), "Haría esto")).toBeChecked();
    await expect(salida(page).locator("tr[data-would=update]")).toHaveCount(3);
    const wrote = await page.evaluate(() =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
        // The app says its language as it opens (task 221): no write of the test's.
        /^(POST|PUT|PATCH|DELETE) api\/data(?!\/language)/.test(b),
      ),
    );
    expect(wrote).toEqual([]);
  });
  test("AU-91 · «Probar paso» tests that step and what it lacks: the steps before it that had not changed keep the time of their test, and the steps after it are not tested", async ({
    page,
  }) => {
    // Kept from five minutes ago: the trigger and «Buscar»; «Si» and what follows were never tested.
    const keptOnly = testOf(ALL_DONE, { kept: FIVE_MIN });
    (keptOnly.test as { keptOnly?: string[] }).keptOnly = ["s_inicio", "s_01jbuscar"];
    await openApp(page, "/?still", { automations: [keptOnly], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    await openStep(page, "s_01jsi");
    await view(page).getByRole("button", { name: "Probar paso" }).first().click();
    await expect(salida(page).locator(".auto-out-foot")).toContainText("hace un momento");
    const asks = await testsAsked(page);
    expect(asks.at(-1)).toMatchObject({ step: "s_01jsi", trigger: "s_inicio" });
    // Those before it keep their time; those after it are not tested.
    await press(page, "Escape");
    await openStep(page, "s_01jbuscar");
    await expect(salida(page).locator(".auto-out-foot")).toContainText("hace 5 min");
    await press(page, "Escape");
    for (const id of ["s_01jmodificar", "s_01jeliminar", "s_01jcombinar", "s_01jcrear"])
      await expect(stateOf(page, id)).toHaveCount(0);
    await expect(stateOf(page, "s_01jsi")).toHaveText("Completado");
  });
  test("AU-92 · after a step changes, its SALIDA says «desactualizada» and the counts of its arrows and of what hangs from it are dimmed; moving it or renaming it marks nothing; testing it again clears the mark", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).not.toHaveClass(/\bdim\b/);
    // Renamed: nothing is marked.
    await openStep(page, "s_01jsi");
    await nameIn(page).fill("Si es largo");
    await press(page, "Enter");
    await expect(saved(page)).toHaveText("Guardado");
    await expect(salida(page).locator(".auto-out-stale")).toHaveCount(0);
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    // Moved: nothing is marked.
    const from = await middle(card(page, "s_01jcrear"));
    await drag(page, from, { x: from.x + 80, y: from.y + 60 });
    await settled(page);
    await expect(page.locator(".auto-arrow-count.dim")).toHaveCount(0);
    // Changed: its SALIDA and the counts after it are dimmed; what is before it is not.
    await openStep(page, "s_01jsi");
    await view(page).getByRole("tab", { name: "Parámetros" }).click();
    const value = param(page, "where").getByRole("spinbutton", { name: "Valor" }).first();
    await value.fill("400");
    // A condition's value is kept on Intro or on leaving it, as in a view's filter.
    await press(page, "Enter");
    await expect(saved(page)).toHaveText("Guardado");
    const stale = salida(page).locator(".auto-out-stale");
    await expect(stale).toContainText("desactualizada");
    await press(page, "Escape");
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).toHaveClass(/\bdim\b/);
    await expect(countOn(page, "s_01jsi", "s_01jeliminar")).toHaveClass(/\bdim\b/);
    await expect(countOn(page, "s_01jmodificar", "s_01jcombinar")).toHaveClass(/\bdim\b/);
    await expect(countOn(page, "s_01jbuscar", "s_01jsi")).not.toHaveClass(/\bdim\b/);
    // Tested again: the mark goes.
    await openStep(page, "s_01jsi");
    await stale.getByRole("button", { name: "Probar paso" }).click();
    await expect(stale).toHaveCount(0);
    await press(page, "Escape");
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).not.toHaveClass(/\bdim\b/);
  });
  test("AU-94 · the fields a trigger asks are asked in the box of «Probar» and in the trigger's ENTRADA, with those of the last test filled in; a trigger with no fields starts without asking", async ({
    page,
  }) => {
    const tested = testOf(ALL_DONE, { tested: { s_inicio: { minimo: 250 } } });
    await openApp(page, "/?still", { automations: [tested, CHAIN], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    // The trigger's ENTRADA: «Datos de prueba» with the last test's value.
    await openStep(page, "s_inicio");
    const here = view(page).getByRole("spinbutton", { name: "Mínimo" });
    await expect(here).toHaveValue("250");
    await here.fill("280");
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    // The box of «Probar» asks the same, with what was typed there.
    await testGo(page).click();
    const box = testBar(page).getByRole("dialog");
    const minimo = box.getByRole("spinbutton", { name: "Mínimo" });
    await expect(minimo).toHaveValue("280");
    await box.getByRole("button", { name: "Probar" }).click();
    await expect(logLine(page)).toHaveText("Completada");
    expect((await testsAsked(page)).at(-1)).toMatchObject({ fields: { minimo: 280 } });
    // Opened again, both say the last test's.
    await openStep(page, "s_inicio");
    await expect(here).toHaveValue("280");
    await press(page, "Escape");
    // A trigger with no fields starts at once.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, CHAIN.name, 4);
    await testGo(page).click();
    await expect(testBar(page).getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => (await testsAsked(page)).length).toBe(2);
    expect((await testsAsked(page)).at(-1)).toMatchObject({ trigger: "s_inicio", fields: {} });
  });
  test("A-15 · «Probar» and «Probar paso» over 3,000 rows of 40 fields: the test, opening a step's rows and «N filas más» each answer in less than 1.5 s", async ({
    page,
  }) => {
    const big = { count: 3000, fields: 40 };
    const heavy = testOf(
      {
        s_inicio: ALL_DONE.s_inicio,
        s_01jbuscar: { rows: { "in:main": ALL_DONE.s_inicio.rows["out:main"], "out:main": big } },
        s_01jsi: { rows: { "in:main": big, "out:yes": big, "out:no": { count: 0, fields: 40 } } },
        s_01jmodificar: { rows: { "in:main": big, "out:main": big }, wouldWrite: 3000 },
        s_01jeliminar: { state: "skipped", in: { main: 0 }, out: { main: 0 } },
        s_01jcombinar: { rows: { "in:a": big, "out:main": big } },
        s_01jcrear: { rows: { "in:main": big, "out:main": big }, wouldWrite: 3000 },
      },
      { kept: FIVE_MIN },
    );
    await openApp(page, "/?still", { automations: [heavy], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    const took: Record<string, number> = {};
    const time = async (what: string, act: () => Promise<void>) => {
      const t0 = clock();
      await act();
      took[what] = clock() - t0;
    };
    await time("Probar", async () => {
      await testGo(page).click();
      await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
      await expect(logLine(page)).toHaveAttribute("title", /habría escrito 6000 filas/);
    });
    await time("open the step's rows", async () => {
      await openStep(page, "s_01jsi");
      await expect(salida(page).locator("tbody tr")).toHaveCount(50);
    });
    await time("N filas más", async () => {
      await salida(page).getByRole("button", { name: "2950 filas más" }).click();
      await expect(salida(page).locator("tbody tr")).toHaveCount(100);
    });
    await time("Probar paso", async () => {
      await view(page).getByRole("button", { name: "Probar paso" }).first().click();
      await expect(salida(page).locator(".auto-out-foot")).toContainText("hace un momento");
      await expect(salida(page).locator("tbody tr")).toHaveCount(50);
    });
    console.log(`A-15 timing (3,000 rows × 40 fields): ${JSON.stringify(took)}`);
    // Measured here (2026-11-16, headless Chrome with no GPU, load 4 to 8 on 8 cores, on the clock): «Probar» 377 to
    // 558 ms, opening the step's rows 130 to 479 ms, «N filas más» 138 to 190 ms, «Probar paso» 166 to 196 ms.
    for (const [what, ms] of Object.entries(took)) under(ms, 1500, "clock", what);
  });
});
