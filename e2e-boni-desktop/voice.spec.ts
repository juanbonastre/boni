// Dictating in Boni's desktop app (docs/conversacion.md §3.7, D-124): its own page gets the microphone and nothing
// else, and the recogniser's process says what it hears. Its files (670 MB) are not downloaded in a test: empty ones
// of their size stand for them, which the process cannot read, and that is said with a way to try again. By hand, with
// the real ones: `BONI_VOICE_FILES=<their folder> BONI_VOICE_WAV=<a recording> BONI_VOICE_WORDS=<some of its words>`,
// and `BONI_SPEECH_FILES=<the voice's folder>` to talk with him.
import { type ChildProcess, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";
import { inventedVoice } from "../apps/boni-web/src/core/inventedVoice.ts";
import { startServer } from "./server.ts";

const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
const { MODEL, SPEECH } = createRequire(import.meta.url)("../apps/boni-desktop/voice.cjs") as {
  MODEL: Model;
  SPEECH: Model;
};
interface Model {
  name: string;
  files: Record<string, number>;
}
const REAL = process.env.BONI_VOICE_FILES;
const REAL_SPEECH = process.env.BONI_SPEECH_FILES;

let dir = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-dictation-"));
  const env = {
    ...process.env,
    BONI_DB: join(dir, "boni-calendar.db"),
    BONI_PASSWORD: PASSWORD,
    BONI_WRITE: "1",
    ANTHROPIC_API_KEY: "",
  };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  const started = await startServer(env);
  server = started.process;
  for (const [folder, model, real] of [
    ["voice", MODEL, REAL],
    ["speech", SPEECH, REAL_SPEECH],
  ] as const) {
    const files = join(dir, "electron", folder, model.name);
    mkdirSync(files, { recursive: true });
    for (const [name, bytes] of Object.entries(model.files)) {
      if (real) symlinkSync(join(real, name), join(files, name));
      else {
        writeFileSync(join(files, name), "");
        truncateSync(join(files, name), bytes);
      }
    }
  }
  const bin = process.env.BONI_DESKTOP_BIN;
  app = await electron.launch({
    cwd: join(ROOT, "apps", "boni-desktop"),
    ...(bin ? { executablePath: bin } : {}),
    args: [
      ...(bin ? [] : ["."]),
      `--user-data-dir=${join(dir, "electron")}`,
      // A microphone and a camera that are not there; the question of who may use them is Boni's own.
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${process.env.BONI_VOICE_WAV ?? inventedVoice()}`,
    ],
    env: { ...process.env, XDG_CONFIG_HOME: join(dir, "config"), XDG_DATA_HOME: join(dir, "data") },
  });
  const w = await app.firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(started.url);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await w.keyboard.press("Escape");
  await w
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
});

test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  server?.kill();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

test("D-124 · Boni's page gets the microphone, and its recogniser answers or says that it could not", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  const bar = w.locator(".chat-composer");
  await bar.getByRole("button", { name: "Dictar", exact: true }).click();
  await expect(bar.locator(".chat-mic-time")).toHaveText(/^0:\d\d$/);
  if (REAL) {
    const words = process.env.BONI_VOICE_WORDS ?? "";
    await expect(bar.getByRole("textbox")).toHaveValue(new RegExp(words, "i"), { timeout: 60_000 });
    process.stdout.write(`${await bar.getByRole("textbox").inputValue()}\n`);
    return;
  }
  await expect(bar.getByRole("alert")).toHaveText("Faltan palabras", { timeout: 30_000 });
  await expect(bar.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Dictar", exact: true })).toBeVisible();
});

test("with the real files, what is said is sent when it ends, and the answer is said aloud", async () => {
  test.skip(!REAL || !REAL_SPEECH, "by hand, with the recogniser and the voice");
  const w = await (app as ElectronApplication).firstWindow();
  const bar = w.locator(".chat-composer");
  await bar.getByRole("button", { name: "Terminar de dictar" }).click();
  await expect(bar.getByRole("button", { name: "Dictar", exact: true })).toBeVisible();
  await bar.getByRole("textbox").fill("");
  await bar.getByRole("button", { name: "Hablar", exact: true }).click();
  const now = bar.locator(".chat-voice [role=status]");
  // This server has no model: the answer is that, and it is said as any other.
  await expect(now).toHaveText("Hablando", { timeout: 60_000 });
  process.stdout.write(`${await w.locator(".turn").last().innerText()}\n`);
  await expect(now).toHaveText("Te escucho", { timeout: 30_000 });
  await bar.getByRole("button", { name: "Dejar de hablar" }).click();
});

test("the camera is not given to it", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  const refused = await w.evaluate(() =>
    navigator.mediaDevices.getUserMedia({ video: true }).then(
      () => "given",
      (e: Error) => e.name,
    ),
  );
  expect(refused).toBe("NotAllowedError");
});
