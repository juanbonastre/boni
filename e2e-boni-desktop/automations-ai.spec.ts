import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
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
 * F15's criterion of done in the real desktop app over the real server (docs/automatizaciones.md §8): an «Agente»
 * connected to two collections proposes a row in a third; without its permission to read one of them it says it
 * cannot; and every read is in the run's record. Then a notice pressed on this computer opens the run it is about.
 *
 * The model is a script behind the provider's own address (`ANTHROPIC_BASE_URL`), so what is tested is everything but
 * the model: what a real one answers is evaluated by hand, never here.
 */
test.describe.configure({ mode: "serial" });

let dir = "";
let server: Server | null = null;
let model: HttpServer | null = null;
let app: ElectronApplication | null = null;
/** What the model was sent, as text: one entry a round. */
const sent: string[] = [];

const call = (id: string, tool: string, args: Record<string, unknown>) => ({
  id,
  op: "call",
  tool,
  args,
});
const lit = (v: unknown) => ({ lit: v });
const find = (id: string, collection: string) =>
  call(id, "find", { collection: lit(collection), query: lit({ limit: 5 }) });
const answer = (texto: string) => call("fin", "answer", { texto: lit(texto) });
/** The script: it reads both collections; told that one is not let, it says so; else it proposes a note. */
function planFor(request: string) {
  if (!request.includes('"lee_tarea"'))
    return [find("lee_tarea", "tarea"), find("lee_proyecto", "proyecto")];
  if (request.includes("read-off") || request.includes("not-connected"))
    return [answer("No puedo leer Proyectos")];
  return [
    call("nueva", "create", {
      collection: lit("nota"),
      fields: { fn: "obj", args: [lit("title"), lit("Repaso de la semana")] },
    }),
    answer("He propuesto una nota"),
  ];
}

