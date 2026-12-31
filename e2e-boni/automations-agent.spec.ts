import { expect, type Page, test } from "@playwright/test";
import { ALL_DONE, testOf } from "./automation-data.ts";
import {
  AGENT,
  AGENT_ID,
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
import { saved, serverDown } from "./automations-kit.ts";
import { elsewhere, fault, openApp } from "./fixtures.ts";

/**
 * What an «Agente» holds beside its texts and its closed choices (docs/automatizaciones.md §5.5 and §5.6, phase F15):
 * the fields of «Crear» and «Modificar» as an expression or with what they are for (AU-48, AU-52), the code of its
 * reads (AU-51) and its code tools (AU-58) in the editor of a «Código», «Campos» with their options (AU-53), what its
 * test would save (AU-54), and the four steps that read a text (AU-57). Then what his answers say in the Bandeja
 * (AU-42, AU-208).
 *
 * Over the mocked server of fixtures.ts, as automations-ai.spec.ts: no model is called.
 */

const codeIn = (page: Page, key: string) => param(page, key).locator(".cm-content");
/** An expression's text, each chip as the citation it stands for. */
const sentence = (page: Page) => table(page).locator(".auto-conn-sentence");
/** «Ordenar tareas» with the test of its trigger kept: one row reaches the «Agente», `minimo` 300. */
const tested = (id: string, params: Record<string, unknown> = {}, more: unknown = undefined) => {
  const a = ordering(
    id,
    [
      TAREAS({
        update: { mode: "ask", limit: 20, fields: ["titulo", "dia", "inicio", "fin", "hecha"] },
      }),
    ],
    params,
  );
  const steps = { s_inicio: ALL_DONE.s_inicio, ...(more ? { [AGENT_ID]: more } : {}) };
  return testOf(steps, { kept: FIVE_MIN }, a);
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("a field the «Agente» writes (F15)", () => {
  test("AU-52 · AU-48 · each field of «Crear» and «Modificar» is «No lo escribe», «Decidido por un modelo» with a line that says what it is for, «Expresión» with its value at a row, or «Fijo»; what is written is kept from one to the other, and the sentence names what has a fixed value", async ({
    page,
  }) => {
    const a = tested("a_01jx8x0t2v4x6z8b0d2f4h7a01");
    await openAgent(page, a);
    const limits = limitsOf(page, "tareas");
    await limits.locator("summary").click();
    const update = limits.locator('.auto-conn-action[data-action="update"]');
    const title = update.getByRole("combobox", { name: "Modificar · Título" });
    await expect(title.locator("option")).toHaveText([
      "No lo escribe",
      "Decidido por un modelo",
      "Expresión",
      "Fijo",
    ]);
    // A line for the model: with the draft, only while the model decides the field.
    await update
      .getByRole("textbox", { name: "Para qué es · Modificar · Título" })
      .fill("Corto y sin fecha");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({
        mode: "ask",
        limit: 20,
        fields: ["titulo", "dia", "inicio", "fin", "hecha"],
        lines: { titulo: "Corto y sin fecha" },
      });
    await title.selectOption("fixed");
    await update.getByRole("textbox", { name: "Título", exact: true }).fill("Revisar");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({
        mode: "ask",
        limit: 20,
        fields: ["dia", "inicio", "fin", "hecha"],
        fixed: { titulo: "Revisar" },
      });
    // To an expression: what was written stays, and its value at the row that reaches the step is under it.
    await title.selectOption("expr");
    const expr = update.getByRole("textbox", { name: "Título", exact: true });
    await expect(expr).toHaveText("Revisar");
    await expr.click();
    await expr.press("Control+End");
    await expr.pressSequentially(" {{ $json.minimo + 1 }}", { delay: 40 });
    await expect(update.locator(".auto-preview")).toHaveText("= Revisar 300 · con la fila 1 de 1");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toMatchObject({ fixed: { titulo: { expr: "Revisar {{ $json.minimo + 1 }}" } } });
    // What the preview is asked for names the field's place in the step.
    const asked = await page.evaluate(() =>
      ((window as unknown as { __autoPreview?: string[] }).__autoPreview ?? []).map(
        (x) => JSON.parse(x).param as string,
      ),
    );
    expect(new Set(asked)).toEqual(new Set(["connections.0.update.fixed.titulo"]));
    await expect(sentence(page)).toContainText("Valor fijo en Tareas: Título.");
    await expr.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "e2e-boni/screenshots/agent-fields.png" });
    await title.selectOption("none");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({ mode: "ask", limit: 20, fields: ["dia", "inicio", "fin", "hecha"] });
    await expect(sentence(page)).not.toContainText("Valor fijo");
  });

  test("AU-52 · «Fijo» has the control of the field's kind: a box starts at «no», an hour is an hour, and one left blank under «Modificar» says that it empties the field; with every field fixed the cell says how many (task 249)", async ({
    page,
  }) => {
    const a = tested("a_01jx8x0t2v4x6z8b0d2f4h7a02");
    await openAgent(page, a);
    const limits = limitsOf(page, "tareas");
    await limits.locator("summary").click();
    const update = limits.locator('.auto-conn-action[data-action="update"]');
    const fill = (name: string) =>
      update.getByRole("combobox", { name: `Modificar · ${name}`, exact: true });
    await fill("Hecha").selectOption("fixed");
    await expect(update.getByRole("checkbox", { name: "Hecha" })).not.toBeChecked();
    await fill("Día").selectOption("fixed");
    await expect(update.getByText("Deja «Día» vacío")).toBeVisible();
    // Also after going through «Expresión», which leaves the control empty.
    await fill("Día").selectOption("expr");
    await expect(update.getByText("Deja «Día» vacío")).toHaveCount(0);
    await fill("Día").selectOption("fixed");
    await expect(update.getByText("Deja «Día» vacío")).toBeVisible();
    await fill("Inicio").selectOption("fixed");
    const start = update.getByLabel("Inicio", { exact: true });
    await expect(start).toHaveAttribute("type", "time");
    await start.fill("09:30");
    await expect(update.getByText("Deja «Inicio» vacío")).toHaveCount(0);
    for (const name of ["Título", "Fin"]) await fill(name).selectOption("none");
    await expect
      .poll(async () => (await lastConnection(page, a.id, "tareas"))?.update)
      .toEqual({
        mode: "ask",
        limit: 20,
        fields: [],
        fixed: { dia: "", inicio: "09:30", hecha: false },
      });
    await expect(cellOf(page, "tareas", "update")).toContainText("3 campos fijos");
    await update.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "e2e-boni/screenshots/agent-fixed.png" });
  });

  test("AU-74 · with the Bandeja beside it the step's columns are narrow: each name goes above its control, which takes the column whole (task 249)", async ({
    page,
  }) => {
    await openAgent(page, tested("a_01jx8x0t2v4x6z8b0d2f4h7a03"));
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    await expect(page.locator(".inbox-panel")).toBeVisible();
    const model = param(page, "model");
    const read = () =>
      model.evaluate((row) => {
        const column = row.closest(".auto-view-col") as HTMLElement;
        const control = row.querySelector("select") as HTMLElement;
        return { column: column.clientWidth, share: control.offsetWidth / row.offsetWidth };
      });
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(async () => (await read()).column).toBeLessThanOrEqual(260);
    await expect.poll(async () => (await read()).share).toBeGreaterThan(0.9);
    await page.screenshot({ path: "e2e-boni/screenshots/agent-narrow.png" });
  });
});

