import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, head, launch, openAutomation, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

/**
 * Task 89 in the real desktop app, over the real server and the real box (docs/automatizaciones.md §5.12): a function
 * written and tried in «Funciones» and called by an automation, which goes on with its copy when the function changes
 * until it is published again (AU-147); and a template of «Nueva» made his (AU-146). No model is called.
 */
let dir = "";
let box: ChildProcess | null = null;
let server: Server | null = null;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-funciones-"));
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
  const book = (pages: number) => `---\nPáginas: ${pages}\n---\n`;
  seed(
    store,
    [
      { key: "libro", name: "Libros", folder: "libros/", fields: { Páginas: "number" } },
      { key: "aviso", name: "Apuntes", folder: "apuntes/", fields: { Motivo: "text" } },
    ],
    { "libros/Corto.md": book(90), "libros/Largo.md": book(700), "libros/Medio.md": book(320) },
  );
  store.close();
  server = await startServer({ ...env, BONI_WRITE: "1", ANTHROPIC_API_KEY: "" });
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  box?.kill();
  rmSync(dir, { recursive: true, force: true });
});

const START = "s_01kxinicio000";
const step = (id: string, name: string, type: string, params: Record<string, unknown> = {}) => ({
  id: `s_01kx${id.padEnd(9, "0")}`,
  name,
  type,
  params,
});
const notes = async (w: Page): Promise<string[]> =>
  (await ask(w, "GET", "api/data/types/t_aviso/rows")).rows
    .map((r: { values: Record<string, unknown> }) => r.values.f_title)
    .sort();
const functions = (w: Page) => w.getByRole("dialog", { name: "Funciones" });
async function openFunctions(w: Page) {
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  // From an automation, the list is one «Volver» away.
  const back = w.getByRole("button", { name: "Volver a Automatizaciones" });
  if (await back.isVisible()) await back.click();
  await w.locator(".flows-more").click();
  await w.getByRole("menuitem", { name: "Funciones", exact: true }).click();
}
async function writeCode(w: Page, text: string) {
  await functions(w).locator(".cm-content").click();
  await w.keyboard.press("Control+a");
  await w.keyboard.type(text, { delay: 5 });
}
async function publish(w: Page, n: number) {
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const box = w.locator(".auto-modal");
  await box.getByRole("button", { name: `Publicar versión ${n}` }).click();
  await expect(box).toHaveCount(0);
}

