// «Actualizar» of the desktop apps (A-52): Boni and Boni Calendar, both at once and with the user's password once. The
// server says which versions go with it; this downloads them from this repository's releases, checks them against the
// SHA-256 GitHub gives, and has apt install them as root through pkexec, which asks for the password itself. Nothing
// here ever sees the password, and a page can only name two versions. pkexec does not say whether its window was ever
// seen: that is told from how long it took (D-174).
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const RELEASES = "https://api.github.com/repos/juanbonastre/boni/releases/tags/";
const DOWNLOADS = "https://github.com/juanbonastre/boni/releases/download/";
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
/** The most a package may weigh, and how long a download may stand still: a slow one goes on for as long as it takes. */
const LIMITS = { bytes: 400 * 1024 * 1024, stallMs: 60_000 };
/**
 * Whether the password's window was ever seen (D-174). Cinnamon's opens only if it can take the keyboard and the
 * pointer; while another program has them (an open menu, a virtual machine) it answers «dismissed» as if the person had
 * closed it: at once in the first 6.4, after two more tries a second apart in later ones. So one dismissed under
 * `sureMs` was not seen by anyone, and is asked for again up to `asks` times; under `doubtMs` it may have been, and is
 * asked for once more, so whoever closed it on purpose sees it twice at most. `againMs`: the wait before each.
 */
const WINDOW = { sureMs: 500, doubtMs: 4000, againMs: 2000, asks: 8 };
/** What an app that a failed installation left half done says: older than any, so that updating it is offered again. */
const BROKEN = "0.0.0";
/** Each app: its Debian package, and the tag of its releases (.github/workflows/desktop.yml). */
const APPS = {
  boni: { package: "boni", tag: "boni-desktop-v" },
  calendar: { package: "boni-calendar-desktop", tag: "calendar-desktop-v" },
};

const fileOf = (app, version) => `${APPS[app].package}_${version}_amd64.deb`;
/** A file's SHA-256, or null if it is not there. */
async function sha256(file) {
  const hash = crypto.createHash("sha256");
  try {
    for await (const piece of fs.createReadStream(file)) hash.update(piece);
    return hash.digest("hex");
  } catch {
    return null;
  }
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] > y[i];
};

/**
 * What root runs, with each file, its SHA-256 and its package. The files were downloaded into the user's folder, where
 * they could still change: it copies them where only root writes, checks the copies, and installs those. When one
 * fails, apt may leave the other unpacked and not set up, which would not start: that is finished before going.
 */
const INSTALL = `set -eu
umask 022
d=$(mktemp -d /var/tmp/boni-apps.XXXXXX)
trap 'rm -rf "$d"' EXIT
chmod 755 "$d"
n=0
names=
while [ $# -gt 0 ]; do
  n=$((n + 1))
  cp -- "$1" "$d/$n.deb"
  echo "$2  $d/$n.deb" | sha256sum --check --quiet -
  [ "$(dpkg-deb --field "$d/$n.deb" Package)" = "$3" ]
  names="$names $3"
  shift 3
done
export DEBIAN_FRONTEND=noninteractive
code=0
apt-get install -y -o DPkg::Lock::Timeout=60 "$d"/*.deb || code=$?
[ $code -eq 0 ] || for p in $names; do dpkg --configure "$p" || true; done
exit $code
`;

/**
 * This process can no longer ask for the password: with this flag of the kernel's no program it starts can become root,
 * and pkexec ends at once. Electron's `app.relaunch` sets it on the app it opens, which keeps it until it is closed; so
 * did every Boni up to 0.4.121 as it opened again by itself after an update, and the next update failed (D-174).
 */
function barred() {
  try {
    return /^NoNewPrivs:\s*1/m.test(fs.readFileSync("/proc/self/status", "utf8"));
  } catch {
    return false;
  }
}

/**
 * Opens `program` once this process has ended, as a menu would: without that flag. `app.relaunch` is not used for it. A
 * process that has ended and nobody has collected still counts as there, so the wait has an end.
 */
