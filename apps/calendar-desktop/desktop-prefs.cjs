// What only the desktop app does, so that its reminders always arrive: keep running in the system tray
// when the window is closed, and start with the session (hidden, in the tray). Both are the user's
// choice in Settings → Desktop; starting with the session writes a standard autostart entry
// (~/.config/autostart/boni-calendar.desktop) and turning it off removes it.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// `boniUrl`: Boni's address on the tailnet (its server's /boni/ page), where the calendar's note peek comes from
// (decided 2026-10-22: the peek is a window of Boni Calendar). Empty: from the server the calendar itself uses.
const DEFAULTS = { background: true, autostart: false, boniUrl: "" };

/** Boni's address as kept: an https origin (http only for this computer, for tests), or "" (none). */
function boniOrigin(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  let u;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
  if (u.username || u.password) return null;
  return u.origin;
}
/** The origin of the server the calendar's page uses, http too, as it does itself; "" for anything else. */
function serverOrigin(value) {
  try {
    const u = new URL(String(value ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : "";
  } catch {
    return "";
  }
}
const ENTRY = "boni-calendar.desktop";

function loadPrefs(file) {
  try {
    const p = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      background: typeof p.background === "boolean" ? p.background : DEFAULTS.background,
      autostart: typeof p.autostart === "boolean" ? p.autostart : DEFAULTS.autostart,
      boniUrl: boniOrigin(p.boniUrl) ?? "",
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function savePrefs(file, prefs) {
  writeWhole(file, JSON.stringify(prefs));
}

/** Where desktop sessions look for programs to start (XDG). */
function autostartDir(env = process.env) {
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "autostart");
}

/** The autostart entry: the app (the AppImage when it runs as one), started hidden. */
function autostartEntry(exec) {
  const quoted = `"${String(exec).replace(/(["`$\\])/g, "\\$1")}"`;
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Boni Calendar",
    "Comment=Calendar (in the background, for its reminders)",
    `Exec=${quoted} --hidden`,
    "Icon=boni-calendar-desktop",
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

function setAutostart(dir, on, exec) {
  const file = path.join(dir, ENTRY);
  if (!on) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, autostartEntry(exec));
}

/** Writes a file whole or not at all: read meanwhile, or the computer off halfway, it is the one before, never a cut one. */
function writeWhole(file, text) {
  fs.writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
}

/** The event a start of the app asks for (`--event=<its id>`): one of an external calendar, from Boni (task 386). */
function eventIn(argv) {
  const said = argv.find((a) => a.startsWith("--event="))?.slice("--event=".length) ?? "";
  return said.startsWith("ext:") && said.length <= 1004 ? said : null;
}

module.exports = {
  writeWhole,
  DEFAULTS,
  boniOrigin,
  serverOrigin,
  eventIn,
  loadPrefs,
  savePrefs,
  autostartDir,
  autostartEntry,
  setAutostart,
  ENTRY,
};
