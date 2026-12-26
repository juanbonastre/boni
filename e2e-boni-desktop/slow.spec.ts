// A slow server in the real desktop app (task 175, I-44): the real server behind a proxy that holds one request, the real main process cutting it at its 30 s; «Servidor lento» while it waits, gone by itself when it answers, «Tiempo de espera agotado» when it is cut.
import { type ChildProcess, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";
import { startServer } from "./server.ts";

const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
/** The request held: Settings › Decisiones asks it, and nothing else asks it on its own. */
const HELD = "/api/agent/decisions";

let dir = "";
let server: ChildProcess | null = null;
let proxy: Server | null = null;
let app: ElectronApplication | null = null;
let PROXY = "";
/** How long the proxy holds the next GET of HELD (ms); null lets it through at once, Infinity never answers it. */
let hold: number | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-slow-"));
  const env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  const started = await startServer({ ...env, ANTHROPIC_API_KEY: "clave-inventada-0175" });
  server = started.process;
  const target = new URL(started.url);
  // Everything goes through as it is, streams included; only HELD waits, as a server busy with a long read does.
  proxy = createServer((req, res) => {
    const forward = () => {
      const out = request(
        {
          host: target.hostname,
          port: target.port,
          method: req.method,
          path: req.url,
          headers: req.headers,
        },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      out.on("error", () => res.destroy());
      req.pipe(out);
    };
    const ms = req.method === "GET" && req.url?.startsWith(HELD) ? hold : null;
    if (ms === null) forward();
    else if (ms !== Number.POSITIVE_INFINITY) setTimeout(forward, ms);
    // Never answered: the app's main process cuts it at its limit.
  });
  await new Promise<void>((resolve) => proxy?.listen(0, "127.0.0.1", resolve));
  const a = proxy.address();
  PROXY = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  const bin = process.env.BONI_DESKTOP_BIN;
  mkdirSync(join(dir, "tmp"));
  app = await electron.launch({
    cwd: join(ROOT, "apps", "boni-desktop"),
    ...(bin ? { executablePath: bin } : {}),
    args: [...(bin ? [] : ["."]), `--user-data-dir=${join(dir, "electron")}`],
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(dir, "config"),
      XDG_DATA_HOME: join(dir, "data"),
      TMPDIR: join(dir, "tmp"),
    },
  });
});

test.afterAll(async () => {
  await app?.close();
  proxy?.closeAllConnections();
  proxy?.close();
  server?.kill();
  // The server is still stopping, and may write a last file as its folder goes: tried again until it is empty.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

test("a slow server in the desktop app: «Servidor lento» while it waits, gone when it answers; «Tiempo de espera agotado» when the main process cuts it at 30 s (I-44)", async () => {
  test.setTimeout(150_000);
  const w = await (app as ElectronApplication).firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(PROXY);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await w.keyboard.press("Escape");
  await expect(w.locator(".sidebar").getByRole("button", { name: "Ajustes" })).toBeVisible();
  const notice = w.getByTestId("slow-notice");
  const decisions = async () => {
    await w.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
    await w.locator(".modal").getByRole("tab", { name: "Decisiones" }).click();
  };

  // Answered after 8 s: the notice says the server is slow and goes by itself with the answer.
  hold = 8_000;
  await decisions();
  await expect(notice).toContainText("Servidor lento", { timeout: 15_000 });
  await expect(notice).toContainText("La app sigue disponible");
  await expect(notice).toHaveCount(0, { timeout: 20_000 });
  await w.keyboard.press("Escape");
  await expect(w.locator(".modal")).toHaveCount(0);

  // Never answered: the main process cuts it at its limit, and the app says so in words, not «Sin conexión».
  hold = Number.POSITIVE_INFINITY;
  await decisions();
  await expect(notice).toContainText("Servidor lento", { timeout: 15_000 });
  // Meanwhile the app answers: Settings closes.
  await w.keyboard.press("Escape");
  await expect(w.locator(".modal")).toHaveCount(0);
  await expect(notice).toContainText("Tiempo de espera agotado", { timeout: 45_000 });
  await expect(notice).toContainText("El servidor no respondió en 30 s");
  await notice.getByRole("button", { name: "Cerrar" }).click();
  await expect(notice).toHaveCount(0);
  hold = null;
});
