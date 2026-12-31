/**
 * The desktop's widgets (task 317), in the real app over the real server: each one keeps its place, says a number that
 * can be trusted (today's, or an older one that says since when), hears what the phone does with Boni only in the tray,
 * and goes with the account; the day's (task 325) and that of a view he saved (task 336) with them. An invented account with money and a calendar in it.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
import { giveFirstCharts } from "../apps/server/src/v1/firstCharts.test-util.ts";
import { newId } from "../packages/entities/src/index.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { ask, launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;
let phone = "";
/** Today where the server is: the charts count this month. */
const TODAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
/** The day it is on this computer, whose clock says what «Hoy» is. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const HERE = new Intl.DateTimeFormat("sv-SE").format(new Date());
const dayBefore = (n: number) =>
  new Date(Date.parse(`${HERE}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
/** An invented calendar of tasks and events. */
const TAREAS = {
  ...{ id: "tareas", name: "Tareas", folder: "tareas/", account: "Agenda", color: "#60a5fa" },
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "startTime", name: "Hora de inicio", type: "time" },
    { id: "endTime", name: "Hora de fin", type: "time" },
    { id: "completed", name: "Hecha", type: "checkbox" },
  ],
  mapping: {
    title: "title",
    when: { kind: "split", date: "date", startTime: "startTime", endTime: "endTime" },
    task: { column: "completed" },
  },
};
const task = (title: string, date: string, more = "") =>
  `---\ntitle: "${title}"\ndate: "${date}"\n${more}completed: false\n---\n`;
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
      { key: "tareas", name: "Tareas", folder: "tareas/", calendar: TAREAS },
      {
        key: "pagos",
        name: "Pagos",
        folder: "pagos/",
        fields: {
          vence: "date",
          importe: "money",
          estado: { type: "select", options: ["Pendiente", "Pagado"] },
        },
      },
    ],
    {
      "tareas/a.md": task("Llamar al taller", HERE, 'startTime: "18:30"\nendTime: "19:00"\n'),
      "tareas/b.md": task("Regar las plantas", HERE),
      "tareas/c.md": task("Pagar el seguro inventado", dayBefore(3)),
      "tareas/d.md": `---\ntitle: "Reunión del huerto"\ndate: "${HERE}"\nstartTime: "10:00"\nendTime: "11:00"\n---\n`,
      "categorias/comida.md": "---\nnombre: comida/restaurante\n---\n\n# comida/restaurante\n",
      "movimientos/a.md": `---\ndate: ${TODAY}\namount: -10\ncurrency: EUR\naccount: ing\ncategory: comida/restaurante\n---\n# Cena\n`,
    },
  );
  store.close();
  giveFirstCharts(join(dir, "system.db"));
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
/** A widget's window is there to be looked at: after a start it opens a moment after Boni's (task 342). */
const opened = (find: () => Page | undefined) =>
  expect.poll(() => Boolean(find()), LONG).toBe(true);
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
  for (const c of charts) {
    await opened(() => pageOf(c));
    await expect(pageOf(c).locator(".card-title")).not.toHaveText("", { timeout: 20_000 });
  }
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
  expect(
    files().filter((f) => /^(chart|widgets|pages|last-page|recent|today|view-)/.test(f)),
  ).toEqual([]);
  expect(await shown()).toEqual([]);
});

const DAY = "@today";
/** The day's widget, added from Ajustes as he does. */
async function addDay(w: Page) {
  await ask(w, "GET", "api/v1/charts");
  await w.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await w.locator(".modal").getByRole("tab", { name: "Escritorio" }).click();
  await w.getByRole("button", { name: "Añadir widget" }).click();
  await w.getByRole("menuitem", { name: "Hoy", exact: true }).click();
  await expect.poll(async () => (await shown()).map((x) => x.chart), LONG).toEqual([DAY]);
  await opened(day);
  await expect(day().locator(".day-line").first()).toBeVisible(LONG);
  // One is enough: it is not offered again.
  await w.getByRole("button", { name: "Añadir widget" }).click();
  await expect(w.getByRole("menuitem").first()).toBeVisible();
  await expect(w.getByRole("menuitem", { name: "Hoy", exact: true })).toHaveCount(0);
  await w.keyboard.press("Escape");
  await w.keyboard.press("Escape");
}
const day = () =>
  shell()
    .windows()
    .find((p) => !p.isClosed() && p.url().includes("chart=%40today")) as Page;
const line = (title: string) => day().locator(".day-line", { hasText: title });
const box = (title: string) => line(title).getByRole("checkbox");
/** A task's box on the server. */
async function done(title: string) {
  const { items } = await fromPhone("GET", `data/today?tz=${encodeURIComponent(ZONE)}`);
  return (items as { title: string; done: boolean }[]).find((x) => x.title === title)?.done;
}

