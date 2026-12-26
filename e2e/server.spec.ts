import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { mcpOf, seedAccount, titleInStore } from "./server-data.ts";

/**
 * The app with Boni Calendar Server: a real server (apps/server) with an invented account whose calendar is in
 * its own collections, the app connecting to it from its own origin (like the desktop and Android apps do).
 */
const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
test.describe.configure({ mode: "serial" });

const note = (title: string, date: string, start: string) =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${start}"\nendTime: "${start.replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, "0"))}"\ntimezone: "Europe/Madrid"\ncompleted:\n---\n`;

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
let mcp: ReturnType<typeof mcpOf>;
/** The record each invented note became (devices know rows by its id). */
let ids = new Map<string, string>();
const idOf = async (path: string) => ids.get(path) ?? "";
/** An entry's title as Boni has it, by its id or its invented note (null: no such entry). */
const titleOf = async (ref: string) => (await mcp.read(ids.get(ref) ?? ref))?.title ?? null;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

let port = 0;
/** Starts the server (on the same port as before, if it ran: the app keeps the address). */
async function startServer() {
  port = port || (await freePort());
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
        BONI_FEEDS_ALLOW_PRIVATE: "1", // the invented calendar is served from this machine
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    proc?.stdout?.on("data", (d) => String(d).includes("boni-calendar-server on") && resolve());
    proc?.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
}
function stopServer() {
  proc?.kill();
  proc = null;
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-server-"));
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
      {
        key: "planes",
        name: "Planes",
        folder: "agenda/planes/",
        calendar: calendarDef("planes", "Planes", "agenda/planes"),
      },
    ],
    {
      "agenda/docencia/2025-09-17 Clase del servidor.md": note(
        "Clase del servidor",
        "2025-09-17",
        "09:00",
      ),
    },
  );
  await startServer();
  mcp = mcpOf(dir, () => url, "elena");
});

test.afterAll(() => {
  stopServer();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page, password = PASSWORD) {
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("elena");
  await form.locator("input").nth(2).fill(password);
  await form.getByRole("button", { name: "Conectar" }).click();
}

test("problems 337 and 531 · signing in says that the sample and its changes go, and calls the browser as Boni does", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill("Prueba mañana 10-11");
  await page.keyboard.press("Enter");
  await expect(page.locator(".detail")).toBeVisible();
  await page.keyboard.press("Escape");
  const asked = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("login"));
  await connect(page);
  await expect(page.locator(".toast")).toContainText("Los eventos de ejemplo");
  expect((await asked).postDataJSON().device).toBe("navegador");
  await expect(page.locator(".modal")).toContainText("Conectado como elena · navegador");
});

test("a browser logs in to the server and shows its calendar, live", async ({ page }) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await connect(page, "mal");
  await expect(page.locator(".modal")).toContainText("Usuario o contraseña incorrectos");

  await page.locator(".modal .server-form input").nth(2).fill(PASSWORD);
  await page.locator(".modal .server-form").getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("Conectado como elena");
  await expect(page.locator(".modal")).toContainText("En directo");
  await expect(page.locator(".modal")).not.toContainText(/\d+ notas?/);
  await page.screenshot({ path: "e2e/screenshots/server-settings.png" });
  await page.keyboard.press("Escape");
  // The account's entry, not the sample data.
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
  await expect(page.locator(".ev", { hasText: "Clase FUP" })).toHaveCount(0);

  // Made in Boni meanwhile (an assistant, a page): it shows up without reloading.
  const made = await mcp.call("create", {
    collection: "Docencia",
    title: "Llegada en vivo",
    properties: { Fecha: "2025-09-18", Inicio: "11:00", Fin: "12:00", Zona: "Europe/Madrid" },
  });
  expect(made.error, made.text).toBe(false);
  await expect(page.locator(".ev", { hasText: "Llegada en vivo" })).toHaveCount(1, {
    timeout: 5000,
  });
});

