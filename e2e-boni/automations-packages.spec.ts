import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { EXTENSIONS } from "./agent-scenarios.ts";
import { audit } from "./audit.ts";
import { step } from "./automation-data.ts";
import {
  asked,
  BEFORE,
  CHAIN,
  cardNames,
  list,
  nameBox,
  panel,
  SHOTS,
  sent,
  serverDown,
} from "./automations-kit.ts";
import { openApp } from "./fixtures.ts";

/**
 * Task 89 (docs/automatizaciones.md AU-145): «Paquetes», from the «⋯» of «Automatizaciones»: what is installed, a file made of what
 * he chooses, and one looked at before it is installed. Over the stand-in, which refuses what is no package as the server
 * does and answers the rest as each test writes it: what a real install does is apps/server's packages.test.ts, and the
 * whole way with a real file, e2e-boni-desktop/automations-packages.spec.ts.
 */

const FILE = {
  boni: "package",
  format: 1,
  name: "Cierre del mes",
  about: "Cierra lo pendiente",
  automations: [],
  collections: [],
  functions: [],
  pages: [
    { id: `e_${"0".repeat(25)}1`, title: "Cierre", icon: "", spec: { version: 1, blocks: [] } },
  ],
};
const PLAN = {
  name: "Cierre del mes",
  about: "Cierra lo pendiente",
  automations: [
    {
      name: "Cerrar pedidos",
      template: false,
      trigger: "schedule",
      steps: 3,
      can: [
        { collection: "pedido", name: "Pedidos", action: "read" },
        { collection: "pedido", name: "Pedidos", action: "update", how: "asks" },
      ],
    },
    { name: "Avisar de uno", template: true, trigger: "manual", steps: 2, can: [], boni: true },
  ],
  collections: [
    {
      id: "t_p1",
      name: "Pedidos",
      columns: ["Título", "Estado"],
      as: "Pedidos",
      use: "mine",
      mine: true,
    },
    {
      id: "t_p2",
      name: "Clientes",
      columns: ["Título", "Ciudad"],
      as: "Clientes (2)",
      use: "new",
      lacks: ["Ciudad"],
    },
  ],
  functions: [
    { name: "iva", as: "iva", same: true },
    { name: "suma", as: "suma2", same: false },
  ],
  pages: [
    {
      title: "Cierre",
      icon: "📦",
      can: [{ collection: "pedido", name: "Pedidos", action: "create" }],
    },
  ],
};
/** «Avisar de uno», as an installed package keeps its template. */
const TEMPLATE = {
  doc: {
    format: 1,
    id: `a_${"0".repeat(25)}9`,
    version: 0,
    name: "Avisar de uno",
    settings: {},
    steps: [
      step("s_inicio", "Disparado por el usuario", "manual"),
      step("s_01javisar", "Avisar", "notify", {
        text: { expr: "Listo: {{ $('Disparado por el usuario').all().length }}" },
      }),
    ],
    arrows: [
      { from: { step: "s_inicio", output: "main" }, to: { step: "s_01javisar", input: "main" } },
    ],
  },
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01javisar", x: 300, y: 0 },
  ],
};
const INSTALLED = {
  id: "k_01jcierre",
  name: "Cierre del mes",
  about: "Cierra lo pendiente",
  installed: 1761900000000,
  automations: [{ id: CHAIN.id, name: CHAIN.name, state: "unpublished" }],
  pages: [{ id: "casa", title: "Casa", icon: "" }],
  functions: ["iva"],
  collections: [{ id: "t_libro", name: "Libros" }],
  templates: [TEMPLATE],
};
type Options = NonNullable<Parameters<typeof openApp>[2]>;
const open = (page: Page, more: object = {}) =>
  openApp(page, "/?still", {
    automations: [CHAIN],
    agent: { ...BEFORE(), "GET api/agent/extensions": [EXTENSIONS] },
    ...more,
  } as unknown as Options);

const screen = (page: Page, name: string | RegExp = "Paquetes") =>
  page.getByRole("dialog", { name });