test.describe("the code of an «Agente» (F15)", () => {
  test("AU-51 · AU-50 · «Las hace este código» is written in the editor of a «Código»: it underlines what is wrong, connects what it cites, stops «Probar paso» while it has an error, and the sentence says who reads", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a02";
    const reads = { ...TAREAS(), create: false };
    await openAgent(
      page,
      testOf({ s_inicio: ALL_DONE.s_inicio }, { kept: FIVE_MIN }, ordering(id, [reads])),
    );
    await expect(sentence(page)).toContainText("Lee lo que decida la IA en Tareas.");
    await param(page, "reads").getByRole("combobox", { name: "Lecturas" }).selectOption("code");
    await expect(sentence(page)).toContainText("Lee lo que hace su código en Tareas.");
    const testStep = view(page)
      .locator(".auto-view-test")
      .getByRole("button", { name: "Probar paso" });
    await expect(testStep).toBeDisabled();
    const code = codeIn(page, "code");
    await expect(code).toHaveAttribute("aria-label", "Código");
    await code.fill("return $col('Eventos').find({});");
    await expect(code.locator(".cm-lintRange-error")).toHaveCount(1);
    await expect(testStep).toBeDisabled();
    const notice = param(page, "code").locator(".auto-code-connect");
    await expect(notice).toContainText("Conecta «Eventos» a este paso");
    await notice.getByRole("button", { name: "Conectar" }).click();
    await expect(notice).toHaveCount(0);
    await expect(code.locator(".cm-lintRange-error")).toHaveCount(0);
    await expect(testStep).toBeEnabled();
    await expect(sentence(page)).toContainText("Lee lo que hace su código en Tareas y Eventos.");
    await expect
      .poll(async () => (await lastAgent(page, id))?.params)
      .toMatchObject({ reads: "code", code: "return $col('Eventos').find({});" });
  });

  test("AU-58 · «Herramientas de código» is behind «Añadir opción»: each has its name, its inputs with their type and its code in the editor; a name validation refuses says why under it", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a03";
    await openAgent(page, ordering(id));
    await expect(param(page, "tools")).toHaveCount(0);
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Herramientas de código" }).click();
    const tools = param(page, "tools");
    await tools.getByRole("button", { name: "Añadir herramienta" }).click();
    await expect(tools.locator(".auto-entry-line")).toHaveText(
      "Herramienta sin nombre · sin entradas",
    );
    const name = tools.getByRole("textbox", { name: "Nombre", exact: true });
    await expect(tools).toContainText("Falta el nombre");
    await name.fill("Contar tareas");
    await expect(tools).toContainText("Empieza por una letra minúscula");
    await name.fill("find");
    await expect(tools).toContainText("Ese nombre ya lo usa Boni");
    await name.fill("contar_tareas");
    await expect(tools.locator(".auto-param-lost")).toHaveCount(0);
    await tools.getByRole("button", { name: "Añadir entrada" }).click();
    await tools.getByRole("textbox", { name: "Nombre de la entrada 1" }).fill("dia");
    await tools
      .getByRole("combobox", { name: "Tipo de la entrada 1" })
      .selectOption({ label: "Fecha" });
    const code = tools.locator(".cm-content");
    await expect(code).toHaveAttribute("aria-label", "Código · contar_tareas");
    await code.fill("return $col('Nada').count({ dia: $json.dia });");
    await expect(code.locator(".cm-lintRange-error")).toHaveCount(1);
    await code.fill("return $col('Tareas').count({ dia: $json.dia });");
    await expect(code.locator(".cm-lintRange-error")).toHaveCount(0);
    await expect(tools.locator(".auto-entry-line")).toHaveText("contar_tareas · 1 entrada");
    await page.screenshot({ path: "e2e-boni/screenshots/agent-tools.png" });
    await expect
      .poll(async () => (await lastAgent(page, id))?.params.tools)
      .toEqual([
        {
          name: "contar_tareas",
          inputs: [{ name: "dia", type: "date" }],
          code: "return $col('Tareas').count({ dia: $json.dia });",
        },
      ]);
    // Taken away, none is left, and the option with it.
    await tools.getByRole("button", { name: "Borrar", exact: true }).click();
    await expect.poll(async () => (await lastAgent(page, id))?.params.tools).toEqual([]);
  });

  test("AU-53 · «Respuesta» as «Campos» asks each field's name, type and line, and its options only for «Opciones»; the step after offers them by name before any test", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a04";
    const a = ordering(id);
    const filter = { id: "s_01jfiltrar", name: "Filtrar", type: "filter", params: {} };
    await openApp(page, "/?still", {
      automations: [
        {
          ...a,
          steps: [...a.steps, filter],
          arrows: [
            ...a.arrows,
            {
              from: { step: AGENT_ID, output: "main" },
              to: { step: filter.id, input: "main" },
            },
          ],
          places: [...a.places, { step: filter.id, x: 600, y: 0 }],
        } as never,
      ],
      agent: AGENT(),
      agenda: true,
    });
    await openCanvas(page, "Ordenar tareas", 3);
    await openStep(page, AGENT_ID);
    await param(page, "answer").getByRole("combobox", { name: "Respuesta" }).selectOption("fields");
    const fields = param(page, "fields");
    await fields.getByRole("button", { name: "Añadir", exact: true }).click();
    await fields.getByRole("textbox", { name: "Nombre" }).fill("urgencia");
    const type = fields.getByRole("combobox", { name: "Tipo" });
    await type.selectOption({ label: "Texto" });
    await expect(fields.getByText("Opciones", { exact: true })).toHaveCount(1); // the choice's own word
    await type.selectOption({ label: "Opciones" });
    const options = fields.getByRole("group", { name: "Opciones" });
    for (const [i, o] of ["Alta", "Baja"].entries()) {
      await options.getByRole("button", { name: "Añadir", exact: true }).click();
      await options.getByRole("textbox", { name: `Opción ${i + 1}` }).fill(o);
    }
    await fields.getByRole("textbox", { name: "Para qué es" }).fill("Cuánto corre prisa");
    await expect
      .poll(async () => (await lastAgent(page, id))?.params.fields)
      .toEqual([
        { key: "urgencia", type: "options", options: ["Alta", "Baja"], line: "Cuánto corre prisa" },
      ]);
    await view(page).getByRole("button", { name: "Cerrar", exact: true }).click();
    await openStep(page, filter.id);
    await param(page, "where").getByRole("button", { name: "Añadir filtro" }).click();
    await expect(param(page, "where").locator("option", { hasText: "urgencia" })).toHaveCount(1);
  });
});

