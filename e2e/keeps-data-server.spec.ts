/**
 * What a server account used to lose without a word (task 216): the first reminder of an event's own together with
 * what waited to be sent, what was being typed in an event deleted on another device, and the external calendars the
 * server refuses. A real server (apps/server) with an invented account.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
const note = (title: string, date: string, start: string, end: string) =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${start}"\nendTime: "${end}"\ntimezone: "Europe/Madrid"\narea: "[[docencia]]"\n---\n`;
test.describe.configure({ mode: "serial" });

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
let ids: Map<string, string>;
let mcp: ReturnType<typeof mcpOf>;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-keeps-"));
  ids = seedAccount(
    dir,
    "elena",
    PASSWORD,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
    ],
    {
      "agenda/docencia/clase.md": note("Clase del servidor", "2025-09-17", "09:00", "10:00"),
      "agenda/docencia/taller.md": note("Taller del servidor", "2025-09-18", "11:00", "13:00"),
      "agenda/docencia/charla.md": note("Charla del servidor", "2025-09-17", "11:00", "13:00"),
      "agenda/docencia/examen.md": note("Examen del servidor", "2025-09-17", "15:00", "17:00"),
      "agenda/docencia/visita.md": note("Visita del servidor", "2025-09-19", "11:00", "13:00"),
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
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    proc?.stdout?.on("data", (d) => String(d).includes("boni-calendar-server on") && resolve());
    proc?.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  mcp = mcpOf(dir, () => url, "elena");
});

test.afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page, user = "elena") {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  // On a phone Settings goes by tabs.
  const data = page.getByRole("tab", { name: "Datos" });
  if (await data.isVisible()) await data.tap();
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill(user);
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
}
const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title });
const title = (page: Page) => page.locator(".detail .title-input");
const toast = (page: Page) => page.locator(".toast");
const row = (page: Page, name: string) => page.locator(".detail .prop-row", { hasText: name });
/** Another device of the same account, with the event's detail closed. */
async function otherDevice(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  // Another name than this one's, as two devices have: the server tells them apart by it.
  await page.route("**/api/login", (r) =>
    r.continue({ postData: { ...r.request().postDataJSON(), device: "Otro equipo" } }),
  );
  await connect(page);
  await page.keyboard.press("Escape");
  return page;
}
async function remove(page: Page, name: string) {
  await ev(page, name).click();
  await page.keyboard.press("Delete");
  await expect(ev(page, name)).toHaveCount(0);
}

test("the first reminder of an event's own is saved at once, with what was changed just before", async ({
  page,
}) => {
  await connect(page);
  await page.keyboard.press("Escape");
  await expect(page.locator(".topbar")).not.toContainText("Ejemplo");
  await ev(page, "Clase del servidor").click();
  const notices: string[] = [];
  await page.exposeFunction("said", (text: string) => notices.push(text));
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    const w = window as any;
    w.__app.subscribe((s: { toast: { text: string } | null }) => s.toast && w.said(s.toast.text));
  });
  await title(page).fill("Clase con aviso");
  await row(page, "Avisos").locator(".choice-btn").click();
  await page.locator(".choice-menu").getByText("15 min antes").click();
  await page.keyboard.press("Escape");
  await expect(row(page, "Avisos")).toContainText("15 min antes");
  const id = ids.get("agenda/docencia/clase.md") as string;
  await expect.poll(async () => (await mcp.read(id))?.title).toBe("Clase con aviso");
  await expect.poll(async () => JSON.stringify((await mcp.read(id))?.properties)).toContain("15m");
  await page.reload();
  await ev(page, "Clase con aviso").click();
  await expect(row(page, "Avisos")).toContainText("15 min antes");
  expect(notices).toEqual([]);
});

test("the name typed with other capitals is the same account, called as the server calls it", async ({
  page,
}) => {
  await connect(page, "ELENA");
  // What waits to be sent is kept under the account's name: another spelling would be another account's.
  const user = () =>
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    page.evaluate(() => (window as any).__app.getState().settings.server?.user);
  await expect.poll(user).toBe("elena");
});

test("deleted on another device while its title is typed: it says so, and «Conservar» brings it back with it", async ({
  page,
  browser,
}) => {
  await connect(page);
  await page.keyboard.press("Escape");
  const other = await otherDevice(browser);

  await ev(page, "Taller del servidor").click();
  await title(page).fill("Taller a medias");
  await remove(other, "Taller del servidor");
  await expect(toast(page)).toContainText("«Taller a medias» se borró en otro sitio");
  await expect(page.locator(".detail")).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Conservar" }).click();
  await expect(title(page)).toHaveValue("Taller a medias");
  await expect(toast(page)).toHaveCount(0);
  await expect(ev(other, "Taller a medias")).toHaveCount(1);
  await expect(ev(other, "Taller a medias")).toContainText("11:00–13:00");
  await page.reload();
  await expect(ev(page, "Taller a medias")).toHaveCount(1);

  // Left to go: nothing is made again. The notice waits for an answer, and Esc is none.
  await ev(page, "Visita del servidor").click();
  await title(page).fill("Visita a medias");
  await remove(other, "Visita del servidor");
  await expect(toast(page)).toContainText("«Visita a medias»");
  await page.keyboard.press("Escape");
  await toast(page).getByTitle("Cerrar").click();
  await expect(toast(page)).toHaveCount(0);
  await expect(ev(page, "Visita")).toHaveCount(0);
  await expect(ev(other, "Visita")).toHaveCount(0);

  // Deleted here, there is nothing to say about it but its «Deshacer».
  await remove(page, "Taller a medias");
  await expect(toast(page)).toContainText("Evento eliminado");
  await expect(ev(other, "Taller a medias")).toHaveCount(0);
  await expect(toast(page)).not.toContainText("otro sitio");
  await other.context().close();
});

