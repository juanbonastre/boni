import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import {
  ask,
  head,
  launch,
  openAutomation,
  PASSWORD,
  ROOT,
  runBar,
  runItems,
} from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

/**
 * F18's criterion of done in the real desktop app over the real server (docs/automatizaciones.md §8): an automation
 * calls another and goes on with the rows it gives back; one that waits goes on though the server was restarted; and one
 * that fails starts the one that hears it. No model is called.
 */
let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
let env: NodeJS.ProcessEnv = {};

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-llamar-"));
  env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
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
  rmSync(dir, { recursive: true, force: true });
});

const cite = (c: string) => ({ expr: `{{ ${c} }}` });
const step = (id: string, name: string, type: string, params: Record<string, unknown> = {}) => ({
  id: `s_01kx${id.padEnd(9, "0")}`,
  name,
  type,
  params,
});
const writes = (title: unknown) =>
  step("apunta", "Apuntar", "collection", {
    collection: "aviso",
    action: "create",
    permission: "yes",
    fields: [{ field: "title", value: title }],
  });
/** A chain made by the server's door: its id. */
async function made(w: Page, name: string, steps: Record<string, unknown>[]) {
  const a = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name,
      steps,
      arrows: steps.slice(1).map((s, i) => ({
        from: { step: steps[i]?.id, output: "main" },
        to: { step: s.id, input: "main" },
      })),
      settings: {},
    },
  });
  return a.id as string;
}
/** The same, published and on. */
async function published(w: Page, name: string, steps: Record<string, unknown>[]) {
  const id = await made(w, name, steps);
  const { rev } = await ask(w, "GET", `api/agent/automations/${id}/publish`);
  const done = await ask(w, "POST", `api/agent/automations/${id}/publish`, { rev });
  expect(done, `«${name}» published`).toMatchObject({ version: 1, enabled: true });
  return id;
}
const lastRun = async (w: Page, id: string) =>
  (await ask(w, "GET", `api/agent/automations/${id}/runs`)).runs?.[0];
const run = (w: Page, id: string) =>
  ask(w, "POST", `api/agent/automations/${id}/run`, { trigger: "s_01kxinicio000", fields: {} });
/** The titles of «Apuntes», as they are now. */
const notes = async (w: Page): Promise<string[]> =>
  (await ask(w, "GET", "api/data/types/t_aviso/rows")).rows.map(
    (r: { values: Record<string, unknown> }) => r.values.f_title,
  );
const start = (params: Record<string, unknown> = {}) => step("inicio", "Inicio", "manual", params);

test("AU-112 · F18's criterion: one calls another chosen by its name in the app, tried first and then run, and goes on with the rows it gives back", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const long = await published(w, "Libros largos", [
    start({
      fields: [{ key: "minimo", name: "Mínimo", type: "number" }],
      startFrom: ["automation"],
    }),
    step("busca", "Buscar", "collection", {
      collection: "libro",
      action: "find",
      where: [{ field: "paginas", op: "gt", value: cite("$json.minimo") }],
      limit: 10,
    }),
    step("devolver", "Devolver", "return"),
  ]);
  const caller = await made(w, "Apuntar los largos", [
    start(),
    step("llamar", "Llamar automatización", "call"),
    writes(cite("$json.title")),
  ]);
  await openAutomation(w, "Apuntar los largos", 3);
  await w.locator('.auto-card[data-step="s_01kxllamar000"]').dblclick();
  const view = w.locator(".auto-view");
  await view
    .locator('.auto-param[data-param="automation"] select')
    .selectOption({ label: "Libros largos" });
  await view.getByLabel("Mínimo", { exact: true }).fill("300");
  // Reloaded right after typing it: what he chose and wrote is there.
  await w.reload();
  await openAutomation(w, "Apuntar los largos", 3);
  await w.locator('.auto-card[data-step="s_01kxllamar000"]').dblclick();
  await expect(view.getByLabel("Mínimo", { exact: true })).toHaveValue("300");
  await view.getByRole("button", { name: "Probar paso" }).first().click();
  // Tried, the other one ran inside: its rows are here, and no run of it was kept.
  await expect(view).toContainText("Llamó a «Libros largos»", { timeout: 30_000 });
  await expect(view).toContainText("2 filas");
  expect(await lastRun(w, long)).toBeUndefined();
  await view.getByRole("button", { name: "Cerrar" }).click();
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const publish = w.locator(".auto-modal");
  await expect(publish).toContainText("Llama a «Libros largos»");
  await publish.getByRole("button", { name: "Publicar versión 1" }).click();
  await expect(publish).toHaveCount(0);
  await run(w, caller);
  await expect
    .poll(async () => (await notes(w)).sort(), { timeout: 30_000 })
    .toEqual(["Largo", "Medio"]);
  // The run of the one called says who called it, and goes to it.
  await openAutomation(w, "Libros largos", 3);
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w).first()).toContainText("La llamó «Apuntar los largos»");
  await runItems(w).first().click();
  await runBar(w).getByRole("button", { name: "Ver esa ejecución" }).click();
  await expect(head(w).getByRole("textbox")).toHaveValue("Apuntar los largos");
});

test("AU-119 · AU-118 · F18's criterion: one that waits goes on though the server was restarted meanwhile, and one that fails starts the one that hears it", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const waits = await published(w, "Apuntar luego", [
    start(),
    step("esperar", "Esperar", "wait", { how: "for", amount: 0.1, unit: "minutes" }),
    writes("Después de esperar"),
  ]);
  await run(w, waits);
  await expect.poll(async () => (await lastRun(w, waits))?.state).toBe("waiting");
  await openAutomation(w, "Apuntar luego", 3);
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w).first()).toContainText("Esperando · hasta");
  const { port, process: running } = server as Server;
  const gone = new Promise((done) => running.once("exit", done));
  running.kill();
  await gone;
  server = await startServer({ ...env, BONI_WRITE: "1", ANTHROPIC_API_KEY: "" }, port);
  await expect.poll(() => notes(w), { timeout: 90_000 }).toContain("Después de esperar");
  expect(await lastRun(w, waits)).toMatchObject({ state: "done" });

  const hears = await published(w, "Avisar de los fallos", [
    step("falla", "Falla una automatización", "failure", { which: "all" }),
    writes(cite("$json.name")),
  ]);
  const other = await published(w, "La que se apaga", [
    start({ startFrom: ["automation"] }),
    step("devolver", "Devolver", "return"),
  ]);
  const fails = await published(w, "La que falla", [
    start(),
    step("llamar", "Llamar automatización", "call", { automation: other }),
  ]);
  await ask(w, "PUT", `api/agent/automations/${other}/enabled`, { enabled: false });
  await run(w, fails);
  await expect.poll(() => notes(w), { timeout: 30_000 }).toContain("La que falla");
  expect(await lastRun(w, hears)).toMatchObject({ state: "done", startedBy: "failure" });
  await openAutomation(w, "Avisar de los fallos", 2);
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w).first()).toContainText("Falló «La que falla»");
});