test.describe("«Probar» of an «Agente» says what it would save (F15)", () => {
  test("AU-54 · its «Haría esto» has the row it would propose, as plain text, and that a run would ask first", async ({
    page,
  }) => {
    const title = "Pagar <b>el recibo</b>";
    const a = tested(
      "a_01jx8x0t2v4x6z8b0d2f4h7a05",
      {},
      {
        rows: {
          "in:main": ALL_DONE.s_inicio.rows["out:main"],
          "out:main": [{ json: { texto: "Hecho" }, label: {} }],
        },
        ms: 900,
        agent: {
          units: [
            {
              rounds: 1,
              more: 0,
              seen: [],
              lines: [{ op: "create", collection: "tareas", state: "tested" }],
            },
          ],
        },
        ai: { calls: 1, models: ["claude-ejemplo-grande"], ms: 900, cut: 0 },
        would: {
          asks: true,
          counts: [{ collection: "tareas", action: "create", n: 1 }],
          records: [{ collection: "tareas", action: "create", after: { titulo: title } }],
        },
        wouldWrite: 1,
      },
    );
    await openAgent(page, a);
    const did = salida(page).getByRole("region", { name: "Lo que hizo" });
    await expect(did.locator(".auto-did-lines li")).toHaveText([
      "Propondría 1 fila nueva en Tareas",
    ]);
    const would = salida(page).locator(".auto-would-code");
    await expect(would.locator(".auto-would-line")).toHaveText(["Crearía 1 fila en Tareas"]);
    await would.locator("summary").click();
    await expect(would).toContainText("Al ejecutarse, preguntaría antes de guardar");
    await expect(would.locator("tbody tr")).toHaveCount(1);
    await expect(would).toContainText(title);
    await expect(would.locator("b")).toHaveCount(0);
  });
});

