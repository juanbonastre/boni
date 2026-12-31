// Electron shell for Boni Calendar: loads the built web UI and remembers the window size.
// Env vars (benchmark only):
//   BONI_START_QUERY  query string appended to the page URL, e.g. "sample&bench=auto" (a build with BONI_TEST_PAGES=1)
//   BONI_BENCH_OUT    file where the benchmark result is written (the app then quits)
//   BONI_SCREENSHOT   file where a PNG of the window is written after load (the app then quits)
const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  net,
  powerMonitor,
  screen,
  session,
  shell,
  Tray,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const {
  autostartDir,
  boniOrigin,
  eventIn,
  loadPrefs,
  savePrefs,
  serverOrigin,
  setAutostart,
  writeWhole,
} = require("./desktop-prefs.cjs");
const { bodyText, createReminders } = require("./reminders.cjs");

const PACKAGED_UI = path.join(__dirname, "web", "index.html");
const DEV_UI = path.join(__dirname, "..", "calendar-web", "dist", "index.html");
const UI = fs.existsSync(PACKAGED_UI) ? PACKAGED_UI : DEV_UI;

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), "utf8"));
  } catch {
    return {};
  }
}

function saveState(win) {
  if (win.isDestroyed()) return;
  const bounds = win.getNormalBounds();
  try {
    fs.writeFileSync(stateFile(), JSON.stringify({ ...bounds, maximized: win.isMaximized() }));
  } catch {
    // The window state is a convenience; ignore write errors.
  }
}

// ---- running in the background (Settings → Desktop): the tray, closing hides, starting with the session ----
const prefsFile = () => path.join(app.getPath("userData"), "desktop.json");
let prefs = { background: true, autostart: false, boniUrl: "" };
let tray = null;
let quitting = false;
let trayLabels = { open: "Abrir Boni Calendar", quit: "Salir" };

/** The calendar's window; the peek is another one, its child. */
let mainWin = null;
/** A page that has just been loaded again and ends once more is left until its window is asked for. */
const MEND_MS = 60_000;
/**
 * A page that ends by itself (no memory, a fault of Chromium's) leaves its window dead, and closing it only hides it: it
 * is loaded again (task 280).
 */
function mend(win) {
  let last = 0;
  win.webContents.on("render-process-gone", (_e, { reason }) => {
    if (reason === "clean-exit" || quitting || Date.now() - last < MEND_MS) return;
    last = Date.now();
    setImmediate(() => !win.isDestroyed() && win.webContents.reload());
  });
}
/** Whether a window kept at `x`, `y` can be reached on the screens there are now (one may have been unplugged). */
const onScreen = ({ x, y }) =>
  screen.getAllDisplays().some(({ workArea: a }) => {
    const [dx, dy] = [x - a.x, y - a.y];
    return dx > -40 && dy > -20 && dx < a.width - 40 && dy < a.height - 20;
  });