const START = {
  id: "s_01kxmano0000",
  name: "Disparado por el usuario",
  type: "manual",
  params: { fields: [] },
};
const arrow = (from: { id: string }, to: { id: string }) => ({
  from: { step: from.id, output: "main" },
  to: { step: to.id, input: "main" },
});
/** Made and published through the server's door, as «Publicar» does. */
async function published(w: Page, name: string, step: { id: string }) {
  const made = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name,
      steps: [START, step],
      arrows: [arrow(START, step)],
      settings: {},
    },
  });
  const id = made.id as string;
  const { rev } = await ask(w, "GET", `api/agent/automations/${id}/publish`);
  const done = await ask(w, "POST", `api/agent/automations/${id}/publish`, { rev });
  expect(done, `«${name}» published`).toMatchObject({ version: 1, enabled: true });
  return id;
}
/** «Ejecutar» of the automation open, and its run done or waiting, open. */
async function execute(w: Page) {
  await head(w).getByRole("button", { name: "Más" }).click();
  await w.getByRole("menuitem", { name: "Ejecutar", exact: true }).click();
  await expect(runItems(w)).toHaveCount(1, { timeout: 30_000 });
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-ia-"));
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
      const request = messages[0]?.content ?? "";
      sent.push(request);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "msg_ejemplo",
          type: "message",
          role: "assistant",
          model: asked,
          content: [
            { type: "text", text: JSON.stringify({ version: 1, steps: planFor(request) }) },
          ],
          stop_reason: "end_turn",
          usage: { input_tokens: 100, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => model?.listen(0, "127.0.0.1", resolve));
  const at = model.address();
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
      { key: "tarea", name: "Tareas", folder: "tareas/", fields: { Nota: "text" } },
      { key: "proyecto", name: "Proyectos", folder: "proyectos/", fields: { Nota: "text" } },
      { key: "nota", name: "Notas", folder: "notas/", fields: { Tema: "text" } },
    ],
    {
      "tareas/una.md": "---\nNota: ejemplo\n---\n# Regar las plantas\n",
      "tareas/dos.md": "---\nNota: ejemplo\n---\n# Comprar bombillas\n",
      "proyectos/uno.md": "---\nNota: ejemplo\n---\n# Arreglar la terraza\n",
    },
  );
  store.close();
  server = await startServer({
    ...env,
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "clave-inventada-0129",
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

/** An «Agente» that reads «Tareas» and, as `reads` says, «Proyectos», and proposes in «Notas». */
const agent = (id: string, reads: boolean) => {
  const none = { create: false, update: false, remove: false };
  return {
    id,
    name: "Analista",
    type: "agent",
    params: { instructions: "Mira las tareas y los proyectos y propón una nota" },
    connections: [
      { collection: "tarea", read: {}, ...none },
      { collection: "proyecto", read: reads ? {} : false, ...none },
      {
        collection: "nota",
        read: false,
        ...none,
        create: { mode: "ask", limit: 20, fields: ["title", "tema"] },
      },
    ],
  };
};

test("AU-198 · an «Agente» reads two collections and proposes a row; with reading one of them set to «No» it answers that it cannot, and each read shows in the run", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const did = w.getByRole("region", { name: "Lo que hizo" });
  const openRun = async (step: string) => {
    await expect(runBar(w)).toContainText("Completada", { timeout: 60_000 });
    await w.locator(`.auto-run-canvas .auto-card[data-step="${step}"]`).dblclick();
    await expect(did).toBeVisible();
  };

  await published(w, "Repasar la semana", agent("s_01kxanalista", true));
  await openAutomation(w, "Repasar la semana", 2);
  await execute(w);
  await openRun("s_01kxanalista");
  await expect(did).toContainText("Buscó 2 filas en Tareas");
  await expect(did).toContainText("Buscó 1 fila en Proyectos");
  await expect(did).toContainText("Propuso 1 fila nueva en Notas");
  await expect(did.locator(".auto-did-head")).toContainText("2 rondas · 2 llamadas al modelo");
  // What it read reached the model by its rows, and nothing was saved: the note waits for him in the Bandeja.
  expect(sent).toHaveLength(2);
  expect(sent[1]).toContain("Regar las plantas");
  expect(sent[1]).toContain("Arreglar la terraza");
  const notes = async () =>
    ((await ask(w, "GET", "api/data/types")).types as { key?: string; count: number }[]).find(
      (t) => t.key === "nota",
    )?.count;
  expect(await notes()).toBe(0);
  await runBar(w).getByRole("button", { name: "Ver en la Bandeja" }).click();
  const page = w.locator(".proposal-page");
  await expect(page.locator(".pp-title")).toHaveText("Repaso de la semana");
  await expect(page).toContainText("decidido por un modelo");
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect.poll(notes, { timeout: 30_000 }).toBe(1);

  sent.length = 0;
  await published(w, "Repasar sin proyectos", agent("s_01kxanalist2", false));
  await openAutomation(w, "Repasar sin proyectos", 2);
  await execute(w);
  await openRun("s_01kxanalist2");
  await expect(did).toContainText("Buscó 2 filas en Tareas");
  await expect(did).not.toContainText(/Buscó \d+ filas? en Proyectos/);
  await expect(did).toContainText("Quiso buscar en Proyectos · su conexión no lo deja");
  await expect(w.locator(".auto-view")).toContainText("No puedo leer Proyectos");
  // Nothing of the collection it may not read went to the model, and nothing waits.
  expect(sent.join("\n")).not.toContain("Arreglar la terraza");
  await expect(runBar(w).locator(".auto-run-proposal")).toHaveCount(0);
});

type Kept = { bodies: string[]; last: { emit(event: string): boolean } | null };

test("AU-201 · AU-247 · AU-102 · a notice pressed on this computer opens its run: «Avisar»'s, and a question's, which is answered there", async () => {
  test.setTimeout(180_000);
  const a = app as ElectronApplication;
  const w = await a.firstWindow();
  // What the system is asked to show: CI's virtual screen has no notification server.
  await a.evaluate(({ Notification }) => {
    const g = globalThis as unknown as Kept;
    g.bodies = [];
    g.last = null;
    Notification.isSupported = () => true;
    Notification.prototype.show = function (
      this: { body: string } & { emit(event: string): boolean },
    ) {
      g.bodies.push(this.body);
      g.last = this;
    };
  });
  const bodies = () => a.evaluate(() => (globalThis as unknown as Kept).bodies);
  const press = () => a.evaluate(() => (globalThis as unknown as Kept).last?.emit("click"));
  const name = w.getByRole("textbox", { name: "Nombre de la automatización" });
  /** Run from its page, then the app left on another one, so that the notice is what opens the run. */
  const runAndLeave = async (title: string) => {
    await openAutomation(w, title, 2);
    await execute(w);
    await w
      .locator(".sidebar")
      .getByRole("button", { name: "Automatizaciones", exact: true })
      .click();
    await expect(name).toHaveCount(0);
  };

  await published(w, "Avisar del riego", {
    id: "s_01kxavisar00",
    name: "Avisar",
    type: "notify",
    params: { text: "Toca regar" },
  } as { id: string });
  await runAndLeave("Avisar del riego");
  await expect.poll(async () => (await bodies()).some((b) => b.includes("Toca regar"))).toBe(true);
  await press();
  await expect(name).toHaveValue("Avisar del riego");
  await expect(head(w).getByRole("tab", { name: "Ejecuciones" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(runBar(w)).toContainText("Completada");

  await published(w, "Preguntar por el riego", {
    id: "s_01kxpregunta0",
    name: "Preguntar",
    type: "ask",
    params: { question: "¿Riego hoy?", answer: "yesNo" },
  } as { id: string });
  await runAndLeave("Preguntar por el riego");
  await expect.poll(async () => (await bodies()).some((b) => b.includes("¿Riego hoy?"))).toBe(true);
  await press();
  await expect(name).toHaveValue("Preguntar por el riego");
  const question = w.locator(".auto-run-asks .auto-ask-question");
  await expect(question).toContainText("¿Riego hoy?");
  await question.getByText("Sí", { exact: true }).click();
  const send = question.getByRole("button", { name: "Enviar" });
  if (await send.count()) await send.click();
  await expect(runBar(w)).toContainText("Completada", { timeout: 30_000 });
});
