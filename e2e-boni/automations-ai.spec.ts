import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { ALL_DONE, arrow, step, TESTED, testOf, withRuns } from "./automation-data.ts";
import {
  AGENT,
  AGENT_ID,
  BEFORE,
  card,
  cellOf,
  drafts,
  FIVE_MIN,
  lastAgent,
  lastConnection,
  limitsOf,
  openAgent,
  openCanvas,
  openStep,
  ordering,
  param,
  salida,
  TAREAS,
  table,
  view,
} from "./automations-agent-kit.ts";
import { SHOTS, serverDown } from "./automations-kit.ts";
import { emit, fault, openApp, recorded } from "./fixtures.ts";

/**
 * The AI steps in the editor (docs/automatizaciones.md §5.5, §5.6, §5.10 and §5.15, phase F15): the «Agente» view
 * with its connections and their limits, «Modelo», «Lo que hizo», the question in the Bandeja, and the count under a
 * cell (AU-50, AU-54, AU-125, AU-200, AU-208).
 *
 * Over the mocked server of fixtures.ts, as automations-code.spec.ts: collections whose keys and names are shaped like
 * the user's («Tareas» and «Eventos» of the agenda, «Documentos» private), «Modelo»'s choices as
 * `GET api/agent/models/choices` gives them (invented names), and what a test of the step answers as the engine records it
 * (`StepRecord.agent` and `ai`). No model is called: the step's test is the server's answer, given. AU-125 and AU-208
 * are P2's.
 */

/** What of the «Conexiones» table is out of sight to the right: the table past its box, or a word past its cell. */
const pastItsBox = (page: Page) =>
  table(page)
    .locator(".auto-table-wrap")
    .evaluate((x) =>
      [x, ...x.querySelectorAll("th, td")]
        .filter((e) => e.scrollWidth > e.clientWidth)
        .map((e) => e.textContent),
    );
/** Where each action's heading starts, and where each cell of the first collection does. */
const lefts = (page: Page) =>
  table(page).evaluate((x) => {
    const at = (all: string) =>
      [...x.querySelectorAll(all)]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width)
        .map((r) => Math.round(r.left));
    return {
      heads: at("thead th:not(:first-child):not(:nth-child(6))"),
      cells: at("tbody tr:first-child td:not(.auto-conn-row-do)"),
    };
  });
/** Each cell is under its action, four of them. */
const underItsHead = async (page: Page) => {
  const { heads, cells } = await lefts(page);
  expect(cells).toHaveLength(4);
  expect(cells).toEqual(heads);
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("the «Agente» step (F15)", () => {
  test("AU-50 · AU-199 · AU-238 · an «Agente» shows its six things in order and no key, temperature or token setting; «Modelo» keeps the choice's id and «El de la cuenta» keeps none", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a01");
    await openAgent(page, a);
    const shown = view(page).locator(".auto-view-look > .auto-param");
    await expect(shown.locator("> .auto-param-name")).toHaveText([
      "Instrucciones",
      "Modelo",
      "Conexiones",
      "Lecturas",
      "Respuesta",
      "Se ejecuta",
    ]);
    // Nothing of a model's settings: the step keeps a choice, never a key, a route or a setting (AU-199).
    await expect(view(page)).not.toContainText(/clave|temperatura|token/i);
    const model = param(page, "model").getByRole("combobox", { name: "Modelo" });
    await expect(model).toHaveValue("");
    await expect(model.locator("option:checked")).toHaveText(
      "El de la cuenta · claude-ejemplo-grande",
    );
    await model.selectOption("anthropic:claude-ejemplo-rapido");
    await expect
      .poll(async () => (await lastAgent(page, a.id))?.params.model)
      .toBe("anthropic:claude-ejemplo-rapido");
    await model.selectOption("");
    await expect
      .poll(async () => (await lastAgent(page, a.id))?.params)
      .toEqual({
        instructions: "Ordena las tareas abiertas por día",
      });
    // «Las hace este código» shows its code; back to «Decididas por un modelo», it is hidden and kept (AU-51).
    await param(page, "reads").getByRole("combobox", { name: "Lecturas" }).selectOption("code");
    const code = param(page, "code").getByRole("textbox", { name: "Código" });
    await code.fill("return $col('Tareas').find({ hecha: false });");
    await param(page, "reads").getByRole("combobox", { name: "Lecturas" }).selectOption("ai");
    await expect(param(page, "code")).toHaveCount(0);
    await expect
      .poll(async () => (await lastAgent(page, a.id))?.params)
      .toMatchObject({ reads: "ai", code: "return $col('Tareas').find({ hecha: false });" });
  });
  test("AU-50 · «Reintentar si el modelo falla» of an «Agente» is behind «Añadir opción», 0 when born, and keeps the number typed", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a07");
    await openAgent(page, a);
    await expect(param(page, "retries")).toHaveCount(0);
    expect((await lastAgent(page, a.id))?.params.retries).toBeUndefined();
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Reintentar si el modelo falla" }).click();
    const retries = param(page, "retries").getByRole("spinbutton");
    await expect(retries).toBeVisible();
    await retries.click();
    await page.keyboard.press("Control+a");
    await retries.pressSequentially("2", { delay: 120 });
    await expect.poll(async () => (await lastAgent(page, a.id))?.params.retries).toBe(2);
  });

  test("AU-238 · AU-241 · «Modelo» offers «El de la cuenta», the tags and the models of the step's kind, each tag with the model that would answer; a tag without a model or expired cannot be chosen", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a03");
    await openAgent(page, a);
    const model = param(page, "model").getByRole("combobox", { name: "Modelo" });
    await expect(model.locator("option")).toHaveText([
      "El de la cuenta · claude-ejemplo-grande",
      "Rápido · claude-ejemplo-rapido",
      "Para revisar · Sin modelo",
      "De antes · Caducada",
      "claude-ejemplo-grande",
      "claude-ejemplo-rapido",
      "modelo-abierto",
    ]);
    await expect(model.locator("optgroup")).toHaveCount(2);
    expect(
      await model.locator("optgroup").evaluateAll((g) => g.map((x) => x.getAttribute("label"))),
    ).toEqual(["Etiquetas", "Modelos"]);
    // «Sin modelo» and «Caducada» are there to read, never to choose (AU-241).
    await expect(model.locator('option[value="tag:vacia000000000001"]')).toBeDisabled();
    await expect(model.locator('option[value="tag:vieja000000000001"]')).toBeDisabled();
    // A tag is kept by its id, never by the model it takes now (AU-237).
    await model.selectOption("tag:rapido0000000001");
    await expect
      .poll(async () => (await lastAgent(page, a.id))?.params.model)
      .toBe("tag:rapido0000000001");
    // The choices of its kind of call, asked once when the step opened.
    const asked = (await recorded(page)).requests.filter((r) =>
      r.startsWith("GET api/agent/models/choices"),
    );
    expect(asked).toEqual(["GET api/agent/models/choices?kind=agent"]);
  });

  test("AU-199 · AU-238 · a «Modelo» no longer offered says so in its own list", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a02", [TAREAS()], {
      model: "anthropic:claude-ejemplo-viejo",
    });
    await openAgent(page, a);
    const model = param(page, "model").getByRole("combobox", { name: "Modelo" });
    await expect(model).toHaveValue("anthropic:claude-ejemplo-viejo");
    await expect(model.locator("option:checked")).toHaveText(
      "claude-ejemplo-viejo · no disponible",
    );
  });
});

test.describe("an «Agente»'s connections (F15)", () => {
  test("AU-166 · AU-41 · «Conectar» offers only the collections a model may read and the step does not hold: never «Documentos», which is private; a collection connected only reads, and «Leer» is «No» or «Sí»", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a03");
    await openAgent(page, a);
    await table(page).getByRole("button", { name: "Conectar", exact: true }).click();
    const offered = page.getByRole("menuitem");
    await expect(offered).toHaveText(["Libros", "Eventos"]);
    await expect(offered.filter({ hasText: "Documentos" })).toHaveCount(0);
    await expect(offered.filter({ hasText: "Tareas" })).toHaveCount(0);
    await offered.filter({ hasText: "Eventos" }).click();
    await expect(table(page).locator("tbody tr")).toHaveCount(2);
    await expect
      .poll(() => lastConnection(page, a.id, "eventos"))
      .toEqual({ collection: "eventos", read: {}, create: false, update: false, remove: false });
    const read = page.getByRole("combobox", { name: "Leer · Eventos" });
    await expect(read).toHaveValue("yes");
    await expect(read.locator("option")).toHaveText(["No", "Sí"]);
    await read.selectOption("no");
    await expect.poll(async () => (await lastConnection(page, a.id, "eventos"))?.read).toBe(false);
  });
  test("AU-41 · the whole table fits in the step's view at 1440 px, with every cell saying its most: nothing of it is out of sight to its right (task 251)", async ({
    page,
  }) => {
    const cell = { mode: "ask", limit: 20 };
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a05", [
      TAREAS({ create: cell, update: cell, remove: cell }),
    ]);
    await openAgent(page, a);
    await expect(table(page).getByRole("button", { name: "Desconectar" })).toBeVisible();
    expect(await pastItsBox(page)).toEqual([]);
    await underItsHead(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(cellOf(page, "tareas", "remove")).toBeVisible();
    expect(await pastItsBox(page)).toEqual([]);
    await underItsHead(page);
  });
  test("AU-196 · AU-48 · AU-200 · a write cell taken out of «No» is born with «Como mucho 20» and says it («Preguntar · hasta 20»); its limits open under the row by action, each saved with the draft; the chip and the sentence say «decidido por un modelo»", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a04");
    await openAgent(page, a);
    await page.getByRole("combobox", { name: "Modificar · Tareas" }).selectOption("ask");
    await expect(cellOf(page, "tareas", "update").locator(".auto-conn-use")).toHaveText(
      "5 campos · hasta 20",
    );
    const every = ["titulo", "dia", "inicio", "fin", "hecha"];
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({ mode: "ask", limit: 20, fields: every });
    const sentence = table(page).locator(".auto-conn-sentence");
    await expect(sentence).toHaveText(
      "Puede leer Tareas, y proponer filas nuevas y cambios en Tareas (como mucho 20), lo que decida la IA. No puede eliminar nada.",
    );
    // The row opened: «Leer», «Crear» and «Modificar» each with their own; «Eliminar» at «No» has none.
    const limits = limitsOf(page, "tareas");
    await limits.locator("summary").click();
    await expect(limits.locator(".auto-conn-action-name")).toHaveText([
      "Leer",
      "Crear",
      "Modificar",
    ]);
    const update = limits.locator('.auto-conn-action[data-action="update"]');
    await expect(update.locator('[data-limit="where"]')).toBeVisible();
    const create = limits.locator('.auto-conn-action[data-action="create"]');
    await expect(create.locator('[data-limit="where"]')).toHaveCount(0);
    // «Como mucho» of «Modificar» to 5, and «Hecha» the only field the AI writes; «Día» as an expression: automations-agent.spec.ts.
    await update.getByRole("spinbutton", { name: "Como mucho" }).fill("5");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({ mode: "ask", limit: 5, fields: every });
    for (const f of ["Título", "Día", "Inicio", "Fin"])
      await update.getByRole("combobox", { name: `Modificar · ${f}` }).selectOption("none");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({ mode: "ask", limit: 5, fields: ["hecha"] });
    await expect(cellOf(page, "tareas", "update").locator(".auto-conn-use")).toHaveText(
      "1 campo · hasta 5",
    );
    // A field fixed is the code's, never the AI's: out of `fields`, into `fixed`.
    await update.getByRole("combobox", { name: "Modificar · Hecha" }).selectOption("fixed");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toMatchObject({ mode: "ask", limit: 5, fields: [] });
    // On the canvas, the chip says who decides.
    await view(page).getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(card(page, AGENT_ID).locator(".auto-conn-chip")).toHaveText(
      "TareasLee, crea y modifica · pregunta antes · decidido por un modelo",
    );
  });
  test("AU-200 · AU-166 · «Lo que podrá hacer» of an «Agente» says «decidido por un modelo» and its «Como mucho»; a private collection connected since stops the publish, said by name and to take it out", async ({
    page,
  }) => {
    const a = {
      ...ordering("a_01jx8x0t2v4x6z8b0d2f4h6a05", [
        TAREAS({ remove: { mode: "yes", limit: 20 } }),
        // Made private after it was connected: the server says so at publishing (AU-166).
        { collection: "eventos", read: {}, create: false, update: false, remove: false },
      ]),
      publish: {
        abilities: [
          { collection: "tareas", action: "read", byAgent: true, steps: [AGENT_ID] },
          {
            collection: "tareas",
            action: "create",
            how: "asks",
            byAgent: true,
            steps: [AGENT_ID],
          },
          {
            collection: "tareas",
            action: "remove",
            how: "noAsk",
            byAgent: true,
            outside: true,
            steps: [AGENT_ID],
          },
        ],
        blocks: [
          {
            code: "connection.notAllowed",
            severity: "error",
            step: AGENT_ID,
            param: "connections",
            detail: { collection: "eventos", why: "private" },
          },
        ],
      },
    };
    await openApp(page, "/?still", { automations: [a as never], agent: AGENT(), agenda: true });
    await openCanvas(page, "Ordenar tareas", 2);
    await page.locator(".auto-head").getByRole("button", { name: "Publicar", exact: true }).click();
    const screen = page.locator(".auto-modal");
    await expect(
      screen.getByRole("region", { name: "Lo que podrá hacer" }).locator("li"),
    ).toHaveText([
      "Lee Tareas · decidido por un modelo",
      "Crea filas en Tareas · pregunta · decidido por un modelo · como mucho 20",
      "Elimina filas en Tareas · sin preguntar · decidido por un modelo · como mucho 20 · con datos de fuera",
    ]);
    const bad = screen.getByRole("region", { name: "Antes de publicar" }).locator("li.bad");
    await expect(bad).toHaveCount(1);
    await expect(bad).toContainText("Eventos es privada: quítala de este paso");
    await expect(screen.getByRole("button", { name: "Publicar versión 1" })).toBeDisabled();
  });
});