function showWindow() {
  const win = mainWin;
  if (!win) return createWindow(false);
  if (win.webContents.isCrashed()) win.webContents.reload();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function updateTray() {
  if (!prefs.background) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, "icon.png")).resize({ width: 22 });
    tray = new Tray(icon);
    tray.setToolTip("Boni Calendar");
    tray.on("click", showWindow);
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: trayLabels.open, click: showWindow },
      { type: "separator" },
      {
        label: trayLabels.quit,
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

/** The program a session starts: the AppImage when it runs as one, otherwise the installed app. */
const execPath = () => process.env.APPIMAGE || process.execPath;

function applyPrefs(next) {
  prefs = next;
  savePrefs(prefsFile(), prefs);
  setAutostart(autostartDir(), prefs.autostart, execPath());
  updateTray();
}

ipcMain.handle("desktop:get-prefs", () => prefs);
ipcMain.handle("desktop:set-prefs", (_e, patch) => {
  const next = { ...prefs };
  if (typeof patch?.background === "boolean") next.background = patch.background;
  if (typeof patch?.autostart === "boolean") next.autostart = patch.autostart;
  if (patch?.boniUrl !== undefined) {
    const origin = boniOrigin(patch.boniUrl);
    if (origin === null) return { ok: false, code: "boni-url", message: "Bad address" };
    if (origin !== next.boniUrl) void dropPeek();
    next.boniUrl = origin;
  }
  try {
    applyPrefs(next);
    return { ok: true, value: prefs };
  } catch (e) {
    return { ok: false, code: "prefs", message: String(e.message ?? e) };
  }
});
// The tray's menu speaks the app's language (the page tells it).
ipcMain.on("desktop:labels", (_e, labels) => {
  if (typeof labels?.open === "string" && typeof labels?.quit === "string") {
    trayLabels = { open: labels.open, quit: labels.quit };
    updateTray();
  }
});

function createWindow(hidden = false) {
  const bench = Boolean(process.env.BONI_BENCH_OUT || process.env.BONI_SCREENSHOT);
  const saved = bench ? {} : loadState();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(saved.width ?? 1440, area.width),
    height: Math.min(saved.height ?? 900, area.height),
    ...(Number.isFinite(saved.x) && Number.isFinite(saved.y) && onScreen(saved)
      ? { x: saved.x, y: saved.y }
      : {}),
    minWidth: 900,
    minHeight: 600,
    title: "Boni Calendar",
    show: !hidden,
    icon: path.join(__dirname, "icon.png"),
    backgroundColor: "#16171a",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  mainWin = win;
  mend(win);
  // The peek goes with it: hidden on its own it would keep the app running with no window.
  win.on("closed", () => {
    mainWin = null;
    void dropPeek();
  });
  if (saved.maximized) win.maximize();
  win.webContents.setVisualZoomLevelLimits(1, 1); // pinch must not zoom the page: Ctrl+wheel zooms the hours
  // A click in the calendar puts the peek away (it stays while the owner works in other apps).
  win.webContents.on("input-event", (_e, input) => {
    if (input.type === "mouseDown") hidePeek();
  });
  win.loadFile(UI, { search: process.env.BONI_START_QUERY ?? "" });
  if (process.env.BONI_SCREENSHOT) {
    win.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        const image = await win.webContents.capturePage();
        fs.writeFileSync(process.env.BONI_SCREENSHOT, image.toPNG());
        app.quit();
      }, 2500);
    });
  }
  if (!bench) {
    win.on("close", (e) => {
      saveState(win);
      // In the background the window only hides: the calendar keeps running for its reminders.
      if (prefs.background && !quitting) {
        e.preventDefault();
        hidePeek();
        win.hide();
      } else if (!quitting) {
        // The app goes with its window: as «Salir», so what the peek or this page is sending has its moment too.
        e.preventDefault();
        app.quit();
      }
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  }
}

// ---- where an event's note opens (Boni's desktop app; the notes themselves live in Boni) ----
class NoteError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}
/** A record's id as the calendar knows its rows (notes have no paths): a plain one, checked before any link. */
function recordId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
    throw new NoteError("bad-id", `Bad record id: ${id}`);
  return id;
}

/** Handlers answer `{ ok: true, value }` or `{ ok: false, code, message }`; errors never cross IPC as exceptions. */
function handle(channel, fn) {
  ipcMain.handle(channel, async (e, ...args) => {
    try {
      return { ok: true, value: await fn.apply({ sender: e.sender }, args) };
    } catch (e) {
      return { ok: false, code: e.code ?? "error", message: String(e.message ?? e) };
    }
  });
}

