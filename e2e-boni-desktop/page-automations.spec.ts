import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

/**
 * F17's criterion of done in the real desktop app over the real server (docs/automatizaciones.md §8): in a page, a
 * button «Calcular» takes the month and the category of two controls and draws a chart with what an automation
 * computes; another, «Explicar», passes them to an «Agente» and its answer comes out in a text of the page. The model
 * is a script behind the provider's own address (`ANTHROPIC_BASE_URL`): what a real one answers is evaluated by hand.
 */
let dir = "";
let server: Server | null = null;
let model: HttpServer | null = null;
let app: ElectronApplication | null = null;
/** What the model was sent, as text: one entry a round. */
const sent: string[] = [];
const SAID = "En noviembre, **25 €** en cafés";
/** What the model answers next, and what it waits for before it does. */
let saying = SAID;
let hold: Promise<void> | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-paginas-"));
  model = createServer((req, res) => {
    let body = "";
    req.on("data", (b) => {
      body += b;
    });
    req.on("end", async () => {
      await hold;
      const asked = JSON.parse(body) as { model: string; messages: { content: string }[] };
      sent.push(asked.messages[0]?.content ?? "");
      const plan = {
        version: 1,
        steps: [{ id: "fin", op: "call", tool: "answer", args: { texto: { lit: saying } } }],
      };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "msg_ejemplo",
          type: "message",
          role: "assistant",
          model: asked.model,
          content: [{ type: "text", text: JSON.stringify(plan) }],
          stop_reason: "end_turn",
          usage: { input_tokens: 100, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => model?.listen(0, "127.0.0.1", resolve));
  const at = model.address();
  const env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  const spent = (n: number, day: string, cat: string, kind: string) =>
    `---\nImporte: ${n}\nDía: ${day}\nCategoría: ${cat}\nTipo: ${kind}\n---\n# Ejemplo ${n}\n`;
  seed(
    store,
    [
      {
        key: "gasto",
        name: "Gastos",
        folder: "gastos/",
        fields: {
          Importe: "number",
          Día: "date",
          Categoría: { type: "select", options: ["Cafés", "Compra"] },
          Tipo: { type: "select", options: ["Fijo", "Variable"] },
        },
      },
    ],
    {
      "gastos/a.md": spent(20, "2026-11-04", "Cafés", "Fijo"),
      "gastos/b.md": spent(2, "2026-11-03", "Cafés", "Variable"),
      "gastos/c.md": spent(3, "2026-11-20", "Cafés", "Variable"),
      "gastos/d.md": spent(9, "2026-10-20", "Cafés", "Variable"),
      "gastos/e.md": spent(50, "2026-11-05", "Compra", "Variable"),
    },
  );
  store.close();
  server = await startServer({
    ...env,
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "clave-inventada-0087",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${typeof at === "object" && at ? at.port : 0}`,
  });
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  model?.closeAllConnections();
  model?.close();
  rmSync(dir, { recursive: true, force: true });
});

const cite = (c: string) => ({ expr: `{{ ${c} }}` });
/** A chain that asks for a month and a category, open to pages; made and published by the server's door. */
async function published(
  w: Page,
  name: string,
  steps: Record<string, unknown>[],
  fields: Record<string, unknown>[] = [
    { key: "mes", name: "Mes", type: "text" },
    { key: "categoria", name: "Categoría", type: "text" },
  ],
) {
  const all = [
    {
      id: "s_01kxinicio000",
      name: "Inicio",
      type: "manual",
      params: { fields, startFrom: ["page"] },
    },
    ...steps,
  ];
  const made = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name,
      steps: all,
      arrows: all.slice(1).map((s, i) => ({
        from: { step: all[i]?.id, output: "main" },
        to: { step: s.id, input: "main" },
      })),
      settings: {},
    },
  });
  const { rev } = await ask(w, "GET", `api/agent/automations/${made.id}/publish`);
  const done = await ask(w, "POST", `api/agent/automations/${made.id}/publish`, { rev });
  expect(done, `«${name}» published`).toMatchObject({ version: 1, enabled: true });
  return made.id as string;
}

test("AU-131 · AU-132 · AU-134 · AU-136 · F17's criterion: «Calcular» takes the month and the category and its chart shows; «Explicar» passes them to an «Agente» and its answer shows in a text", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const made = await ask(w, "POST", "api/pages", { title: "Mis gastos" });
  const page = made.page.id as string;
  const button = (id: string, label: string, flow: string) => ({
    id,
    type: "action",
    label,
    does: "flow",
    flow,
    inputs: { mes: "$b_mes", categoria: "$b_cat" },
  });
  const spec = (calc: string, tell: string) => ({
    version: 1,
    blocks: [
      { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-11" },
      {
        id: "b_cat",
        type: "control",
        name: "Categoría",
        kind: "option",
        collection: "t_gasto",
        field: "f_categoria",
        value: "o_cafes",
      },
      button("b_calcular", "Calcular", calc),
      button("b_explicar", "Explicar", tell),
      {
        id: "b_grafica",
        type: "graph",
        title: "Gasto por tipo",
        collection: "t_gasto",
        shape: "bar",
        groupBy: "f_tipo",
        measure: "count",
        period: "all",
      },
      { id: "b_texto", type: "text", text: "Explicado:" },
    ],
  });
  await ask(w, "PUT", `api/pages/${page}`, { spec: spec("a_nada", "a_nada") });
  const calc = await published(w, "Gasto por tipo", [
    {
      id: "s_01kxsuma00000",
      name: "Sumar",
      type: "collection",
      params: {
        collection: "gasto",
        action: "aggregate",
        measure: "sum",
        field: "importe",
        groupBy: "tipo",
        where: [
          { field: "dia", op: "is", value: cite("$json.mes") },
          { field: "categoria", op: "is", value: cite("$json.categoria") },
        ],
      },
    },
    {
      id: "s_01kxgrafica00",
      name: "Mostrar",
      type: "pageShow",
      params: { page, block: "b_grafica", as: "chart" },
    },
  ]);
  const tell = await published(w, "Explicar el mes", [
    {
      id: "s_01kxagente000",
      name: "Agente",
      type: "agent",
      params: { instructions: "Explica en una frase el gasto de ese mes en esa categoría" },
    },
    {
      id: "s_01kxtexto0000",
      name: "Decir",
      type: "pageShow",
      params: { page, block: "b_texto", as: "text", text: cite("$('Agente').first().texto") },
    },
  ]);
  await ask(w, "PUT", `api/pages/${page}`, { spec: spec(calc, tell) });
  await w.reload();
  // Of «Páginas»: made while the app was still signing in, it is the page the app opens, in «Recientes» too.
  await w
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Mis gastos", exact: true })
    .click();

  await w.getByRole("button", { name: "Calcular", exact: true }).click();
  const drawn = w.locator('.blk[data-block="b_grafica"] .blk-shown');
  await expect(drawn).toContainText("Variable", { timeout: 30_000 });
  await expect(drawn).toContainText("Fijo");
  await expect(drawn.locator(".card-total-value")).toHaveText("25");
  await w.getByRole("button", { name: "Explicar", exact: true }).click();
  const said = w.locator('.blk[data-block="b_texto"] .blk-shown-text');
  await expect(said).toHaveText(SAID, { timeout: 30_000 });
  // The «Agente» was given what the two controls hold, the category by its name.
  expect(sent.join("\n")).toContain("2026-11");
  expect(sent.join("\n")).toContain("Cafés");

  // Another month: the chart says it is of other values until «Calcular» is pressed again; both stay after a reload.
  await w.getByLabel("Mes", { exact: true }).fill("2026-10");
  await expect(drawn.getByText("Con otros valores")).toBeVisible();
  await w.getByRole("button", { name: "Calcular", exact: true }).click();
  await expect(drawn.locator(".card-total-value")).toHaveText("9", { timeout: 30_000 });
  await expect(drawn.getByText("Con otros valores")).toHaveCount(0);
  await w.reload();
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Mis gastos", exact: true })
    .first()
    .click();
  await expect(drawn.locator(".card-total-value")).toHaveText("9");
  await expect(said).toHaveText(SAID);

  // Reloaded while the «Agente» still thinks: the run goes on in the server, and its answer shows when it ends.
  let release = () => {};
  hold = new Promise((done) => {
    release = done;
  });
  saying = "En octubre, 9 € en cafés";
  const rounds = sent.length;
  await w.getByRole("button", { name: "Explicar", exact: true }).click();
  await expect(w.locator('.blk[data-block="b_explicar"] .decide-btn')).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await w.reload();
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Mis gastos", exact: true })
    .first()
    .click();
  await expect(said).toHaveText(SAID);
  release();
  await expect(said).toHaveText("En octubre, 9 € en cafés", { timeout: 30_000 });
  expect(sent.length).toBe(rounds + 1);
  // Pressed in another device, the result shows here without touching anything.
  await w.getByLabel("Mes", { exact: true }).fill("2026-11");
  await expect(drawn.getByText("Con otros valores")).toBeVisible();
  await expect
    .poll(async () => JSON.stringify((await ask(w, "GET", `api/pages/${page}`)).page.spec))
    .toContain("2026-11");
  await ask(w, "POST", "api/agent/press", { page, block: "b_calcular" });
  await expect(drawn.locator(".card-total-value")).toHaveText("25", { timeout: 30_000 });

  // «Se inicia» in the list: the button of the page, computed.
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await expect(w.locator(".db-table")).toContainText("Botón «Calcular» de «Mis gastos»");
});

test("AU-116 · AU-134 · a control he changes and the page he opens start their automation, which reads the page's controls, shows a number and puts it in another control; it never starts itself, and one with an «Agente» waits for his word", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const page = (await ask(w, "POST", "api/pages", { title: "Mi mes" })).page.id as string;
  const spec = (change: Record<string, unknown>, open?: Record<string, unknown>) => ({
    version: 1,
    ...(open ? { onOpen: open } : {}),
    blocks: [
      {
        id: "b_mes",
        type: "control",
        name: "Mes",
        kind: "month",
        value: "2026-11",
        onChange: change,
      },
      {
        id: "b_cat",
        type: "control",
        name: "Categoría",
        kind: "option",
        collection: "t_gasto",
        field: "f_categoria",
        value: "o_cafes",
      },
      { id: "b_gastado", type: "control", name: "Gastado", kind: "number", onChange: change },
      {
        id: "b_total",
        type: "number",
        title: "Total del mes",
        collection: "t_gasto",
        measure: "count",
        period: "all",
      },
      { id: "b_dicho", type: "text", text: "Dicho:" },
    ],
  });
  await ask(w, "PUT", `api/pages/${page}`, { spec: spec({ flow: "a_nada" }) });
  const total = await published(w, "Total del mes", [
    { id: "s_01kxleer0000", name: "Leer", type: "pageRead", params: { page } },
    {
      id: "s_01kxsuma1000",
      name: "Sumar",
      type: "collection",
      params: {
        collection: "gasto",
        action: "aggregate",
        measure: "sum",
        field: "importe",
        where: [
          { field: "dia", op: "is", value: cite("$('Leer').first().b_mes") },
          { field: "categoria", op: "is", value: cite("$('Leer').first().b_cat") },
        ],
      },
    },
    {
      id: "s_01kxnumero00",
      name: "Mostrar",
      type: "pageShow",
      params: { page, block: "b_total", as: "number" },
    },
    {
      id: "s_01kxponer000",
      name: "Poner",
      type: "pageSet",
      params: { page, control: "b_gastado", value: cite("$('Sumar').first().sum_importe") },
    },
  ]);
  const tell = await published(w, "Contar el mes", [
    { id: "s_01kxagente1", name: "Agente", type: "agent", params: { instructions: "Di algo" } },
    {
      id: "s_01kxtexto10",
      name: "Decir",
      type: "pageShow",
      params: { page, block: "b_dicho", as: "text", text: cite("$('Agente').first().texto") },
    },
  ]);
  const runs = async (id: string) =>
    ((await ask(w, "GET", `api/agent/automations/${id}/runs`)).runs as unknown[]).length;
  const goTo = (name: string) =>
    w.locator(".sidebar").getByRole("button", { name, exact: true }).first().click();
  const rounds = sent.length;
  await ask(w, "PUT", `api/pages/${page}`, { spec: spec({ flow: total }, { flow: tell }) });
  await w.reload();
  await goTo("Mi mes");
  // One that uses the AI does not start because the page was opened: it says what is missing.
  await expect(w.locator(".toast")).toContainText("No se inicia sola", { timeout: 15_000 });

  const mes = w.getByLabel("Mes", { exact: true });
  const spent = w.getByLabel("Gastado", { exact: true });
  await mes.fill("2026-12");
  await mes.fill("2026-10");
  await expect(spent).toHaveValue("9", { timeout: 30_000 });
  await expect(w.locator('.blk[data-block="b_total"] .blk-shown')).toContainText("9");
  // The control it changed starts it too, when he is the one who changes it: this time nobody did.
  await w.waitForTimeout(2_000);
  expect(await runs(total)).toBe(1);
  // His hand on it does; and what it puts then is over what he wrote before it started.
  await spent.fill("7");
  await spent.press("Enter");
  await expect.poll(() => runs(total), { timeout: 15_000 }).toBe(2);
  await expect(spent).toHaveValue("9", { timeout: 30_000 });

  // Opened, with his word for the one that uses the AI; and only once for each time he comes.
  expect(await runs(tell)).toBe(0);
  expect(sent.length).toBe(rounds);
  saying = "Un mes tranquilo";
  const now = (await ask(w, "GET", `api/pages/${page}`)).page.spec;
  await ask(w, "PUT", `api/pages/${page}`, {
    spec: { ...now, onOpen: { flow: tell, acts: true } },
  });
  await goTo("Mis gastos");
  await goTo("Mi mes");
  await expect(w.locator('.blk[data-block="b_dicho"] .blk-shown-text')).toHaveText(
    "Un mes tranquilo",
    { timeout: 30_000 },
  );
  expect(await runs(tell)).toBe(1);
  await goTo("Automatizaciones");
  await expect(w.locator(".db-table")).toContainText("Al abrir «Mi mes»");
  await expect(w.locator(".db-table")).toContainText("Control «Mes» de «Mi mes» y 1 más");
});

test("AU-130 · AU-134 · AU-135 · AU-138 · AU-139 · a number takes its data from an automation and is always up to date, a row's menu starts another with it, a third opens a page; and the map draws them", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const make = async (title: string, blocks: Record<string, unknown>[]) => {
    const id = (await ask(w, "POST", "api/pages", { title })).page.id as string;
    await ask(w, "PUT", `api/pages/${id}`, { spec: { version: 1, blocks } });
    return id;
  };
  const detail = await make("El detalle", [{ id: "b_t", type: "text", text: "Lo que hay detrás" }]);
  const month = [{ key: "mes", name: "Mes", type: "text" }];
  const total = await published(
    w,
    "Lo gastado",
    [
      {
        id: "s_01kxsuma2000",
        name: "Sumar",
        type: "collection",
        params: {
          collection: "gasto",
          action: "aggregate",
          measure: "sum",
          field: "importe",
          where: [{ field: "dia", op: "is", value: cite("$json.mes") }],
        },
      },
    ],
    month,
  );
  const gasto = [{ key: "gasto", name: "Gasto", type: "row", collection: "gasto" }];
  await published(
    w,
    "Corregir el importe",
    [
      {
        id: "s_01kxleer2000",
        name: "Leer",
        type: "collection",
        params: { collection: "gasto", action: "get", row: cite("$json.gasto") },
      },
      {
        id: "s_01kxmodif200",
        name: "Modificar",
        type: "collection",
        params: {
          collection: "gasto",
          action: "update",
          target: "incoming",
          permission: "yes",
          fields: [{ field: "importe", value: 30 }],
        },
      },
    ],
    gasto,
  );
  const opens = await published(
    w,
    "Ir al detalle",
    [{ id: "s_01kxabrir200", name: "Abrir", type: "pageOpen", params: { page: detail } }],
    [],
  );
  await make("Mi panel", [
    { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-10" },
    {
      id: "b_total",
      type: "number",
      title: "Gastado",
      collection: "t_gasto",
      measure: "count",
      period: "all",
      feed: { flow: total, inputs: { mes: "$b_mes" } },
    },
    { id: "b_ir", type: "action", label: "Ver detalle", does: "flow", flow: opens },
    { id: "b_tabla", type: "database", source: "t_gasto", view: { layout: "table" } },
  ]);
  await w.reload();
  const goTo = (name: string) =>
    w.locator(".sidebar").getByRole("button", { name, exact: true }).first().click();
  await goTo("Mi panel");

  // As it opens, and as its control changes, with nobody pressing anything.
  const value = w.locator('.blk[data-block="b_total"] .kpi-value');
  await expect(value).toHaveText("9", { timeout: 15_000 });
  await w.getByLabel("Mes", { exact: true }).fill("2026-11");
  await expect(value).toHaveText("75", { timeout: 15_000 });

  // The row's menu: what it changes shows in the row and in the number, which nobody asked again.
  const row = w.locator('.blk[data-block="b_tabla"] tr[data-row]', { hasText: "Ejemplo 20" });
  await row.click({ button: "right" });
  await w.getByRole("menuitem", { name: "Ejecutar automatización…" }).click();
  await w.getByRole("menuitem", { name: "Corregir el importe" }).click();
  await expect(value).toHaveText("85", { timeout: 30_000 });
  await expect(row).toContainText("30");

  // «Ver en el mapa» of the number: the automation that feeds it beside it.
  await w.locator('.blk[data-block="b_total"]').click({ button: "right" });
  await w.getByRole("menuitem", { name: "Ver en el mapa" }).click();
  await expect(
    w.locator(".mp-card, .mp-frame-label", { hasText: "Lo gastado" }).first(),
  ).toBeVisible({ timeout: 15_000 });

  await goTo("Mi panel");
  await w.getByRole("button", { name: "Ver detalle" }).click();
  await expect(w.locator(".doc")).toContainText("Lo que hay detrás", { timeout: 30_000 });
});