test("the last copy shows without a connection, and logging out goes back", async ({ page }) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
  await page.waitForTimeout(2500); // the copy is saved a moment after the last change

  stopServer();
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
  await page.keyboard.press("Control+,");
  await expect(page.locator(".modal")).toContainText("Sin conexión: se ve la última copia");

  // Back online: it reconnects on its own.
  await startServer();
  await expect(page.locator(".modal")).toContainText("En directo", { timeout: 15_000 });
  await page.locator(".modal").getByRole("button", { name: "Cerrar sesión" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Clase FUP" }).first()).toBeVisible();
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(0);
});

test("with a server, an event opens its note where the device opens notes", async ({ page }) => {
  await page.addInitScript(() => {
    const ok = (value: unknown) => ({ ok: true, value });
    const opened: string[] = [];
    // biome-ignore lint/suspicious/noExplicitAny: what the test double below recorded
    (window as any).__opened = opened;
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's notes bridge
    (window as any).boniNotes = {
      openNote: async (path: string) => {
        opened.push(path);
        return ok(null);
      },
    };
  });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("elena");
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await page.locator(".ev", { hasText: "Clase del servidor" }).click();
  await page.locator(".popover").getByRole("button", { name: "Abrir en Boni" }).click();
  // By its record's id (notes have no paths).
  const id = await idOf("agenda/docencia/2025-09-17 Clase del servidor.md");
  expect(id).toMatch(/^e_/);
  // biome-ignore lint/suspicious/noExplicitAny: reads what the test double recorded
  expect(await page.evaluate(() => (window as any).__opened)).toEqual([id]);
});

test("with Boni's desktop app: a double click peeks at the note, the button opens it in Boni, Ctrl+click only selects", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const ok = (value: unknown) => ({ ok: true, value });
    const opened: [string, boolean][] = [];
    // biome-ignore lint/suspicious/noExplicitAny: what the test double below recorded
    (window as any).__opened = opened;
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's notes bridge
    (window as any).boniNotes = {
      noteApp: "boni",
      openNote: async (path: string, opts?: { peek?: boolean; server?: string }) => {
        opened.push([path, opts?.peek === true]);
        // biome-ignore lint/suspicious/noExplicitAny: what the test reads and sets
        const w = window as any;
        w.__server = opts?.server;
        return w.__fails ? { ok: false, code: "offline", message: "" } : ok(null);
      },
    };
  });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("elena");
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  // Rows are known by their record's id: that is what opens in Boni.
  const path = await idOf("agenda/docencia/2025-09-17 Clase del servidor.md");
  // biome-ignore lint/suspicious/noExplicitAny: reads what the test double recorded
  const opened = () => page.evaluate(() => (window as any).__opened as [string, boolean][]);
  const ev = page.locator(".ev", { hasText: "Clase del servidor" });
  // The detail never shows during a double click (it waits a moment where a double click opens the peek).
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: a flag the test reads back
    const w = window as any;
    w.__popoverSeen = false;
    new MutationObserver(() => {
      if (document.querySelector(".popover")) w.__popoverSeen = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await ev.dblclick();
  await expect.poll(opened).toEqual([[path, true]]);
  // With the calendar's own server, for a shell with no address of Boni's (task 170, I-48).
  // biome-ignore lint/suspicious/noExplicitAny: reads what the test double recorded
  expect(await page.evaluate(() => (window as any).__server)).toBe(url);
  await page.waitForTimeout(500);
  // biome-ignore lint/suspicious/noExplicitAny: reads the flag
  expect(await page.evaluate(() => (window as any).__popoverSeen)).toBe(false);
  await expect(page.locator(".popover")).toHaveCount(0); // the peek shows it, not the detail
  // Ctrl+click selects (it adds or takes out the event) and never opens it (decided 2026-11-03; task 38).
  const chosen = page.locator(".ev.selected");
  const before = await chosen.count();
  await ev.click({ modifiers: ["Control"] });
  await expect(chosen).toHaveCount(before === 1 ? 0 : 1);
  await ev.click({ modifiers: ["Control"] });
  await expect(chosen).toHaveCount(before);
  await page.waitForTimeout(300);
  expect(await opened()).toEqual([[path, true]]);
  // The note opens in Boni from the event's detail.
  await ev.click();
  await page.locator(".popover").getByRole("button", { name: "Abrir en Boni" }).click();
  await expect.poll(async () => (await opened()).length).toBe(2);
  expect((await opened())[1]).toEqual([path, false]);
  await page.keyboard.press("Escape");
  // The month too.
  await page.keyboard.press("m");
  await page.locator(".mchip", { hasText: "Clase del servidor" }).dblclick();
  await expect.poll(async () => (await opened()).at(-1)).toEqual([path, true]);
  // A preview that does not load is said.
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: a flag of the test double
    (window as any).__fails = true;
  });
  await page.locator(".mchip", { hasText: "Clase del servidor" }).dblclick();
  await expect(page.getByText("No se pudo abrir la nota")).toBeVisible();
});

