import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { openData, signIn } from "./calendar-page.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

/**
 * Undo in a calendar that keeps a series as one record, with a real server, which keeps the days taken out of it in their
 * order (task 396). All invented.
 */
const PASSWORD = "una contraseña larga de ejemplo";
const NOTE = "agenda/yoga/yoga.md";

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
let ids: Map<string, string>;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-series-"));
  const def = calendarDef("yoga", "Yoga", "agenda/yoga");
  const { series: _, ...mapping } = def.mapping;
  const calendar = {
    ...def,
    columns: [
      ...def.columns,
      { id: "rule", name: "rule", type: "text" },
      { id: "out", name: "out", type: "dates" },
    ],
    mapping: { ...mapping, recurrence: "rule", exdates: "out" },
  };
  ids = seedAccount(
    dir,
    "elena",
    PASSWORD,
    [{ key: "yoga", name: "Yoga", folder: "agenda/yoga/", calendar }],
    {
      [NOTE]:
        '---\ntitle: "Yoga"\ndate: "2025-09-15"\nstartTime: "11:00"\nendTime: "12:00"\nrule: "FREQ=DAILY;UNTIL=2025-09-19"\n---\n',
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
        BONI_TZ: "Europe/Madrid",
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

const days = (page: Page) => page.locator(".ev:visible", { hasText: "Yoga" });
/** Yoga of that day of September, whose name for a screen reader says its day and hours. */
const on = (page: Page, day: number) =>
  page.locator(`.ev:visible[aria-label*=", ${day} de septiembre"]`);

test("two days of a series changed one by one, the later first: Undo brings the last back to its day (task 396)", async ({
  page,
}) => {
  await page.goto("/?now=2025-09-17T14:29");
  await signIn(page, url, "elena", PASSWORD);
  await openData(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await expect(days(page)).toHaveCount(5);
  const out = async () =>
    (await mcpOf(dir, () => url, "elena").read(ids.get(NOTE) as string)).properties?.out;

  for (const day of [18, 16]) {
    await on(page, day).click();
    await page.locator(".popover .time-input").first().fill("16:00");
    await page.locator(".popover .time-input").first().press("Enter");
    await page.getByRole("button", { name: "Solo este evento" }).click();
    await expect(on(page, day)).toContainText("16:00–17:00");
    await page.keyboard.press("Escape");
    await expect.poll(async () => String(await out())).toContain(`2025-09-${day}`);
  }
  // The server keeps them in their order, and the page has read it.
  await expect.poll(async () => String(await out())).toBe("2025-09-16,2025-09-18");
  await page.keyboard.press("Control+z");
  await expect(on(page, 16)).toContainText("11:00–12:00");
  await expect(on(page, 18)).toContainText("16:00–17:00");
  await expect(days(page)).toHaveCount(5);
  await expect.poll(async () => String(await out())).toBe("2025-09-18");
  await page.keyboard.press("Control+Shift+z");
  await expect(on(page, 16)).toContainText("16:00–17:00");
  await expect(days(page)).toHaveCount(5);
});