/** `a` tested, its «Agente» done by another model than its own, whose provider refused the account (A-54). */
const stoodIn = (a: ReturnType<typeof ordering>) =>
  testOf(
    {
      s_inicio: ALL_DONE.s_inicio,
      [AGENT_ID]: {
        rows: {
          "in:main": ALL_DONE.s_inicio.rows["out:main"],
          "out:main": [{ json: { texto: "Ordenadas" }, label: {} }],
        },
        ms: 2100,
        agent: { units: [{ rounds: 1, more: 0, seen: [], lines: [] }] },
        ai: {
          calls: 1,
          models: ["modelo-suplente"],
          ms: 2100,
          cut: 0,
          instead: [{ model: "modelo-suplente", of: "claude-ejemplo-grande", why: "no-credit" }],
        },
      },
    },
    { kept: FIVE_MIN },
    a,
  );

test.describe("«Probar» of an «Agente» (F15)", () => {
  test("AU-54 · AU-57 · its test shows «Lo que hizo» above its answer in «Salida»: its cost first, with the texts it cut, then the lines the engine recorded, as plain text, and «y 12 más»", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a06");
    const answer = [
      {
        json: { texto: "Primero <b>Pagar</b> el [recibo](https://ejemplo.example.com)" },
        label: {},
      },
    ];
    const tested = testOf(
      {
        s_inicio: ALL_DONE.s_inicio,
        [AGENT_ID]: {
          rows: { "in:main": ALL_DONE.s_inicio.rows["out:main"], "out:main": answer },
          ms: 3600,
          agent: {
            units: [
              {
                rounds: 2,
                more: 12,
                seen: [],
                lines: [
                  {
                    op: "find",
                    collection: "tareas",
                    rows: 41,
                    where: [{ field: "hecha", op: "is", value: false }],
                    limit: 200,
                  },
                  { op: "create", collection: "tareas", state: "tested" },
                  { op: "refused", tool: "<b>borrar</b>", why: "otra" },
                ],
              },
            ],
          },
          ai: { calls: 3, models: ["claude-ejemplo-grande"], ms: 3600, cut: 2 },
        },
      },
      { kept: FIVE_MIN },
      a,
    );
    await openAgent(page, tested);
    const did = salida(page).getByRole("region", { name: "Lo que hizo" });
    await expect(did.locator(".auto-did-head")).toHaveText(
      "2 rondas · 3 llamadas al modelo · claude-ejemplo-grande · 3,6 s · recortó 2 textos",
    );
    await expect(did.locator(".auto-did-lines li")).toHaveText([
      "Buscó 41 filas en Tareas · con filtro · hasta 200",
      "Propondría 1 fila nueva en Tareas",
      "Quiso usar «<b>borrar</b>» · no se pudo",
      "y 12 más",
    ]);
    // Text from the model or from outside is painted as text, never as HTML or a link (A-01).
    await expect(view(page).locator(".auto-did b, .auto-did a")).toHaveCount(0);
    await expect(salida(page)).toContainText(
      "Primero <b>Pagar</b> el [recibo](https://ejemplo.example.com)",
    );
    await expect(salida(page).locator("b, a[href*='ejemplo']")).toHaveCount(0);
    // Above its answer.
    const didBox = await did.boundingBox();
    const out = await salida(page)
      .getByText(/^Primero/)
      .first()
      .boundingBox();
    expect(didBox && out && didBox.y + didBox.height <= out.y).toBe(true);
  });
  test("AU-54 · «Lo que hizo» of a step that another model did says which one, the step's own and why (A-54)", async ({
    page,
  }) => {
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a07");
    const tested = stoodIn(a);
    await openAgent(page, tested);
    const did = salida(page).getByRole("region", { name: "Lo que hizo" });
    await expect(did.locator(".auto-did-head")).toHaveText(
      "1 ronda · 1 llamada al modelo · modelo-suplente (en lugar de claude-ejemplo-grande: la cuenta del proveedor no tiene saldo) · 2,1 s",
    );
  });
  test("AU-55 · AU-206 · beside «Se ejecuta» it says the rows of its last test and the run's limit of calls, red when «Una vez por fila» cannot reach them, and only the limit before a test", async ({
    page,
  }) => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      json: { titulo: `Tarea ${i + 1}` },
      label: {},
    }));
    const tested = testOf(
      {
        s_inicio: ALL_DONE.s_inicio,
        [AGENT_ID]: { rows: { "in:main": rows, "out:main": rows }, ms: 900 },
      },
      { kept: FIVE_MIN },
      ordering("a_01jx8x0t2v4x6z8b0d2f4h6a07", [TAREAS()], { mode: "perRow" }),
    );
    await openAgent(page, tested);
    const cost = param(page, "mode").locator(".auto-param-cost");
    await expect(cost).toHaveText(
      "Llegaron 101 filas en la última prueba · hasta 100 llamadas a modelos por ejecución",
    );
    await expect(cost).toHaveClass(/\bover\b/);
    // Once with all its rows it is one unit of work: the same line, not red.
    await param(page, "mode").getByRole("combobox").selectOption("all");
    await expect(cost).not.toHaveClass(/\bover\b/);
  });
  test("AU-55 · before any test, beside «Se ejecuta» only the limit of calls", async ({ page }) => {
    await openAgent(page, ordering("a_01jx8x0t2v4x6z8b0d2f4h6a08"));
    await expect(param(page, "mode").locator(".auto-param-cost")).toHaveText(
      "Hasta 100 llamadas a modelos por ejecución",
    );
  });
});

test.describe("an «Agente» on the phone (F15)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-74 · AU-50 · on the phone an «Agente» is there to read: «Modelo» and its cells cannot be changed, there is no «Conectar» nor «Desconectar», and no draft is saved", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a07");
    await openApp(page, "/?still", { automations: [a as never], agent: AGENT(), agenda: true });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText("Ordenar tareas", { exact: true }).first().tap();
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await card(page, AGENT_ID).tap();
    await expect(view(page)).toHaveAttribute("data-step", AGENT_ID);
    await expect(view(page)).toHaveClass(/\bphone\b/);
    await expect(param(page, "model").getByRole("combobox")).toBeDisabled();
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
    for (const c of await table(page).getByRole("combobox").all()) await expect(c).toBeDisabled();
    expect(await pastItsBox(page)).toEqual([]);
    await underItsHead(page);
    await expect(view(page).getByRole("button", { name: "Conectar", exact: true })).toHaveCount(0);
    await expect(view(page).getByRole("button", { name: "Desconectar" })).toHaveCount(0);
    await limitsOf(page, "tareas").locator("summary").tap();
    for (const c of await limitsOf(page, "tareas").locator("select, input").all())
      await expect(c).toBeDisabled();
    expect(await drafts(page, a.id)).toEqual([]);
  });
  test("AU-54 · «Lo que hizo» of a step that another model did (A-54) is read whole at a phone's width, in English", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", {
      language: "en",
      automations: [stoodIn(ordering("a_01jx8x0t2v4x6z8b0d2f4h6a09")) as never],
      agent: AGENT(),
      agenda: true,
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText("Ordenar tareas", { exact: true }).first().tap();
    await card(page, AGENT_ID).tap();
    await view(page).getByRole("tab", { name: "Output" }).tap();
    const head = view(page).locator(".auto-did-head");
    await expect(head).toContainText(
      "modelo-suplente (in place of claude-ejemplo-grande: the provider's account has no credit)",
    );
    await head.scrollIntoViewIfNeeded();
    const box = await head.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
    expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
});

