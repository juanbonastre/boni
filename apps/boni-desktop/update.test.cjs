const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createUpdates, INSTALL, newer, refusal, barred, openAgain } = require("./update.cjs");

const DEB = Buffer.from("an invented package");
const sha = crypto.createHash("sha256").update(DEB).digest("hex");

/** This machine and GitHub, as the update asks them: `installed` by package, and what each release gives. */
function world(t, o = {}) {
  const home = o.home ?? fs.mkdtempSync(path.join(os.tmpdir(), "boni-apps-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const installed = o.installed ?? { boni: "0.4.97", "boni-calendar-desktop": "0.8.29" };
  const asked = [];
  const root = [];
  const phases = [];
  let clock = 0;
  const updates = createUpdates({
    dir: path.join(home, "updates"),
    changed: (s) => phases.at(-1) !== s.phase && phases.push(s.phase),
    limits: { bytes: 1000, stallMs: 50 },
    wait: { sureMs: 500, doubtMs: 4000, againMs: 0, asks: 8, ...o.wait },
    now: () => clock,
    isBarred: () => o.barred ?? false,
    exec: async (command, args) => {
      if (command === "dpkg-query") {
        const v = installed[args.at(-1)];
        if (!v) return { code: 1, out: "" };
        return { code: 0, out: v.includes(" ") ? v : `installed ${v}` };
      }
      root.push([command, ...args]);
      o.look?.();
      for (const f of args.filter((a) => a.endsWith(".deb")))
        assert.deepEqual(fs.readFileSync(f), DEB);
      // The password's window, ask by ask: how long until pkexec ended without it, or null when it was typed.
      const ms = o.dismissed?.[root.length - 1] ?? null;
      if (ms !== null) {
        clock += ms;
        return { code: 126, out: DISMISSED };
      }
      await o.typing;
      Object.assign(installed, o.then ?? (o.pkexec ? {} : AFTER));
      return { code: o.pkexec ?? 0, out: o.out ?? "" };
    },
    fetch: async (url, { signal }) => {
      asked.push(url);
      if (o.offline) throw new Error("net");
      if (!url.startsWith("https://api.github.com/")) {
        if (!o.stalls) return new Response(o.body ?? DEB);
        // A connection that gives a piece and then nothing.
        const body = new ReadableStream({
          start(c) {
            c.enqueue(DEB.subarray(0, 4));
            signal.addEventListener("abort", () => c.error(signal.reason));
          },
        });
        return new Response(body);
      }
      if (o.missing) return new Response("{}", { status: 404 });
      const [, app, version] = /tags\/(boni|calendar)-desktop-v(.+)$/.exec(url);
      const name = app === "boni" ? "boni" : "boni-calendar-desktop";
      return Response.json({
        assets: [
          {
            name: `${name}_${version}_amd64.deb`,
            digest: `sha256:${sha}`,
            size: DEB.length,
            browser_download_url: "https://example.com/elsewhere",
          },
        ],
      });
    },
  });
  return { updates, asked, root, phases, home };
}
/** What pkexec 124 and 126 write, word for word. */
const DISMISSED = "Error executing command as another user: Request dismissed\n";
const NOT_ALLOWED =
  "Error executing command as another user: Not authorized\n\nThis incident has been reported.\n";
const NO_AGENT = "Error executing command as another user: No authentication agent found.\n";
const TEXT_AGENT =
  "Error creating textual authentication agent: Error opening current controlling terminal for the process (`/dev/tty'): No such device or address\n";
/** What dpkg says once both are installed. */
const AFTER = { boni: "0.4.98", "boni-calendar-desktop": "0.8.30" };
const BOTH = { boni: "0.4.98", calendar: "0.8.30" };

test("A-52 · both apps are downloaded from this repository's releases and installed at once, one password", async (t) => {
  const w = world(t);
  assert.deepEqual(await w.updates.installed(), { boni: "0.4.97", calendar: "0.8.29" });
  assert.deepEqual(await w.updates.update(BOTH), { updated: ["boni", "calendar"], error: null });
  assert.equal(w.root.length, 1);
  assert.deepEqual(w.root[0].slice(0, 6), [
    "pkexec",
    "--disable-internal-agent",
    "/bin/sh",
    "-c",
    INSTALL,
    "boni-apps",
  ]);
  assert.deepEqual(
    w.root[0].slice(6).map((a) => path.basename(a)),
    [
      "boni_0.4.98_amd64.deb",
      sha,
      "boni",
      "boni-calendar-desktop_0.8.30_amd64.deb",
      sha,
      "boni-calendar-desktop",
    ],
  );
  assert.deepEqual(w.phases, ["downloading", "installing", "restart"]);
  // Installed, and Boni not started again yet: no other one begins.
  assert.equal((await w.updates.update(BOTH)).error, "busy");
  const releases = [
    "https://api.github.com/repos/juanbonastre/boni/releases/",
    "https://github.com/juanbonastre/boni/releases/",
  ];
  for (const url of w.asked)
    assert.ok(
      releases.some((r) => url.startsWith(r)),
      url,
    );
  assert.equal(fs.existsSync(path.join(w.home, "updates")), false);
});

test("A-52 · only what is newer and installed here; nothing of what a page says but two versions", async (t) => {
  const one = world(t, { installed: { boni: "0.4.97" } });
  assert.deepEqual(await one.updates.update(BOTH), { updated: ["boni"], error: null });
  const same = world(t);
  for (const wanted of [
    { boni: "0.4.97", calendar: "0.8.9" },
    { boni: "../../x", calendar: "0.8.30; reboot" },
    null,
  ])
    assert.deepEqual(await same.updates.update(wanted), { updated: [], error: "nothing" });
  assert.deepEqual([same.asked, same.root], [[], []]);
  assert.equal(newer("0.4.100", "0.4.99"), true);
});

test("A-52 · not the published file, too big, no connection or one that stops, no release, no password: said, nothing installed", async (t) => {
  for (const [o, error, roots] of [
    [{ body: "something else" }, "bad-file", 0],
    [{ body: "x".repeat(1001) }, "bad-file", 0],
    [{ stalls: true }, "download", 0],
    [{ offline: true }, "download", 0],
    [{ missing: true }, "not-published", 0],
    [{ dismissed: [9000] }, "cancelled", 1],
    [{ barred: true }, "reopen", 0],
    [{ pkexec: 127, out: NO_AGENT }, "no-agent", 1],
    [{ pkexec: 127, out: NOT_ALLOWED }, "refused", 1],
    [{ pkexec: 100 }, "install", 1],
  ]) {
    const w = world(t, o);
    assert.deepEqual(await w.updates.update(BOTH), { updated: [], error });
    // Kept for a window that opens later.
    assert.deepEqual(w.updates.state(), { phase: null, percent: 0, error });
    assert.equal(w.root.length, roots, error);
  }
  const w = world(t);
  const [first, second] = await Promise.all([w.updates.update(BOTH), w.updates.update(BOTH)]);
  assert.deepEqual([first.updated.length, second.error], [2, "busy"]);
});

test("D-174 · a password's window that could not show is asked for again, and who closed it sees it twice at most", async (t) => {
  for (const [dismissed, error, roots, again] of [
    // At once: nobody saw it. It shows when the other program lets go of the keyboard.
    [[60, 60, 60], null, 4, true],
    [Array(20).fill(60), "unseen", 8, true],
    // Cinnamon's own tries first, two seconds: it may have been seen.
    [[2300], null, 2, true],
    [[2300, 2300, 2300], "unseen", 2, true],
    [[2300, 60, 60, 2300], "unseen", 4, true],
    // Closed by a quick hand.
    [[800, 800, 800], "unseen", 2, true],
    [[60, 9000], "cancelled", 2, true],
    [[9000], "cancelled", 1, false],
  ]) {
    const w = world(t, { dismissed });
    assert.equal((await w.updates.update(BOTH)).error, error, String(dismissed));
    assert.equal(w.root.length, roots, String(dismissed));
    assert.equal(w.phases.includes("again"), again, String(dismissed));
    assert.equal(w.updates.state().error, error);
  }
});

test("D-174 · once its window shows, it is said to be waiting for the password, not that it is asked for again", async (t) => {
  let typed;
  const typing = new Promise((ok) => {
    typed = ok;
  });
  const w = world(t, { dismissed: [1], typing, wait: { doubtMs: 5 } });
  const going = w.updates.update(BOTH);
  setTimeout(typed, 100);
  assert.equal((await going).error, null);
  assert.deepEqual(w.phases, ["downloading", "installing", "again", "installing", "restart"]);
});

test("D-174 · packages kept and installed by hand since are deleted; those still to install stay", async (t) => {
  const w = world(t, { dismissed: [9000] });
  const kept = () => fs.existsSync(path.join(w.home, "updates"));
  w.updates.tidy(await w.updates.installed());
  await w.updates.update(BOTH);
  w.updates.tidy({ boni: "0.4.98", calendar: "0.8.29" });
  assert.equal(kept(), true);
  w.updates.tidy({ boni: "0.4.98", calendar: "0.8.30" });
  assert.equal(kept(), false);
});

test("D-174 · Boni opens again once it has ended, able to ask for the password; one that is not says so before downloading", async (t) => {
  const w = world(t, { barred: true });
  assert.equal((await w.updates.update(BOTH)).error, "reopen");
  assert.deepEqual(w.asked, []);
  const seen = path.join(w.home, "seen");
  const again = path.join(w.home, "again");
  fs.writeFileSync(
    again,
    `#!/bin/sh\n{ kill -0 "$1" 2>/dev/null && echo running; echo "$2"; grep NoNewPrivs /proc/self/status; } > "${seen}.new"\nmv "${seen}.new" "${seen}"\n`,
    { mode: 0o755 },
  );
  const run = (...with_) =>
    spawnSync(
      with_[0] ?? process.execPath,
      [
        ...with_.slice(1),
        ...(with_.length ? [process.execPath] : []),
        "-e",
        `const u = require(${JSON.stringify(path.join(__dirname, "update.cjs"))});
        console.log(u.barred());
        u.openAgain(${JSON.stringify(again)}, [String(process.pid), "--window=a b"]);
        setTimeout(() => {}, 300);`,
      ],
      { encoding: "utf8" },
    ).stdout.trim();
  const opened = async () => {
    for (let n = 0; n < 100 && !fs.existsSync(seen); n++)
      await new Promise((ok) => setTimeout(ok, 50));
  };
  assert.equal(run(), String(barred()));
  await opened();
  const flag = /NoNewPrivs:\s*\d/.exec(fs.readFileSync("/proc/self/status", "utf8"))[0];
  assert.equal(fs.readFileSync(seen, "utf8"), `--window=a b\n${flag}\n`);
  // Seen for what it is in a process that has the flag, as `app.relaunch` leaves it.
  fs.rmSync(seen);
  assert.equal(run("setpriv", "--no-new-privs"), "true");
  // It opens it too, once it has ended: its folder goes only then, or a file came while it was being removed.
  await opened();
  assert.ok(fs.existsSync(seen));
});

test("D-174 · what pkexec says is told from what the installation says", () => {
  for (const [r, why] of [
    [{ code: 126, out: DISMISSED }, "cancelled"],
    [{ code: 127, out: NOT_ALLOWED }, "refused"],
    [{ code: 127, out: NO_AGENT }, "no-agent"],
    [{ code: 127, out: TEXT_AGENT }, "no-agent"],
    [{ code: 127, out: "Error getting authority: Error initializing authority" }, "no-agent"],
    [{ code: null, missing: true, out: "Error: spawn pkexec ENOENT" }, "no-agent"],
    // Killed halfway: what is installed then is the answer.
    [{ code: null, out: "" }, null],
    // The script's own: a program it did not find, or could not run.
    [{ code: 127, out: "/bin/sh: 1: apt-get: not found" }, null],
    [{ code: 126, out: "" }, null],
    [{ code: 0, out: "" }, null],
  ])
    assert.equal(refusal(r), why, JSON.stringify(r));
});

test("D-174 · after no password, trying again downloads nothing, also once Boni was closed; a changed file, or another version's, is not used", async (t) => {
  const before = world(t, { dismissed: [9000, 9000] });
  const downloads = (w) => w.asked.filter((u) => u.startsWith("https://github.com/")).length;
  await before.updates.update(BOTH);
  await before.updates.update(BOTH);
  assert.equal(downloads(before), 2);
  // Boni opened again.
  const { home } = before;
  const seen = [];
  const files = () => fs.readdirSync(path.join(home, "updates"));
  const w = world(t, { home, look: () => seen.push(...files()) });
  const at = (f) => path.join(home, "updates", f);
  fs.writeFileSync(at("boni_0.4.98_amd64.deb"), "changed");
  fs.writeFileSync(at("boni_0.4.96_amd64.deb"), "of before");
  assert.deepEqual(await w.updates.update(BOTH), { updated: ["boni", "calendar"], error: null });
  assert.equal(downloads(w), 1);
  assert.deepEqual(seen.sort(), [
    "boni-calendar-desktop_0.8.30_amd64.deb",
    "boni_0.4.98_amd64.deb",
  ]);
  assert.equal(fs.existsSync(path.join(home, "updates")), false);
});

test("A-52 · apt fails: what counts is what is installed then; an app left half done is offered again", async (t) => {
  for (const [then, updated, error, phase] of [
    [{ boni: "0.4.98" }, ["boni"], "partial", "restart"],
    [{ "boni-calendar-desktop": "0.8.30" }, ["calendar"], "partial", null],
    [AFTER, ["boni", "calendar"], null, "restart"],
    [{ boni: "unpacked 0.4.98" }, [], "install", null],
  ]) {
    const w = world(t, { pkexec: 100, then });
    assert.deepEqual(await w.updates.update(BOTH), { updated, error });
    assert.equal(w.updates.state().phase, phase);
  }
  const half = world(t, { installed: { boni: "half-configured 0.4.98" } });
  assert.deepEqual(await half.updates.installed(), { boni: "0.0.0", calendar: null });
  assert.deepEqual((await half.updates.update(BOTH)).updated, ["boni"]);
});

test("A-52 · the workflow publishes what this looks for: the same tags and file names", () => {
  const root = path.join(__dirname, "..", "..");
  const yml = fs.readFileSync(path.join(root, ".github/workflows/desktop.yml"), "utf8");
  for (const [app, name] of [
    ["boni", "boni"],
    ["calendar", "boni-calendar-desktop"],
  ]) {
    assert.ok(yml.includes(`tag_name: ${app}-desktop-v\${{ needs.packages.outputs.${app} }}`));
    assert.ok(yml.includes(`files: ${name}_*_amd64.deb`));
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, `apps/${app}-desktop/package.json`), "utf8"),
    );
    assert.equal(pkg.build.deb?.packageName ?? pkg.name, name);
  }
});