async function packages(page: Page) {
  await list(page);
  await page.locator(".flows-more").click();
  await page.getByRole("menuitem", { name: "Paquetes", exact: true }).click();
  await expect(screen(page)).toBeVisible();
}
async function choose(page: Page, text = JSON.stringify(FILE)) {
  const picker = page.waitForEvent("filechooser");
  await screen(page).getByRole("button", { name: "Instalar paquete…" }).click();
  await (await picker).setFiles({
    name: "cierre.boni.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}
const installing = (page: Page) => screen(page, "Instalar «Cierre del mes»");
const toast = (page: Page) => page.locator(".toast");
const press = (_page: Page, name: string) => ({
  in: (at: ReturnType<typeof screen>) => at.getByRole("button", { name, exact: true }).click(),
});

test.describe("«Paquetes» (AU-145)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
  });

  test("AU-145 · a file is looked at before anything is done: what it brings, what each could do, his collection or another, and «Deshacer» takes it away", async ({
    page,
  }) => {
    await open(page, { packages: { plan: PLAN } });
    await packages(page);
    await choose(page);
    const w = installing(page);
    await expect(w).toContainText("Cierra lo pendiente");
    await expect(w).toContainText("Llegan sin publicar");
    const row = (text: string) => w.locator(".auto-pack-plan li", { hasText: text });
    await expect(row("Cerrar pedidos")).toContainText("Programada · 3 pasos");
    await expect(row("Cerrar pedidos")).toContainText("Modifica filas en Pedidos · pregunta");
    // A template is no automation of his: said apart, without a word of publishing it.
    await expect(row("Avisar de uno")).toContainText("Disparado por el usuario · 2 pasos");
    await expect(row("Avisar de uno")).toContainText("Usa una «Acción de Boni»");
    await expect(row("📦 Cierre")).toContainText("Con un botón: Crea filas en Pedidos");
    await expect(w.locator("h4")).toHaveText([
      "Automatizaciones",
      "Plantillas",
      "Colecciones",
      "Páginas",
      "Funciones",
    ]);
    await expect(row("Se usa la tuya, con las columnas que ya tiene")).toContainText("Pedidos");
    await expect(row("Clientes")).toContainText(
      "Se crea «Clientes (2)». A la tuya le falta: Ciudad",
    );
    await expect(row("Se usa la que ya tienes")).toContainText("iva");
    await expect(row("Se llamará «suma2»")).toContainText("suma");
    await page.screenshot({ path: `${SHOTS}/paquetes-instalar.png`, animations: "disabled" });
    // Another in place of his: looked at again before it can be installed.
    await w.getByRole("button", { name: "Crear otra" }).click();
    await expect(row("Se crea «Pedidos (2)»")).toBeVisible();
    await press(page, "Instalar").in(w);
    await expect(toast(page)).toContainText("«Cierre del mes» instalado, sin publicar nada");
    expect(await sent(page, "POST api/agent/automations/packages ")).toMatchObject([
      { choose: ["t_p1"], text: JSON.stringify(FILE) },
    ]);
    const mine = screen(page).getByRole("region", { name: "Cierre del mes" });
    await expect(mine).toContainText("Cerrar pedidos · Sin publicar");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(mine).toHaveCount(0);
  });

  test("AU-145 · his data changed while he looked: nothing is installed, and he sees it again before saying yes", async ({
    page,
  }) => {
    await open(page, { packages: { plan: PLAN } });
    await packages(page);
    await choose(page);
    const w = installing(page);
    await expect(w.getByRole("button", { name: "Instalar", exact: true })).toBeEnabled();
    await page.evaluate(() => {
      (window as unknown as { __packageSeen: string }).__packageSeen = "otro";
    });
    await press(page, "Instalar").in(w);
    await expect(w.getByRole("alert")).toContainText("Tus datos han cambiado");
    expect((await asked(page)).slice(-2)).toEqual(["POST packages", "POST packages/preview"]);
    await press(page, "Instalar").in(w);
    await expect(toast(page)).toContainText("instalado");
  });

  test("AU-145 · a file that is no package, or of a newer Boni, says so and installs nothing; Esc goes back to «Paquetes»", async ({
    page,
  }) => {
    await open(page, { packages: { plan: PLAN } });
    await packages(page);
    await choose(page, "no es nada");
    const w = screen(page, "Instalar paquete");
    await expect(w.getByRole("alert")).toHaveText("Ese archivo no es un paquete de Boni");
    await expect(w.getByRole("button", { name: "Instalar", exact: true })).toHaveCount(0);
    // It would be refused again: another file, not another try.
    await expect(w.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    const picker = page.waitForEvent("filechooser");
    await w.getByRole("button", { name: "Elegir otro archivo" }).click();
    await (await picker).setFiles({
      name: "otro.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...FILE, format: 3 })),
    });
    await expect(w.getByRole("alert")).toContainText("una versión más nueva de Boni");
    // One damaged, and one over a limit: what is wrong with each, by its words.
    for (const [over, words] of [
      [{ mas: 1 }, "El paquete está dañado (package)"],
      [{ pages: Array(21).fill(FILE.pages[0]) }, "El paquete pasa del límite de 20 páginas"],
    ] as const) {
      const next = page.waitForEvent("filechooser");
      await w.getByRole("button", { name: "Elegir otro archivo" }).click();
      await (await next).setFiles({
        name: "otro.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ ...FILE, ...over })),
      });
      await expect(w.getByRole("alert")).toHaveText(words);
    }
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator(".topbar h1")).toHaveText("Automatizaciones");
  });

  test("AU-145 · «Crear paquete»: he chooses, sees what it takes and what stays behind, and keeps the file", async ({
    page,
  }) => {
    const made = {
      text: JSON.stringify(FILE),
      holds: {
        automations: ["Libros por leer"],
        templates: [],
        collections: ["Libros"],
        functions: ["iva"],
        pages: [],
      },
      left: [
        { what: "rows", n: 2 },
        { what: "boni", name: "Leer correo" },
        { what: "column", name: "Autor", of: "Libros" },
        { what: "tests", name: "iva" },
        { what: "mail", name: "Leer correo (copia)" },
        { what: "template", name: "Libros por leer" },
      ],
    };
    await open(page, { packages: { made } });
    await packages(page);
    await press(page, "Crear paquete").in(screen(page));
    const w = screen(page, "Crear paquete");
    await press(page, "Continuar").in(w);
    await expect(w.getByRole("alert")).toHaveText("Falta el nombre");
    await w.getByLabel("Nombre").fill("Lecturas de otoño");
    await expect(w.getByRole("alert")).toHaveText(
      "Elige al menos una automatización, una página o una vista",
    );
    await w.getByRole("checkbox", { name: "Libros por leer" }).check();
    await w.getByRole("checkbox", { name: "Como plantilla: Libros por leer" }).check();
    await page.screenshot({ path: `${SHOTS}/paquetes-crear.png`, animations: "disabled" });
    await press(page, "Continuar").in(w);
    await expect(w).toContainText("Contenido de «Lecturas de otoño»");
    await expect(w).toContainText("2 filas tuyas elegidas");
    await expect(w).toContainText("«Leer correo»: viene con Boni");
    await expect(w).toContainText("La columna «Autor» de «Libros»");
    await expect(w).toContainText("Las pruebas de «iva»");
    await expect(w).toContainText(
      "Los remitentes y los correos de ejemplo de «Leer correo (copia)»",
    );
    await expect(w.locator("h4")).toHaveText(["No se incluye", "Cambios"]);
    await expect(w).toContainText("El archivo no lleva filas tuyas");
    await page.screenshot({ path: `${SHOTS}/paquetes-lleva.png`, animations: "disabled" });
    // Back, with what he chose; then the file.
    await press(page, "Atrás").in(w);
    await expect(w.getByLabel("Nombre")).toHaveValue("Lecturas de otoño");
    await expect(w.getByRole("checkbox", { name: "Libros por leer", exact: true })).toBeChecked();
    await press(page, "Continuar").in(w);
    const file = page.waitForEvent("download");
    await press(page, "Guardar archivo").in(w);
    const kept = await file;
    expect(kept.suggestedFilename()).toBe("lecturas-de-otono.boni.json");
    expect(readFileSync(await kept.path(), "utf8")).toBe(made.text);
    expect((await sent(page, "POST api/agent/automations/packages/file "))[0]).toEqual({
      name: "Lecturas de otoño",
      about: "",
      automations: [{ id: CHAIN.id, template: true }],
      pages: [],
    });
  });

  test("AU-145 · «Quitar» says what stays and why, and «Deshacer» brings it back; each thing opens", async ({
    page,
  }) => {
    await open(page, {
      packages: {
        installed: [INSTALLED],
        stays: [
          { what: "collection", name: "Libros", why: "rows" },
          { what: "function", name: "iva", why: "used" },
        ],
      },
    });
    await packages(page);
    const mine = screen(page).getByRole("region", { name: "Cierre del mes" });
    await expect(mine).toContainText("Avisar de uno");
    // What comes with Boni is there too, after what he installed.
    await expect(screen(page).getByRole("checkbox", { name: "Correo" })).toBeChecked();
    await page.screenshot({ path: `${SHOTS}/paquetes.png`, animations: "disabled" });
    await press(page, "Quitar").in(mine);
    await expect(toast(page)).toContainText(
      "«Cierre del mes» quitado. Sus automatizaciones están en «Eliminadas» y sus páginas, en la papelera. " +
        "Se quedan «Libros» (tiene filas), «iva» (se usa).",
    );
    await expect(mine).toHaveCount(0);
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(mine).toBeVisible();
    await mine.getByRole("button", { name: CHAIN.name }).click();
    await expect(nameBox(page)).toHaveValue(CHAIN.name);
  });

  test("AU-145 · AU-191 · what was on comes back off with «Deshacer», and it is said", async ({
    page,
  }) => {
    const on = { ...INSTALLED, pages: [], automations: [{ ...CHAIN, state: "off" }] };
    await open(page, { packages: { installed: [on] } });
    await packages(page);
    const mine = screen(page).getByRole("region", { name: "Cierre del mes" });
    await press(page, "Quitar").in(mine);
    await expect(toast(page)).toContainText("Sus automatizaciones están en «Eliminadas».");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(toast(page)).toContainText("ha vuelto, con sus automatizaciones apagadas");
    await expect(mine).toBeVisible();
  });

  test("D-170 · AU-145 · his own views go in a file, and one that comes is drawn, with its code and what its buttons do, before he says yes", async ({
    page,
  }) => {
    const ficha = {
      version: 1,
      shape: "cards",
      size: "m",
      slots: [
        { id: "nota", name: "Nota", kind: "number" },
        { id: "paginas", name: "Páginas", kind: "number" },
        { id: "estado", name: "Estado", kind: "option" },
        { id: "prepara", name: "Preparar", kind: "automation" },
      ],
      calcs: [{ id: "faltan", name: "Días que faltan", code: "$json.paginas / 20" }],
      pieces: [
        { type: "title" },
        { type: "stars", slot: "nota" },
        { type: "bar", slot: "paginas", of: 500 },
        {
          type: "row",
          pieces: [
            { type: "value", slot: "estado" },
            { type: "value", slot: "faltan" },
          ],
        },
        { type: "button", label: "Acabado", set: { estado: "Leído" } },
        { type: "button", label: "Avisar", run: "prepara" },
      ],
    };
    const views = [
      { name: "Ficha", as: "Ficha 2", same: false, spec: ficha },
      { name: "Lista corta", as: "La mía", same: true, spec: ficha },
    ];
    const made = {
      text: "{}",
      holds: {
        automations: [],
        templates: [],
        collections: [],
        functions: [],
        pages: [],
        views: ["Ficha"],
      },
      left: [{ what: "starts", name: "Lecturas" }],
    };
    await open(page, {
      packages: { plan: { ...PLAN, views }, made, views: [{ id: "e_ficha", name: "Ficha" }] },
    });
    await packages(page);
    await press(page, "Crear paquete").in(screen(page));
    const w = screen(page, "Crear paquete");
    await w.getByLabel("Nombre").fill("Mis vistas");
    await w.getByRole("checkbox", { name: "Ficha" }).check();
    await press(page, "Continuar").in(w);
    await expect(w.locator(".auto-pack-parts")).toContainText("Ficha");
    await expect(w).toContainText("la elige quien lo instale");
    expect((await sent(page, "POST api/agent/automations/packages/file "))[0]).toMatchObject({
      views: ["e_ficha"],
    });
    await page.keyboard.press("Escape");
    await choose(page);
    const at = installing(page);
    const row = at.locator(".auto-pack-plan > li", { hasText: "Se llamará «Ficha 2»" });
    await expect(row.locator(".own-stars .on")).toHaveCount(3);
    await expect(row.locator(".own-bar-says")).toHaveText("60 %");
    await expect(row).toContainText("El botón «Acabado» pone: Estado = «Leído»");
    await expect(row).toContainText("El botón «Avisar» inicia la automatización que tú elijas");
    await row.getByText("Cálculos").click();
    await expect(row.locator("code")).toHaveText("$json.paginas / 20");
    // Nothing of it has run, nor is pressed.
    expect((await asked(page)).filter((x) => x.includes("calc"))).toEqual([]);
    await expect(row.getByRole("button", { name: "Acabado" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(at).toContainText("Ya tienes una igual, «La mía»: se usa esa");
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/paquetes-vistas.png`, animations: "disabled" });
  });

  test("AU-145 · reloaded while he looks at a package, nothing was installed and the list is as it was", async ({
    page,
  }) => {
    await open(page, { packages: { plan: PLAN } });
    await packages(page);
    await choose(page);
    await expect(installing(page)).toContainText("Cerrar pedidos");
    await page.reload();
    await packages(page);
    await expect(screen(page).getByRole("region", { name: "Cierre del mes" })).toHaveCount(0);
    expect(await sent(page, "POST api/agent/automations/packages ")).toEqual([]);
  });

  test("AU-145 · AU-146 · the templates of his packages are on the empty canvas, and one chosen is a draft of his", async ({
    page,
  }) => {
    await open(page, { packages: { installed: [INSTALLED] } });
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    const section = panel(page).locator(".auto-panel-section", {
      hasText: "Plantillas de tus paquetes",
    });
    await section.getByRole("button", { name: /Avisar de uno/ }).click();
    await expect.poll(() => cardNames(page)).toEqual(["Disparado por el usuario", "Avisar"]);
    await expect(nameBox(page)).toHaveValue("Avisar de uno");
    await expect.poll(() => sent(page, "POST api/agent/automations ")).toHaveLength(1);
    const [draft] = (await sent(page, "POST api/agent/automations ")) as {
      automation: { steps: { id: string; params: unknown }[] };
    }[];
    const steps = draft?.automation.steps ?? [];
    expect(steps[1]?.params).toEqual(TEMPLATE.doc.steps[1]?.params);
    // Its steps are his: with ids of their own.
    expect(steps.map((s) => s.id)).not.toContain("s_01javisar");
  });

  test("AU-145 · without a connection each window says it, keeps what he chose, and goes on when it is back", async ({
    page,
  }) => {
    await open(page, { packages: { plan: PLAN } });
    await packages(page);
    await press(page, "Crear paquete").in(screen(page));
    const w = screen(page, "Crear paquete");
    await w.getByLabel("Nombre").fill("Lecturas");
    await w.getByRole("checkbox", { name: "Libros por leer" }).check();
    await serverDown(page, true);
    await press(page, "Continuar").in(w);
    await expect(w.getByRole("alert")).toHaveText(/\S/);
    await expect(w.getByLabel("Nombre")).toHaveValue("Lecturas");
    await page.keyboard.press("Escape");
    await choose(page);
    const i = screen(page, "Instalar paquete");
    await expect(i.getByRole("alert")).toHaveText(/\S/);
    await serverDown(page, false);
    await i.getByRole("button", { name: "Reintentar" }).click();
    await expect(installing(page)).toContainText("Cerrar pedidos");
  });

  test("AU-145 · a shared device looks at them and is refused the rest; a server from before them says what it needs", async ({
    page,
  }) => {
    await open(page, { packages: { installed: [INSTALLED], plan: PLAN }, sharedDevice: true });
    await packages(page);
    await press(page, "Quitar").in(screen(page).getByRole("region", { name: "Cierre del mes" }));
    await expect(toast(page)).toContainText("dispositivo personal");
    await choose(page);
    await expect(screen(page, "Instalar paquete").getByRole("alert")).toContainText(
      "dispositivo personal",
    );
  });

  test("AU-145 · a server from before packages: what comes with Boni, and that the rest needs a newer one", async ({
    page,
  }) => {
    await open(page, { packages: null });
    await packages(page);
    await expect(screen(page)).toContainText("necesita un servidor más nuevo");
    await expect(screen(page).getByRole("button", { name: "Crear paquete" })).toHaveCount(0);
    await expect(screen(page).getByRole("checkbox", { name: "Correo" })).toBeChecked();
  });

  test("AU-145 · by the keyboard: «Buscar» opens «Paquetes», Tab stays in the window and Esc gives the list back", async ({
    page,
  }) => {
    await open(page, { packages: { installed: [INSTALLED] } });
    await expect(page.locator(".sidebar .page-row").first()).toBeVisible();
    await page.keyboard.press("Control+k");
    await page.keyboard.type("paquetes", { delay: 60 });
    await expect(page.locator(".find-row").first()).toHaveAttribute(
      "data-boni-action",
      "extensions.enable",
    );
    await page.keyboard.press("Enter");
    await expect(screen(page).getByRole("region", { name: "Cierre del mes" })).toBeVisible();
    for (let n = 0; n < 14; n++) await page.keyboard.press("Tab");
    expect(await screen(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(screen(page)).toHaveCount(0);
    await expect(page.locator(".topbar h1")).toHaveText("Automatizaciones");
  });

  test("AU-145 · the longest names and texts fit the window", async ({ page }) => {
    const long = "Seguimiento de las entregas pendientes de cada proyecto y de sus responsables";
    const worst = {
      ...INSTALLED,
      name: long,
      about: long.repeat(6),
      automations: Array.from({ length: 12 }, (_, i) => ({
        id: `a_${i}`,
        name: `${i} ${long}`,
        state: "off",
      })),
      functions: ["a".repeat(60)],
    };
    await page.setViewportSize({ width: 900, height: 700 });
    await open(page, { packages: { installed: [worst] } });
    await packages(page);
    await expect(screen(page).getByRole("button", { name: "Quitar" })).toBeInViewport();
    expect(await audit(page, "paquetes")).toEqual([]);
  });

  test("AU-145 · in English, what looking at a package says", async ({ page }) => {
    await open(page, { packages: { plan: { ...PLAN, before: 1761900000000 } }, language: "en" });
    await page.locator(".sidebar").getByRole("button", { name: "Automations" }).click();
    await page.locator(".flows-more").click();
    await page.getByRole("menuitem", { name: "Packages" }).click();
    const picker = page.waitForEvent("filechooser");
    await screen(page, "Packages").getByRole("button", { name: "Install package…" }).click();
    await (await picker).setFiles({
      name: "x.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(FILE)),
    });
    const w = screen(page, "Install “Cierre del mes”");
    await expect(w).toContainText("You installed it already");
    await expect(w).toContainText("Yours is used, with the columns it has");
    await expect(w).toContainText("Created as “Clientes (2)”. Yours lacks: Ciudad");
    await expect(w).toContainText("They arrive unpublished");
  });
});

test.describe("«Paquetes» on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-145 · on the phone: what is installed and the switches, and no making, installing nor taking away", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await open(page, { packages: { installed: [INSTALLED] } });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.locator(".flows-more").tap();
    await expect(page.getByRole("menuitem")).toHaveText(["Paquetes"]);
    await page.getByRole("menuitem", { name: "Paquetes" }).tap();
    const w = screen(page);
    await expect(w.getByRole("region", { name: "Cierre del mes" })).toBeVisible();
    await expect(w.getByRole("checkbox", { name: "Correo" })).toBeChecked();
    for (const name of ["Instalar paquete…", "Crear paquete", "Quitar"])
      await expect(w.getByRole("button", { name })).toHaveCount(0);
    expect(await w.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.screenshot({ path: `${SHOTS}/paquetes-movil.png`, animations: "disabled" });
  });
});
