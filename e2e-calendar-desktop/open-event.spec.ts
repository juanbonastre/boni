import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { seedAccount } from "../e2e/server-data.ts";

/**
 * An event of an external calendar that Boni opens in Boni Calendar's desktop app (task 386): started with
 * `--event=<id>`, or told so while it runs, the app shows that event once its calendar has come. The real app over a real
 * server, with an invented calendar that this file serves.
 */
const ROOT = join(import.meta.dirname, "..");
const SHELL = join(ROOT, "apps", "calendar-desktop");
const PASSWORD = "una contraseña larga de ejemplo";
const PORT = 20000 + Math.floor(Math.random() * 1000);
const SERVER = `http://127.0.0.1:${PORT}`;
const electronBin = createRequire(join(SHELL, "package.json"))("electron") as string;
const event = (uid: string, title: string, day: string) => [
  "BEGIN:VEVENT",
  `UID:${uid}@example.com`,
  `DTSTART;TZID=Europe/Madrid:${day}T200000`,
  `DTEND;TZID=Europe/Madrid:${day}T220000`,
  `SUMMARY:${title}`,
  "END:VEVENT",
];
const FEED = [
  ...["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ejemplo//ES"],
  ...event("concierto", "Concierto de ejemplo", "20270305"),
  ...event("taller", "Taller de ejemplo", "20270611"),
  "END:VCALENDAR",
].join("\r\n");

let dir = "";
let feed: Server;
let server: ChildProcess;
let app: ElectronApplication | null = null;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-calendar-event-"));
  seedAccount(dir, "ejemplo", PASSWORD, [], {});
  feed = createServer((_q, a) => void a.end(FEED));
  await new Promise<void>((ok) => feed.listen(0, "127.0.0.1", ok));
  server = spawn("node", ["apps/server/src/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      BONI_DB: join(dir, "db.sqlite"),
      BONI_PORT: String(PORT),
      BONI_WRITE: "1",
      BONI_FEEDS_ALLOW_PRIVATE: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((ok) => {
    server.stdout?.on("data", (b: Buffer) => b.toString().includes(`127.0.0.1:${PORT}`) && ok());
  });
});
test.afterAll(async () => {
  await app?.close();
  server?.kill();
  feed?.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

const profile = () => ({
  args: [SHELL, `--user-data-dir=${join(dir, "electron")}`],
  env: { ...process.env, XDG_CONFIG_HOME: join(dir, "config") },
});
async function launch(...more: string[]): Promise<Page> {
  await app?.close();
  const { args, env } = profile();
  app = await electron.launch({ executablePath: electronBin, args: [...args, ...more], env });
  const own = () => app?.windows().find((w) => w.url().startsWith("file:"));
  await expect.poll(() => !!own(), { timeout: 30_000 }).toBe(true);
  return own() as Page;
}

test("386 · Boni Calendar started with `--event=` shows that event, and so does the one running when it is asked again", async () => {
  const id = (uid: string) => `--event=ext:ext-ocio:${uid}@example.com`;
  let page = await launch();
  const form = page.locator(".server-form");
  await form.locator("input").nth(0).fill(SERVER);
  await form.locator("input").nth(1).fill("ejemplo");
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.locator("input").nth(2).press("Enter");
  await expect(page.locator(".topbar")).toBeVisible({ timeout: 20_000 });
  const token = await login();
  const { port } = feed.address() as AddressInfo;
  const added = await fetch(`${SERVER}/api/account/externals`, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      externals: [
        {
          id: "ext-ocio",
          name: "Conciertos",
          url: `http://127.0.0.1:${port}/a.ics`,
          color: "#3b82f6",
        },
      ],
    }),
  });
  expect(added.status).toBe(200);

  page = await launch(id("concierto"));
  const detail = page.locator(".popover");
  await expect(detail).toHaveAccessibleName("Concierto de ejemplo", { timeout: 20_000 });
  // As Boni does: the program again, which tells the one that runs and ends.
  const { args, env } = profile();
  const second = spawn(electronBin, [...args, id("taller")], { env, stdio: "ignore" });
  await new Promise((ok) => second.once("exit", ok));
  await expect(detail).toHaveAccessibleName("Taller de ejemplo");
});

async function login(): Promise<string> {
  const r = await fetch(`${SERVER}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "Prueba" }),
  });
  return ((await r.json()) as { token: string }).token;
}
