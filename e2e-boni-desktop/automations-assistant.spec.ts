import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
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
 * The assistant runs one of his automations when he asks (docs/automatizaciones.md AU-142, phase F18), in the real
 * desktop app over the real server: refused while «El asistente» is not ticked, then ticked and published in the
 * editor, confirmed on its card, its question answered in the conversation, its answer read there, and all of it taken
 * back with «Deshacer». The model is a script behind the provider's own address, as in automations-ai.spec.ts: which
 * automation a real one picks is evaluated by hand, never here.
 */
let dir = "";
let server: Server | null = null;
let model: HttpServer | null = null;
let app: ElectronApplication | null = null;
/** The automation the script asks for, and what the model was sent. */
let target = "";
const sent: string[] = [];

/** What the model answers, as its provider sends it: one call of the tool, event by event (D-176). */
const answer = (asked: string) => {
  const input = JSON.stringify({ id: target, fields: { titulo: "Largo" } });
  const events: [string, object][] = [
    [
      "message_start",
      {
        message: {
          id: "msg_ejemplo",
          type: "message",
          role: "assistant",
          model: asked,
          content: [],
          stop_reason: null,
          usage: { input_tokens: 100, output_tokens: 1 },
        },
      },
    ],
    [
      "content_block_start",
      {
        index: 0,
        content_block: {
          type: "tool_use",
          id: "toolu_ejemplo",
          name: "automations_run",
          input: {},
        },
      },
    ],
    ["content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: input } }],
    ["content_block_stop", { index: 0 }],
    ["message_delta", { delta: { stop_reason: "tool_use" }, usage: { output_tokens: 10 } }],
    ["message_stop", {}],
  ];
  return events
    .map(([type, more]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
    .join("");
};

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-asistente-"));
  model = createServer((req, res) => {
    let body = "";
    req.on("data", (b) => {
      body += b;
    });
    req.on("end", () => {
      sent.push(body);
      const { model: asked } = JSON.parse(body) as { model: string };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(answer(asked));
    });
  });
  await new Promise<void>((resolve) => model?.listen(0, "127.0.0.1", resolve));
  const env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(store, [{ key: "aviso", name: "Apuntes", folder: "apuntes/", fields: { Motivo: "text" } }], {
    "apuntes/Primero.md": "---\nMotivo: ejemplo\n---\n",
  });
  store.close();
  server = await startServer({
    ...env,
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "clave-de-ejemplo",
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}`,
  });
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  model?.close();
  rmSync(dir, { recursive: true, force: true });
});

const step = (id: string, name: string, type: string, params: Record<string, unknown> = {}) => ({
  id: `s_01kx${id.padEnd(9, "0")}`,
  name,
  type,
  params,
});
const cite = (c: string) => ({ expr: `{{ ${c} }}` });
/** The titles of «Apuntes», as they are now. */
const notes = async (w: Page): Promise<string[]> =>
  (await ask(w, "GET", "api/data/types/t_aviso/rows")).rows
    .map((r: { values: Record<string, unknown> }) => r.values.f_title)
    .sort();

test("AU-142 · AU-222 · AU-18 · he lets the assistant in the editor, asks, says yes on its card and answers its question; the row it wrote goes with «Deshacer»", async () => {
  test.setTimeout(180_000);
  const w = await (app as ElectronApplication).firstWindow();
  const steps = [
    step("inicio", "Inicio", "manual", {
      fields: [
        { key: "titulo", name: "Título", type: "text" },
        { key: "motivo", name: "Motivo", type: "text" },
      ],
    }),
    step("pregunta", "Preguntar", "ask", { question: "¿Lo apunto?", answer: "yesNo" }),
    step("apunta", "Apuntar", "collection", {
      collection: "aviso",
      action: "create",
      permission: "yes",
      fields: [{ field: "title", value: cite("$('Inicio').first().titulo") }],
    }),
    step("responde", "Responder", "reply", { as: "text", text: "Apuntado." }),
  ];
  const made = await ask(w, "POST", "api/agent/automations", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name: "Apuntar un libro",
      steps,
      arrows: steps.slice(1).map((s, i) => ({
        from: { step: steps[i]?.id, output: "main" },
        to: { step: s.id, input: "main" },
      })),
      settings: {},
    },
  });
  target = made.id as string;
  const publish = async (version: number) => {
    const { rev, problems } = await ask(w, "GET", `api/agent/automations/${target}/publish`);
    expect(problems ?? []).toEqual([]);
    const done = await ask(w, "POST", `api/agent/automations/${target}/publish`, { rev });
    expect(done).toMatchObject({ version, enabled: true });
  };
  await publish(1);

  const say = async (text: string) => {
    await w.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
    const box = w.getByRole("textbox", { name: "Escribe a Boni…" });
    await box.fill(text);
    await box.press("Enter");
  };
  const turn = w.locator(".turn").last();
  // Not open to it: no card, and what to tick, in words.
  await say("apunta «Largo» con mi automatización");
  await expect(turn.locator(".turn-error")).toContainText("marca «El asistente»", {
    timeout: 30_000,
  });
  await expect(w.locator(".confirm-card")).toHaveCount(0);

  await openAutomation(w, "Apuntar un libro", 4);
  await w.locator('.auto-card[data-step="s_01kxinicio000"]').dblclick();
  await w
    .locator('.auto-param[data-param="startFrom"]')
    .getByRole("checkbox", { name: "El asistente" })
    .check();
  await w.locator(".auto-view").getByRole("button", { name: "Cerrar" }).click();
  await head(w).getByRole("button", { name: "Publicar", exact: true }).click();
  const modal = w.locator(".auto-modal");
  await modal.getByRole("button", { name: "Publicar versión 2" }).click();
  await expect(modal).toHaveCount(0);

  await say("apunta «Largo» con mi automatización");
  const card = w.locator(".confirm-card");
  await expect(card).toContainText("Apuntar un libro", { timeout: 30_000 });
  await expect(card).toContainText("Título");
  await expect(card).toContainText("Largo");
  // What it asks for and the plan did not say is on the card too.
  await expect(card.locator(".confirm-row").last()).toHaveText("MotivoSin valor");
  await w.screenshot({ path: "e2e-boni-desktop/screenshots/asistente-tarjeta.png" });
  // It runs once he says yes, not before.
  expect((await ask(w, "GET", `api/agent/automations/${target}/runs`)).runs).toEqual([]);
  await card.getByRole("button", { name: /^Sí/ }).click();
  await expect(turn.locator(".ask")).toContainText("¿Lo apunto?", { timeout: 30_000 });
  expect(await notes(w)).toEqual(["Primero"]);
  await turn.locator(".ask").getByRole("button", { name: "Sí", exact: true }).click();
  await expect(turn).toContainText("Apuntado.", { timeout: 30_000 });
  expect(await notes(w)).toEqual(["Largo", "Primero"]);
  await w.screenshot({ path: "e2e-boni-desktop/screenshots/asistente-respuesta.png" });
  // The model was told which ones there are and what starts each, by the one list (AU-139).
  expect(sent.at(-1)).toContain("Apuntar un libro");

  await turn.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(() => notes(w)).toEqual(["Primero"]);
  await openAutomation(w, "Apuntar un libro", 4);
  await head(w).getByRole("tab", { name: "Ejecuciones" }).click();
  await expect(runItems(w)).toHaveCount(1);
  await expect(runItems(w).first()).toContainText("La ejecutó el asistente");
  await runItems(w).first().click();
  await expect(runBar(w)).toContainText("Deshecha");
});
