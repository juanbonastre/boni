import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock, under } from "@boni/pace";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { proposeEntries, seedAccount } from "../e2e/server-data.ts";

/**
 * The note peek as a window of Boni Calendar (decided 2026-10-22), always (task 170, I-48): with Boni's address in
 * Settings → Desktop, or with none from the calendar's own server, a double click on an event shows its note in the calendar's own small window (Boni's page from Boni's server,
 * logged in once), and a click in the calendar puts it away at once. A proposal of Boni's inbox drawn in the
 * calendar opens there too, to accept or reject (plan b2). What is written in it is kept however the calendar goes, and
 * it signs out with the calendar's account (task 280). An invented account, its calendar in its collections.
 */
const ROOT = join(import.meta.dirname, "..");
const SHOTS = join(ROOT, "e2e", "screenshots");
const PASSWORD = "una contraseña larga de ejemplo";
const PORT = 19000 + Math.floor(Math.random() * 1000);
const BONI = `http://127.0.0.1:${PORT}`;
const NOTE = "agenda/docencia/2026-10-27 Clase de ejemplo.md";
const DOCENCIA = {
  id: "docencia",
  name: "Docencia",
  folder: "agenda/docencia",
  account: "Agenda",
  color: "#60a5fa",
  columns: [
    { id: "title", name: "Título", type: "text" },
    { id: "date", name: "Fecha", type: "date" },
    { id: "startTime", name: "Hora de inicio", type: "time" },
  ],
  mapping: { title: "title", when: { kind: "split", date: "date", startTime: "startTime" } },
};

let dir = "";
let noteId = "";
let server: ChildProcess | null = null;
let app: ElectronApplication | null = null;
let main: Page;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-calendar-peek-"));
  // Rows are known by their record's id, not a path (#192): the id the invented note became.
  const ids = seedAccount(
    dir,
    "ejemplo",
    PASSWORD,
    [{ key: "docencia", name: "Docencia", folder: "agenda/docencia/", calendar: DOCENCIA }],
    {
      [NOTE]:
        '---\ntitle: "Clase de ejemplo"\ndate: "2026-10-27"\nstartTime: "10:00"\n---\nPreparar el tema 3.\n',
    },
  );
  noteId = ids.get(NOTE) as string;
  // A proposal waiting in Boni's inbox (as a mail read in the background leaves it).
  proposeEntries(dir, 1, "docencia", [
    { title: "Revisión inventada", date: "2026-10-28", starttime: "12:00" },
  ]);
  await serverUp();
  await launch();
});

