// Electron shell for Boni (same architecture as Boni Calendar's): the built web UI in a main window and in one
// small window per desktop widget, a tray icon, start at login. The main process owns the settings (with the
// device token), the files in ~/.local/share/boni and every request to the server (the API has no CORS, and the
// token never reaches a page). Pages ask through preload.cjs (`window.boniDesktop`).
//
// Env vars (tests): BONI_SCREENSHOT=<file> writes a PNG of the main window after load and quits.
const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  net,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
} = require("electron");
const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { allowedPath, timeoutFor } = require("./paths.cjs");
const F = require("./files.cjs");
const U = require("./uploads.cjs");
const {
  calendarEvent,
  linkIn,
  outsideLink,
  peekScreen,
  screenOfUrl,
  windowScreen,
} = require("./links.cjs");
const { createLive } = require("./live.cjs");
const { createNotices, noticeBody } = require("./notices.cjs");
const S = require("./settings.cjs");
const BK = require("./backup.cjs");
const { createMirror, LOOK_MS: MIRROR_MS } = require("./mirror.cjs");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const W = require("./widgets.cjs");
const { createUnsentWindows, FILE: UNSENT_FILE, OWN: OWN_UNSENT, taken } = require("./unsent.cjs");
const { createCopying } = require("./copying.cjs");
const { changeMade, dropSent, madeWaiting, noteSent } = require("./made.cjs");
const autostart = require("./autostart.cjs");
const { createUpdates, openAgain } = require("./update.cjs");
const { createVoice, EARS, SPEECH } = require("./voice.cjs");
const { createLead } = require("./voice-lead.cjs");

const PACKAGED_UI = path.join(__dirname, "web", "index.html");
const DEV_UI = path.join(__dirname, "..", "boni-web", "dist", "index.html");
const UI = fs.existsSync(PACKAGED_UI) ? PACKAGED_UI : DEV_UI;
const ICON = path.join(__dirname, "icon.png");

const P = S.paths();
let settings = S.loadSettings(P.settings);
// Chromium's own controls (date fields) follow the app's language: 17/10/2026, not 10/17/2026.
app.commandLine.appendSwitch("lang", settings.language === "en" ? "en-GB" : "es-ES");
let widgetList = [];
let mainWindow = null;
let tray = null;
// Quitting (task 119): from «before-quit» on, Boni makes no window. One made while it quits (the peek made ahead, 4 s
// after the start, a link, a widget) is not among the windows the quit closes, so «will-quit» never came and Boni
// stayed, hidden, through every later quit.
let quitting = false;
let labels = {
  open: "Abrir Boni",
  capture: "Apuntar",
  charts: "Gráficas y widgets",
  widgets: "Mostrar widgets",
  autostart: "Abrir al iniciar sesión",
  refresh: "Actualizar",
  settings: "Ajustes",
  quit: "Salir",
  noPassword: "No se pudo pedir la contraseña para actualizar. Abre Boni para volver a intentarlo.",
  copyLate:
    "Las copias del servidor en este equipo llevan {days} días sin ponerse al día. En Ajustes, «Tus datos», pone por qué.",
};
/** What is noted down with a form (D-177), as the app says it: an entry each. */
let forms = [];
const widgetWindows = new Map(); // widget id -> { win, widget }
let lastShown = "";
const layer = W.layerTool();

// ---------- log: a small file to understand what happened on this computer (never the token) ----------
function log(msg) {
  try {
    fs.mkdirSync(P.data, { recursive: true });
    if (fs.existsSync(P.log) && fs.statSync(P.log).size > 200_000) {
      const lines = fs.readFileSync(P.log, "utf8").split("\n");
      fs.writeFileSync(P.log, `${lines.slice(-500).join("\n")}\n`);
    }
    const d = new Date();
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
    fs.appendFileSync(P.log, `${local.replace("T", " ")} ${msg}\n`);
  } catch {
    // logging is best effort
  }
}

function save() {
  S.saveSettings(P.settings, settings);
}

/** The program a session starts: the AppImage when it runs as one, otherwise the installed app. */
const execPath = () => process.env.APPIMAGE || process.execPath;
const packaged = () => app.isPackaged;

let sessionEnded = false;
/** Whether an account is in, as far as is known here. */
const inAccount = () => Boolean(settings.serverUrl && settings.token && !sessionEnded);
let liveUnsupported = false; // a server from before live changes (0.2.x)

function clientSettings() {
  return S.clientView(settings, {
    autostart: autostart.isOn(P.autostart),
    layerAvailable: Boolean(layer),
    live: live.live,
    liveUnsupported,
    sessionEnded,
    backupRunning,
    mirrorNow: mirror.view(),
  });
}

function broadcast(event, except) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && w.webContents !== except) w.webContents.send("boni:event", event);
  }
}

/** The last list of a widget: of «Hoy» (task 325), or of a view he saved (task 336; `viewFile`, the page's core/viewWidget.ts). */
const isListFile = (name) => name === "today.json" || String(name).startsWith("view-");
/**
 * The session ended from elsewhere with Boni only in the tray: the copy of the collections leaves this computer then,
 * and not when somebody opens the window (docs/datos.md DT-44). An open window empties it itself.
 */
function dropCopy() {
  copying.drop();
  if (mainWindow || ownWindows.size) return;
  dropSent(P.store);
  // And its widgets with their numbers, or the next start would show them until the server says so again.
  for (const n of storeNames())
    if (n.startsWith("chart-") || n === "widgets.json" || isListFile(n))
      fs.rmSync(path.join(P.store, n), { force: true });
  void session.defaultSession.clearStorageData({ storages: ["indexdb"] });
}

// ---------- the server's live changes: one connection for every window ----------
const live = createLive({
  fetch: (url, init) => net.fetch(url, init),
  target: () =>
    settings.serverUrl && settings.token
      ? { serverUrl: settings.serverUrl, token: settings.token }
      : null,
  onChange: (what) => {
    if (what === "unsupported" || (what === "all" && liveUnsupported)) {
      liveUnsupported = what === "unsupported";
      broadcast({ type: "settings", settings: clientSettings() });
      if (what === "unsupported") return;
    }
    if (what === "session") {
      sessionEnded = true;
      reconcileWidgets();
      closeNotices();
      broadcast({ type: "settings", settings: clientSettings() });
      dropCopy();
      return;
    }
    // Some record or another: only a widget with a list asks for it (tasks 325 and 336); every other has its own way to know.
    if (what !== "records") copying.changed();
    broadcast({ type: "changed", what });
  },
  onState: (on) => {
    broadcast({ type: "settings", settings: clientSettings() });
    if (!on) return;
    // The server is back: what waited for it goes, also with only the tray, and its copy is brought up to date.
    setTimeout(() => {
      sendWaiting();
      bringCopy();
    }, 2000);
  },
  log,
});

// ---------- Boni's notices (task 62): a system notification for each, with the window open or only the tray ----------
/** The notifications on screen, kept until clicked or closed (Electron drops the events of one it collected). */
const notifications = new Set();
function showNotice(text, screen, silent) {
  const body = noticeBody(text);
  // Nobody in: nothing of the account is said, though its stream were still open.
  if (!body || sessionEnded || !Notification.isSupported()) return;
  // Without sound, and on Linux without taking the screen: low urgency goes straight to the system's list (D-171).
  const quiet = silent ? { silent: true, urgency: "low" } : {};
  const n = new Notification({ title: "Boni", body, icon: ICON, ...quiet });
  notifications.add(n);
  n.on("click", () => {
    notifications.delete(n);
    // A notice about a run (AU-102) opens it in its automation's «Ejecuciones», and what was left undone, «Hoy».
    openMain(screen ?? undefined);
  });
  n.on("close", () => notifications.delete(n));
  n.show();
  log(silent ? "notice shown, silent" : "notice shown");
}
/** Nobody is in: the notices still on the screen, or in the system's list, go (A-61). */
function closeNotices() {
  for (const n of notifications) n.close();
  notifications.clear();
}
const notices = createNotices({
  fetch: (url, init) => net.fetch(url, init),
  target: () =>
    settings.serverUrl && settings.token
      ? { serverUrl: settings.serverUrl, token: settings.token }
      : null,
  onNotice: showNotice,
  // An automation's run as it goes (F14d P2): to every window, which «Ejecuciones» follows.
  onRun: (run) => broadcast({ type: "run", ...run }),
  log,
});