test("edits go to Boni through the server: only the edited property, new events, deletions", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const path = "agenda/docencia/2025-09-17 Clase del servidor.md";
  const before = (await mcp.read(await idOf(path)))?.properties as Record<string, unknown>;
  await page.locator(".ev", { hasText: "Clase del servidor" }).click();
  await page.locator(".popover .title-input").fill("Clase renombrada");
  await page.locator(".popover .title-input").press("Enter");
  await expect.poll(() => titleOf(path)).toBe("Clase renombrada");
  const after = (await mcp.read(await idOf(path)))?.properties as Record<string, unknown>;
  expect(Object.keys(after).filter((k) => after[k] !== before[k])).toEqual(["Título"]);
  await page.keyboard.press("Escape");

  // A new event becomes an entry once it has a title; the server's copy replaces the device's one.
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * 3.5; // Thursday 18
  await page.mouse.move(x, cols.y + 500);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 560, { steps: 6 });
  await page.mouse.up();
  // Still without a title it is no note yet: it stays on this device (not lost when the server answers).
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.waitForTimeout(1500);
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.locator(".popover .title-input").pressSequentially("Tutoría", { delay: 80 });
  await page.waitForTimeout(800);
  await page.locator(".popover .title-input").fill("Tutoría inventada");
  await page.locator(".popover .title-input").press("Enter");
  // An entry of Docencia (made in Boni: no note path), with the area its collection gives new entries, kept
  // while the device sent its draft again.
  const made = async () => {
    const r = await mcp.call("read", { collection: "Docencia", title: "Tutoría inventada" });
    return r.error ? null : (JSON.parse(r.text) as { properties: Record<string, unknown> });
  };
  await expect.poll(async () => (await made())?.properties.area).toBe("[[docencia]]");
  await page.waitForTimeout(1000);
  await expect(page.locator(".ev", { hasText: "Tutoría inventada" })).toHaveCount(1);
  await expect(page.locator(".popover .title-input")).toHaveValue("Tutoría inventada");

  await page.keyboard.press("Escape");
  await page.locator(".ev", { hasText: "Tutoría inventada" }).click();
  await page.keyboard.press("Escape");
  await page.locator(".ev", { hasText: "Tutoría inventada" }).click();
  await page.keyboard.press("Delete");
  await expect.poll(made).toBeNull();
  await expect(page.locator(".ev", { hasText: "Tutoría inventada" })).toHaveCount(0);
});

test("a new event typed and the app closed at once: the entry is on the server when it opens again", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * 1.5; // Tuesday 16
  await page.mouse.move(x, cols.y + 300);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 360, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Creada y cerrada");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Creada y cerrada" })).toHaveCount(1);
  // Closed within the second (the window gone, its requests with it): what waited goes when it opens again.
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Creada y cerrada" })).toHaveCount(1, {
    timeout: 10_000,
  });
  const made = async () => {
    const r = await mcp.call("read", { collection: "Docencia", title: "Creada y cerrada" });
    return r.error ? null : (JSON.parse(r.text) as { id: string }).id;
  };
  await expect.poll(made, { timeout: 10_000 }).not.toBeNull();
  // And a second start finds it as the server's entry, once.
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Creada y cerrada" })).toHaveCount(1);
});

test("a title typed while the new event waits for the server's answer, and the app closed at once: it is kept", async ({
  page,
}) => {
  // Task 98 (main's CI, 2026-11-12): the event's first write (no title yet) waited for its answer, so its title did
  // not leave until it came, and the device's copy of the queue was written only after IndexedDB opened; a window
  // closed in between lost the event. Here that answer is late and IndexedDB slow, as on a busy machine (from the
  // moment the app is connected, until the window goes).
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name: string, version?: number) => {
      const req = open(name, version);
      const slow = (window as unknown as { slowOutbox?: boolean }).slowOutbox;
      if (name !== "boni-calendar-server-outbox" || !slow) return req;
      let onsuccess: ((e: Event) => void) | null = null;
      Object.defineProperty(req, "onsuccess", {
        configurable: true,
        get: () => onsuccess,
        set: (fn: ((e: Event) => void) | null) => {
          onsuccess = fn;
        },
      });
      req.addEventListener("success", (e) => setTimeout(() => onsuccess?.call(req, e), 5000));
      return req;
    };
  });
  let first = true;
  await page.route("**/api/apply", async (route) => {
    if (!first) return route.continue();
    first = false;
    const answer = await route.fetch();
    await new Promise((r) => setTimeout(r, 5000));
    await route.fulfill({ response: answer }).catch(() => {});
  });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.evaluate(() => {
    (window as unknown as { slowOutbox?: boolean }).slowOutbox = true;
  });
  await page.keyboard.press("Escape");
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * 4.5; // Friday 19
  await page.mouse.move(x, cols.y + 300);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 360, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Titulada mientras esperaba");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Titulada mientras esperaba" })).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Titulada mientras esperaba" })).toHaveCount(1, {
    timeout: 10_000,
  });
  const made = async () => {
    const r = await mcp.call("read", {
      collection: "Docencia",
      title: "Titulada mientras esperaba",
    });
    return r.error ? null : (JSON.parse(r.text) as { id: string }).id;
  };
  await expect.poll(made, { timeout: 10_000 }).not.toBeNull();
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Titulada mientras esperaba" })).toHaveCount(1);
});

