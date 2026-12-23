// «Actualizar» of the desktop apps (A-52): Boni and Boni Calendar, both at once and with the user's password once. The
// server says which versions go with it; this downloads them from this repository's releases, checks them against the
// SHA-256 GitHub gives, and has apt install them as root through pkexec, which asks for the password itself. Nothing
// here ever sees the password, and a page can only name two versions.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const RELEASES = "https://api.github.com/repos/juanbonastre/boni/releases/tags/";
const DOWNLOADS = "https://github.com/juanbonastre/boni/releases/download/";
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
/** The most a package may weigh, and how long a download may stand still: a slow one goes on for as long as it takes. */
const LIMITS = { bytes: 400 * 1024 * 1024, stallMs: 60_000 };
/** What an app that a failed installation left half done says: older than any, so that updating it is offered again. */
const BROKEN = "0.0.0";
/** Each app: its Debian package, and the tag of its releases (.github/workflows/desktop.yml). */
const APPS = {
  boni: { package: "boni", tag: "boni-desktop-v" },
  calendar: { package: "boni-calendar-desktop", tag: "calendar-desktop-v" },
};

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

/** Runs a program to its end: its exit code (null if it could not start) and what it printed. */
function run(command, args) {
  return new Promise((ok) => {
    let out = "";
    const p = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", (e) => ok({ code: null, out: String(e) }));
    p.on("close", (code) => ok({ code, out }));
  });
}

/**
 * `dir`: a folder of this app for the downloads. `fetch`: the app's own. `exec`: `run`, or a test's.
 * `changed(state)`: how it goes, for every window: `phase` "downloading" (with its `percent`), "installing", "restart"
 * (installed: Boni must start again to be the new one) or null; and why the last one failed, until another begins.
 */
function createUpdates({
  dir,
  fetch,
  exec = run,
  log = () => {},
  changed = () => {},
  limits = LIMITS,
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

  async function download(app, version) {
    const { package: name, tag } = APPS[app];
    const file = `${name}_${version}_amd64.deb`;
    const r = await fetch(`${RELEASES}${tag}${version}`, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 404) throw new Error("not-published");
    if (!r.ok) throw new Error("download");
    const asset = ((await r.json()).assets ?? []).find((a) => a.name === file);
    const sha = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? "")?.[1];
    if (!sha) throw new Error("not-published");
    const stall = new AbortController();
    let timer = setTimeout(() => stall.abort(), limits.stallMs);
    const to = path.join(dir, file);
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

  /**
   * Installs the versions asked for that are newer than the installed ones. The apps that changed, and why not all of
   * them: "busy", "nothing", "not-published", "download", "bad-file", "cancelled" (the password), "install", "partial".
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
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      set("downloading");
      const files = [];
      for (const a of apps) files.push(...(await download(a, wanted[a])));
      set("installing");
      const r = await exec("pkexec", ["/bin/sh", "-c", INSTALL, "boni-apps", ...files]);
      log(`update of ${apps.map((a) => `${a} ${wanted[a]}`).join(", ")}: ${r.code}`);
      // pkexec's own: 126, the password's window was closed; 127, it was not given or nobody can ask for it.
      if (r.code === 126 || r.code === 127) return failed("cancelled");
      if (r.code !== 0) log(r.out.slice(-1500));
      // apt's code is not the answer: it can fail with one of the two installed, or both. What is here now is.
      const then = await installed();
      const updated = apps.filter((a) => then[a] === wanted[a]);
      if (updated.length === 0) return failed("install");
      const error = updated.length < apps.length ? "partial" : null;
      set(updated.includes("boni") ? "restart" : null, 0, error);
      return { updated, error };
    } catch (e) {
      const known = ["not-published", "download", "bad-file"].includes(e.message);
      log(`update: ${e.message}`);
      return failed(known ? e.message : "download");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      running = false;
    }
  }

  return { installed, update, state: () => state };
}

module.exports = { createUpdates, INSTALL, newer };