// ---------- main window (its size and place are remembered, as Boni Calendar's) ----------
const windowStateFile = () => path.join(P.config, "window-state.json");
/** What every window of Boni's asks of Electron: its page only talks through the preload. */
const WEB = {
  preload: path.join(__dirname, "preload.cjs"),
  contextIsolation: true,
  sandbox: true,
};

function windowState() {
  const area = screen.getPrimaryDisplay().workArea;
  const saved = readJson(windowStateFile()) ?? {};
  const width = Math.min(Number(saved.width) || 1440, area.width);
  const height = Math.min(Number(saved.height) || 900, area.height);
  const fits =
    Number.isFinite(saved.x) && Number.isFinite(saved.y) && onScreen({ x: saved.x, y: saved.y });
  return {
    width,
    height,
    ...(fits ? { x: saved.x, y: saved.y } : {}),
    maximized: Boolean(saved.maximized),
  };
}

function saveWindowState(win) {
  if (win.isDestroyed()) return;
  try {
    fs.mkdirSync(P.config, { recursive: true });
    fs.writeFileSync(
      windowStateFile(),
      JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }),
    );
  } catch {
    // a convenience: ignore write errors
  }
}

/** A window whose page has just been loaded again and ends once more is left: it would go on for ever. */
const MEND_MS = 60_000;
/**
 * A page that ends by itself (no memory, a fault of Chromium's) leaves its window dead, and Boni goes on in the tray
 * with it: it is loaded again (task 280). `ready`: what the shell knew of the page that is gone.
 */
function mend(win, ready = () => {}) {
  let last = 0;
  win.webContents.on("render-process-gone", (_e, { reason }) => {
    if (reason === "clean-exit" || quitting) return;
    log(`a window's page ended by itself: ${reason}`);
    if (Date.now() - last < MEND_MS) return;
    last = Date.now();
    setImmediate(() => {
      if (win.isDestroyed()) return;
      ready();
      win.webContents.reload();
    });
  });
}

/** The main window is there only to send what waits (`sendWaiting`): nobody has asked for it. */
let mainUnseen = false;
function openMain(screenId, unseen = false) {
  if (quitting) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    const state = windowState();
    mainUnseen = unseen;
    mainWindow = new BrowserWindow({
      width: state.width,
      height: state.height,
      ...(state.x !== undefined ? { x: state.x, y: state.y } : {}),
      minWidth: 640,
      minHeight: 480,
      title: "Boni",
      icon: ICON,
      backgroundColor: "#16171a",
      autoHideMenuBar: true,
      show: false,
      webPreferences: WEB,
    });
    // Maximizing shows it.
    if (state.maximized && !unseen) mainWindow.maximize();
    mainWindow.loadFile(UI);
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    mainWindow.webContents.on("did-finish-load", applyZoom);
    const win = mainWindow;
    mend(win, () => {
      mainListening = false;
    });
    win.on("close", () => mainWindow !== win || mainUnseen || saveWindowState(win));
    mainWindow.once("ready-to-show", () => mainUnseen || mainWindow?.show());
    // Closing the window frees it; Boni goes on in the tray with its widgets.
    mainWindow.on("closed", () => {
      if (mainWindow === win) {
        mainWindow = null;
        mainUnseen = false;
      }
      if (!windowsOpen()) startUpdated();
    });
    // What to show waits until the page listens (it says so after starting): sent when it has only loaded, a
    // boni:// link that started Boni (Boni Calendar's "Abrir en Boni") was lost and had to be clicked twice.
    mainListening = false;
    mainPending = screenId ?? null;
    if (process.env.BONI_SCREENSHOT) {
      mainWindow.webContents.once("did-finish-load", () =>
        setTimeout(async () => {
          const image = await mainWindow.webContents.capturePage();
          fs.writeFileSync(process.env.BONI_SCREENSHOT, image.toPNG());
          quitting = true;
          app.quit();
        }, 2500),
      );
    }
    return;
  }
  if (unseen) return;
  if (mainUnseen) {
    mainUnseen = false;
    if (windowState().maximized) mainWindow.maximize();
  }
  // Its page ended again and again: asked for, it is tried once more.
  if (mainWindow.webContents.isCrashed()) {
    mainListening = false;
    mainWindow.webContents.reload();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (!screenId) return;
  if (mainListening)
    mainWindow.webContents.send("boni:event", { type: "navigate", screen: screenId });
  else mainPending = screenId;
}
let mainListening = false;
let mainPending = null;

// ---------- what waits for the server, with no window to send it (task 280) ----------
// Written without a connection and the window closed, it stayed on this computer until the window was opened again,
// also with Boni in the tray all day and the server back. The page alone knows how to send it (it joins what changed
// elsewhere), so the main window is made without being shown, and goes once nothing waits.
/** How long an unseen window has to send it, and how long until the same is tried again: the server does not take it. */
const SENDING_MS = 60_000;
const SAME_AGAIN_MS = 60 * 60_000;
let triedWaiting = { what: "", at: 0 };
/** What is kept on this computer for the server and can go: as text, "" for nothing. */
function waitingText() {
  const queued = readJson(path.join(P.store, "queue.json"));
  const captures = Array.isArray(queued) ? queued.filter((q) => q && !q.error) : [];
  const { user } = settings;
  const typed = unsent.waiting(user) + madeWaiting(P.store, user);
  return typed + (captures.length ? JSON.stringify(captures) : "");
}
function sendWaiting() {
  if (quitting || mainWindow || sessionEnded || !settings.token || !live.live) return;
  const what = waitingText();
  if (!what || (what === triedWaiting.what && Date.now() - triedWaiting.at < SAME_AGAIN_MS)) return;
  triedWaiting = { what, at: Date.now() };
  openMain(undefined, true);
  const win = mainWindow;
  const until = Date.now() + SENDING_MS;
  const look = setInterval(() => {
    if (win.isDestroyed() || !mainUnseen) return clearInterval(look);
    const left = waitingText();
    if (left && Date.now() < until) return;
    clearInterval(look);
    log(`what waited for the server: ${left ? "some still waits" : "sent"}`);
    // What still waits may be another text now (joined with the server's): not at once again either.
    if (left) triedWaiting = { what: left, at: Date.now() };
    // Asked for while it goes, the main window is another one.
    mainWindow = null;
    mainUnseen = false;
    win.close();
  }, 1000);
}

// ---------- the copy for working offline, with no window to keep it (docs/datos.md DT-51) ----------
// The app's page alone knows how (offline/device.ts), so it is made without being shown, only for that (`?copy=1`), and
// goes when it says so. When, is copying.cjs's.
let copyWindow = null;
const copying = createCopying({
  start() {
    const win = new BrowserWindow({ show: false, webPreferences: WEB });
    copyWindow = win;
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("render-process-gone", () => copyWindow === win && copying.ended("gone"));
    void win.loadFile(UI, { query: { copy: "1" } }).catch(() => undefined);
  },
  stop() {
    const win = copyWindow;
    copyWindow = null;
    if (win && !win.isDestroyed()) win.destroy();
  },
  log,
});
/** An open window does it itself, and so does the one made to send what waits. */
function bringCopy() {
  const chosen = readJson(path.join(P.store, "offline.json"));
  copying.look(
    !quitting &&
      inAccount() &&
      Boolean(settings.user) &&
      live.live &&
      !mainWindow &&
      !ownWindows.size &&
      chosen?.on !== false,
  );
}
ipcMain.on("shell:copied", (e, ended) => {
  if (e.sender === copyWindow?.webContents) copying.ended(String(ended));
});