test("task 325 · «Hoy» on the desktop: the day and what was left undone, a task ticked from it, what the phone does by itself with Boni only in the tray, and in its place after a restart", async () => {
  const w = await mainPage();
  await addDay(w);
  await expect(day().locator(".day-line")).toHaveCount(4);
  await expect(line("Llamar al taller")).toContainText(/\d\d:30/);
  await expect(line("Reunión del huerto").getByRole("checkbox")).toHaveCount(0);
  await expect(day().locator(".day-lists")).toContainText("Sin hacer de días anteriores");
  await expect(day().locator(".card-note")).toHaveCount(0);
  await day().screenshot({ path: test.info().outputPath("widget-today.png") });
  await box("Llamar al taller").click();
  await expect.poll(() => done("Llamar al taller"), LONG).toBe(true);
  await box("Pagar el seguro inventado").click();
  await expect(line("Pagar el seguro inventado")).toHaveCount(0, LONG);
  await onlyTray();
  const { rows } = await fromPhone("GET", "data/types/t_tareas/rows");
  const plants = (rows as { id: string; values: Record<string, unknown> }[]).find((r) =>
    Object.values(r.values).includes("Regar las plantas"),
  );
  const { items } = await fromPhone("GET", `data/today?tz=${encodeURIComponent(ZONE)}`);
  await fromPhone("PUT", `data/rows/${plants?.id}`, {
    values: {
      [(items as { id: string; doneField: string }[]).find((x) => x.id === plants?.id)
        ?.doneField as string]: true,
    },
  });
  await expect(box("Regar las plantas")).toBeChecked(LONG);
  const [before] = await shown();
  await again();
  await expect.poll(shown, LONG).toEqual([before]);
  await opened(day);
  // Its name opens it in Boni.
  await expect(line("Llamar al taller")).toBeVisible(LONG);
  await line("Llamar al taller").getByRole("button").click();
  await expect((await mainPage()).locator(".doc-title")).toHaveValue("Llamar al taller", LONG);
});

test("task 325 · A-61 · with no server the widget says since when its list is, a tick stays through a restart and is made once the server is back; signed out, nothing of the day is left", async () => {
  let w = await mainPage();
  await addDay(w);
  const port = (server as Server).port;
  await onlyTray();
  const stop = async () => {
    const { process: p } = server as Server;
    const gone = new Promise<void>((resolve) => p.once("exit", () => resolve()));
    p.kill();
    await gone;
  };
  await stop();
  await box("Llamar al taller").click();
  await expect(box("Llamar al taller")).toBeChecked();
  await expect(day().locator(".toast")).toContainText("se guardará al volver la red");
  await expect(day().locator(".card-note")).toContainText("datos de hoy");
  await again();
  await opened(day);
  await expect(box("Llamar al taller")).toBeChecked(LONG);
  await expect(day().locator(".card-note")).toContainText("Sin conexión · datos de hoy", LONG);
  await day().screenshot({ path: test.info().outputPath("widget-today-offline.png") });
  server = await startServer(env(), port);
  await expect.poll(() => done("Llamar al taller"), { timeout: 60_000 }).toBe(true);
  await expect(day().locator(".card-note")).toHaveCount(0, { timeout: 60_000 });
  expect(files()).toContain("today.json");
  w = await mainPage();
  await w.evaluate(() =>
    (window as unknown as { boniDesktop: { logout(): Promise<unknown> } }).boniDesktop.logout(),
  );
  await expect.poll(async () => (await shown()).length, LONG).toBe(0);
  await expect.poll(files, LONG).not.toContain("today.json");
});

const VIEW = "@view:t_pagos:v_vence";
const pays = () =>
  shell()
    .windows()
    .find((p) => !p.isClosed() && p.url().includes("chart=%40view")) as Page;
/** The names on the widget, in their order. */
const names = () => pays().locator(".day-title").allInnerTexts();
const pay = (title: string, vence: string, amount: number, estado = "o_pendiente") =>
  fromPhone("POST", "data/types/t_pagos/rows", {
    values: {
      f_title: title,
      f_vence: vence,
      f_importe: { amount, currency: "EUR" },
      f_estado: estado,
    },
  });
