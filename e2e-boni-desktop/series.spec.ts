/**
 * One day of a repeated event deleted or changed in Boni (task 390, D-143) whole: the real apps over the real server,
 * with years of an invented weekly class kept one record per day, and a habit kept in one record with its rule. It asks
 * which ones it is for, as Boni Calendar does, on the computer and on the phone, and «Deshacer» brings back just those.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { calendarDef, seed } from "../apps/server/src/seed.test-util.ts";
import { openUserStore } from "../packages/store/src/index.ts";
import { launch, PASSWORD, ROOT } from "./automations-kit.ts";
import { type Server, startServer } from "./server.ts";

let dir = "";
let server: Server | null = null;
let app: ElectronApplication | null = null;

const DAY = 86_400_000;
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
const TODAY = Date.parse(`${new Intl.DateTimeFormat("sv-SE").format(new Date())}T00:00:00Z`);
/** The next Thursday, never today: what is past and what is still to come do not hang on the day it runs. */
const NEXT = TODAY + ((4 - new Date(TODAY).getUTCDay() + 6) % 7) * DAY + DAY;
const thursday = (weeks: number) => iso(NEXT + weeks * 7 * DAY);
/** Two years of classes behind, and what the server keeps made ahead of a series. */
const WEEKS = Array.from({ length: 157 }, (_, i) => i - 104);

const each = calendarDef("clases", "Clases", "clases");
const one = {
  ...calendarDef("habitos", "Hábitos", "habitos"),
  columns: [
    ...each.columns.filter((c) => c.id !== "series"),
    { id: "sin", name: "Días sin", type: "dates" },
  ],
  mapping: { ...each.mapping, series: undefined, recurrence: "series_rule", exdates: "sin" },
};
const note = (v: Record<string, string>) =>
  `---\n${Object.entries(v)
    .map(([k, x]) => `${k}: ${JSON.stringify(x)}`)
    .join("\n")}\n---\n`;
const weekly = (title: string, date: string, place = "") => ({
  title,
  date,
  startTime: "10:00",
  endTime: "11:00",
  location: place,
  series_rule: "FREQ=WEEKLY;BYDAY=TH",
});

const env = () => ({
  ...process.env,
  BONI_DB: join(dir, "boni-calendar.db"),
  BONI_PASSWORD: PASSWORD,
  BONI_WRITE: "1",
  BONI_TZ: "Europe/Madrid",
  BONI_BONI_WEB: join(ROOT, "apps", "boni-web", "dist"),
});

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-desktop-series-"));
  execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], {
    cwd: ROOT,
    env: env(),
  });
  mkdirSync(join(dir, "users"), { recursive: true });
  const store = openUserStore(join(dir, "users", "1.db"));
  const series = (key: string, title: string, id: string) =>
    WEEKS.map((n) => [
      `clases/${key} ${thursday(n)}.md`,
      note({ ...weekly(title, thursday(n), `Sala-${200 + n}`), series: id }),
    ]);
  seed(
    store,
    [
      { key: "clases", name: "Clases", folder: "clases/", calendar: each },
      { key: "habitos", name: "Hábitos", folder: "habitos/", calendar: one },
    ],
    Object.fromEntries([
      ...series("dibujo", "Clase de dibujo", "s-dibujo"),
      ...series("coro", "Ensayo del coro", "s-coro"),
      [
        "clases/suelta.md",
        note({ title: "Visita al museo", date: thursday(0), location: "Sala-20" }),
      ],
      ["habitos/yoga.md", note(weekly("Yoga", thursday(0)))],
    ]),
  );
  store.close();
  server = await startServer(env());
  app = await launch(dir, server.url, PASSWORD);
  const w = await app.firstWindow();
  w.setDefaultTimeout(10_000);
  await w.setViewportSize({ width: 1280, height: 860 });
});

test.afterAll(async () => {
  await app?.close();
  server?.process.kill();
  rmSync(dir, { recursive: true, force: true });
});

