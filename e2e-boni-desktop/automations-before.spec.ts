import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { parseMessage } from "../packages/mail/src/mime.ts";
import {
  ask,
  head,
  launch,
  openAutomation,
  PASSWORD,
  runBar,
  runItems,
} from "./automations-kit.ts";
import { type Mailbox, startMailbox } from "./mailbox.ts";
import { type Server, startServer } from "./server.ts";

/**
 * F16's criterion of done in the real desktop app over the real server (docs/automatizaciones.md §8): the mail
 * automation opens in the canvas with its pieces and reads mail as before, a page's chat answers through its
 * automation, and nothing says «Formato anterior». And a mail is answered from its own window, up to his drafts (D-146).
 *
 * The mail is invented and comes from a mailbox on this machine (mailbox.ts); the model is a script behind the
 * provider's own address (`ANTHROPIC_BASE_URL`): what a real one reads is evaluated by hand, never here.
 */
test.describe.configure({ mode: "serial" });

let dir = "";
let server: Server | null = null;
let model: HttpServer | null = null;
let box: Mailbox | null = null;
let app: ElectronApplication | null = null;
/** What the model was sent, as text: one entry a call. */
const sent: string[] = [];

/** What the chat's «Agente» answers, read letter by letter; a figure is never the model's (D-62), nor HTML let in. */
const CHAT_SAYS = "Te quedan **tareas** pendientes";
/** What it writes as the answer to a mail (D-146). */
const ANSWER = "Hola, Lucía: te lo envío el jueves. Un saludo.";
/** The script: one task in the mail that asks for something, and the chat's answer. */
function modelSays(request: string): unknown {
  if (/write the user's answer to one e-mail/.test(request)) return { text: ANSWER };
  if (/find what it asks of the user/.test(request))
    return {
      items: /informe/.test(request)
        ? [
            {
              quote: "Envíame el informe",
              actor: "recipient",
              kind: "task",
              title: "Enviar el informe",
              due: null,
            },
          ]
        : [],
    };
  return {
    version: 1,
    steps: [{ id: "fin", op: "call", tool: "answer", args: { texto: { lit: CHAT_SAYS } } }],
  };
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-antes-"));
  model = createServer((req, res) => {
    let body = "";
    req.on("data", (b) => {
      body += b;
    });
    req.on("end", () => {
      const { model: asked } = JSON.parse(body) as { model: string };
      sent.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: "msg_ejemplo",
          type: "message",
          role: "assistant",
          model: asked,
          content: [{ type: "text", text: JSON.stringify(modelSays(body)) }],
          stop_reason: "end_turn",
          usage: { input_tokens: 100, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => model?.listen(0, "127.0.0.1", resolve));
  box = await startMailbox(dir);
  execFileSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", "apps/server/src/cli.ts", "add-user", "ejemplo"],
    { env: { ...process.env, BONI_DB: join(dir, "db.sqlite"), BONI_PASSWORD: PASSWORD } },
  );
  mkdirSync(join(dir, "users"), { recursive: true });
  const { openUserStore } = await import("../packages/store/src/index.ts");
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(store, [{ key: "tarea", name: "Tareas", folder: "tareas/", fields: { Nota: "text" } }], {
    "tareas/una.md": "---\nNota: ejemplo\n---\n# Regar las plantas\n",
  });
  store.close();
  server = await startServer({
    ...process.env,
    BONI_DB: join(dir, "db.sqlite"),
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "clave-inventada-0130",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}`,
    NODE_EXTRA_CA_CERTS: box.cert,
  });
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  model?.closeAllConnections();
  model?.close();
  box?.close();
  rmSync(dir, { recursive: true, force: true });
});

const window = () => (app as ElectronApplication).firstWindow();
/** «Tareas», as the server lists it: its id and how many there are. */
const tasks = async (w: Page) =>
  (
    (await ask(w, "GET", "api/data/types")).types as { id: string; key?: string; count: number }[]
  ).find((t) => t.key === "tarea") as { id: string; count: number };

test("AU-127 AU-150 · the mail automation opens in the new canvas with its pieces as steps; an invented mail that arrives is read and proposed as before, its run shows in «Ejecuciones», and nothing in the app says «Formato anterior»", async () => {
  test.setTimeout(180_000);
  const w = await window();
  await ask(w, "PUT", "api/mail", {
    host: "localhost",
    port: box?.port,
    user: "elena@example.com",
    password: "clave-inventada",
    collections: [(await tasks(w)).id],
  });
  // The first mail, which asks for nothing: with it the mailbox has its collection, and «Leer correo» what to read.
  box?.arrive("Novedades de octubre", "Las novedades del mes, sin nada que hacer.");
  await ask(w, "POST", "api/mail/check");

  // Boni's are in the list, all of the one format.
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  for (const name of ["Traer correo", "Leer correo"])
    await expect(w.locator(".db-table tbody tr").getByText(name, { exact: true })).toBeVisible();
  await expect(w.locator("body")).not.toContainText("Formato anterior");

  // Its pieces, each a step of the canvas with the name it always had.
  await openAutomation(w, "Leer correo", 10);
  await expect(head(w).locator(".auto-head-boni")).toHaveText("De: Boni");
  for (const piece of [
    "Llega un correo",
    "Regla del remitente",
    "Lectora",
    "Plegar hilo",
    "Decisora",
    "Crear en la elegida",
  ])
    await expect(w.locator(".auto-canvas")).toContainText(piece);

  // Another arrives, and this one asks for something.
  box?.arrive("Entrega del informe", "Hola. Envíame el informe cuando puedas, por favor.");
  await ask(w, "POST", "api/mail/check");
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w)).toHaveCount(2, { timeout: 30_000 });
  // The one that proposes: its task waits in the Bandeja, and is saved when he accepts it.
  const before = (await tasks(w)).count;
  await runItems(w).first().click();
  await expect(runBar(w)).toContainText("Completada");
  await expect(runBar(w)).toContainText("Propuso crear 1 fila en Tareas");
  await runBar(w).getByRole("button", { name: "Ver en la Bandeja" }).click();
  const page = w.locator(".proposal-page");
  await expect(page.locator(".pp-title")).toHaveText("Enviar el informe");
  await expect(page).toContainText("Entrega del informe");
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect.poll(async () => (await tasks(w)).count, { timeout: 30_000 }).toBe(before + 1);
  // Each mail went to the model once, and nothing said the old name on the way.
  for (const subject of ["Entrega del informe", "Novedades de octubre"])
    expect(sent.filter((x) => x.includes(subject))).toHaveLength(1);
  await expect(w.locator("body")).not.toContainText("Formato anterior");
});

test("D-146 · a mail seen in its window: its answer is prepared from what he says, corrected there and left in his drafts, in the conversation; nothing else goes to the mailbox", async () => {
  test.setTimeout(180_000);
  const w = await window();
  box?.arrive("Informe de noviembre", "Hola. Envíame el informe de noviembre, por favor.");
  await ask(w, "POST", "api/mail/check");
  await w.reload();
  const bandeja = w.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await bandeja.click();
  const asks = w.locator(".inbox-panel .inbox-card", { hasText: "Informe de noviembre" });
  await expect(asks).toHaveCount(1, { timeout: 30_000 });
  const waiting = await w.locator(".inbox-panel .inbox-card").count();
  const opened = (app as ElectronApplication).waitForEvent("window");
  await asks.getByRole("button", { name: "Ver correo" }).click();
  const mail = await opened;
  await expect(mail.locator(".mail-subject")).toHaveText("Informe de noviembre");
  await mail.getByRole("button", { name: "Preparar respuesta" }).click();
  await mail.getByRole("textbox", { name: "¿Qué quieres decirle?" }).fill("te lo envío el jueves");
  await mail.getByRole("button", { name: "Preparar", exact: true }).click();
  const card = mail.locator(".reply-card");
  await expect(card).toContainText("lucia.ejemplo@example.com", { timeout: 30_000 });
  const words = mail.getByRole("textbox", { name: "Texto de la respuesta" });
  await expect(words).toHaveValue(ANSWER);
  await words.fill(`${ANSWER}\n\nElena`);
  expect(box?.drafts).toEqual([]);
  await card.getByRole("button", { name: "Dejar en Borradores" }).click();
  await expect(card).toHaveCount(0);
  expect(box?.drafts).toHaveLength(1);
  expect(parseMessage(Buffer.from(box?.drafts[0] ?? ""))).toMatchObject({
    to: [{ name: "Lucía Ejemplo", address: "lucia.ejemplo@example.com" }],
    subject: "Re: Informe de noviembre",
    inReplyTo: "m3@example.com",
    text: `${ANSWER}\n\nElena`,
  });
  // Decided there, it is not left in the Bandeja of the main window.
  await expect(w.locator(".inbox-panel .reply-card")).toHaveCount(0);
  await expect(w.locator(".inbox-panel .inbox-card")).toHaveCount(waiting);
  await mail.close();
});

test("AU-137 · over the real server, a message in a page's chat starts its automation: the answer is read as plain text in the conversation, and its run is in «Ejecuciones» of the automation the block opens", async () => {
  test.setTimeout(180_000);
  const w = await window();
  const made = (await ask(w, "POST", "api/pages", { title: "Casa" })).page as { id: string };
  const chat = (await ask(w, "POST", "api/agent/chats", { page: made.id })).chat as {
    flow: string;
  };
  await ask(w, "PUT", `api/pages/${made.id}`, {
    spec: {
      version: 1,
      blocks: [
        {
          id: "b_total",
          type: "number",
          title: "Tareas",
          collection: (await tasks(w)).id,
          measure: "count",
          period: "all",
        },
        { id: "b_chat", type: "chat", flow: chat.flow },
      ],
    },
  });
  await w.reload();
  await w.locator(".sidebar").getByRole("button", { name: "Casa", exact: true }).first().click();
  const block = w.locator('.blk[data-block="b_chat"]');
  await block.getByRole("textbox").fill("¿Qué me queda?");
  await block.getByRole("button", { name: "Enviar" }).click();
  const win = w.getByRole("dialog", { name: "Boni" });
  await expect(win).toContainText(CHAT_SAYS, { timeout: 30_000 });
  await w.keyboard.press("Escape");

  await block.hover();
  await block.getByRole("button", { name: /^Mover o modificar/ }).click();
  await w.getByRole("menuitem", { name: "Modificar…" }).click();
  await w.locator(".side-panel").getByRole("button", { name: "Abrir la automatización" }).click();
  await expect(w.locator(".auto-canvas")).toContainText("Mensaje de chat");
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w)).toHaveCount(1, { timeout: 30_000 });
  await runItems(w).first().click();
  await expect(runBar(w)).toContainText("Completada");
  await expect(runBar(w)).toContainText(CHAT_SAYS);
});