test("a new event typed and moved to another calendar at once is one entry there when the app opens again", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * 2.5; // Wednesday 17
  await page.mouse.move(x, cols.y + 420);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 480, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Movida a Planes");
  // The calendar changed right after the title (2026-11-04: made in one calendar, named and moved to another, the
  // event was gone when the app opened again: the server took the move as a removal).
  await page
    .locator(".popover .prop-row")
    .filter({ has: page.locator(".prop-name", { hasText: /^Calendario$/ }) })
    .locator(".choice-btn")
    .click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Planes" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Movida a Planes" })).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Movida a Planes" })).toHaveCount(1, {
    timeout: 10_000,
  });
  const made = async () => {
    const r = await mcp.call("read", { collection: "Planes", title: "Movida a Planes" });
    return r.error ? null : (JSON.parse(r.text) as { id: string }).id;
  };
  await expect.poll(made, { timeout: 10_000 }).not.toBeNull();
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Movida a Planes" })).toHaveCount(1);
  const gone = await mcp.call("read", { collection: "Docencia", title: "Movida a Planes" });
  expect(gone.error).toBeTruthy();
});

/**
 * A new event made on the grid (`column`: of the week shown) whose first write is held: the server has made its
 * record, but the app does not know its id until `answer` lets it go, and is told once it does.
 */