test("AU-147 · a function is written and tried in the box, an automation calls it, and changing it changes nothing that runs until it is published again", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  await openFunctions(w);
  const screen = functions(w);
  await screen.getByRole("button", { name: "Nueva función" }).click();
  await screen.getByRole("textbox", { name: "Nombre", exact: true }).fill("largos");
  await screen.getByRole("button", { name: "Añadir entrada" }).click();
  await screen.getByRole("textbox", { name: "Nombre de la entrada 1" }).fill("minimo");
  await screen
    .getByRole("combobox", { name: "Tipo de la entrada 1" })
    .selectOption({ label: "Número" });
  // It reads a collection by the connections of who calls it.
  await writeCode(
    w,
    "return $col('Libros').find({ limit: 10 }).filter((l) => l.paginas > $json.minimo).length;",
  );
  await w.keyboard.press("Escape");
  await screen.getByRole("button", { name: "Añadir prueba" }).click();
  await screen.getByRole("textbox", { name: "minimo", exact: true }).fill("300");
  await screen.getByRole("textbox", { name: "Debe dar" }).fill("3");
  await screen.getByRole("button", { name: "Probar", exact: true }).click();
  await expect(screen.locator(".auto-fns-result")).toHaveText("Fallida: 2", { timeout: 30_000 });
  await screen.getByRole("textbox", { name: "Debe dar" }).fill("2");
  await screen.getByRole("button", { name: "Probar", exact: true }).click();
  await expect(screen.locator(".auto-fns-result")).toHaveText("Superada");
  await screen.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(screen.getByRole("status").last()).toHaveText("Guardado");
  await w.keyboard.press("Escape");
  await expect(screen).toHaveCount(0);

  const { id } = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name: "Contar los largos",
      steps: [
        step("inicio", "Inicio", "manual"),
        {
          ...step("cuenta", "Contar", "code", {
            source: "return [{ n: 'Hay ' + $fn('largos', { minimo: 300 }) }];",
          }),
          connections: [
            { collection: "libro", read: {}, create: false, update: false, remove: false },
          ],
        },
        step("apunta", "Apuntar", "collection", {
          collection: "aviso",
          action: "create",
          permission: "yes",
          fields: [{ field: "title", value: { expr: "{{ $json.n }}" } }],
        }),
      ],
      arrows: [
        ["inicio", "cuenta"],
        ["cuenta", "apunta"],
      ].map(([from, to]) => ({
        from: { step: step(from as string, "", "").id, output: "main" },
        to: { step: step(to as string, "", "").id, input: "main" },
      })),
      settings: {},
    },
  });
  const run = () =>
    ask(w, "POST", `api/agent/automations/${id}/run`, { trigger: START, fields: {} });
  // Made by the server's door: the list is asked again on coming back to it.
  await w.locator(".sidebar").getByRole("button", { name: "Hoy", exact: true }).click();
  await openAutomation(w, "Contar los largos", 3);
  await publish(w, 1);
  await expect(head(w)).toContainText("Versión 1");
  await run();
  await expect.poll(() => notes(w), { timeout: 30_000 }).toEqual(["Hay 2"]);

  // Changed: what runs is as it was, and both screens say it.
  await openFunctions(w);
  await writeCode(w, "return $json.minimo;");
  await w.keyboard.press("Escape");
  await screen.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(screen.getByRole("region", { name: "Se usa en" })).toContainText(
    "Versión anterior: cambios sin publicar",
  );
  await run();
  await expect.poll(() => notes(w), { timeout: 30_000 }).toEqual(["Hay 2", "Hay 2"]);
  await screen.getByRole("button", { name: "Contar los largos" }).click();
  await expect(head(w)).toContainText("Con cambios");
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(w.locator(".auto-modal")).toContainText("Usa la función «largos» de ahora");
  await w.keyboard.press("Escape");
  await publish(w, 2);
  await expect(head(w)).toContainText("Versión 2");
  await run();
  await expect.poll(() => notes(w), { timeout: 30_000 }).toEqual(["Hay 2", "Hay 2", "Hay 300"]);
});

test("AU-61 AU-146 · reloaded right after choosing a template, its steps are there and it was made once (task 275)", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  const list = async () => {
    await w
      .locator(".sidebar")
      .getByRole("button", { name: "Automatizaciones", exact: true })
      .click();
    const back = w.getByRole("button", { name: "Volver a Automatizaciones" });
    if (await back.isVisible()) await back.click();
  };
  await list();
  await w.locator(".content").getByRole("button", { name: "Nueva", exact: true }).first().click();
  await w.locator(".auto-panel").getByRole("button", { name: "Avisarme si algo falla" }).click();
  await expect(w.locator(".auto-card")).toHaveCount(2);
  // At once: its creation is on its way, or done and not yet answered.
  await w.reload();
  await expect(w.locator(".auto-card")).toHaveCount(2);
  await expect(head(w)).toContainText("Guardado");
  await list();
  await expect(w.getByText("Avisarme si algo falla", { exact: true })).toHaveCount(1);
});

test("AU-146 · a template of «Nueva» is made his: it says what is left, and published it runs", async () => {
  test.setTimeout(120_000);
  const w = await (app as ElectronApplication).firstWindow();
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  const back = w.getByRole("button", { name: "Volver a Automatizaciones" });
  if (await back.isVisible()) await back.click();
  await w.locator(".content").getByRole("button", { name: "Nueva", exact: true }).first().click();
  await w
    .locator(".auto-panel")
    .getByRole("button", { name: "Avisarme cada día de unas filas" })
    .click();
  await expect(w.locator(".auto-card")).toHaveCount(3);
  await expect(head(w)).toContainText("Guardado");
  // Not one collection of his is named: publishing is stopped by that and by nothing else.
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const publishing = w.locator(".auto-modal");
  await expect(publishing.locator(".bad")).toHaveCount(1);
  await w.keyboard.press("Escape");
  await w.locator(".auto-card", { hasText: "Buscar filas" }).dblclick();
  await w
    .locator('.auto-view .auto-param[data-param="collection"] select')
    .selectOption({ label: "Libros" });
  await w.locator(".auto-view").getByRole("button", { name: "Cerrar" }).click();
  await publish(w, 1);
  await expect(head(w)).toContainText("Versión 1");
});
