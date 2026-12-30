import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, launch, openAutomation, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

/**
 * What is left of F19 in the real desktop app over the real server (docs/automatizaciones.md §8, F19's criterion): in the
 * editor he asks for a notice when he goes over his budget and takes the change step by step (AU-141), then has a code
 * written for him (AU-39), and both work when he tries them.
 *
 * The model is a script behind the provider's own address (`ANTHROPIC_BASE_URL`), so what is tested is everything but
 * the model: what a real one answers is evaluated by hand (apps/server/eval/automations.ts), never here.
 */
test.describe.configure({ mode: "serial" });

let dir = "";
let box: ChildProcess | null = null;
let server: Server | null = null;
let model: HttpServer | null = null;
let app: ElectronApplication | null = null;
/** What the model was sent and what it answers next. */
const sent: string[] = [];
const answers: unknown[] = [];

const DRAFT = {
  format: FORMAT,
  id: "",
  version: 0,
  name: "Gasto del mes",
  steps: [
    { id: "s_01kxinicio000", name: "Inicio", type: "manual", params: { fields: [] } },
    {
      id: "s_01kxbuscar000",
      name: "Buscar gastos",
      type: "collection",
      params: { collection: "gasto", action: "find", limit: 100 },
    },
    {
      id: "s_01kxsumar0000",
      name: "Sumar",
      type: "group",
      params: { by: [], measures: [{ measure: "sum", field: "importe" }] },
    },
    { id: "s_01kxcodigo000", name: "Código", type: "code", params: { source: "return [];" } },
  ],
  arrows: [
    ["s_01kxinicio000", "s_01kxbuscar000"],
    ["s_01kxbuscar000", "s_01kxsumar0000"],
    ["s_01kxbuscar000", "s_01kxcodigo000"],
  ].map(([from, to]) => ({
    from: { step: from, output: "main" },
    to: { step: to, input: "main" },
  })),
  settings: {},
};

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-pedir-"));
  model = createServer((req, res) => {
    let body = "";
    req.on("data", (b) => {
      body += b;
    });
    req.on("end", () => {
      const { messages, model: asked } = JSON.parse(body) as {
        model: string;
        messages: { content: string }[];
      };
      sent.push(messages.map((m) => m.content).join("\n"));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "msg_ejemplo",
          type: "message",
          role: "assistant",
          model: asked,
          content: [{ type: "text", text: JSON.stringify(answers.shift() ?? {}) }],
          stop_reason: "end_turn",
          usage: { input_tokens: 100, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => model?.listen(0, "127.0.0.1", resolve));
  const at = model.address();
  const socket = join(dir, "caja.sock");
  box = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", join(ROOT, "apps", "sandbox", "src", "main.ts")],
    { env: { ...process.env, BONI_SANDBOX_SOCKET: socket }, stdio: ["ignore", "pipe", "inherit"] },
  );
  await new Promise<void>((resolve) => box?.stdout?.once("data", () => resolve()));
  const env = {
    ...process.env,
    BONI_DB: join(dir, "boni-calendar.db"),
    BONI_PASSWORD: PASSWORD,
    BONI_SANDBOX_SOCKET: socket,
  };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [{ key: "gasto", name: "Gastos", folder: "gastos/", fields: { Importe: "number" } }],
    {
      "gastos/uno.md": "---\nImporte: 320\n---\n# Alquiler de la furgoneta\n",
      "gastos/dos.md": "---\nImporte: 240\n---\n# Pintura azul\n",
    },
  );
  store.close();
  server = await startServer({
    ...env,
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "clave-inventada-0089",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${typeof at === "object" && at ? at.port : 0}`,
  });
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  box?.kill();
  model?.closeAllConnections();
  model?.close();
  rmSync(dir, { recursive: true, force: true });
});

const view = (w: Page) => w.locator(".auto-view");
let id = "";

test("AU-141 · D-112 · asked for a notice when he goes over his budget, Boni proposes it over the draft; he takes it step by step, and trying it tells him", async () => {
  test.setTimeout(120_000);
  const w = await (app as ElectronApplication).firstWindow();
  id = (await ask(w, "POST", "api/agent/automations", { automation: DRAFT })).id as string;
  await openAutomation(w, DRAFT.name, 4);
  const buscar = DRAFT.steps[1] as (typeof DRAFT.steps)[1];
  const over = { field: "sum_importe", op: "gt", value: 500 };
  const said = { mode: "perRow", text: { expr: "{{ 'Van ' + $json.sum_importe + ' €' }}" } };
  answers.push(
    // Its first answer cites a field that no row brings: it is told so, and asked once more.
    {
      steps: [
        {
          id: "new1",
          name: "Si se pasa",
          type: "if",
          params: { where: [{ ...over, field: "total" }] },
        },
        {
          id: "new2",
          name: "Avisar",
          type: "notify",
          params: { ...said, text: { expr: "{{ $json.total }}" } },
        },
      ],
      arrows: {
        add: [
          { from: "s_01kxsumar0000", to: "new1" },
          { from: { step: "new1", output: "yes" }, to: "new2" },
        ],
      },
    },
    {
      steps: [
        { ...buscar, params: { ...buscar.params, limit: 500 } },
        { id: "new1", name: "Si se pasa", type: "if", params: { where: [over] } },
        { id: "new2", name: "Avisar", type: "notify", params: said },
      ],
      arrows: {
        add: [
          { from: "s_01kxsumar0000", to: "new1" },
          { from: { step: "new1", output: "yes" }, to: "new2" },
        ],
      },
    },
  );
  await w.locator(".auto-test-bar").getByRole("button", { name: "Pedir a Boni" }).click();
  await w
    .getByRole("dialog")
    .getByRole("textbox")
    .fill("Añade un aviso si se pasa del presupuesto");
  await w.keyboard.press("Enter");
  const review = w.locator(".auto-asked");
  await expect(review.locator(".auto-asked-change label")).toHaveText([
    "Cambia «Buscar gastos»: parámetros",
    "Añade «Si se pasa»",
    "Añade «Avisar»",
  ]);
  // Asked twice, with the names of his fields and no value of a row.
  expect(sent).toHaveLength(2);
  expect(sent[0]).toContain("importe");
  expect(sent.join("")).not.toMatch(/furgoneta|Pintura|320|240/);
  // Nothing of it is in his draft: he takes the notice and not the other limit.
  const draft = async () => (await ask(w, "GET", `api/agent/automations/${id}`)).automation;
  expect((await draft()).steps).toHaveLength(4);
  await review.getByRole("checkbox", { name: /Buscar gastos/ }).uncheck();
  await review.getByRole("button", { name: "Aceptar" }).click();
  await expect(w.locator(".auto-card")).toHaveCount(6);
  await expect.poll(async () => (await draft()).steps.length).toBe(6);
  expect((await draft()).steps[1].params.limit).toBe(100);

  await w.locator(".auto-test-go").click();
  const notice = w.locator(".auto-card", { hasText: "Avisar" });
  await expect(notice).toHaveAttribute("data-state", "done", { timeout: 20_000 });
  await notice.dblclick();
  await expect(view(w)).toContainText("Van 560 €");
  await w.keyboard.press("Escape");
});

test("AU-39 · D-112 · a code written for him is text until he uses it, and then the step gives what he asked", async () => {
  test.setTimeout(120_000);
  const w = await (app as ElectronApplication).firstWindow();
  sent.length = 0;
  answers.push(
    { source: "return [{ mayor: Math.max(" },
    { source: "return [{ mayor: Math.max(...$input.all().map((r) => r.importe)) }];" },
  );
  await w.locator('.auto-card[data-step="s_01kxcodigo000"]').dblclick();
  const code = view(w).locator('.auto-param[data-param="source"]');
  await code.getByRole("button", { name: "Escribir con IA" }).click();
  const write = code.getByRole("region", { name: "Escribir con IA" });
  await write.getByRole("textbox").fill("El gasto más alto");
  await w.keyboard.press("Enter");
  await expect(write.locator("pre")).toContainText("Math.max(...");
  expect(sent).toHaveLength(2);
  expect(sent.join("")).not.toMatch(/furgoneta|Pintura|320|240/);
  await expect(code.locator(".cm-content")).toHaveText("return [];");
  await write.getByRole("button", { name: "Usar" }).click();
  await expect(code.locator(".cm-content")).toContainText("Math.max(...");
  await view(w).getByRole("button", { name: "Probar paso" }).first().click();
  await expect(view(w).getByRole("region", { name: "Salida" })).toContainText("320", {
    timeout: 20_000,
  });
});