const setViews = (views: unknown[]) => fromPhone("PUT", "data/types/t_pagos/row-ui", { views });
const DUE = {
  id: "v_vence",
  name: "Lo que vence",
  layout: "table",
  filter: [{ field: "f_estado", op: "is", value: "o_pendiente" }],
  sort: { field: "f_vence" },
};
/** Payments with a view of those not paid yet, by their day; its widget added from Ajustes, as he does. */
async function addView(w: Page) {
  await ask(w, "GET", "api/v1/charts");
  await pay("Seguro inventado", dayBefore(-20), 312.4);
  await pay("Luz", dayBefore(-2), 48.9);
  await pay("Agua", dayBefore(-5), 31, "o_pagado");
  await pay("Alquiler", dayBefore(-9), 700);
  await setViews([DUE, { id: "v_mes", name: "Por meses", layout: "calendar" }]);
  await w.reload();
  await w.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await w.locator(".modal").getByRole("tab", { name: "Escritorio" }).click();
  await w.getByRole("button", { name: "Añadir widget" }).click();
  await w.getByRole("menuitem", { name: "Vista guardada" }).click();
  // A calendar is no list of rows: it is not offered.
  await expect(w.locator(".menu-list").getByRole("menuitem")).toHaveText(["Pagos · Lo que vence"]);
  await w.screenshot({ path: test.info().outputPath("add-view.png") });
  await w.getByRole("menuitem", { name: "Pagos · Lo que vence" }).click();
  await expect.poll(async () => (await shown()).map((x) => x.chart), LONG).toEqual([VIEW]);
  await opened(pays);
  await expect(pays().locator(".day-line").first()).toBeVisible(LONG);
  await expect(w.locator(".widget-list")).toContainText("Pagos · Lo que vence");
}

test("task 336 · a view of his on the desktop: the rows and the order of its table, what the phone does by itself with Boni only in the tray, in its place after a restart, and a row opens in Boni", async () => {
  let w = await mainPage();
  await addView(w);
  expect(await names()).toEqual(["Luz", "Alquiler", "Seguro inventado"]);
  await expect(pays().locator(".card-title")).toHaveText("Lo que vence");
  await expect(pays().locator(".day-line").first()).toContainText(/48,90/);
  await expect(pays().locator(".card-note")).toHaveCount(0);
  await pays().screenshot({ path: test.info().outputPath("widget-view.png") });
  // The same as its table, opened from the widget's own menu.
  await pays().locator(".widget").click({ button: "right" });
  await pays().getByRole("menuitem", { name: "Abrir en Boni" }).click();
  const table = w.locator(".db-table tbody tr[data-row] td.is-title");
  await expect(table).toHaveText(await names(), LONG);

  await onlyTray();
  await pay("Dentista", dayBefore(-1), 60);
  await expect.poll(names, LONG).toEqual(["Dentista", "Luz", "Alquiler", "Seguro inventado"]);
  await setViews([{ ...DUE, name: "Pagos por meses", group: "f_vence", groupSpan: "month" }]);
  await expect(pays().locator(".card-title")).toHaveText("Pagos por meses", LONG);
  await expect(pays().locator(".day-group").first()).toBeVisible();
  await pays().screenshot({ path: test.info().outputPath("widget-view-groups.png") });
  const [before] = await shown();
  await again();
  await expect.poll(shown, LONG).toEqual([before]);
  await opened(pays);
  await expect.poll(names, LONG).toEqual(["Dentista", "Luz", "Alquiler", "Seguro inventado"]);
  // A board's columns, one after another; more rows than fit are said.
  await setViews([{ ...DUE, name: "Por estado", layout: "board", group: "f_estado", filter: [] }]);
  await expect(pays().locator(".day-group")).toHaveText(["Pendiente", "Pagado"], LONG);
  await setViews([DUE]);
  for (let i = 0; i < 30; i++) await pay(`Cuota ${i}`, dayBefore(-30), 5);
  await expect(pays().locator(".day-none")).toHaveText("Se muestran 30 de 34", LONG);
  await onlyTray();
  // With the keys: from row to row, and Enter opens it.
  await pays().getByRole("button", { name: /^Luz/ }).focus();
  await pays().keyboard.press("Tab");
  await expect(pays().getByRole("button", { name: /^Alquiler/ })).toBeFocused();
  await pays().keyboard.press("Enter");
  w = await mainPage();
  await expect(w.locator(".doc-title")).toHaveValue("Alquiler", LONG);
});