test("A-52 · as root: it installs copies of its own, only if they are the checked files and the right packages", (t) => {
  const { home } = world(t);
  const bin = path.join(home, "bin");
  fs.mkdirSync(bin);
  const script = (name, text) =>
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  script("dpkg-deb", "echo boni");
  script(
    "apt-get",
    `for f in "$@"; do case $f in *.deb) cat "$f" >> "${home}/installed"; echo "$f" >> "${home}/where";; esac; done`,
  );
  const file = path.join(home, "x.deb");
  fs.writeFileSync(file, DEB);
  const go = (...args) =>
    spawnSync("/bin/sh", ["-c", INSTALL, "boni-apps", ...args], {
      env: { PATH: `${bin}:/usr/bin:/bin` },
    }).status;
  assert.notEqual(go(file, "0".repeat(64), "boni"), 0);
  assert.notEqual(go(file, sha, "another"), 0);
  assert.equal(fs.existsSync(path.join(home, "installed")), false);
  assert.equal(go(file, sha, "boni"), 0);
  assert.deepEqual(fs.readFileSync(path.join(home, "installed")), DEB);
  const where = fs.readFileSync(path.join(home, "where"), "utf8").trim();
  assert.match(where, /^\/var\/tmp\/boni-apps\./);
  assert.equal(fs.existsSync(where), false);
  // apt failing: what it left unpacked is set up, and its own code is the answer.
  script("apt-get", "exit 100");
  script("dpkg", `echo "$@" >> "${home}/configured"; exit 1`);
  assert.equal(go(file, sha, "boni"), 100);
  assert.equal(fs.readFileSync(path.join(home, "configured"), "utf8"), "--configure boni\n");
});