// External calendars: the page asks, the main process downloads (no cross-origin rules here). Only
// http(s), with a time limit and a size limit; the answer is the text.
const FETCH_LIMIT = 20 * 1024 * 1024;
ipcMain.handle("net:fetch-text", async (_e, url) => {
  try {
    const u = new URL(String(url));
    if (u.protocol !== "https:" && u.protocol !== "http:")
      throw new Error("Only http(s) addresses");
    const r = await net.fetch(u.href, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    if (text.length > FETCH_LIMIT) throw new Error("Too large");
    return { ok: true, value: text };
  } catch (e) {
    return { ok: false, code: "fetch", message: String(e.message ?? e) };
  }
});

// Reminders: the page hands over the notices of the next hours; each shows at its time as a system
// notification, and a click brings the window up on that event (`reminders.cjs`).
let noticePage = null;
let reminders = null;
/** The notifications on screen, kept until clicked or closed (Electron drops the events of one it collected). */
const notifications = new Set();
function showNotice(n) {
  const note = new Notification({ title: n.title, body: bodyText(n.body) });
  notifications.add(note);
  note.on("close", () => notifications.delete(note));
  note.on("click", () => {
    notifications.delete(note);
    showWindow();
    if (noticePage && !noticePage.isDestroyed()) noticePage.send("notify:open", n.eventId);
  });
  note.show();
}
// Boni opens an event of an external calendar here (task 386), as `--event=<its id>` at a start or a second start.
let askedEvent = null;
ipcMain.handle("events:take", () => {
  const id = askedEvent;
  askedEvent = null;
  return id;
});
ipcMain.on("notify:schedule", (e, list) => {
  if (!Notification.isSupported()) return;
  noticePage = e.sender;
  if (!reminders) {
    const file = path.join(app.getPath("userData"), "reminders.json");
    reminders = createReminders({ file, show: showNotice });
    // Awake again: what came due meanwhile, at once.
    powerMonitor.on("resume", () => reminders.run());
  }
  reminders.schedule(list);
});
// The account left (A-61): what it had to remind of goes, on the screen and in the system's list too.
ipcMain.on("notify:clear", () => {
  reminders?.schedule([]);
  for (const note of notifications) note.close();
  notifications.clear();
});

handle("notes:open-note", async (rowId, peek, server) => {
  // The notes live in Boni (decided 2026-10-22). Ctrl+click and "Abrir en Boni": Boni's desktop app opens the record
  // (boni://note?id=<its id>: a row's id is its record's). A double click: the calendar's own peek, always (task 170,
  // I-48), a small window with Boni's note page from Boni's server. Links are built here from a checked id, never by
  // the UI.
  const note = recordId(rowId);
  if (peek === true) await showPeek("peek:note", note, server);
  else void shell.openExternal(`boni://note?id=${encodeURIComponent(note)}`);
  return null;
});

handle("links:open", (url) => {
  // An event's video call or another of its links (task 49): the page asks, the system's browser opens it. Only
  // http(s) addresses, checked here; the window itself never navigates away nor opens windows.
  let ok = false;
  try {
    const u = new URL(String(url));
    ok = (u.protocol === "https:" || u.protocol === "http:") && String(url).length <= 2000;
  } catch {}
  if (!ok) throw new NoteError("bad-link", "Bad link");
  void shell.openExternal(String(url));
  return null;
});

handle("notes:open-proposal", async (id, server) => {
  // A proposal waiting in Boni's inbox, drawn dashed in the calendar (plan b2): a click shows its page in the peek,
  // where it is accepted or rejected. Its id is checked here.
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
    throw new NoteError("bad-path", "Bad proposal");
  await showPeek("peek:proposal", id, server);
  return null;
});

// ---------- the note peek (decided 2026-10-22: a window of Boni Calendar) ----------
// Made when it is first asked for; it loads `<Boni's address>/boni/?peek=1` (Boni's page, logged in once with its own
// session, kept in its own partition) and is sent the note to show. The address is the one of Settings → Desktop, or
// with none the server the calendar itself uses, which is Boni's (task 170: before, Boni's own peek opened then). Only that origin is ever loaded in it; its preload gives
// the page three calls (ready, hide, open in Boni) and the notes. It is the calendar window's child (above it, not
// above other apps) and stays while the owner works in other apps; a click in the calendar, Esc or its × put it away.
let peekWin = null;
let peekReady = null;
let peekOrigin = "";
const PEEK_PARTITION = "persist:boni-peek";
/** How long its page may take to load and say that it listens. */
const PEEK_MS = 12_000;
/** The peek, loading from `origin`: whether its page listens (false: it could not be loaded). */
function makePeek(origin) {
  if (peekWin && !peekWin.isDestroyed()) {
    if (peekOrigin === origin) return peekReady;
    dropPeek();
  }
  peekOrigin = origin;
  remember("used", origin, true);
  peekWin = new BrowserWindow({
    width: 760,
    height: 640,
    minWidth: 420,
    minHeight: 320,
    show: false,
    frame: false,
    skipTaskbar: true,
    title: "Boni Calendar",
    icon: path.join(__dirname, "icon.png"),
    backgroundColor: "#16171a",
    webPreferences: {
      preload: path.join(__dirname, "peek-preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      partition: PEEK_PARTITION,
    },
  });
  const contents = peekWin.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (e, url) => {
    let ok = false;
    try {
      ok = new URL(url).origin === origin;
    } catch {}
    if (!ok) e.preventDefault();
  });
  const win = peekWin;
  // Its page ended by itself: another is made when it is asked for.
  contents.on("render-process-gone", (_e, { reason }) => {
    if (reason !== "clean-exit") setImmediate(() => !win.isDestroyed() && win.destroy());
  });
  win.on("closed", () => {
    if (peekWin !== win) return;
    peekWin = null;
    peekReady = null;
  });
  peekReady = new Promise((resolve) => {
    const done = (listens) => {
      clearTimeout(late);
      ipcMain.removeListener("peek:ready", ready);
      resolve(listens);
    };
    const ready = (e) => {
      if (e.sender === contents) done(true);
    };
    const late = setTimeout(() => done(false), PEEK_MS);
    ipcMain.on("peek:ready", ready);
    win.on("closed", () => done(false));
    // The server answered, but not with Boni's page (one without it, a proxy's error).
    contents.on("did-navigate", (_e, _url, status) => {
      if (status >= 400) done(false);
    });
    win.loadURL(`${origin}/boni/?peek=1`).catch(() => done(false));
  });
  return peekReady;
}
/** How long a page has to say goodbye (what was typed in it, kept) before its window goes without it. */
const GOODBYE_MS = 2000;
/** The peek goes, closed as a window is: its page keeps what was typed in it. Resolved once it has gone. */
function dropPeek() {
  const win = peekWin;
  peekWin = null;
  peekReady = null;
  if (!win || win.isDestroyed()) return Promise.resolve();
  return new Promise((resolve) => {
    const late = setTimeout(() => !win.isDestroyed() && win.destroy(), GOODBYE_MS);
    win.once("closed", () => {
      clearTimeout(late);
      resolve();
    });
    win.hide();
    win.close();
  });
}

// ---------- the peek without anyone looking (task 280) ----------
// What was typed in it without a connection is kept by its page, in its partition: the page says so (`peek:waits`), and
// the address stays written here, so it is loaded unseen, at the start and every minute, until all of it has gone.
/**
 * By address (more than one: Boni's in Settings was changed): where something waits, where the peek was opened, and where
 * its session has yet to be closed (written before it is done: the calendar may be quit in the middle).
 */
const peekFile = () => path.join(app.getPath("userData"), "peek-origins.json");
let peekOrigins = null;
function originsOf(what) {
  if (!peekOrigins) {
    let kept = null;
    try {
      kept = JSON.parse(fs.readFileSync(peekFile(), "utf8"));
    } catch {
      // none yet
    }
    const list = (v) => (Array.isArray(v) ? v.map(serverOrigin).filter(Boolean) : []);
    peekOrigins = { waits: list(kept?.waits), used: list(kept?.used), out: list(kept?.out) };
  }
  return peekOrigins[what];
}
function remember(what, origin, yes) {
  const had = originsOf(what);
  if (had.includes(origin) === yes) return;
  peekOrigins[what] = yes ? [...had, origin] : had.filter((o) => o !== origin);
  try {
    writeWhole(peekFile(), JSON.stringify(peekOrigins));
  } catch {
    // known until the calendar is quit
  }
}
ipcMain.on("peek:waits", (e, yes) => {
  e.returnValue = null;
  const origin = serverOrigin(e.sender.getURL());
  if (origin) remember("waits", origin, yes === true);
});
let sentLast = "";
/** Notes and proposals asked for and not on the screen yet: their window, still loading, is not taken to send. */
let asked = 0;
async function sendWaiting() {
  // Asking for one has just tried to close what sessions are left (`showAsked`): that waits for the next minute too.
  if (quitting || asked > 0) return;
  if (originsOf("out").length > 0) return void closeSessions();
  if (signingOut || (peekWin && !peekWin.isDestroyed() && peekWin.isVisible())) return;
  // One address after another: one that cannot send (signed out) does not hold the rest.
  const waits = originsOf("waits");
  const origin = waits[(waits.indexOf(sentLast) + 1) % waits.length];
  if (!origin) return;
  sentLast = origin;
  const ready = makePeek(origin);
  if (!(await ready) && peekReady === ready) void dropPeek();
}

/** What Boni's page keeps of an account in a browser (apps/boni-web/src/host.ts), but for what was typed and waits. */
const FORGET = `(() => {
  const token = localStorage.getItem("boni:token");
  const waits = ["unsent.json", "held-cells.json", "set-aside.json", "queue.json"].map((n) => "boni:store:" + n);
  for (const k of Object.keys(localStorage))
    if (k === "boni:token" || (k.startsWith("boni:store:") && !waits.includes(k))) localStorage.removeItem(k);
  try {
    const s = JSON.parse(localStorage.getItem("boni:settings") ?? "{}");
    localStorage.setItem("boni:settings", JSON.stringify({ ...s, user: "" }));
  } catch {}
  return token;
})()`;
/** `work`, or a failure: what is asked of a page that ends is never answered. */
const within = (ms, work) =>
  Promise.race([
    work,
    new Promise((_, no) => setTimeout(() => no(new Error("no answer in time")), ms)),
  ]);
/** The sessions being closed, while they are. */
let signingOut = null;
/**
 * The calendar's account is out, and the peek's session of its own with it: its last words sent, its window closed, its
 * copies off this computer, and its session ended on the server. Done on an empty page of that address, given here, so
 * it needs neither the server nor a Boni that knows of it. What was typed and not sent waits for its account.
 */
async function signPeekOut(origin) {
  if (peekWin && !peekWin.isDestroyed()) {
    const win = peekWin;
    win.hide();
    await within(1000, win.webContents.executeJavaScript("document.activeElement?.blur()")).catch(
      () => undefined,
    );
    await new Promise((r) => setTimeout(r, 1500));
    await dropPeek();
  }
  const ses = session.fromPartition(PEEK_PARTITION);
  const scheme = new URL(origin).protocol.slice(0, -1);
  const win = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, partition: PEEK_PARTITION },
  });
  let token = null;
  ses.protocol.handle(
    scheme,
    () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }),
  );
  try {
    await within(5000, win.loadURL(`${origin}/boni/`));
    token = await within(5000, win.webContents.executeJavaScript(FORGET));
  } finally {
    ses.protocol.unhandle(scheme);
    win.destroy();
  }
  ses.flushStorageData();
  await ses.clearCache();
  // Without a connection it ends by itself after 90 idle days, as Boni's.
  if (typeof token === "string" && token)
    await within(
      2000,
      net.fetch(`${origin}/api/v1/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: "{}",
      }),
    ).catch(() => undefined);
}
/** Closes the sessions that have to be; one that could not be stays written, for the next minute or the next start. */
function closeSessions() {
  if (signingOut || originsOf("out").length === 0) return signingOut ?? Promise.resolve();
  signingOut = (async () => {
    const tried = new Set();
    for (;;) {
      const origin = originsOf("out").find((o) => !tried.has(o));
      if (!origin) break;
      tried.add(origin);
      try {
        await signPeekOut(origin);
        remember("out", origin, false);
        remember("used", origin, false);
      } catch (e) {
        console.error(`the peek's session is not closed yet: ${e.message}`);
      }
    }
    signingOut = null;
  })();
  return signingOut;
}
handle("notes:signed-out", async (server) => {
  for (const o of [...originsOf("used"), prefs.boniUrl, serverOrigin(server)])
    if (o) remember("out", o, true);
  await closeSessions();
  return null;
});
/**
 * Shows the peek on a note (`peek:note`, its record's id) or a proposal (`peek:proposal`, its id). `server`: the
 * calendar's own, as its page has it. Its page not loaded, the next time tries again.
 */
