/**
 * What the specs of several browser windows over the real server share (two-windows.spec.ts, families.spec.ts): one
 * server with an invented account, Chrome signed in once, windows of that session side by side, and the server asked
 * straight, as another device would. No Electron: they start in seconds. Not a spec: Playwright runs none of it.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  chromium,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { seed, type TypeSpec } from "../apps/server/src/seed.test-util.ts";
import { openUserStore, type UserStore } from "../packages/store/src/index.ts";
import { type Server, startServer } from "./server.ts";

const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
const SIZE = { width: 1440, height: 900 };

export interface World {
  /** The folder of the account, and its records by the note each came from. */
  dir: string;
  ids: Map<string, string>;
  ctx: BrowserContext;
  /** Two windows of the same session, open side by side: both paint and take the keyboard. */
  one: Page;
  two: Page;
  /** Whether it is there for another device: a GET answered 200, not 404. */
  has(path: string): Promise<boolean>;
  /** The server's answer to another device of the account; anything but a 200 fails the test. */
  // biome-ignore lint/suspicious/noExplicitAny: each test knows the shape of what it asks for.
  api(method: string, path: string, body?: unknown): Promise<any>;
  close(): Promise<void>;
}

export async function world(
  types: TypeSpec[],
  notes: Record<string, string>,
  before?: (store: UserStore) => void,
): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), "boni-windows-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: { ...process.env, BONI_DB: join(dir, "db.sqlite"), BONI_PASSWORD: PASSWORD },
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  const ids = seed(store, types, notes);
  before?.(store);
  store.close();
  const server: Server = await startServer({
    ...process.env,
    BONI_DB: join(dir, "db.sqlite"),
    BONI_WRITE: "1",
    // The inbox is the agent's; no model is called here.
    ANTHROPIC_API_KEY: "sk-invented-for-tests",
    OPENROUTER_API_KEY: "",
    BONI_BONI_WEB: join(ROOT, "apps", "boni-web", "dist"),
  });
  const login = await fetch(`${server.url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  const { token } = (await login.json()) as { token: string };
  const browser: Browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({
    viewport: SIZE,
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    reducedMotion: "reduce",
  });
  ctx.setDefaultTimeout(10_000);
  const one = await ctx.newPage();
  await one.goto(`${server.url}/boni/`);
  await one.locator(".empty-state").getByRole("button", { name: "Entrar" }).click();
  const form = one.locator(".server-form");
  await form.getByLabel("Usuario").fill("ejemplo");
  await form.getByLabel("Contraseña").fill(PASSWORD);
  await form.getByLabel("Nombre de este equipo").fill("portatil-ejemplo");
  await form.locator("button[type=submit]").click();
  await expect(one.locator(".modal")).toHaveCount(0);
  // A window of its own, not a tab behind this one: that one would not paint.
  const opens = ctx.waitForEvent("page");
  await one.evaluate(() => {
    window.open(location.href, "", "popup,noopener,width=1440,height=900");
  });
  const two = await opens;
  await two.setViewportSize(SIZE);
  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${server.url}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    dir,
    ids,
    ctx,
    one,
    two,
    async has(path) {
      const { status } = await call("GET", path);
      expect([200, 404, 410], path).toContain(status);
      return status === 200;
    },
    async api(method, path, body) {
      const r = await call(method, path, body);
      const text = await r.text();
      expect(r.status, `${method} ${path}: ${text.slice(0, 200)}`).toBe(200);
      return JSON.parse(text);
    },
    async close() {
      await browser.close();
      server.process.kill();
      rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
    },
  };
}

export const tree = (w: Page) => w.locator(".sidebar").getByRole("list", { name: "Páginas" });
export const goTo = (w: Page, name: string) =>
  tree(w).getByRole("button", { name, exact: true }).click();
export const lines = (w: Page) => w.locator(".doc-blocks .blk-input");
export const toast = (w: Page) => w.locator(".toast");
/** The notice of a write not taken that says `says`; another one of before may be there too. */
export const notice = (w: Page, says: string) =>
  w.getByTestId("stale-notice").filter({ hasText: says });
export const row = (w: Page, title: string) =>
  w.locator(".db-table tbody tr[data-row]").filter({
    has: w.locator("td.is-title").getByText(title, { exact: true }),
  });
export const cell = (line: Locator, column: string) =>
  line.getByRole("button", { name: new RegExp(`^${column}: `) });
/** He goes to that window: it has the focus, and asks what changed meanwhile without waiting its few seconds. */
export const lookAt = (w: Page) => w.evaluate(() => window.dispatchEvent(new Event("focus")));
/**
 * The window reloaded. What has just closed takes its entry back from the browser's history (browserBack.ts), and
 * Chrome drops a reload that starts while that Back is on its way: the page stays as it was, and a plain `reload()`
 * waits for a load that never comes. Asked again, as a person would.
 */
export const reload = (w: Page) =>
  expect(() => w.reload({ timeout: 10_000 })).toPass({ timeout: 40_000 });
/** At the end of the page's or the note's line that says `text`, as a person goes on writing. */
export async function writeAfter(w: Page, text: string, more: string) {
  await lines(w).filter({ hasText: text }).first().click();
  await w.keyboard.press("End");
  await w.keyboard.type(more);
}
/** What is typed in the cell being written, and Enter. */
export async function writeCell(w: Page, at: Locator, value: string) {
  await at.click();
  await w.locator("input.db-input").fill(value);
  await w.locator("input.db-input").press("Enter");
}