const question = (w: Page) => w.getByRole("dialog", { name: /recurrentes?$/ });
const answer = (w: Page, name: string) => question(w).getByRole("button", { name, exact: true });
const undo = (w: Page) => w.locator(".toast").getByRole("button", { name: "Deshacer" });

/** What the server has of a title, by its day: read as another device of the account. */
let token = "";
async function kept(collection: string, title: string): Promise<Record<string, unknown>[]> {
  const url = (server as Server).url;
  if (!token) {
    const r = await fetch(`${url}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "otro-ejemplo" }),
    });
    token = ((await r.json()) as { token: string }).token;
  }
  const r = await fetch(`${url}/api/data/types/t_${collection}/rows`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const { rows } = (await r.json()) as { rows: { id: string; values: Record<string, unknown> }[] };
  return rows
    .map((x): Record<string, unknown> => ({ ...x.values, id: x.id }))
    .filter((v) => v.f_title === title)
    .sort((a, z) => String(a.f_date).localeCompare(String(z.f_date)));
}
const days = async (title: string) => (await kept("clases", title)).map((v) => v.f_date);

const BEFORE = WEEKS.map(thursday);

/** A day as the tables write it, in the zone of no one: it is a civil day. */
const written = (day: string) =>
  new Intl.DateTimeFormat("es-ES", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(Date.parse(`${day}T00:00:00Z`));
const line = (w: Page, title: string, day: string) =>
  w
    .locator(".db-table tbody tr")
    .filter({ hasText: title })
    .filter({ hasText: written(day) });
async function choose(w: Page, title: string, day: string) {
  const row = line(w, title, day);
  await row.getByRole("checkbox", { name: `Seleccionar: ${title}` }).click();
  return row;
}
const open = (w: Page, collection: string) =>
  w.locator(".sidebar").getByRole("button", { name: collection, exact: true }).last().click();
/** The classes of ten weeks from the next one: the table draws only the lines in sight, and there are years of them. */
async function classes(w: Page) {
  await open(w, "Clases");
  await w.locator(".db-tools").getByRole("button", { name: "Buscar" }).click();
  await w.locator(".db-search").fill("Sala-20");
}

test("D-143 · on the computer, one Thursday of a weekly class deleted asks which ones, and «Deshacer» brings back just those", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  await classes(w);
  const third = await choose(w, "Clase de dibujo", thursday(2));
  await w.keyboard.press("Delete");
  await expect(question(w)).toContainText("Eliminar evento recurrente");
  await expect(question(w)).toContainText("Clase de dibujo");
  await expect(answer(w, "Solo este evento")).toBeFocused();
  await w.screenshot({ path: test.info().outputPath("series-delete.png"), animations: "disabled" });
  // Tab goes round its answers and never behind it; Esc leaves all as it was.
  for (let i = 0; i < 5; i++) {
    await w.keyboard.press("Tab");
    await expect(question(w).locator(":focus")).toHaveCount(1);
  }
  await w.keyboard.press("Escape");
  await expect(question(w)).toHaveCount(0);
  await expect(third).toHaveCount(1);
  expect(await days("Clase de dibujo")).toEqual(BEFORE);

  await w.keyboard.press("Delete");
  await answer(w, "Este y los siguientes").click();
  await expect(third).toHaveCount(0);
  await expect(line(w, "Clase de dibujo", thursday(1))).toHaveCount(1);
  await expect(w.locator(".toast")).toContainText("Eliminados este evento y los siguientes");
  const upTo = BEFORE.filter((d) => d < thursday(2));
  await expect.poll(() => days("Clase de dibujo")).toEqual(upTo);
  await undo(w).click();
  await expect(third).toHaveCount(1);
  await expect.poll(() => days("Clase de dibujo")).toEqual(BEFORE);

  // One that does not repeat goes at once.
  await choose(w, "Visita al museo", thursday(0));
  await w.keyboard.press("Delete");
  await expect(line(w, "Visita al museo", thursday(0))).toHaveCount(0);
  await expect(question(w)).toHaveCount(0);
});

test("D-143 · several chosen of two series ask once, and only they go", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  await choose(w, "Clase de dibujo", thursday(5));
  await choose(w, "Ensayo del coro", thursday(6));
  await w.keyboard.press("Delete");
  await expect(question(w)).toContainText("Eliminar eventos recurrentes");
  await w.screenshot({
    path: test.info().outputPath("series-several.png"),
    animations: "disabled",
  });
  await answer(w, "Solo los elegidos").click();
  await expect.poll(() => days("Clase de dibujo")).toEqual(BEFORE.filter((d) => d !== thursday(5)));
  expect(await days("Ensayo del coro")).toEqual(BEFORE.filter((d) => d !== thursday(6)));
  await undo(w).click();
  await expect.poll(() => days("Clase de dibujo")).toEqual(BEFORE);
  await expect.poll(() => days("Ensayo del coro")).toEqual(BEFORE);
});

test("D-143 · an hour changed in one day asks too, and moves that one and the following", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  const at = line(w, "Ensayo del coro", thursday(3));
  const hour = at.getByRole("button", { name: /^Inicio: / });
  const hours = async () => (await kept("clases", "Ensayo del coro")).map((v) => v.f_starttime);
  const write = async (time: string) => {
    await hour.click();
    await at.getByLabel("Inicio", { exact: true }).fill(time);
    await w.keyboard.press("Enter");
  };
  await write("12:00");
  await expect(question(w)).toContainText("Editar evento recurrente");
  // Let go of, the hour is the one it had.
  await answer(w, "Cancelar").click();
  await expect(hour).toHaveText("10:00");
  expect(new Set(await hours())).toEqual(new Set(["10:00"]));

  await write("12:00");
  await answer(w, "Este y los siguientes").click();
  await expect(hour).toHaveText("12:00");
  const moved = BEFORE.map((d) => (d < thursday(3) ? "10:00" : "12:00"));
  await expect.poll(hours).toEqual(moved);
  await expect(w.locator(".toast")).toContainText("Has cambiado «Inicio»");
  await undo(w).click();
  await expect.poll(hours).toEqual(BEFORE.map(() => "10:00"));
  await expect(hour).toHaveText("10:00");
});

test("D-143 · a habit kept in one record: only its next day goes, or all of it", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  await open(w, "Hábitos");
  await choose(w, "Yoga", thursday(0));
  await w.keyboard.press("Delete");
  await answer(w, "Solo este evento").click();
  await expect(line(w, "Yoga", thursday(1))).toHaveCount(1);
  await expect
    .poll(async () => (await kept("habitos", "Yoga")).map((v) => v.f_date))
    .toEqual([thursday(1)]);
  await undo(w).click();
  await expect(line(w, "Yoga", thursday(0))).toHaveCount(1);
});

test("D-143 · a habit kept in one record, opened from the widget of «Hoy»: «Solo este evento» is that day, not its first (task 406)", async () => {
  const a = app as ElectronApplication;
  const w = await a.firstWindow();
  await open(w, "Hábitos");
  const { id } = (await kept("habitos", "Yoga"))[0] as { id: string };
  // What the widget asks the main window for.
  await a.evaluate(
    ({ BrowserWindow }, screen) =>
      BrowserWindow.getAllWindows()[0]?.webContents.send("boni:event", {
        type: "navigate",
        screen,
      }),
    `note:${id}@${thursday(2)}`,
  );
  await expect(w.locator(".row-doc .doc-title")).toHaveValue("Yoga");
  await w.getByRole("button", { name: "Más opciones", exact: true }).click();
  await w.getByRole("menuitem", { name: "Borrar", exact: true }).click();
  await answer(w, "Solo este evento").click();
  await expect
    .poll(async () => (await kept("habitos", "Yoga")).map((v) => [v.f_date, v.f_sin]))
    .toEqual([[thursday(0), [thursday(2)]]]);
});

test("D-143 · without a connection it asks too, and what was answered goes when it is back", async () => {
  const w = await (app as ElectronApplication).firstWindow();
  await classes(w);
  await expect(line(w, "Clase de dibujo", thursday(8))).toHaveCount(1);
  const { port, process: running } = server as Server;
  const gone = new Promise((done) => running.once("exit", done));
  running.kill();
  await gone;
  const row = await choose(w, "Clase de dibujo", thursday(8));
  await w.keyboard.press("Delete");
  await answer(w, "Este y los siguientes").click();
  await expect(row).toHaveCount(0);
  await expect(line(w, "Clase de dibujo", thursday(9))).toHaveCount(0);
  server = await startServer(env(), port);
  await expect
    .poll(() => days("Clase de dibujo"), { timeout: 20_000 })
    .toEqual(BEFORE.filter((d) => d < thursday(8)));
});

/** The app on a phone in `language`, signed in, over the table of classes. */
async function onPhone(name: string, language: "es" | "en", use: (p: Page) => Promise<void>) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 412, height: 860 },
      isMobile: true,
      hasTouch: true,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
    });
    ctx.setDefaultTimeout(10_000);
    const p = await ctx.newPage();
    await p.addInitScript(
      (kept) => localStorage.setItem("boni:settings", kept),
      JSON.stringify({ language }),
    );
    await p.goto(`${(server as Server).url}/boni/`);
    await p
      .locator(".empty-state")
      .getByRole("button", { name: /^(Entrar|Log in)$/ })
      .tap();
    const form = p.locator(".server-form");
    await form.getByLabel(/^(Usuario|User)/).fill("ejemplo");
    await form.getByLabel(/^(Contraseña|Password)$/).fill(PASSWORD);
    await form.getByLabel(/^(Nombre de este equipo|This computer)/).fill(name);
    await form.locator("button[type=submit]").tap();
    // In, its window goes.
    await expect(p.locator(".modal")).toHaveCount(0);
    await p
      .locator(".m-tabs")
      .getByRole("button", { name: /^(Páginas|Pages)/ })
      .tap();
    await p.locator(".m-item-main", { hasText: "Clases" }).tap();
    await use(p);
  } finally {
    await browser.close();
  }
}

test("D-143 · on the phone, a Thursday deleted from its page asks the same, and «Todos» takes the series", async () => {
  await onPhone("movil-ejemplo", "es", async (p) => {
    await p.locator(".m-item-main", { hasText: "Ensayo del coro" }).first().tap();
    await p.locator(".row-doc .doc-title").waitFor();
    await p.getByRole("button", { name: "Más", exact: true }).tap();
    await p.getByRole("menuitem", { name: "Mover a la papelera" }).tap();
    await question(p).waitFor();
    await p.screenshot({
      path: test.info().outputPath("series-phone.png"),
      animations: "disabled",
    });
    await answer(p, "Todos los eventos").tap();
    // What is past stays, as in the calendar.
    await expect.poll(() => days("Ensayo del coro")).toEqual(BEFORE.filter((d) => d < iso(TODAY)));
    await undo(p).tap();
    await expect.poll(() => days("Ensayo del coro")).toEqual(BEFORE);
  });
});

test("D-143 · on the phone and in English, the hour of one Thursday changes that one alone, and Undo puts it back", async () => {
  const hours = async () => (await kept("clases", "Ensayo del coro")).map((v) => v.f_starttime);
  await onPhone("movil-ingles", "en", async (p) => {
    await p.locator(".m-item-main", { hasText: "Ensayo del coro" }).first().tap();
    const hour = p.locator(".m-row-chips .m-chip", { hasText: "Inicio" });
    await hour.tap();
    const field = p.locator(".m-bottom-sheet input.db-input");
    await field.fill("12:00");
    await field.press("Enter");
    const ask = p.getByRole("dialog", { name: "Edit recurring event" });
    await ask.waitFor();
    await p.screenshot({
      path: test.info().outputPath("series-phone-english.png"),
      animations: "disabled",
    });
    await ask.getByRole("button", { name: "Only this event" }).tap();
    await expect(hour).toContainText("12:00");
    await expect.poll(async () => (await hours()).filter((h) => h === "12:00")).toHaveLength(1);
    await p.locator(".toast").getByRole("button", { name: "Undo" }).tap();
    await expect(hour).toContainText("10:00");
    await expect.poll(async () => new Set(await hours())).toEqual(new Set(["10:00"]));
  });
});