// What a link asks of a window being made, taken by its page before it paints anything (task 169): the window opens
// on that note, loading, never on the page the device kept from last time first.
ipcMain.handle("shell:take-launch", (e) => {
  const own = ownWindows.get(e.sender.id);
  if (own) {
    const screen = own.launch;
    own.launch = null;
    return screen;
  }
  if (!mainWindow || mainWindow.isDestroyed() || e.sender !== mainWindow.webContents) return null;
  const screen = mainPending;
  mainPending = null;
  return screen;
});
ipcMain.on("shell:page-ready", (e) => {
  if (!mainWindow || mainWindow.isDestroyed() || e.sender !== mainWindow.webContents) return;
  mainListening = true;
  if (mainPending)
    mainWindow.webContents.send("boni:event", { type: "navigate", screen: mainPending });
  mainPending = null;
});

// ---------- a page or a collection in a window of its own (task 170, I-47) ----------
// A normal window, as many as the owner opens: the app's page without what only the main window has. Each keeps what is
// typed in it in a list of its own (unsent.cjs, D-83). They come back only after an update, which closed them.
// webContents id -> { win, unsent, launch: what it opens on, shows: the page or collection on it now (or null), last: the
// last one it had, slot: its place among them }
const ownWindows = new Map();
/** A window the owner works in is open: Boni does not start again by itself (`startUpdated`). */
const windowsOpen = () => (Boolean(mainWindow) && !mainUnseen) || ownWindows.size > 0;
const ownStateFile = () => path.join(P.config, "own-window.json");
const OWN_MIN = { width: 640, height: 400 };
/** How far each new one is from the one before, so none hides another. */
const CASCADE = 32;

/** The size of the last one closed, at the middle of the display with the pointer, off the others by its `slot`. */
function ownPlace(slot) {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const saved = readJson(ownStateFile()) ?? {};
  const fit = (v, own, min, max) => Math.min(Math.max(Number(v) || own, min), Math.max(min, max));
  const width = fit(saved.width, 1000, OWN_MIN.width, area.width);
  const height = fit(saved.height, 760, OWN_MIN.height, area.height);
  const off = (slot % 6) * CASCADE;
  const at = (from, room, size) =>
    Math.round(from + Math.max(0, Math.min((room - size) / 2 + off, room - size)));
  return { width, height, x: at(area.x, area.width, width), y: at(area.y, area.height, height) };
}

function openOwn(screenId) {
  if (quitting || sessionEnded || !settings.serverUrl || !settings.token) return;
  for (const own of ownWindows.values())
    if (own.shows === screenId) {
      const { win } = own;
      if (win.webContents.isCrashed()) {
        own.launch = screenId;
        win.webContents.reload();
      }
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      return;
    }
  // The first place that none of those open has.
  const slots = new Set([...ownWindows.values()].map((o) => o.slot));
  let slot = 0;
  while (slots.has(slot)) slot++;
  const win = new BrowserWindow({
    ...ownPlace(slot),
    minWidth: OWN_MIN.width,
    minHeight: OWN_MIN.height,
    title: "Boni",
    icon: ICON,
    backgroundColor: "#16171a",
    autoHideMenuBar: true,
    show: false,
    webPreferences: WEB,
  });
  const id = win.webContents.id;
  const own = {
    win,
    unsent: unsent.open(),
    launch: screenId,
    shows: screenId,
    last: screenId,
    slot,
  };
  ownWindows.set(id, own);
  ownLists.set(id, own.unsent);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("did-finish-load", applyZoom);
  mend(win, () => {
    own.launch = own.last;
  });
  win.once("ready-to-show", () => win.show());
  win.on("close", () => {
    const { width, height } = win.getNormalBounds();
    try {
      fs.mkdirSync(P.config, { recursive: true });
      fs.writeFileSync(ownStateFile(), JSON.stringify({ width, height }));
    } catch {
      // a convenience: ignore write errors
    }
  });
  win.on("closed", () => {
    ownWindows.delete(id);
    // The main window takes what it left, if something is waiting, once its last words have left and their answers come.
    setTimeout(async () => {
      own.unsent.close();
      await own.unsent.settle();
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send("boni:event", { type: "elsewhere", left: true });
    }, 300);
    if (!windowsOpen()) startUpdated();
  });
  win.loadFile(UI, { query: { window: "1" } });
}
/**
 * An account is out: every window with something of it goes, once each has kept what was typed in it. Those of their own,
 * the peek (unseen at once) and the widgets, the notices still on the screen and the attachments opened (task 280).
 */
function accountOut() {
  copying.drop();
  const all = [...ownWindows.values()].map(({ win }) => win);
  if (peekWindow && !peekWindow.isDestroyed()) {
    peekWindow.hide();
    all.push(peekWindow);
    // Whoever signs in meanwhile gets another.
    peekWindow = null;
    peekReady = null;
  }
  setTimeout(() => {
    for (const win of all) if (!win.isDestroyed()) win.close();
  }, 1500);
  widgetList = [];
  reconcileWidgets();
  closeNotices();
  dropFiles();
  // The images kept for this session go with it (the server lets the device keep them, problem 165).
  void session.defaultSession.clearCache();
}
ipcMain.on("shell:open-window", (_e, screenId) => {
  const ok = windowScreen(screenId);
  if (ok) openOwn(ok);
});
ipcMain.on("shell:window-shows", (e, screenId) => {
  const own = ownWindows.get(e.sender.id);
  if (!own) return;
  own.shows = windowScreen(screenId);
  own.last = own.shows ?? own.last;
});
ipcMain.on("shell:window-close", (e) => ownWindows.get(e.sender.id)?.win.close());

/**
 * Something was written from one window: the main one and those of their own look at what changed, once for a run of
 * writes. Only while there are windows of their own; the one that wrote it knows.
 */
let elsewhere = null;
const wroteIn = new Set();
function tellElsewhere(sender) {
  wroteIn.add(sender.id);
  elsewhere ??= setTimeout(() => {
    elsewhere = null;
    const only = wroteIn.size === 1 ? [...wroteIn][0] : null;
    wroteIn.clear();
    for (const win of [mainWindow, ...[...ownWindows.values()].map((o) => o.win)])
      if (win && !win.isDestroyed() && win.webContents.id !== only)
        win.webContents.send("boni:event", { type: "elsewhere" });
  }, 1000);
}

