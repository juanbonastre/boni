import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
 * Opening and searching the collections with the server off, from this computer's copy (docs/datos.md §11, D-95): the
 * app, its IndexedDB and the server for real, an invented account.
 */
const ROOT = join(import.meta.dirname, "..");
const SHOTS = join(ROOT, "e2e", "screenshots");
const PASSWORD = "una contraseña larga de ejemplo";
const WORD = "xilófono";

let dir = "";
let SERVER = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;
/** Another device of the account. */
let headers: Record<string, string> = {};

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
async function launch(): Promise<Page> {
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
  const w = await app.firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  return w;
}
async function quit() {
  const a = app as ElectronApplication;
  const done = new Promise<void>((resolve) => a.process().once("exit", () => resolve()));
  void a.evaluate(({ app: e }) => e.quit()).catch(() => undefined);
  await done;
}
async function main(): Promise<Page> {
  const find = () =>
    (app as ElectronApplication)
      .windows()
      .find((p) => !p.isClosed() && /index\.html$/.test(p.url()));
  await expect.poll(() => Boolean(find()), { timeout: 30_000 }).toBe(true);
  return find() as Page;
}

/** How many of each kind the copy in the window's IndexedDB has. */
const copyOf = (w: Page): Promise<Record<string, number>> =>
  w.evaluate(
    () =>
      new Promise((ok, no) => {
        const r = indexedDB.open("boni-copy");
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const names = [...db.objectStoreNames];
          const out: Record<string, number> = {};
          if (!names.length) {
            db.close();
            return ok(out);
          }
          const tx = db.transaction(names, "readonly");
          for (const n of names) {
            const c = tx.objectStore(n).count();
            c.onsuccess = () => {
              out[n] = c.result;
            };
          }
          tx.oncomplete = () => {
            db.close();
            ok(out);
          };
        };
      }),
  );
const EMPTY = { rows: 0, sent: 0, state: 0, texts: 0, titles: 0 };
/** The collections here whole, by their keys in the copy. */
const wholeIn = (w: Page): Promise<number> =>
  w.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.open("boni-copy");
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains("state")) return ok(-1);
          const all = db.transaction("state").objectStore("state").getAll();
          all.onsuccess = () => {
            db.close();
            const s = all.result.find((x) => x.id === "state");
            const types = Object.values(s?.types ?? {}) as { whole: boolean }[];
            ok(types.length && types.every((t) => t.whole) ? types.length : 0);
          };
        };
      }),
  );
const collection = (w: Page, name: string) =>
  w
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true });
const table = (w: Page) => w.getByRole("table");
const kept = (w: Page) => w.getByRole("status").filter({ hasText: "Guardado en este equipo hoy," });
const signedIn = (w: Page) =>
  expect(w.locator(".sidebar").getByRole("button", { name: "Nueva página" }).first()).toBeVisible();
async function signIn(w: Page) {
  const form = w.locator(".server-form");
  await expect(form).toBeVisible();
  await form.locator("input").first().fill(SERVER);
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await form.locator('input[type="password"]').press("Enter");
  await w.keyboard.press("Escape");
  await signedIn(w);
}
async function openData(w: Page) {
  await w.keyboard.press("Control+,");
  const dialog = w.getByRole("dialog", { name: "Ajustes" });
  await dialog.getByRole("tab", { name: "Tus datos" }).click();
  return dialog;
}

const auth = async () => {
  const login = await fetch(`${SERVER}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  return { authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
};

const add = (title: string, type: string) =>
  fetch(`${SERVER}/api/data/types`, { headers })
    .then((r) => r.json())
    .then(({ types }: { types: { id: string; key: string; titleField: string }[] }) => {
      const t = types.find((x) => x.key === type);
      return fetch(`${SERVER}/api/data/types/${t?.id}/rows`, {
        method: "POST",
        headers,
        body: JSON.stringify({ values: { [t?.titleField ?? ""]: title } }),
      });
    });

test.setTimeout(90_000);
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-offline-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  mkdirSync(join(dir, "tmp"));
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [
      { key: "apunte", name: "Apuntes", folder: "apuntes/", fields: { lugar: "text" } },
      { key: "receta", name: "Recetas", folder: "recetas/", fields: { minutos: "number" } },
    ],
    {
      "apuntes/Reunión de ejemplo.md": `---\nlugar: "Sala 1"\n---\nTraer el ${WORD} y la guía.\n`,
      "apuntes/Visita de ejemplo.md": '---\nlugar: "Museo"\n---\nLlevar la guía.\n',
      "recetas/Tortilla de ejemplo.md": "---\nminutos: 20\n---\nBatir los huevos.\n",
    },
  );
  store.close();
  await serverUp();
  headers = await auth();
  for (const title of ["Plan de ejemplo", "Otra de ejemplo"]) {
    const spec = { version: 1, blocks: [{ id: "b1", type: "text", text: `Texto de ${title}.` }] };
    await fetch(`${SERVER}/api/pages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ title, spec }),
    });
  }
  const w = await launch();
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  await signIn(w);
});
test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