async function newEventUnanswered(page: Page, column: number) {
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  let first = true;
  const removed: unknown[] = [];
  await page.route("**/api/apply", async (route) => {
    const { changes } = route.request().postDataJSON() as { changes: { op: string }[] };
    removed.push(...changes.filter((c) => c.op === "remove"));
    if (!first) return route.continue();
    first = false;
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const eventIds = () =>
    page.evaluate(() =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (window as any).__app.getState().data.events.map((e: { id: string }) => e.id as string),
    ) as Promise<string[]>;
  await expect(page.locator(".ev", { hasText: "Clase" })).toHaveCount(1);
  const before = await eventIds();
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * (column + 0.5);
  await page.mouse.move(x, cols.y + 300);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 360, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  const shown = () => page.evaluate(() => (window as any).__app.getState().popoverId as string);
  expect(await shown()).toMatch(/^ev-/);
  return {
    answer: async () => {
      release();
      await expect.poll(shown).toMatch(/^e_/);
      return shown();
    },
    /** After a new start: the only event there that was not before, and nothing was ever removed. */
    onlyOneMade: async (id: string) => {
      await page.reload();
      await expect(page.locator(".ev", { hasText: "Clase" })).toHaveCount(1);
      await expect
        .poll(async () => (await eventIds()).filter((i) => !before.includes(i)))
        .toEqual([id]);
      expect(removed).toEqual([]);
    },
  };
}

for (const [name, column] of [
  ["title", 0],
  ["place", 5],
] as const) {
  test(`the ${name} of a new event typed across the server's first answer is kept whole`, async ({
    page,
  }) => {
    const { answer, onlyOneMade } = await newEventUnanswered(page, column);
    const popover = page.locator(".popover");
    const place = popover.locator(".prop-row", { hasText: "Lugar" }).locator(".field-input");
    if (name === "place") {
      await page.keyboard.type("Con lugar");
      await page.keyboard.press("Enter");
      await place.click();
    }
    const input = name === "title" ? popover.locator(".title-input") : place;
    await page.keyboard.type("antes después");
    // The caret in the middle: it stays there too.
    for (let i = 0; i < "después".length; i++) await page.keyboard.press("ArrowLeft");
    const id = await answer();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("antes después");
    await page.keyboard.type("y ");
    await page.keyboard.press("Enter");
    await expect(page.locator(".toast")).toHaveCount(0);
    await expect
      .poll(async () => {
        const e = await mcp.read(id);
        return name === "title" ? e?.title : e?.properties.Lugar;
      })
      .toBe("antes y después");
    await onlyOneMade(id);
  });
}

test("a menu open in a new event's detail stays open when the server's first answer comes", async ({
  page,
}) => {
  const { answer, onlyOneMade } = await newEventUnanswered(page, 6);
  await page.keyboard.type("Con el menú abierto");
  await page
    .locator(".popover .prop-row")
    .filter({ has: page.locator(".prop-name", { hasText: /^Calendario$/ }) })
    .locator(".choice-btn")
    .click();
  const planes = page.locator(".choice-menu").getByRole("menuitemradio", { name: "Planes" });
  await expect(planes).toBeVisible();
  const id = await answer();
  await expect(planes).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(planes).toHaveCount(0);
  await expect.poll(async () => (await mcp.read(id))?.title).toBe("Con el menú abierto");
  await onlyOneMade(id);
});

test("a place saved over the one changed in Boni meanwhile says so, and «Deshacer» puts Boni's back", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const id = await idOf("agenda/docencia/2025-09-17 Clase del servidor.md");
  const placeInBoni = async () => (await mcp.read(id))?.properties.Lugar;
  await page.locator(".ev", { hasText: "Clase" }).click();
  const place = page.locator(".popover .prop-row", { hasText: "Lugar" }).locator(".field-input");
  await place.click();
  await page.keyboard.type("Aula 1");
  const changed = await mcp.call("set_properties", { id, properties: { Lugar: "Aula 2" } });
  expect(changed.error, changed.text).toBe(false);
  await expect
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    .poll(() => page.evaluate((i) => (window as any).__app.getState().getEvent(i).location, id))
    .toBe("Aula 2");
  await expect(place).toHaveValue("Aula 1");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("También cambió en otro sitio");
  await expect.poll(placeInBoni).toBe("Aula 1");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(placeInBoni).toBe("Aula 2");
});

test("Ctrl+Z takes back only what was changed here: what arrived from Boni since stays, and so does redo's", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const id = await idOf("agenda/docencia/2025-09-17 Clase del servidor.md");
  const inBoni = async () => {
    const p = (await mcp.read(id))?.properties;
    return { place: p?.Lugar, start: p?.Inicio, end: p?.Fin };
  };
  const before = await inBoni();
  const place = page.locator(".popover .prop-row", { hasText: "Lugar" }).locator(".field-input");
  await page.locator(".ev", { hasText: "Clase" }).click();
  await place.fill("Aula 7");
  await place.press("Enter");
  await expect.poll(inBoni).toEqual({ ...before, place: "Aula 7" });
  await page.keyboard.press("Escape");

  const made = await mcp.call("create", {
    collection: "Docencia",
    title: "Taller inventado",
    properties: { Fecha: "2025-09-19", Inicio: "16:00", Fin: "17:00", Zona: "Europe/Madrid" },
  });
  expect(made.error, made.text).toBe(false);
  const changed = await mcp.call("set_properties", { id, properties: { Fin: "11:30" } });
  expect(changed.error, changed.text).toBe(false);
  const workshop = page.locator(".ev", { hasText: "Taller inventado" });
  const time = page.locator(".ev", { hasText: "Clase" }).locator(".ev-time");
  await expect(workshop).toHaveCount(1);
  await expect(time).toContainText("11:30");
  const workshopInBoni = async () =>
    (await mcp.call("read", { collection: "Docencia", title: "Taller inventado" })).error;

  for (const [key, now] of [
    ["Control+z", before.place],
    ["Control+Shift+z", "Aula 7"],
    ["Control+z", before.place],
  ] as const) {
    await page.keyboard.press(key);
    await expect.poll(inBoni).toEqual({ ...before, place: now, end: "11:30" });
    expect(await workshopInBoni()).toBe(false);
    await expect(workshop).toHaveCount(1);
    await expect(time).toContainText("11:30");
  }
});

/** Quick create: `line` typed in the palette and made with Enter. */
async function quickCreate(page: Page, line: string) {
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill(line);
  await page.keyboard.press("Enter");
}

