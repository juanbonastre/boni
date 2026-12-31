import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { newId } from "../packages/entities/src/index.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, head, launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

/**
 * Task 89 in the real desktop app, over the real server (docs/automatizaciones.md AU-145): a package made of an automation is
 * kept as a file by the app's own way to save, that file is installed with a collection of its own beside his, and what it
 * brought does nothing until it is published; published, it writes in the new collection. No model is called.
 */
let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-paquetes-"));
  const env = {
    ...process.env,
    BONI_DB: join(dir, "boni-calendar.db"),
    BONI_PASSWORD: PASSWORD,
  };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [
      { key: "libro", name: "Libros", folder: "libros/", fields: { Páginas: "number" } },
      { key: "aviso", name: "Apuntes", folder: "apuntes/", fields: { Motivo: "text" } },
    ],
    { "libros/Corto.md": "---\nPáginas: 90\n---\n", "libros/Largo.md": "---\nPáginas: 700\n---\n" },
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

const step = (id: string, name: string, type: string, params: Record<string, unknown> = {}) => ({
  id: `s_01kx${id.padEnd(9, "0")}`,
  name,
  type,
  params,
});
const automations = (w: Page) =>
  w.locator(".sidebar").getByRole("button", { name: "Automatizaciones", exact: true }).click();
/** «Paquetes»; from an automation, the list is one «Volver» away. */
async function packages(w: Page) {
  await automations(w);
  const back = w.getByRole("button", { name: "Volver a Automatizaciones" });
  if (await back.isVisible()) await back.click();
  await w.locator(".flows-more").click();
  await w.getByRole("menuitem", { name: "Paquetes", exact: true }).click();
}
const window = (w: Page, name: string) => w.getByRole("dialog", { name });
const titles = async (w: Page, type: string): Promise<unknown[]> =>
  (await ask(w, "GET", `api/data/types/${type}/rows`)).rows
    .flatMap((r: { values: Record<string, unknown> }) => Object.values(r.values))
    .filter((v: unknown) => typeof v === "string")
    .sort();

test("AU-145 · a package made, kept as a file, installed beside his own and published by him, over the real server", async () => {
  test.setTimeout(180_000);
  const desktop = app as ElectronApplication;
  const w = await desktop.firstWindow();
  await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name: "Apuntar los libros",
      steps: [
        step("inicio", "Inicio", "manual"),
        step("busca", "Buscar", "collection", { collection: "libro", action: "find" }),
        step("apunta", "Apuntar", "collection", {
          collection: "aviso",
          action: "create",
          permission: "yes",
          fields: [{ field: "title", value: { expr: "Leer {{ $json.title }}" } }],
        }),
      ],
      arrows: [
        ["inicio", "busca"],
        ["busca", "apunta"],
      ].map(([from, to]) => ({
        from: { step: step(from as string, "", "").id, output: "main" },
        to: { step: step(to as string, "", "").id, input: "main" },
      })),
      settings: {},
    },
  });
  // Where the app keeps it: chosen here in place of the system's dialog, which no test can answer.
  const file = join(dir, "paquete.json");
  await desktop.evaluate(({ BrowserWindow }, path) => {
    for (const x of BrowserWindow.getAllWindows())
      x.webContents.session.on("will-download", (_e, item) => item.setSavePath(path));
  }, file);

  await packages(w);
  await window(w, "Paquetes").getByRole("button", { name: "Crear paquete" }).click();
  const making = window(w, "Crear paquete");
  await making.getByLabel("Nombre").fill("Lecturas");
  await making.getByRole("checkbox", { name: "Apuntar los libros", exact: true }).check();
  await making.getByRole("button", { name: "Continuar" }).click();
  await expect(making).toContainText("Libros");
  await making.getByRole("button", { name: "Guardar archivo" }).click();
  await expect
    .poll(() => {
      try {
        return (JSON.parse(readFileSync(file, "utf8")) as { name?: string }).name;
      } catch {
        return null;
      }
    })
    .toBe("Lecturas");
  // Not a row of his is in it.
  expect(readFileSync(file, "utf8")).not.toContain("Largo");

  const picker = w.waitForEvent("filechooser");
  await window(w, "Paquetes").getByRole("button", { name: "Instalar paquete…" }).click();
  await (await picker).setFiles(file);
  const looking = window(w, "Instalar «Lecturas»");
  await expect(looking.locator(".auto-pack-plan li", { hasText: "Se usa la tuya" })).toHaveCount(2);
  const notes = looking.locator(".auto-pack-plan li").filter({ hasText: /^Apuntes/ });
  await notes.getByRole("button", { name: "Crear otra" }).click();
  await expect(looking).toContainText("Se crea «Apuntes (2)»");
  await looking.getByRole("button", { name: "Instalar", exact: true }).click();
  const mine = window(w, "Paquetes").getByRole("region", { name: "Lecturas" });
  await expect(mine).toContainText("Sin publicar");
  await expect(mine).toContainText("Apuntes (2)");
  await w.keyboard.press("Escape");
  await expect(w.locator(".db-table tbody")).toContainText("Paquete «Lecturas»");

  // It does nothing until he publishes it; its «Sí» came lowered, so what it writes waits for his yes.
  const {
    packages: [made],
  } = await ask(w, "GET", "api/agent/automations/packages");
  expect(made.automations).toMatchObject([{ state: "unpublished" }]);
  await packages(w);
  await mine.getByRole("button", { name: "Apuntar los libros" }).click();
  await expect(w.locator(".auto-card")).toHaveCount(3);
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const publishing = w.locator(".auto-modal");
  await expect(publishing).toContainText("Crea filas en Apuntes (2) · pregunta");
  await publishing.getByRole("button", { name: "Publicar versión 1" }).click();
  await expect(head(w)).toContainText("Versión 1");
  const { automation } = await ask(w, "GET", `api/agent/automations/${made.automations[0].id}`);
  await ask(w, "POST", `api/agent/automations/${made.automations[0].id}/run`, {
    trigger: automation.steps[0].id,
    fields: {},
  });
  await expect
    .poll(async () => (await ask(w, "GET", "api/agent/proposals")).proposals.length, {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  expect(await titles(w, made.collections[0].id)).toEqual([]);

  // «Quitar» takes it all away, for the new collection is empty.
  await packages(w);
  await mine.getByRole("button", { name: "Quitar" }).click();
  await expect(mine).toHaveCount(0);
  await expect(w.locator(".toast")).toContainText("«Lecturas» quitado.");
  expect(await titles(w, "t_aviso")).toEqual([]);
});