test("DT-41 · DT-45 · DT-46 · with the server off it opens what it had not opened, and finds a word of a text", async () => {
  let w = await main();
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
  const dialog = await openData(w);
  await expect(dialog.getByText(/^Actualizado hoy, \d\d:\d\d · \d+ KB$/)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-settings.png") });
  await w.keyboard.press("Escape");
  await serverDown();
  // Also from the start: the app opens with nobody to ask.
  await quit();
  w = await launch();
  await signedIn(w);
  await collection(w, "Recetas").click();
  await expect(table(w)).toContainText("Tortilla de ejemplo");
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-collection.png") });
  await collection(w, "Apuntes").click();
  await expect(table(w)).toContainText("Museo");
  await w.keyboard.press("Control+k");
  await w.keyboard.type("xilofono");
  const found = w.getByRole("dialog").getByRole("option", { name: /Reunión de ejemplo/ });
  await expect(found).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-find.png") });
  await found.click();
  await expect(w.locator(".doc-blocks")).toContainText(`Traer el ${WORD}`);
  await expect(kept(w)).toBeVisible();
  await collection(w, "Otra de ejemplo").click();
  await expect(w.locator(".doc-blocks")).toContainText("Texto de Otra de ejemplo.");
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-page.png") });
  // Boni's own records are not in it: that is said, and nothing is shown as if there were none.
  await w.keyboard.press("Control+k");
  await w.keyboard.type("nohaynadaasi");
  await expect(w.getByRole("dialog").getByText("Sin resultados")).toBeVisible();
  await w.keyboard.press("Escape");
});

test("DT-45 · what is typed with the server off shows in the table and in «Buscar», and goes when it is back", async () => {
  const w = await main();
  await w.keyboard.press("Control+k");
  await w.keyboard.type("Visita de ejemplo");
  await w
    .getByRole("dialog")
    .getByRole("option", { name: /Visita de ejemplo/ })
    .first()
    .click();
  const text = w.locator(".doc-blocks .blk-input").filter({ hasText: "Llevar la guía." });
  await text.click();
  await w.keyboard.press("End");
  await w.keyboard.type(" Y un paraguas.");
  await expect(text).toContainText("Y un paraguas.");
  await w.waitForTimeout(800);
  await w.keyboard.press("Control+k");
  await w.keyboard.type("paraguas");
  await expect(
    w.getByRole("dialog").getByRole("option", { name: /Visita de ejemplo/ }),
  ).toBeVisible();
  await w.keyboard.press("Escape");
  await serverUp();
  await expect
    .poll(
      async () => {
        const r = await fetch(`${SERVER}/api/data/search?q=paraguas`, { headers });
        return ((await r.json()) as { rows: unknown[] }).rows.length;
      },
      { timeout: 30_000 },
    )
    .toBe(1);
  // The server says it again: nothing on the screen is the copy's.
  await expect(kept(w)).toHaveCount(0);
  await expect(text).toContainText("Y un paraguas.");
});

test("DT-42 · a collection taken out leaves this computer at once, and says it is not here", async () => {
  let w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  const before = await copyOf(w);
  const dialog = await openData(w);
  await dialog.getByRole("button", { name: /Colecciones en este equipo/ }).click();
  await dialog.getByRole("checkbox", { name: /Recetas/ }).uncheck();
  await expect.poll(async () => (await copyOf(w)).rows).toBe((before.rows ?? 0) - 1);
  await w.screenshot({ path: join(SHOTS, "offline-settings-list.png") });
  await w.keyboard.press("Escape");
  await serverDown();
  // From the start: what this run had read stays on the screen while it is open.
  await quit();
  w = await launch();
  await signedIn(w);
  await collection(w, "Recetas").click();
  await expect(w.getByText("No está en este equipo").first()).toBeVisible();
  await expect(table(w)).toHaveCount(0);
  await w.keyboard.press("Control+k");
  await w.keyboard.type("huevos");
  await expect(
    w.getByRole("dialog").getByText(/Sin Recetas: no está en este equipo/),
  ).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-not-here.png") });
  await w.keyboard.press("Escape");
  await serverUp();
  await expect(table(w)).toContainText("Tortilla de ejemplo", { timeout: 20_000 });
  await w.keyboard.press("Control+,");
  await w.getByRole("dialog").getByRole("tab", { name: "Tus datos" }).click();
  await w.getByRole("button", { name: /Colecciones en este equipo/ }).click();
  await w.getByRole("checkbox", { name: /Recetas/ }).check();
  await expect.poll(async () => (await copyOf(w)).rows).toBe(before.rows);
  await w.keyboard.press("Escape");
});

test("DT-46 · on a phone's size, and in English", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
  await serverDown();
  await w.setViewportSize({ width: 390, height: 844 });
  await w
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("button", { name: "Páginas" })
    .click();
  await w
    .getByRole("button", { name: /^Recetas/ })
    .first()
    .click();
  await expect(w.getByText("Tortilla de ejemplo")).toBeVisible();
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-phone-list.png") });
  await w.getByText("Tortilla de ejemplo").click();
  await expect(w.locator(".doc-blocks")).toContainText("Batir los huevos.");
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-phone-row.png") });
  await w.setViewportSize({ width: 1280, height: 860 });
  const language = async (name: string) => {
    await w.keyboard.press("Control+,");
    await w.getByRole("tab", { name: /Apariencia|Appearance/ }).click();
    await w.getByRole("button", { name, exact: true }).click();
  };
  await language("English");
  await w.getByRole("tab", { name: "Your data" }).click();
  await expect(w.getByText("Available offline")).toBeVisible();
  await expect(w.getByText(/^Updated today, .* · \d+ KB$/)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-settings-en.png") });
  await w.keyboard.press("Escape");
  await expect(
    w.getByRole("status").filter({ hasText: "Saved on this device today," }),
  ).toBeVisible();
  await language("Español");
  await w.keyboard.press("Escape");
  await serverUp();
  await expect(kept(w)).toHaveCount(0, { timeout: 20_000 });
});

test("DT-41 · with no room on the disk the copy stays as it was, and it is said", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  const before = await copyOf(w);
  await w.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    Object.assign(window, { putBack: () => Object.assign(IDBObjectStore.prototype, { put }) });
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("no room", "QuotaExceededError");
    };
  });
  await add("recetas de más", "receta");
  await w.evaluate(() => window.dispatchEvent(new Event("focus")));
  const dialog = await openData(w);
  await expect(dialog.getByText(/^Sin espacio en este equipo · actualizado hoy, /)).toBeVisible({
    timeout: 15_000,
  });
  expect(await copyOf(w)).toEqual(before);
  await w.screenshot({ path: join(SHOTS, "offline-full.png") });
  await w.evaluate(() => (window as unknown as { putBack(): void }).putBack());
  await dialog.getByRole("button", { name: "Reintentar" }).click();
  await expect.poll(async () => (await copyOf(w)).rows).toBe((before.rows ?? 0) + 1);
  await w.keyboard.press("Escape");
});

