/**
 * What the desktop specs of «Automatizaciones» over a real server share (automations-publish.spec.ts,
 * automations-ai.spec.ts): the app started and signed in, the server asked through the app's own door, an automation
 * opened from the list, and its runs. Not a spec: Playwright runs none of it.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { _electron as electron, expect, type Page } from "@playwright/test";

export const ROOT = join(import.meta.dirname, "..");
export const PASSWORD = "una contraseña larga de ejemplo";
/** The server's answer through the app's own door (its device's token), asked again while it is not configured. */
export async function ask(w: Page, method: string, path: string, body?: unknown) {
  const through = () =>
    w.evaluate(
      ([m, p, b]) =>
        (
          window as unknown as {
            boniDesktop: {
              request(
                m: string,
                p: string,
                b?: unknown,
              ): Promise<{ status?: number; body?: string; notConfigured?: boolean }>;
            };
          }
        ).boniDesktop.request(m as string, p as string, b),
      [method, path, body] as const,
    );
  let r = await through();
  for (let i = 0; i < 60 && r.notConfigured; i++) {
    await w.waitForTimeout(500);
    r = await through();
  }
  expect(r.status, `${method} ${path}: ${JSON.stringify(r).slice(0, 300)}`).toBe(200);
  return JSON.parse(r.body ?? "null");
}
export const head = (w: Page) => w.locator(".auto-head");
export const runItems = (w: Page) => w.locator(".auto-runs-item");
export const runBar = (w: Page) => w.locator(".auto-run-bar");
/** The desktop app over `url`, a profile of its own under `dir`, signed in as «ejemplo». */
export async function launch(dir: string, url: string, password: string) {
  mkdirSync(join(dir, "tmp"));
  const app = await electron.launch({
    cwd: join(ROOT, "apps", "boni-desktop"),
    ...(process.env.BONI_DESKTOP_BIN ? { executablePath: process.env.BONI_DESKTOP_BIN } : {}),
    args: [
      ...(process.env.BONI_DESKTOP_BIN ? [] : ["."]),
      `--user-data-dir=${join(dir, "electron")}`,
    ],
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(dir, "config"),
      XDG_DATA_HOME: join(dir, "data"),
      TMPDIR: join(dir, "tmp"),
    },
  });
  const w = await app.firstWindow();
  await w.setViewportSize({ width: 1440, height: 900 });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(url);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(password);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await w.keyboard.press("Escape");
  return app;
}
/** Opens the automation named `name` from the list of the sidebar. */
export async function openAutomation(w: Page, name: string, cards: number) {
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await w.locator(".db-table tbody tr").getByText(name, { exact: true }).click();
  await expect(w.locator(".auto-card")).toHaveCount(cards);
}