test.describe("the four steps that read a text (F15)", () => {
  test("AU-57 · AU-46 · «Extraer datos», «Clasificar», «Resumir» and «Escribir texto» are under «Usar IA»; each shows only its own, with no connections, and «Largo» is behind «Añadir opción» of «Resumir»", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a06";
    await openApp(page, "/?still", {
      automations: [ordering(id, []) as never],
      agent: {
        ...AGENT(),
      },
      agenda: true,
    });
    await openCanvas(page, "Ordenar tareas", 2);
    const add = async (name: string) => {
      await page.locator(".auto-add-top").click();
      const panel = page.locator(".auto-panel");
      await expect(panel).toContainText("Usar IA");
      // The step added opens (AU-65).
      await panel.getByRole("button", { name, exact: true }).click();
      await expect(view(page)).toBeVisible();
    };
    const shows = view(page).locator(".auto-param[data-param]");
    const keys = () => shows.evaluateAll((all) => all.map((x) => x.getAttribute("data-param")));
    const close = () => view(page).getByRole("button", { name: "Cerrar", exact: true }).click();

    await add("Clasificar");
    expect(await keys()).toEqual(["text", "options", "model"]);
    await expect(table(page)).toHaveCount(0);
    const options = param(page, "options");
    for (const [i, o] of ["Casa", "Trabajo"].entries()) {
      await options.getByRole("button", { name: "Añadir", exact: true }).click();
      await options.getByRole("textbox", { name: `Opción ${i + 1}` }).fill(o);
    }
    await expect
      .poll(
        async () =>
          (await drafts(page, id))
            .at(-1)
            ?.steps.find((s) => (s as { type?: string }).type === "classify")?.params,
      )
      .toMatchObject({ options: ["Casa", "Trabajo"] });
    await close();
    await add("Resumir");
    expect(await keys()).toEqual(["text", "model"]);
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Largo" }).click();
    await expect(param(page, "length").getByRole("combobox", { name: "Largo" })).toHaveValue(
      "short",
    );
    await close();
    await add("Extraer datos");
    expect(await keys()).toEqual(["text", "fields", "model"]);
    await page.screenshot({ path: "e2e-boni/screenshots/reader-step.png" });
    await close();
    await add("Escribir texto");
    expect(await keys()).toEqual(["instructions", "text", "model"]);
  });
});

test.describe("an «Agente»'s code on the phone (F15)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-74 · AU-58 · AU-51 · on the phone the code of its reads and each tool are open to read, whole within the screen, and nothing can be typed, added or taken away", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const a = ordering("a_01jx8x0t2v4x6z8b0d2f4h7a07", [TAREAS()], {
      reads: "code",
      code: "return $col('Tareas').find({ hecha: false });",
      tools: [
        {
          name: "contar_tareas",
          inputs: [{ name: "dia", type: "date" }],
          code: "return $col('Tareas').count({ dia: $json.dia });",
        },
      ],
    });
    await openApp(page, "/?still", { automations: [a as never], agent: AGENT(), agenda: true });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText("Ordenar tareas", { exact: true }).first().tap();
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await card(page, AGENT_ID).tap();
    await expect(codeIn(page, "code")).toContainText("hecha: false");
    await expect(codeIn(page, "code")).toHaveAttribute("contenteditable", "false");
    const tools = param(page, "tools");
    await expect(tools.locator(".cm-content")).toContainText("count(");
    await expect(tools.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
    await expect(tools.getByRole("textbox", { name: "Nombre", exact: true })).toBeDisabled();
    for (const b of ["Añadir herramienta", "Añadir entrada", "Borrar", "Quitar la entrada 1"])
      await expect(tools.getByRole("button", { name: b })).toHaveCount(0);
    const wide = await tools.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth;
    });
    expect(wide).toBe(true);
    expect(await drafts(page, a.id)).toEqual([]);
  });
});

