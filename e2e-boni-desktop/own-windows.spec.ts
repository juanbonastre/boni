import { type ChildProcess, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { startServer } from "./server.ts";

/**
 * A page or a collection of Boni's desktop app in a window of its own (task 170, I-47, D-83): several at once, each
 * keeping what is typed in it, the conversation and Ajustes in the main one. The app and the server for real, an
 * invented account.
 */
const ROOT = join(import.meta.dirname, "..");
const SHOTS = join(ROOT, "e2e", "screenshots");
const PASSWORD = "una contraseña larga de ejemplo";

let dir = "";
let SERVER = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;

const serverEnv = () => ({
  ...process.env,
  BONI_DB: join(dir, "boni-calendar.db"),
  BONI_PASSWORD: PASSWORD,
  BONI_WRITE: "1",
  ANTHROPIC_API_KEY: "",
});
async function serverUp() {
  const started = await startServer(serverEnv(), SERVER ? Number(new URL(SERVER).port) : undefined);
  server = started.process;
  SERVER = started.url;
}
async function serverDown() {
  const s = server as ChildProcess;
  const gone = new Promise<void>((resolve) => s.once("exit", () => resolve()));
  s.kill();
  await gone;
  server = null;
}

async function launch() {
  const bin = process.env.BONI_DESKTOP_BIN;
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
  return app;
}
async function quit() {
  const a = app as ElectronApplication;
  const done = new Promise<void>((resolve) => a.process().once("exit", () => resolve()));
  void a.evaluate(({ app: e }) => e.quit()).catch(() => undefined);
  await done;
}

const isOwn = (p: Page) => !p.isClosed() && p.url().includes("window=1");
const owns = () => (app as ElectronApplication).windows().filter(isOwn);
/** The main window: neither one of its own nor the peek nor a widget. */
async function main(): Promise<Page> {
  const find = () =>
    (app as ElectronApplication)
      .windows()
      .find((p) => !p.isClosed() && /index\.html$/.test(p.url()));
  await expect.poll(() => Boolean(find()), { timeout: 30_000 }).toBe(true);
  return find() as Page;
}
/** What `open` opens, once its page shows its title. */
async function opened(open: () => Promise<unknown>): Promise<Page> {
  const before = new Set(owns());
  await open();
  const news = () => owns().find((p) => !before.has(p));
  await expect.poll(() => Boolean(news()), { timeout: 20_000 }).toBe(true);
  const w = news() as Page;
  await expect(w.locator(".topbar").getByRole("button", { name: "Abrir en Boni" })).toBeVisible();
  return w;
}

const tree = (w: Page) => w.locator(".sidebar").getByRole("list", { name: "Páginas" });
const pageText = (w: Page) => w.locator(".doc-blocks .blk-input");
const inWindow = (w: Page) =>
  w.locator(".topbar").getByRole("button", { name: "Abrir en una ventana" });
/** What is typed and not on the server yet, of every window. A file gone since it was listed had been sent: it is removed. */
const waiting = () => {
  const store = join(dir, "data", "boni", "store");
  return readdirSync(store)
    .filter((n) => n.startsWith("unsent"))
    .map((n) => {
      try {
        return readFileSync(join(store, n), "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
        throw e;
      }
    })
    .filter(Boolean)
    .join("\n");
};
const askServer = (path: string) =>
  (server ? fetch(`${SERVER}${path}`, { headers: auth }) : Promise.reject(new Error("down"))).then(
    (r) => r.json(),
  );
let auth: Record<string, string> = {};
/** A page's lines as the server has them. */
async function onServer(title: string): Promise<string[]> {
  const { pages } = (await askServer("/api/pages")) as { pages: { id: string; title: string }[] };
  const id = pages.find((p) => p.title === title)?.id;
  const { page } = (await askServer(`/api/pages/${id}`)) as {
    page: { spec: { blocks: { text?: string }[] } };
  };
  return page.spec.blocks.map((b) => b.text ?? "").filter(Boolean);
}
async function newPage(w: Page, title: string, ...lines: string[]) {
  await w.locator(".sidebar").getByRole("button", { name: "Nueva página" }).first().click();
  await w.keyboard.type(title);
  for (const line of lines) {
    await w.keyboard.press("Enter");
    await w.keyboard.type(line);
  }
  await expect.poll(() => onServer(title).catch(() => [])).toEqual(lines);
}
/** At the end of the page's line that says `text`. */
async function writeAfter(w: Page, text: string, more: string) {
  await pageText(w).filter({ hasText: text }).first().click();
  await w.keyboard.press("End");
  await w.keyboard.type(more);
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-own-windows-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  mkdirSync(join(dir, "tmp"));
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(store, [{ key: "apunte", name: "Apuntes", folder: "apuntes/", fields: { lugar: "text" } }], {
    "apuntes/Reunión de ejemplo.md": '---\nlugar: "Sala 1"\n---\nPrimera línea.\n',
    "apuntes/Visita de ejemplo.md": '---\nlugar: "Museo"\n---\nLlevar la guía.\n',
  });
  store.close();
  await serverUp();
  const login = await fetch(`${SERVER}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "prueba-ejemplo" }),
  });
  auth = { authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const w = await (await launch()).firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await signIn(w);
});
async function signIn(w: Page) {
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await w.getByPlaceholder("https://boni.example.ts.net").fill(SERVER);
  const form = w.locator(".server-form");
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await w.getByRole("button", { name: "Entrar" }).click();
  await w.keyboard.press("Escape");
  await expect(
    w.locator(".sidebar").getByRole("button", { name: "Nueva página" }).first(),
  ).toBeVisible();
}

test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

test("I-47 · a page and a collection each in a window of its own, several at once; the same one again brings its window up", async () => {
  const w = await main();
  await newPage(w, "Plan de ejemplo", "Primera línea.", "Segunda línea.");
  const page = await opened(() => inWindow(w).click());
  await expect(page.locator(".doc-title")).toHaveValue("Plan de ejemplo");
  await expect(pageText(page).first()).toHaveText("Primera línea.");
  await expect(page).toHaveTitle("Plan de ejemplo · Boni");
  // From the sidebar's menu too, without leaving what the main one shows.
  const table = await opened(async () => {
    await tree(w).getByRole("button", { name: "Apuntes", exact: true }).click({ button: "right" });
    await w.getByRole("menuitem", { name: "Abrir en una ventana" }).click();
  });
  await expect(table.getByText("Reunión de ejemplo")).toBeVisible();
  await expect(w.locator(".doc-title")).toHaveValue("Plan de ejemplo");
  expect(owns()).toHaveLength(2);
  // Only the page: what the main one alone has is there.
  for (const one of [page, table])
    await expect(one.locator(".sidebar, .sidebar-show, .boni-circle, .inbox-panel")).toHaveCount(0);
  await page.screenshot({ path: join(SHOTS, "boni-own-page.png") });
  await table.screenshot({ path: join(SHOTS, "boni-own-collection.png") });
  await w.screenshot({ path: join(SHOTS, "boni-own-main.png") });
  // Windows as any other: with their frame, in the taskbar, nobody's child, none over another.
  const how = await (app as ElectronApplication).evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((b) => b.webContents.getURL().includes("window=1"))
      .map((b) => ({ child: !!b.getParentWindow(), on: b.isAlwaysOnTop(), at: b.getPosition() })),
  );
  expect(how).toHaveLength(2);
  expect(how.every((b) => !b.child && !b.on)).toBe(true);
  expect(how[0]?.at).not.toEqual(how[1]?.at);
  // The same page again: its window, not another.
  await inWindow(w).click();
  await w.waitForTimeout(500);
  expect(owns()).toHaveLength(2);
});

test("I-47 · what is written in one shows in the other; the conversation and Ajustes come up in the main window", async () => {
  const w = await main();
  const [page, table] = owns() as [Page, Page];
  await writeAfter(page, "Primera", " Desde su ventana.");
  await expect(pageText(w).first()).toHaveText("Primera línea. Desde su ventana.", {
    timeout: 15_000,
  });
  await writeAfter(w, "Segunda", " Desde la principal.");
  await expect(pageText(page).nth(1)).toHaveText("Segunda línea. Desde la principal.", {
    timeout: 15_000,
  });
  await page.keyboard.press("Control+,");
  await expect(w.locator(".modal")).toBeVisible();
  await expect(page.locator(".modal")).toHaveCount(0);
  await w.keyboard.press("Escape");
  // The conversation, over what the main one shows, which stays.
  await page.keyboard.press("Control+e");
  await expect(w.getByRole("dialog", { name: "Boni" })).toBeVisible();
  await expect(w.locator(".doc-title")).toHaveValue("Plan de ejemplo");
  await expect(page.getByRole("dialog", { name: "Boni" })).toHaveCount(0);
  await w.getByRole("dialog", { name: "Boni" }).getByRole("textbox").first().press("Escape");
  await expect(w.getByRole("dialog", { name: "Boni" })).toHaveCount(0);
  // The search is each window's, and Esc leaves a collection where it is: nothing is behind it.
  await table.bringToFront();
  await table.keyboard.press("Control+k");
  await expect(table.getByRole("dialog").getByRole("combobox")).toBeFocused();
  await table.keyboard.press("Escape");
  await expect(table.getByRole("dialog")).toHaveCount(0);
  await table.keyboard.press("Escape");
  await expect(table.getByText("Reunión de ejemplo")).toBeVisible();
  // The windows can wait for one another as they write the undecided cells' file (`oneAtATime` in the page's store).
  expect(await table.evaluate(() => navigator.locks.request("a", () => 1))).toBe(1);
  // Its size is the next one's; and with one closed, a new one takes its place, never over the other.
  const sizes = () =>
    (app as ElectronApplication).evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((b) => b.webContents.getURL().includes("window=1"))
        .map((b) => ({ size: b.getSize(), at: b.getPosition(), title: b.getTitle() })),
    );
  await (app as ElectronApplication).evaluate(({ BrowserWindow }) => {
    for (const b of BrowserWindow.getAllWindows())
      if (
        b.getTitle().startsWith("Plan de ejemplo") &&
        b.webContents.getURL().includes("window=1")
      ) {
        b.setSize(820, 610);
        b.close();
      }
  });
  await expect.poll(() => owns().length).toBe(1);
  await opened(() => inWindow(w).click());
  const [one, two] = await sizes();
  expect([one?.size, two?.size]).toContainEqual([820, 610]);
  expect(one?.at).not.toEqual(two?.at);
  // «Abrir en Boni»: the collection in the main window, and its own closed.
  await table.locator(".topbar").getByRole("button", { name: "Abrir en Boni" }).click();
  await expect.poll(() => owns().length).toBe(1);
  await expect(w.locator(".crumb.current")).toHaveText("Apuntes");
});

test("D-83 · typed and its window closed at once: on the server, and in the main window", async () => {
  const w = await main();
  const [page] = owns() as [Page];
  await writeAfter(page, "Segunda", " Y se cierra.");
  await (app as ElectronApplication).evaluate(({ BrowserWindow }) => {
    for (const b of BrowserWindow.getAllWindows())
      if (b.webContents.getURL().includes("window=1")) b.close();
  });
  await expect.poll(() => owns().length).toBe(0);
  const all = "Segunda línea. Desde la principal. Y se cierra.";
  await expect.poll(async () => (await onServer("Plan de ejemplo"))[1]).toBe(all);
  await expect.poll(waiting).toBe("");
  await tree(w).getByRole("button", { name: "Plan de ejemplo", exact: true }).click();
  await expect(pageText(w).nth(1)).toHaveText(all);
});

test("D-83 · the same page written in two windows with the server gone, and Boni quit at once: both texts, once, when it is back", async () => {
  const w = await main();
  await newPage(w, "Página de dos ventanas", "Uno.", "Dos.");
  const own = await opened(() => inWindow(w).click());
  await expect(pageText(own).nth(1)).toHaveText("Dos.");
  await serverDown();
  await writeAfter(w, "Uno.", " De la principal.");
  await writeAfter(own, "Dos.", " De la suya.");
  await quit();
  expect(waiting()).toContain("De la principal.");
  expect(waiting()).toContain("De la suya.");
  await serverUp();
  await launch();
  const again = await main();
  // The windows of their own are not opened again: the main one sends what they left.
  await expect.poll(waiting, { timeout: 30_000 }).toBe("");
  expect(await onServer("Página de dos ventanas")).toEqual([
    "Uno. De la principal.",
    "Dos. De la suya.",
  ]);
  await tree(again).getByRole("button", { name: "Página de dos ventanas", exact: true }).click();
  await expect(pageText(again).nth(1)).toHaveText("Dos. De la suya.");
  expect(owns()).toHaveLength(0);
});

test("D-83 · the same note written in two windows with the server gone, one closed: both texts once it is back", async () => {
  const w = await main();
  await tree(w).getByRole("button", { name: "Apuntes", exact: true }).click();
  const own = await opened(() => inWindow(w).click());
  const text = (p: Page) => p.locator(".doc-editor .blk-input");
  for (const p of [w, own]) {
    await p.getByText("Visita de ejemplo").first().click();
    await expect(text(p).first()).toHaveText("Llevar la guía.");
  }
  await serverDown();
  for (const [p, line] of [
    [w, "De la principal."],
    [own, "De la suya."],
  ] as const) {
    await text(p).first().click();
    await p.keyboard.press("End");
    await p.keyboard.press("Enter");
    await p.keyboard.type(line);
    await expect.poll(waiting).toContain(line);
  }
  await own.close();
  expect(waiting()).toContain("De la suya.");
  await serverUp();
  await expect.poll(waiting, { timeout: 90_000 }).toBe("");
  await expect
    .poll(async () => (await text(w).allInnerTexts()).filter(Boolean).toSorted(), {
      timeout: 20_000,
    })
    .toEqual(["De la principal.", "De la suya.", "Llevar la guía."]);
});

test("signed out, the windows of their own go with the account; what was typed waits for it", async () => {
  const w = await main();
  await tree(w).getByRole("button", { name: "Página de dos ventanas", exact: true }).click();
  const own = await opened(() => inWindow(w).click());
  await expect(pageText(own).nth(1)).toHaveText("Dos. De la suya.");
  await serverDown();
  await writeAfter(own, "Dos.", " Antes de salir.");
  await w.evaluate(() =>
    (window as unknown as { boniDesktop: { logout(): Promise<unknown> } }).boniDesktop.logout(),
  );
  await expect.poll(() => owns().length, { timeout: 30_000 }).toBe(0);
  expect(waiting()).toContain("Antes de salir.");
  await expect(
    w.locator(".topbar").getByRole("button", { name: "Abrir en una ventana" }),
  ).toHaveCount(0);
});
