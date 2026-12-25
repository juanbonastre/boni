/**
 * Where he was, beside his events (docs/datos.md §6.5, DT-27 and DT-28): a real server (apps/server) with an invented
 * account whose phone recorded a day, its lane in the week and in the day, naming a place and an event made of a stay.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { seedAccount } from "./server-data.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const HOUR = 3_600_000;
/** Yesterday, by the UTC clock the page also shows: the server takes nothing from a closed month. */
const DAY = Math.floor(Date.now() / (24 * HOUR) - 1) * 24 * HOUR;
const ISO = new Date(DAY).toISOString().slice(0, 10);
const URL = `/?now=${ISO}T20:00&tz=UTC`;
const HOME = { lat: 40.4, lon: -3.7 };
const GYM = { lat: 40.42, lon: -3.69 };
const points = (at: { lat: number; lon: number }, from: number, to: number) => {
  const out: { at: number; n: number; values: Record<string, number> }[] = [];
  for (let t = from; t < to; t += 5 / 60)
    out.push({ at: Math.round(DAY + t * HOUR), n: 0, values: { ...at, accuracy: 15 } });
  return out;
};

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
let token = "";

const api = async (method: string, path: string, body: unknown) => {
  const r = await fetch(`${url}${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  expect(r.status, await r.clone().text()).toBe(200);
  return r.json();
};

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-where-"));
  seedAccount(
    dir,
    "elena",
    PASSWORD,
    [
      {
        key: "planes",
        name: "Planes",
        folder: "agenda/planes/",
        calendar: calendarDef("planes", "Planes", "agenda/planes"),
      },
    ],
    {
      "agenda/planes/clase.md": `---\ntitle: "Clase del servidor"\ndate: "${ISO}"\nstartTime: "10:00"\nendTime: "12:00"\ntimezone: "UTC"\n---\n`,
    },
  );
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
  url = `http://127.0.0.1:${port}`;
  proc = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", "apps/server/src/main.ts"],
    {
      env: {
        ...process.env,
        BONI_DB: join(dir, "db.sqlite"),
        BONI_PORT: String(port),
        BONI_WRITE: "1",
        BONI_TZ: "UTC",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    proc?.stdout?.on("data", (d) => String(d).includes("boni-calendar-server on") && resolve());
    proc?.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  token = (await api("POST", "/api/login", { user: "elena", password: PASSWORD, device: "movil" }))
    .token;
  await api("POST", "/api/observations", { series: "location" });
  const rows = [...points(HOME, 7, 17), ...points(GYM, 17.25, 18.5), ...points(HOME, 18.75, 19.75)];
  await api("POST", "/api/observations/location/rows", { rows });
});
/** Each test names what it needs: none of them starts from another's. */
const named = (at: { lat: number; lon: number }, name?: string) =>
  api("PUT", "/api/observations/location/place", { ...at, ...(name ? { name } : {}) });
test.beforeEach(async () => {
  for (const at of [HOME, GYM]) await named(at);
});
test.afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page) {
  await page.goto(URL);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("elena");
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
}
const today = (page: Page) => page.locator(".col.is-today");
const bar = (page: Page, name: RegExp) => today(page).getByRole("button", { name });

test("DT-27 · where he was is beside the day's events: named from the calendar, opened with the keyboard, hidden on this device", async ({
  page,
}) => {
  await connect(page);
  const bars = today(page).locator(".where-bar");
  await expect(bars).toHaveCount(5); // home, there, the gym, back, home
  // It covers no event, and it is under none.
  const lane = await today(page).locator(".where-lane").boundingBox();
  const ev = await page.locator(".ev", { hasText: "Clase del servidor" }).boundingBox();
  if (!lane || !ev) throw new Error("not shown");
  expect(ev.x).toBeGreaterThanOrEqual(lane.x + lane.width);
  await page.screenshot({ path: "e2e/screenshots/where-week.png" });

  await bars.first().focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(bars.nth(2)).toBeFocused();
  await page.keyboard.press("Enter");
  const box = page.getByRole("dialog", { name: "Estancia" });
  await expect(box).toContainText("Sin nombre (40.4200, -3.6900)");
  await box.getByLabel("Nombre del sitio").fill("Gimnasio inventado");
  await page.screenshot({ path: "e2e/screenshots/where-detail.png" });
  await box.getByRole("button", { name: "Guardar" }).click();
  await expect(box).toHaveCount(0);
  await expect(bar(page, /^Gimnasio inventado, de 17:1\d a 18:[23]\d$/)).toBeVisible();

  // A click on a bar neither draws an event nor opens one.
  const events = await page.locator(".ev").count();
  await bar(page, /^Gimnasio inventado/).click();
  const dialog = page.getByRole("dialog", { name: "Gimnasio inventado" });
  await expect(dialog).toBeVisible();
  // Tab goes round inside it, and the calendar's own keys do nothing behind it.
  await expect(dialog.getByLabel("Título")).toHaveAttribute("maxlength", "500");
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByRole("button", { name: "Crear evento" }).focus();
  const columns = await page.locator(".col").count();
  await page.keyboard.press("d");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".col")).toHaveCount(columns);
  await expect(page.locator(".ev")).toHaveCount(events);

  const row = page.getByRole("button", { name: "Dónde has estado", exact: true });
  await row.click();
  await expect(page.locator(".where-bar")).toHaveCount(0);
  await page.reload();
  await expect(row).toHaveAttribute("aria-pressed", "false");
  // Nothing recorded any more (he deleted it all): hidden or not, its row goes.
  await page.route("**/api/observations/segments?*", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: '{"series":[]}' }),
  );
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(row).toHaveCount(0);
  await page.unroute("**/api/observations/segments?*");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await row.click();
  await expect(bars).toHaveCount(5);
});