test.describe("his answers in the Bandeja (F15)", () => {
  const RUN = {
    automation: "a_01jx8x0t2v4x6z8b0d2f4h7a08",
    name: "Ordenar tareas",
    version: 2,
    run: "r_01jorden",
    startedBy: "schedule",
  };
  const row = (i: number) => ({
    step: AGENT_ID,
    stepName: "Analista",
    kind: "agent",
    byAgent: true,
    action: "create",
    collection: "tareas",
    name: "Tareas",
    row: null,
    values: { titulo: { name: "Título", value: `Tarea ${i}`, integrity: "own", outside: false } },
  });
  const ACCEPTED = [
    {
      step: AGENT_ID,
      stepName: "Analista",
      collection: "tareas",
      collectionName: "Tareas",
      action: "create",
      decided: 20,
      right: 18,
    },
  ];
  const proposal = (id: string, more: { accepted?: unknown; row?: number }) => ({
    id,
    tool: "automations.accept_run",
    view: {
      tool: "automations.accept_run",
      title: "Guardar lo que propuso una automatización",
      rows: [],
      run: {
        ...RUN,
        ...(more.row === undefined ? {} : { row: more.row }),
        count: 2,
        counts: [{ collection: "tareas", name: "Tareas", action: "create", n: 2 }],
        first: more.row === undefined ? [row(1), row(2)] : [row(more.row + 1)],
      },
    },
    ...(more.accepted ? { accepted: more.accepted } : {}),
    sources: [],
    created: Date.now() - 60_000,
    run: null,
    card:
      more.row === undefined
        ? null
        : {
            title: `Tarea ${more.row + 1}`,
            collection: { id: "t_tareas", key: "tareas", name: "Tareas", icon: "" },
            mode: "compact",
            fields: [],
            context: [],
          },
  });
  const openBandeja = async (page: Page, proposals: unknown[]) => {
    await openApp(page, "/?still", {
      automations: [ordering(RUN.automation) as never],
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals }],
        "GET api/agent/requests": [{ requests: [], learning: [] }],
      },
      agenda: true,
    });
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
  };
  const LINE = "Has aceptado 18 de las últimas 20 de «Analista» en Tareas";

  test("AU-42 · AU-208 · a run's card says what a model decided and how many of that step's proposals he accepted, above its buttons; from a server of before, only the first", async ({
    page,
  }) => {
    await openBandeja(page, [proposal("p_01jorden", { accepted: ACCEPTED })]);
    const one = page.locator(".run-proposal");
    await expect(one.first()).toContainText("decidido por un modelo");
    const line = one.locator(".inbox-accepted");
    await expect(line).toHaveText(LINE);
    const [said, buttons] = await Promise.all([
      line.boundingBox(),
      one.locator(".inbox-actions").first().boundingBox(),
    ]);
    expect(said && buttons && said.y + said.height <= buttons.y).toBe(true);
    await page.screenshot({ path: "e2e-boni/screenshots/run-proposal-accepted.png" });

    await openBandeja(page, [proposal("p_01jorden", {})]);
    await expect(one.first()).toContainText("decidido por un modelo");
    await expect(one.locator(".inbox-accepted")).toHaveCount(0);
  });

  test("AU-42 · AU-208 · a card of one row says a model decided it, and its count once opened", async ({
    page,
  }) => {
    await openBandeja(page, [proposal("p_01jfila", { row: 0, accepted: ACCEPTED })]);
    const one = page.locator(".inbox-panel .inbox-card");
    await expect(one).toHaveCount(1);
    await expect(one.locator(".inbox-kind")).toContainText("decidido por un modelo");
    await expect(one.locator(".inbox-accepted")).toHaveCount(0);
    await one.locator(".inbox-more").click();
    await expect(one.locator(".inbox-accepted")).toHaveText(LINE);
  });

  test("AU-208 · an answer that does not arrive leaves the card with its count, and says so", async ({
    page,
  }) => {
    await openBandeja(page, [proposal("p_01jorden", { accepted: ACCEPTED })]);
    const one = page.locator(".run-proposal");
    await fault(page, { on: "POST api/agent/proposals", status: 500, error: "disk" });
    await one.getByRole("button", { name: "Rechazar", exact: true }).click();
    await expect(one.getByRole("alert")).toBeVisible();
    await expect(one.locator(".inbox-accepted")).toHaveText(LINE);
  });

  test.describe("on the phone, in English", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("AU-208 · the count of a run's card is read whole within the screen", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await openApp(page, "/?still", {
        automations: [ordering(RUN.automation) as never],
        agent: {
          ...AGENT(),
          "GET api/agent/proposals": [
            { proposals: [proposal("p_01jorden", { accepted: ACCEPTED })] },
          ],
          "GET api/agent/requests": [{ requests: [], learning: [] }],
        },
        agenda: true,
        language: "en",
      });
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Inbox/ })
        .tap();
      const line = page.locator(".run-proposal .inbox-accepted");
      await expect(line).toHaveText("You accepted 18 of the last 20 of “Analista” in Tareas");
      const cut = await line.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.left < 0 || r.right > window.innerWidth || el.scrollWidth > el.clientWidth + 1;
      });
      expect(cut).toBe(false);
    });
  });

  test("accepted by telling Boni (task 256), its card says which automation asks and what it changes, and the Bandeja no longer counts it", async ({
    page,
  }) => {
    const asks = {
      name: "Ordenar tareas",
      counts: [{ collection: "tareas", name: "Tareas", action: "update", n: 4 }],
      rows: ["Regar las plantas", "Medir la mesa"],
    };
    const turn = {
      run: "r_accept",
      replies: [],
      pending: null,
      proposals: [],
      notices: [],
      error: null,
      changed: false,
    };
    await openApp(page, "/?still", {
      agent: {
        ...AGENT(),
        "GET api/agent/proposals": [{ proposals: [proposal("p_01jorden", {})] }],
        "GET api/agent/requests": [{ requests: [], learning: [] }],
        "POST api/agent/turn": [
          {
            ...turn,
            status: "waiting",
            pending: {
              kind: "confirm",
              id: "c_accept",
              view: {
                tool: "inbox.accept",
                title: "Aceptar",
                rows: [
                  {
                    arg: "proposals.0",
                    role: "proposal",
                    value: "Ordenar tareas (modificar 4 en Tareas)",
                    integrity: "external",
                    sources: ["model"],
                    marks: [],
                    asks,
                    word: "past",
                  },
                ],
              },
            },
          },
        ],
        "POST api/agent/confirm": [
          { ...turn, status: "stopped", error: "tool-proposal-changed" },
          { ...turn, status: "stopped", error: "tool-proposal-stale" },
        ],
      },
    });
    const top = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
    await expect(top).toHaveText("Bandeja (1)");
    await page.keyboard.press("Control+e");
    const win = page.getByRole("dialog", { name: "Boni" });
    const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
    await box.fill("pulsa Aceptar");
    await box.press("Enter");
    const row = win.locator(".confirm-card .confirm-row");
    await expect(row.locator("dt")).toHaveText("Propuesta");
    await expect(row.locator("dd")).toContainText(
      "Ordenar tareas: modificar 4 filas en Tareas · «Regar las plantas», «Medir la mesa» y 2 más",
    );
    // What its card in the Bandeja says of it now goes with it (task 258).
    await expect(row.locator("dd")).toContainText("· Pasado");
    await page.screenshot({ path: "e2e-boni/screenshots/inbox-accept-card.png" });
    // His yes, and by then its card says another thing: it stays in the Bandeja, and is asked again.
    await win.getByRole("button", { name: "Sí, aceptar" }).click();
    await expect(win).toContainText("Esa propuesta ha cambiado desde que la viste");
    await expect(top).toHaveText("Bandeja (1)");
    await box.fill("pulsa Aceptar");
    await box.press("Enter");
    // His yes, and by then a row had changed: Boni says it, and the Bandeja is read again.
    await elsewhere(page, "POST", "api/agent/proposals/p_01jorden/reject", {});
    await win.getByRole("button", { name: "Sí, aceptar" }).click();
    await expect(win).toContainText("Esa propuesta había caducado");
    await expect(top).not.toContainText("(1)");
  });
});

