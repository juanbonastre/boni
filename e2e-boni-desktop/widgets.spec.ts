/**
 * The desktop's widgets (task 317), in the real app over the real server: each one keeps its place, says a number that
 * can be trusted (today's, or an older one that says since when), hears what the phone does with Boni only in the tray,
 * and goes with the account. An invented account with money in it.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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
import { ask, launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
let phone = "";
/** Today where the server is: the charts count this month. */
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const env = () => ({
  ...process.env,
  BONI_DB: join(dir, "boni-calendar.db"),
  BONI_PASSWORD: PASSWORD,
  BONI_WRITE: "1",
});

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-widgets-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: env(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  seed(
    store,
    [
      { key: "categoria", name: "Categorías", folder: "categorias/" },
      {
        key: "movimiento",
        name: "Movimientos",
        folder: "movimientos/",
        fields: { date: "date", category: { type: "relation", to: "categoria" } },
      },
    ],
    {
      "categorias/comida.md": "---\nnombre: comida/restaurante\n---\n\n# comida/restaurante\n",
      "movimientos/a.md": `---\ndate: ${TODAY}\namount: -10\ncurrency: EUR\naccount: ing\ncategory: comida/restaurante\n---\n# Cena\n`,
    },
  );
  store.close();
  server = await startServer(env());
  const login = await fetch(`${server.url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "movil-ejemplo" }),
  });
  phone = ((await login.json()) as { token: string }).token;
  app = await launch(dir, server.url, PASSWORD);
});

test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  server?.process.kill();
  rmSync(dir, { recursive: true, force: true });
});

/** A request of the phone's: another device of his, of which this app hears only what the server says. */
async function fromPhone(method: string, path: string, body?: unknown) {
  const r = await fetch(`${server?.url}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${phone}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(r.ok, `${method} ${path}: ${r.status}`).toBe(true);
  return r.status === 204 ? null : await r.json();
}

const shell = () => app as ElectronApplication;
/** Boni's window, whichever opened first. */
async function mainPage(): Promise<Page> {
  const find = () =>
    shell()
      .windows()
      .find((p) => !p.isClosed() && /index\.html$/.test(p.url()));
  await expect.poll(() => Boolean(find()), { timeout: 30_000 }).toBe(true);
  return find() as Page;
}
/** The widgets on the screen: their chart and where each is. A window that closes loses its page before it goes. */
const shown = () =>
  shell().evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter(
        (b) =>
          !b.isDestroyed() &&
          !b.webContents.isDestroyed() &&
          b.webContents.getURL().includes("widget="),
      )
      .map((b) => ({
        id: new URL(b.webContents.getURL()).searchParams.get("widget") as string,
        chart: new URL(b.webContents.getURL()).searchParams.get("chart") as string,
        ...b.getBounds(),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  );
const pageOf = (chart: string) =>
  shell()
    .windows()
    .find((p) => !p.isClosed() && p.url().includes(`chart=${chart}`)) as Page;
/** `charts` as widgets of this computer, in this order, once they are all on the screen. */
async function add(w: Page, ...charts: string[]) {
  // It waits until the app is signed in.
  await ask(w, "GET", "api/v1/charts");
  const ids = await w.evaluate(async (list) => {
    const d = (
      window as unknown as {
        boniDesktop: { request(m: string, p: string, b: unknown): Promise<{ body: string }> };
      }
    ).boniDesktop;
    const made: string[] = [];
    for (const chart_id of list)
      made.push(
        JSON.parse((await d.request("POST", "api/v1/widgets", { chart_id, size: "medium" })).body)
          .id,
      );
    return made;
  }, charts);
  const on = async () => (await shown()).map((x) => x.chart);
  await expect.poll(on, { timeout: 30_000 }).toEqual(expect.arrayContaining(charts));
  for (const c of charts)
    await expect(pageOf(c).locator(".card-title")).not.toHaveText("", { timeout: 20_000 });
  return ids;
}
/** Boni's window closed: it goes on in the tray, with its widgets. */
async function onlyTray() {
  await shell().evaluate(({ BrowserWindow }) => {
    for (const b of BrowserWindow.getAllWindows())
      if (
        !b.isDestroyed() &&
        !b.webContents.isDestroyed() &&
        b.webContents.getURL().endsWith("index.html")
      )
        b.close();
  });
  await expect
    .poll(() =>
      shell().evaluate(
        ({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().filter(
            (b) =>
              !b.isDestroyed() &&
              !b.webContents.isDestroyed() &&
              b.webContents.getURL().endsWith("index.html"),
          ).length,
      ),
    )
    .toBe(0);
}
/** Quits, and starts again as the computer does when it is turned on: with the same profile. */
async function again() {
  const a = shell();
  const done = new Promise<void>((resolve) => a.process().once("exit", () => resolve()));
  void a.evaluate(({ app: e }) => e.quit()).catch(() => undefined);
  await done;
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
  return await mainPage();
}
type Box = { x: number; y: number; width: number; height: number };
const over = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const LONG = { timeout: 15_000 };
const files = () => readdirSync(join(dir, "data", "boni", "store")).sort();

test("with Boni only in the tray, what the phone does reaches the widgets: an expense in a few seconds, a chart with another name, and one deleted takes its widget", async () => {
  const w = await mainPage();
  await add(w, "spending-by-category", "monthly-spending");
  const total = () => pageOf("spending-by-category").locator(".card-total-value");
  await expect(total()).toHaveText(/^10,00/, LONG);
  await onlyTray();
  const { rows } = await fromPhone("GET", "data/types/t_movimiento/rows");
  await fromPhone("POST", "data/types/t_movimiento/rows", { values: rows[0].values });
  await expect(total()).toHaveText(/^20,00/, LONG);

  const { charts } = await fromPhone("GET", "v1/charts");
  const spec = (charts as { id: string }[]).find((c) => c.id === "spending-by-category");
  await fromPhone("PUT", "v1/charts/spending-by-category", { ...spec, title: "En qué se va" });
  const title = pageOf("spending-by-category").locator(".card-title");
  await expect(title).toHaveText("En qué se va", LONG);

  await fromPhone("DELETE", "v1/charts/spending-by-category");
  await expect
    .poll(async () => (await shown()).map((x) => x.chart), LONG)
    .toEqual(["monthly-spending"]);
});

test("each widget keeps its place: one hidden, Boni started again, and it back; none over another", async () => {
  let w = await mainPage();
  const [first] = await add(w, "spending-by-category", "monthly-spending", "eating-out");
  const before = await shown();
  // Hidden from its own menu: Ajustes knows, and one press there shows it again.
  await w.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await w.locator(".modal").getByRole("tab", { name: "Escritorio" }).click();
  await pageOf("spending-by-category").locator(".widget").click({ button: "right" });
  await pageOf("spending-by-category")
    .getByRole("menuitem", { name: "Ocultar en este equipo" })
    .click()
    // Its window goes with the press, sometimes before the press is answered.
    .catch(() => undefined);
  await expect.poll(async () => (await shown()).length).toBe(2);
  const show = () =>
    w.locator(".widget-list").getByRole("button", { name: /^Mostrar en este equipo/ });
  await expect(show()).toHaveCount(1);
  w = await again();
  await expect.poll(async () => (await shown()).length, LONG).toBe(2);
  expect(await shown()).toEqual(before.filter((x) => x.id !== first));
  await w.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await w.locator(".modal").getByRole("tab", { name: "Escritorio" }).click();
  await show().click();
  await expect.poll(async () => (await shown()).length, LONG).toBe(3);
  expect(await shown()).toEqual(before);
});

test("a widget on a second screen: with that screen gone it is on the one there is, and back in its place when it returns", async () => {
  const w = await mainPage();
  await add(w, "spending-by-category", "monthly-spending");
  const [a, b] = await shown();
  /** The screens there are, as the system would say them. */
  const screens = (two: boolean) =>
    shell().evaluate(({ screen }, on) => {
      const one = screen.getPrimaryDisplay();
      const g = globalThis as unknown as { real?: typeof screen.getAllDisplays };
      g.real ??= screen.getAllDisplays.bind(screen);
      const at = { x: one.bounds.width, y: 0, width: 1920, height: 1080 };
      const second = { ...one, id: one.id + 1, bounds: at, workArea: at };
      screen.getAllDisplays = () => (on ? [one, second] : [one]);
      (screen as unknown as { emit(e: string, ...x: unknown[]): void }).emit(
        on ? "display-added" : "display-removed",
        {},
        second,
      );
    }, two);
  await screens(true);
  // Dragged there, as by hand.
  const width = await shell().evaluate(({ screen }) => screen.getPrimaryDisplay().bounds.width);
  await shell().evaluate(
    ({ screen }, to) => {
      let n = 0;
      screen.getCursorScreenPoint = () => (n++ ? to : { x: 0, y: 0 });
    },
    { x: width + 200 - (a as Box).x, y: 300 - (a as Box).y },
  );
  const drag = () =>
    pageOf(a?.chart as string).evaluate(() => {
      const d = (window as unknown as { boniDesktop: Record<string, (k?: string) => void> })
        .boniDesktop;
      d.widgetDragStart?.("move");
      d.widgetDragMove?.();
      d.widgetDragEnd?.();
    });
  await drag();
  const place = async (id?: string) => (await shown()).find((x) => x.id === id);
  await expect.poll(async () => (await place(a?.id))?.x).toBe(width + 200);
  await screens(false);
  await expect.poll(async () => ((await place(a?.id))?.x ?? 9999) < width).toBe(true);
  const now = await shown();
  expect(now.find((x) => x.id === b?.id)).toEqual(b);
  expect(over(now[0] as Box, now[1] as Box)).toBe(false);
  await screens(true);
  await expect.poll(async () => (await place(a?.id))?.x).toBe(width + 200);
});

test("A-61 · the session closed from elsewhere with Boni only in the tray: no widget is left; and signed out, none comes with the next start nor is any of its charts on the computer", async () => {
  const w = await mainPage();
  await add(w, "spending-by-category");
  await onlyTray();
  execFileSync("node", ["apps/server/src/cli.ts", "revoke", "ejemplo", "portatil-ejemplo"], {
    cwd: ROOT,
    env: env(),
  });
  // Any change has the widget ask, and it is told that its session is over.
  await fromPhone("PUT", "v1/charts/monthly-spending", {
    ...((await fromPhone("GET", "v1/charts")).charts as { id: string }[]).find(
      (c) => c.id === "monthly-spending",
    ),
    title: "Otro nombre",
  });
  await expect.poll(async () => (await shown()).length, { timeout: 40_000 }).toBe(0);
  const back = await again();
  await expect(back.locator(".empty-state").first()).toBeVisible();
  await expect.poll(files, LONG).not.toContain("charts.json");
  expect(files().filter((f) => /^(chart|widgets|pages|last-page|recent)/.test(f))).toEqual([]);
  expect(await shown()).toEqual([]);
});
