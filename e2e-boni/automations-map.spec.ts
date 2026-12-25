import { expect, type Page, test } from "@playwright/test";
import {
  FLOW_CATALOG,
  FLOW_DETAIL,
  FLOWS,
  MAP,
  MODELS,
  ORIGIN_MAIL,
  ORIGIN_USER,
  RUN_BOOK,
  TEXT_REPLY,
} from "./agent-scenarios.ts";
import { autoNode, mapWith, TESTED, withRuns } from "./automation-data.ts";
import { fault, openApp, recorded as saw } from "./fixtures.ts";

/**
 * The automations and their runs over Boni's map, and pointing at the steps of a run or of a version of before (task
 * 300; docs/sistema.md §4.4 and §4.7), over the mocked server of fixtures.ts: «Revisar pendientes», published twice,
 * with its five runs (automation-data.ts). What the server computes is flowMap.test.ts's and screenAutomation.test.ts's.
 */

const RUNS = withRuns(Date.now());
/** The run that wrote and asked, with what it asked accepted since. */
const ACCEPTED = {
  ...RUNS,
  runs: RUNS.runs.map((r) =>
    r.id === "r_01jbien" ? { ...r, proposal: { id: "p_01jrun", status: "accepted" } } : r,
  ),
};
const NODE = autoNode(TESTED.id, TESTED.name, { runs: 4 });
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/flows": [FLOWS],
  "GET api/agent/flows/:id": [FLOW_DETAIL],
  "GET api/agent/flows/catalog": [FLOW_CATALOG],
  "GET api/agent/map": [mapWith([NODE])],
};
const WORDS = {
  es: {
    list: "Automatizaciones",
    runs: "Ejecuciones",
    show: "Ver en el mapa",
    table: "Tabla",
  },
  en: { list: "Automations", runs: "Runs", show: "Show on the map", table: "Table" },
};
const stage = (page: Page) => page.locator(".mp-stage");
const mapStep = (page: Page, name: string) => stage(page).locator(".mp-step", { hasText: name });
const way = (page: Page) => page.locator(".mp-way");
const panel = (page: Page) => page.locator(".mp-panel");
const toast = (page: Page) => page.locator(".toast");
const wide = (page: Page) => page.setViewportSize({ width: 1440, height: 900 });

async function openList(page: Page, language: "es" | "en" = "es") {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: WORDS[language].list, exact: true })
    .click();
}
/** «Revisar pendientes» in its tab «Ejecuciones», on its `n`th run. */
async function openRun(page: Page, n: number, language: "es" | "en" = "es") {
  await openList(page, language);
  // The page opens in the view it was left in, the map after the first time.
  await page.getByRole("tab", { name: WORDS[language].table }).click();
  await page.locator(".db-table tbody tr").getByText(TESTED.name, { exact: true }).click();
  await page.locator(".auto-head").getByRole("tab", { name: WORDS[language].runs }).click();
  await page.locator(".auto-runs-item").nth(n).click();
  await expect(page.locator(".auto-run-bar")).toBeVisible();
}
const onMap = (page: Page, language: "es" | "en" = "es") =>
  page
    .locator(".auto-run-bar")
    .getByRole("button", { name: WORDS[language].show, exact: true })
    .click();
/** The map once it has fitted what it shows: a press while it moves falls on another step. */
async function settled(page: Page) {
  const at = async () =>
    JSON.stringify(await stage(page).locator(".mp-frame").first().boundingBox());
  let was = "";
  await expect
    .poll(
      async () => {
        const now = await at();
        const same = now === was;
        was = now;
        return same;
      },
      { intervals: [300] },
    )
    .toBe(true);
}
/** «¿De dónde viene?» of the book «Pedro Páramo», from its row. */
async function whereFrom(page: Page) {
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table tbody tr")
    .filter({ hasText: "Pedro Páramo" })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "¿De dónde viene?" }).click();
}
/** What the last message carried of what was pointed at. */
async function pointedSent(page: Page): Promise<unknown> {
  const start = "POST api/agent/turn ";
  const sent = (await saw(page)).requests.filter((r) => r.startsWith(start));
  return sent.length
    ? JSON.parse((sent.at(-1) as string).slice(start.length)).screen.pointed
    : null;
}

