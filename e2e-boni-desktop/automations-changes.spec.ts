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
 * The criterion of done of what starts by a change, in the real desktop app over the real server
 * (docs/automatizaciones.md §8, phase F18; AU-113): one notice per large expense, drawn in the editor from an empty
 * canvas; a repeated task marked done that creates the next, once; and the server stopped as a row waits its turn. No
 * model is called.
 */
let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
let env: NodeJS.ProcessEnv = {};

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-cambia-"));
  env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [
      { key: "compra", name: "Compras", folder: "compras/", fields: { Total: "number" } },
      {
        key: "labor",
        name: "Labores",
        folder: "labores/",
        fields: { Hecha: "checkbox", Repite: "checkbox" },
      },
    ],
    { "compras/Vieja.md": "---\nTotal: 900\n---\n", "labores/Otra.md": "---\nHecha: false\n---\n" },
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
  id: `s_01ky${id.padEnd(9, "0")}`,
  name,
  type,
  params,
});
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
async function published(w: Page, name: string, steps: Record<string, unknown>[]) {
  const id = await made(w, name, steps);
  const { rev } = await ask(w, "GET", `api/agent/automations/${id}/publish`);
  const done = await ask(w, "POST", `api/agent/automations/${id}/publish`, { rev });
  expect(done, `«${name}» published`).toMatchObject({ version: 1, enabled: true });
  return id;
}
const runsOf = async (w: Page, id: string) =>
  ((await ask(w, "GET", `api/agent/automations/${id}/runs`)).runs ?? []) as {
    id: string;
    state: string;
    startedBy: string;
    notice?: { text: string } | null;
  }[];
type Row = { id: string; version: number; values: Record<string, unknown> };
const rows = async (w: Page, key: string): Promise<Row[]> =>
  (await ask(w, "GET", `api/data/types/t_${key}/rows`)).rows;
const add = async (w: Page, key: string, values: Record<string, unknown>) =>
  (await ask(w, "POST", `api/data/types/t_${key}/rows`, { values })).row as Row;
const put = async (w: Page, id: string, values: Record<string, unknown>) =>
  (await ask(w, "PUT", `api/data/rows/${id}`, { values })).row as Row;
const titles = async (w: Page, key: string) =>
  (await rows(w, key)).map((r) => String(r.values.f_title)).sort();

test("AU-113 · the criterion of task 88: one notice per expense over 100, chosen in the editor, tried with the last one, and nothing for the ones from before", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const id = await made(w, "Avisar de lo caro", [
    step("cambia", "Cuando cambia una colección", "change", { on: ["created"] }),
    step("avisar", "Avisar", "notify", {
      text: cite("$json.title"),
      mode: "perRow",
      via: ["inbox"],
    }),
  ]);
  await openAutomation(w, "Avisar de lo caro", 2);
  await w.locator('.auto-card[data-step="s_01kycambia000"]').dblclick();
  const view = w.locator(".auto-view");
  const param = (key: string) => view.locator(`.auto-param[data-param="${key}"]`);
  await param("collection").locator("select").selectOption({ label: "Compras" });
  await param("where").getByRole("button", { name: "Añadir filtro" }).click();
  const filter = param("where").locator(".db-filter-row").first();
  await filter.getByRole("combobox", { name: "Propiedad" }).selectOption({ label: "Total" });
  await filter.locator("select").nth(1).selectOption("gt");
  await filter.locator("input").fill("100");
  // Reloaded as soon as it is typed: it was sent on the way out.
  await w.reload();
  await openAutomation(w, "Avisar de lo caro", 2);
  await w.locator('.auto-card[data-step="s_01kycambia000"]').dblclick();
  await expect(filter.locator("input")).toHaveValue("100");
  await view.getByRole("button", { name: "Probar paso" }).first().click();
  await expect(view.getByRole("region", { name: "Salida" })).toContainText("Vieja", {
    timeout: 30_000,
  });
  await view.getByRole("button", { name: "Cerrar" }).click();
  await expect(w.locator(".auto-card-name").first()).toHaveText("Cuando cambia Compras");
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const publish = w.locator(".auto-modal");
  await publish.getByRole("button", { name: "Publicar versión 1" }).click();
  await expect(publish).toHaveCount(0);

  await add(w, "compra", { f_title: "Pan", f_total: 3 });
  const big = await add(w, "compra", { f_title: "Sofá", f_total: 250 });
  // One still without its amount: it counts once it has it.
  const late = await add(w, "compra", { f_title: "Mesa" });
  await put(w, late.id, { f_total: 400 });
  await expect.poll(async () => (await runsOf(w, id)).length, { timeout: 60_000 }).toBe(2);
  await put(w, big.id, { f_title: "Sofá verde", f_total: 260 });
  await w.waitForTimeout(6_000);
  expect(await runsOf(w, id)).toMatchObject([
    { state: "done", startedBy: "change" },
    { state: "done", startedBy: "change" },
  ]);
  // Each told one thing, its expense.
  const told = [];
  for (const { id: run } of await runsOf(w, id)) {
    const at = `api/agent/automations/${id}/runs/${run}`;
    const { steps } = await ask(w, "GET", at);
    told.push(steps.s_01kyavisar000?.notices?.notices?.length);
  }
  expect(told).toEqual([1, 1]);
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w)).toHaveCount(2);
  await expect(runItems(w).first()).toContainText("Fila nueva en Compras");
  await runItems(w).last().click();
  await runBar(w).getByRole("button", { name: "Ver la fila" }).click();
  await expect(w.getByText("Sofá verde").first()).toBeVisible();
});

test("AU-113 · AU-190 · the criterion of task 88: a repeated task marked done creates the next, once, though the server was stopped as it waited its turn", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const id = await published(w, "Repetir la labor", [
    step("cambia", "Cambia", "change", {
      collection: "labor",
      on: ["updated"],
      fields: [{ field: "hecha" }],
      where: [
        { field: "hecha", op: "checked" },
        { field: "repite", op: "checked" },
      ],
    }),
    step("crea", "Crear", "collection", {
      collection: "labor",
      action: "create",
      permission: "yes",
      fields: [
        { field: "title", value: cite("$json.title") },
        { field: "repite", value: true },
      ],
    }),
  ]);
  const task = await add(w, "labor", { f_title: "Regar", f_repite: true });
  await w.waitForTimeout(12_000);
  await put(w, task.id, { f_hecha: true });
  const { port, process: running } = server as Server;
  const gone = new Promise((done) => running.once("exit", done));
  running.kill();
  await gone;
  server = await startServer({ ...env, BONI_WRITE: "1", ANTHROPIC_API_KEY: "" }, port);
  await expect
    .poll(() => titles(w, "labor"), { timeout: 60_000 })
    .toEqual(["Otra", "Regar", "Regar"]);
  await w.waitForTimeout(6_000);
  expect(await titles(w, "labor")).toEqual(["Otra", "Regar", "Regar"]);
  expect(await runsOf(w, id)).toMatchObject([{ state: "done", startedBy: "change" }]);
  // The list says what starts each one.
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await expect(w.locator(".db-table tbody tr", { hasText: "Repetir la labor" })).toContainText(
    "Cuando cambia una colección",
  );
});