test("Ctrl+Z follows a new event through the ids the server gives it: deleted, moved, titled and made", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  /** The calendar and the area of the event of that title in Boni («-»: there is none). */
  const inBoni = async (title: string) => {
    for (const collection of ["Docencia", "Planes"]) {
      const r = await mcp.call("read", { collection, title });
      if (!r.error) return `${collection} ${JSON.parse(r.text).properties.area}`;
    }
    return "-";
  };
  await quickCreate(page, "Cita por deshacer 18/9 19-20");
  await expect.poll(() => inBoni("Cita por deshacer")).toBe("Docencia [[docencia]]");
  const title = page.locator(".popover .title-input");
  await title.fill("Cita deshecha");
  await title.press("Enter");
  await expect.poll(() => inBoni("Cita deshecha")).toBe("Docencia [[docencia]]");
  await page
    .locator(".popover .prop-row")
    .filter({ has: page.locator(".prop-name", { hasText: /^Calendario$/ }) })
    .locator(".choice-btn")
    .click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Planes" }).click();
  await expect.poll(() => inBoni("Cita deshecha")).toBe("Planes [[planes]]");
  await page.keyboard.press("Escape");
  await page.locator(".ev", { hasText: "Cita deshecha" }).click();
  await page.keyboard.press("Delete");
  await expect.poll(() => inBoni("Cita deshecha")).toBe("-");

  await page.keyboard.press("Control+z");
  await expect.poll(() => inBoni("Cita deshecha")).toBe("Planes [[planes]]");
  await page.keyboard.press("Control+z");
  await expect.poll(() => inBoni("Cita deshecha")).toBe("Docencia [[docencia]]");
  await page.keyboard.press("Control+z");
  await expect.poll(() => inBoni("Cita por deshacer")).toBe("Docencia [[docencia]]");
  await page.keyboard.press("Control+z");
  await expect.poll(() => inBoni("Cita por deshacer")).toBe("-");
  await expect(page.locator(".ev", { hasText: "Cita" })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => inBoni("Cita por deshacer")).toBe("Docencia [[docencia]]");
  await expect(page.locator(".ev", { hasText: "Cita por deshacer" })).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect.poll(() => inBoni("Cita por deshacer")).toBe("-");
});

test("a title the server refuses is again the one it has, an event of quick create it refuses goes, and both are said", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await page.route("**/api/apply", (r) =>
    r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, json: {} }),
  );
  const toast = page.locator(".toast");
  const ev = page.locator(".ev", { hasText: "Clase" });
  const title = page.locator(".popover .title-input");
  await ev.click();
  const before = await title.inputValue();
  await title.fill("Título rechazado");
  await title.press("Enter");
  await expect(toast).toContainText("No se pudo guardar");
  await expect(title).toHaveValue(before);
  await expect(ev).toContainText(before);
  await page.keyboard.press("Escape");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.evaluate(() => (window as any).__app.getState().clearToast());
  await expect(toast).toHaveCount(0);

  await quickCreate(page, "Cita rechazada 19/9 12-13");
  await expect(toast).toContainText("No se pudo guardar");
  await expect(page.locator(".ev", { hasText: "Cita rechazada" })).toHaveCount(0);
  await expect(page.locator(".popover")).toHaveCount(0);
});

test("closed with a place being typed and an event of quick create not answered yet: both are kept, once", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  let answers = false;
  await page.route("**/api/apply", (r) => (answers ? r.continue() : undefined));
  await quickCreate(page, "Cita sin respuesta 20/9 12-13");
  const made = page.locator(".ev", { hasText: "Cita sin respuesta" });
  await expect(made).toHaveCount(1);
  await page.locator(".ev", { hasText: "Clase" }).click();
  const place = page.locator(".popover .prop-row", { hasText: "Lugar" }).locator(".field-input");
  await place.fill("Aula a medio escribir");
  await expect(place).toBeFocused();

  answers = true;
  await page.reload();
  const id = await idOf("agenda/docencia/2025-09-17 Clase del servidor.md");
  await expect
    .poll(async () => (await mcp.read(id))?.properties.Lugar)
    .toBe("Aula a medio escribir");
  const inBoni = async () =>
    (await mcp.call("read", { collection: "Docencia", title: "Cita sin respuesta" })).error;
  await expect.poll(inBoni).toBe(false);
  await page.reload();
  await expect(made).toHaveCount(1);
});

test("without a connection, edits wait on the device (also over a restart) and go when it is back", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2500); // the copy is saved a moment after the last change
  // Made in Boni (no note path): known by its id.
  const made = await mcp.call("read", { collection: "Docencia", title: "Llegada en vivo" });
  const id = (JSON.parse(made.text) as { id: string }).id;
  const titleNow = async () => {
    const r = await mcp.call("read", { id });
    return r.error ? null : (JSON.parse(r.text) as { title: string }).title;
  };

  stopServer();
  await page.locator(".ev", { hasText: "Llegada en vivo" }).click();
  await page.locator(".popover .title-input").fill("Cambiada sin conexión");
  await page.locator(".popover .title-input").press("Enter");
  await page.keyboard.press("Escape");
  await quickCreate(page, "Cita sin conexión 20/9 17-18");
  const quick = page.locator(".ev", { hasText: "Cita sin conexión" });
  await expect(quick).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  expect(titleInStore(dir, 1, id)).toBe("Llegada en vivo");

  // Closed and opened again without a connection: the change is still there.
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Cambiada sin conexión" })).toHaveCount(1);
  await expect(quick).toHaveCount(1);

  await startServer();
  await expect.poll(titleNow, { timeout: 15_000 }).toBe("Cambiada sin conexión");
  await expect(page.locator(".ev", { hasText: "Cambiada sin conexión" })).toHaveCount(1);
  const inBoni = await mcp.call("read", { collection: "Docencia", title: "Cita sin conexión" });
  expect(inBoni.error, inBoni.text).toBe(false);
  await expect(quick).toHaveCount(1);
});