// ---------- the peek: a note opened from another app, in a small window ----------
// It stays while the owner works in another app (decided 2026-10-22); Esc, its close button or a click in Boni Calendar
// (which sends `boni://peek?hide=1`) put it away.
let peekWindow = null;
let peekReady = null;
function makePeek() {
  if (peekWindow && !peekWindow.isDestroyed()) return peekReady;
  if (quitting) return Promise.resolve();
  peekWindow = new BrowserWindow({
    width: 760,
    height: 640,
    minWidth: 420,
    minHeight: 320,
    show: false,
    frame: false,
    skipTaskbar: true,
    title: "Boni",
    icon: ICON,
    backgroundColor: "#16171a",
    webPreferences: WEB,
  });
  peekWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  peekWindow.webContents.on("did-finish-load", applyZoom);
  const made = peekWindow;
  peekWindow.on("closed", () => {
    if (peekWindow !== made) return;
    peekWindow = null;
    peekReady = null;
  });
  // Its page ended by itself: another is made when it is asked for (it has no button to close a dead one).
  peekWindow.webContents.on("render-process-gone", (_e, { reason }) => {
    if (reason === "clean-exit") return;
    log(`the peek's page ended by itself: ${reason}`);
    setImmediate(() => !made.isDestroyed() && made.destroy());
  });
  // Ready when its page listens (it says so after starting), not when it has loaded: an event sent before
  // would be lost.
  const contents = peekWindow.webContents;
  peekReady = new Promise((resolve) => {
    const ready = (e) => {
      if (e.sender !== contents) return;
      ipcMain.removeListener("shell:page-ready", ready);
      resolve();
    };
    ipcMain.on("shell:page-ready", ready);
  });
  peekWindow.loadFile(UI, { query: { peek: "1" } });
  return peekReady;
}
let peekShownAt = 0;
function hidePeek({ fromLink = false } = {}) {
  if (!peekWindow || peekWindow.isDestroyed() || !peekWindow.isVisible()) return;
  // The click that opened a note in Boni Calendar also asks to hide the last one: links can arrive in any order.
  if (fromLink && Date.now() - peekShownAt < 800) return;
  peekWindow.hide();
  peekWindow.webContents.send("boni:event", { type: "navigate", screen: "blank" });
}
async function openPeek(screenId) {
  await makePeek();
  const win = peekWindow;
  if (!win || quitting) return;
  // Centred on the display where the pointer is (where the click in the other app was).
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [w, h] = win.getSize();
  win.setPosition(Math.round(a.x + (a.width - w) / 2), Math.round(a.y + (a.height - h) / 3));
  win.webContents.send("boni:event", { type: "navigate", screen: screenId });
  peekShownAt = Date.now();
  win.show();
  win.focus();
}
ipcMain.on("shell:peek-hide", () => hidePeek());
// A mail from the conversation, in a window of its own (task 30): only a note or a proposal by a plain id.
ipcMain.on("shell:open-peek", (_e, screen) => {
  const ok = peekScreen(screen);
  if (ok) void openPeek(ok);
});

// ---------- widget windows ----------
function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

function onScreen(p) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return (
      p.x + 40 > a.x && p.y + 20 > a.y && p.x < a.x + a.width - 40 && p.y < a.y + a.height - 20
    );
  });
}

function widgetUrl(widget) {
  return { query: { widget: widget.id, chart: widget.chart_id } };
}

function createWidgetWindow(widget, place) {
  const win = new BrowserWindow({
    x: place.x,
    y: place.y,
    width: place.width,
    height: place.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    // Resizable, with limits: a non-resizable window gets min = max = its size in the X11 hints at every setSize,
    // so it could grow but never shrink. A frameless dock window has no edges the window manager would resize.
    resizable: true,
    minWidth: W.MIN.width,
    minHeight: W.MIN.height,
    maxWidth: W.MAX.width,
    maxHeight: W.MAX.height,
    skipTaskbar: true,
    show: false,
    title: `boni-widget-${widget.id}`,
    icon: ICON,
    ...(layer ? { type: "dock" } : {}),
    webPreferences: { ...WEB, backgroundThrottling: true },
  });
  win.loadFile(UI, widgetUrl(widget));
  mend(win);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.once("ready-to-show", () => {
    win.setVisibleOnAllWorkspaces(true);
    win.showInactive();
    if (layer) W.keepBelow(layer, win.getNativeWindowHandle().readUInt32LE(0), log);
  });
  win.on("closed", () => {
    const entry = widgetWindows.get(widget.id);
    if (entry?.win === win) widgetWindows.delete(widget.id);
  });
  return win;
}

/** The place of each of `visible`, remembered from the first time it is on the desktop, not only once it is dragged. */
function placeWidgets(visible, here) {
  const first = [...visible].sort(
    (a, b) => Number(widgetWindows.has(b.id)) - Number(widgetWindows.has(a.id)),
  );
  const { places, fresh } = W.placements(first, settings.widgets, workArea(), onScreen, here);
  if (Object.keys(fresh).length) {
    settings = { ...settings, widgets: { ...settings.widgets, ...fresh } };
    save();
  }
  return places;
}

/**
 * A screen came, went or changed: a widget whose screen is gone comes to the one there is, and goes back to its place
 * with it. In a moment: several come together, and the window manager moves windows of its own accord first.
 */
let settling = null;
function screensChanged() {
  clearTimeout(settling);
  settling = setTimeout(() => {
    if (quitting) return;
    const places = placeWidgets([...widgetWindows.values()].map((e) => e.widget));
    for (const [id, { win }] of widgetWindows) {
      const place = places.get(id);
      const b = win.getBounds();
      if (["x", "y", "width", "height"].some((k) => b[k] !== place[k])) win.setBounds(place);
    }
  }, 500);
}

/** Opens, updates and closes widget windows so they match the list and the settings. */
function reconcileWidgets() {
  if (quitting) return;
  // Nobody in, or a session closed from elsewhere: nothing of the account stays on the desktop (A-61).
  const visible = inAccount() ? W.visibleWidgets(widgetList, settings) : [];
  const keep = new Set(visible.map((w) => w.id));
  for (const [id, entry] of widgetWindows) {
    if (!keep.has(id)) {
      entry.win.destroy();
      widgetWindows.delete(id);
    }
  }
  const here = new Map();
  for (const w of visible) {
    const open = widgetWindows.get(w.id);
    if (open && open.widget.size === w.size) here.set(w.id, open.win.getBounds());
  }
  const places = placeWidgets(visible, here);
  for (const widget of visible) {
    const place = places.get(widget.id);
    const entry = widgetWindows.get(widget.id);
    if (!entry) {
      widgetWindows.set(widget.id, { win: createWidgetWindow(widget, place), widget });
      continue;
    }
    if (entry.widget.chart_id !== widget.chart_id) entry.win.loadFile(UI, widgetUrl(widget));
    if (entry.widget.size !== widget.size) entry.win.setBounds(place);
    entry.widget = widget;
  }
  const shown = visible.map((w) => w.id).join(", ") || "none";
  if (shown !== lastShown) log(`widgets: ${shown}`);
  lastShown = shown;
}

function widgetOf(sender) {
  for (const [id, entry] of widgetWindows)
    if (entry.win.webContents === sender) return { id, ...entry };
  return null;
}

function rememberPlace(id, win) {
  const b = win.getBounds();
  const widget = widgetWindows.get(id)?.widget;
  settings = {
    ...settings,
    widgets: {
      ...settings.widgets,
      [id]: { x: b.x, y: b.y, width: b.width, height: b.height, size: widget?.size ?? null },
    },
  };
  save();
}

// ---------- the coordinator's minute: one page sends the offline queue and reloads every 15 minutes ----------
let minute = 0;
function coordinator() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow.webContents;
  for (const { win } of ownWindows.values()) if (!win.isDestroyed()) return win.webContents;
  for (const { win } of widgetWindows.values()) if (!win.isDestroyed()) return win.webContents;
  return null;
}
function tick() {
  const target = coordinator();
  if (target) target.send("boni:event", { type: "tick", minute });
  // Each window of its own sends what was typed in it; the rest is the coordinator's.
  for (const { win } of ownWindows.values())
    if (!win.isDestroyed() && win.webContents !== target)
      win.webContents.send("boni:event", { type: "tick", minute, queue: false });
  sendWaiting();
  bringCopy();
  minute++;
}

