// What this computer keeps, shown while a slow server's answer comes (DT-52) and brought up to date with only the tray (DT-51): the real app, its IndexedDB and the real server behind a proxy that makes every reading wait, with a collection of his size.
import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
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

const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
const MANY = 2_800;
/** What each reading waits (ms): long enough that what shows before cannot be the server's. */
const WAIT = 4_000;

let dir = "";
let server: ChildProcess | null = null;
let SERVER = "";
let proxy: Server | null = null;
let PROXY = "";
let app: ElectronApplication | null = null;
let headers: Record<string, string> = {};
/** What was asked through the slow way and has not been answered yet. */
const asking = new Set<object>();
let wait = 0;
/** The slow readings the server has answered. */
let answered = 0;

async function start(...more: string[]) {
  const bin = process.env.BONI_DESKTOP_BIN;
  app = await electron.launch({
    cwd: join(ROOT, "apps", "boni-desktop"),
    ...(bin ? { executablePath: bin } : {}),
    args: [...(bin ? [] : ["."]), `--user-data-dir=${join(dir, "electron")}`, ...more],
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(dir, "config"),
      XDG_DATA_HOME: join(dir, "data"),
      TMPDIR: join(dir, "tmp"),
    },
  });
  return app;
}
const windows = () => (app as ElectronApplication).windows().filter((p) => !p.isClosed());
/** The page that brings the copy with no window (`?copy=1`), while it is there. */
const unseen = () => windows().filter((p) => /[?&]copy=1/.test(p.url())).length;
/** Boni opened again from the menu, with only its tray. */
async function open(): Promise<Page> {
  await (app as ElectronApplication).evaluate(
    ({ app: e }) => void e.emit("second-instance", {}, ["boni"], ""),
  );
  const main = () => windows().find((p) => /index\.html$/.test(p.url()));
  await expect.poll(() => Boolean(main()), { timeout: 30_000 }).toBe(true);
  const w = main() as Page;
  await w.setViewportSize({ width: 1280, height: 860 });
  return w;
}
async function quit() {
  const a = app as ElectronApplication;
  const done = new Promise<void>((resolve) => a.process().once("exit", () => resolve()));
  void a.evaluate(({ app: e }) => e.quit()).catch(() => undefined);
  await done;
}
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
/** The files of the page's databases on this computer. */
const databases = () => {
  const at = join(dir, "electron", "IndexedDB");
  return existsSync(at) ? readdirSync(at).filter((n) => /leveldb$/.test(n)) : [];
};
const call = async (method: string, path: string, body?: unknown) =>
  (
    await fetch(`${SERVER}/api/${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  ).json();
const inSidebar = (w: Page, name: string) =>
  w
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true });
/** From the press until `what` is on the screen (ms), by the page's own frames. */
async function timed(w: Page, name: string, what: RegExp): Promise<number> {
  await w.evaluate((text) => {
    const words = new RegExp(text);
    const g = globalThis as unknown as { shown?: Promise<number> };
    g.shown = new Promise((ok) => {
      let from = 0;
      const look = (at: number) => {
        const main = document.querySelector("main") ?? document.body;
        if (words.test(main.textContent ?? "")) ok(at - from);
        else requestAnimationFrame(look);
      };
      addEventListener(
        "click",
        (e) => {
          from = e.timeStamp;
          requestAnimationFrame(look);
        },
        { capture: true, once: true },
      );
    });
  }, what.source);
  await inSidebar(w, name).click();
  return w.evaluate(() => (globalThis as unknown as { shown: Promise<number> }).shown);
}
/**
 * The window as when the app opens, once what it reads by itself is in: the page has six requests at a time, and those
 * left for the slow server would hold the next ones, a save among them, for as long as they take.
 */
async function fresh(w: Page) {
  // The row beside a table may have folded it.
  const unfold = w.getByRole("button", { name: /^Mostrar la barra lateral/ });
  if (await unfold.isVisible()) await unfold.click();
  await w.locator(".sidebar").getByRole("button", { name: "Hoy", exact: true }).click();
  await w.evaluate(() => location.reload());
  await expect(inSidebar(w, "Apuntes")).toBeVisible({ timeout: 30_000 });
  let quiet = 0;
  await expect
    .poll(() => (quiet = asking.size ? 0 : quiet + 1), { timeout: 30_000, intervals: [100] })
    .toBeGreaterThan(5);
}
const kept = (w: Page) => w.getByRole("status").filter({ hasText: "Guardado en este equipo" });

test.setTimeout(process.env.BONI_MEASURE ? 900_000 : 150_000);
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-slow-copy-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  mkdirSync(join(dir, "tmp"));
  const store = openUserStore(join(dir, "users", "1.db"));
  const files = Object.fromEntries(
    Array.from({ length: MANY }, (_, i) => [
      `apuntes/Apunte ${String(i).padStart(4, "0")}.md`,
      `---\nlugar: "Sala ${i % 40}"\ncuenta: ${i}\n---\nTexto del apunte ${i}, con algo más que leer.\n`,
    ]),
  );
  seed(
    store,
    [
      {
        key: "apunte",
        name: "Apuntes",
        folder: "apuntes/",
        fields: { lugar: "text", cuenta: "number" },
      },
    ],
    files,
  );
  store.close();
  await serverUp();
  const target = new URL(SERVER);
  // Everything goes through as it is, streams included; each reading waits, as over a bad network.
  proxy = createServer((req, res) => {
    asking.add(res);
    res.on("close", () => asking.delete(res));
    const forward = () => {
      const { hostname: host, port } = target;
      const out = request(
        { host, port, method: req.method, path: req.url, headers: req.headers },
        (answer) => {
          // One that stays open to tell of changes is not a reading that ends.
          if (/event-stream/.test(answer.headers["content-type"] ?? "")) asking.delete(res);
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      out.on("error", () => res.destroy());
      req.pipe(out);
    };
    const reads = req.method === "GET" || /\/data\/blocks(\/rows)?(\?|$)/.test(req.url ?? "");
    if (reads && wait)
      setTimeout(() => {
        answered++;
        forward();
      }, wait);
    else forward();
  });
  await new Promise<void>((resolve) => proxy?.listen(0, "127.0.0.1", resolve));
  const a = proxy.address();
  PROXY = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  const login = await fetch(`${SERVER}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  headers = { authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const { types } = await call("GET", "data/types");
  const type = types.find((t: { key: string }) => t.key === "apunte").id;
  const count = { id: "n1", type: "number", title: "Cuántos", period: "all", measure: "count" };
  await call("POST", "pages", {
    title: "Plan de ejemplo",
    spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Texto del plan." }] },
  });
  await call("POST", "pages", {
    title: "Cifras de ejemplo",
    spec: { version: 1, blocks: [{ ...count, collection: type }] },
  });
  const w = await (await start()).firstWindow();
  await w.setViewportSize({ width: 1280, height: 860 });
  await w.getByRole("button", { name: "Configurar servidor" }).click();
  const form = w.locator(".server-form");
  await form.locator("input").first().fill(PROXY);
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator("input").nth(3).fill("portatil-ejemplo");
  await form.locator('input[type="password"]').press("Enter");
  await w.keyboard.press("Escape");
  await expect(inSidebar(w, "Apuntes")).toBeVisible();
  // The whole of it here, as Ajustes says.
  await expect(async () => {
    const dialog = w.getByRole("dialog", { name: "Ajustes" });
    // The one of the login may go after it was asked for.
    if (!(await dialog.isVisible())) await w.keyboard.press("Control+,");
    await dialog.getByRole("tab", { name: "Tus datos" }).click({ timeout: 2_000 });
    await expect(dialog.getByText(/^Actualizado .*MB$/)).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  await w.keyboard.press("Escape");
});
test.afterAll(async () => {
  await app?.close();
  proxy?.closeAllConnections();
  proxy?.close();
  server?.kill();
  // The server is still stopping, and may write a last file as its folder goes: tried again until it is empty.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

const main = () => windows().find((p) => /index\.html$/.test(p.url())) as Page;

test("DT-52 · with a slow server a collection of thousands, a page and a figure are on the screen before it answers, and nothing moves when it does", async () => {
  const w = main();
  if (process.env.BONI_MEASURE) return measure(w);
  for (const [name, what] of SCREENS) {
    wait = 0;
    await fresh(w);
    wait = WAIT;
    answered = 0;
    await timed(w, name, what);
    expect(answered, `${name}, before any answer`).toBe(0);
    await expect(kept(w)).toHaveCount(0);
    // What moves once the answers are here.
    await w.waitForTimeout(500);
    await w.evaluate(() => {
      const g = globalThis as unknown as { moved: string[] };
      g.moved = [];
      type Shift = PerformanceEntry & {
        sources: { node: Element | null; previousRect: DOMRect; currentRect: DOMRect }[];
      };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Shift[])
          for (const { node, previousRect: a, currentRect: b } of e.sources)
            g.moved.push(
              `${node?.nodeName} ${node?.className} ${node?.textContent?.slice(0, 40)}: ${a.x},${a.y} to ${b.x},${b.y}`,
            );
      }).observe({ type: "layout-shift", buffered: false });
    });
    await w.waitForTimeout(WAIT + 1_000);
    const moved = await w.evaluate(() => (globalThis as unknown as { moved: string[] }).moved);
    expect(moved, name).toEqual([]);
    await expect(w.locator("main")).toContainText(what);
  }
});

test("DT-52 · typed in a note before a slow server answers, the words stay and so does the caret", async () => {
  const w = main();
  wait = 0;
  await fresh(w);
  await inSidebar(w, "Apuntes").click();
  const title = w.getByRole("table").getByText("Apunte 2799", { exact: true });
  await expect(title).toBeVisible();
  wait = WAIT;
  await title.click();
  const text = w.locator(".ProseMirror").first();
  await expect(text).toContainText("Texto del apunte 2799", { timeout: WAIT / 2 });
  await text.click();
  await w.keyboard.press("Control+End");
  await w.keyboard.type(" Escrito antes", { delay: 60 });
  await w.waitForTimeout(WAIT);
  await w.keyboard.type(" y después.", { delay: 60 });
  await expect(text).toContainText("algo más que leer. Escrito antes y después.");
  const { types } = await call("GET", "data/types");
  const type = types.find((t: { key: string }) => t.key === "apunte").id;
  const body = async () => {
    const { rows } = await call("GET", `data/types/${type}/rows`);
    const row = rows.find((r: { values: object }) => JSON.stringify(r.values).includes("2799"));
    return (await call("GET", `data/rows/${row.id}`)).row.body;
  };
  await expect.poll(body, { timeout: 20_000 }).toContain("Escrito antes y después.");
  wait = 0;
});

test("DT-52 · on a phone's size, a collection and one of its notes are there before a slow server answers", async () => {
  const w = main();
  wait = 0;
  await fresh(w);
  await w.setViewportSize({ width: 390, height: 844 });
  const pages = w
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("button", { name: "Páginas" });
  await pages.click();
  wait = WAIT;
  await w
    .getByRole("button", { name: /^Apuntes/ })
    .first()
    .click();
  const row = w.getByText("Apunte 2798", { exact: true }).first();
  await expect(row).toBeVisible({ timeout: WAIT / 2 });
  await row.click();
  await expect(w.locator(".doc-blocks")).toContainText("Texto del apunte 2798", {
    timeout: WAIT / 2,
  });
  await expect(kept(w)).toHaveCount(0);
  await w.waitForTimeout(WAIT + 500);
  await expect(w.locator(".doc-blocks")).toContainText("Texto del apunte 2798");
  wait = 0;
  await w.setViewportSize({ width: 1280, height: 860 });
  await expect(inSidebar(w, "Apuntes")).toBeVisible();
});

test("DT-51 · with only the tray, what changes elsewhere is on this computer when the server is no longer there", async () => {
  wait = 0;
  await main().close();
  await expect.poll(() => windows().filter((p) => /index\.html$/.test(p.url())).length).toBe(0);
  const { types } = await call("GET", "data/types");
  const type = types.find((t: { key: string }) => t.key === "apunte");
  await call("POST", `data/types/${type.id}/rows`, {
    values: { [type.titleField]: "Apunte de anoche" },
  });
  // Within the minute it is opened, does its work (long enough to be seen here) and goes.
  wait = 1_000;
  await expect.poll(unseen, { timeout: 75_000, intervals: [200] }).toBe(1);
  await expect.poll(unseen, { timeout: 60_000 }).toBe(0);
  wait = 0;
  await serverDown();
  const w = await open();
  await inSidebar(w, "Apuntes").click();
  await expect(kept(w)).toBeVisible({ timeout: 40_000 });
  await expect(w.getByRole("table").getByText("Apunte de anoche")).toBeVisible();
  await serverUp();
});

test("DT-51 · DT-44 · the session ended from another device while the tray brings the copy: nothing stays on this computer", async () => {
  await quit();
  expect(databases()).toHaveLength(1);
  wait = 2_000;
  await start("--background");
  await expect.poll(unseen, { timeout: 30_000, intervals: [200] }).toBe(1);
  execFileSync("node", ["apps/server/src/cli.ts", "revoke", "ejemplo", "portatil-ejemplo"], {
    cwd: ROOT,
    env: serverEnv(),
  });
  await expect.poll(unseen, { timeout: 30_000 }).toBe(0);
  await expect.poll(databases, { timeout: 30_000 }).toEqual([]);
  // Nor is it brought again with nobody in.
  await (app as ElectronApplication).evaluate(() => new Promise((r) => setTimeout(r, 5_000)));
  expect([unseen(), databases()]).toEqual([0, []]);
  wait = 0;
});

const SCREENS = [
  ["Apuntes", /Apunte \d{4}/],
  ["Plan de ejemplo", /Texto del plan/],
  ["Cifras de ejemplo", /2\.?800/],
] as const;
/** By hand, `BONI_MEASURE=1`: the times of docs/datos.md §11.9, with the copy and without it. */
async function measure(w: Page) {
  for (const on of [true, false]) {
    if (!on) {
      await w.keyboard.press("Control+,");
      const dialog = w.getByRole("dialog", { name: "Ajustes" });
      await dialog.getByRole("tab", { name: "Tus datos" }).click();
      await dialog.getByRole("checkbox", { name: "Disponible sin conexión" }).click();
      await w.keyboard.press("Escape");
    }
    for (const ms of [0, 150, 400]) {
      const row: number[] = [];
      for (const [name, what] of SCREENS) {
        const got: number[] = [];
        for (let i = 0; i < 3; i++) {
          wait = 0;
          // The last page opened is kept apart, also with no copy: another one.
          await inSidebar(
            w,
            name === "Plan de ejemplo" ? "Cifras de ejemplo" : "Plan de ejemplo",
          ).click();
          await w.waitForTimeout(400);
          await fresh(w);
          await w.waitForTimeout(1_000);
          wait = ms;
          got.push(await timed(w, name, what));
          await w.waitForTimeout(ms + 300);
        }
        row.push(Math.round(got.sort((a, b) => a - b)[1] as number));
      }
      console.log(`copy ${on}, wait ${ms} ms: ${row.join(" / ")}`);
    }
  }
}