test("deleted on another device before a title saved here arrives: the server refuses it, and it is offered with that title", async ({
  page,
  browser,
}) => {
  await connect(page);
  await page.keyboard.press("Escape");
  const other = await otherDevice(browser);
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/apply", async (r) => {
    await held;
    await r.continue();
  });
  const asked = page.waitForRequest("**/api/apply");
  await ev(page, "Examen del servidor").click();
  await title(page).fill("Examen guardado");
  await page.keyboard.press("Enter");
  await asked;
  const heard = (text: string) =>
    page.waitForFunction(
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (t) => (window as any).heard?.includes(t),
      text,
    );
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    const w = window as any;
    w.heard = [];
    w.__app.subscribe((s: { loaded: { notes: number } }) => w.heard.push(`${s.loaded.notes}`));
  });
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  const notes = await page.evaluate(() => (window as any).__app.getState().loaded.notes as number);
  await remove(other, "Examen del servidor");
  await heard(`${notes - 1}`);
  answer();
  await expect(toast(page)).toContainText("«Examen guardado» se borró en otro sitio", {
    timeout: 12_000,
  });
  await toast(page).getByRole("button", { name: "Conservar" }).click();
  await expect(ev(other, "Examen guardado")).toHaveCount(1);
  await other.context().close();
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("what the server does not take back is offered again, and Ctrl+Z undoes keeping it", async ({
    page,
    browser,
  }) => {
    await connect(page);
    const other = await otherDevice(browser);
    // The language is the account's: put back at the end.
    const speak = (locale: string) =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      page.evaluate((l) => (window as any).__app.getState().setSettings({ locale: l }), locale);
    await speak("en");
    await page.keyboard.press("Escape");
    await ev(page, "Charla del servidor").tap();
    await title(page).fill("Charla a medias");
    await remove(other, "Charla del servidor");
    await expect(toast(page)).toContainText("“Charla a medias” was deleted elsewhere");
    const box = await toast(page).boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
    await page.route("**/api/apply", (r) => r.fulfill({ status: 400, body: "{}" }));
    await toast(page).getByRole("button", { name: "Keep" }).tap();
    await expect(toast(page)).toContainText("was deleted elsewhere", { timeout: 12_000 });
    await expect(ev(page, "Charla")).toHaveCount(0);
    await page.unroute("**/api/apply");
    await toast(page).getByRole("button", { name: "Keep" }).tap();
    await expect(ev(other, "Charla a medias")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    await expect(ev(page, "Charla")).toHaveCount(0);
    await expect(ev(other, "Charla")).toHaveCount(0);
    const saved = page.waitForResponse((r) => r.url().includes("/api/account/prefs"));
    await speak("es");
    await saved;
    await other.context().close();
  });
});

test("an event made, copied and one of them deleted: undone and redone step by step, one is left also after a reload", async ({
  page,
}) => {
  await connect(page);
  await page.keyboard.press("Escape");
  const here = ev(page, "Reunión inventada");
  const inBoni = async () => {
    const r = await mcp.call("query", { collection: "Docencia" });
    return r.text.split("Reunión inventada").length - 1;
  };
  const one = await (async () => {
    await page.keyboard.press("n");
    await page.locator(".palette-input").fill("Reunión inventada 19/9 16:00-17:00");
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveValue("Reunión inventada");
    await expect.poll(inBoni).toBeGreaterThan(0);
    return inBoni();
  })();
  const act = async (name: string) => {
    await page.locator(".detail").getByTitle("Más acciones").click();
    await page.locator(".detail").getByRole("menuitem", { name }).click();
  };
  await act("Duplicar");
  await expect.poll(inBoni).toBe(2 * one);
  await act("Eliminar evento");
  await expect.poll(inBoni).toBe(one);
  for (const [key, left] of [
    ["z", 2],
    ["z", 1],
    ["z", 0],
    ["y", 1],
    ["y", 2],
    ["y", 1],
  ] as const) {
    await page.keyboard.press(`Control+${key}`);
    // At a person's pace: the server has heard of each before the next.
    await expect.poll(inBoni).toBe(left * one);
    await expect(here).toHaveCount(left);
  }
  await page.reload();
  await expect(ev(page, "Clase")).toHaveCount(1);
  await expect(here).toHaveCount(1);
  await remove(page, "Reunión inventada");
});

test("more external calendars than the account takes: the app says that they stay on this device", async ({
  page,
}) => {
  await page.route("https://example.com/**", (r) => r.fulfill({ body: "" }));
  await page.addInitScript(() => {
    const externals = Array.from({ length: 51 }, (_, i) => ({
      id: `ext-${i}`,
      name: `Calendario ${i}`,
      url: `https://example.com/${i}.ics`,
      color: "#3b82f6",
    }));
    localStorage.setItem("boni-calendar:settings", JSON.stringify({ externals }));
  });
  await connect(page);
  await expect(toast(page)).toContainText("Tu cuenta no ha guardado los calendarios externos");
});