/** An invented external calendar, served from this machine (the server downloads it). */
const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:taller@example.com",
  "DTSTART;TZID=Europe/Madrid:20250916T190000",
  "DTEND;TZID=Europe/Madrid:20250916T200000",
  "SUMMARY:Taller de la cuenta",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const NEW_EVENT = [
  "BEGIN:VEVENT",
  "UID:nuevo@example.com",
  "DTSTART;TZID=Europe/Madrid:20250918T190000",
  "DTEND;TZID=Europe/Madrid:20250918T200000",
  "SUMMARY:Taller nuevo",
  "END:VEVENT",
].join("\r\n");

test("external calendars and preferences belong to the account: every device sees them, the server downloads them", async ({
  browser,
}) => {
  let served = 0;
  let body = FEED;
  const feed = createHttp((_, res) => {
    served++;
    res.end(body);
  });
  await new Promise<void>((r) => feed.listen(0, "127.0.0.1", () => r()));
  const feedUrl = `http://127.0.0.1:${(feed.address() as { port: number }).port}/ejemplo.ics`;

  // The laptop had the calendar on its own, from before (kept on the device).
  const laptop = await (await browser.newContext()).newPage();
  await laptop.addInitScript((url) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "boni-calendar:settings",
      JSON.stringify({
        externals: [{ id: "ext-portatil", name: "Talleres", url, color: "#3b82f6" }],
      }),
    );
  }, feedUrl);
  // Before it connects, the device downloads its calendar itself (a plain browser: blocked by CORS here).
  const direct = laptop.waitForRequest((r) => r.url().includes("ejemplo.ics"));
  await laptop.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await laptop.waitForSelector(".ev");
  await direct;
  const asked: string[] = [];
  laptop.on("request", (r) => r.url().includes("ejemplo.ics") && asked.push(r.url()));
  await connect(laptop);
  await expect(laptop.locator(".modal")).toContainText("En directo");
  await expect(laptop.getByText("añadidos a tu cuenta: 1")).toBeVisible();
  await laptop.keyboard.press("Escape");
  await expect(laptop.locator(".ev", { hasText: "Taller de la cuenta" })).toHaveCount(1);
  expect(asked).toEqual([]); // downloaded by the server, not by the device
  expect(served).toBeGreaterThan(0);
  // Changed at the other service: «Actualizar» on the calendar downloads it anew, not the server's copy (task 60).
  body = FEED.replace("END:VCALENDAR", () => `${NEW_EVENT}\r\nEND:VCALENDAR`);
  await laptop.locator(".cal-row", { hasText: "Talleres" }).click({ button: "right" });
  await laptop.getByRole("menuitem", { name: "Actualizar" }).click();
  await expect(laptop.locator(".ev", { hasText: "Taller nuevo" })).toHaveCount(1, {
    timeout: 10_000,
  });

  // The phone, a new device: nothing to add, the account's calendar is there.
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(phone);
  await expect(phone.locator(".modal")).toContainText("En directo");
  await phone.locator(".ext-settings .btn.add").click();
  await expect(phone.locator(".ext-form .how")).toContainText("cifrados en tu cuenta");
  await phone.locator(".ext-form").getByRole("button", { name: "Cancelar" }).click();
  await expect(phone.locator(".ext-settings")).toContainText("Talleres");
  await phone.keyboard.press("Escape");
  await expect(phone.locator(".ev", { hasText: "Taller de la cuenta" })).toHaveCount(1);

  // A preference changed on the phone reaches the laptop live; the theme stays per device.
  const settingsOf = (p: typeof phone) =>
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    p.evaluate(() => (window as any).__app.getState().settings);
  await phone.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    (window as any).__app.getState().setSettings({ h24: false, theme: "light" }),
  );
  await expect.poll(async () => (await settingsOf(laptop)).h24).toBe(false);
  expect((await settingsOf(laptop)).theme).toBe("dark");

  // Removed on the laptop: gone from the phone too.
  await laptop.keyboard.press("Control+,");
  await laptop
    .locator(".ext-settings .setting", { hasText: "Talleres" })
    .getByTitle("Quitar")
    .click();
  await laptop.keyboard.press("Escape");
  await expect(phone.locator(".ev", { hasText: "Taller de la cuenta" })).toHaveCount(0, {
    timeout: 5000,
  });
  feed.close();
});

