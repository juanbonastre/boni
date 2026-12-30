/**
 * «Automatizaciones» on the screen, F14b (docs/automatizaciones.md §5.7, §5.8; the sketch,
 * docs/maquetas/automatizaciones.html): the list, the canvas, adding a step, the step's view, dragging a field, the
 * draft that saves itself and «Probar». Pending: the first PR of the phase brings one test per rule, and the builder
 * turns each into a real one as its screen exists, keeping the rule's id in its name (`make check` reads them).
 *
 * How they are written when they run: over the mocked server of fixtures.ts (`openApp` with the answers of the
 * routes of apps/server/src/automations/routes.ts), with collections whose keys and names are like the owner's
 * (agent-scenarios.ts) and, where a rule is about many rows or many fields, with many: a test of 3,000 rows, a
 * collection of 40 fields. Typing and dragging go at a person's pace where time matters (the pause before a save,
 * the preview of an expression). The same things over the real server are e2e-boni-desktop/automations.spec.ts.
 *
 * Two files (task 206), each on its own machine in CI (T-21): this one has the list and the canvas; adding a step,
 * the step's view, the sea of options and «Probar» are automations-steps.spec.ts. What both use is automations-kit.ts.
 */
import { expect, test } from "@playwright/test";
import { FLOWS_WITH_SUMMARY } from "./agent-scenarios.ts";
import { ALL_DONE, arrow, step, TESTED, testOf } from "./automation-data.ts";
import {
  AUTOMATIONS,
  arrowMiddle,
  arrowsSeen,
  asked,
  at,
  BEFORE,
  bar,
  CANVAS,
  CHAIN,
  CHAIN_IDS,
  card,
  cardNames,
  cards,
  choose,
  countOn,
  drag,
  FIVE_MIN,
  head,
  lastDraft,
  lastName,
  layouts,
  list,
  logLine,
  middle,
  NONE_PASS,
  nameBox,
  nameIn,
  node,
  openCanvas,
  openStep,
  panel,
  param,
  pick,
  placesOf,
  press,
  rowsAsked,
  SHOTS,
  SI_FAILS,
  salida,
  saved,
  sent,
  serverDown,
  settled,
  stateOf,
  testBar,
  testGo,
  testsAsked,
  VIEWED,
  view,
  xy,
} from "./automations-kit.ts";
import { fault, openApp, recorded } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("the list", () => {
  test("AU-60 · the sidebar, the collection's page and its crumbs, «Buscar», the conversation and the map say «Automatizaciones»; nothing on the screen says «Flujos», and «flujo» is read only in «Formato anterior»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    const noFlujo = async () => expect(page.locator("body")).not.toContainText(/flujo/i);
    // The sidebar and the collection's page.
    await expect(page.locator(".sidebar")).toContainText("Automatizaciones");
    await list(page);
    await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
    await noFlujo();
    // «Buscar»: «Nueva automatización», which opens the new canvas.
    await page.keyboard.press("Control+k");
    await page.keyboard.type("automat", { delay: 40 });
    const found = page.locator(".find-row").first();
    await expect(found).toHaveText("Nueva automatización (Automatizaciones)");
    await expect(found).toHaveAttribute("data-boni-action", "automations.create");
    await noFlujo();
    await page.keyboard.press("Enter");
    await expect(page.locator(".auto-start h2")).toHaveText(["Disparador", "Plantillas"]);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    // The map: its groups by automation, its cards of the flows of before.
    await page.getByRole("tab", { name: "Mapa" }).click();
    await expect(page.locator(".mp-stage .mp-card").first()).toBeVisible();
    await noFlujo();
    // A flow of before: its crumbs say the section, and «Formato anterior» by its name.
    await page.getByRole("tab", { name: "Tabla" }).click();
    await page.locator(".db-table tbody tr").getByText("Leer correo", { exact: true }).click();
    await expect(page.locator(".flow-crumbs")).toContainText("Automatizaciones");
    await expect(page.locator(".flow-crumbs .former-format")).toHaveText("Formato anterior");
    await noFlujo();
  });
  test("AU-61 · the list is a collection page, «Tabla | Mapa», with six columns: Nombre, Se inicia, Estado, Última ejecución, Ejecuciones and De; an automation of the new format says «Sin publicar» and one with no trigger «—»; a flow of before says «Encendida» or «Apagada»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: AUTOMATIONS,
      agent: BEFORE(FLOWS_WITH_SUMMARY),
    });
    const rows = await list(page);
    await expect(page.getByRole("tab")).toHaveText(["Tabla", "Mapa"]);
    await expect(page.locator(".db-table thead th .th-name")).toHaveText([
      "Nombre",
      "Se inicia",
      "Estado",
      "Última ejecución",
      "Ejecuciones",
      "De",
    ]);
    // The automations of the new format first, the newest first; then the flows of before, those on first.
    await expect(rows).toHaveCount(4);
    for (const text of ["Revisar gastos", "Disparado por el usuario", "Sin publicar", "Tú"])
      await expect(rows.nth(0)).toContainText(text);
    for (const text of ["Borrador sin pasos", "—", "Sin publicar"])
      await expect(rows.nth(1)).toContainText(text);
    for (const text of ["Leer correo", "Encendida", "Boni", "42"])
      await expect(rows.nth(2)).toContainText(text);
    await expect(rows.nth(3)).toContainText("Apagada");
    await expect(page.locator(".db-table[data-boni-action]")).not.toContainText("Encendido");
    await page.screenshot({ path: `${SHOTS}/automations-list.png` });
  });
  test("AU-61 · with no automation the page says what any empty collection says, with its «Nueva»; «Mapa» shows the flows of before and no automation that is not published", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: BEFORE({ flows: [] }) });
    const rows = await list(page);
    // What any empty collection shows: its columns, no row, and its «Nueva» above and under the table.
    await expect(page.locator(".db-table thead th .th-name")).toHaveCount(6);
    await expect(rows).toHaveCount(0);
    await expect(
      page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".db-add-row")).toHaveText("Nueva");
    await page.screenshot({ path: `${SHOTS}/automations-empty.png` });
  });

  test("AU-61 · «Mapa» shows the flows of before and no automation that is not published", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    await list(page);
    await page.getByRole("tab", { name: "Mapa" }).click();
    const map = page.locator(".mp-stage");
    await expect(map.locator(".mp-card", { hasText: "Leer correo" }).first()).toBeVisible();
    await expect(map.locator(".mp-card", { hasText: "Revisar gastos" })).toHaveCount(0);
    await expect(map.locator(".mp-card", { hasText: "Borrador sin pasos" })).toHaveCount(0);
  });
  test("AU-61 · «Nueva» opens the empty canvas and asks the server for nothing; the automation is in the list, named «Nueva automatización», once it has its first step", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: BEFORE() });
    const rows = await list(page);
    await expect(rows).toHaveCount(1);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await expect(page.locator(".auto-start h2")).toHaveText(["Disparador", "Plantillas"]);
    await expect(nameBox(page)).toHaveValue("Nueva automatización");
    // Longer than the pause before a save: nothing was asked and nothing says it was saved.
    await page.waitForTimeout(1500);
    expect(await asked(page)).toEqual([]);
    await expect(saved(page)).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/automation-new.png` });
    // Back with nothing done: the list as it was.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect(rows).toHaveCount(1);
    expect(await asked(page)).toEqual([]);
    // Its first step makes it.
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await page.getByRole("button", { name: "Disparado por el usuario", exact: true }).click();
    await expect(saved(page)).toHaveText("Guardado");
    // The automation, then the box of its first step (AU-05): the server had none to keep before. The step's view reads
    // the pages' buttons too (AU-116).
    const kept = async () => (await asked(page)).filter((x) => x !== "GET pages");
    await expect.poll(kept).toEqual(["POST", expect.stringMatching(/^PUT a_\w+\/layout$/)]);
    const [made] = await sent(page, "POST api/agent/automations ");
    const first = made?.automation as { name: string; steps: { id: string; type: string }[] };
    expect(first.name).toBe("Nueva automatización");
    expect(first.steps.map((x) => x.type)).toEqual(["manual"]);
    const id = (await kept())[1]?.split(" ")[1]?.split("/")[0] as string;
    const [box] = await layouts(page, id);
    expect(box?.map((p) => p.step)).toEqual([first.steps[0]?.id]);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect(rows).toHaveCount(2);
    for (const text of ["Nueva automatización", "Disparado por el usuario", "Sin publicar"])
      await expect(rows.first()).toContainText(text);
  });
  test("AU-151 · «Nueva» always opens the new canvas; a flow of before opens the editor of before with «Formato anterior» by its name, and is saved, turned on and run as it was", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    const rows = await list(page);
    // «Nueva» is the new canvas, also with flows of before in the list.
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await expect(page.locator(".auto-page .auto-start")).toBeVisible();
    await expect(page.locator(".flow-editor")).toHaveCount(0);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    // A flow of before: the editor of before, marked by its name.
    await rows.getByText("Leer correo", { exact: true }).click();
    await expect(page.locator(".flow-editor .flow-canvas .fl-node").first()).toBeVisible();
    await expect(page.locator(".auto-page")).toHaveCount(0);
    const crumbs = page.locator(".flow-crumbs");
    await expect(crumbs).toContainText("Leer correo");
    await expect(crumbs.locator(".former-format")).toHaveText("Formato anterior");
    // As it was: saved with «Guardar», turned on and off with its switch, through the routes of the flows.
    await expect(page.getByRole("button", { name: "Guardar", exact: true })).toBeDisabled();
    const on = page.locator('[data-boni-action="flows.enable"]');
    await expect(on).toBeChecked();
    await on.click();
    await expect
      .poll(async () => (await sent(page, "PUT api/agent/flows/leer-correo/enabled ")).length)
      .toBe(1);
    expect(await sent(page, "PUT api/agent/flows/leer-correo/enabled ")).toEqual([
      { enabled: false },
    ]);
    await expect(on).not.toBeChecked();
    await page.screenshot({ path: `${SHOTS}/automations-former-format.png` });
  });
});

test.describe("the editor", () => {
  test("AU-62 · the header has back, the name (edited in place), «Guardado», «Publicar» (F14d) and «⋯» with «Ajustes», Duplicar and Eliminar, and nothing else of its own; there is no bar under it and no button to save", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    const rows = await list(page);
    await rows.getByText("Revisar gastos", { exact: true }).click();
    await expect(nameBox(page)).toHaveValue("Revisar gastos");
    await expect(saved(page)).toHaveText("Guardado");
    // Back, the name, «Guardado», «Publicar» and «⋯»: three buttons and the name, nothing else. Never published, no
    // switch (AU-194).
    await expect(head(page).getByRole("button")).toHaveCount(3);
    await expect(head(page).getByRole("button", { name: "Publicar", exact: true })).toBeVisible();
    await expect(head(page).getByRole("checkbox")).toHaveCount(0);
    await expect(
      head(page).getByRole("button", { name: "Volver a Automatizaciones" }),
    ).toBeVisible();
    await expect(head(page).getByRole("button", { name: "Más" })).toBeVisible();
    await expect(head(page).getByRole("textbox")).toHaveCount(1);
    // No bar under it, no button to save.
    await expect(page.locator(".auto-page .doc > *")).toHaveCount(2);
    await expect(page.locator(".auto-page .doc > *").nth(1)).toHaveClass(/auto-canvas/);
    await expect(page.getByRole("button", { name: /^Guardar/ })).toHaveCount(0);
    await head(page).getByRole("button", { name: "Más" }).click();
    await expect(page.locator(".pop-box .menu-item")).toHaveText([
      "Ajustes",
      "Funciones",
      "Duplicar",
      "Eliminar",
    ]);
    await page.screenshot({ path: `${SHOTS}/automation-header.png` });
  });
  test("AU-62 · a change is saved after a short pause and on leaving the editor: «Guardando…», then «Guardado»; with the server failing, «Sin guardar · Reintentar», and it is saved when the server is back; opened again, the draft is as it was left", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    const rows = await list(page);
    await rows.getByText("Revisar gastos", { exact: true }).click();
    const box = nameBox(page);
    await expect(box).toHaveValue("Revisar gastos");
    const draft = "PUT api/agent/automations/a_01jx8p3k5m7n9q2r4t6v8w0y1z/draft ";
    // Typed at a person's pace: «Guardando…» while typing, one save after the pause, then «Guardado».
    await box.click();
    await box.press("End");
    await box.pressSequentially(" del mes", { delay: 120 });
    await expect(saved(page)).toHaveText("Guardando…");
    await expect(saved(page)).toHaveText("Guardado");
    const once = await sent(page, draft);
    expect(once).toHaveLength(1);
    expect(await lastName(page, draft)).toBe("Revisar gastos del mes");
    // The server failing: «Sin guardar · Reintentar»; what he typed stays; saved when the server is back.
    await serverDown(page, true);
    const before = (await asked(page)).length;
    await box.pressSequentially(" ejemplo", { delay: 120 });
    await expect(saved(page)).toContainText("Sin guardar");
    await expect(saved(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
    await expect(box).toHaveValue("Revisar gastos del mes ejemplo");
    await page.screenshot({ path: `${SHOTS}/automation-not-saved.png` });
    // Tried again by itself a moment later (2 s, then 4 s): still failing, still said.
    await expect.poll(async () => (await asked(page)).length - before, { timeout: 5_000 }).toBe(2);
    await expect(saved(page)).toContainText("Sin guardar");
    await serverDown(page, false);
    await saved(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect(await lastName(page, draft)).toBe("Revisar gastos del mes ejemplo");
    // On leaving, before the pause: sent on the way out; opened again, as it was left.
    await box.press("End");
    await box.pressSequentially(" 2", { delay: 60 });
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect.poll(() => lastName(page, draft)).toBe("Revisar gastos del mes ejemplo 2");
    await rows.getByText(/^Revisar gastos del mes ejemplo/).click();
    await expect(box).toHaveValue("Revisar gastos del mes ejemplo 2");
    await expect(saved(page)).toHaveText("Guardado");
  });
  test("AU-62 · «Duplicar» opens «<nombre> (copia)» with the same steps in the same places; «Eliminar» takes it off the list without asking and the «Deshacer» of its notice brings it back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: AUTOMATIONS, agent: BEFORE() });
    const rows = await list(page);
    await expect(rows).toHaveCount(3);
    let confirmed = false;
    page.on("dialog", (d) => {
      confirmed = true;
      void d.dismiss();
    });
    await rows.getByText("Revisar gastos", { exact: true }).click();
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Duplicar" }).click();
    // The copy, opened: its name, its own id, its trigger (no «Disparador»).
    await expect(nameBox(page)).toHaveValue("Revisar gastos (copia)");
    expect(
      await sent(page, "POST api/agent/automations/a_01jx8p3k5m7n9q2r4t6v8w0y1z/duplicate "),
    ).toEqual([{ name: "Revisar gastos (copia)" }]);
    await expect(page.locator(".auto-start")).toHaveCount(0);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect(rows).toHaveCount(4);
    for (const text of ["Revisar gastos (copia)", "Disparado por el usuario"])
      await expect(rows.first()).toContainText(text);
    // «Eliminar» without asking: off the list, and the notice's «Deshacer» brings it back.
    await rows.getByText("Revisar gastos", { exact: true }).click();
    await expect(nameBox(page)).toHaveValue("Revisar gastos");
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Eliminar" }).click();
    await expect(page.locator(".topbar h1")).toHaveText("Automatizaciones");
    await expect(rows).toHaveCount(3);
    await expect(rows.getByText("Revisar gastos", { exact: true })).toHaveCount(0);
    expect(confirmed).toBe(false);
    await expect(page.locator(".modal")).toHaveCount(0);
    const undo = page.locator(".toast").getByRole("button", { name: "Deshacer" });
    await expect(page.locator(".toast")).toContainText("«Revisar gastos» eliminada");
    await expect(undo).toHaveAttribute("data-boni-action", "automations.restore");
    await undo.click();
    await expect(rows).toHaveCount(4);
    await expect(rows.getByText("Revisar gastos", { exact: true })).toHaveCount(1);
  });

  test("AU-62 · on the canvas, the copy of «Duplicar» has each step of the original in the same place", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await expect
      .poll(() => placesOf(page, CHAIN_IDS))
      .toEqual(Object.fromEntries(CHAIN.places.map((p) => [p.step, { x: p.x, y: p.y }])));
    const was = await placesOf(page, CHAIN_IDS);
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Duplicar" }).click();
    await expect(nameBox(page)).toHaveValue("Libros por leer (copia)");
    await expect(cards(page)).toHaveCount(4);
    await expect.poll(() => placesOf(page, CHAIN_IDS)).toEqual(was);
    await expect
      .poll(() => arrowsSeen(page))
      .toEqual(CHAIN.arrows.map((a) => `${a.from.step}>${a.to.step}`).sort());
  });
  test("AU-63 · the canvas reads left to right: each step a card of one width with its icon, its name and one line of summary, both cut with an ellipsis and whole on hover; the outputs on the right with their names; a canvas with only its trigger says nothing more", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    // Left to right, in the order of the arrows.
    const xs = await Promise.all(CHAIN_IDS.map(async (id) => (await middle(card(page, id))).x));
    expect([...xs].sort((a, z) => a - z)).toEqual(xs);
    for (const id of CHAIN_IDS) {
      const c = card(page, id);
      expect(await c.evaluate((el) => getComputedStyle(el).width)).toBe("220px");
      await expect(c.locator(".auto-card-icon svg")).toHaveCount(1);
    }
    // The summary: the parameters in sight that have a value, in their order, « · » between them.
    const summary = card(page, "s_01jbuscar").locator(".auto-card-summary");
    await expect(summary).toHaveText("Libros · Límite 10");
    await expect(summary).toHaveAttribute("title", "Libros · Límite 10");
    // The name in two lines at most (problem 499) and the summary in one; the whole text on hover (its title).
    const name = card(page, "s_01jbuscar").locator(".auto-card-name");
    await expect(name).toHaveAttribute("title", "Buscar filas en Libros");
    const cut = (el: Element) => {
      const s = getComputedStyle(el);
      return [s.whiteSpace, s.textOverflow, s.webkitLineClamp, s.overflow];
    };
    expect(await name.evaluate(cut)).toEqual(["normal", "clip", "2", "hidden"]);
    expect(await summary.evaluate(cut)).toEqual(["nowrap", "ellipsis", "none", "hidden"]);
    // A step not given a value says only its name.
    await expect(card(page, "s_01jfiltrar").locator(".auto-card-summary")).toHaveCount(0);
    // The only output says no name; a «Si» says «sí» and «no», on its right.
    await expect(card(page, "s_01jbuscar").locator(".auto-out-label")).toHaveCount(0);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Separar por estado", 4);
    const si = card(page, "s_01jsi");
    await expect(si.locator(".auto-out-label")).toHaveText(["sí", "no"]);
    const centre = (await middle(si)).x;
    for (const out of await si.locator(".auto-out").all())
      expect((await middle(out)).x).toBeGreaterThan(centre);
    await page.screenshot({ path: `${SHOTS}/automation-canvas.png` });
    // A canvas with only its trigger: its card, the «+» of its output and nothing else.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Revisar gastos", 1);
    await expect(page.locator(".auto-card-summary, .auto-out-label, .auto-start")).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
    await expect(
      card(page, "s_inicio").getByRole("button", { name: "Añadir un paso" }),
    ).toBeVisible();
  });
  test("AU-63 · the whole name and summary are in the step's view, and a step that lacks something required has a mark on its card once that parameter is marked (AU-83)", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    // On the card both are cut; in the view, whole.
    const long = VIEWED.steps[2]?.name as string;
    await expect(card(page, "s_01jfiltrar").locator(".auto-card-name")).toHaveAttribute(
      "title",
      long,
    );
    await openStep(page, "s_01jfiltrar");
    await expect(nameIn(page)).toHaveValue(long);
    expect(await nameIn(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await press(page, "Escape");
    const summary = card(page, "s_01jbuscar").locator(".auto-card-summary");
    const said = (await summary.getAttribute("title")) as string;
    expect(await summary.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await openStep(page, "s_01jbuscar");
    const whole = view(page).locator(".auto-view-summary");
    await expect(whole).toHaveText(said);
    expect(await whole.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await press(page, "Escape");
    // The mark: none on opening; once «Colección» is left empty, on the card too, saying what is missing.
    const nueva = card(page, "s_01jnueva");
    await expect(nueva.locator(".auto-card-mark")).toHaveCount(0);
    await openStep(page, "s_01jnueva");
    await param(page, "collection").getByRole("combobox").focus();
    await press(page, "Tab");
    await press(page, "Escape");
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
    await expect(nueva.locator(".auto-card-mark")).toHaveAttribute("title", "Falta: Colección");
  });
  test("AU-64 · bottom left: zoom in, zoom out, fit and «Ordenar»; bottom centre: «Probar»; top right: «+»; at the bottom «Registro», folded, with one line: «Sin probar», then the last test", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    const flow = await page.locator(".auto-flow").boundingBox();
    if (!flow) throw new Error("no canvas");
    const zoom = await page.locator(".auto-zoom").boundingBox();
    const go = await testGo(page).boundingBox();
    const add = await page.locator(".auto-add-top").boundingBox();
    const zooms = page.locator(".auto-zoom").getByRole("button");
    await expect(zooms).toHaveCount(4);
    for (const [i, name] of ["Acercar", "Alejar", "Encajar", "Ordenar"].entries())
      await expect(zooms.nth(i)).toHaveAccessibleName(name);
    // Bottom left, bottom centre, top right.
    expect((zoom?.x ?? 0) - flow.x).toBeLessThan(40);
    expect(flow.y + flow.height - ((zoom?.y ?? 0) + (zoom?.height ?? 0))).toBeLessThan(40);
    const goMiddle = (go?.x ?? 0) + (go?.width ?? 0) / 2;
    expect(Math.abs(goMiddle - (flow.x + flow.width / 2))).toBeLessThan(160);
    expect(flow.y + flow.height - ((go?.y ?? 0) + (go?.height ?? 0))).toBeLessThan(40);
    expect(flow.x + flow.width - ((add?.x ?? 0) + (add?.width ?? 0))).toBeLessThan(40);
    expect((add?.y ?? 0) - flow.y).toBeLessThan(40);
    // «Registro»: one line, «Sin probar».
    await expect(testBar(page).locator(".auto-log-name")).toHaveText("Registro");
    await expect(logLine(page)).toHaveText("Sin probar");
    expect(await logLine(page).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("nowrap");
    // Then the last test: how it ended; when, how many steps, how long and that it wrote nothing, on hover.
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(logLine(page)).toHaveText("Completada");
    await expect(logLine(page)).toHaveAttribute(
      "title",
      "Última prueba hace un momento · completada · 7 pasos · 0,4 s · no escribió nada · habría escrito 129 filas",
    );
    // Opened again: the line of the tests the server keeps.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, TESTED.name, 7);
    await expect(logLine(page)).toHaveText("Completada");
    await expect(logLine(page)).toHaveAttribute(
      "title",
      "Última prueba hace un momento · completada · 7 pasos · 0,4 s · no escribió nada · habría escrito 129 filas",
    );
  });
  test("AU-64 · «Probar» with several triggers opens a menu to choose one, asks a trigger's fields in a small box with the last ones filled in, says «Probando…» and cannot be pressed meanwhile; with problems it tests nothing, marks each step and «Registro» says how many and leads to the first", async ({
    page,
  }) => {
    // Two triggers: the second asks nothing.
    const two = testOf(ALL_DONE, { tested: { s_inicio: { minimo: 250 } } });
    two.steps = [...two.steps, step("s_01jotro", "Disparado por el usuario 2", "manual")];
    two.arrows = [...two.arrows, arrow("s_01jotro", "s_01jbuscar")];
    two.places = [...two.places, { step: "s_01jotro", x: 0, y: 200 }];
    const invalid = {
      ...CHAIN,
      test: {
        steps: {},
        state: "invalid" as const,
        problems: [
          { code: "param.required", severity: "error", step: "s_01jfiltrar", param: "where" },
          {
            code: "output.unconnected",
            severity: "error",
            step: "s_01jordenar",
            detail: { output: "main" },
          },
        ],
      },
    };
    await openApp(page, "/?still", {
      automations: [two, invalid],
      agent: BEFORE(),
      slow: { path: `api/agent/automations/${TESTED.id}/test`, ms: 900 },
    });
    await openCanvas(page, TESTED.name, 8);
    // A menu to choose which trigger.
    await testGo(page).click();
    const menu = testBar(page).getByRole("menu", { name: "Probar desde" });
    await expect(menu.locator(".menu-item")).toHaveText([
      "Disparado por el usuario",
      "Disparado por el usuario 2",
    ]);
    // The one with fields: a small box with those of the last test.
    await menu.getByText("Disparado por el usuario", { exact: true }).click();
    const box = testBar(page).getByRole("dialog");
    const minimo = box.getByRole("spinbutton", { name: "Mínimo" });
    await expect(minimo).toHaveValue("250");
    await minimo.fill("320");
    await box.getByRole("button", { name: "Probar" }).click();
    // «Probando…», and it cannot be pressed meanwhile.
    await expect(testGo(page)).toHaveText("Probando…");
    await expect(testGo(page)).toBeDisabled();
    await expect(testGo(page)).toHaveText("Probar");
    await expect(testGo(page)).toBeEnabled();
    expect((await testsAsked(page)).at(-1)).toEqual({
      trigger: "s_inicio",
      fields: { minimo: 320 },
    });
    await expect(stateOf(page, "s_01jsi")).toHaveText("Completado");
    // The one with none starts without asking.
    await testGo(page).click();
    await menu.getByText("Disparado por el usuario 2", { exact: true }).click();
    await expect(testGo(page)).toHaveText("Probando…");
    await expect(testBar(page).getByRole("dialog")).toHaveCount(0);
    await expect(testGo(page)).toHaveText("Probar");
    expect((await testsAsked(page)).at(-1)).toEqual({ trigger: "s_01jotro", fields: {} });
    // With problems: nothing tested, each step with one marked, «Registro» says how many and leads to the first.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, CHAIN.name, 4);
    await testGo(page).click();
    await expect(logLine(page)).toHaveText("2 problemas");
    await expect(card(page, "s_01jfiltrar")).toHaveClass(/\bproblem\b/);
    await expect(card(page, "s_01jordenar")).toHaveClass(/\bproblem\b/);
    await expect(card(page, "s_01jbuscar")).not.toHaveClass(/\bproblem\b/);
    await expect(card(page, "s_01jordenar").locator(".auto-card-mark")).toHaveAttribute(
      "title",
      /La salida «main» no va a ningún sitio/,
    );
    await expect(page.locator(".auto-card-state")).toHaveCount(0);
    await expect(page.locator(".auto-arrow-count")).toHaveCount(0);
    expect(await rowsAsked(page)).toEqual([]);
    await logLine(page).click();
    await expect(page.locator(".auto-card.selected")).toHaveAttribute("data-step", "s_01jfiltrar");
  });
  test("AU-64 · the boxes of the canvas open beside their button and whole inside the window: «Probar»'s fields and the «⋯» of a step's bar", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    const beside = async (button: ReturnType<Page["locator"]>) => {
      const box = page.locator(".pop-box");
      await expect(box).toBeVisible();
      await expect(box).toBeInViewport({ ratio: 1 });
      const [b, x] = [await button.boundingBox(), await box.boundingBox()];
      if (!b || !x) throw new Error("not on the screen");
      // Over it or under it, a few pixels away, and one of their sides in line.
      expect(
        Math.min(Math.abs(b.y - (x.y + x.height)), Math.abs(x.y - (b.y + b.height))),
      ).toBeLessThan(9);
      expect(x.x).toBeLessThan(b.x + b.width);
      expect(x.x + x.width).toBeGreaterThan(b.x);
    };
    await testGo(page).click();
    await beside(testGo(page));
    // What it asks is the first thing Tab finds, and Esc gives the button the focus back.
    await press(page, "Tab");
    await expect(testBar(page).getByRole("spinbutton", { name: "Mínimo" })).toBeFocused();
    await press(page, "Escape");
    await expect(page.locator(".pop-box")).toHaveCount(0);
    await expect(testGo(page)).toBeFocused();
    await card(page, "s_01jsi").click();
    const more = bar(page).locator("[aria-haspopup]");
    await more.click();
    await beside(more);
  });
  test("AU-65 · a step is added from the «+» of the top, the «+» of an output with no arrow (or dragging from it), the «+» of a selected arrow and a right click on the canvas: the four open the same panel, and the step chosen ends connected and selected", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    const selected = page.locator(".auto-card.selected");
    // The «+» of the top: connected to nothing.
    await page.locator(".auto-add-top").click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).locator("h3").first()).toHaveText("Leer o escribir en una colección");
    await choose(page, "Filtrar");
    await expect(panel(page)).toHaveCount(0);
    await expect(cards(page)).toHaveCount(5);
    await expect(selected).toHaveCount(1);
    await expect(selected.locator(".auto-card-name")).toHaveText("Filtrar 2");
    await expect.poll(() => arrowsSeen(page)).toHaveLength(3);
    // The «+» of an output with no arrow: the new step hangs from it.
    await card(page, "s_01jordenar").getByRole("button", { name: "Añadir un paso" }).click();
    await expect(panel(page)).toBeVisible();
    await choose(page, "Ordenar filas");
    await expect(selected.locator(".auto-card-name")).toHaveText("Ordenar filas");
    const second = (await selected.getAttribute("data-step")) as string;
    await expect.poll(() => arrowsSeen(page)).toContain(`s_01jordenar>${second}`);
    // Dragging from that output and letting go on the canvas: the same panel, and the step hangs from it.
    const out = node(page, second).locator(".react-flow__handle.source");
    const from = await middle(out);
    await drag(page, from, { x: from.x + 160, y: from.y + 140 });
    await expect(panel(page)).toBeVisible();
    await choose(page, "Limitar");
    await expect(selected.locator(".auto-card-name")).toHaveText("Limitar");
    const third = (await selected.getAttribute("data-step")) as string;
    await expect.poll(() => arrowsSeen(page)).toContain(`${second}>${third}`);
    // The «+» of a selected arrow: the new step goes between its two ends.
    // (The step added was brought into sight: fitted again first, as the owner would.)
    await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).click();
    await settled(page);
    await page.mouse.click(...xy(await arrowMiddle(page, "s_01jbuscar", "s_01jfiltrar")));
    const arrowBar = page.locator(".auto-arrow-bar");
    await expect(arrowBar).toBeVisible();
    await arrowBar.getByRole("button", { name: "Añadir un paso" }).click();
    await expect(panel(page)).toBeVisible();
    await choose(page, "Quitar duplicados");
    const between = (await selected.getAttribute("data-step")) as string;
    await expect.poll(() => arrowsSeen(page)).toContain(`s_01jbuscar>${between}`);
    const seen = await arrowsSeen(page);
    expect(seen).toContain(`${between}>s_01jfiltrar`);
    expect(seen).not.toContain("s_01jbuscar>s_01jfiltrar");
    // A right click on the canvas: connected to nothing, its box where the click was.
    const flow = await page.locator(".auto-flow").boundingBox();
    if (!flow) throw new Error("no canvas");
    const click = { x: flow.x + 120, y: flow.y + flow.height - 90 };
    await page.mouse.click(click.x, click.y, { button: "right" });
    await expect(panel(page)).toBeVisible();
    await choose(page, "Agrupar");
    const placed = await selected.boundingBox();
    expect(Math.abs((placed?.x ?? 0) - click.x)).toBeLessThan(4);
    expect(Math.abs((placed?.y ?? 0) - click.y)).toBeLessThan(4);
    const lone = (await selected.getAttribute("data-step")) as string;
    expect((await arrowsSeen(page)).some((a) => a.includes(lone))).toBe(false);
    // Each of them one change, saved as the draft.
    await expect(saved(page)).toHaveText("Guardado");
    expect((await lastDraft(page, CHAIN.id))?.steps).toHaveLength(9);
  });
  test("AU-65 · the step chosen ends open: its view opens as it is added, and Esc leaves it selected on the canvas", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    const selected = page.locator(".auto-card.selected");
    await page.locator(".auto-add-top").click();
    await pick(page, "Filtrar");
    await expect(view(page)).toBeVisible();
    await expect(nameIn(page)).toHaveValue("Filtrar 2");
    const made = (await selected.getAttribute("data-step")) as string;
    await expect(view(page)).toHaveAttribute("data-step", made);
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
    await expect(selected).toHaveAttribute("data-step", made);
    // From the «+» of an output: the same.
    await card(page, "s_01jordenar").getByRole("button", { name: "Añadir un paso" }).click();
    await pick(page, "Limitar");
    await expect(nameIn(page)).toHaveValue("Limitar");
    await expect(view(page)).toHaveAttribute(
      "data-step",
      (await selected.getAttribute("data-step")) as string,
    );
  });
  test("AU-66 · a selected step shows a short bar, Probar paso · Apagar · Eliminar · ⋯ (Cambiar nombre · Duplicar · Copiar); a selected arrow, «+» and delete; the right click on a step has seven things; nothing appears on hover; an off step says «Encender»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    // Nothing on hover.
    await card(page, "s_01jfiltrar").hover();
    await page.waitForTimeout(300);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator(".auto-arrow-bar")).toHaveCount(0);
    // Selected: the bar.
    await card(page, "s_01jfiltrar").click();
    await expect(bar(page).getByRole("button")).toHaveText([
      "Probar paso",
      "Apagar",
      "Eliminar",
      "",
    ]);
    await expect(bar(page).getByRole("button", { name: "Probar paso" })).toBeDisabled();
    await bar(page).getByRole("button", { name: "Más" }).click();
    await expect(page.locator(".pop-box .menu-item")).toHaveText([
      "Cambiar nombre",
      "Duplicar",
      "Copiar",
    ]);
    await page.screenshot({ path: `${SHOTS}/automation-step-bar.png` });
    await press(page, "Escape");
    // Off: dimmed, and the bar says «Encender».
    await bar(page).getByRole("button", { name: "Apagar" }).click();
    await expect(card(page, "s_01jfiltrar")).toHaveClass(/\boff\b/);
    await expect(bar(page).getByRole("button", { name: "Encender" })).toBeVisible();
    await expect(saved(page)).toHaveText("Guardado");
    const off = (await lastDraft(page, CHAIN.id))?.steps.find((s) => s.id === "s_01jfiltrar");
    expect((off as { settings?: { off?: boolean } } | undefined)?.settings?.off).toBe(true);
    // Two selected: no bar.
    await card(page, "s_01jordenar").click({ modifiers: ["Shift"] });
    await expect(page.locator(".auto-card.selected")).toHaveCount(2);
    await expect(bar(page)).toHaveCount(0);
    // The right click on a step: seven things, «Encender» on an off step.
    await card(page, "s_01jfiltrar").click({ button: "right" });
    await expect(page.locator(".pop-box .menu-item")).toHaveText([
      "Abrir",
      "Probar paso",
      "Encender",
      "Cambiar nombre",
      "Duplicar",
      "Copiar",
      "Eliminar",
    ]);
    await press(page, "Escape");
    await expect(page.locator(".pop-box")).toHaveCount(0);
    // A selected arrow: «+» and the cross.
    await page.mouse.click(...xy(await arrowMiddle(page, "s_inicio", "s_01jbuscar")));
    const arrowBar = page.locator(".auto-arrow-bar");
    await expect(arrowBar.getByRole("button")).toHaveCount(2);
    await expect(arrowBar.getByRole("button", { name: "Añadir un paso" })).toBeVisible();
    await arrowBar.getByRole("button", { name: "Quitar la flecha" }).click();
    await expect.poll(() => arrowsSeen(page)).not.toContain("s_inicio>s_01jbuscar");
  });
  test("AU-66 · «Abrir» of a step's right click opens its view, the step selected", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await card(page, "s_01jfiltrar").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Abrir" }).click();
    await expect(view(page)).toHaveAttribute("data-step", "s_01jfiltrar");
    await expect(nameIn(page)).toHaveValue("Filtrar");
    await expect(page.locator(".auto-card.selected")).toHaveAttribute("data-step", "s_01jfiltrar");
    await press(page, "Escape");
    await expect(view(page)).toHaveCount(0);
  });
  test("AU-66 · deleting a step between two others joins them with one arrow; deleting one with two outputs in use takes its arrows", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await card(page, "s_01jbuscar").click();
    await bar(page).getByRole("button", { name: "Eliminar" }).click();
    await expect(cards(page)).toHaveCount(3);
    await expect
      .poll(() => arrowsSeen(page))
      .toEqual(["s_01jfiltrar>s_01jordenar", "s_inicio>s_01jfiltrar"]);
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Separar por estado", 4);
    await card(page, "s_01jsi").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Eliminar" }).click();
    await expect(cards(page)).toHaveCount(3);
    await expect.poll(() => arrowsSeen(page)).toEqual([]);
  });
  test("AU-68 · Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes a step added, removed, connected, moved and renamed; Ctrl+C, X and V copy, cut and paste the selected steps with the arrows between them; Supr deletes, Esc closes; what was undone is saved; a key typed in a field is the field's; after a reload there is nothing to undo", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    const chain = CHAIN.arrows.map((a) => `${a.from.step}>${a.to.step}`).sort();
    // Removed with Supr, joined; undone and redone both ways.
    await card(page, "s_01jfiltrar").click();
    await press(page, "Delete");
    await expect(cards(page)).toHaveCount(3);
    await press(page, "Control+z");
    await expect(cards(page)).toHaveCount(4);
    await expect.poll(() => arrowsSeen(page)).toEqual(chain);
    await press(page, "Control+Shift+z");
    await expect(cards(page)).toHaveCount(3);
    await press(page, "Control+z");
    await press(page, "Control+y");
    await expect(cards(page)).toHaveCount(3);
    await press(page, "Control+z");
    await expect(cards(page)).toHaveCount(4);
    // Added.
    await page.locator(".auto-add-top").click();
    await choose(page, "Filtrar");
    await expect(cards(page)).toHaveCount(5);
    await page.locator(".auto-flow .react-flow__pane").click({ position: { x: 20, y: 20 } });
    await press(page, "Control+z");
    await expect(cards(page)).toHaveCount(4);
    // Moved (the step added was brought into sight: fitted again first, as the owner would).
    await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).click();
    await settled(page);
    const was = await at(page, "s_01jbuscar");
    const c = await middle(card(page, "s_01jbuscar"));
    await drag(page, c, { x: c.x + 40, y: c.y + 120 });
    await expect.poll(() => at(page, "s_01jbuscar")).not.toEqual(was);
    await press(page, "Control+z");
    await expect.poll(() => at(page, "s_01jbuscar")).toEqual(was);
    // Renamed.
    await card(page, "s_01jordenar").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
    const box = page.getByRole("textbox", { name: "Cambiar nombre" });
    await box.fill("Ordenar por título");
    await box.press("Enter");
    await expect(card(page, "s_01jordenar").locator(".auto-card-name")).toHaveText(
      "Ordenar por título",
    );
    await press(page, "Control+z");
    await expect(card(page, "s_01jordenar").locator(".auto-card-name")).toHaveText("Ordenar");
    // Disconnected and connected again by dragging from an output to an input.
    await page.mouse.click(...xy(await arrowMiddle(page, "s_01jfiltrar", "s_01jordenar")));
    await page.locator(".auto-arrow-bar").getByRole("button", { name: "Quitar la flecha" }).click();
    await expect.poll(() => arrowsSeen(page)).toHaveLength(2);
    await drag(
      page,
      await middle(node(page, "s_01jfiltrar").locator(".react-flow__handle.source")),
      await middle(node(page, "s_01jordenar").locator(".react-flow__handle.target")),
    );
    await expect.poll(() => arrowsSeen(page)).toEqual(chain);
    await press(page, "Control+z");
    await expect.poll(() => arrowsSeen(page)).toHaveLength(2);
    await press(page, "Control+z");
    await expect.poll(() => arrowsSeen(page)).toEqual(chain);
    // What was undone is saved: the draft as it was opened.
    await expect(saved(page)).toHaveText("Guardado");
    const back = await lastDraft(page, CHAIN.id);
    expect(back?.steps).toEqual(CHAIN.steps);
    expect(back?.arrows).toEqual(CHAIN.arrows);
    // Copied and pasted, with the arrow between them, under the pointer; names that are taken get a number.
    await card(page, "s_01jbuscar").click();
    await card(page, "s_01jfiltrar").click({ modifiers: ["Shift"] });
    await press(page, "Control+c");
    const flow = await page.locator(".auto-flow").boundingBox();
    if (!flow) throw new Error("no canvas");
    await page.mouse.move(flow.x + flow.width / 2, flow.y + flow.height - 120);
    await press(page, "Control+v");
    await expect(cards(page)).toHaveCount(6);
    await expect
      .poll(() => cardNames(page))
      .toEqual(expect.arrayContaining(["Buscar filas en Libros 2", "Filtrar 2"]));
    const pasted = await page
      .locator(".auto-card.selected")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-step") as string));
    expect(pasted).toHaveLength(2);
    await expect.poll(() => arrowsSeen(page)).toContain(`${pasted[0]}>${pasted[1]}`);
    // Cut: gone, and pasted again.
    await press(page, "Control+x");
    await expect(cards(page)).toHaveCount(4);
    await press(page, "Control+v");
    await expect(cards(page)).toHaveCount(6);
    // Esc closes: the menu, the panel, then what is selected.
    await page.locator(".auto-add-top").click();
    await expect(panel(page)).toBeVisible();
    await press(page, "Escape");
    await expect(panel(page)).toHaveCount(0);
    await press(page, "Escape");
    await expect(page.locator(".auto-card.selected")).toHaveCount(0);
    // A key typed in a field is the field's.
    await nameBox(page).click();
    await press(page, "Control+z");
    await expect(cards(page)).toHaveCount(6);
    // After a reload there is nothing to undo.
    await expect(saved(page)).toHaveText("Guardado");
    await page.reload();
    await openCanvas(page, "Libros por leer", 4);
    const before = (await asked(page)).length;
    await page.locator(".auto-flow .react-flow__pane").click({ position: { x: 20, y: 20 } });
    await press(page, "Control+z");
    await page.waitForTimeout(1500);
    await expect(cards(page)).toHaveCount(4);
    expect((await asked(page)).slice(before)).toEqual([]);
  });
  for (const [language, arrowName] of [
    ["es", "Flecha de «Disparado por el usuario» a «Buscar filas en Libros»"],
    ["en", "Arrow from «Disparado por el usuario» to «Buscar filas en Libros»"],
  ] as const)
    test(`AU-68 · with the keyboard: Tab reaches each step and shows which one it is on, Intro and Space open it, closed the focus is back on it, and the arrows are announced by their steps' names, never by their ids (${language})`, async ({
      page,
    }) => {
      await openApp(page, "/?still", { automations: [CHAIN], agent: BEFORE(), language });
      await page
        .locator(".sidebar")
        .getByRole("button", {
          name: language === "es" ? "Automatizaciones" : "Automations",
          exact: true,
        })
        .click();
      await page.locator(".db-table tbody tr").getByText(CHAIN.name, { exact: true }).click();
      await expect(cards(page)).toHaveCount(4);
      const search = node(page, "s_01jbuscar");
      await expect(search).toHaveAccessibleName("Buscar filas en Libros");
      await expect(search).toHaveAccessibleDescription(
        language === "es" ? "Intro: abrir" : "Enter: open",
      );
      const names = await page
        .locator(".react-flow__edge")
        .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
      expect(names).toHaveLength(3);
      expect(names[0]).toBe(arrowName);
      expect(names.join(" ")).not.toMatch(/s_/);
      // From the last thing of the header, Tab by Tab until the step.
      await head(page).getByRole("button").last().focus();
      const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-id"));
      for (let i = 0; i < 12 && (await focused()) !== "s_01jbuscar"; i++) await press(page, "Tab");
      await expect(search).toBeFocused();
      const outline = (id: string) =>
        card(page, id).evaluate((el) => getComputedStyle(el).outlineStyle);
      expect(await outline("s_01jbuscar")).toBe("solid");
      expect(await outline("s_01jfiltrar")).toBe("none");
      for (const key of ["Enter", "Space"]) {
        await press(page, key);
        await expect(view(page)).toHaveAttribute("data-step", "s_01jbuscar");
        await press(page, "Escape");
        await expect(view(page)).toHaveCount(0);
        await expect(search).toBeFocused();
      }
      // An arrow with the focus is selected with Intro; its trash is then Supr's, as with the mouse.
      await page.locator(".react-flow__edge").first().focus();
      await press(page, "Enter");
      await expect(page.locator(".auto-arrow.selected")).toHaveCount(1);
      await expect(view(page)).toHaveCount(0);
    });
  test("AU-68 · steps copied in one automation are pasted in another, with new ids and the arrows between them", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await card(page, "s_01jbuscar").click();
    await card(page, "s_01jfiltrar").click({ modifiers: ["Shift"] });
    await press(page, "Control+c");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Revisar gastos", 1);
    await page.locator(".auto-flow .react-flow__pane").click({ position: { x: 40, y: 40 } });
    await press(page, "Control+v");
    await expect(cards(page)).toHaveCount(3);
    const pasted = await page
      .locator(".auto-card.selected")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-step") as string));
    expect(pasted).toHaveLength(2);
    expect(pasted).not.toContain("s_01jbuscar");
    expect(pasted).not.toContain("s_01jfiltrar");
    await expect.poll(() => arrowsSeen(page)).toEqual([`${pasted[0]}>${pasted[1]}`]);
    await expect
      .poll(() => cardNames(page))
      .toEqual(expect.arrayContaining(["Buscar filas en Libros", "Filtrar"]));
  });
  test("AU-68 · Ctrl+Z undoes a parameter or a setting changed in the step's view, a run of keys at once, and Ctrl+Y redoes it; Intro opens the selected step", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [VIEWED], agent: BEFORE() });
    await openCanvas(page, VIEWED.name, 5);
    const limitar = card(page, "s_01jlimitar");
    // Intro opens the selected step.
    await limitar.click();
    await press(page, "Enter");
    await expect(view(page)).toHaveAttribute("data-step", "s_01jlimitar");
    // A number typed at a person's pace is one change.
    const count = param(page, "count").getByRole("spinbutton");
    await count.click();
    await press(page, "Control+a");
    await count.pressSequentially("25", { delay: 120 });
    await expect(limitar.locator(".auto-card-summary")).toHaveText("Cuántas 25");
    await press(page, "Control+z");
    await expect(count).toHaveValue("5");
    await expect(limitar.locator(".auto-card-summary")).toHaveText("Cuántas 5");
    await press(page, "Control+y");
    await expect(count).toHaveValue("25");
    // A setting: «Apagado» taken off, then put back with Ctrl+Z.
    await view(page)
      .getByRole("tab", { name: /^Ajustes/ })
      .click();
    await view(page).getByRole("checkbox", { name: "Apagado" }).uncheck();
    await expect(limitar).not.toHaveClass(/\boff\b/);
    await press(page, "Control+z");
    await expect(limitar).toHaveClass(/\boff\b/);
    await expect(view(page).getByRole("checkbox", { name: "Apagado" })).toBeChecked();
    await press(page, "Control+Shift+z");
    await expect(limitar).not.toHaveClass(/\boff\b/);
    await press(page, "Control+z");
    // What was undone is saved: the count is 25 and the step is off.
    await expect(saved(page)).toHaveText("Guardado");
    const kept = (await lastDraft(page, VIEWED.id))?.steps.find((s) => s.id === "s_01jlimitar") as
      | { params: Record<string, unknown>; settings?: { off?: boolean } }
      | undefined;
    expect(kept?.params.count).toBe(25);
    expect(kept?.settings?.off).toBe(true);
  });
  test("AU-05 · a box stays where it is dropped, opened again too, and moving it does not say «Guardando…» nor send the draft; a new step goes to the right of the one it hangs from and no other box moves; «Ordenar» moves them all and Ctrl+Z puts them back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    const rows = await openCanvas(page, "Libros por leer", 4);
    await expect(saved(page)).toHaveText("Guardado");
    const c = await middle(card(page, "s_01jfiltrar"));
    await drag(page, c, { x: c.x + 30, y: c.y + 150 });
    await expect.poll(async () => (await at(page, "s_01jfiltrar")).y).toBeGreaterThan(100);
    const dropped = await at(page, "s_01jfiltrar");
    // Never «Guardando…»: the draft did not change. One request when it is dropped, with that box alone.
    await expect(saved(page)).toHaveText("Guardado");
    await expect
      .poll(() => layouts(page, CHAIN.id))
      .toEqual([[{ step: "s_01jfiltrar", ...dropped }]]);
    await page.waitForTimeout(1500);
    expect(await sent(page, `PUT api/agent/automations/${CHAIN.id}/draft `)).toEqual([]);
    expect(await layouts(page, CHAIN.id)).toHaveLength(1);
    // Opened again: where it was dropped.
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await rows.getByText("Libros por leer", { exact: true }).click();
    await expect(cards(page)).toHaveCount(4);
    await expect.poll(() => at(page, "s_01jfiltrar")).toEqual(dropped);
    // A new step: to the right of the one it hangs from, at its height; no other box moves.
    const before = await placesOf(page, CHAIN_IDS);
    await card(page, "s_01jordenar").getByRole("button", { name: "Añadir un paso" }).click();
    await choose(page, "Limitar");
    const made = (await page.locator(".auto-card.selected").getAttribute("data-step")) as string;
    await expect
      .poll(() => at(page, made))
      .toEqual({
        x: before.s_01jordenar.x + 300,
        y: before.s_01jordenar.y,
      });
    await expect.poll(() => placesOf(page, CHAIN_IDS)).toEqual(before);
    // Its box is kept like one dropped, once the server has the step.
    await expect
      .poll(async () => (await layouts(page, CHAIN.id)).at(-1))
      .toEqual([{ step: made, x: before.s_01jordenar.x + 300, y: before.s_01jordenar.y }]);
    // «Ordenar» places them all again; Ctrl+Z puts them back.
    const all = [...CHAIN_IDS, made];
    const untidy = await placesOf(page, all);
    await page.locator(".auto-zoom").getByRole("button", { name: "Ordenar" }).click();
    await expect.poll(() => at(page, "s_01jfiltrar")).not.toEqual(dropped);
    const tidy = await placesOf(page, all);
    expect(new Set(Object.values(tidy).map((p) => p.y)).size).toBe(1);
    await press(page, "Control+z");
    await expect.poll(() => placesOf(page, all)).toEqual(untidy);
    await expect(saved(page)).toHaveText("Guardado");
  });
  test("AU-05 · moving a box ages no test (AU-92): its counts and its SALIDA stay as they were, and the draft is not sent", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { kept: FIVE_MIN })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    await expect(countOn(page, "s_01jbuscar", "s_01jsi")).toHaveText("128 filas");
    const c = await middle(card(page, "s_01jsi"));
    await drag(page, c, { x: c.x + 20, y: c.y + 160 });
    await expect.poll(async () => (await layouts(page, TESTED.id)).length).toBe(1);
    await page.waitForTimeout(1500);
    expect(await sent(page, `PUT api/agent/automations/${TESTED.id}/draft `)).toEqual([]);
    await expect(page.locator(".auto-card-state.stale")).toHaveCount(0);
    await expect(page.locator(".auto-arrow-count.dim")).toHaveCount(0);
    await openStep(page, "s_01jsi");
    await expect(salida(page).locator(".auto-out-stale")).toHaveCount(0);
  });
  test("AU-05 · a box the server refuses (4xx) stays where it was dropped and is owed no more: it is not sent again, nor with the next box; one that does not arrive says «Sin guardar · Reintentar» and is saved once the server is back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    await expect(saved(page)).toHaveText("Guardado");
    const refuse = (end: string | null) =>
      page.evaluate((e) => {
        (window as unknown as { __automationsRefuse?: string | null }).__automationsRefuse = e;
      }, end);
    // Refused: sent once, never again, and nothing says it is not saved (there is nothing to retry).
    await refuse("/layout");
    const c = await middle(card(page, "s_01jfiltrar"));
    await drag(page, c, { x: c.x + 30, y: c.y + 150 });
    await expect.poll(() => layouts(page, CHAIN.id)).toHaveLength(1);
    const dropped = await at(page, "s_01jfiltrar");
    expect((await layouts(page, CHAIN.id))[0]).toEqual([{ step: "s_01jfiltrar", ...dropped }]);
    await page.waitForTimeout(2500);
    expect(await layouts(page, CHAIN.id)).toHaveLength(1);
    await expect(saved(page)).toHaveText("Guardado");
    expect(await at(page, "s_01jfiltrar")).toEqual(dropped);
    // The next box dropped goes alone: the refused one is owed no more.
    await refuse(null);
    const o = await middle(card(page, "s_01jordenar"));
    await drag(page, o, { x: o.x + 20, y: o.y - 120 });
    await expect.poll(() => layouts(page, CHAIN.id)).toHaveLength(2);
    const ordenar = await at(page, "s_01jordenar");
    expect((await layouts(page, CHAIN.id))[1]).toEqual([{ step: "s_01jordenar", ...ordenar }]);
    await expect(saved(page)).toHaveText("Guardado");
    // The server down: the box does not arrive, «Sin guardar · Reintentar»; once it is back, saved.
    await serverDown(page, true);
    const b = await middle(card(page, "s_01jbuscar"));
    await drag(page, b, { x: b.x, y: b.y + 140 });
    await expect(saved(page)).toContainText("Sin guardar");
    await expect(saved(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
    const buscar = await at(page, "s_01jbuscar");
    await serverDown(page, false);
    await saved(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect((await layouts(page, CHAIN.id)).at(-1)).toEqual([{ step: "s_01jbuscar", ...buscar }]);
    // Never the draft: only boxes moved.
    expect(await sent(page, `PUT api/agent/automations/${CHAIN.id}/draft `)).toEqual([]);
  });
  // Over the real server, a box dropped is there after a reload, with the app closed and opened again and in the app
  // of another computer: e2e-boni-desktop/automations.spec.ts, «AU-62 AU-05 · …».
  test("AU-87 · adding a step puts that step and nothing else: no other step, arrow or option appears, and nothing changes on the canvas that the owner did not do", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: CANVAS, agent: BEFORE() });
    await openCanvas(page, "Libros por leer", 4);
    // Opened and left alone: nothing is sent, nothing moves. It reads the automation and its versions once (F14d).
    const opened = await placesOf(page, CHAIN_IDS);
    await page.waitForTimeout(1500);
    expect(await asked(page)).toEqual([`GET ${CHAIN.id}`, `GET ${CHAIN.id}/versions`]);
    await expect.poll(() => placesOf(page, CHAIN_IDS)).toEqual(opened);
    // One step added: that step, its one arrow, and nothing else.
    await card(page, "s_01jordenar").getByRole("button", { name: "Añadir un paso" }).click();
    await choose(page, "Filtrar");
    await expect(saved(page)).toHaveText("Guardado");
    const after = await lastDraft(page, CHAIN.id);
    expect(after?.steps.slice(0, 4)).toEqual(CHAIN.steps);
    expect(after?.steps).toHaveLength(5);
    const made = after?.steps[4];
    expect(made).toEqual({ id: made?.id, name: "Filtrar 2", type: "filter", params: {} });
    expect(after?.arrows).toEqual([...CHAIN.arrows, arrow("s_01jordenar", made?.id as string)]);
    await expect.poll(() => placesOf(page, CHAIN_IDS)).toEqual(opened);
    // A step of «Colección» carries its action and nothing more.
    await page.locator(".auto-add-top").click();
    await choose(page, "Buscar filas");
    await expect(saved(page)).toHaveText("Guardado");
    expect((await lastDraft(page, CHAIN.id))?.steps.at(-1)?.params).toEqual({ action: "find" });
  });
  test("AU-64 · a test longer than its request goes on saying «Probando…», through a cut connection too, and ends with its answer; one the server forgot is «Prueba caducada» and can be tried again", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE, { running: 3 })],
      agent: BEFORE(),
    });
    await openCanvas(page, TESTED.name, 7);
    const again = `GET api/agent/automations/${TESTED.id}/test?`;
    const askedAgain = async () =>
      (await recorded(page)).requests.filter((r) => r.startsWith(again)).length;
    const start = async () => {
      await testGo(page).click();
      await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    };
    // With no connection to ask by, it still says it is being tested; once back, the answer comes whole.
    await fault(page, { on: again });
    await start();
    await expect.poll(askedAgain).toBeGreaterThan(1);
    await expect(testGo(page)).toHaveText("Probando…");
    await expect(testGo(page)).toBeDisabled();
    await expect(page.locator(".toast")).toHaveCount(0);
    await fault(page, null);
    await expect(testGo(page)).toHaveText("Probar");
    for (const id of TESTED.steps.map((s) => s.id))
      await expect(stateOf(page, id)).toHaveText("Completado");
    // The server started again meanwhile: said, and «Probar» is there.
    await fault(page, { on: again, status: 404, error: "not-found" });
    await start();
    await expect(page.locator(".toast")).toContainText("Prueba caducada");
    await expect(testGo(page)).toBeEnabled();
    await fault(page, null);
    await start();
    await expect(testGo(page)).toHaveText("Probando…");
    await expect(testGo(page)).toHaveText("Probar");
  });
  test("AU-64 · what comes of a test, once he has another automation open, is neither painted nor said there", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [testOf(ALL_DONE)], agent: BEFORE() });
    await openCanvas(page, TESTED.name, 7);
    await fault(page, { on: `POST api/agent/automations/${TESTED.id}/test`, cutAfter: 3000 });
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(testGo(page)).toHaveText("Probando…");
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Duplicar" }).click();
    await expect(nameBox(page)).toHaveValue(`${TESTED.name} (copia)`);
    await expect(testGo(page)).toHaveText("Probar");
    // The request is cut now, as the shell does at its limit: the copy says nothing of it.
    await page.waitForTimeout(3500);
    await expect(page.locator(".toast")).toHaveCount(0);
    await expect(testGo(page)).toHaveText("Probar");
  });
  test("AU-67 · after a test each arrow says how many rows passed («128 filas»; «0 filas» dimmed), an output with no arrow its count too, and each step how it ended (bien, falló, saltado, parado); a step that failed says why on its card in two lines at most, whole in its SALIDA with «Ir al parámetro», and in «Registro»; the ones that hung from it are «parados» and its arrows say no count; «saltado» is a step no rows came to", async ({
    page,
  }) => {
    const fails = testOf(
      SI_FAILS,
      { state: "failed", failedAt: "s_01jsi" },
      { id: "a_01jx8y1v3x5z7b9d1f3h5k7m9p", name: "Revisar cortos" },
    );
    const none = testOf(
      NONE_PASS,
      {},
      { id: "a_01jx8z2w4y6a8c0e2g4j6m8p0r", name: "Revisar largos" },
    );
    await openApp(page, "/?still", {
      automations: [testOf(ALL_DONE), fails, none],
      agent: BEFORE(),
    });
    // All fine: the count on each arrow and on the output with none, and «Completado» on each card.
    await openCanvas(page, TESTED.name, 7);
    await expect(page.locator(".auto-arrow-count")).toHaveCount(0);
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(countOn(page, "s_inicio", "s_01jbuscar")).toHaveText("1 fila");
    await expect(countOn(page, "s_01jbuscar", "s_01jsi")).toHaveText("128 filas");
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).toHaveText("3 filas");
    await expect(countOn(page, "s_01jsi", "s_01jeliminar")).toHaveText("125 filas");
    await expect(page.locator(".auto-arrow-count.dim")).toHaveCount(0);
    await expect(card(page, "s_01jcrear").locator(".auto-out-count")).toHaveText("1 fila");
    for (const id of TESTED.steps.map((s) => s.id))
      await expect(stateOf(page, id)).toHaveText("Completado");
    // «Si» fails: why on its card, in two lines at most; what hung from it, «Parado».
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Revisar cortos", 7);
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(stateOf(page, "s_01jsi")).toHaveText("Falló");
    const why = card(page, "s_01jsi").locator(".auto-card-why");
    await expect(why).toHaveText("Un valor no es del tipo que hace falta");
    expect(await why.evaluate((el) => getComputedStyle(el).webkitLineClamp)).toBe("2");
    await expect(why).toHaveAttribute("title", "Un valor no es del tipo que hace falta");
    for (const id of ["s_01jmodificar", "s_01jeliminar", "s_01jcombinar", "s_01jcrear"])
      await expect(stateOf(page, id)).toHaveText("Parado");
    await expect(stateOf(page, "s_01jbuscar")).toHaveText("Completado");
    // No count on the arrows out of the step that failed, nor on those the test did not reach.
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).toHaveCount(0);
    await expect(countOn(page, "s_01jsi", "s_01jeliminar")).toHaveCount(0);
    await expect(countOn(page, "s_01jmodificar", "s_01jcombinar")).toHaveCount(0);
    // In «Registro»: in which step; a click selects it.
    await expect(logLine(page)).toHaveText("Falló en «Si»");
    await logLine(page).click();
    await expect(page.locator(".auto-card.selected")).toHaveAttribute("data-step", "s_01jsi");
    // Whole in its SALIDA, with the parameter and «Ir al parámetro», which opens that parameter.
    await press(page, "Enter");
    await expect(view(page)).toHaveAttribute("data-step", "s_01jsi");
    await view(page).getByRole("tab", { name: "Ajustes" }).click();
    const failed = salida(page).locator('[data-out="failed"]');
    await expect(failed).toContainText("Un valor no es del tipo que hace falta");
    await expect(failed).toContainText("Condiciones");
    await failed.getByRole("button", { name: "Ir al parámetro" }).click();
    await expect(view(page).getByRole("tab", { name: "Parámetros" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(param(page, "where").locator(":focus")).toHaveCount(1);
    // A step the test did not reach says where it stopped.
    await press(page, "Escape");
    await press(page, "Escape");
    await openStep(page, "s_01jmodificar");
    await expect(salida(page).locator('[data-out="stopped"]')).toHaveText(
      "Parado: la prueba paró en «Si»",
    );
    // No rows came to «Modificar filas»: «Saltado», and the arrow to it «0 filas», dimmed.
    await press(page, "Escape");
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, "Revisar largos", 7);
    await testGo(page).click();
    await testBar(page).getByRole("dialog").getByRole("button", { name: "Probar" }).click();
    await expect(stateOf(page, "s_01jmodificar")).toHaveText("Saltado");
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).toHaveText("0 filas");
    await expect(countOn(page, "s_01jsi", "s_01jmodificar")).toHaveClass(/\bdim\b/);
    await expect(page.locator(`[data-testid^="rf__edge-s_01jsi:yes>"] .auto-arrow`)).toHaveClass(
      /\bdim\b/,
    );
    await expect(countOn(page, "s_01jsi", "s_01jeliminar")).not.toHaveClass(/\bdim\b/);
    await openStep(page, "s_01jmodificar");
    await expect(salida(page).locator('[data-out="skipped"]')).toHaveText(
      "Saltado: sin filas de entrada",
    );
  });
});