function openAgain(program, args) {
  const wait =
    'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 150 ]; do n=$((n + 1)); sleep 0.1; done; shift; exec "$@"';
  spawn("/bin/sh", ["-c", wait, "boni-again", String(process.pid), program, ...args], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

/** What pkexec's end means when it installed nothing: null when what it ran is what ended. Its words have no translation. */
function refusal({ code, out, missing }) {
  if (missing) return "no-agent";
  if (code === 126 && /Request dismissed/.test(out)) return "cancelled";
  if (code !== 127) return null;
  if (/authentication agent|Error getting authority|Error checking for auth/.test(out))
    return "no-agent";
  return /Not authorized/.test(out) ? "refused" : null;
}

/** Runs a program to its end: its exit code (null if it was killed), whether it is `missing`, and what it printed. */
function run(command, args) {
  return new Promise((ok) => {
    let out = "";
    const p = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => ok({ code: null, missing: true, out: String(e) }));
    p.on("close", (code) => ok({ code, out }));
  });
}

/**
 * `dir`: a folder of this app for the downloads. `fetch`: the app's own. `exec`: `run`, or a test's.
 * `changed(state)`: how it goes, for every window: `phase` "downloading" (with its `percent`), "installing", "again"
 * (the password's window did not show, and is asked for again), "restart" (installed: Boni must start again to be the
 * new one) or null; and why the last one failed, until another begins.
 */
function createUpdates({
  dir,
  fetch,
  exec = run,
  log = () => {},
  changed = () => {},
  limits = LIMITS,
  wait = WINDOW,
  now = () => performance.now(),
  isBarred = barred,
}) {
  let running = false;
  let state = { phase: null, percent: 0, error: null };
  const set = (phase, percent = 0, error = null) => {
    if (phase === state.phase && percent === state.percent && error === state.error) return;
    state = { phase, percent, error };
    changed(state);
  };

  /**
   * The versions installed as Debian packages here; null for one that is not (from the source, an AppImage), `BROKEN`
   * for one left half done.
   */
  async function installed() {
    const out = {};
    for (const [app, { package: name }] of Object.entries(APPS)) {
      const r = await exec("dpkg-query", ["-W", "-f", "${db:Status-Status} ${Version}", name]);
      const [status, version] = r.code === 0 ? r.out.trim().split(" ") : [];
      if (/^(unpacked|half-)/.test(status ?? "")) out[app] = BROKEN;
      else
        out[app] =
          /^(installed|triggers-)/.test(status ?? "") && VERSION.test(version ?? "")
            ? version
            : null;
    }
    return out;
  }

  /** What was downloaded goes; if it cannot, the update went well all the same. */
  function clear() {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      log(`update: ${e.message}`);
    }
  }
  /** Packages kept by a try that got no password, and installed since by hand (`here`: what `installed` says). */
  function tidy(here) {
    if (running || !fs.existsSync(dir)) return;
    const wanted = Object.keys(APPS).some(
      (a) =>
        here[a] &&
        fs
          .readdirSync(dir)
          .map((f) => f.split("_"))
          .some(([name, v]) => name === APPS[a].package && VERSION.test(v) && newer(v, here[a])),
    );
    if (!wanted) clear();
  }

  async function download(app, version) {
    const { package: name, tag } = APPS[app];
    const file = fileOf(app, version);
    const r = await fetch(`${RELEASES}${tag}${version}`, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 404) throw new Error("not-published");
    if (!r.ok) throw new Error("download");
    const asset = ((await r.json()).assets ?? []).find((a) => a.name === file);
    const sha = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? "")?.[1];
    if (!sha) throw new Error("not-published");
    const to = path.join(dir, file);
    // Left by a try that got no password, also before Boni was opened again: it is not downloaded twice.
    if ((await sha256(to)) === sha) return [to, sha, name];
    const stall = new AbortController();
    let timer = setTimeout(() => stall.abort(), limits.stallMs);
    const hash = crypto.createHash("sha256");
    const f = await fs.promises.open(to, "w", 0o600);
    let bytes = 0;
    try {
      const res = await fetch(`${DOWNLOADS}${tag}${version}/${file}`, { signal: stall.signal });
      if (!res.ok || !res.body) throw new Error("download");
      for await (const piece of res.body) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), limits.stallMs);
        bytes += piece.length;
        if (bytes > limits.bytes) throw new Error("bad-file");
        hash.update(piece);
        await f.write(piece);
        if (asset.size > 0)
          set("downloading", Math.min(100, Math.floor((bytes / asset.size) * 100)));
      }
    } finally {
      clearTimeout(timer);
      await f.close();
    }
    if (hash.digest("hex") !== sha) throw new Error("bad-file");
    return [to, sha, name];
  }

  /** Asks for the password and installs `files`; again while its window could not show (`WINDOW`). */
  async function install(files) {
    let doubted = false;
    for (let ask = 1; ; ask++) {
      const from = now();
      // Open for longer than a window that could not show: from here on it waits for him, or installs.
      const shown = setTimeout(() => set("installing"), wait.doubtMs);
      // Its own agent asks in the terminal Boni was started from, if any, where nobody looks.
      const command = ["--disable-internal-agent", "/bin/sh", "-c", INSTALL, "boni-apps"];
      const r = await exec("pkexec", [...command, ...files]);
      clearTimeout(shown);
      const ms = Math.round(now() - from);
      const why = refusal(r);
      log(`update: ${r.code}${why ? ` ${why}` : ""} in ${ms} ms`);
      if (why) log(r.out.trim().split("\n")[0].slice(0, 300));
      if (why !== "cancelled") return { ...r, why };
      if (ms >= wait.doubtMs) return { ...r, why };
      const sure = ms < wait.sureMs;
      if (ask >= wait.asks || (!sure && doubted)) return { ...r, why: "unseen" };
      doubted ||= !sure;
      set("again");
      await new Promise((ok) => setTimeout(ok, wait.againMs));
    }
  }

  /**
   * Installs the versions asked for that are newer than the installed ones. The apps that changed, and why not all of
   * them: "busy", "nothing", "not-published", "download", "bad-file", "cancelled" (the password's window was closed), "unseen" (it never
   * showed, as far as can be told), "reopen" (this Boni cannot ask for it until it is closed and
   * opened, `barred`), "no-agent" (nothing here asks for a password), "refused", "install", "partial".
   * What was downloaded stays until it is installed.
   */
  async function update(wanted) {
    if (running || state.phase) return { updated: [], error: "busy" };
    running = true;
    const failed = (error) => {
      set(null, 0, error);
      return { updated: [], error };
    };
    try {
      const now = await installed();
      const apps = Object.keys(APPS).filter(
        (a) => now[a] && VERSION.test(String(wanted?.[a])) && newer(wanted[a], now[a]),
      );
      if (apps.length === 0) return { updated: [], error: "nothing" };
      if (isBarred()) return failed("reopen");
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const mine = apps.map((a) => fileOf(a, wanted[a]));
      for (const f of fs.readdirSync(dir))
        if (!mine.includes(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
      set("downloading");
      const files = [];
      for (const a of apps) files.push(...(await download(a, wanted[a])));
      set("installing");
      log(`update of ${apps.map((a) => `${a} ${wanted[a]}`).join(", ")}`);
      const r = await install(files);
      if (r.why) return failed(r.why);
      if (r.code !== 0) log(r.out.slice(-1500));
      // apt's code is not the answer: it can fail with one of the two installed, or both. What is here now is.
      const then = await installed();
      const updated = apps.filter((a) => then[a] === wanted[a]);
      if (updated.length === 0) return failed("install");
      const error = updated.length < apps.length ? "partial" : null;
      if (!error) clear();
      set(updated.includes("boni") ? "restart" : null, 0, error);
      return { updated, error };
    } catch (e) {
      const known = ["not-published", "download", "bad-file"].includes(e.message);
      log(`update: ${e.message}`);
      return failed(known ? e.message : "download");
    } finally {
      running = false;
    }
  }

  return { installed, tidy, update, state: () => state };
}

module.exports = { createUpdates, INSTALL, newer, refusal, barred, openAgain };