// ---------- tray ----------
function updateTray() {
  if (!tray) {
    tray = new Tray(
      nativeImage.createFromPath(path.join(__dirname, "tray.png")).resize({ width: 22 }),
    );
    tray.setToolTip("Boni");
    tray.on("click", () => openMain());
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: labels.open, click: () => openMain() },
      ...(forms.length > 1
        ? [
            {
              label: labels.capture,
              submenu: forms.map((f) => ({
                label: f.label,
                click: () => openMain(`capture:${f.screen}`),
              })),
            },
          ]
        : forms.map((f) => ({ label: f.label, click: () => openMain(`capture:${f.screen}`) }))),
      { type: "separator" },
      {
        label: labels.widgets,
        type: "checkbox",
        checked: settings.showWidgets,
        click: (item) => setSettings({ showWidgets: item.checked }),
      },
      ...(packaged()
        ? [
            {
              label: labels.autostart,
              type: "checkbox",
              checked: autostart.isOn(P.autostart),
              click: (item) => setSettings({ autostart: item.checked }),
            },
          ]
        : []),
      { label: labels.refresh, click: () => broadcast({ type: "refresh" }) },
      { label: labels.settings, click: () => openMain("settings") },
      { type: "separator" },
      {
        label: labels.quit,
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

// ---------- the daily copy of everything on this computer (backup.cjs) ----------
let backupRunning = false;
/** A copy into the chosen folder when one is due today (or `now`, from "Hacer copia ahora"). */
async function runBackup(now = false) {
  if (backupRunning || !settings.serverUrl || !settings.token) return;
  const at = Date.now();
  const state = {
    on: settings.backupOn,
    last: settings.backupLast,
    failedAt: settings.backupFailedAt,
  };
  if (!now && !BK.due(state, at)) return;
  const dir = settings.backupDir;
  const done = (fields) => {
    settings = { ...settings, ...fields };
    save();
    broadcast({ type: "settings", settings: clientSettings() });
  };
  let ready;
  try {
    ready = BK.prepareDir(dir);
  } catch {
    ready = "no-folder";
  }
  if (ready) return done({ backupError: ready, backupFailedAt: at });
  backupRunning = true;
  broadcast({ type: "settings", settings: clientSettings() });
  const name = BK.nameFor(at);
  // Hidden while it downloads, never matched as a copy (toRemove): renamed only once complete.
  const partial = path.join(dir, `.${name}.partial`);
  try {
    const r = await net.fetch(new URL("api/export", `${settings.serverUrl}/`).href, {
      headers: { Authorization: `Bearer ${settings.token}`, "X-Boni-Client": "boni-desktop" },
      signal: AbortSignal.timeout(60 * 60_000),
    });
    if (r.status === 401 || r.status === 403)
      throw Object.assign(new Error("export"), { code: "forbidden" });
    if (!r.ok || !r.body) throw Object.assign(new Error(`export ${r.status}`), { code: "error" });
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(partial, { mode: 0o600 }));
    // A whole zip ends with its directory's end record: a cut download does not.
    const size = fs.statSync(partial).size;
    const tail = Buffer.alloc(22);
    const fd = fs.openSync(partial, "r");
    try {
      fs.readSync(fd, tail, 0, 22, Math.max(0, size - 22));
    } finally {
      fs.closeSync(fd);
    }
    if (size < 22 || tail.readUInt32LE(0) !== 0x06054b50)
      throw Object.assign(new Error("export cut"), { code: "incomplete" });
    fs.renameSync(partial, path.join(dir, name));
    for (const old of BK.toRemove(fs.readdirSync(dir)))
      fs.rmSync(path.join(dir, old), { force: true });
    log(`backup: ${name} (${size} bytes)`);
    backupRunning = false;
    done({ backupLast: at, backupBytes: size, backupError: "", backupFailedAt: 0 });
  } catch (e) {
    fs.rmSync(partial, { force: true });
    log(`backup: ${e.message}`);
    backupRunning = false;
    done({
      backupError: e.code === "forbidden" || e.code === "incomplete" ? e.code : "offline",
      backupFailedAt: at,
    });
  }
}

// ---------- the server's sealed copies, kept here too (mirror.cjs) ----------
const mirror = createMirror({
  fetch: (url, init) => net.fetch(url, init),
  target: () =>
    inAccount()
      ? {
          serverUrl: settings.serverUrl,
          token: settings.token,
          who: `${settings.user} ${settings.serverUrl}`,
        }
      : null,
  state: () => settings.mirror,
  keep(patch) {
    settings = { ...settings, mirror: { ...settings.mirror, ...patch } };
    save();
  },
  changed: () => quitting || broadcast({ type: "settings", settings: clientSettings() }),
  tell: (days) =>
    showNotice(
      labels.copyLate.replace("{days}", () => String(days)),
      "settings:data",
    ),
  log,
});

/**
 * The kept zoom on the main window, those of their own and the peek (the widgets keep their size: they are made to fit). The page changes
 * it (Ajustes › Apariencia, Ctrl+= / Ctrl+- / Ctrl+0) through the settings.
 */
function applyZoom() {
  for (const w of [mainWindow, peekWindow, ...[...ownWindows.values()].map((o) => o.win)])
    if (w && !w.isDestroyed()) w.webContents.setZoomFactor(settings.zoom || 1);
}

function setSettings(patch) {
  const before = settings;
  settings = S.applyPatch(settings, patch);
  if (settings.serverUrl !== before.serverUrl) settings = { ...settings, token: "", user: "" };
  save();
  if (settings.zoom !== before.zoom) {
    applyZoom();
    broadcast({ type: "settings", settings: clientSettings() });
  }
  if (settings.serverUrl !== before.serverUrl) {
    copying.drop();
    live.restart();
    notices.restart();
  }
  if (typeof patch?.autostart === "boolean" && packaged()) {
    try {
      autostart.setOn(P.autostart, patch.autostart, execPath());
    } catch (e) {
      log(`autostart: ${e.message}`);
    }
  }
  if (
    before.showWidgets !== settings.showWidgets ||
    before.hiddenWidgets !== settings.hiddenWidgets ||
    before.token !== settings.token ||
    patch?.resetWidgets
  ) {
    if (patch?.resetWidgets) for (const entry of widgetWindows.values()) entry.win.destroy();
    if (patch?.resetWidgets) widgetWindows.clear();
    reconcileWidgets();
  }
  updateTray();
  if (patch?.backupNow === true || (settings.backupOn && !before.backupOn)) void runBackup(true);
  if (patch?.mirrorNow === true) void mirror.run(true);
  else if (settings.mirror.on && !before.mirror.on) void mirror.run(false);
  broadcast({ type: "settings", settings: clientSettings() });
  return clientSettings();
}

// ---------- account: log in and out (as Boni Calendar), done here so the password and the token stay here ----------
async function postJson(url, body, token) {
  const r = await net.fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Boni-Client": "boni-desktop",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(20_000),
  });
  let json = null;
  try {
    json = await r.json();
  } catch {
    json = null;
  }
  return { status: r.status, json };
}

