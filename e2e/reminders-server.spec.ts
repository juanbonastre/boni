import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { openData, PHONE, signIn } from "./calendar-page.ts";
import { seedAccount } from "./server-data.ts";

/**
 * The reminders for all the calendars are the account's (task 380, D-134): each device has them, what is chosen with no
 * connection arrives later, and the notices the server words for a phone with the app closed go by them. Over a real
 * server, with invented data and an account a test.
 */
const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
const ACCOUNTS = ["elena", "bruno", "carla"] as const;
/** Twenty, as an account of years has. */
const KEYS = [
  "docencia",
  "planes",
  "deporte",
  ...Array.from({ length: 17 }, (_, i) => `curso${i + 1}`),
];
/** What each calendar reminds of: `rest`, but for the ones in `own`. */
const each = (rest: number[], own: Record<string, number[]> = {}) => ({
  ...Object.fromEntries(KEYS.map((k) => [k, rest])),
  ...own,
});

let dir: string;
let proc: ChildProcess | null = null;
let url: string;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-reminders-"));
  const named = (k: string) => k[0]?.toUpperCase() + k.slice(1);
  const types = KEYS.map((key) => ({
    key,
    name: named(key),
    folder: `agenda/${key}/`,
    calendar: {
      ...calendarDef(key, named(key), `agenda/${key}`),
      ...(key === "docencia" ? { reminders: { timed: "1h", allDay: "none" } } : {}),
    },
  }));
  for (const who of ACCOUNTS) seedAccount(dir, who, PASSWORD, types, {});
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
});

test.afterAll(() => {
  proc?.kill();
  proc = null;
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page, who: string) {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await signIn(page, url, who, PASSWORD);
  await openData(page);
  await expect(page.locator(".modal")).toContainText("En directo");
}
async function device(browser: Browser, who: string, options = {}) {
  const page = await (await browser.newContext(options)).newPage();
  await connect(page, who);
  return page;
}
const all = (page: Page) =>
  page.locator(".reminder-all .setting", { hasText: "Eventos con hora" }).locator(".choice-btn");
async function choose(page: Page, option: string) {
  await all(page).click();
  await page.getByRole("menuitemcheckbox", { name: option, exact: true }).click();
  await page.keyboard.press("Escape");
}
const different = (page: Page) =>
  page.locator(".reminder-cal .reminder-cal-name > span:not(.swatch)");
/** What the server has: the reminders of each calendar, as an app from before these is given them. */
async function kept(who: string) {
  const call = async (path: string, init: RequestInit = {}) =>
    (await fetch(`${url}${path}`, init)).json();
  const { token } = await call("/api/login", {
    method: "POST",
    body: JSON.stringify({ user: who, password: PASSWORD, device: "Otro" }),
  });
  const snap = await call("/api/snapshot", { headers: { authorization: `Bearer ${token}` } });
  return Object.fromEntries(
    snap.views.map((v: { id: string; reminders?: { timed: { minutes: number }[] } }) => [
      v.id,
      (v.reminders?.timed ?? []).map((r) => r.minutes),
    ]),
  );
}

test("D-134 · chosen on one device they are on all, and a calendar with its own keeps them", async ({
  browser,
}) => {
  const laptop = await device(browser, "elena");
  // As it was before there was one for all: only what a calendar already said.
  await expect(different(laptop)).toHaveText(["Docencia"]);
  expect(await kept("elena")).toEqual(each([], { docencia: [60] }));
  const phone = await device(browser, "elena", PHONE);
  await phone.getByRole("tab", { name: "Avisos" }).tap();
  await choose(laptop, "10 min antes");
  await expect(all(phone)).toHaveText("10 min antes");
  await expect(different(phone)).toHaveText(["Docencia"]);
  await expect.poll(() => kept("elena")).toEqual(each([10], { docencia: [60] }));
  // One more, on the phone: the last of the list, whole on the screen.
  await phone.getByRole("button", { name: "Otro calendario" }).tap();
  await phone.locator(".reminder-add").getByRole("menuitem", { name: "Curso17" }).tap();
  const timed = phone
    .locator(".reminder-cal", { hasText: "Curso17" })
    .locator(".setting", { hasText: "Eventos con hora" })
    .locator(".choice-btn");
  await timed.tap();
  await phone.getByRole("menuitemradio", { name: "Sin avisos" }).tap();
  await expect(different(laptop)).toHaveText(["Docencia", "Curso17"]);
  await expect.poll(() => kept("elena")).toEqual(each([10], { docencia: [60], curso17: [] }));
  // Back to the rest on the phone: the laptop has it so, and lists none.
  await phone.getByTitle("Docencia: como todos").tap();
  await expect(different(laptop)).toHaveText(["Curso17"]);
  await expect.poll(() => kept("elena")).toMatchObject({ docencia: [10] });
});

test("D-134 · chosen with no connection they wait, survive a reload, and go when there is one", async ({
  browser,
}) => {
  const page = await device(browser, "bruno");
  await page.route(`${url}/api/**`, (r) => r.abort());
  const tried = page.waitForRequest(`${url}/api/account/prefs`);
  await choose(page, "30 min antes");
  await tried;
  await page.reload();
  await page.locator(".cal-row").first().waitFor();
  await page.keyboard.press("Control+,");
  await expect(all(page)).toHaveText("30 min antes");
  expect(await kept("bruno")).toMatchObject({ planes: [] });
  await page.unroute(`${url}/api/**`);
  await expect.poll(() => kept("bruno"), { timeout: 20_000 }).toMatchObject({ planes: [30] });
});

test("D-134 · a calendar's own that the server refuses is said, and the rest go on as they were", async ({
  browser,
}) => {
  const page = await device(browser, "carla");
  await page.route(`${url}/api/collections/reminders`, (r) =>
    r.fulfill({ status: 409, body: JSON.stringify({ error: "conflict" }) }),
  );
  await page.getByTitle("Docencia: como todos").click();
  await expect(page.locator(".toast")).toBeVisible();
  // One for all that is refused stays here and goes later, as every preference.
  await page.route(`${url}/api/account/prefs`, (r) => r.fulfill({ status: 503, body: "{}" }));
  const tried = page.waitForResponse(`${url}/api/account/prefs`);
  await choose(page, "5 min antes");
  await tried;
  await expect(all(page)).toHaveText("5 min antes");
  expect(await kept("carla")).toEqual(each([], { docencia: [60] }));
});