test.describe("«Permiso» of a «Colección» (F15)", () => {
  test("AU-208 · beside «Permiso» it says how many of its answers he accepted, from 5 on and in the mode published", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a09";
    const base = ordering(id);
    const guardar = "s_01jguardar";
    const cell = { step: guardar, collection: "tareas", action: "create", mode: "ask" };
    await openApp(page, "/?still", {
      automations: [
        {
          ...base,
          steps: [
            base.steps[0],
            {
              id: guardar,
              name: "Crear en Tareas",
              type: "collection",
              params: { action: "create", collection: "tareas", permission: "ask" },
            },
          ],
          arrows: [
            { from: { step: "s_inicio", output: "main" }, to: { step: guardar, input: "main" } },
          ],
          places: [base.places[0], { step: guardar, x: 300, y: 0 }],
          learning: [{ ...cell, decided: 20, right: 18 }],
        } as never,
      ],
      agent: AGENT(),
      agenda: true,
    });
    await openCanvas(page, "Ordenar tareas", 2);
    await openStep(page, guardar);
    const permission = param(page, "permission");
    await expect(permission.locator("[data-learned]")).toHaveText("18 de 20 aceptadas");
    await permission.getByRole("combobox").selectOption("yes");
    await expect(permission.locator("[data-learned]")).toHaveCount(0);
  });

  test("AU-202 · a run's reply shows whole and as plain text in the run opened, and in its «Responder»'s SALIDA; with a server of before, its first 200 characters", async ({
    page,
  }) => {
    const answers = "s_01jresponde";
    const base = ordering("a_01jx8x0t2v4x6z8b0d2f4h7a11", []);
    const text = `<b>Listo</b> ${"Hay sitio en la estantería. ".repeat(20)}Fin.`;
    const run = (id: string, over: object) => ({
      id,
      at: Date.now() - 3_600_000,
      version: 1,
      state: "done",
      ms: 40,
      line: { writes: [], asked: [], outside: false, reply: text.slice(0, 200) },
      steps: {
        s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 },
        [answers]: { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 5 },
      },
      ...over,
    });
    await openApp(page, "/?still", {
      automations: [
        {
          ...base,
          steps: [
            base.steps[0],
            { id: answers, name: "Responder", type: "reply", params: { text: "Listo" } },
          ],
          arrows: [
            { from: { step: "s_inicio", output: "main" }, to: { step: answers, input: "main" } },
          ],
          places: [base.places[0], { step: answers, x: 300, y: 0 }],
          published: { versions: 1 },
          runs: [
            run("r_01jentera", { reply: { step: answers, text } }),
            run("r_01jantes", { at: Date.now() - 3_600_000 * 2 }),
          ],
        } as never,
      ],
      agent: AGENT(),
      agenda: true,
    });
    await openCanvas(page, "Ordenar tareas", 2);
    await page.getByRole("tab", { name: "Ejecuciones" }).click();
    const reply = page.locator(".auto-run-reply");
    await expect(reply).toHaveText(text);
    await expect(reply.locator("b")).toHaveCount(0);
    await page.screenshot({ path: "e2e-boni/screenshots/run-reply.png" });
    // A low window: it scrolls, by the keyboard too.
    await page.setViewportSize({ width: 1440, height: 240 });
    await reply.focus();
    await page.keyboard.press("End");
    await expect.poll(() => reply.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStep(page, answers);
    await expect(page.getByRole("region", { name: "Respuesta" }).locator("p")).toHaveText(text);
    await page.keyboard.press("Escape");
    await page.locator(".auto-runs-item").nth(1).click();
    await expect(reply).toHaveText(text.slice(0, 200).trim());
  });
});

/** Another tab renames the automation meanwhile: what this one saves next is refused. */
const renamedElsewhere = (page: Page, id: string) =>
  page.evaluate(async (path) => {
    const { request } = (
      window as unknown as {
        boniDesktop: { request(m: string, p: string, b?: unknown): Promise<{ body: string }> };
      }
    ).boniDesktop;
    const { rev, automation } = JSON.parse((await request("GET", path)).body);
    await request("PUT", `${path}/draft`, {
      automation: { ...automation, name: "Ordenar todo" },
      rev,
    });
  }, `api/agent/automations/${id}`);
/** A box of the «Agente»'s «Ejemplos» by its name, and its «Añadir» (D-118). */
const example = (page: Page, name: string, n = 1) =>
  param(page, "examples").getByRole("textbox", { name: `${name} · Ejemplo ${n}` });
const addExample = (page: Page) =>
  param(page, "examples").getByRole("button", { name: "Añadir", exact: true }).click();