test("DT-46 · a window of its own opens what is here too, and what is typed in one is over the copy in the other", async () => {
  const w = await main();
  await collection(w, "Otra de ejemplo").click();
  const [own] = await Promise.all([
    (app as ElectronApplication).waitForEvent("window"),
    w.locator(".topbar").getByRole("button", { name: "Abrir en una ventana" }).click(),
  ]);
  await expect(own.locator(".doc-blocks")).toContainText("Texto de Otra de ejemplo.");
  await serverDown();
  await own.reload();
  await expect(own.locator(".doc-blocks")).toContainText("Texto de Otra de ejemplo.");
  await expect(kept(own)).toBeVisible();
  await own.screenshot({ path: join(SHOTS, "offline-own-window.png") });
  await serverUp();
  await expect(kept(own)).toHaveCount(0, { timeout: 20_000 });
  // Written there and taken by the server: the main window has it at once, with the server off again.
  await own.locator(".doc-title").fill("Otra con más");
  await own.locator(".doc-title").press("Enter");
  await expect
    .poll(async () => {
      const r = await fetch(`${SERVER}/api/pages`, { headers });
      return ((await r.json()) as { pages: { title: string }[] }).pages.map((p) => p.title);
    })
    .toContain("Otra con más");
  await own.close();
  await serverDown();
  await quit();
  const again = await launch();
  await signedIn(again);
  await expect(collection(again, "Otra con más")).toBeVisible();
  await serverUp();
});

test("DT-44 · the session ended from another device empties the copy too", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  execFileSync("node", ["apps/server/src/cli.ts", "revoke", "ejemplo", "portatil-ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  await w.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => copyOf(w), { timeout: 15_000 }).toEqual(EMPTY);
  await w.keyboard.press("Control+,");
  await signIn(w);
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
});

test("DT-44 · ended from another device with Boni only in the tray, the copy leaves this computer without a window", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  const kept = join(dir, "electron", "IndexedDB");
  const files = () => (existsSync(kept) ? readdirSync(kept).filter((n) => /leveldb$/.test(n)) : []);
  expect(files()).toHaveLength(1);
  await w.close();
  execFileSync("node", ["apps/server/src/cli.ts", "revoke", "ejemplo", "portatil-ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  // It is told as it talks to the server again.
  await serverDown();
  await serverUp();
  await expect.poll(files, { timeout: 40_000 }).toEqual([]);
  await quit();
  const again = await launch();
  await again.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await signIn(again);
  await expect.poll(() => wholeIn(again), { timeout: 30_000 }).toBeGreaterThan(2);
});

test("DT-44 · signing out leaves nothing of the account on this computer, in any window; signing in brings it again", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  const dialog = w.getByRole("dialog", { name: "Ajustes" });
  await w.keyboard.press("Control+,");
  await dialog.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect.poll(() => copyOf(w)).toEqual(EMPTY);
  // Nor does a pass that was on its way put anything back.
  await w.waitForTimeout(3_000);
  expect(await copyOf(w)).toEqual(EMPTY);
  const file = join(dir, "data", "boni", "store", "offline.json");
  if (existsSync(file)) expect(readFileSync(file, "utf8")).not.toMatch(/Recetas|receta|ejemplo/i);
  await signIn(w);
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
});