async function showPeek(channel, value, server) {
  asked += 1;
  try {
    await showAsked(channel, value, server);
  } finally {
    asked -= 1;
  }
}
async function showAsked(channel, value, server) {
  const origin = prefs.boniUrl || serverOrigin(server);
  if (!origin) throw new NoteError("no-address", "No address of Boni's");
  await closeSessions();
  // Never the account before's note, nor a session that is still to be closed.
  if (originsOf("out").includes(origin)) throw new NoteError("offline", "A session is not closed");
  const ready = makePeek(origin);
  if (!(await ready)) {
    if (peekReady === ready) void dropPeek();
    throw new NoteError("offline", "Boni's page did not load");
  }
  const win = peekWin;
  // Signed out while it loaded: it is on its way out.
  if (!win || win.isDestroyed() || signingOut) return;
  // Centred on the display where the pointer is (where the double click was).
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [w, h] = win.getSize();
  win.setPosition(Math.round(a.x + (a.width - w) / 2), Math.round(a.y + (a.height - h) / 3));
  // Above the calendar's window only (decided 2026-10-22: not over other apps' windows): its child.
  if (mainWin && win.getParentWindow() !== mainWin) win.setParentWindow(mainWin);
  win.webContents.send(channel, value);
  win.show();
  win.focus();
}
function hidePeek() {
  if (!peekWin || peekWin.isDestroyed() || !peekWin.isVisible()) return;
  peekWin.hide();
  peekWin.webContents.send("peek:note", null);
}
const fromPeek = (e) => !!peekWin && !peekWin.isDestroyed() && e.sender === peekWin.webContents;
ipcMain.on("peek:hide", (e) => fromPeek(e) && hidePeek());
ipcMain.on("peek:open-in-boni", (e, id) => {
  if (!fromPeek(e)) return;
  try {
    void shell.openExternal(`boni://note?id=${encodeURIComponent(recordId(String(id)))}`);
  } catch {
    // not a record's id: nothing
  }
});