test.describe("an «Agente» at volume (F15)", () => {
  test("AU-50 · A-15 · with 200 automations in the list, an «Agente»'s view opens at once and a cell changed is drawn at once", async ({
    page,
  }, info) => {
    const many = Array.from({ length: 199 }, (_, i) => ({
      ...TESTED,
      id: `a_01jx8x0t2v4x6z8b0d2f4m${String(i).padStart(4, "0")}`,
      name: `Revisar ${i + 1}`,
    }));
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h6a08", [
      TAREAS(),
      { collection: "libros", read: {}, create: false, update: false, remove: false },
    ]);
    await openApp(page, "/?still", {
      automations: [a as never, ...(many as never[])],
      agent: AGENT(),
      agenda: true,
    });
    await openCanvas(page, "Ordenar tareas", 2);
    await card(page, AGENT_ID).click();
    const pressed = clock();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () =>
        document.querySelector(".auto-view")?.getAttribute("data-step") === "s_01janalista" &&
        document.querySelectorAll(".auto-conn-table tbody tr").length === 2,
      null,
      { polling: "raf" },
    );
    const opening = clock() - pressed;
    const changed = clock();
    await page.getByRole("combobox", { name: "Eliminar · Libros" }).selectOption("ask");
    await page.waitForFunction(
      () =>
        document.querySelector('tr[data-collection="libros"] [data-action="remove"] .auto-conn-use')
          ?.textContent === "hasta 20",
      null,
      { polling: "raf" },
    );
    const drawn = clock() - changed;
    info.annotations.push({
      type: "A-15",
      description: `200 automations: an «Agente»'s view opened in ${opening.toFixed(0)} ms; a cell changed drawn in ${drawn.toFixed(0)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // Measured here (2026-11-18, headless Chrome, on the clock): opened in 49 ms from the key, a cell drawn in 20 ms.
    // The view reads no rows: «Conectar» lists the collections, «Modelo» the account's choices and «Lo que hizo» at
    // most 20 units (connections.test.ts times it over 5,000). The margins are for CI, as a step's view among 200.
    under(opening, 400, "clock", "opening an «Agente»'s view among 200 automations");
    under(drawn, 120, "clock", "drawing a cell of an «Agente» changed among 200 automations");
  });
});

/** A value that looks like HTML, Markdown and a link: read letter by letter wherever it is painted (A-01). */
const LOOKS_LIKE_MARKUP =
  '<img src=x onerror="window.__pwned=1"> **negrita** [enlace](https://ejemplo.example.com/x)';
const LABEL = { integrity: "own", sensitivity: "personal" };
const HOUR = 3_600_000;
const ASK_ID = "s_01jpreguntar";
const NOTIFY_ID = "s_01javisar";
const REPLY_ID = "s_01jresponder";
/** «Archivar leídos»: a trigger, a «Preguntar» «Sí o no», an «Avisar» and a «Responder», in a line. */
const archiving = (id: string, test: Record<string, unknown>) => ({
  id,
  name: "Archivar leídos",
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step(ASK_ID, "Preguntar", "ask", { question: "¿Archivo los leídos?", answer: "yesNo" }),
    step(NOTIFY_ID, "Avisar", "notify", { text: "Archivados" }),
    step(REPLY_ID, "Responder", "reply", { text: "Hecho" }),
  ],
  arrows: [arrow("s_inicio", ASK_ID), arrow(ASK_ID, NOTIFY_ID), arrow(NOTIFY_ID, REPLY_ID)],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: ASK_ID, x: 300, y: 0 },
    { step: NOTIFY_ID, x: 600, y: 0 },
    { step: REPLY_ID, x: 900, y: 0 },
  ],
  test,
});
/** The «Preguntar»'s question while its test waits, until `until`; `ended` once it ended. */
const askOf = (until: number, ended?: "answered" | "noAnswer") => ({
  answer: "yesNo",
  mode: "all",
  questions: [{ text: LOOKS_LIKE_MARKUP, label: LABEL }],
  until,
  ...(ended ? { ended } : {}),
});
/** A test that waits at the «Preguntar» and, answered, goes on as `then` says. */
const waitingTest = (until: number, then: Record<string, unknown>) => ({
  state: "waiting",
  steps: {
    s_inicio: { out: { main: 1 } },
    [ASK_ID]: { state: "waiting", in: { main: 1 }, out: {}, ask: askOf(until) },
  },
  answered: then,
});
/** What the answered test gives: two notices (the second groups 12 more) and its answer, both looking like markup. */
const ANSWERED = (until: number) => ({
  state: "done",
  steps: {
    [ASK_ID]: { in: { main: 1 }, out: { main: 1 }, ask: askOf(until, "answered") },
    [NOTIFY_ID]: {
      in: { main: 1 },
      out: { main: 1 },
      notices: {
        notices: [
          {
            automation: "a_01jx8x0t2v4x6z8b0d2f4h6p01",
            step: NOTIFY_ID,
            text: "Archivados <b>3</b>",
            label: LABEL,
            where: "desktop",
          },
          {
            automation: "a_01jx8x0t2v4x6z8b0d2f4h6p01",
            step: NOTIFY_ID,
            text: "",
            label: LABEL,
            where: "desktop",
            more: 12,
          },
        ],
        sent: false,
      },
    },
    [REPLY_ID]: { in: { main: 1 }, out: { main: 1 } },
  },
  reply: { step: REPLY_ID, text: LOOKS_LIKE_MARKUP, label: LABEL },
});
const testBar = (page: Page) => page.locator(".auto-test-bar");
const askPanel = (page: Page) => testBar(page).getByRole("region", { name: "Pregunta" });
/** Every body «Probar» sent, as the mock received them. */
const testBodies = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __autoTests?: string[] }).__autoTests ?? []).map(
      (b) => JSON.parse(b) as Record<string, unknown>,
    ),
  );
/** A question of an automation's «Preguntar» in the Bandeja, as `GET api/agent/requests` gives it. */
const automationAsk = (
  id: string,
  control: "yesno" | "several" | "number" | "date",
  prompt: string,
  more: Record<string, unknown> = {},
  options: string[] = [],
) => ({
  id,
  run: `r_${id}`,
  view: {
    kind: "ask",
    id,
    control,
    prompt: { t: "v", value: prompt, ...LABEL },
    options: options.map((o) => ({ t: "v", value: o, ...LABEL })),
    automation: {
      automation: "a_01jx8x0t2v4x6z8b0d2f4h6p01",
      run: `r_${id}`,
      step: ASK_ID,
      i: 0,
      answer: control === "yesno" ? "yesNo" : control,
    },
  },
  created: Date.now() - HOUR,
  expires: Date.now() + 3 * 24 * HOUR,
  about: null,
  open: null,
  automation: { id: "a_01jx8x0t2v4x6z8b0d2f4h6p01", name: "Archivar <i>leídos</i>" },
  ...more,
});
const ANSWER_DONE = { run: "r_x", status: "done", replies: [], proposals: [], notices: [] };
/** Rows of years and amounts, both numbers, into a «Responder»; its two fields come from the trigger's. */
const yearly = () => ({
  id: "a_01jx8x0t2v4x6z8b0d2f4h6p02",
  name: "Gasto por año",
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", {
      fields: [
        { key: "f_01janio", name: "Año", type: "number" },
        { key: "f_01jimporte", name: "Importe", type: "number" },
      ],
    }),
    step(REPLY_ID, "Responder", "reply", { text: "Por año" }),
  ],
  arrows: [arrow("s_inicio", REPLY_ID)],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: REPLY_ID, x: 300, y: 0 },
  ],
});

test.describe("the steps that talk to him (F15, P2)", () => {
  test("AU-125 · a «Preguntar» of a run waits as a card in the Bandeja that names its automation, painted as plain text; «Sí o no» and «Varias opciones» send their answer; a device the server says may not answer (`mayAnswer`) gets neither its controls nor «Descartar», and the reason", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [
          {
            requests: [
              automationAsk("q_01jsino", "yesno", LOOKS_LIKE_MARKUP),
              automationAsk("q_01jvarios", "several", "¿Cuáles archivo?", {}, [
                "Rayuela",
                "Ficciones",
                "Pedro Páramo",
              ]),
              automationAsk("q_01jcompartido", "yesno", "¿Sigo?", { mayAnswer: false }),
            ],
          },
        ],
        "POST api/agent/requests/:id/answer": [ANSWER_DONE, ANSWER_DONE],
      },
    });
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    const panel = page.locator(".inbox-panel");
    const cards = panel.locator(".request-card");
    await expect(cards).toHaveCount(3);
    const yesNo = cards.first();
    // His words and the automation's name, letter by letter: never HTML, Markdown or a link (A-01).
    await expect(yesNo.locator(".request-prompt")).toHaveText(LOOKS_LIKE_MARKUP);
    await expect(yesNo).toContainText("De «Archivar <i>leídos</i>»");
    await expect(yesNo.locator("img, a, i, strong")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
    await yesNo.getByRole("button", { name: "Sí", exact: true }).click();
    await expect(cards).toHaveCount(2);
    const several = cards.first();
    await several.getByRole("button", { name: "Rayuela" }).click();
    await several.getByRole("button", { name: "Pedro Páramo" }).click();
    await several.getByRole("button", { name: "Enviar" }).click();
    await expect(cards).toHaveCount(1);
    // The server says this device may not answer (decision 26: its step asks for a personal one): read-only, with the
    // reason, since putting it away follows the same rule.
    const shared = cards.first();
    await expect(shared.locator(".request-prompt")).toHaveText("¿Sigo?");
    await expect(shared).toContainText("Solo desde un dispositivo personal");
    await expect(shared.getByRole("button")).toHaveCount(0);
    const sent = await page.evaluate(() =>
      ((window as unknown as { __requests?: string[] }).__requests ?? []).filter((r) =>
        r.startsWith("POST api/agent/requests/"),
      ),
    );
    expect(sent).toEqual([
      'POST api/agent/requests/q_01jsino/answer {"yes":true}',
      'POST api/agent/requests/q_01jvarios/answer {"choices":[0,2]}',
    ]);
  });

  test("AU-222 · a «Preguntar» of «Un número» or «Una fecha» waits in the Bandeja with its own control: a number as he writes it (words say «Número no válido» and send nothing), a civil day", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [
          {
            requests: [
              automationAsk("q_01jnumero", "number", "¿Cuánto fue la factura?"),
              automationAsk("q_01jfecha", "date", "¿Qué día vence?"),
            ],
          },
        ],
        "POST api/agent/requests/:id/answer": [ANSWER_DONE, ANSWER_DONE],
      },
    });
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    const cards = page.locator(".inbox-panel .request-card");
    await expect(cards).toHaveCount(2);
    const number = cards.first().getByRole("textbox", { name: "Número" });
    await number.pressSequentially("ochenta", { delay: 40 });
    await number.press("Enter");
    await expect(cards.first().locator(".turn-error")).toHaveText("Número no válido");
    await number.fill("");
    await number.pressSequentially("84,50", { delay: 40 });
    await number.press("Enter");
    await expect(cards).toHaveCount(1);
    await cards.first().getByLabel("Fecha").fill("2026-12-15");
    await cards.first().getByRole("button", { name: "Enviar" }).click();
    await expect(cards).toHaveCount(0);
    const sent = await page.evaluate(() =>
      ((window as unknown as { __requests?: string[] }).__requests ?? []).filter((r) =>
        r.startsWith("POST api/agent/requests/"),
      ),
    );
    expect(sent).toEqual([
      'POST api/agent/requests/q_01jnumero/answer {"number":84.5}',
      'POST api/agent/requests/q_01jfecha/answer {"date":"2026-12-15"}',
    ]);
  });

  test("AU-125 · A-15 · 200 questions of 200 automations in the Bandeja open at once, each naming its automation", async ({
    page,
  }, info) => {
    const many = Array.from({ length: 200 }, (_, i) => {
      const id = `q_01jvol${String(i).padStart(4, "0")}`;
      return automationAsk(
        id,
        i % 2 ? "yesno" : "several",
        `¿Archivo el libro ${i + 1}?`,
        {
          automation: {
            id: `a_01jx8x0t2v4x6z8b0d2f4v${String(i).padStart(4, "0")}`,
            name: `Archivar ${i + 1}`,
          },
        },
        i % 2 ? [] : ["Rayuela", "Ficciones", "Pedro Páramo"],
      );
    });
    await openApp(page, "/?still", {
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: many }],
      },
    });
    const top = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
    await expect(top).toHaveText("Bandeja (200)");
    const pressed = clock();
    await top.click();
    await page.waitForFunction(
      () => document.querySelectorAll(".inbox-panel .request-card").length === 200,
      null,
      { polling: "raf" },
    );
    const opened = clock() - pressed;
    await expect(page.locator(".inbox-panel .request-card").last()).toContainText(
      "De «Archivar 200»",
    );
    info.annotations.push({
      type: "A-15",
      description: `200 automation questions in the Bandeja: drawn in ${opened.toFixed(0)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // The margin is for CI: the cards are the Bandeja's own, with one line more each.
    under(opened, 1_500, "clock", "opening the Bandeja with 200 automation questions");
  });

  test("AU-203 · AU-201 · AU-202 · «Probar» that reaches a «Preguntar» asks in its own panel, never in the Bandeja; «Enviar» goes on with the answer, and SALIDA says what «Avisar» would send and the answer of «Responder», as plain text", async ({
    page,
  }) => {
    const until = Date.now() + 24 * HOUR;
    const a = archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", waitingTest(until, ANSWERED(until)));
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await testBar(page).locator(".auto-test-go").click();
    await expect(testBar(page).locator(".auto-log-line")).toHaveText("Esperando respuesta");
    const ask = askPanel(page);
    await expect(ask.locator(".auto-ask-text")).toHaveText(LOOKS_LIKE_MARKUP);
    await expect(ask.locator("img, a, strong")).toHaveCount(0);
    await expect(ask.locator(".auto-ask-until")).toContainText("hasta");
    // Not in the Bandeja: a test's question is the editor's own.
    await expect(page.locator(".topbar").getByRole("button", { name: /^Bandeja/ })).toHaveText(
      "Bandeja",
    );
    const send = ask.getByRole("button", { name: "Enviar" });
    await expect(send).toBeDisabled();
    await ask.getByRole("button", { name: "Sí", exact: true }).click();
    await send.click();
    await expect(testBar(page).locator(".auto-log-line")).toHaveText(
      "Prueba completada · no avisó ni guardó",
    );
    await expect(askPanel(page)).toHaveCount(0);
    const bodies = await testBodies(page);
    expect(bodies.at(-1)).toEqual({
      trigger: "",
      fields: {},
      answers: { [ASK_ID]: [{ yes: true }] },
    });
    // «Avisar»: what it would send and where; the notice that groups the rest says how many.
    await openStep(page, NOTIFY_ID);
    await expect(salida(page).locator(".auto-people .auto-did-title")).toHaveText("Avisaría");
    await expect(salida(page).locator(".auto-people li")).toHaveText([
      "Archivados <b>3</b> · ordenador",
      "y 12 más · ordenador",
    ]);
    await page.keyboard.press("Escape");
    // «Responder»: the test's answer, whole, as text.
    await openStep(page, REPLY_ID);
    await expect(salida(page).locator(".auto-people-reply")).toHaveText(LOOKS_LIKE_MARKUP);
    await expect(salida(page).locator(".auto-people img, .auto-people a")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openStep(page, ASK_ID);
    await expect(salida(page).locator(".auto-people .auto-did-head")).toHaveText("Respondida");
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
  });

  test("AU-201 · an «Avisar» whose text came out empty says so: «Sin aviso» in SALIDA, «Aviso vacío» in «Ejecuciones» and never «Completada»; on the phone in English too (task 356)", async ({
    page,
  }) => {
    const until = Date.now() + 24 * HOUR;
    const answered = ANSWERED(until);
    const silent = {
      ...answered,
      steps: {
        ...answered.steps,
        [NOTIFY_ID]: {
          in: { main: 1 },
          out: { main: 1 },
          notices: { notices: [], sent: false, empty: 1 },
        },
      },
    };
    const a = {
      ...archiving("a_01jx8x0t2v4x6z8b0d2f4h6p03", waitingTest(until, silent)),
      runs: [
        {
          id: "r_01jvacio",
          at: Date.now() - HOUR,
          version: 1,
          state: "done",
          ms: 600,
          line: { writes: [], asked: [], outside: false, noText: true },
        },
      ],
    };
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await testBar(page).locator(".auto-test-go").click();
    await askPanel(page).getByRole("button", { name: "Sin respuesta" }).click();
    await openStep(page, NOTIFY_ID);
    await expect(salida(page).locator(".auto-people .auto-did-title")).toHaveText("Sin aviso");
    await expect(salida(page).locator(".auto-people li")).toHaveText(["Texto vacío"]);
    await page.keyboard.press("Escape");
    const runs = page.locator(".auto-runs-item");
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    await expect(runs.first()).toContainText("Aviso vacío · 0,6 s");
    await expect(runs.first()).not.toContainText("Completada");

    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", {
      language: "en",
      automations: [a as never],
      agent: BEFORE(),
      agenda: true,
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .click();
    await page.locator(".m-item-main", { hasText: "Automations" }).click();
    await page.getByText("Archivar leídos", { exact: true }).first().click();
    await page.getByRole("tab", { name: "Runs" }).click();
    await expect(runs.first()).toContainText("Empty notice");
    const box = await runs.first().boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  });

  test("AU-203 · «Sin respuesta» answers every question with nothing, and a test the server no longer has says «Prueba caducada»", async ({
    page,
  }) => {
    const until = Date.now() + 24 * HOUR;
    const gone = archiving(
      "a_01jx8x0t2v4x6z8b0d2f4h6p01",
      waitingTest(until, { steps: {}, expired: true }),
    );
    await openApp(page, "/?still", { automations: [gone as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await testBar(page).locator(".auto-test-go").click();
    await askPanel(page).getByRole("button", { name: "Sin respuesta" }).click();
    await expect(page.locator(".toast")).toContainText("Prueba caducada");
    expect((await testBodies(page)).at(-1)).toEqual({
      trigger: "",
      fields: {},
      answers: { [ASK_ID]: [null] },
    });
  });

  test("AU-125 · «Opciones» of a «Preguntar» shows only for «Una opción» and «Varias opciones», one line each with «Borrar», «Añadir» below, saved as a list of texts", async ({
    page,
  }) => {
    const a = archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} });
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await openStep(page, ASK_ID);
    await expect(param(page, "options")).toHaveCount(0);
    await param(page, "answer").getByRole("combobox").selectOption({ label: "Una opción" });
    const options = param(page, "options");
    await expect(options).toBeVisible();
    await options.getByRole("button", { name: "Añadir" }).click();
    await options
      .getByRole("textbox", { name: "Opción 1" })
      .pressSequentially("Leído", { delay: 30 });
    await options.getByRole("button", { name: "Añadir" }).click();
    await options
      .getByRole("textbox", { name: "Opción 2" })
      .pressSequentially("Pendiente", { delay: 30 });
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === ASK_ID)?.params;
      })
      .toMatchObject({ answer: "one", options: ["Leído", "Pendiente"] });
    await options.getByRole("button", { name: "Borrar: Opción 1" }).click();
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === ASK_ID)?.params.options;
      })
      .toEqual(["Pendiente"]);
    // Changed to «Texto», the options go with it: left in the draft, it could not be published (AU-126, task 234).
    await param(page, "answer").getByRole("combobox").selectOption({ label: "Texto" });
    await expect(options).toHaveCount(0);
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === ASK_ID)?.params;
      })
      .toEqual({ question: "¿Archivo los leídos?", answer: "text" });
  });

  test("AU-222 · «Se ve como: Gráfica» asks under it for «Etiqueta» and «Valor» among the fields that arrive, by name; not chosen they say «Primer texto» and «Primer número», and they go with «Gráfica»", async ({
    page,
  }) => {
    const a = yearly();
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Gasto por año", 2);
    await openStep(page, REPLY_ID);
    await expect(param(page, "label")).toHaveCount(0);
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Se ve como" }).click();
    const as = param(page, "as").getByRole("combobox");
    await as.selectOption({ label: "Gráfica" });
    const label = view(page).getByRole("combobox", { name: "Etiqueta" });
    const value = view(page).getByRole("combobox", { name: "Valor" });
    await expect(label.locator("option")).toHaveText(["Primer texto", "Año", "Importe"]);
    await expect(value.locator("option")).toHaveText(["Primer número", "Año", "Importe"]);
    // From the keyboard: Tab goes from «Etiqueta» to «Valor».
    await label.focus();
    await label.selectOption({ label: "Año" });
    await page.keyboard.press("Tab");
    await expect(value).toBeFocused();
    await value.selectOption({ label: "Importe" });
    const saved = async () => {
      const last = (await drafts(page, a.id)).at(-1);
      return last?.steps.find((x) => x.id === REPLY_ID)?.params;
    };
    await expect
      .poll(saved)
      .toEqual({ text: "Por año", as: "chart", label: "f_01janio", value: "f_01jimporte" });
    // Esc leaves the field and the next closes the step; opened again, both are there.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(view(page)).toHaveCount(0);
    await openStep(page, REPLY_ID);
    await expect(label).toHaveValue("f_01janio");
    await expect(value).toHaveValue("f_01jimporte");
    await as.selectOption({ label: "Tabla" });
    await expect(label).toHaveCount(0);
    await expect.poll(saved).toEqual({ text: "Por año", as: "table" });
    // «Deshacer» brings the chart back with its two fields.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    await expect
      .poll(saved)
      .toEqual({ text: "Por año", as: "chart", label: "f_01janio", value: "f_01jimporte" });
  });

  test("AU-222 · where the draft does not know the fields that arrive, «Etiqueta» and «Valor» take a field's key in a line that says «Primer texto» and «Primer número» while empty", async ({
    page,
  }) => {
    const a = yearly();
    a.steps[0] = step("s_inicio", "Disparado por el usuario", "manual");
    a.steps[1] = step(REPLY_ID, "Responder", "reply", { text: "Por año", as: "chart" });
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Gasto por año", 2);
    await openStep(page, REPLY_ID);
    const label = view(page).getByRole("textbox", { name: "Etiqueta" });
    await expect(label).toHaveAttribute("placeholder", "Primer texto");
    await expect(view(page).getByRole("textbox", { name: "Valor" })).toHaveAttribute(
      "placeholder",
      "Primer número",
    );
    await label.pressSequentially("anio", { delay: 30 });
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === REPLY_ID)?.params;
      })
      .toEqual({ text: "Por año", as: "chart", label: "anio" });
  });

  test("AU-203 · a card of a cancelled run says «Pregunta cancelada» when answered, an expired one «Pregunta caducada», and either leaves the list", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [
          {
            requests: [
              automationAsk("q_01jcancelada", "yesno", "¿Archivo este?", { mayAnswer: true }),
              automationAsk("q_01jcaducada", "yesno", "¿Y este otro?", { mayAnswer: true }),
            ],
          },
        ],
        "POST api/agent/requests/:id/answer": [
          { ...ANSWER_DONE, run: null, error: "run-cancelled" },
          { ...ANSWER_DONE, run: null, error: "run-expired" },
        ],
      },
    });
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    const cards = page.locator(".inbox-panel .request-card");
    await expect(cards).toHaveCount(2);
    await cards.first().getByRole("button", { name: "Sí", exact: true }).click();
    await expect(cards.first().getByRole("alert")).toContainText("Pregunta cancelada");
    await cards.nth(1).getByRole("button", { name: "No", exact: true }).click();
    await expect(cards.nth(1).getByRole("alert")).toContainText("Pregunta caducada");
    await cards.first().getByRole("button", { name: "Quitar" }).click();
    await expect(cards).toHaveCount(1);
  });

  test("AU-125 · «Solo desde un dispositivo personal» of a «Preguntar» is behind «Añadir opción», off when born, and on once added", async ({
    page,
  }) => {
    const a = archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} });
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await openStep(page, ASK_ID);
    await expect(param(page, "personal")).toHaveCount(0);
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Solo desde un dispositivo personal" }).click();
    await expect(param(page, "personal").getByRole("checkbox")).toBeChecked();
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === ASK_ID)?.params.personal;
      })
      .toBe(true);
  });

  test("AU-201 · AU-125 · «Se ejecuta» and «Dónde» of an «Avisar» are behind «Añadir opción»: «Una vez con todas las filas» and «Ordenador y móvil» when born, «Una vez por fila» and «Solo móvil» saved once chosen", async ({
    page,
  }) => {
    const a = archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} });
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await openStep(page, NOTIFY_ID);
    await expect(param(page, "mode")).toHaveCount(0);
    await expect(param(page, "where")).toHaveCount(0);
    const add = view(page).getByRole("button", { name: "Añadir opción" });
    await add.click();
    await page.getByRole("menuitem", { name: "Se ejecuta" }).click();
    const mode = param(page, "mode").getByRole("combobox");
    await expect(mode.locator("option:checked")).toHaveText("Una vez con todas las filas");
    await mode.selectOption({ label: "Una vez por fila" });
    await add.click();
    await page.getByRole("menuitem", { name: "Dónde" }).click();
    const where = param(page, "where").getByRole("combobox");
    await expect(where.locator("option:checked")).toHaveText("Ordenador y móvil");
    await where.selectOption({ label: "Solo móvil" });
    await expect
      .poll(async () => {
        const last = (await drafts(page, a.id)).at(-1);
        return last?.steps.find((x) => x.id === NOTIFY_ID)?.params;
      })
      .toMatchObject({ mode: "perRow", where: "phone" });
  });

  test("AU-203 · a run that waits for an answer says until when in «Ejecuciones», at the device's zone, and is not a failure", async ({
    page,
  }) => {
    const now = Date.now();
    const runs = withRuns(now);
    const waiting = {
      ...runs,
      runs: [
        {
          id: "r_01jespera",
          at: now - HOUR / 2,
          version: 2,
          state: "waiting",
          until: now + 20 * HOUR,
        },
        ...runs.runs,
      ],
    };
    await openApp(page, "/?still", { automations: [waiting as never], agent: BEFORE() });
    await openCanvas(page, TESTED.name, TESTED.steps.length);
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    const first = page.locator(".auto-runs-item").first();
    await expect(first).toContainText(
      /Esperando respuesta · hasta \d{1,2} \S+,? \d{4},? \d{2}:\d{2}/,
    );
    await expect(first.locator(".bad")).toHaveCount(0);
  });

  test("AU-248 · AU-246 · «Avisar» and «Preguntar» are one step with «Acción»: changing it keeps the text and «Por dónde», a closed list of «Notificación» and «Bandeja» painted as boxes, one at least, born with the notification for «Avisar» and both for «Preguntar»", async ({
    page,
  }) => {
    const a = archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} });
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    const stepOf = async (id: string) =>
      (await drafts(page, a.id)).at(-1)?.steps.find((x) => x.id === id);
    // «Preguntar» is born with both, and its first view is the action, the question, «Por dónde», the answer and the
    // days of wait.
    await openStep(page, ASK_ID);
    await expect(view(page).locator(".auto-param")).toHaveCount(5);
    const askVia = param(page, "via");
    await expect(askVia.getByRole("checkbox", { name: "Notificación" })).toBeChecked();
    await expect(askVia.getByRole("checkbox", { name: "Bandeja" })).toBeChecked();
    await page.keyboard.press("Escape");
    // «Avisar» is born with the notification alone, and the last box ticked cannot be unticked.
    await openStep(page, NOTIFY_ID);
    await expect(view(page).locator(".auto-param")).toHaveCount(3);
    const action = param(page, "action").getByRole("combobox");
    await expect(action.locator("option:checked")).toHaveText("Avisar");
    await expect(action.locator("option")).toHaveText(["Avisar", "Preguntar"]);
    const via = param(page, "via");
    const notification = via.getByRole("checkbox", { name: "Notificación" });
    const inbox = via.getByRole("checkbox", { name: "Bandeja" });
    await expect(notification).toBeChecked();
    await expect(notification).toBeDisabled();
    await expect(inbox).not.toBeChecked();
    await inbox.check();
    await expect
      .poll(async () => (await stepOf(NOTIFY_ID))?.params.via)
      .toEqual(["notification", "inbox"]);
    // «Acción»: the step becomes a «Preguntar» with its text as the question and the same «Por dónde».
    await action.selectOption({ label: "Preguntar" });
    await expect
      .poll(async () => {
        const s = await stepOf(NOTIFY_ID);
        return s && { type: s.type, name: s.name, params: s.params };
      })
      .toEqual({
        type: "ask",
        name: "Preguntar 2",
        params: { question: "Archivados", via: ["notification", "inbox"] },
      });
    await expect(view(page).locator(".auto-param")).toHaveCount(5);
    await expect(param(page, "answer")).toBeVisible();
    await expect(param(page, "waitDays")).toBeVisible();
    await notification.uncheck();
    await expect(inbox).toBeDisabled();
    await expect.poll(async () => (await stepOf(NOTIFY_ID))?.params.via).toEqual(["inbox"]);
    // And back to «Avisar»: what only a question has goes, named.
    await action.selectOption({ label: "Avisar" });
    await expect
      .poll(async () => {
        const s = await stepOf(NOTIFY_ID);
        return s && { type: s.type, params: s.params };
      })
      .toEqual({ type: "notify", params: { text: "Archivados", via: ["inbox"] } });
    await expect(view(page).locator(".auto-param")).toHaveCount(3);
  });

  test("AU-246 · A-15 · an «Avisar» with «Bandeja» leaves a card with its text, its automation and only «Descartar», painted as plain text; 200 of them open at once", async ({
    page,
  }, info) => {
    const notice = (i: number, text: string) => {
      const id = `q_01javiso${String(i).padStart(4, "0")}`;
      return {
        id,
        run: `r_${id}`,
        view: {
          kind: "notice",
          id,
          prompt: { t: "v", value: text, ...LABEL },
          automation: {
            automation: `a_01jx8x0t2v4x6z8b0d2f4v${String(i).padStart(4, "0")}`,
            run: `r_${id}`,
            step: NOTIFY_ID,
          },
        },
        created: Date.now() - HOUR,
        expires: Date.now() + 30 * 24 * HOUR,
        about: null,
        open: null,
        automation: {
          id: `a_01jx8x0t2v4x6z8b0d2f4v${String(i).padStart(4, "0")}`,
          name: i === 0 ? "Archivar <i>leídos</i>" : `Archivar ${i + 1}`,
        },
      };
    };
    const many = Array.from({ length: 200 }, (_, i) =>
      notice(i, i === 0 ? LOOKS_LIKE_MARKUP : `Archivados ${i + 1}`),
    );
    await openApp(page, "/?still", {
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: many }],
        "POST api/agent/requests/:id/dismiss": [{ dismissed: true }],
      },
    });
    const top = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
    await expect(top).toHaveText("Bandeja (200)");
    const pressed = clock();
    await top.click();
    await page.waitForFunction(
      () => document.querySelectorAll(".inbox-panel .notice-card").length === 200,
      null,
      { polling: "raf" },
    );
    const opened = clock() - pressed;
    info.annotations.push({
      type: "A-15",
      description: `200 automation notices in the Bandeja: drawn in ${opened.toFixed(0)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    const cards = page.locator(".inbox-panel .notice-card");
    const first = cards.first();
    await expect(first.locator(".inbox-kind")).toHaveText("Aviso");
    await expect(first.locator(".request-prompt")).toHaveText(LOOKS_LIKE_MARKUP);
    await expect(first).toContainText("De «Archivar <i>leídos</i>»");
    await expect(first.locator("img, a, i, strong")).toHaveCount(0);
    // Nothing to answer: «Descartar» alone.
    await expect(first.getByRole("button")).toHaveText(["Descartar"]);
    await first.getByRole("button", { name: "Descartar" }).click();
    await expect(cards).toHaveCount(199);
    const sent = await page.evaluate(() =>
      ((window as unknown as { __requests?: string[] }).__requests ?? []).filter((r) =>
        r.startsWith("POST api/agent/requests/"),
      ),
    );
    expect(sent.map((r) => r.split(" ").slice(0, 2).join(" "))).toEqual([
      "POST api/agent/requests/q_01javiso0000/dismiss",
    ]);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
    // The margin is for CI, as the 200 questions': a notice card is lighter than a question's.
    under(opened, 1_500, "clock", "opening the Bandeja with 200 automation notices");
  });

  test("AU-247 · A-15 · a waiting run's questions are answered from its run in «Ejecuciones», one at a time, as plain text; a run the server says this device may not answer shows them with the reason and no controls", async ({
    page,
  }, info) => {
    const now = Date.now();
    const questions = Array.from({ length: 20 }, (_, i) => ({
      text: i === 0 ? LOOKS_LIKE_MARKUP : `¿Archivo el libro ${i + 1}?`,
      options: [],
      answered: false,
    }));
    const a = {
      ...archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} }),
      published: { versions: 1 },
      runs: [
        {
          id: "r_01jespera",
          at: now - HOUR / 2,
          version: 1,
          state: "waiting",
          until: now + 20 * HOUR,
          steps: {
            s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
            [ASK_ID]: { state: "waiting", in: { main: 20 }, out: {}, ms: 10 },
          },
          asks: [
            { step: ASK_ID, answer: "yesNo", until: now + 20 * HOUR, mayAnswer: true, questions },
          ],
        },
        {
          id: "r_01jcompartido",
          at: now - HOUR,
          version: 1,
          state: "waiting",
          until: now + 10 * HOUR,
          steps: {
            s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
            [ASK_ID]: { state: "waiting", in: { main: 1 }, out: {}, ms: 10 },
          },
          asks: [
            {
              step: ASK_ID,
              answer: "yesNo",
              until: now + 10 * HOUR,
              mayAnswer: false,
              questions: [{ text: "¿Sigo?", options: [], answered: false }],
            },
          ],
        },
      ],
    };
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    const items = page.locator(".auto-runs-item");
    await expect(items).toHaveCount(2);
    const pressed = clock();
    await items.first().click();
    await page.waitForFunction(
      () => document.querySelectorAll(".auto-run-asks .auto-ask-question").length === 20,
      null,
      { polling: "raf" },
    );
    const opened = clock() - pressed;
    info.annotations.push({
      type: "A-15",
      description: `a waiting run with 20 questions opened in «Ejecuciones» in ${opened.toFixed(0)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    const asks = page.locator(".auto-run-asks");
    await expect(asks.locator(".auto-ask-head")).toContainText("Preguntar");
    await expect(asks.locator(".auto-ask-until")).toContainText("hasta");
    const q = asks.locator(".auto-ask-question");
    await expect(q.first().locator(".auto-ask-text")).toHaveText(LOOKS_LIKE_MARKUP);
    await expect(asks.locator("img, a, strong")).toHaveCount(0);
    const send = q.first().getByRole("button", { name: "Enviar" });
    await expect(send).toBeDisabled();
    await q.first().getByRole("button", { name: "Sí", exact: true }).click();
    await send.click();
    await expect(q.first().locator(".auto-ask-done")).toHaveText("Respondida");
    await q.nth(1).getByRole("button", { name: "Sin respuesta" }).click();
    await expect(q.nth(1).locator(".auto-ask-done")).toHaveText("Respondida");
    const answered = await page.evaluate(() =>
      ((window as unknown as { __autoAnswer?: string[] }).__autoAnswer ?? []).map(
        (b) => JSON.parse(b) as Record<string, unknown>,
      ),
    );
    expect(answered).toEqual([
      { run: "r_01jespera", step: ASK_ID, i: 0, answer: { yes: true } },
      { run: "r_01jespera", step: ASK_ID, i: 1 },
    ]);
    // A device the server says may not answer (decision 26): the question, the reason, and nothing to press.
    await items.nth(1).click();
    await expect(asks.locator(".auto-ask-text")).toHaveText(["¿Sigo?"]);
    await expect(asks).toContainText("Solo desde un dispositivo personal");
    await expect(asks.getByRole("button")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
    // AU-203: 20 questions a run at most, so 20 is his volume here; the margin is for CI.
    under(opened, 1_500, "clock", "opening a waiting run with 20 questions in «Ejecuciones»");
  });

  test("AU-222 · a waiting run's «Un número» and «Una fecha» are answered in «Ejecuciones» with their own control: a number as he writes it, words disable «Enviar» and say so; a civil day", async ({
    page,
  }) => {
    const now = Date.now();
    const waiting = (id: string, answer: string, text: string, at: number) => ({
      id,
      at,
      version: 1,
      state: "waiting",
      until: now + 20 * HOUR,
      steps: {
        s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
        [ASK_ID]: { state: "waiting", in: { main: 1 }, out: {}, ms: 10 },
      },
      asks: [
        {
          step: ASK_ID,
          answer,
          until: now + 20 * HOUR,
          mayAnswer: true,
          questions: [{ text, options: [], answered: false }],
        },
      ],
    });
    const a = {
      ...archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} }),
      published: { versions: 1 },
      runs: [
        waiting("r_01jnumero", "number", "¿Cuánto fue la factura?", now - HOUR / 2),
        waiting("r_01jfecha", "date", "¿Qué día vence?", now - HOUR),
      ],
    };
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    await openCanvas(page, "Archivar leídos", 4);
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    const items = page.locator(".auto-runs-item");
    await expect(items).toHaveCount(2);
    await items.first().click();
    const q = page.locator(".auto-run-asks .auto-ask-question");
    const send = q.first().getByRole("button", { name: "Enviar" });
    const number = q.first().getByRole("textbox", { name: "¿Cuánto fue la factura?" });
    await number.pressSequentially("ochenta", { delay: 40 });
    await expect(q.first().locator(".auto-ask-bad")).toHaveText("Número no válido");
    await expect(send).toBeDisabled();
    await number.fill("");
    await number.pressSequentially("84,50", { delay: 40 });
    await expect(q.first().locator(".auto-ask-bad")).toHaveCount(0);
    await send.click();
    await expect(q.first().locator(".auto-ask-done")).toHaveText("Respondida");
    await items.nth(1).click();
    await q.first().getByLabel("¿Qué día vence?").fill("2026-12-15");
    await q.first().getByRole("button", { name: "Enviar" }).click();
    await expect(q.first().locator(".auto-ask-done")).toHaveText("Respondida");
    const answered = await page.evaluate(() =>
      ((window as unknown as { __autoAnswer?: string[] }).__autoAnswer ?? []).map(
        (b) => JSON.parse(b) as Record<string, unknown>,
      ),
    );
    expect(answered).toEqual([
      { run: "r_01jnumero", step: ASK_ID, i: 0, answer: { number: 84.5 } },
      { run: "r_01jfecha", step: ASK_ID, i: 0, answer: { date: "2026-12-15" } },
    ]);
  });

  /** A run of «Archivar leídos» that waits for a file. */
  const waitsForFile = () => {
    const now = Date.now();
    const until = now + 20 * HOUR;
    return {
      ...archiving("a_01jx8x0t2v4x6z8b0d2f4h6p01", { steps: {} }),
      published: { versions: 1 },
      runs: [
        {
          id: "r_01jarchivo",
          at: now - HOUR,
          trial: false,
          state: "waiting",
          until,
          steps: {
            s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
            [ASK_ID]: { state: "waiting", in: { main: 1 }, out: {}, ms: 10 },
          },
          asks: [
            {
              step: ASK_ID,
              answer: "file",
              until,
              mayAnswer: true,
              questions: [{ text: "¿Dónde está el extracto?", options: [], answered: false }],
            },
          ],
        },
      ],
    };
  };
  const give = async (page: Page, button: string, name: string) => {
    const chooser = page.waitForEvent("filechooser");
    await page.locator(".auto-run-asks").getByRole("button", { name: button }).click();
    await (await chooser).setFiles([
      { name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 extracto inventado") },
    ]);
  };
  test("AU-222 · on the phone, in English, «Ejecuciones» takes the file too and fits (task 275)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/?still", {
      automations: [waitsForFile() as never],
      agent: BEFORE(),
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .click();
    await page.locator(".m-item-main", { hasText: "Automations" }).click();
    await page.getByText("Archivar leídos", { exact: true }).first().click();
    await page.getByRole("tab", { name: "Runs" }).click();
    await page.locator(".auto-runs-item").first().click();
    const q = page.locator(".auto-run-asks .auto-ask-question");
    await expect(q.getByRole("button", { name: "Upload a file…" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${SHOTS}/automations-run-file-phone.png` });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await give(page, "Upload a file…", "Extracto.pdf");
    await expect(q.locator(".auto-ask-done")).toHaveText("Answered");
  });

  const answersOf = (page: Page) =>
    page.evaluate(() =>
      ((window as unknown as { __autoAnswer?: string[] }).__autoAnswer ?? []).map(
        (b) => JSON.parse(b) as Record<string, unknown>,
      ),
    );

  test("AU-222 · a question that waits for a file is answered in «Ejecuciones» too: one too big, with no network or refused says why and the question stays (task 275)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", {
      automations: [waitsForFile() as never],
      agent: BEFORE(),
      uploadAnswers: {
        "Todo el año.pdf": { status: 413, body: '{"error":"too-big"}' },
        "Sin red.pdf": { error: "offline" },
      },
    });
    await openCanvas(page, "Archivar leídos", 4);
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    await page.locator(".auto-runs-item").first().click();
    const q = page.locator(".auto-run-asks .auto-ask-question");
    await expect(q).toContainText("o arrástralo aquí");
    await page.screenshot({ path: `${SHOTS}/automations-run-file.png` });
    const choose = "Subir un archivo…";
    await give(page, choose, "Todo el año.pdf");
    await expect(q).toContainText("Demasiado grande");
    await give(page, choose, "Sin red.pdf");
    await expect(q).toContainText("Falló");
    expect(await answersOf(page)).toEqual([]);
    await fault(page, { on: "POST api/agent/automations/", status: 503, error: "disk" });
    await give(page, choose, "Extracto.pdf");
    await expect(page.locator(".toast")).toContainText("el servidor de Boni ha fallado");
    await expect(q.locator(".auto-ask-done")).toHaveCount(0);
    await fault(page, null);
    await give(page, choose, "Extracto.pdf");
    await expect(q.locator(".auto-ask-done")).toHaveText("Respondida");
    // Given again because the answer did not go in, the file is the one already kept (task 315).
    expect(await answersOf(page)).toEqual([
      { run: "r_01jarchivo", step: ASK_ID, i: 0, answer: { file: "e_01drop1" } },
    ]);
  });
});

test.describe("a «Responder» on the phone (AU-222)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-222 · AU-74 · on the phone, in English, a «Gráfica» with no fields chosen says what it draws, there to read and whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const a = yearly();
    a.steps[1] = step(REPLY_ID, "Responder", "reply", { text: "Por año", as: "chart" });
    await openApp(page, "/?still", {
      automations: [a as never],
      agent: BEFORE(),
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText("Gasto por año", { exact: true }).first().tap();
    await card(page, REPLY_ID).tap();
    for (const [name, says] of [
      ["Label", "First text"],
      ["Value", "First number"],
    ] as const) {
      const choice = view(page).getByRole("combobox", { name, exact: true });
      await expect(choice.locator("option:checked")).toHaveText(says);
      await expect(choice).toBeDisabled();
      const box = await choice.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(390);
    }
  });
});

/** An automation that waits for a yes or no, asked in its run `r_01jespera`. */
const NOTICED = "a_01jx8x0t2v4x6z8b0d2f4h6p01";
function asking(answered = false) {
  const now = Date.now();
  return {
    ...archiving(NOTICED, { steps: {} }),
    published: { versions: 1 },
    runs: [
      {
        id: "r_01jespera",
        at: now - HOUR / 2,
        version: 1,
        state: "waiting",
        until: now + 20 * HOUR,
        steps: {
          s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
          [ASK_ID]: { state: "waiting", in: { main: 1 }, out: {}, ms: 10 },
        },
        asks: [
          {
            step: ASK_ID,
            answer: "yesNo",
            until: now + 20 * HOUR,
            mayAnswer: true,
            questions: [{ text: "¿Archivo los leídos?", options: [], answered }],
          },
        ],
      },
    ],
  };
}

test.describe("a question's notice touched on the phone (AU-247, task 148)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-102 · AU-247 · it opens its run, to be answered there, from wherever the app was: from Inicio, over the settings, and under a form half typed, which asks before it goes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const a = asking();
    await openApp(page, "/?still", { automations: [a as never], agent: BEFORE() });
    const inicio = page.locator(".m-large h1");
    await expect(inicio).toHaveText("Inicio");
    // What the notice's touch asks the page for (Notices.kt, MainActivity.kt).
    const touched = () => emit(page, { type: "navigate", screen: `run:${NOTICED}:r_01jespera` });
    const question = page.locator(".auto-run-asks .auto-ask-question");
    const back = page.locator(".m-top").getByRole("button", { name: "Atrás" });
    await touched();
    await expect(question.locator(".auto-ask-text")).toHaveText("¿Archivo los leídos?");
    await expect(question.locator(".auto-ask-text")).toBeInViewport();
    await expect(question.getByRole("button", { name: "Sí", exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // Back is where he was.
    await back.tap();
    await expect(inicio).toHaveText("Inicio");

    await emit(page, { type: "navigate", screen: "settings" });
    const settings = page.getByRole("dialog", { name: "Ajustes" });
    await expect(settings).toBeVisible();
    await touched();
    await expect(settings).toHaveCount(0);
    await expect(question).toBeVisible();
    await back.tap();

    await page.locator(".m-fab").tap();
    await page.locator(".m-capture").tap();
    const amount = page.locator(".m-sheet .form input").first();
    await amount.pressSequentially("12", { delay: 60 });
    await touched();
    await expect(page.getByText("¿Descartar lo que has escrito?")).toBeVisible();
    await page.getByRole("button", { name: "Seguir editando" }).tap();
    await expect(amount).toHaveValue("12");
    await touched();
    await page.getByRole("menuitem", { name: "Descartar" }).tap();
    await expect(amount).toHaveCount(0);
    await question.getByRole("button", { name: "Sí", exact: true }).tap();
    await question.getByRole("button", { name: "Enviar" }).tap();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __autoAnswer?: string[] }).__autoAnswer ?? []),
      )
      .toEqual([JSON.stringify({ run: "r_01jespera", step: ASK_ID, i: 0, answer: { yes: true } })]);
  });

  test("AU-247 · with no connection it says so and its run comes when Boni is back; one answered elsewhere meanwhile has nothing left to press", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", { automations: [asking(true) as never], agent: BEFORE() });
    await expect(page.locator(".m-large h1")).toHaveText("Inicio");
    const offline = (v: boolean) =>
      page.evaluate((x) => {
        (window as unknown as { __offline: boolean }).__offline = x;
      }, v);
    await offline(true);
    await emit(page, { type: "navigate", screen: `run:${NOTICED}:r_01jespera` });
    await expect(page.locator(".m-tab.on .m-tab-label")).toHaveText("Páginas");
    const failed = page.locator(".load-failed");
    await expect(failed.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await offline(false);
    const asks = page.locator(".auto-run-asks");
    await expect(asks.locator(".auto-ask-text")).toHaveText("¿Archivo los leídos?");
    await expect(asks.getByRole("button", { name: "Sí", exact: true })).toHaveCount(0);
    await expect(asks.getByRole("button", { name: "Enviar" })).toHaveCount(0);
    // Lost again with the run open, and the app looked at again: it says so, and the run is back by itself.
    await offline(true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(failed).toBeVisible();
    await offline(false);
    await expect(asks.locator(".auto-ask-text")).toHaveText("¿Archivo los leídos?");
    await expect(failed).toHaveCount(0);
  });
});

test("AU-102 · the notice of a run pressed on the computer keeps a form half typed beside it (task 148)", async ({
  page,
}) => {
  await openApp(page, "/?still", { automations: [asking() as never], agent: BEFORE() });
  const press = () => emit(page, { type: "navigate", screen: `run:${NOTICED}:r_01jespera` });
  const question = page.locator(".auto-run-asks .auto-ask-text");
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const amount = page.locator(".side-panel").getByLabel("Importe");
  await amount.pressSequentially("12", { delay: 60 });
  await press();
  await expect(question).toHaveText("¿Archivo los leídos?");
  await expect(amount).toHaveValue("12");
  // Its own close button still closes it at once, as ever on the computer.
  await page.locator(".side-panel").getByRole("button", { name: "Cerrar" }).click();
  await expect(amount).toHaveCount(0);
  await expect(question).toBeVisible();
});

test.describe("the AI steps of an automation (F15, P2)", () => {
  const EVENTOS = {
    collection: "eventos",
    read: {},
    create: { mode: "yes", limit: 20 },
    update: false,
    remove: false,
  };
  test("AU-208 · the count of his answers shows under the cell from 5 decisions on, «Sí · en pausa» while paused, and none under a mode the draft changed", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6r08";
    await openAgent(page, {
      ...ordering(id, [TAREAS({ update: { mode: "ask", limit: 20 } }), EVENTOS]),
      learning: [
        {
          step: AGENT_ID,
          collection: "tareas",
          action: "create",
          mode: "ask",
          decided: 20,
          right: 18,
        },
        // Published as «Sí», the draft has it at «Preguntar»: another count.
        {
          step: AGENT_ID,
          collection: "tareas",
          action: "update",
          mode: "yes",
          decided: 9,
          right: 9,
        },
        {
          step: AGENT_ID,
          collection: "eventos",
          action: "create",
          mode: "yes",
          decided: 3,
          right: 0,
          paused: true,
        },
      ],
    });
    await expect(cellOf(page, "tareas", "create").locator(".auto-conn-use")).toContainText(
      "18 de 20 aceptadas",
    );
    await expect(cellOf(page, "tareas", "update")).not.toContainText("sin deshacer");
    const paused = cellOf(page, "eventos", "create");
    await expect(paused.locator(".auto-conn-use")).toContainText("Sí · en pausa");
    // Fewer than 5 decisions: no count.
    await expect(paused).not.toContainText("de 3");
  });

  /** A pause and a suggestion as `GET requests` gives them (AU-209, AU-210). */
  const LEARNING = (mayDecide: boolean) => [
    {
      kind: "suggested",
      automation: "a_01jx8x0t2v4x6z8b0d2f4h6r09",
      name: "Ordenar tareas",
      step: AGENT_ID,
      stepName: "Analista",
      collection: "tareas",
      collectionName: "Tareas",
      action: "create",
      why: null,
      decided: 20,
      right: 19,
      at: Date.now() - HOUR,
      mayDecide,
    },
    {
      kind: "paused",
      automation: "a_01jx8x0t2v4x6z8b0d2f4h6r09",
      name: "Ordenar tareas",
      step: AGENT_ID,
      stepName: "Analista",
      collection: "eventos",
      collectionName: "Eventos",
      action: "create",
      why: "inARow",
      decided: 3,
      right: 0,
      at: Date.now() - 2 * HOUR,
      mayDecide,
    },
  ];
  const openInbox = async (page: Page) => {
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    return page.locator(".inbox-panel .learning-card");
  };

  test("AU-209 · AU-210 · the Bandeja's cards of a suggestion and a pause: «No» and «Quitar pausa» name the cell and never a «Sí», and «Abrir» opens the automation", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [ordering("a_01jx8x0t2v4x6z8b0d2f4h6r09", [TAREAS(), EVENTOS]) as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], learning: LEARNING(true) }],
      },
      agenda: true,
    });
    let cards = await openInbox(page);
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator(".inbox-kind")).toHaveText("Sugerencia");
    // It asks in plain words, and says under them whose cell it is.
    await expect(cards.first().locator("h3")).toHaveText(
      "Has aceptado 19 de 20 propuestas de «Analista» en Tareas. ¿Quieres que guarde sin preguntar?",
    );
    await expect(cards.first().locator(".inbox-what")).toHaveText("Ordenar tareas · Crear");
    await expect(cards.nth(1).locator(".inbox-kind")).toHaveText("En pausa");
    await expect(cards.nth(1)).toContainText("3 seguidas deshechas, rechazadas o corregidas");
    // «Abrir» opens the automation; the cards wait in the Bandeja.
    await cards.nth(1).getByRole("button", { name: "Abrir" }).click();
    await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
      "Ordenar tareas",
    );
    if (!(await cards.first().isVisible())) cards = await openInbox(page);
    await expect(cards).toHaveCount(2);
    await cards.first().getByRole("button", { name: "No", exact: true }).click();
    await expect(cards).toHaveCount(1);
    await cards.first().getByRole("button", { name: "Quitar pausa" }).click();
    await expect(cards).toHaveCount(0);
    const asked = await page.evaluate(() => (window as { __autoLearn?: string[] }).__autoLearn);
    expect(asked?.map((x) => JSON.parse(x))).toEqual([
      { do: "decline", step: AGENT_ID, collection: "tareas", action: "create" },
      { do: "unpause", step: AGENT_ID, collection: "eventos", action: "create" },
    ]);
    // What the screen sends names the cell: no «Sí», no print, nothing the server would trust.
    expect(JSON.stringify(asked)).not.toMatch(/yes|print|byAgent|reach/);
  });

  const ORDERING = "a_01jx8x0t2v4x6z8b0d2f4h6r09";
  const learnedApp = (more: Partial<NonNullable<Parameters<typeof openApp>[2]>> = {}) => ({
    automations: [ordering(ORDERING, [TAREAS(), EVENTOS]) as never],
    agenda: true,
    ...more,
    agent: {
      ...AGENT(),
      "GET api/agent/proposals": [{ proposals: [] }],
      "GET api/agent/requests": [{ requests: [], learning: LEARNING(true) }],
      ...more.agent,
    },
  });
  const askedOf = async (page: Page): Promise<unknown[]> =>
    ((await page.evaluate(() => (window as { __autoLearn?: string[] }).__autoLearn)) ?? []).map(
      (x) => JSON.parse(x).do,
    );

  test("AU-209 · «Abrir» of a suggestion or a pause opens its step on the very cell, lit and with the focus in it; a second one goes to the other cell", async ({
    page,
  }) => {
    await openApp(page, "/?still", learnedApp());
    let cards = await openInbox(page);
    await cards.first().getByRole("button", { name: "Abrir" }).click();
    await expect(view(page)).toBeVisible();
    const mode = (key: string) => cellOf(page, key, "create").getByRole("combobox");
    await expect(mode("tareas")).toBeFocused();
    await expect(cellOf(page, "tareas", "create")).toHaveAttribute("data-boni-lit", "");
    await expect(mode("tareas")).toBeInViewport();
    await expect(mode("tareas")).toHaveValue("ask");
    // Esc leaves the field and the second closes the step: it does not go to the cell again by itself.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(view(page)).toHaveCount(0);
    cards = page.locator(".inbox-panel .learning-card");
    if (!(await cards.first().isVisible())) cards = await openInbox(page);
    await cards.nth(1).getByRole("button", { name: "Abrir" }).click();
    await expect(mode("eventos")).toBeFocused();
    // Nothing was answered, and nothing of the draft changed: the «Sí» is his.
    expect(await askedOf(page)).toEqual([]);
    await expect(mode("tareas")).toHaveValue("ask");
  });

  test("AU-209 · «Abrir» of a cell whose step the draft no longer has says it and stays on the canvas", async ({
    page,
  }) => {
    const gone = LEARNING(true).map((c) => ({ ...c, step: "s_01jyanoesta" }));
    await openApp(
      page,
      "/?still",
      learnedApp({ agent: { "GET api/agent/requests": [{ requests: [], learning: gone }] } }),
    );
    const cards = await openInbox(page);
    await cards.first().getByRole("button", { name: "Abrir" }).click();
    await expect(page.locator(".toast")).toContainText("El borrador ya no tiene ese permiso");
    await expect(page.locator(".auto-canvas")).toBeVisible();
    await expect(view(page)).toHaveCount(0);
  });

  test("AU-209 · «Abrir» of a «Colección»'s cell goes to its «Permiso»", async ({ page }) => {
    const [suggested] = LEARNING(true);
    const learning = [
      {
        ...suggested,
        step: "s_01jcrear",
        stepName: "Crear una fila en Libros",
        collection: "libro",
        collectionName: "Libros",
      },
    ];
    await openApp(
      page,
      "/?still",
      learnedApp({
        automations: [{ ...TESTED, id: ORDERING } as never],
        agent: { "GET api/agent/requests": [{ requests: [], learning }] },
      }),
    );
    await (await openInbox(page)).getByRole("button", { name: "Abrir" }).click();
    await expect(view(page)).toHaveAttribute("data-step", "s_01jcrear");
    await expect(param(page, "permission")).toHaveAttribute("data-boni-lit", "");
    await expect(param(page, "permission").getByRole("combobox")).toBeFocused();
  });

  test("AU-209 · «Abrir» of a collection the «Agente» of the draft no longer has opens the step and says it", async ({
    page,
  }) => {
    await openApp(page, "/?still", learnedApp({ automations: [ordering(ORDERING) as never] }));
    const cards = await openInbox(page);
    await cards.nth(1).getByRole("button", { name: "Abrir" }).click();
    await expect(view(page)).toHaveAttribute("data-step", AGENT_ID);
    await expect(page.locator(".toast")).toContainText("El borrador ya no tiene ese permiso");
  });

  test("AU-209 · AU-210 · «No» and «Quitar pausa» are undone from their notice or with Ctrl+Z, and the card waits again; one that does not arrive keeps the card", async ({
    page,
  }) => {
    await openApp(page, "/?still", learnedApp());
    const cards = await openInbox(page);
    const toast = page.locator(".toast");
    // Refused by a server that fails: the card stays, and it says so.
    await fault(page, { on: "POST api/agent/automations", status: 500 });
    await cards.first().getByRole("button", { name: "No", exact: true }).click();
    await expect(toast).toBeVisible();
    await expect(cards).toHaveCount(2);
    await fault(page, null);
    await cards.first().getByRole("button", { name: "No", exact: true }).click();
    await expect(toast).toContainText("Sugerencia rechazada");
    await expect(cards).toHaveCount(1);
    await toast.getByRole("button", { name: "Deshacer" }).click();
    await expect(cards).toHaveCount(2);
    await expect(toast).toContainText("Deshecho");
    await cards
      .filter({ hasText: "En pausa" })
      .getByRole("button", { name: "Quitar pausa" })
      .click();
    await expect(toast).toContainText("Pausa quitada");
    await expect(cards).toHaveCount(1);
    // With no connection it is not undone, and Ctrl+Z tries again.
    await fault(page, { on: "POST api/agent/automations" });
    await page.keyboard.press("Control+z");
    await expect(toast).not.toContainText("Pausa quitada");
    await expect(cards).toHaveCount(1);
    await fault(page, null);
    await page.keyboard.press("Control+z");
    await expect(cards).toHaveCount(2);
    expect((await askedOf(page)).slice(-4)).toEqual(["decline", "undecline", "unpause", "repause"]);
  });

  test("AU-209 · AU-210 · with a server of before, «No» works as it did and no «Deshacer» is offered; Settings › Decisiones shows no automations", async ({
    page,
  }) => {
    await openApp(
      page,
      "/?still",
      learnedApp({
        learnsNoUndo: true,
        agent: { "GET api/agent/decisions": [{ areas: [], learning: true }] },
      }),
    );
    const cards = await openInbox(page);
    await cards.first().getByRole("button", { name: "No", exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(page.locator(".toast")).toHaveCount(0);
    await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
    const modal = page.locator(".modal");
    await modal.getByRole("tab", { name: "Decisiones" }).click();
    await expect(modal).toContainText("Sin decisiones");
    await expect(modal.getByRole("heading", { name: "Automatizaciones" })).toHaveCount(0);
  });

  /** The cells of `GET decisions` (AU-209), each with what it says of his last answer. */
  const CELL = (more: Record<string, unknown>) => ({
    automation: ORDERING,
    name: "Ordenar tareas",
    step: AGENT_ID,
    stepName: "Analista",
    collection: "tareas",
    collectionName: "Tareas",
    action: "create",
    mode: "ask",
    decided: 20,
    right: 19,
    paused: null,
    declined: null,
    lifted: null,
    undo: null,
    ...more,
  });
  const YES = {
    collection: "eventos",
    collectionName: "Eventos",
    mode: "yes",
    decided: 3,
    right: 0,
  };
  const AT = Date.UTC(2026, 11, 12, 11);
  const decisions = (mayDecide: boolean, ...cells: unknown[]) => ({
    areas: [],
    learning: true,
    cells,
    mayDecide,
  });
  const openDecisions = async (page: Page, words = { settings: "Ajustes", tab: "Decisiones" }) => {
    await page.locator(".sidebar").getByRole("button", { name: words.settings }).click();
    const modal = page.locator(".modal");
    await modal.getByRole("tab", { name: words.tab }).click();
    return modal;
  };

  test("AU-209 · Settings › Decisiones lists how often he accepts what each automation asks; a pause is lifted there, a «No» undone, and «Abrir» goes to the cell", async ({
    page,
  }) => {
    const declined = CELL({ declined: AT, undo: "undecline" });
    const paused = CELL({ ...YES, paused: { at: AT, why: "inARow" } });
    const few = CELL({ action: "update", decided: 4, right: 4 });
    await openApp(
      page,
      "/?still",
      learnedApp({
        agent: {
          "GET api/agent/decisions": [
            decisions(true, declined, few, paused),
            decisions(true, declined, few, CELL({ ...YES, lifted: AT, undo: "repause" })),
            decisions(true, declined, few, paused),
          ],
        },
      }),
    );
    const modal = await openDecisions(page);
    await expect(modal.getByRole("heading", { name: "Automatizaciones" })).toBeVisible();
    const rows = modal.locator("[data-learned]");
    // Four answers are too few to count, as in its step.
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Ordenar tareas: Analista en Tareas");
    await expect(rows.first()).toContainText("Crear · 19 de 20 aceptadas");
    await expect(rows.first()).toContainText("Sugerencia rechazada el 12 dic 2026");
    await expect(rows.first().getByRole("button", { name: /^Deshacer/ })).toBeVisible();
    await expect(rows.nth(1)).toContainText("Crear · Sí · en pausa");
    await expect(rows.nth(1)).toContainText("En pausa desde el 12 dic 2026");
    // By the keyboard: the same button then undoes it, with the focus still on it.
    await rows
      .nth(1)
      .getByRole("button", { name: /^Quitar pausa/ })
      .focus();
    await page.keyboard.press("Enter");
    await expect(rows.nth(1)).toContainText("Pausa quitada el 12 dic 2026");
    await expect(rows.nth(1).getByRole("button", { name: /^Deshacer/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => askedOf(page)).toEqual(["unpause", "repause"]);
    await expect(rows.nth(1)).toContainText("En pausa desde el 12 dic 2026");
    await expect(rows.nth(1).getByRole("button", { name: /^Quitar pausa/ })).toBeFocused();
    await page.screenshot({ path: "e2e-boni/screenshots/decisions-automations.png" });
    await rows
      .first()
      .getByRole("button", { name: /^Abrir/ })
      .click();
    await expect(modal).toHaveCount(0);
    await expect(cellOf(page, "tareas", "create").getByRole("combobox")).toBeFocused();
  });

  test("AU-209 · Settings › Decisiones: a «Deshacer» that fails leaves its row; one that can no longer be done says so and reads the list again", async ({
    page,
  }) => {
    await openApp(
      page,
      "/?still",
      learnedApp({
        agent: {
          "GET api/agent/decisions": [
            decisions(true, CELL({ declined: AT, undo: "undecline" })),
            decisions(true, CELL({})),
          ],
        },
      }),
    );
    const modal = await openDecisions(page);
    const row = modal.locator("[data-learned]");
    // Refused by a server that fails, or with no connection: the row stays as it was, to press again.
    for (const broken of [{ status: 500 }, {}]) {
      await fault(page, { on: "POST api/agent/automations", ...broken });
      await row.getByRole("button", { name: /^Deshacer/ }).click();
      await expect(page.locator(".toast")).toBeVisible();
      await expect(row).toContainText("Sugerencia rechazada el 12 dic 2026");
    }
    // The version published now has the cell no more, or it was answered elsewhere.
    await fault(page, { on: "POST api/agent/automations", status: 404 });
    await row.getByRole("button", { name: /^Deshacer/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".toast")).toContainText("Ya no se puede deshacer");
    await expect(row.getByRole("button", { name: /^Deshacer/ })).toHaveCount(0);
    await expect(row).not.toContainText("rechazada");
    // The button went with it, and the focus is on the one beside it; Esc closes Settings.
    await expect(row.getByRole("button", { name: /^Abrir/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  });

  test("AU-209 · Settings › Decisiones on a shared device: the counts and «Abrir», no answer to give", async ({
    page,
  }) => {
    await openApp(
      page,
      "/?still",
      learnedApp({
        sharedDevice: true,
        agent: {
          "GET api/agent/decisions": [
            decisions(
              false,
              CELL({ declined: AT, undo: "undecline" }),
              CELL({ ...YES, paused: { at: AT } }),
            ),
          ],
        },
      }),
    );
    const rows = (await openDecisions(page)).locator("[data-learned]");
    await expect(rows).toHaveCount(2);
    await expect(rows.getByRole("button", { name: /^Abrir/ })).toHaveCount(2);
    await expect(rows.getByRole("button", { name: /^(Deshacer|Quitar pausa)/ })).toHaveCount(0);
  });

  test.describe("on the phone, in English", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("AU-209 · Settings › Decisions fits, and «Open» shows the cell, which the phone only reads", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openApp(
        page,
        "/?still",
        learnedApp({
          language: "en",
          agent: {
            "GET api/agent/decisions": [
              decisions(true, CELL({ declined: AT, undo: "undecline" })),
              decisions(true, CELL({})),
            ],
          },
        }),
      );
      await page.getByRole("button", { name: "Settings" }).first().tap();
      const modal = page.locator(".modal");
      await modal.getByRole("tab", { name: "Decisions" }).tap();
      await expect(modal.getByRole("heading", { name: "Automations" })).toBeVisible();
      const row = modal.locator("[data-learned]");
      await expect(row).toContainText("Create · 19 of 20 accepted");
      await expect(row).toContainText("Suggestion rejected on 12 Dec 2026");
      await row.scrollIntoViewIfNeeded();
      await page.screenshot({ path: "e2e-boni/screenshots/decisions-automations-phone.png" });
      const box = await row.boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
      await row.getByRole("button", { name: /^Open/ }).tap();
      await expect(modal).toHaveCount(0);
      const mode = cellOf(page, "tareas", "create").getByRole("combobox");
      await expect(mode).toBeInViewport();
      await expect(mode).toBeDisabled();
      // The same from the Bandeja's card.
      await page.locator(".m-tabs").getByRole("button", { name: "Inbox" }).tap();
      await page
        .locator(".learning-card")
        .nth(1)
        .getByRole("button", { name: "Open", exact: true })
        .tap();
      await expect(cellOf(page, "eventos", "create").getByRole("combobox")).toBeInViewport();
    });
  });

  test("AU-209 · AU-210 · on a shared device the cards are read-only: «Solo desde un dispositivo personal», no «Abrir», «No» or «Quitar pausa»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      sharedDevice: true,
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], learning: LEARNING(false) }],
      },
    });
    const cards = await openInbox(page);
    await expect(cards).toHaveCount(2);
    for (const i of [0, 1]) {
      await expect(cards.nth(i)).toContainText("Solo desde un dispositivo personal");
      await expect(cards.nth(i).getByRole("button")).toHaveCount(0);
    }
  });
});

test.describe("«Revisar instrucciones» and «Ver el cambio» (F16, AU-211)", () => {
  const MAIL_ID = "a_01jx8x0t2v4x6z8b0d2f4h6r11";
  const SUGGESTION = "r_01jx8x0t2v4x6z8b0d2f4h6r12";
  /** What the server lists in `instructions`: one rule and one example added over his panels. */
  const SUGGESTED = (mayDecide: boolean) => [
    {
      kind: "instructions",
      id: SUGGESTION,
      automation: MAIL_ID,
      name: "Leer correo",
      rules: {
        before: [{ sender: "ejemplo.boletin@example.com", do: "skip", collection: null }],
        added: [{ sender: LOOKS_LIKE_MARKUP, do: "collection", collection: "Tareas" }],
      },
      examples: {
        before: [],
        added: [{ subject: LOOKS_LIKE_MARKUP, want: ["Pagar la cuota de ejemplo"] }],
      },
      text: {
        step: "Lectora",
        before: "Lee solo lo que pide algo.",
        after: `Lee solo lo que pide algo; los boletines no. ${LOOKS_LIKE_MARKUP}`,
      },
      before: 14,
      after: 18,
      total: 20,
      at: Date.now() - HOUR,
      mayDecide,
    },
  ];
  const openInbox = async (page: Page) => {
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    return page.locator(".inbox-panel .instructions-card");
  };
  const change = (page: Page) => page.getByRole("dialog", { name: "Ver el cambio" });

  test("AU-211 · the Bandeja's «Sugerencia» shows the change before and after as plain text, and «Aceptar» sends only which suggestion, never a «Sí» nor a publish", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [{ ...ordering(MAIL_ID), name: "Leer correo" } as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], instructions: SUGGESTED(true) }],
      },
      agenda: true,
    });
    const cards = await openInbox(page);
    await expect(cards).toHaveCount(1);
    await expect(cards.locator(".inbox-kind")).toHaveText("Sugerencia");
    await expect(cards.locator("h3")).toHaveText("Leer correo");
    await expect(cards).toContainText("Acertadas: 14 → 18 de 20");
    await cards.getByRole("button", { name: "Ver el cambio" }).click();
    const dialog = change(page);
    await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Antes", "Después"]);
    const before = dialog.getByRole("region", { name: "Antes" });
    const after = dialog.getByRole("region", { name: "Después" });
    await expect(before.locator("li")).toHaveText(["ejemplo.boletin@example.com · No leer"]);
    await expect(before).toContainText("Ninguno");
    await expect(after.locator("li[data-new]")).toHaveText([
      `Nuevo${LOOKS_LIKE_MARKUP} · Tareas`,
      `Nuevo${LOOKS_LIKE_MARKUP} · Pagar la cuota de ejemplo`,
    ]);
    // Part 2b: the step's text before and after, the proposed one written from outside text and marked so.
    await expect(before.locator("h4").first()).toHaveText("Texto de «Lectora»");
    await expect(before.locator(".instructions-text")).toHaveText("Lee solo lo que pide algo.");
    await expect(after.locator(".instructions-text .run-asked-outside")).toHaveText("de fuera");
    await expect(after.locator(".instructions-text")).toContainText(
      `Lee solo lo que pide algo; los boletines no. ${LOOKS_LIKE_MARKUP}`,
    );
    // Someone else's text, letter by letter: no image, no bold, no link made of it.
    await expect(dialog.locator("img, strong, a")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
    await dialog.getByRole("button", { name: "Aceptar" }).click();
    await expect(dialog).toHaveCount(0);
    // It opens the automation, where his own hand publishes the draft.
    await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
      "Leer correo",
    );
    const asked = await page.evaluate(() => (window as { __autoLearn?: string[] }).__autoLearn);
    expect(asked?.map((x) => JSON.parse(x))).toEqual([{ do: "take", suggestion: SUGGESTION }]);
    expect(JSON.stringify(asked)).not.toMatch(/yes|publish|print|byAgent/);
    const sent = (await recorded(page)).requests.filter((r) =>
      /\/(publish|draft)\b/.test(r.split(" ")[1] ?? ""),
    );
    expect(sent.filter((r) => r.startsWith("POST") || r.startsWith("PUT"))).toEqual([]);
    if (!(await cards.first().isVisible())) await openInbox(page);
    await expect(page.locator(".inbox-panel .instructions-card")).toHaveCount(0);
  });

  test("AU-211 · an «Agente»'s suggestion shows only its «Instrucciones» before and after, the new one «de fuera», with no mail rules or examples", async ({
    page,
  }) => {
    const AGENT_ID = "a_01jx8x0t2v4x6z8b0d2f4h6r13";
    const agentSuggestion = {
      ...SUGGESTED(true)[0],
      automation: AGENT_ID,
      name: "Ordenar pedidos",
      mail: false,
      rules: { before: [], added: [] },
      examples: { before: [], added: [] },
      text: {
        step: "Agente",
        before: "Crea una tarea por cada pedido.",
        after: `Crea una tarea solo por un pedido que pida algo. ${LOOKS_LIKE_MARKUP}`,
      },
    };
    await openApp(page, "/?still", {
      automations: [{ ...ordering(AGENT_ID), name: "Ordenar pedidos" } as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], instructions: [agentSuggestion] }],
      },
    });
    const cards = await openInbox(page);
    await expect(cards.locator("h3")).toHaveText("Ordenar pedidos");
    await cards.getByRole("button", { name: "Ver el cambio" }).click();
    const dialog = change(page);
    const before = dialog.getByRole("region", { name: "Antes" });
    const after = dialog.getByRole("region", { name: "Después" });
    await expect(before.locator("h4")).toHaveText(["Texto de «Agente»"]);
    await expect(after.locator("h4")).toHaveText(["Texto de «Agente»"]);
    await expect(before.locator(".instructions-text")).toHaveText(
      "Crea una tarea por cada pedido.",
    );
    await expect(after.locator(".instructions-text .run-asked-outside")).toHaveText("de fuera");
    await expect(after.locator(".instructions-text")).toContainText(
      `Crea una tarea solo por un pedido que pida algo. ${LOOKS_LIKE_MARKUP}`,
    );
    await expect(dialog).not.toContainText("Reglas");
    await expect(dialog).not.toContainText("Ejemplos");
    await expect(dialog.locator("img, strong, a")).toHaveCount(0);
  });

  /** The Bandeja with an «Agente»'s suggested examples: one it should save nothing of, and one with a hidden value. */
  const openCases = async (page: Page, language: "es" | "en" = "es") => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h6r14";
    const suggestion = {
      ...SUGGESTED(true)[0],
      automation: id,
      name: "Ordenar pedidos",
      mail: false,
      rules: { before: [], added: [] },
      examples: { before: [], added: [] },
      text: null,
      cases: {
        step: "Agente",
        before: [{ read: "nota: Factura", want: "tarea\n  titulo: Pagar" }],
        added: [
          { day: "2026-10-01", read: `nota: Boletín ${LOOKS_LIKE_MARKUP}`, want: "" },
          { read: "nota: Acta\ngrupo: …", want: "tarea\n  titulo: Revisar el acta de la junta" },
        ],
      },
    };
    await openApp(page, "/?still", {
      automations: [{ ...ordering(id), name: "Ordenar pedidos" } as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], instructions: [suggestion] }],
      },
      language,
    });
  };
  const learnt = (page: Page) =>
    page.evaluate(() =>
      ((window as { __autoLearn?: string[] }).__autoLearn ?? []).map((x) => JSON.parse(x)),
    );

  test("AU-211 · D-118 · an «Agente»'s suggested examples show their day, what came in and what to save, as plain text; Esc closes them, and an «Aceptar» with the server down or no network says so and stays to press again", async ({
    page,
  }) => {
    await openCases(page);
    const cards = await openInbox(page);
    const see = cards.getByRole("button", { name: "Ver el cambio" });
    await see.click();
    const dialog = change(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(see).toBeFocused();
    await page.keyboard.press("Enter");
    const before = dialog.getByRole("region", { name: "Antes" });
    const after = dialog.getByRole("region", { name: "Después" });
    await expect(before.locator("h4")).toHaveText(["Ejemplos de «Agente»"]);
    await expect(before.locator("li")).toHaveCount(1);
    await expect(before).toContainText("nota: Factura");
    // Those it adds first, with «Nuevo».
    await expect(after.locator("li")).toHaveText([/^Nuevo.*Boletín/, /^Nuevo.*Acta/, /^Llega/]);
    const pair = ["Llega", "Debe guardar"];
    const terms = ["Día", ...pair, ...pair, ...pair];
    await expect(after.locator("dt")).toHaveText(terms);
    const said = after.locator("dd");
    await expect(said.nth(0)).toHaveText("1 oct 2026");
    await expect(said.nth(1)).toHaveText(`nota: Boletín ${LOOKS_LIKE_MARKUP}`);
    await expect(said.nth(2)).toHaveText("Nada");
    await expect(said.nth(4)).toContainText("titulo: Revisar el acta de la junta");
    await expect(dialog.locator("img, strong, a")).toHaveCount(0);
    await serverDown(page, true);
    // Tab goes from the last button round to the first of the window, never out of it.
    await dialog.getByRole("button", { name: "Aceptar" }).focus();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "No", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await dialog.getByRole("button", { name: "Aceptar" }).click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(after).toContainText("Revisar el acta de la junta");
    await serverDown(page, false);
    const offline = (v: boolean) =>
      page.evaluate((x) => {
        (window as unknown as { __offline: boolean }).__offline = x;
      }, v);
    await offline(true);
    await dialog.getByRole("button", { name: "Aceptar" }).click();
    await expect(page.locator(".toast")).toContainText("Sin conexión");
    await expect(after).toContainText("Revisar el acta de la junta");
    expect(await learnt(page)).toEqual([]);
    await offline(false);
    await dialog.getByRole("button", { name: "Aceptar" }).click();
    await expect.poll(() => learnt(page)).toEqual([{ do: "take", suggestion: SUGGESTION }]);
    await expect(dialog).toHaveCount(0);
  });

  test("AU-211 · D-118 · on the phone, in English, the suggested examples are read whole within the screen and accepted", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openCases(page, "en");
    // The phone has no top bar: its Bandeja is a screen of the row below.
    await page.locator(".m-tabs").getByRole("button").last().click();
    await page
      .locator(".instructions-card")
      .getByRole("button", { name: "See the change" })
      .click();
    const dialog = page.getByRole("dialog", { name: "See the change" });
    const after = dialog.getByRole("region", { name: "After" });
    await expect(after.locator("h4")).toHaveText(["Examples of «Agente»"]);
    const pair = ["Comes in", "Should save"];
    const terms = ["Day", ...pair, ...pair, ...pair];
    await expect(after.locator("dt")).toHaveText(terms);
    await expect(after.locator("dd").nth(2)).toHaveText("Nothing");
    expect(await dialog.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(0);
    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => learnt(page)).toEqual([{ do: "take", suggestion: SUGGESTION }]);
  });

  test("AU-211 · «No» turns the suggestion down and its card goes", async ({ page }) => {
    await openApp(page, "/?still", {
      automations: [{ ...ordering(MAIL_ID), name: "Leer correo" } as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], instructions: SUGGESTED(true) }],
      },
    });
    const cards = await openInbox(page);
    await cards.getByRole("button", { name: "No", exact: true }).click();
    await expect(cards).toHaveCount(0);
    const asked = await page.evaluate(() => (window as { __autoLearn?: string[] }).__autoLearn);
    expect(asked?.map((x) => JSON.parse(x))).toEqual([{ do: "drop", suggestion: SUGGESTION }]);
  });

  test("AU-211 · on a shared device the change can be seen and not decided: no «Aceptar», no «No»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      sharedDevice: true,
      agent: {
        ...BEFORE(),
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [{ requests: [], instructions: SUGGESTED(false) }],
      },
    });
    const cards = await openInbox(page);
    await expect(cards).toContainText("Solo desde un dispositivo personal");
    await expect(cards.getByRole("button")).toHaveText(["Ver el cambio"]);
    await cards.getByRole("button", { name: "Ver el cambio" }).click();
    const dialog = change(page);
    await expect(dialog).toContainText("Solo desde un dispositivo personal");
    await expect(dialog.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "No", exact: true })).toHaveCount(0);
  });
});
