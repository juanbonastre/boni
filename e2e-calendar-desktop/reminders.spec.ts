import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

/**
 * Reminders of Boni Calendar's desktop app across closing it (task 278, D-97): what came due with the app closed shows
 * when it opens, once, and what it showed is never shown again. The rules alone are `reminders.test.cjs`'s; this is
 * the real app, with a stand-in for the system's notifications.
 */
const SHELL = join(import.meta.dirname, "..", "apps", "calendar-desktop");
let dir = "";
let app: ElectronApplication | null = null;

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-calendar-reminders-"));
});
test.afterEach(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});

type Sent = { id: string; at: number; until: number; eventId: string; title: string; body: string };

/** Opens the app: what hands it a list of reminders, and the titles it put on the screen since. */
async function open(query = "") {
  await app?.close();
  const run = await electron.launch({
    executablePath: createRequire(join(SHELL, "package.json"))("electron") as string,
    args: [SHELL, `--user-data-dir=${join(dir, "electron")}`],
    env: { ...process.env, XDG_CONFIG_HOME: join(dir, "config"), BONI_START_QUERY: query },
  });
  app = run;
  const page = await run.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await run.evaluate(({ Notification }) => {
    const g = globalThis as unknown as { said: string[]; gone: string[] };
    g.said = [];
    g.gone = [];
    Notification.prototype.close = function () {
      g.gone.push(this.title);
    };
    Notification.isSupported = () => true;
    Notification.prototype.show = function () {
      g.said.push(this.title);
    };
  });
  return {
    // As the page hands over its own, which is empty: nobody is signed in.
    schedule: (list: Sent[]) =>
      page.evaluate((l) => {
        const w = window as unknown as { boniNotify: { schedule(list: unknown): void } };
        w.boniNotify.schedule(l);
      }, list),
    signedOut: () =>
      page.evaluate(() =>
        (window as unknown as { boniNotify: { clear(): void } }).boniNotify.clear(),
      ),
    gone: () => run.evaluate(() => (globalThis as unknown as { gone: string[] }).gone),
    said: () => run.evaluate(() => (globalThis as unknown as { said: string[] }).said),
  };
}

test("A-64 · the app as it is published opens on the way in, also where the address asks for the invented calendar", async () => {
  await open("sample");
  const page = await (app as ElectronApplication).firstWindow();
  await expect(page.locator(".sign-in .server-form")).toBeVisible();
  expect(new URL(page.url()).search).toBe("?sample");
  await expect(page.locator(".ev, .cal-row, .topbar")).toHaveCount(0);
});

test("a reminder due while the app was closed shows on opening it, once", async () => {
  const now = Date.now();
  const notice = (title: string, at: number): Sent => ({
    id: `${title}@${at}`,
    at,
    until: now + 3_600_000,
    eventId: title,
    title,
    body: "",
  });
  const list = [notice("Primera", now + 1_000), notice("Segunda", now + 6_000)];
  const first = await open();
  // Handed over each time: the page's own list, empty, may come after.
  const saidBy = (run: typeof first) => async () => {
    await run.schedule(list);
    return run.said();
  };
  await expect.poll(saidBy(first)).toContain("Primera");
  const early = await first.said();
  // Closed until the second one is due.
  await app?.close();
  await new Promise((r) => setTimeout(r, Math.max(0, now + 6_500 - Date.now())));
  const second = await open();
  await expect
    .poll(async () => [...early, ...(await saidBy(second)())])
    .toEqual(["Primera", "Segunda"]);
  expect([...early, ...(await saidBy(second)())]).toEqual(["Primera", "Segunda"]);
});

test("A-61 · the account signed out: the reminder on the screen goes, and the one to come never shows (task 319)", async () => {
  const run = await open();
  const now = Date.now();
  const notice = (title: string, at: number): Sent => ({
    id: `${title}@${at}`,
    at,
    until: now + 3_600_000,
    eventId: title,
    title,
    body: "",
  });
  const later = notice("Más tarde", now + 8_000);
  await expect
    .poll(async () => {
      await run.schedule([notice("Ahora", now), later]);
      return run.said();
    })
    .toEqual(["Ahora"]);
  await run.signedOut();
  await expect.poll(run.gone).toEqual(["Ahora"]);
  await new Promise((r) => setTimeout(r, Math.max(0, later.at + 1_000 - Date.now())));
  expect(await run.said()).toEqual(["Ahora"]);
});