test("DT-27 · the day alone has the names, also on a phone; DT-28 · a stay becomes an event of his", async ({
  page,
}) => {
  await named(GYM, "Gimnasio inventado");
  await connect(page);
  await expect(today(page).locator(".where-bar")).toHaveCount(5);
  await page.keyboard.press("1");
  await page.keyboard.press("t");
  await expect(page.locator(".day-head.is-today, .is-today").first()).toBeInViewport();
  await expect(bar(page, /^Gimnasio/).locator(".where-name")).toHaveText("Gimnasio inventado");
  await page.screenshot({ path: "e2e/screenshots/where-day.png" });
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(bar(page, /^Gimnasio/).locator(".where-name")).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/where-phone.png" });

  // With the keyboard, the hour of the one that has the focus comes into view.
  await today(page).locator(".where-bar").first().focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(bar(page, /^Gimnasio/)).toBeInViewport();
  await bar(page, /^Gimnasio/).click();
  const box = page.getByRole("dialog", { name: "Gimnasio inventado" });
  await expect(box.getByLabel("Título")).toHaveValue("Gimnasio inventado");
  await box.getByLabel("Título").fill("Entreno inventado");
  await page.screenshot({ path: "e2e/screenshots/where-detail-phone.png" });
  await box.getByRole("button", { name: "Crear evento" }).click();
  await expect(page.locator(".toast")).toContainText("Evento creado");
  await expect(page.locator(".ev", { hasText: "Entreno inventado" })).toHaveCount(1);
  await expect(today(page).locator(".where-bar")).toHaveCount(5);
});

test("what the server refuses, or no network, is said and what was typed stays; another device's name comes by itself", async ({
  page,
}) => {
  await connect(page);
  const bars = today(page).locator(".where-bar");
  await expect(bars).toHaveCount(5);
  await bars.first().click();
  const box = page.getByRole("dialog", { name: "Estancia" });
  const name = box.getByLabel("Nombre del sitio");
  await name.fill("Casa inventada");
  const toast = page.locator(".toast");
  for (const fail of ["refused", "offline"] as const) {
    await page.route("**/api/observations/*/place", (r) =>
      fail === "refused" ? r.fulfill({ status: 500, body: "{}" }) : r.abort("internetdisconnected"),
    );
    await box.getByRole("button", { name: "Guardar" }).click();
    await expect(toast).toContainText("No se ha podido. Inténtalo de nuevo.");
    await expect(name).toHaveValue("Casa inventada");
    await expect(box.getByRole("button", { name: "Guardar" })).toBeEnabled();
    await page.unroute("**/api/observations/*/place");
  }
  // The stretch deleted meanwhile, in Privacidad.
  await page.route("**/api/observations/*/promote", (r) => r.fulfill({ status: 404, body: "{}" }));
  await box.getByLabel("Título").fill("Mañana inventada");
  await box.getByRole("button", { name: "Crear evento" }).click();
  await expect(toast).toContainText("Ese tramo ya no está");
  await page.unroute("**/api/observations/*/promote");

  // Esc keeps nothing of it, and the focus goes back to its bar.
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(bars.first()).toBeFocused();
  await expect(bars.first()).toHaveAttribute("title", /^Estancia/);

  // Named meanwhile from another device: seen when this window comes back to the front.
  await named(HOME, "Casa de otro sitio");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(bars.first()).toHaveAttribute("title", /^Casa de otro sitio/);
  // As long as the server takes, and no longer.
  const long = await fetch(`${url}/api/observations/location/place`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...HOME, name: "x".repeat(121) }),
  });
  expect(long.status).toBe(400);
  await bars.first().click();
  await expect(page.getByRole("dialog").getByLabel("Nombre del sitio")).toHaveAttribute(
    "maxlength",
    "120",
  );
  // A reload with something typed: nothing half done, the name is the one there was.
  await page.getByRole("dialog").getByLabel("Nombre del sitio").fill("A medias");
  await page.reload();
  await expect(bars.first()).toHaveAttribute("title", /^Casa de otro sitio/);
});

test("in English and on a phone the dialog fits; an event made of a stay is deleted and brought back as any other", async ({
  page,
}) => {
  await connect(page);
  // biome-ignore lint/suspicious/noExplicitAny: the page's own store, set as Settings does
  await page.evaluate(() => (window as any).__app.getState().setSettings({ locale: "en" }));
  await page.keyboard.press("1");
  await page.keyboard.press("t");
  await page.setViewportSize({ width: 360, height: 740 });
  await today(page).locator(".where-bar").first().click();
  const box = page.getByRole("dialog");
  await expect(box.getByLabel("Name of the place")).toBeVisible();
  await expect(box.getByRole("button", { name: "Create event" })).toBeVisible();
  const wide = await box.evaluate((el) =>
    [el, ...el.querySelectorAll("*")]
      .filter((x) => x.scrollWidth > x.clientWidth + 1)
      .map((x) => x.className),
  );
  expect(wide).toEqual([]);
  await box.getByLabel("Title").fill("Invented morning");
  await box.getByRole("button", { name: "Create event" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  const made = page.locator(".ev", { hasText: "Invented morning" });
  await expect(made).toHaveCount(1);
  await made.click();
  await page.keyboard.press("Delete");
  await expect(made).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(made).toHaveCount(1);
});