test("A-61 · the session closed from elsewhere while a title is typed: nothing of the calendar is seen, also after a reload, and what was typed is saved on signing in again (task 328)", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await connect(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  const path = "agenda/docencia/2025-09-17 Clase del servidor.md";
  const was = (await titleOf(path)) ?? "";
  const event = page.locator(".ev", { hasText: was });
  await event.first().click();
  await page.locator(".detail .title-input").fill("Escrito a medias");
  execFileSync(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      "apps/server/src/cli.ts",
      "revoke",
      "elena",
      "navegador",
    ],
    { env: { ...process.env, BONI_DB: join(dir, "db.sqlite") } },
  );
  // Something changes in Boni: the server would say it to this device, and finds that its session is closed.
  await mcp.call("create", { collection: "Planes", title: "Otra cosa" });
  const notice = page.locator(".vault-notice");
  await expect(notice).toContainText("La sesión ha terminado", { timeout: 40_000 });
  await expect(page.locator(".ev")).toHaveCount(0);
  await expect(page.locator(".app")).not.toContainText("Docencia");
  await expect(page.locator(".detail")).toHaveCount(0);
  await page.reload();
  await expect(notice).toContainText("La sesión ha terminado");
  await expect(page.locator(".ev")).toHaveCount(0);
  await notice.getByRole("button").click();
  await page.locator(".modal .server-form input").nth(2).fill(PASSWORD);
  await page.locator(".modal .server-form").getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
  await expect.poll(() => titleOf(path)).toBe("Escrito a medias");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Escrito a medias" }).first()).toBeVisible();
});

/** The page as in the Android app of a phone of `model` (a stand-in for `window.boniAndroid`). */
const asPhone = (page: Page, model: string) =>
  page.addInitScript((name) => {
    const box = new Map<string, unknown>();
    const answers: Record<string, unknown> = { deviceName: name, networkAllowed: true };
    Object.assign(window, {
      boniAndroid: {
        call(id: string, method: string) {
          box.set(id, answers[method] ?? null);
          setTimeout(() =>
            (window as unknown as { __boniReply(id: string): void }).__boniReply(id),
          );
        },
        take: (id: string) => JSON.stringify({ ok: true, value: box.get(id) }),
      },
    });
  }, model);

test("two phones of one account have each its name, their model or the one he gives, and one is signed out without the other (task 329)", async ({
  browser,
}) => {
  const cli = (...args: string[]) =>
    execFileSync(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", "apps/server/src/cli.ts", ...args],
      { env: { ...process.env, BONI_DB: join(dir, "db.sqlite") } },
    ).toString();
  const phone = async (model: string) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await asPhone(page, model);
    await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
    return page;
  };
  const modal = (page: Page) => page.locator(".modal");
  const one = await phone("modelo uno");
  await connect(one);
  await expect(modal(one)).toContainText("Conectado como elena · modelo uno");
  // Of the same model: he gives it another name.
  const two = await phone("modelo uno");
  await two.waitForSelector(".ev");
  await two.keyboard.press("Control+,");
  const name = modal(two).getByRole("textbox", { name: "Nombre de este dispositivo" });
  await expect(name).toHaveValue("modelo uno");
  await name.fill("  el de casa ");
  const form = modal(two).locator(".server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("elena");
  await form.locator("input").nth(2).fill(PASSWORD);
  await two.keyboard.press("Enter");
  await expect(modal(two)).toContainText("Conectado como elena · el de casa");
  expect(cli("devices", "elena")).toMatch(/el de casa[\s\S]*modelo uno/);

  cli("revoke", "elena", "el de casa");
  await two.reload();
  await expect(two.locator(".vault-notice")).toContainText("La sesión ha terminado");
  await one.reload();
  await expect(one.locator(".ev").first()).toBeVisible();
  await one.keyboard.press("Control+,");
  await expect(modal(one)).toContainText("En directo");
  // In again, it is the same device.
  await two.locator(".vault-notice").getByRole("button").click();
  await expect(name).toHaveValue("el de casa");
  await one.context().close();
  await two.context().close();
});

test("after too many failed logins the server makes new ones wait, and the app says so", async ({
  page,
}) => {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill("nadie");
  for (let i = 0; i < 6; i++) {
    await form.locator("input").nth(2).fill(`mal-${i}`);
    await form.getByRole("button", { name: "Conectar" }).click();
    await expect(page.locator(".modal .server-error")).toBeVisible();
  }
  await expect(page.locator(".modal .server-error")).toContainText("Demasiados intentos fallidos");
});
