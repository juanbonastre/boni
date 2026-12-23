const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createUpdates, INSTALL, newer } = require("./update.cjs");

const DEB = Buffer.from("an invented package");
const sha = crypto.createHash("sha256").update(DEB).digest("hex");

/** This machine and GitHub, as the update asks them: `installed` by package, and what each release gives. */
function world(t, o = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "boni-apps-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const installed = o.installed ?? { boni: "0.4.97", "boni-calendar-desktop": "0.8.29" };
  const asked = [];
  const root = [];
  const phases = [];
  const updates = createUpdates({
    dir: path.join(home, "updates"),
    changed: (s) => phases.at(-1) !== s.phase && phases.push(s.phase),
    limits: { bytes: 1000, stallMs: 50 },
    exec: async (command, args) => {
      if (command === "dpkg-query") {
        const v = installed[args.at(-1)];
        if (!v) return { code: 1, out: "" };
        return { code: 0, out: v.includes(" ") ? v : `installed ${v}` };
      }
      root.push([command, ...args]);
      for (const f of args.filter((a) => a.endsWith(".deb")))
        assert.deepEqual(fs.readFileSync(f), DEB);
      Object.assign(installed, o.then ?? (o.pkexec ? {} : AFTER));
      return { code: o.pkexec ?? 0, out: "" };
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
/** What dpkg says once both are installed. */
const AFTER = { boni: "0.4.98", "boni-calendar-desktop": "0.8.30" };
const BOTH = { boni: "0.4.98", calendar: "0.8.30" };

test("A-52 · both apps are downloaded from this repository's releases and installed at once, one password", async (t) => {
  const w = world(t);
  assert.deepEqual(await w.updates.installed(), { boni: "0.4.97", calendar: "0.8.29" });
  assert.deepEqual(await w.updates.update(BOTH), { updated: ["boni", "calendar"], error: null });
  assert.equal(w.root.length, 1);
  assert.deepEqual(w.root[0].slice(0, 5), ["pkexec", "/bin/sh", "-c", INSTALL, "boni-apps"]);
  assert.deepEqual(
    w.root[0].slice(5).map((a) => path.basename(a)),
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
    [{ pkexec: 126 }, "cancelled", 1],
    [{ pkexec: 100 }, "install", 1],
  ]) {
    const w = world(t, o);
    assert.deepEqual(await w.updates.update(BOTH), { updated: [], error });
    // Kept for a window that opens later.
    assert.deepEqual(w.updates.state(), { phase: null, percent: 0, error });
    assert.equal(w.root.length, roots, error);
    assert.equal(fs.existsSync(path.join(w.home, "updates")), false);
  }
  const w = world(t);
  const [first, second] = await Promise.all([w.updates.update(BOTH), w.updates.update(BOTH)]);
  assert.deepEqual([first.updated.length, second.error], [2, "busy"]);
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
