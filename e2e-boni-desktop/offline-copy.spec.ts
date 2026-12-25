import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { seed } from "../apps/server/src/seed.test-util.ts";
import { label } from "../packages/entities/src/index.ts";
import { BODY, openUserStore } from "../packages/store/src/index.ts";
import { startServer } from "./server.ts";

/**
 * Opening and searching the collections with the server off, from this computer's copy (docs/datos.md §11, D-104): the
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
  if (server) return;
  const started = await startServer(serverEnv(), SERVER ? Number(new URL(SERVER).port) : undefined);
  server = started.process;
  SERVER = started.url;
}
async function serverDown() {
  const s = server;
  if (!s) return;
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
        const none = { rows: 0, sent: 0, state: 0, texts: 0, titles: 0 };
        const r = indexedDB.open("boni-copy");
        // Its files taken away: opening it here would make another with no tables, in the way of the app's own.
        r.onupgradeneeded = () => r.transaction?.abort();
        r.onerror = () => (r.error?.name === "AbortError" ? ok(none) : no(r.error));
        r.onsuccess = () => {
          const db = r.result;
          const names = [...db.objectStoreNames];
          const out: Record<string, number> = { ...none };
          if (!names.length) {
            db.close();
            return ok(out);
          }
          // The app takes it away while it is looked at: nothing is known, and whoever polls looks again.
          let tx: IDBTransaction;
          try {
            tx = db.transaction(names, "readonly");
          } catch {
            return ok({});
          }
          tx.onabort = () => ok({});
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
/** Which of `words` can still be read in some file of this computer: also in what a database left behind when emptied. */
const legible = (words: string[]): string[] => {
  const left: string[] = [];
  for (const word of words) {
    const wide = [...Buffer.from(word, "utf16le")].map(
      (b) => `\\x${b.toString(16).padStart(2, "0")}`,
    );
    for (const how of [
      ["-rlaF", word],
      ["-rlaP", wide.join("")],
    ])
      try {
        const where = ["electron", "data", "config", "tmp"].map((d) => join(dir, d));
        const env = { ...process.env, LC_ALL: "C" };
        const files = execFileSync("grep", ["-s", ...how, ...where], { encoding: "utf8", env });
        left.push(
          ...files
            .trim()
            .split("\n")
            .map((f) => `${word} · ${f.slice(dir.length)}`),
        );
      } catch {
        // None has it.
      }
  }
  return left;
};
const TEXTS = ["Batir", "huevos", "Tortilla de ejemplo", "Llevar la gu", "Texto de Plan"];
/** Of those, what only the copy has while the account is in: the page seen last is kept apart, with its text. */
const BODIES = ["Batir", "Llevar la gu"];
/** The collections here whole, by their keys in the copy. */
const wholeIn = (w: Page): Promise<number> =>
  w.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.open("boni-copy");
        // Not there: looking never makes one (see `copyOf`).
        r.onupgradeneeded = () => r.transaction?.abort();
        r.onerror = () => ok(-1);
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains("state")) {
            db.close();
            return ok(-1);
          }
          // Taken away while it is looked at: as if not there (see `copyOf`).
          let tx: IDBTransaction;
          try {
            tx = db.transaction("state");
          } catch {
            return ok(-1);
          }
          tx.onabort = () => ok(-1);
          const all = tx.objectStore("state").getAll();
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
  const { types } = (await (await fetch(`${SERVER}/api/data/types`, { headers })).json()) as {
    types: { id: string; key: string }[];
  };
  const count = {
    id: "n1",
    type: "number",
    title: "Cuántas",
    period: "all",
    collection: types.find((t) => t.key === "receta")?.id,
    measure: "count",
  };
  const made = await fetch(`${SERVER}/api/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify({ title: "Cifras de ejemplo", spec: { version: 1, blocks: [count] } }),
  });
  expect(made.status).toBe(200);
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

test("DT-42 · taken out with the server off it leaves at once, and another window does not bring it back", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  const before = (await copyOf(w)).rows ?? 0;
  await collection(w, "Plan de ejemplo").click();
  const [own] = await Promise.all([
    (app as ElectronApplication).waitForEvent("window"),
    w.locator(".topbar").getByRole("button", { name: "Abrir en una ventana" }).click(),
  ]);
  await expect(own.locator(".doc-blocks")).toContainText("Texto de Plan de ejemplo.");
  await serverDown();
  const dialog = await openData(w);
  await dialog.getByRole("button", { name: /Colecciones en este equipo/ }).click();
  await dialog.getByRole("checkbox", { name: /Recetas/ }).uncheck();
  await expect.poll(async () => (await copyOf(w)).rows).toBe(before - 1);
  await serverUp();
  // The other window had read what was chosen before; what it brings next is a change made elsewhere.
  await add("Sopa de ejemplo", "receta");
  await add("Apunte de más", "apunte");
  await own.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(async () => (await copyOf(w)).rows, { timeout: 20_000 }).toBe(before);
  await own.close();
  await dialog.getByRole("checkbox", { name: /Recetas/ }).check();
  await expect.poll(async () => (await copyOf(w)).rows, { timeout: 20_000 }).toBe(before + 2);
  await w.keyboard.press("Escape");
});

test("DT-45 · what changed elsewhere while there was no network takes the place of what was open, and then the notice goes", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  await serverDown();
  await collection(w, "Recetas").click();
  await w.keyboard.press("Control+k");
  await w.keyboard.type("Tortilla de ejemplo");
  await w
    .getByRole("dialog")
    .getByRole("option", { name: /Tortilla de ejemplo/ })
    .first()
    .click();
  await expect(w.locator(".doc-blocks")).toContainText("Batir los huevos.");
  await expect(kept(w)).toBeVisible();
  const store = openUserStore(join(dir, "users", "1.db"));
  const type = Object.values(store.schema().types).find((t) => t.key === "receta");
  const row = store
    .entities(type?.id ?? "")
    .find((e) => e.values[type?.titleField ?? ""] === "Tortilla de ejemplo");
  const said = label("user", "personal", [{ kind: "user-edit", id: "movil-ejemplo" }]);
  store.update(
    row?.id ?? "",
    { [BODY]: { value: "Batir seis huevos.\n", label: said } },
    { actor: "user", device: "movil-ejemplo" },
  );
  store.close();
  await serverUp();
  await expect(w.locator(".doc-blocks")).toContainText("Batir seis huevos.", { timeout: 20_000 });
  await expect(kept(w)).toHaveCount(0);
});

test("DT-45 · DT-46 · a figure and the list of what it counts are the copy's without the server, and its own when it is back", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w)).toBeGreaterThan(2);
  await serverDown();
  await collection(w, "Cifras de ejemplo").click();
  const figure = w.locator(".kpi").first();
  const store = openUserStore(join(dir, "users", "1.db"));
  const type = Object.values(store.schema().types).find((t) => t.key === "receta");
  const had = store.entities(type?.id ?? "").length;
  await expect(figure).toContainText(String(had), { timeout: 15_000 });
  await figure.click();
  const panel = w.locator(".rows-panel");
  await expect(panel).toContainText("Tortilla de ejemplo");
  await expect(kept(w)).toBeVisible();
  const said = label("user", "personal", [{ kind: "user-edit", id: "movil-ejemplo" }]);
  store.create(
    type?.id ?? "",
    { [type?.titleField ?? ""]: { value: "Caldo de ejemplo", label: said } },
    { actor: "user", device: "movil-ejemplo" },
  );
  store.close();
  await serverUp();
  await expect(panel).toContainText("Caldo de ejemplo", { timeout: 20_000 });
  await expect(figure).toContainText(String(had + 1));
  await expect(kept(w)).toHaveCount(0);
  await w.keyboard.press("Escape");
});

test("DT-45 · a note written in the peek, which keeps no copy, is over the copy of the window opened later", async () => {
  const w = await main();
  const a = app as ElectronApplication;
  const { types } = (await (await fetch(`${SERVER}/api/data/types`, { headers })).json()) as {
    types: { id: string; key: string; titleField: string }[];
  };
  const type = types.find((t) => t.key === "apunte");
  const { rows } = (await (
    await fetch(`${SERVER}/api/data/types/${type?.id}/rows`, { headers })
  ).json()) as { rows: { id: string; values: Record<string, unknown> }[] };
  const id = rows.find((r) => r.values[type?.titleField ?? ""] === "Visita de ejemplo")?.id;
  // As the system hands a link to the Boni that is open.
  const link = (url: string) =>
    a.evaluate(({ app: e }, u) => void e.emit("second-instance", {}, ["boni", u], ""), url);
  await link(`boni://note?id=${id}&peek=1`);
  await expect
    .poll(() => a.windows().some((p) => p.url().includes("peek=1")), { timeout: 20_000 })
    .toBe(true);
  const peek = a.windows().find((p) => p.url().includes("peek=1")) as Page;
  await w.close();
  const text = peek.locator(".row-doc .blk-input").first();
  await text.click();
  await peek.keyboard.press("Control+End");
  await peek.keyboard.type(" Y una linterna.");
  const file = join(dir, "data", "boni", "store", "made-offline.json");
  await expect.poll(() => existsSync(file) && readFileSync(file, "utf8")).toContain("linterna");
  await serverDown();
  await quit();
  const again = await launch();
  await signedIn(again);
  await again.keyboard.press("Control+k");
  await again.keyboard.type("linterna");
  await expect(
    again.getByRole("dialog").getByRole("option", { name: /Visita de ejemplo/ }),
  ).toBeVisible();
  await again.keyboard.press("Escape");
  await expect.poll(() => readFileSync(file, "utf8")).toBe("[]");
  await serverUp();
  await expect(kept(again)).toHaveCount(0, { timeout: 20_000 });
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
  await expect(w.locator(".doc-blocks")).toContainText("huevos.");
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-phone-row.png") });
  await w
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("button", { name: "Páginas" })
    .click();
  await w.locator(".m-searchbar").click();
  await w.keyboard.type("texto de plan");
  await w.locator(".find-row", { hasText: "Plan de ejemplo" }).first().click();
  await expect(w.locator(".doc-blocks")).toContainText("Texto de Plan de ejemplo.");
  await expect(kept(w)).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-phone-page.png") });
  await w
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("button", { name: "Inicio" })
    .click();
  await w.getByRole("button", { name: "Ajustes" }).first().click();
  await w.getByRole("tab", { name: "Tus datos" }).click();
  await expect(w.getByText(/^Actualizado hoy, /)).toBeVisible();
  await w.getByRole("button", { name: /Colecciones en este equipo/ }).click();
  await expect(w.getByRole("checkbox", { name: /Recetas/ })).toBeVisible();
  // Nothing of it wider than the phone.
  expect(await w.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await w.screenshot({ path: join(SHOTS, "offline-phone-settings.png") });
  await w.keyboard.press("Escape");
  await w.setViewportSize({ width: 1280, height: 860 });
  // The keys are the desktop's: once it is drawn.
  await signedIn(w);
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
  await w.getByRole("button", { name: /Collections on this device/ }).click();
  await w.getByRole("checkbox", { name: /Recetas/ }).uncheck();
  await w.keyboard.press("Escape");
  await w.keyboard.press("Control+k");
  await w.keyboard.type("huevos");
  await expect(w.getByText(/Without Recetas: not on this device/)).toBeVisible();
  await w.keyboard.press("Escape");
  await w
    .locator(".sidebar")
    .getByRole("button", { name: "Plan de ejemplo", exact: true })
    .first()
    .click();
  await expect(
    w.getByRole("status").filter({ hasText: "Saved on this device today," }),
  ).toBeVisible();
  await language("Español");
  await w.getByRole("tab", { name: "Tus datos" }).click();
  await w.getByRole("button", { name: /Colecciones en este equipo/ }).click();
  await w.getByRole("checkbox", { name: /Recetas/ }).check();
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

test("DT-42 · DT-44 · a device that is no longer personal keeps nothing, and says why", async () => {
  const w = await main();
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
  const trust = (to: string) => {
    const db = new DatabaseSync(join(dir, "system.db"));
    db.prepare("UPDATE devices SET trust = ? WHERE name = 'portatil-ejemplo'").run(to);
    db.close();
  };
  trust("shared");
  await w.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => copyOf(w), { timeout: 15_000 }).toEqual(EMPTY);
  await expect.poll(() => legible(BODIES)).toEqual([]);
  const dialog = await openData(w);
  await expect(dialog.getByText("Solo en un dispositivo personal")).toBeVisible();
  await w.screenshot({ path: join(SHOTS, "offline-shared.png") });
  await w.keyboard.press("Escape");
  trust("personal");
  await quit();
  const again = await launch();
  await signedIn(again);
  await expect.poll(() => wholeIn(again), { timeout: 30_000 }).toBeGreaterThan(2);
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
  await expect.poll(() => legible(TEXTS)).toEqual([]);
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
  expect(legible(BODIES)).not.toEqual([]);
  // Switched off, its texts leave the disk too; on again, it is brought again.
  const dialog = await openData(w);
  const on = dialog.getByRole("checkbox", { name: "Disponible sin conexión" });
  await on.click();
  await expect.poll(() => copyOf(w)).toEqual(EMPTY);
  await expect.poll(() => legible(BODIES)).toEqual([]);
  await on.click();
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
  await dialog.getByRole("tab", { name: "Cuenta" }).click();
  await dialog.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect.poll(() => copyOf(w)).toEqual(EMPTY);
  // Nor does a pass that was on its way put anything back.
  await w.waitForTimeout(3_000);
  expect(await copyOf(w)).toEqual(EMPTY);
  expect(legible(TEXTS)).toEqual([]);
  const file = join(dir, "data", "boni", "store", "offline.json");
  if (existsSync(file)) expect(readFileSync(file, "utf8")).not.toMatch(/Recetas|receta|ejemplo/i);
  await signIn(w);
  await expect.poll(() => wholeIn(w), { timeout: 30_000 }).toBeGreaterThan(2);
});