/**
 * Boni has just installed a new version of this app (A-52): it starts again, in the tray if it was there. An event being
 * written (a field with the cursor, a new one with no title yet), or a question open, is not cut: it waits until that is
 * done or the window put away. An event only being looked at does not hold it.
 */
async function startUpdated() {
  if (quitting) return;
  const shown = BrowserWindow.getAllWindows().filter((w) => w.isVisible());
  const writing =
    '!!document.querySelector("[aria-modal=true], .title-input:placeholder-shown") || !!document.activeElement?.matches("input, textarea, [contenteditable]")';
  const busy = await Promise.all(
    shown.map((w) => w.webContents.executeJavaScript(writing).catch(() => false)),
  );
  if (busy.includes(true)) {
    setTimeout(startUpdated, 3000);
    return;
  }
  app.relaunch({ args: shown.length > 0 ? [] : ["--hidden"] });
  quitting = true;
  app.quit();
}
ipcMain.on("save-bench", (_e, json) => {
  const out = process.env.BONI_BENCH_OUT;
  if (out) fs.writeFileSync(out, json);
  app.quit();
});

if (
  !process.env.BONI_BENCH_OUT &&
  !process.env.BONI_SCREENSHOT &&
  (!app.requestSingleInstanceLock() || process.argv.includes("--updated"))
) {
  // Another one runs and has been told; or this one was started only to tell it, and there was none.
  app.quit();
} else {
  // Opening the app again (the menu, the dock) shows the one that runs, also from the tray.
  app.on("second-instance", (_e, argv) => {
    if (argv.includes("--updated")) return void startUpdated();
    askedEvent = eventIn(argv) ?? askedEvent;
    showWindow();
    if (askedEvent) mainWin?.webContents.send("events:asked");
  });
  // Quitting waits half a second for what the page is sending (a change made right before: task 56), once.
  let graced = false;
  app.on("before-quit", (e) => {
    quitting = true;
    if (graced || (BrowserWindow.getAllWindows().length === 0 && !signingOut)) return;
    graced = true;
    e.preventDefault();
    // Put away, its page sends what was just typed in it.
    hidePeek();
    // A session of the peek's being closed ends first; if it does not, the next start does it.
    const half = new Promise((r) => setTimeout(r, 500));
    void Promise.all([half, within(6000, signingOut).catch(() => undefined)]).then(() =>
      app.quit(),
    );
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const bench = Boolean(process.env.BONI_BENCH_OUT || process.env.BONI_SCREENSHOT);
    if (!bench) {
      prefs = loadPrefs(prefsFile());
      updateTray();
    }
    askedEvent = eventIn(process.argv);
    // Started with the session: in the tray, the window comes when asked for.
    createWindow(!bench && process.argv.includes("--hidden") && prefs.background);
    app.on("activate", () => !mainWin && createWindow());
    if (!bench) {
      void closeSessions();
      setTimeout(() => void sendWaiting(), 4000);
      setInterval(() => void sendWaiting(), 60_000);
    }
  });
  app.on("window-all-closed", () => {
    if (!prefs.background || quitting) app.quit();
  });
}