test("D-170 · AU-145 · a view of his own in a file comes back from it to «Tus vistas», over the real server", async () => {
  test.setTimeout(120_000);
  const w = await (app as ElectronApplication).firstWindow();
  await w.keyboard.press("Escape");
  const id = newId("e");
  const spec = {
    version: 1,
    shape: "cards",
    slots: [{ id: "paginas", name: "Páginas", kind: "number" }],
    calcs: [{ id: "horas", name: "Horas", code: "$json.paginas / 30" }],
    pieces: [
      { type: "title" },
      { type: "bar", slot: "paginas", of: 1000 },
      { type: "value", slot: "horas" },
    ],
  };
  const { view } = await ask(w, "POST", "api/views", {
    id,
    name: "Ficha",
    spec,
    madeFor: "t_libro",
  });
  const { text } = await ask(w, "POST", "api/agent/automations/packages/file", {
    name: "Fichas",
    about: "",
    automations: [],
    pages: [],
    views: [id],
  });
  // In another account it would not be there: here, he takes his away.
  await ask(w, "DELETE", `api/views/${id}?base=${view.version}`);
  await packages(w);
  const picker = w.waitForEvent("filechooser");
  await window(w, "Paquetes").getByRole("button", { name: "Instalar paquete…" }).click();
  await (await picker).setFiles({
    name: "fichas.boni.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  const looking = window(w, "Instalar «Fichas»");
  await expect(looking.locator(".own-bar-says")).toHaveText("60 %");
  await looking.getByRole("button", { name: "Instalar", exact: true }).click();
  const mine = window(w, "Paquetes").getByRole("region", { name: "Fichas" });
  await mine.getByRole("button", { name: "Ficha", exact: true }).click();
  const yours = window(w, "Tus vistas");
  await expect(yours).toContainText("De: Fichas");
  await w.keyboard.press("Escape");
  await packages(w);
  await mine.getByRole("button", { name: "Quitar" }).click();
  await expect(w.locator(".toast")).toContainText("Sus vistas están en la papelera.");
  expect((await ask(w, "GET", "api/views")).views).toEqual([]);
});