test.describe("what an «Agente» holds, when something goes wrong (F15)", () => {
  const TOOL = {
    name: "contar_tareas",
    inputs: [{ name: "dia", type: "date" }],
    code: "return $col('Tareas').count({ dia: $json.dia });",
  };
  const toolName = (page: Page) =>
    param(page, "tools").getByRole("textbox", { name: "Nombre", exact: true });
  const openTool = (page: Page) => param(page, "tools").locator(".auto-entry-line").first().click();
  const names = async (page: Page, id: string) =>
    ((await lastAgent(page, id))?.params.tools as { name: string }[] | undefined)?.map(
      (x) => x.name,
    );

  test("AU-211 · D-118 · «Ejemplos» of an «Agente» is behind «Añadir opción»: its day, what comes in and what to save, where empty is «Nada»; typed with the server down it stays and is saved later, Tab goes on, and Ctrl+Z undoes it", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a21";
    await openAgent(page, ordering(id));
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Ejemplos" }).click();
    const kept = async () => (await lastAgent(page, id))?.params.examples;
    await addExample(page);
    await example(page, "Llega").fill("nota: Boletín de octubre");
    await expect(example(page, "Debe guardar")).toHaveAttribute("placeholder", "Nada");
    await param(page, "examples").getByLabel("Día · Ejemplo 1").fill("2026-10-01");
    const one = { read: "nota: Boletín de octubre", want: "", day: "2026-10-01" };
    await expect.poll(kept).toEqual([one]);
    await serverDown(page, true);
    await example(page, "Llega").focus();
    await page.keyboard.press("Tab");
    await expect(example(page, "Debe guardar")).toBeFocused();
    await page.keyboard.type("tareas");
    await expect(saved(page)).toContainText("Sin guardar");
    await serverDown(page, false);
    await page.keyboard.press("Escape");
    await saved(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect(await kept()).toEqual([{ ...one, want: "tareas" }]);
    // With no network, the same.
    const offline = (v: boolean) =>
      page.evaluate((x) => {
        (window as unknown as { __offline: boolean }).__offline = x;
      }, v);
    await offline(true);
    await example(page, "Debe guardar").fill("eventos");
    await expect(saved(page)).toContainText("Sin guardar");
    await expect(example(page, "Debe guardar")).toHaveValue("eventos");
    await offline(false);
    await saved(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect(await kept()).toEqual([{ ...one, want: "eventos" }]);
    await page.keyboard.press("Control+z");
    await expect.poll(kept).toEqual([{ ...one, want: "tareas" }]);
    // What is typed is one step of «Deshacer».
    await page.keyboard.press("Control+z");
    await expect.poll(kept).toEqual([one]);
  });

  test("AU-211 · D-118 · five examples at most and 1,500 characters a side; one typed over a draft changed in another tab stays and is saved with «Sobrescribir», and one typed right before closing goes with the draft", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a22";
    const four = Array.from({ length: 4 }, (_, i) => ({ read: `nota: Boletín ${i}`, want: "" }));
    await openAgent(page, ordering(id, [TAREAS()], { examples: four }));
    const add = param(page, "examples").getByRole("button", { name: "Añadir", exact: true });
    await addExample(page);
    await expect(add).toHaveCount(0);
    await example(page, "Llega", 5).fill("x".repeat(1501));
    await expect(example(page, "Llega", 5)).toHaveValue("x".repeat(1500));
    await param(page, "examples").getByRole("button", { name: "Borrar: Ejemplo 5" }).click();
    await expect(add).toBeVisible();
    await expect(saved(page)).toHaveText("Guardado");
    const kept = async () => (await lastAgent(page, id))?.params.examples;
    await expect.poll(kept).toEqual(four);

    await renamedElsewhere(page, id);
    await example(page, "Debe guardar").fill("tareas");
    await expect(saved(page)).toContainText("Cambiada en otro sitio");
    await expect(example(page, "Debe guardar")).toHaveValue("tareas");
    await page.keyboard.press("Escape");
    await saved(page).getByRole("button", { name: "Sobrescribir" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    const [first, ...rest] = four;
    expect(await kept()).toEqual([{ ...first, want: "tareas" }, ...rest]);

    await example(page, "Debe guardar").fill("eventos");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      window.dispatchEvent(new Event("pagehide"));
    });
    // At once, not after the pause of typing.
    expect(await kept()).toEqual([{ ...first, want: "eventos" }, ...rest]);
  });

  test("AU-58 · with the server down a tool's name typed stays and the header says «Sin guardar»; refused as changed in another tab it stays too, and is saved over with «Sobrescribir»", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a12";
    await openAgent(page, ordering(id, [TAREAS()], { tools: [TOOL] }));
    await openTool(page);
    await serverDown(page, true);
    await toolName(page).fill("contar_dia");
    await expect(saved(page)).toContainText("Sin guardar");
    await expect(toolName(page)).toHaveValue("contar_dia");
    await serverDown(page, false);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await saved(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect(await names(page, id)).toEqual(["contar_dia"]);
    // Another tab renames the automation meanwhile: this one's change is refused and kept.
    await renamedElsewhere(page, id);
    await openStep(page, AGENT_ID);
    await openTool(page);
    await toolName(page).fill("contar_abiertas");
    await expect(saved(page)).toContainText("Cambiada en otro sitio");
    await expect(toolName(page)).toHaveValue("contar_abiertas");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await saved(page).getByRole("button", { name: "Sobrescribir" }).click();
    await expect(saved(page)).toHaveText("Guardado");
    expect(await names(page, id)).toEqual(["contar_abiertas"]);
  });

  test("AU-58 · AU-52 · closed right after typing, the tool and the field's line go with the draft", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a13";
    await openAgent(page, ordering(id, [TAREAS()], { tools: [TOOL] }));
    await limitsOf(page, "tareas").locator("summary").click();
    await page
      .getByRole("combobox", { name: "Crear · Título" })
      .selectOption({ label: "Decidido por un modelo" });
    await expect.poll(async () => (await drafts(page, id)).length).toBe(1);
    await openTool(page);
    await toolName(page).fill("contar_dia");
    await page
      .getByRole("textbox", { name: "Para qué es · Crear · Título" })
      .fill("Qué hay que hacer");
    const before = (await drafts(page, id)).length;
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      window.dispatchEvent(new Event("pagehide"));
    });
    // At once, not after the pause of typing.
    expect(await drafts(page, id)).toHaveLength(before + 1);
    expect(await names(page, id)).toEqual(["contar_dia"]);
    expect((await lastConnection(page, id, "tareas"))?.create).toMatchObject({
      lines: { titulo: "Qué hay que hacer" },
    });
  });

  test("AU-53 · twelve fields at most: with them there is no «Añadir», and one taken away brings it back", async ({
    page,
  }) => {
    const fields = Array.from({ length: 12 }, (_, i) => ({ key: `campo_${i + 1}`, type: "text" }));
    await openAgent(
      page,
      ordering("a_01jx8x0t2v4x6z8b0d2f4h7a16", [], { answer: "fields", fields }),
    );
    const list = param(page, "fields");
    await expect(list.locator(".auto-entry-line")).toHaveCount(12);
    await expect(list.getByRole("button", { name: "Añadir", exact: true })).toHaveCount(0);
    await list.getByRole("button", { name: "Borrar", exact: true }).first().click();
    await expect(list.getByRole("button", { name: "Añadir", exact: true })).toBeVisible();
  });

  test("AU-58 · eight tools at most, and names of 40 characters; one taken away comes back whole with Ctrl+Z; Esc in a name leaves the field with what was typed, and Tab goes on to its inputs", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4h7a14";
    const eight = Array.from({ length: 8 }, (_, i) => ({ ...TOOL, name: `contar_${i + 1}` }));
    await openAgent(page, ordering(id, [TAREAS()], { tools: eight }));
    const tools = param(page, "tools");
    const add = tools.getByRole("button", { name: "Añadir herramienta" });
    await expect(tools.locator(".auto-entry-line")).toHaveCount(8);
    await expect(add).toHaveCount(0);
    await tools.getByRole("button", { name: "Borrar", exact: true }).first().click();
    await expect(tools.locator(".auto-entry-line")).toHaveCount(7);
    await expect(add).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(tools.locator(".auto-entry-line")).toHaveCount(8);
    await expect
      .poll(async () => (await lastAgent(page, id))?.params.tools ?? eight)
      .toEqual(eight);
    await openTool(page);
    await toolName(page).fill("a".repeat(60));
    await expect(toolName(page)).toHaveValue("a".repeat(40));
    await toolName(page).press("Tab");
    await expect(tools.getByRole("textbox", { name: "Nombre de la entrada 1" })).toBeFocused();
    await toolName(page).focus();
    await page.keyboard.press("Escape");
    await expect(view(page)).toBeVisible();
    await expect(toolName(page)).toHaveValue("a".repeat(40));
    await expect(toolName(page)).not.toBeFocused();
  });

  test.describe("on the phone, in English", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("AU-58 · AU-52 · AU-202 · D-118 · an example, a tool, a field's expression and a run's reply are read whole within the screen", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const id = "a_01jx8x0t2v4x6z8b0d2f4h7a15";
      const text = "The shelf has room for three more books. ".repeat(12).trim();
      const a = ordering(
        id,
        [
          TAREAS({
            create: {
              mode: "ask",
              limit: 20,
              fields: ["titulo"],
              lines: { titulo: "What to do" },
              fixed: { dia: { expr: "{{ $now }}" } },
            },
          }),
        ],
        {
          tools: [TOOL],
          examples: [{ day: "2026-10-01", read: `note: ${"minutes ".repeat(20)}`, want: "" }],
        },
      );
      await openApp(page, "/?still", {
        automations: [
          {
            ...a,
            published: { versions: 1 },
            runs: [
              {
                id: "r_01jenglish",
                at: Date.now() - 3_600_000,
                version: 1,
                state: "done",
                ms: 40,
                line: { writes: [], asked: [], outside: false, reply: text.slice(0, 200) },
                reply: { step: AGENT_ID, text },
                steps: { s_inicio: { state: "done", in: {}, out: { main: 1 }, ms: 5 } },
              },
            ],
          } as never,
        ],
        agent: AGENT(),
        agenda: true,
        language: "en",
      });
      const inside = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.right <= window.innerWidth;
      };
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Pages/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Automations" }).tap();
      await page.getByText("Ordenar tareas", { exact: true }).first().tap();
      await card(page, AGENT_ID).tap();
      await expect(param(page, "tools").locator(".auto-entry-line")).toHaveText(
        "contar_tareas · 1 input",
      );
      expect(await param(page, "tools").evaluate(inside)).toBe(true);
      // «Ejemplos» is there to read (D-118): nothing to add nor to erase.
      const examples = param(page, "examples");
      await expect(examples.getByRole("textbox", { name: "Comes in · Example 1" })).toHaveValue(
        /^note: minutes/,
      );
      await expect(examples.getByRole("button", { name: /^(Add|Erase)/ })).toHaveCount(0);
      expect(await examples.evaluate(inside)).toBe(true);
      const limits = limitsOf(page, "tareas");
      await limits.locator("summary").tap();
      await expect(limits).toContainText("Expression");
      await expect(limits.getByRole("textbox", { name: /What it is for/ }).first()).toHaveValue(
        "What to do",
      );
      expect(await limits.evaluate(inside)).toBe(true);
      await page.screenshot({ path: "e2e-boni/screenshots/agent-tools-phone.png" });
      await view(page).getByRole("button", { name: "Close", exact: true }).tap();
      await page.getByRole("tab", { name: "Runs" }).tap();
      await page.locator(".auto-runs-item").first().tap();
      const reply = page.locator(".auto-run-reply");
      await expect(reply).toHaveText(text);
      expect(await reply.evaluate(inside)).toBe(true);
      await page.screenshot({ path: "e2e-boni/screenshots/run-reply-phone.png" });
    });
  });
});