test.describe("an automation's steps on the map", () => {
  test("A-16 · an automation unfolds into its steps, downwards with the name of each branch; a step chosen says what it is, and it folds back (task 300)", async ({
    page,
  }) => {
    await wide(page);
    await openApp(page, "/?still", { automations: [RUNS], agent: AGENT });
    await openList(page);
    await page.getByRole("tab", { name: "Mapa" }).click();
    const card = stage(page).locator(".mp-card.automation", { hasText: TESTED.name });
    await expect(card).toBeVisible();
    await expect(stage(page).locator(".mp-step")).toHaveCount(0);
    await card.getByRole("button", { name: "Ver los pasos" }).click();
    await expect(stage(page).locator(".mp-step")).toHaveCount(TESTED.steps.length);
    await settled(page);
    // Downwards in the order they run, and the two branches of «Si» side by side.
    const box = async (name: string) => (await mapStep(page, name).boundingBox()) ?? { x: 0, y: 0 };
    const [start, find, change, remove] = await Promise.all(
      [
        "Disparado por el usuario",
        "Buscar filas en Libros",
        "Modificar filas en Libros",
        "Eliminar filas en Libros",
      ].map(box),
    );
    expect(start?.y).toBeLessThan(find?.y ?? 0);
    expect(find?.y).toBeLessThan(change?.y ?? 0);
    expect(change?.x).toBeLessThan(remove?.x ?? 0);
    expect(Math.abs((change?.y ?? 0) - (remove?.y ?? 0))).toBeLessThan(2);
    await expect(stage(page).locator(".mp-edge-label.order")).toHaveText(["sí", "no"]);
    await mapStep(page, "Modificar filas en Libros").click();
    await expect(panel(page).locator("h3")).toHaveText("Modificar filas en Libros");
    await expect(panel(page)).toContainText(`Paso de «${TESTED.name}»`);
    // Its frame's name is the automation: its panel folds it.
    await stage(page).locator(".mp-frame-label", { hasText: TESTED.name }).click();
    await panel(page).getByRole("button", { name: "Plegar los pasos" }).click();
    await expect(stage(page).locator(".mp-step")).toHaveCount(0);
    await expect(card).toBeVisible();
  });

  test("A-16 · «Por disparador» frames each automation by what starts it, one started by several things apart; one that asks goes to the Bandeja with «propone» (task 311)", async ({
    page,
  }) => {
    await wide(page);
    const by = (id: string, name: string, ...types: string[]) => ({
      ...autoNode(id, name),
      trigger: types.map((type, i) => ({ step: `s_${i}`, type })),
    });
    const map = mapWith([
      NODE,
      by("a_01jamano", "Poner fechas", "manual"),
      by("a_01jsubir", "Leer facturas", "upload"),
    ]);
    const asks = {
      from: NODE.id,
      to: "boni:inbox",
      kind: "proposes",
      n: 4,
      steps: ["s_01jmodificar"],
      outside: false,
      into: ["col:t_libro"],
      per: { "col:t_libro": 4 },
    };
    await openApp(page, "/?still", {
      automations: [RUNS],
      agent: {
        ...AGENT,
        "GET api/agent/map": [{ ...map, edges: [...map.edges, asks] }],
      },
    });
    await openList(page);
    await page.getByRole("tab", { name: "Mapa" }).click();
    await page.getByLabel("Agrupar").selectOption({ label: "Por disparador" });
    const frame = (name: string) =>
      stage(page).locator(".react-flow__node-frame", {
        has: page.locator(".mp-frame-label", { hasText: name }),
      });
    const card = (name: string) => stage(page).locator(".mp-card.automation", { hasText: name });
    await expect(frame("Al subir un archivo")).toHaveCount(1);
    await settled(page);
    const inside = async (what: string, name: string) => {
      const [f, c] = [await frame(name).boundingBox(), await card(what).boundingBox()];
      return (
        !!f &&
        !!c &&
        c.x >= f.x &&
        c.y >= f.y &&
        c.x + c.width <= f.x + f.width &&
        c.y + c.height <= f.y + f.height
      );
    };
    expect(await inside("Leer facturas", "Al subir un archivo")).toBe(true);
    expect(await inside("Poner fechas", "Disparado por el usuario")).toBe(true);
    expect(await inside(TESTED.name, "Varios disparadores")).toBe(true);
    expect(await inside(TESTED.name, "Disparado por el usuario")).toBe(false);
    await page.screenshot({ path: "e2e-boni/screenshots/map-automations-by-trigger.png" });
    await card(TESTED.name).click();
    await expect(panel(page)).toContainText("propone · 4");
  });

  test("A-16 · with a server from before, which sends no steps, an automation is on the map as it was, with nothing to unfold (task 300)", async ({
    page,
  }) => {
    await wide(page);
    const { graph: _, ...before } = NODE;
    await openApp(page, "/?still", {
      automations: [RUNS],
      agent: { ...AGENT, "GET api/agent/map": [mapWith([before as typeof NODE])] },
    });
    await openList(page);
    await page.getByRole("tab", { name: "Mapa" }).click();
    const card = stage(page).locator(".mp-card.automation", { hasText: TESTED.name });
    await expect(card).toBeVisible();
    await expect(card.locator(".mp-fold")).toHaveCount(0);
    await card.click();
    await expect(panel(page).getByRole("button", { name: "Abrir", exact: true })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Ver los pasos" })).toHaveCount(0);
  });
});

test.describe("an automation's run on the map", () => {
  test("A-16 · «Ver en el mapa» of a run draws its way: its steps with what each did, through the Bandeja to where it was accepted, told in words; a step says its rows, a collection what it got (task 300)", async ({
    page,
  }) => {
    await wide(page);
    await openApp(page, "/?still", { automations: [ACCEPTED], agent: AGENT });
    await openRun(page, 0);
    await onMap(page);
    await expect(page.getByRole("tab", { name: "Mapa" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".mp-run-chip")).toContainText("Ejecución");
    await expect(way(page).locator("li")).toHaveText([
      new RegExp(`^${TESTED.name} · `),
      "Manual · versión 2",
      /^Completada/,
      "Creó 1 fila en Libros · Propuso modificar 3 filas en Libros · Propuso mandar a la papelera 125 filas de Libros · con datos de fuera",
      "Propuesta aceptada",
    ]);
    await expect(mapStep(page, "Buscar filas en Libros")).toHaveClass(/run-ran/);
    await expect(mapStep(page, "Modificar filas en Libros").locator(".mp-run-line")).toHaveText(
      "Completado · 3 → 3",
    );
    // Its way: to the Bandeja and on to Libros; the rest of the map is quiet.
    const card = (name: string) =>
      stage(page).locator(".mp-card", { has: page.locator(".mp-name", { hasText: name }) });
    await expect(card("Bandeja")).toHaveClass(/\bway\b/);
    await expect(card("Libros")).toHaveClass(/\bway\b/);
    await expect(stage(page).locator(".mp-edge.proposes.way")).not.toHaveCount(0);
    await expect(stage(page).locator(".mp-edge.accepts.way")).toHaveCount(1);
    await expect(stage(page).locator(".mp-frame.flow")).toBeInViewport({ ratio: 1 });
    // What it read of Libros does not turn its way round: the Bandeja and Libros are after it.
    const right = async (what: ReturnType<Page["locator"]>) => (await what.boundingBox())?.x ?? 0;
    expect(await right(stage(page).locator(".mp-frame.flow"))).toBeLessThan(
      await right(card("Bandeja")),
    );
    expect(await right(card("Bandeja"))).toBeLessThan(await right(card("Libros")));
    await page.screenshot({ path: "e2e-boni/screenshots/map-automation-run.png" });
    await settled(page);
    // A step, its rows as in «Ejecuciones» and asked only now; a title that looks like HTML is read as it is (A-01).
    await mapStep(page, "Buscar filas en Libros").click();
    const here = panel(page).getByRole("region", { name: "En esta ejecución" });
    await expect(here).toContainText("Leyó 128 filas de Libros");
    await expect(here).toContainText("<b>Rayuela</b>");
    await expect(here.locator("th").first()).toBeVisible();
    await card("Libros").click();
    await expect(here).toContainText("Creó 1 fila en Libros");
    // «Detalles»: each step, and a press on one chooses it on the map; with the keyboard too.
    await way(page).getByRole("button", { name: "Detalles" }).focus();
    await page.keyboard.press("Enter");
    await expect(way(page).getByRole("button", { name: "Menos" })).toBeFocused();
    const combine = way(page).locator(".auto-tree-step", { hasText: "Combinar" });
    for (let i = 0; i < 6 && !(await combine.evaluate((x) => x === document.activeElement)); i++)
      await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(panel(page).locator("h3")).toHaveText("Combinar");
    // Without the run, the version that runs; and the run opens again from its card.
    await way(page).getByRole("button", { name: "Abrir la ejecución" }).click();
    await expect(page.locator(".auto-run-bar")).toContainText("Creó 1 fila en Libros");
    await onMap(page);
    await expect(way(page)).toBeVisible();
    await page.getByRole("button", { name: "Quitar la ejecución" }).click();
    await expect(way(page)).toHaveCount(0);
    await expect(stage(page).locator(".mp-run-line")).toHaveCount(0);
  });

  test("A-16 A-34 · a run that failed says where and why, its step marked, and one of which only the summary is left offers no map; refused, with no network, with no answer or deleted meanwhile, the map says so and stays (task 300)", async ({
    page,
  }) => {
    await wide(page);
    await openApp(page, "/?still", { automations: [RUNS], agent: AGENT });
    await openRun(page, 2);
    await onMap(page);
    await expect(way(page).locator(".mp-way-stop")).toContainText(
      "Falló en «Modificar filas en Libros»",
    );
    await expect(mapStep(page, "Modificar filas en Libros")).toHaveClass(/run-bad/);
    // One cut halfway: the steps after it say that it did not get there.
    await openRun(page, 3);
    await onMap(page);
    await expect(mapStep(page, "Combinar").locator(".mp-run-line")).toHaveText("No llegó");
    // «Pruebas» and a run let go have nothing to draw step by step.
    for (const n of [1, 4]) {
      await openRun(page, n);
      await expect(page.locator(".auto-run-bar").getByRole("button").first()).toBeVisible();
      await expect(
        page.locator(".auto-run-bar").getByRole("button", { name: "Ver en el mapa" }),
      ).toHaveCount(0);
    }
    const on = `GET api/agent/automations/${TESTED.id}/runs/r_01jbien`;
    for (const [broken, says] of [
      [{ on, status: 500, error: "internal" }, null],
      [{ on }, null],
      [{ on, cutAfter: 300 }, null],
      [{ on, status: 404, error: "not-found" }, "Esta automatización ya no existe"],
    ] as const) {
      await openRun(page, 0);
      await fault(page, broken);
      // The notice of the one before may still be there.
      await toast(page).evaluateAll((all) => {
        for (const x of all) x.setAttribute("data-seen", "");
      });
      await onMap(page);
      const said = page.locator(".toast:not([data-seen])");
      await expect(said).toBeVisible();
      if (says) await expect(said).toContainText(says);
      await expect(stage(page).locator(".mp-frame-label, .mp-name").first()).toBeVisible();
      await expect(way(page)).toHaveCount(0);
      await fault(page, null);
    }
  });

  test("A-22 · «¿De dónde viene?» of a record that an automation made draws that run on the map with the record's story; one whose automation is not on the map is said in words (task 300)", async ({
    page,
  }) => {
    await wide(page);
    const automation = {
      id: TESTED.id,
      name: TESTED.name,
      run: "r_01jbien",
      at: Date.UTC(2026, 9, 20, 9, 5),
      drawn: true,
    };
    const made = {
      ...ORIGIN_USER,
      automation,
      input: { id: "e_01m6mail0002", title: "Libros para el club", collection: "Correos" },
      proposal: {
        title: "Pedro Páramo",
        created: Date.UTC(2026, 9, 20, 9, 5),
        decided: Date.UTC(2026, 9, 20, 11, 30),
        alone: false,
      },
    };
    await openApp(page, "/?still", {
      automations: [ACCEPTED],
      agent: {
        ...AGENT,
        "GET api/agent/origin/:id": [
          made,
          { ...made, automation: { ...automation, run: "r_01jresumen" } },
          { ...made, automation: { ...automation, drawn: false } },
        ],
      },
    });
    await whereFrom(page);
    await expect(way(page).locator("h4")).toHaveText("¿De dónde viene «Pedro Páramo»?");
    await expect(way(page).locator("li").first()).toHaveText(
      "Empezó con «Libros para el club» (Correos)",
    );
    await expect(way(page)).toContainText("Lo propuso como «Pedro Páramo»");
    await expect(way(page)).toContainText("Lo aceptaste · 20 oct");
    await expect(mapStep(page, "Crear una fila en Libros")).toHaveClass(/run-ran/);
    // Esc goes back to the row it was asked from.
    await page.keyboard.press("Escape");
    await expect(page.locator(".db-table tbody tr", { hasText: "Pedro Páramo" })).toBeVisible();
    // One whose steps were let go: its way alone, with nothing unfolded.
    await whereFrom(page);
    await expect(way(page)).toContainText("Creó 1 fila en Libros");
    await expect(stage(page).locator(".mp-card.automation", { hasText: TESTED.name })).toHaveClass(
      /\bway\b/,
    );
    await expect(stage(page).locator(".mp-step")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await whereFrom(page);
    await expect(toast(page)).toContainText(`Lo hizo la automatización «${TESTED.name}» el 21 oct`);
  });

  test("A-16 · a run of when an automation was a flow is drawn with its way as far as the automation of today, which stays folded (task 300)", async ({
    page,
  }) => {
    await wide(page);
    // «Leer correo» converted: the map has it as an automation, and the run in the journal is still the flow's.
    const map = JSON.parse(JSON.stringify(MAP).replaceAll("flow:leer-correo", "auto:leer-correo"));
    for (const n of map.nodes)
      if (n.id === "auto:leer-correo")
        Object.assign(n, autoNode("leer-correo", "Leer correo"), { plan: null, steps: [] });
    await openApp(page, "/?still", {
      agent: {
        ...AGENT,
        "GET api/agent/map": [map],
        "GET api/agent/origin/:id": [ORIGIN_MAIL],
        "GET api/agent/runs/:id": [RUN_BOOK],
      },
    });
    await whereFrom(page);
    const card = stage(page).locator(".mp-card.automation", { hasText: "Leer correo" });
    await expect(card).toHaveClass(/\bway\b/);
    await expect(way(page)).toContainText("Lo propuso como «Pedro Páramo»");
    await expect(toast(page)).toHaveCount(0);
    await expect(stage(page).locator(".mp-step")).toHaveCount(0);
  });

  test("A-16 I-02 · in English the run's way, its steps and its button are said in English (task 300)", async ({
    page,
  }) => {
    await wide(page);
    await openApp(page, "/?still", { language: "en", automations: [ACCEPTED], agent: AGENT });
    await openRun(page, 0, "en");
    await onMap(page, "en");
    await expect(way(page)).toContainText("Proposal accepted");
    await expect(way(page).getByRole("button", { name: "Open the run" })).toBeVisible();
    await expect(mapStep(page, "Buscar filas en Libros").locator(".mp-run-line")).toHaveText(
      "Completed · 1 → 128",
    );
    await expect(stage(page).locator(".mp-edge-label.order").first()).toHaveText("yes");
    // Pointed at, too: which one it is, in English.
    const chips = page.getByRole("dialog", { name: "Boni" }).locator(".chat-chip");
    await settled(page);
    await page.keyboard.press("Control+Shift+e");
    await mapStep(page, "Combinar").click();
    await expect(chips).toHaveText(["Step of a run: Combinar"]);
    await page.getByRole("button", { name: "Clear the run" }).click();
    await settled(page);
    await page.keyboard.press("Control+Shift+e");
    await mapStep(page, "Combinar").click();
    await expect(chips.last()).toHaveText("Step of version 2: Combinar");
  });
});

test.describe("an automation's run on the map, on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("A-16 · on the phone a run is drawn on the map from its bar, its words over it and nothing past the screen's width (task 300)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", { automations: [ACCEPTED], agent: AGENT });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText(TESTED.name, { exact: true }).first().tap();
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).tap();
    await page.locator(".auto-runs-item").first().tap();
    await page.locator(".auto-run-bar").getByRole("button", { name: "Ver en el mapa" }).tap();
    await expect(way(page)).toContainText("Propuesta aceptada");
    await expect(mapStep(page, "Crear una fila en Libros")).toHaveClass(/run-ran/);
    await settled(page);
    await mapStep(page, "Buscar filas en Libros").tap();
    await expect(panel(page)).toContainText("Leyó 128 filas de Libros");
    await page.screenshot({ path: "e2e-boni/screenshots/phone-map-automation-run.png" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});

test.describe("the automations by what starts them, on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("A-16 I-02 · on the phone and in English «By trigger» frames the automations too, and nothing passes the screen's width (task 311)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", { language: "en", automations: [RUNS], agent: AGENT });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByRole("tab", { name: "Map" }).tap();
    await page.getByLabel("Group").selectOption({ label: "By trigger" });
    const label = stage(page).locator(".mp-frame-label", { hasText: "Several triggers" });
    await expect(label).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});

test.describe("pointing at the steps of a run or of a version of before", () => {
  test("A-22 · «Señalar» takes a step of a run, of a version of before and of the map, each saying which it is, and the message carries it (task 300)", async ({
    page,
  }) => {
    await wide(page);
    await openApp(page, "/?still", {
      automations: [RUNS],
      agent: { ...AGENT, "POST api/agent/turn": [TEXT_REPLY] },
    });
    const chips = page
      .getByRole("dialog", { name: "Boni" })
      .locator(".chat-pointed:not(.turn-pointed) .chat-chip");
    const point = () => page.keyboard.press("Control+Shift+e");
    await openRun(page, 0);
    await point();
    await page.locator('.auto-run-canvas .auto-card[data-step="s_01jbuscar"]').click();
    await expect(chips).toHaveText(["Paso de una ejecución: Buscar filas en Libros"]);
    await onMap(page);
    await expect(way(page)).toBeVisible();
    await settled(page);
    await point();
    await mapStep(page, "Disparado por el usuario").click();
    await expect(chips.last()).toHaveText(/^Disparador de una ejecución: Disparado por/);
    await page.getByRole("button", { name: "Quitar la ejecución" }).click();
    await settled(page);
    await point();
    await mapStep(page, "Combinar").click();
    await expect(chips.last()).toHaveText("Paso de la versión 2: Combinar");
    // On the canvas of a version of before, in «Versiones».
    await openRun(page, 0);
    await page.locator(".auto-head").getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Versiones", exact: true }).click();
    await page.locator(".auto-vers-item", { hasText: "Versión 1" }).click();
    await point();
    await page
      .locator('.auto-vers-canvas[data-version="1"] .auto-card[data-step="s_01jbuscar"]')
      .click();
    await expect(chips.last()).toHaveText("Paso de la versión 1: Buscar filas en Libros");
    // Esc leaves pointing, and what was taken stays.
    await point();
    await page.keyboard.press("Escape");
    await expect(chips).toHaveCount(4);
    const box = page
      .getByRole("dialog", { name: "Boni" })
      .getByRole("textbox", { name: "Escribe a Boni…" });
    await box.fill("¿qué hizo aquí?");
    await box.press("Enter");
    const step = (flow: string, id: string) => ({
      kind: "step",
      flow,
      step: id,
      automation: true,
    });
    await expect
      .poll(() => pointedSent(page))
      .toEqual([
        step(`${TESTED.id}@r_01jbien`, "s_01jbuscar"),
        step(`${TESTED.id}@r_01jbien`, "s_inicio"),
        step(`${TESTED.id}@v2`, "s_01jcombinar"),
        step(`${TESTED.id}@v1`, "s_01jbuscar"),
      ]);
  });
});
