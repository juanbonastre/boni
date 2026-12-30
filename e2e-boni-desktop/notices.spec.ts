import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";
import { FORMAT } from "../packages/automations/src/format.ts";
import { startServer } from "./server.ts";

/**
 * Boni's notices on the desktop (task 62, A-17): with its window closed Boni goes on in the tray, and a notice of the
 * account (an automation's «Avisar», run on the server) shows as a system notification with its text as text; a click opens
 * the window. A server of its own with the agent on (an invented key: this automation calls no model) and a profile of
 * its own, never the owner's.
 */
const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";

let dir = "";
let SERVER = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-notices-"));
  const env = { ...process.env, BONI_DB: join(dir, "boni-calendar.db"), BONI_PASSWORD: PASSWORD };
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
  const started = await startServer({ ...env, ANTHROPIC_API_KEY: "clave-inventada-0005" });
  server = started.process;
  SERVER = started.url;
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
  server?.kill();
  // The server is still stopping, and may write a last file as its folder goes: tried again until it is empty.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

/** The desktop app's own log (Settings shows where): what its notices' stream did. */
const desktopLog = () => {
  const f = join(dir, "data", "boni", "boni.log");
  return existsSync(f) ? readFileSync(f, "utf8") : "";
};

type Shown = { title: string; body: string };
/** What the test keeps of the notifications the app makes (in its main process). */
type Kept = { shown: Shown[]; closed: number; last: { emit(event: string): boolean } | null };

test("a notice with the window closed: a system notification from the tray, its text as text; a click opens Boni", async () => {
  const a = app as ElectronApplication;
  const w = await a.firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(SERVER);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await expect.poll(desktopLog).toContain("notices: connected");

  // What the system is asked to show (CI's virtual screen has no notification server; the owner's shows it).
  await a.evaluate(({ Notification }) => {
    const g = globalThis as unknown as Kept;
    g.shown = [];
    g.last = null;
    g.closed = 0;
    Notification.prototype.close = () => {
      g.closed++;
    };
    Notification.isSupported = () => true;
    Notification.prototype.show = function (this: Shown & { emit(event: string): boolean }) {
      g.shown.push({ title: this.title, body: this.body });
      g.last = this;
    };
  });
  // The main window closed: Boni goes on in the tray.
  const mainWindows = () =>
    a.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().filter((b) => b.getMinimumSize()[0] === 640 && b.isVisible())
          .length,
    );
  await a.evaluate(({ BrowserWindow }) => {
    for (const b of BrowserWindow.getAllWindows()) if (b.getMinimumSize()[0] === 640) b.close();
  });
  await expect.poll(mainWindows).toBe(0);

  // The automation runs on the server (as «Ejecutar» or its time would run it): its «Avisar» reaches this computer.
  const login = await fetch(`${SERVER}/api/v1/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  const { token } = (await login.json()) as { token: string };
  const headers = { authorization: `Bearer ${token}` };
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${SERVER}/api/agent/automations${path}`, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await r.text();
    expect(r.status, `${method} ${path}: ${text.slice(0, 300)}`).toBe(200);
    return JSON.parse(text);
  };
  // One that only notifies, as drawn in the canvas with «Avisar».
  const { id } = await call("POST", "", {
    automation: {
      format: FORMAT,
      id: "",
      version: 0,
      name: "Aviso de prueba",
      steps: [
        { id: "s_01kxinicio000", name: "Inicio", type: "manual", params: {} },
        {
          id: "s_01kxavisar000",
          name: "Avisar",
          type: "notify",
          params: { text: "Resumen de hoy: <b>3</b> tareas" },
        },
      ],
      arrows: [
        {
          from: { step: "s_01kxinicio000", output: "main" },
          to: { step: "s_01kxavisar000", input: "main" },
        },
      ],
      settings: {},
    },
  });
  const { rev } = await call("GET", `/${id}/publish`);
  await call("POST", `/${id}/publish`, { rev });
  const aviso = () => call("POST", `/${id}/run`, { trigger: "s_01kxinicio000", fields: {} });
  await aviso();
  const shown = () => a.evaluate(() => (globalThis as unknown as Kept).shown);
  // Markup in a notice shows as it is: never bold, never a link.
  await expect
    .poll(shown)
    .toEqual([{ title: "Boni", body: "Resumen de hoy: &lt;b&gt;3&lt;/b&gt; tareas" }]);
  expect(desktopLog()).toContain("notice shown");

  // A click on it opens Boni.
  await a.evaluate(() => (globalThis as unknown as Kept).last?.emit("click"));
  await expect.poll(mainWindows).toBe(1);

  // A-61 · another notice on the screen, Boni only in the tray, and its session closed from the phone: it goes (task 319).
  await aviso();
  await expect.poll(async () => (await shown()).length).toBe(2);
  await a.evaluate(({ BrowserWindow }) => {
    for (const b of BrowserWindow.getAllWindows()) if (b.getMinimumSize()[0] === 640) b.close();
  });
  await expect.poll(mainWindows).toBe(0);
  const closed = () => a.evaluate(() => (globalThis as unknown as Kept).closed);
  expect(await closed()).toBe(0);
  execFileSync("node", ["apps/server/src/cli.ts", "revoke", "ejemplo", "portatil-ejemplo"], {
    cwd: ROOT,
    env: { ...process.env, BONI_DB: join(dir, "boni-calendar.db") },
  });
  // Told with the next thing the server has to say, which this computer no longer hears.
  await aviso();
  await expect.poll(closed, { timeout: 40_000 }).toBe(1);
  expect(await shown()).toHaveLength(2);
});