test("D-170 · a view of his drawn with one of his own: its cards on the desktop, none of its buttons, after a restart too; a card opens its row, and the drawing gone they are lines again", async () => {
  let w = await mainPage();
  await addView(w);
  const id = newId("e");
  const spec = {
    version: 1,
    shape: "cards",
    slots: [
      { id: "cuanto", name: "Cuánto", kind: "number" },
      { id: "cuando", name: "Cuándo", kind: "date" },
    ],
    calcs: [{ id: "doble", name: "El doble", code: "$json.cuanto * 2" }],
    pieces: [
      { type: "title" },
      { type: "bar", slot: "cuanto", of: 1000 },
      { type: "value", slot: "cuando" },
      { type: "value", slot: "doble", named: true },
      { type: "button", label: "Pasarlo a hoy", set: { cuando: { today: true } } },
    ],
  };
  const slots = { cuanto: "f_importe", cuando: "f_vence" };
  await fromPhone("POST", "views", { id, name: "Ficha de pago", spec, madeFor: "t_pagos" });
  await setViews([{ ...DUE, layout: "own", own: { view: id, slots } }]);
  const cards = () => pays().locator(".own-item");
  await expect(cards()).toHaveCount(3, LONG);
  await expect(pays().locator(".day-line")).toHaveCount(0);
  await expect(cards().nth(1)).toContainText("Alquiler");
  await expect(cards().nth(1)).toContainText("70 %");
  await expect(pays().getByRole("button", { name: "Pasarlo a hoy" })).toHaveCount(0);
  // This server has no code box: the calculation keeps its place, and it is said once.
  await expect(cards().nth(1)).toContainText(/El doble\s*…/);
  await expect(pays().locator(".own-calcs-said")).toHaveCount(1);
  await pays().screenshot({ path: test.info().outputPath("widget-own.png") });
  await onlyTray();
  await again();
  await opened(pays);
  await expect(cards()).toHaveCount(3, LONG);
  await onlyTray();
  // Anywhere in the card, as in a line.
  await cards().nth(1).locator(".own-bar").click({ force: true });
  w = await mainPage();
  await expect(w.locator(".doc-title")).toHaveValue("Alquiler", LONG);
  await fromPhone("DELETE", `views/${id}?base=1`, {});
  await expect.poll(names, LONG).toEqual(["Luz", "Alquiler", "Seguro inventado"]);
});

test("task 336 · A-61 · with no server the widget says since when its list is, after a restart too; its view deleted, it says so; signed out, nothing of it is left", async () => {
  let w = await mainPage();
  await addView(w);
  const port = (server as Server).port;
  await onlyTray();
  const { process: p } = server as Server;
  const gone = new Promise<void>((resolve) => p.once("exit", () => resolve()));
  p.kill();
  await gone;
  await expect(pays().locator(".card-note")).toContainText("Sin conexión · datos de hoy", LONG);
  await again();
  await opened(pays);
  await expect(pays().locator(".card-note")).toContainText("Sin conexión · datos de hoy", LONG);
  expect(await names()).toEqual(["Luz", "Alquiler", "Seguro inventado"]);
  await pays().screenshot({ path: test.info().outputPath("widget-view-offline.png") });
  server = await startServer(env(), port);
  await expect(pays().locator(".card-note")).toHaveCount(0, { timeout: 60_000 });

  // Deleted from the phone: it says so, with none of its rows, here nor on the disk.
  expect(files().filter((f) => f.startsWith("view-"))).toEqual(["view-t_pagos.v_vence.json"]);
  await setViews([]);
  await expect(pays().locator(".day-empty")).toHaveText("Esta vista ya no existe", LONG);
  await expect(pays().locator(".card-title")).toHaveText("Lo que vence");
  await expect(pays().locator(".day-line")).toHaveCount(0);
  await pays().screenshot({ path: test.info().outputPath("widget-view-gone.png") });
  const kept = () =>
    readFileSync(join(dir, "data", "boni", "store", "view-t_pagos.v_vence.json"), "utf8");
  await expect.poll(kept).not.toContain("Alquiler");
  await setViews([DUE]);
  await expect.poll(names, LONG).toEqual(["Luz", "Alquiler", "Seguro inventado"]);
  await expect.poll(kept).toContain("Alquiler");

  // This computer made a shared device: it says why there is nothing, and keeps none of it.
  const trust = (to: string) => {
    const db = new DatabaseSync(join(dir, "system.db"));
    db.prepare("UPDATE devices SET trust = ? WHERE name <> 'movil-ejemplo'").run(to);
    db.close();
  };
  trust("shared");
  await pay("Agua de noviembre", dayBefore(-3), 30);
  await expect(pays().locator(".day-empty")).toHaveText(
    "Solo se ve en un dispositivo personal",
    LONG,
  );
  await expect.poll(() => files().filter((f) => f.startsWith("view-")), LONG).toEqual([]);
  trust("personal");
  await pay("Gas", dayBefore(-4), 40);
  await expect.poll(names, LONG).toContain("Gas");
  await expect.poll(kept).toContain("Gas");

  w = await mainPage();
  await w.evaluate(() =>
    (window as unknown as { boniDesktop: { logout(): Promise<unknown> } }).boniDesktop.logout(),
  );
  await expect.poll(async () => (await shown()).length, LONG).toBe(0);
  await expect.poll(() => files().filter((f) => f.startsWith("view-")), LONG).toEqual([]);
});