ipcMain.handle("account:suggested-device", async () => {
  // An old device token knows its device's name: logging in with it keeps that device's widgets.
  let old = "";
  if (settings.token && !settings.user && settings.serverUrl) {
    try {
      const r = await net.fetch(new URL("api/v1/me", `${settings.serverUrl}/`).href, {
        headers: { Authorization: `Bearer ${settings.token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) old = (await r.json())?.device ?? "";
    } catch {
      old = "";
    }
  }
  return S.suggestedDevice(old || settings.device, os.hostname());
});

ipcMain.handle("account:login", async (_e, form) => {
  const url = S.serverUrl(form?.serverUrl);
  const user = String(form?.user ?? "").trim();
  const device = String(form?.device ?? "")
    .trim()
    .slice(0, 80);
  if (!url) return { ok: false, code: "bad-url" };
  if (!user || !form?.password || !device) return { ok: false, code: "missing" };
  let r;
  try {
    r = await postJson(new URL("api/v1/login", `${url}/`).href, {
      user,
      password: String(form.password),
      device,
    });
  } catch (e) {
    log(`login: ${e.message}`);
    return { ok: false, code: "offline" };
  }
  if (r.status === 401) return { ok: false, code: "bad-login" };
  if (r.status === 429) return { ok: false, code: "too-many" };
  if (r.status === 404) return { ok: false, code: "old-server" };
  if (r.status !== 200 || typeof r.json?.token !== "string") return { ok: false, code: "server" };
  const old = settings.token && !settings.user ? settings.token : null;
  // Another account, after the session of the one before was over.
  if (settings.user && settings.user !== r.json.user) accountOut();
  settings = {
    ...settings,
    serverUrl: url,
    token: r.json.token,
    user: r.json.user,
    device: r.json.device,
  };
  sessionEnded = false;
  save();
  log(
    `logged in as ${r.json.user} on ${r.json.device}${old ? " (the old device token is no longer used)" : ""}`,
  );
  live.restart();
  notices.restart();
  broadcast({ type: "settings", settings: clientSettings() });
  broadcast({ type: "changed", what: "all" });
  return { ok: true, settings: clientSettings() };
});

ipcMain.handle("account:logout", async () => {
  // Told to the server, not waited for: one that does not answer held everything of the account on the screen.
  // Offline, the session ends by itself after 90 idle days.
  if (settings.token && settings.user && settings.serverUrl)
    void postJson(
      new URL("api/v1/logout", `${settings.serverUrl}/`).href,
      {},
      settings.token,
    ).catch(() => undefined);
  settings = { ...settings, token: "", user: "" };
  save();
  live.stop();
  notices.stop();
  broadcast({ type: "settings", settings: clientSettings() });
  accountOut();
  return clientSettings();
});

// ---------- requests to the server (the page never sees the token) ----------
const METHODS = new Set(["GET", "POST", "PUT", "DELETE"]);
const MAX_BODY = 10 * 1024 * 1024;

// What was typed and not answered yet (task 100): written before the page that sends it may go on, so a window
// closed or an app quit a moment after the last key keeps it.
const unsent = createUnsentWindows(P.store);
/** The list of each window of its own, by its page: also as it goes, when its last words are on their way. */
const ownLists = new Map();
/** The list of the window that asks: its own, or the one the others share. */
const listOf = (sender) => ownLists.get(sender.id) ?? unsent.shared;
ipcMain.handle("api:request", async (e, method, apiPath, body) => {
  if (!METHODS.has(method) || !allowedPath(apiPath)) {
    return { ok: false, offline: true, message: "bad request" };
  }
  if (!settings.serverUrl || !settings.token)
    return { ok: false, offline: false, notConfigured: true };
  const { sender } = e;
  const list = listOf(sender);
  const { token, user } = settings;
  const ticket = list.sending(method, apiPath, body);
  let reached = false;
  let answer = "";
  try {
    const url = new URL(apiPath, `${settings.serverUrl}/`);
    const r = await net.fetch(url.href, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Boni-Client": "boni-desktop",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutFor(apiPath)),
    });
    // A server failing (5xx), or one that refuses the write, did not take it: it stays kept, like no connection.
    reached = taken(r.status);
    const text = await r.text();
    answer = text;
    if (reached && method !== "GET" && ownWindows.size) tellElsewhere(sender);
    // Of this session: a late answer to the one before says nothing of the one that is in now.
    if (r.status === 401 && !sessionEnded && settings.token === token) {
      sessionEnded = true;
      reconcileWidgets();
      closeNotices();
      broadcast({ type: "settings", settings: clientSettings() });
      dropCopy();
    }
    return { ok: true, status: r.status, body: text.length > MAX_BODY ? "" : text };
  } catch (err) {
    return { ok: false, offline: true, message: String(err.message ?? err) };
  } finally {
    // Its window has gone, or it keeps no copy (the peek, a widget): nobody else puts it over this device's. Not once
    // the session it went with is over.
    const puts =
      !sender.isDestroyed() &&
      (mainWindow?.webContents.id === sender.id || ownWindows.has(sender.id));
    if (method !== "GET" && reached && !puts && settings.token === token) {
      const text = body?.bodyPart ? list.textOf(apiPath) : undefined;
      try {
        noteSent(P.store, { by: user, method, path: apiPath, body, answer, text });
      } catch {
        // Not kept: the copy has it when it next talks to the server. What waits is told that it was answered.
      }
    }
    list.answered(ticket, reached, answer);
  }
});

// ---------- attachments (a row's file), opened with the system's app ----------
let filesDir = null;
function dropFiles() {
  if (filesDir) fs.rmSync(filesDir, { recursive: true, force: true });
  filesDir = null;
}
ipcMain.handle("file:open", async (_e, sha, name) => {
  if (!F.isSha(sha)) return "error";
  const { token } = settings;
  if (!settings.serverUrl || !token) return "error";
  try {
    const r = await net.fetch(new URL(`api/data/files/${sha}`, `${settings.serverUrl}/`).href, {
      headers: { Authorization: `Bearer ${token}`, "X-Boni-Client": "boni-desktop" },
      signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) return "error";
    const data = Buffer.from(await r.arrayBuffer());
    // Its account is out since it was asked for.
    if (settings.token !== token) return "error";
    filesDir ??= fs.mkdtempSync(path.join(os.tmpdir(), "boni-files-"));
    fs.chmodSync(filesDir, 0o700);
    const dir = fs.mkdtempSync(path.join(filesDir, "f-"));
    const file = path.join(dir, F.safeFileName(name));
    fs.writeFileSync(file, data, { mode: 0o600 });
    if (process.env.BONI_TEST_FILES) return F.opensDirectly(file) ? "opened" : "shown";
    if (!F.opensDirectly(file)) {
      shell.showItemInFolder(file);
      return "shown";
    }
    return (await shell.openPath(file)) ? "error" : "opened";
  } catch {
    return "offline";
  }
});

// ---------- a file dropped on Boni's window (A-24): sent from disk, a part at a time ----------
// The path comes from the preload (webUtils.getPathForFile of a File the user dropped): a page cannot name one.
ipcMain.handle("file:upload", async (e, id, file, name, place) => {
  if (typeof id !== "string" || typeof file !== "string" || !path.isAbsolute(file))
    return { error: "unreadable" };
  if (!settings.serverUrl || !settings.token) return { error: "offline" };
  let last = 0;
  return U.uploadFile({
    file,
    name,
    place,
    serverUrl: settings.serverUrl,
    bearer: settings.token,
    progress: (sent, size) => {
      // A few times a second is enough for a bar.
      const now = Date.now();
      if (sent < size && now - last < 150) return;
      last = now;
      if (!e.sender.isDestroyed()) e.sender.send("file:upload-progress", id, sent, size);
    },
  });
});

// An outside address from the page (a mail in its webmail, task 55): the system's browser; http(s) only, checked
// here. The windows themselves never open windows nor navigate away.
ipcMain.handle("url:open", async (_e, url) => {
  if (!outsideLink(url)) return "error";
  await shell.openExternal(url);
  return "opened";
});

// An event of an external calendar, which opens in Boni Calendar's app (task 386): the one running is told, or it starts.
// Its id goes as one argument, never through a shell. "none": that app is not on this computer.
/** Where its .deb puts it. */
const CALENDAR_APP = "/usr/bin/boni-calendar";
ipcMain.handle("calendar:open", (_e, event) => {
  if (!calendarEvent(event)) return "error";
  return new Promise((done) => {
    const child = spawn(CALENDAR_APP, [`--event=${event}`], { detached: true, stdio: "ignore" });
    child.once("spawn", () => {
      child.unref();
      done("opened");
    });
    child.once("error", (e) => {
      log(`calendar: ${e.message}`);
      done(e.code === "ENOENT" ? "none" : "error");
    });
  });
});

// ---------- small files of the page (queue, last chart answers, widget list) ----------
const STORE_NAME = /^[A-Za-z0-9._-]+\.json$/;
const storeFile = (name) => {
  if (typeof name !== "string" || !STORE_NAME.test(name) || name.startsWith("."))
    throw new Error("bad name");
  return path.join(P.store, name);
};
ipcMain.handle("store:read", (e, name) => {
  try {
    if (name === UNSENT_FILE) {
      const own = ownWindows.get(e.sender.id);
      if (own) return own.unsent.text();
      if (e.sender === mainWindow?.webContents) return unsent.give();
    }
    return fs.readFileSync(storeFile(name), "utf8");
  } catch {
    return null;
  }
});
ipcMain.handle("store:write", (_e, name, text) => {
  if (typeof text !== "string") return;
  // An answer that came as the account left: its list is not written after it was taken away (A-61).
  if (isListFile(name) && !inAccount()) return;
  const file = storeFile(name);
  fs.mkdirSync(P.store, { recursive: true });
  const tmp = path.join(P.store, `.${name}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  if (name === "widgets.json") {
    // The page loaded the list from the server: windows follow it.
    try {
      widgetList = JSON.parse(text).widgets ?? [];
    } catch {
      widgetList = [];
    }
  }
});
ipcMain.on("unsent:keep", (e, text) => {
  try {
    if (typeof text === "string") listOf(e.sender).keep(text);
  } finally {
    e.returnValue = null;
  }
});
// What was made and deleted without network (docs/datos.md §11.6): changed here, one window's change after another's,
// and on the disk before the page goes on. The page is given the list as it stays.
ipcMain.on("made:change", (e, ops) => {
  let list = null;
  try {
    list = changeMade(P.store, Array.isArray(ops) ? ops : []);
  } catch {
    // It could not be written: the page says that nothing was done.
  }
  e.returnValue = list;
});
ipcMain.handle("unsent:every", () => unsent.every());
ipcMain.on("unsent:took", (e, done) => {
  if (e.sender === mainWindow?.webContents) unsent.took(done);
});
ipcMain.handle("store:remove", (_e, name) => {
  fs.rmSync(storeFile(name), { force: true });
});
/** The page's own: what the windows of their own keep waiting is not among them. */
ipcMain.handle("store:names", () => storeNames());
function storeNames() {
  try {
    return fs
      .readdirSync(P.store)
      .filter((n) => STORE_NAME.test(n) && !n.startsWith(".") && !OWN_UNSENT.test(n));
  } catch {
    return [];
  }
}
ipcMain.handle("store:drop-databases", (e) => {
  // Nothing puts it there again behind whoever takes it away.
  if (e.sender !== copyWindow?.webContents) copying.drop();
  return session.defaultSession.clearStorageData({ storages: ["indexdb"] });
});

// ---------- «Actualizar» of the desktop apps (A-52) ----------
const updates = createUpdates({
  dir: path.join(app.getPath("userData"), "updates"),
  fetch: (url, init) => net.fetch(url, init),
  log,
  changed: () => broadcast({ type: "apps", state: appsState() }),
});
ipcMain.handle("apps:installed", async () => {
  if (!packaged()) return null;
  const here = await updates.installed();
  updates.tidy(here);
  return here;
});
/** `windows`: those of their own open now, so the main one asks before it starts Boni again (task 170). */
const appsState = () => ({ ...updates.state(), windows: ownWindows.size });
ipcMain.handle("apps:state", appsState);
ipcMain.handle("apps:restart", () => startUpdated());
ipcMain.handle("apps:update", async (_e, wanted) => {
  if (!packaged()) return;
  const r = await updates.update(wanted);
  // Boni Calendar's new program tells the one running to start again. Boni's window says when Boni does: it alone knows
  // whether something typed there would be lost. With no window there is nothing to lose.
  if (r.updated.includes("calendar") && calendarRuns())
    spawn(CALENDAR_APP, ["--updated"], { detached: true, stdio: "ignore" })
      .on("error", (e) => log(`calendar: ${e.message}`))
      .unref();
  // He went to something else while it was downloaded: its window says why it stopped, and the system says it there.
  if (["unseen", "no-agent", "refused"].includes(r.error) && !BrowserWindow.getFocusedWindow())
    showNotice(labels.noPassword, "settings:desktop");
  if (!windowsOpen()) startUpdated();
});
/**
 * Boni starts again as the version just installed: with its window if it was open, else in the tray as it was; and the
 * pages and collections in windows of their own, in theirs (`--window=`).
 */
function startUpdated() {
  if (updates.state().phase !== "restart" || quitting) return;
  const own = [...ownWindows.values()].map(({ last }) => `--window=${last}`);
  const seen = mainWindow && !mainUnseen;
  openAgain(execPath(), [...(seen ? [] : ["--background"]), ...own]);
  app.quit();
}
/** Boni Calendar is running: Chromium's lock of its one instance, a link named «computer-pid». */
function calendarRuns() {
  try {
    const lock = path.join(app.getPath("appData"), "boni-calendar-desktop", "SingletonLock");
    process.kill(Number(fs.readlinkSync(lock).split("-").at(-1)), 0);
    return true;
  } catch {
    return false;
  }
}

// ---------- hearing and speaking (docs/conversacion.md §3.7, D-124): the sound stays in this computer ----------
const local = (dir, models, worker, choice = {}) =>
  createVoice({
    dir: path.join(app.getPath("userData"), dir),
    models,
    ...choice,
    fetch: (url, init) => net.fetch(url, init),
    start: (files, model) =>
      utilityProcess.fork(path.join(__dirname, worker), [files, model.nemo ? "nemo" : ""], {
        serviceName: `Boni ${dir}`,
      }),
    log,
  });
const keepVoice = (fields) => {
  settings = { ...settings, ...fields };
  save();
};
// What he chose of each (D-187): this computer's own, as its files are.
const voice = local("voice", EARS, "voice-worker.cjs", {
  chosen: () => settings.ears,
  choose: (ears) => keepVoice({ ears }),
});
const speech = local("speech", [SPEECH], "speech-worker.cjs");
const leadOf = createLead({
  ready: () => speech.state().ready,
  // Always in the voice it was tried with, whichever he chose: it is for the recogniser alone.
  speak: (what) => speech.ask({ ...what, speaker: 0 }),
  log,
});
for (const [name, its] of Object.entries({ voice, speech })) {
  ipcMain.handle(`${name}:state`, () => its.state());
  ipcMain.handle(`${name}:get`, (e, which) => {
    let told = -1;
    return its.get((have, bytes) => {
      const percent = Math.floor((have / bytes) * 100);
      if (percent === told || e.sender.isDestroyed()) return;
      told = percent;
      e.sender.send("boni:event", { type: name, have, bytes });
    }, which);
  });
  ipcMain.on(`${name}:cancel`, (_e, which) => its.cancel(which));
  ipcMain.on(`${name}:warm`, (_e, lang) => {
    its.warm();
    if (its === voice && voice.used().nemo) leadOf(lang);
  });
}
ipcMain.handle("voice:recognise", (_e, pcm, lang) =>
  voice.ask((its) => ({ pcm, lead: its.nemo ? leadOf(lang) : null })),
);
ipcMain.handle("voice:models", () => voice.all());
ipcMain.handle("voice:use", (_e, name) => voice.use(name));
ipcMain.handle("voice:remove", (_e, name) => voice.remove(name));
ipcMain.handle("speech:speak", (_e, text, lang, speaker) =>
  speech.ask({
    text: String(text).slice(0, 1000),
    lang: lang === "en" ? "en" : "es",
    // The one he listens to before he chooses it, if he does.
    speaker: S.cleanSpeaker(speaker ?? settings.speaker),
  }),
);
ipcMain.handle("speech:speaker", () => ({ used: settings.speaker, of: S.SPEAKERS }));
ipcMain.handle("speech:use", (_e, speaker) => keepVoice({ speaker: S.cleanSpeaker(speaker) }));
/** Of the microphone and the camera, only the first, and only for Boni's own page; the rest, as Electron has it. */
function allowMicrophone() {
  session.defaultSession.setPermissionRequestHandler((web, permission, answer, details) => {
    if (permission !== "media") return answer(true);
    const kinds = details.mediaTypes ?? [];
    answer(web.getURL().startsWith("file:") && kinds.length === 1 && kinds[0] === "audio");
  });
}

// ---------- settings and shell actions ----------
ipcMain.handle("settings:get", () => clientSettings());
ipcMain.handle("settings:set", (_e, patch) => setSettings(patch));
ipcMain.on("shell:set-widgets", (_e, list) => {
  if (!Array.isArray(list)) return;
  widgetList = list.filter((w) => w && typeof w.id === "string" && typeof w.chart_id === "string");
  reconcileWidgets();
});
ipcMain.on("shell:broadcast-refresh", (e) => broadcast({ type: "refresh" }, e.sender));
ipcMain.on("shell:open-main", (_e, screenId) =>
  openMain(typeof screenId === "string" ? screenId : undefined),
);
ipcMain.on("shell:labels", (_e, next) => {
  if (next && typeof next === "object") {
    labels = {
      ...labels,
      ...Object.fromEntries(Object.entries(next).filter(([, v]) => typeof v === "string")),
    };
    if (Array.isArray(next.forms))
      forms = next.forms
        .filter((f) => f && typeof f.label === "string" && /^capture-[\w-]{1,80}$/.test(f.screen))
        .slice(0, 20);
    updateTray();
  }
});
// Dragging and resizing follow the real pointer (where the cursor is on the screen), not coordinates from the page:
// those shift as the window moves under the pointer.
const drags = new Map(); // webContents id -> { kind, cursor, bounds }
ipcMain.on("widget:drag-start", (e, kind) => {
  const w = widgetOf(e.sender);
  if (!w || (kind !== "move" && kind !== "resize")) return;
  drags.set(e.sender.id, {
    kind,
    cursor: screen.getCursorScreenPoint(),
    bounds: w.win.getBounds(),
  });
});
ipcMain.on("widget:drag-move", (e) => {
  const w = widgetOf(e.sender);
  const d = drags.get(e.sender.id);
  if (!w || !d) return;
  const c = screen.getCursorScreenPoint();
  const dx = c.x - d.cursor.x;
  const dy = c.y - d.cursor.y;
  if (d.kind === "move") w.win.setPosition(d.bounds.x + dx, d.bounds.y + dy);
  else {
    w.win.setSize(
      W.clamp(d.bounds.width + dx, W.MIN.width, W.MAX.width),
      W.clamp(d.bounds.height + dy, W.MIN.height, W.MAX.height),
    );
  }
});
ipcMain.on("widget:drag-end", (e) => {
  const w = widgetOf(e.sender);
  const d = drags.get(e.sender.id);
  drags.delete(e.sender.id);
  if (!w || !d) return;
  const b = w.win.getBounds();
  if (
    b.x !== d.bounds.x ||
    b.y !== d.bounds.y ||
    b.width !== d.bounds.width ||
    b.height !== d.bounds.height
  ) {
    rememberPlace(w.id, w.win);
  }
});
ipcMain.on("widget:hide", (e) => {
  const w = widgetOf(e.sender);
  if (!w) return;
  settings = { ...settings, hiddenWidgets: [...new Set([...settings.hiddenWidgets, w.id])] };
  save();
  reconcileWidgets();
  // Ajustes lists it as hidden, and one press there shows it again.
  broadcast({ type: "settings", settings: clientSettings() });
});

// ---------- first run of this client: what the old one left ----------
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Where the first client's Cinnamon desklets were (read-only; Boni never changes Cinnamon's settings). */
function oldDesklets(done) {
  execFile(
    "gsettings",
    ["get", "org.cinnamon", "enabled-desklets"],
    { timeout: 3000 },
    (err, out) => {
      if (err) return done(new Map());
      const entries =
        String(out)
          .match(/'[^']*'/g)
          ?.map((s) => s.slice(1, -1)) ?? [];
      const spices = path.join(path.dirname(P.config), "cinnamon", "spices", "boni@juanbonastre");
      done(
        W.deskletPlaces(entries, (instance) =>
          Number(readJson(path.join(spices, `${instance}.json`))?.slot?.value),
        ),
      );
    },
  );
}

function start() {
  Menu.setApplicationMenu(null);
  allowMicrophone();
  const cached = readJson(path.join(P.store, "widgets.json"));
  widgetList = Array.isArray(cached?.widgets) ? cached.widgets : [];
  const background = process.argv.includes("--background");
  log(
    `start ${app.getVersion()} ${background ? "in background" : "with window"}; desktop=${process.env.XDG_CURRENT_DESKTOP} ` +
      `session=${process.env.XDG_SESSION_TYPE} layer=${layer ?? "none"} configured=${Boolean(settings.serverUrl && settings.token)}`,
  );
  const go = () => {
    if (packaged()) {
      try {
        autostart.refresh(P.autostart, execPath());
        if (!settings.autostartOffered) {
          // Widgets are meant to be there at login: switched on once (Settings and the tray switch it off).
          autostart.setOn(P.autostart, true, execPath());
          settings = { ...settings, autostartOffered: true };
          save();
        }
      } catch (e) {
        log(`autostart: ${e.message}`);
      }
    }
    updateTray();
    reconcileWidgets();
    for (const e of ["display-added", "display-removed", "display-metrics-changed"])
      screen.on(e, screensChanged);
    // The peek is made ahead (hidden), so "Abrir en Boni" shows a note at once.
    if (settings.serverUrl && settings.token && !process.env.BONI_SCREENSHOT)
      setTimeout(() => void makePeek(), 4000);
    live.restart();
    notices.restart();
    // Started by a boni:// link (Boni Calendar's "Abrir en Boni"): the window, on what it names.
    const link = linkIn(process.argv);
    const opened = link ? screenOfUrl(link) : null;
    if (opened?.hidePeek) {
      // Nothing to hide in a Boni that was not running: it stays in the tray.
    } else if (opened?.peek) void openPeek(opened.screen);
    else if (link) openMain(opened?.screen);
    else if (!background || !settings.serverUrl || !settings.token || process.env.BONI_SCREENSHOT)
      openMain();
    // The windows of their own there were before the update (`startUpdated`).
    for (const arg of process.argv.filter((a) => a.startsWith("--window="))) {
      const ok = windowScreen(arg.slice("--window=".length));
      if (ok) openOwn(ok);
    }
    setTimeout(tick, 3000);
    // The daily copy: a minute after start, then every quarter of an hour it checks whether one is due.
    setTimeout(() => void runBackup(), 60_000);
    setInterval(() => void runBackup(), 15 * 60_000);
    // The server's copies: not at once, a start has better things to ask of it. A start from the source only brings
    // them when asked: gigabytes, into the folder of whoever runs it.
    if (packaged()) setInterval(() => void mirror.look(), MIRROR_MS);
    setInterval(tick, 60_000);
  };
  if (settings.version < S.VERSION) {
    oldDesklets((places) => {
      settings = S.migrate(
        settings,
        widgetList.map((w) => w.id),
        places,
      );
      save();
      log(`settings migrated (desklet places: ${places.size})`);
      go();
    });
  } else go();
}

if (!process.env.BONI_SCREENSHOT && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Opening Boni again (the menu) shows the one that runs in the tray; the autostart's second start does nothing.
  app.on("second-instance", (_e, argv) => {
    const link = linkIn(argv);
    const opened = link ? screenOfUrl(link) : null;
    if (opened?.hidePeek) hidePeek({ fromLink: true });
    else if (opened?.peek) void openPeek(opened.screen);
    else if (link) openMain(opened?.screen);
    else if (!argv.includes("--background")) openMain();
  });
  // boni:// links reach here through the .deb's desktop entry (MimeType x-scheme-handler/boni): nothing is
  // registered at run time, so a start from the source or a test never changes the user's settings.
  app.on("before-quit", () => {
    quitting = true;
  });
  // What the windows sent as they went gets its answer first (task 100), a second at most; what gets none stays
  // in `unsent.json` and goes on the next start. Then Boni ends at once (`app.exit`): its windows are closed already,
  // and quitting a second time hung when a hidden window had come up meanwhile. The attachments opened in this
  // session go with it.
  let settled = false;
  app.on("will-quit", (e) => {
    if (settled) return;
    settled = true;
    e.preventDefault();
    for (const its of [voice, speech]) {
      its.cancel();
      its.close();
    }
    void unsent.settle().then(() => {
      dropFiles();
      app.exit(0);
    });
  });
  app.whenReady().then(start);
  // Windows come and go; Boni lives in the tray until "Quit".
  app.on("window-all-closed", () => {
    if (quitting) app.quit();
  });
}