async function serverUp() {
  const run = spawn("node", ["apps/server/src/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      BONI_DB: join(dir, "db.sqlite"),
      BONI_PORT: String(PORT),
      BONI_WRITE: "1",
      BONI_BONI_WEB: join(ROOT, "apps", "boni-web", "dist"),
      // The inbox is the agent's; no model is called here.
      ANTHROPIC_API_KEY: "sk-invented-for-tests",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server = run;
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start")), 20_000);
    run.stdout?.on("data", (b: Buffer) => {
      if (b.toString().includes(`127.0.0.1:${PORT}`)) {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

async function serverDown() {
  const run = server;
  if (!run || run.exitCode !== null) return;
  const gone = new Promise((ok) => run.once("exit", ok));
  run.kill();
  await gone;
}

async function launch(...args: string[]) {
  const shell = join(ROOT, "apps", "calendar-desktop");
  // CALENDAR_DESKTOP_BIN: the packaged app (release/linux-unpacked/boni-calendar) instead of the source.
  const bin = process.env.CALENDAR_DESKTOP_BIN;
  app = await electron.launch({
    executablePath: bin ?? (createRequire(join(shell, "package.json"))("electron") as string),
    args: [...(bin ? [] : [shell]), `--user-data-dir=${join(dir, "electron")}`, ...args],
    env: { ...process.env, XDG_CONFIG_HOME: join(dir, "config") },
  });
  main = await calendarWindow(app);
  await main.waitForLoadState("domcontentloaded");
}

/**
 * The calendar's own window, never the first one announced: with a session still to be closed the shell also makes a
 * hidden one, which it ends at once (task 290: taken for the calendar's, the A-61 test failed now and then).
 */
async function calendarWindow(run: ElectronApplication): Promise<Page> {
  const own = () => run.windows().find((w) => w.url().startsWith("file:"));
  await expect.poll(() => !!own(), { timeout: 30_000 }).toBe(true);
  return own() as Page;
}

test.afterAll(async () => {
  await app?.close();
  server?.kill();
  // The server is still stopping, and may write a last file as its folder goes: tried again until it is empty.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
});

const peekPage = async (address = "") => {
  for (let i = 0; i < 100; i++) {
    const p = (app as ElectronApplication)
      .windows()
      .find((w) => w.url().includes(`${address}/boni/?peek=1`));
    if (p) return p;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("no peek window");
};
const peekVisible = () =>
  (app as ElectronApplication).evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some(
      (w) => w.webContents.getURL().includes("/boni/?peek=1") && w.isVisible(),
    ),
  );
/** The shell's preload bridges, as the calendar's page calls them (a type only: it is erased in the page). */
type Bridges = {
  boniNotes: {
    openNote(path: string, opts?: { peek?: boolean; server?: string }): Promise<unknown>;
    openProposal(id: string, server?: string): Promise<unknown>;
    signedOut(server: string): Promise<unknown>;
  };
  boniDesktop: { setPrefs(patch: Record<string, unknown>): Promise<unknown> };
};
const doubleClick = () =>
  main.evaluate(
    (id) => (window as unknown as Bridges).boniNotes.openNote(id, { peek: true }),
    noteId,
  );

test("I-48 · with no address set, a double click opens the calendar's own window, from its server; Boni's is never asked for", async () => {
  const run = app as ElectronApplication;
  // What the system would be asked to open (Boni's desktop app, by a boni:// link).
  await run.evaluate(({ shell }) => {
    const g = globalThis as unknown as { asked: string[] };
    g.asked = [];
    shell.openExternal = async (url) => void g.asked.push(url);
  });
  const asked = () => run.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  const open = (server?: string) =>
    main.evaluate(
      ([id, server]) =>
        (window as unknown as Bridges).boniNotes.openNote(id as string, { peek: true, server }),
      [noteId, server],
    );
  // No server to ask, one that is not there, or one with no page of Boni's: said, and nothing opens.
  expect(await open()).toMatchObject({ ok: false, code: "no-address" });
  expect(await open("http://127.0.0.1:1")).toMatchObject({ ok: false, code: "offline" });
  const failing = createServer((_q, a) => void a.writeHead(502).end("<h1>502</h1>"));
  await new Promise<void>((ok) => failing.listen(0, "127.0.0.1", ok));
  const { port } = failing.address() as AddressInfo;
  expect(await open(`http://127.0.0.1:${port}`)).toMatchObject({ ok: false, code: "offline" });
  failing.close();
  expect(await peekVisible()).toBe(false);
  expect(await open(`${BONI}/api`)).toMatchObject({ ok: true });
  await expect.poll(peekVisible).toBe(true);
  await expect((await peekPage()).getByText("Inicia sesión una vez")).toBeVisible();
  // The calendar put away in the tray takes it with it.
  await run.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (w.webContents.getURL().startsWith("file:")) w.close();
  });
  await expect.poll(peekVisible).toBe(false);
  // Opened again, it is the calendar that comes, not its peek.
  await run.evaluate(({ app }) => void app.emit("second-instance", {}, ["boni-calendar"], "/"));
  const shown = () =>
    run.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((w) => w.isVisible())
        .map((w) => new URL(w.webContents.getURL()).protocol),
    );
  await expect.poll(shown).toEqual(["file:"]);
  expect(await asked()).toEqual([]);
  // «Abrir en Boni» is still Boni's main window.
  await main.evaluate((id) => (window as unknown as Bridges).boniNotes.openNote(id), noteId);
  expect(await asked()).toEqual([`boni://note?id=${noteId}`]);
});

test("Boni's address in Settings → Desktop; a bad one is refused", async () => {
  const bad = await main.evaluate(() =>
    (window as unknown as Bridges).boniDesktop.setPrefs({ boniUrl: "http://boni.example.net" }),
  );
  expect(bad).toMatchObject({ ok: false });
  const good = await main.evaluate(
    (url) => (window as unknown as Bridges).boniDesktop.setPrefs({ boniUrl: `${url}/boni/` }),
    BONI,
  );
  expect(good).toMatchObject({ ok: true, value: { boniUrl: BONI } });
});

test("a double click: the note in the calendar's own window, logged in once; a click in the calendar puts it away", async () => {
  await doubleClick();
  const peek = await peekPage();
  await expect.poll(peekVisible).toBe(true);
  // The first time: its own login (the address is the page's).
  await expect(peek.getByText("Inicia sesión una vez")).toBeVisible();
  await peek.screenshot({ path: join(SHOTS, "calendar-peek-login.png") });
  await peek.getByLabel("Usuario").fill("ejemplo");
  await peek.getByLabel("Contraseña").fill(PASSWORD);
  await expect(peek.getByLabel("Dirección del servidor")).toHaveCount(0); // the page's own
  await expect(peek.getByLabel("Nombre de este equipo")).toHaveValue("Boni Calendar (notas)");
  await peek.getByRole("button", { name: "Entrar" }).click();
  await expect(peek.locator(".doc-title")).toHaveValue("Clase de ejemplo");
  await expect(peek.locator(".peek-head")).toContainText("Docencia");
  await peek.screenshot({ path: join(SHOTS, "calendar-peek.png") });
  // Formats in the quick view (task 2f): «tema» selected, the menu over it, Ctrl+B paints it bold.
  const line = peek.locator(".row-doc .blk-input").first();
  await expect(line).toHaveText("Preparar el tema 3.");
  // Where the caret is in the line, as a person sees it: its offset in the line's text, -1 when it is not there or not
  // a caret.
  const caret = () =>
    line.evaluate((el) => {
      const s = window.getSelection();
      if (!s?.isCollapsed || !s.focusNode || !el.contains(s.focusNode)) return -1;
      const r = document.createRange();
      r.setStart(el, 0);
      r.setEnd(s.focusNode, s.focusOffset);
      return r.toString().length;
    });
  // Each key read on the screen before the next, as a person moves the caret (task 151: on main's run the caret
  // stayed at the line's end or one place short and nothing was selected; the test pressed on without looking).
  await line.click();
  await expect.poll(caret).toBeGreaterThanOrEqual(0);
  await peek.keyboard.press("Home");
  await expect.poll(caret).toBe(0);
  for (let i = 1; i <= 12; i++) {
    await peek.keyboard.press("ArrowRight");
    await expect.poll(caret).toBe(i);
  }
  // One Shift+→ at a time, each read before the next, as a person selects: at the machine's pace one was lost on
  // CI's runner and «tem» stayed selected (PR #417, and again on PR #493's run, task 143).
  for (const sel of ["t", "te", "tem", "tema"]) {
    await peek.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => peek.evaluate(() => String(window.getSelection()))).toBe(sel);
  }
  await expect(peek.getByRole("toolbar", { name: "Formato" })).toBeVisible();
  await peek.keyboard.press("Control+b");
  await expect(line.locator(".md-strong")).toHaveText("tema");
  await expect(line).toHaveText("Preparar el **tema** 3.");
  // Out of the text again (its block selected, then let go), as the peek was before.
  await peek.keyboard.press("Escape");
  await expect(peek.locator(".blk.selected")).toHaveCount(1);
  await peek.keyboard.press("Escape");
  await expect(peek.locator(".blk.selected")).toHaveCount(0);
  // Above the calendar only, not over other apps' windows.
  const where = await (app as ElectronApplication).evaluate(({ BrowserWindow }) => {
    const p = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("/boni/?peek=1"),
    );
    return {
      onTop: p?.isAlwaysOnTop(),
      parentIsCalendar: !!p?.getParentWindow()?.webContents.getURL().startsWith("file:"),
    };
  });
  expect(where).toEqual({ onTop: false, parentIsCalendar: true });
  // Going to another window keeps it; a click in the calendar puts it away at once.
  // On the month's name, not on the grid: hiding the peek under a pressed mouse can bring the machine's own pointer in as
  // a move, and over an event (which one is there depends on the day) that is a drag, whose question then holds A-52.
  await main.getByRole("heading", { level: 1 }).click();
  const t0 = clock();
  await expect.poll(peekVisible).toBe(false);
  under(clock() - t0, 1000, "clock", "the peek put away");
  // The next double click opens straight on the note, no login.
  await doubleClick();
  await expect.poll(peekVisible).toBe(true);
  await expect(peek.locator(".doc-title")).toHaveValue("Clase de ejemplo");
  // Esc puts it away too.
  await peek.keyboard.press("Escape");
  await expect.poll(peekVisible).toBe(false);
});

test("a proposal drawn in the calendar: one click shows its page in the peek; accepted, the peek goes", async () => {
  // Its own address and login when the tests before did not leave them (task 151: a failure there restarts the app with
  // a new server and data, and this test then found no peek at all).
  const address = await main.evaluate(
    (url) => (window as unknown as Bridges).boniDesktop.setPrefs({ boniUrl: `${url}/boni/` }),
    BONI,
  );
  expect(address).toMatchObject({ ok: true });
  const login = await fetch(`${BONI}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "pruebas" }),
  });
  const h = { authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  let id = "";
  await expect
    .poll(
      async () => {
        const r = (await (await fetch(`${BONI}/api/agent/proposals`, { headers: h })).json()) as {
          proposals?: { id: string }[];
        };
        id = r.proposals?.find((p) => JSON.stringify(p).includes("Revisión inventada"))?.id ?? "";
        return id;
      },
      { timeout: 45_000 },
    )
    .not.toBe("");
  // What a click on its dashed event does in Boni Calendar.
  await main.evaluate((pid) => (window as unknown as Bridges).boniNotes.openProposal(pid), id);
  const peek = await peekPage();
  await expect.poll(peekVisible).toBe(true);
  await expect(peek.locator(".peek-login, .pp-title").first()).toBeVisible();
  if (await peek.locator(".peek-login").isVisible()) {
    await peek.getByLabel("Usuario").fill("ejemplo");
    await peek.getByLabel("Contraseña").fill(PASSWORD);
    await peek.getByRole("button", { name: "Entrar" }).click();
  }
  await expect(peek.locator(".peek-head")).toContainText("Propuesta");
  await expect(peek.locator(".pp-title")).toHaveText("Revisión inventada");
  await peek.screenshot({ path: join(SHOTS, "calendar-peek-proposal.png") });
  await peek.getByRole("button", { name: "Aceptar" }).click();
  await expect.poll(peekVisible, { timeout: 15_000 }).toBe(false);
  const rows = (await (
    await fetch(`${BONI}/api/data/types/t_docencia/rows`, { headers: h })
  ).json()) as { rows: unknown[] };
  expect(JSON.stringify(rows.rows)).toContain("Revisión inventada");
  // A bad id never reaches the peek.
  const bad = await main.evaluate(() =>
    (window as unknown as Bridges).boniNotes.openProposal("../x"),
  );
  expect(bad).toMatchObject({ ok: false });
});

test("A-52 · a new version installed: it starts again once nothing is being written, and never twice", async () => {
  const run = app as ElectronApplication;
  await run.evaluate(({ app }) => {
    const w = globalThis as unknown as { said: string[]; quit(): void };
    w.said = [];
    w.quit = app.quit.bind(app);
    app.relaunch = (o) => void w.said.push(`relaunch ${o?.args?.join(" ")}`);
    app.quit = () => void w.said.push("quit");
  });
  const said = () => run.evaluate(() => (globalThis as unknown as { said: string[] }).said);
  // An event's card open, only looked at (the test before may leave one), does not hold it.
  await main.evaluate(() => {
    const card = document.createElement("div");
    card.setAttribute("role", "dialog");
    document.body.append(card);
  });
  const updated = () =>
    run.evaluate(
      ({ app }) => void app.emit("second-instance", {}, ["boni-calendar", "--updated"], "/"),
    );
  try {
    await main.evaluate(() => {
      const field = document.createElement("input");
      field.id = "written";
      document.body.append(field);
      field.focus();
    });
    await updated();
    // Asked, the page answers before anything else does: still nothing after its answer.
    await main.evaluate(() => document.activeElement?.id);
    expect(await said()).toEqual([]);
    await main.evaluate(() => document.getElementById("written")?.remove());
    await expect.poll(said, { timeout: 10_000 }).toEqual(["relaunch ", "quit"]);
    await updated();
    expect(await said()).toEqual(["relaunch ", "quit"]);
  } finally {
    // The app really quits for the suite's own closing.
    await run.evaluate(({ app }) => {
      app.quit = (globalThis as unknown as { quit(): void }).quit;
    });
  }
});

// ---- task 280: what is written in the peek, however the calendar goes ----

/** The app of the test before, quit whole. */
async function again(...args: string[]) {
  await app?.close();
  await launch(...args);
}
const setPrefs = (patch: Record<string, unknown>) =>
  main.evaluate((p) => (window as unknown as Bridges).boniDesktop.setPrefs(p), patch);
/** The note in the peek, signed in if it asks, its caret at the end of its text. */
async function writing(address = BONI): Promise<Page> {
  expect(await setPrefs({ boniUrl: address })).toMatchObject({ ok: true });
  await doubleClick();
  const peek = await peekPage(address);
  await expect(peek.locator(".peek-login, .row-doc .blk-input").first()).toBeVisible();
  if (await peek.locator(".peek-login").isVisible()) {
    await peek.getByLabel("Usuario").fill("ejemplo");
    await peek.getByLabel("Contraseña").fill(PASSWORD);
    await peek.getByRole("button", { name: "Entrar" }).click();
  }
  const line = peek.locator(".row-doc .blk-input").first();
  await expect(line).toContainText("Preparar el");
  await line.click();
  await peek.keyboard.press("End");
  return peek;
}
/** The note as the server has it. */
async function onServer(): Promise<string> {
  const login = await fetch(`${BONI}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device: "pruebas" }),
  });
  const { token } = (await login.json()) as { token: string };
  const row = await fetch(`${BONI}/api/data/rows/${noteId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return JSON.stringify(await row.json());
}
/** Where something typed in the peek waits, as the shell keeps it. */
const waits = (): string[] =>
  JSON.parse(readFileSync(join(dir, "electron", "peek-origins.json"), "utf8")).waits;

test("D-94 · not running in the background, the window closed just after typing in the peek: it reaches the server", async () => {
  await again();
  expect(await setPrefs({ background: false })).toMatchObject({ ok: true });
  const peek = await writing();
  await peek.keyboard.type(" Dicho al cerrar.");
  const run = app as ElectronApplication;
  const gone = run.waitForEvent("close");
  await run.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (w.webContents.getURL().startsWith("file:")) w.close();
  });
  await gone;
  app = null;
  expect(await onServer()).toContain("Dicho al cerrar.");
});

test("D-94 · typed in the peek without the server: it goes when the calendar starts again, with no window seen", async () => {
  await again();
  expect(await setPrefs({ background: true })).toMatchObject({ ok: true });
  const peek = await writing();
  await serverDown();
  await peek.keyboard.type(" Sin conexión.");
  await expect.poll(waits, { timeout: 15_000 }).toEqual([BONI]);
  await app?.close();
  app = null;
  expect(waits()).toEqual([BONI]);
  await serverUp();
  await launch("--hidden");
  const run = app as unknown as ElectronApplication;
  await expect.poll(onServer, { timeout: 45_000 }).toContain("Sin conexión.");
  await expect.poll(waits, { timeout: 15_000 }).toEqual([]);
  const seen = await run.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some((w) => w.isVisible()),
  );
  expect(seen).toBe(false);
});

test("A-61 · the calendar signed out: the peek is too, with nothing of the account in it, and what was typed waits for it", async () => {
  await again();
  const peek = await writing();
  await serverDown();
  await peek.keyboard.type(" Antes de salir.");
  await main.evaluate((url) => (window as unknown as Bridges).boniNotes.signedOut(url), BONI);
  expect(await peekVisible()).toBe(false);
  await serverUp();
  await doubleClick();
  const next = await peekPage();
  await expect(next.getByText("Inicia sesión una vez")).toBeVisible();
  const kept = await next.evaluate(() => Object.keys(localStorage));
  expect(kept).not.toContain("boni:token");
  await expect(next.locator("body")).not.toContainText("Clase de ejemplo");
  expect(await onServer()).not.toContain("Antes de salir.");
  await writing();
  await expect.poll(onServer, { timeout: 30_000 }).toContain("Antes de salir.");
});

const tokenOf = (peek: Page) => peek.evaluate(() => localStorage.getItem("boni:token"));
const session = async (token: string | null) =>
  (
    await fetch(`${BONI}/api/data/rows/${noteId}`, {
      headers: { authorization: `Bearer ${token}` },
    })
  ).status;

test("A-61 · signed out and the calendar ended in the middle: the next start closes the peek's session, on the server too", async () => {
  await again();
  await writing();
  await again();
  const token = await tokenOf(await writing());
  expect(await session(token)).toBe(200);
  const run = app as ElectronApplication;
  const gone = run.waitForEvent("close");
  await main.evaluate((url) => void (window as unknown as Bridges).boniNotes.signedOut(url), BONI);
  run.process().kill("SIGKILL");
  await gone;
  expect(await session(token)).toBe(200);
  await launch();
  await expect.poll(() => session(token), { timeout: 15_000 }).toBe(401);
  await doubleClick();
  await expect((await peekPage()).getByText("Inicia sesión una vez")).toBeVisible();
});

test("D-94 A-61 · Boni's address changed: what was typed at the one before still goes, and signing out closes the session at both", async () => {
  await again();
  const other = BONI.replace("127.0.0.1", "localhost");
  const before = await writing(other);
  const old = await tokenOf(before);
  await serverDown();
  await before.keyboard.type(" En la otra dirección.");
  await expect.poll(waits, { timeout: 15_000 }).toEqual([other]);
  await setPrefs({ boniUrl: BONI });
  // The window of the address before goes: nobody is left to send it but the shell.
  await main.evaluate(
    (id) =>
      (window as unknown as Bridges).boniNotes.openNote(id, { peek: true }).catch(() => undefined),
    noteId,
  );
  await serverUp();
  const token = await tokenOf(await writing());
  expect(waits()).toEqual([other]);
  await again("--hidden");
  await expect.poll(onServer, { timeout: 45_000 }).toContain("En la otra dirección.");
  await main.evaluate((url) => (window as unknown as Bridges).boniNotes.signedOut(url), BONI);
  expect([await session(old), await session(token)]).toEqual([401, 401]);
});

test("D-94 · a note asked for while something waits at another address: its window, still loading, is not taken to send it", async () => {
  await again();
  const other = BONI.replace("127.0.0.1", "localhost");
  const before = await writing(other);
  await serverDown();
  await before.keyboard.type(" Mientras carga.");
  await expect.poll(waits, { timeout: 15_000 }).toEqual([other]);
  await setPrefs({ boniUrl: BONI });
  await app?.close();
  await serverUp();
  await launch();
  // Its page takes longer to come than the calendar takes to send what waits (4 s after it starts).
  await (app as ElectronApplication).evaluate(({ session }, slow) => {
    session
      .fromPartition("persist:boni-peek")
      .webRequest.onBeforeRequest({ urls: [`${slow}/boni/*peek=1*`] }, (_d, go) => {
        setTimeout(() => go({}), 6000);
      });
  }, BONI);
  expect(await doubleClick()).toMatchObject({ ok: true });
  await expect((await peekPage(BONI)).locator(".peek-login, .row-doc").first()).toBeVisible();
  expect(await peekVisible()).toBe(true);
  // And what waited goes all the same, once nobody is looking.
  await again("--hidden");
  await expect.poll(onServer, { timeout: 45_000 }).toContain("Mientras carga.");
});

test("I-49 · its page ended by itself, the calendar's window is loaded again", async () => {
  await again();
  const run = app as ElectronApplication;
  await run.evaluate(({ BrowserWindow }) => {
    for (const w of BrowserWindow.getAllWindows())
      if (w.webContents.getURL().startsWith("file:")) w.webContents.forcefullyCrashRenderer();
  });
  const says = () =>
    run.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) =>
        x.webContents.getURL().startsWith("file:"),
      );
      if (!w || w.webContents.isCrashed()) return 0;
      // Asked while its page is only starting, the question may never be answered: the next one is.
      const sees = w.webContents
        .executeJavaScript("document.querySelectorAll('h1').length")
        .catch(() => 0);
      return Promise.race([sees, new Promise<number>((r) => setTimeout(() => r(0), 1000))]);
    });
  await expect.poll(says, { timeout: 20_000 }).toBeGreaterThan(0);
});

test("I-49 · the screen it was last on is gone: the calendar opens on one there is", async () => {
  await app?.close();
  writeFileSync(
    join(dir, "electron", "window-state.json"),
    JSON.stringify({ x: 9000, y: 9000, width: 1000, height: 700, maximized: false }),
  );
  await launch();
  const at = await (app as unknown as ElectronApplication).evaluate(({ BrowserWindow, screen }) => {
    const b = BrowserWindow.getAllWindows()[0]?.getBounds();
    const s = screen.getPrimaryDisplay().bounds;
    return { x: b?.x ?? -1, y: b?.y ?? -1, right: s.x + s.width, bottom: s.y + s.height };
  });
  expect(at.x).toBeLessThan(at.right);
  expect(at.y).toBeLessThan(at.bottom);
});
