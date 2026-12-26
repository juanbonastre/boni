/**
 * «Avisarme de lo que quedó sin hacer» (task 331, A-17) whole: the real app over the real server. Turned on in «Ajustes»;
 * the server is off at its hour and comes back later that day; with Boni only in the tray one notice comes, and a click
 * on it opens «Hoy» with what is left by then. An invented account with a calendar of tasks.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const HERE = new Intl.DateTimeFormat("sv-SE").format(new Date());
const dayBefore = (n: number) =>
  new Date(Date.parse(`${HERE}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const TAREAS = {
  ...{ id: "tareas", name: "Tareas", folder: "tareas/", account: "Agenda", color: "#60a5fa" },
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "completed", name: "Hecha", type: "checkbox" },
  ],
  mapping: {
    title: "title",
    when: { kind: "split", date: "date" },
    task: { column: "completed" },
  },
};
const task = (title: string, date: string) =>
  `---\ntitle: "${title}"\ndate: "${date}"\ncompleted: false\n---\n`;
const env = () => ({
  ...process.env,
  BONI_DB: join(dir, "boni-calendar.db"),
  BONI_PASSWORD: PASSWORD,
  BONI_WRITE: "1",
  BONI_TZ: ZONE,
});
const storeOf = () => openUserStore(join(dir, "users", "1.db"));

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-left-notice-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: env(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = storeOf();
  seed(store, [{ key: "tareas", name: "Tareas", folder: "tareas/", calendar: TAREAS }], {
    "tareas/a.md": task("Pagar el seguro inventado", dayBefore(1)),
    "tareas/b.md": task("Regar las plantas", dayBefore(3)),
    "tareas/c.md": task("Llamar al taller", HERE),
  });
  store.close();
  server = await startServer(env());
  app = await launch(dir, server.url, PASSWORD);
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  rmSync(dir, { recursive: true, force: true });
});

type Shown = { title: string; body: string };
/** What the test keeps of the notifications the app makes (in its main process). */
type Kept = { shown: Shown[]; last: { emit(event: string): boolean } | null };

test("A-17 · task 331 · turned on, the server off at its hour: one notice when it is back, and it opens «Hoy»", async () => {
  // The server looks fifteen seconds after it starts, then every minute.
  test.setTimeout(240_000);
  const a = app as ElectronApplication;
  const w = await a.firstWindow();
  await expect(w.locator(".topbar")).toBeVisible();
  await w.keyboard.press("Control+,");
  const modal = w.locator(".modal");
  await modal.getByRole("tab", { name: "Avisos", exact: true }).click();
  const box = modal.getByRole("checkbox", { name: "Avisarme de lo que quedó sin hacer" });
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(modal.getByRole("status")).toContainText("Siguiente:");
  await modal.getByRole("combobox", { name: "Hora" }).selectOption("00:00");
  await expect(modal.getByRole("status")).toContainText("00:00");
  await w.screenshot({ path: test.info().outputPath("left-notice-settings.png") });

  await a.evaluate(({ Notification }) => {
    const g = globalThis as unknown as Kept;
    g.shown = [];
    g.last = null;
    Notification.isSupported = () => true;
    Notification.prototype.show = function (this: Shown & { emit(event: string): boolean }) {
      g.shown.push({ title: this.title, body: this.body });
      g.last = this;
    };
  });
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

  // Chosen the day before, and the server off at that hour of today.
  const { port, process: running } = server as Server;
  const gone = new Promise((done) => running.once("exit", done));
  running.kill();
  await gone;
  const store = storeOf();
  const kept = JSON.parse(store.setting("today/left-notice") ?? "null");
  expect(kept).toMatchObject({ on: true, at: "00:00", told: null });
  store.setSetting("today/left-notice", JSON.stringify({ ...kept, since: 0 }));
  store.close();
  server = await startServer(env(), port);

  const shown = () => a.evaluate(() => (globalThis as unknown as Kept).shown);
  await expect.poll(shown, { timeout: 150_000 }).toEqual([
    {
      title: "Boni",
      body: "Quedaron 2 tareas sin hacer: «Pagar el seguro inventado» y «Regar las plantas».",
    },
  ]);

  // One done on the phone between the notice and the click is not in «Hoy».
  const url = server.url;
  const login = await fetch(`${url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  const { token } = (await login.json()) as { token: string };
  const headers = { authorization: `Bearer ${token}` };
  const today = await fetch(`${url}/api/data/today?tz=${encodeURIComponent(ZONE)}`, { headers });
  const { left } = (await today.json()) as {
    left: { items: { id: string; title: string; day: string; time: string | null }[] };
  };
  const paid = left.items.find((i) => i.title.startsWith("Pagar"));
  const ticked = await fetch(`${url}/api/data/today`, {
    method: "POST",
    headers,
    body: JSON.stringify({ id: paid?.id, day: paid?.day, time: paid?.time ?? null, to: "done" }),
  });
  expect(ticked.status).toBe(200);

  await a.evaluate(() => (globalThis as unknown as Kept).last?.emit("click"));
  await expect.poll(mainWindows).toBe(1);
  const find = () => a.windows().find((p) => !p.isClosed() && /index\.html$/.test(p.url()));
  await expect.poll(() => Boolean(find())).toBe(true);
  const again = find() as Page;
  const list = again.getByRole("list", { name: "Sin hacer de días anteriores" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Regar las plantas");
  await again.screenshot({ path: test.info().outputPath("left-notice-today.png") });
  expect(await shown()).toHaveLength(1);
});
