import { execFile, execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ServerUpdate } from "./update.ts";

/**
 * A-51: the piece that installs a published release from outside the server (updater/boni-update.py), run whole as a
 * process, with a stand-in for GitHub, for `docker` and for agent-sudo. What each stand-in does is what the piece
 * relies on; a run against the real Docker is said in the pull request that made it.
 */
const SCRIPT = fileURLToPath(new URL("../updater/boni-update.py", import.meta.url));
const OLD = "0.8.10";
const NEW = "0.8.11";
const RELEASE = "a".repeat(40);
const BEFORE = "b".repeat(40);
const LATER = "c".repeat(40);
const CODE = "123456";

const changelog = (...versions: string[]) =>
  `# Changelog\n\n${versions
    .map(
      (v) =>
        `## 2026-12-23 (tenth) — server ${v} · Boni desktop 0.4.1\n\nNeeds:\n- The server first.\n\nWhat it brings:\n- Something.\n`,
    )
    .join("\n")}`;

/** `docker`: images by name, one container, and what the new version does when it starts (`breaks`). */
const DOCKER = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const home = process.env.HOME_OF_TEST ?? __dirname;
const file = path.join(home, "docker.json");
const s = JSON.parse(fs.readFileSync(file, "utf8"));
const save = () => fs.writeFileSync(file, JSON.stringify(s));
const args = process.argv.slice(2);
s.calls.push(args.slice(0, 3).join(" "));
save();
const dir = process.cwd();
// The updater is killed here, as a power cut would; what Docker does by itself when the machine starts again follows.
const cut = () => { s.killAt = ""; save(); process.kill(process.ppid, "SIGKILL"); process.exit(0); };
const tag = () => fs.readFileSync(path.join(dir, "docker-compose.yml"), "utf8").match(/image: (boni-calendar-server:\\S+)/)[1];
const out = (t) => process.stdout.write(t + "\\n");
if (args[0] === "info") process.exit(s.down ? 1 : 0);
else if (args[0] === "tag") { s.images[args[2]] = args[1]; save(); }
else if (args[0] === "image") {
  const id = s.images[args.at(-1)];
  if (!id) process.exit(1);
  out(id);
} else if (args[0] === "inspect") {
  if (args.includes("{{.Image}}")) out(s.box.image);
  else out([s.box.running, s.box.restarts, s.box.since].join(" "));
} else if (args[0] === "logs") out(s.box.log);
else if (args[0] === "exec") {
  const answers = s.box.running && s.box.answers;
  if (s.box.dies) { s.box.running = false; save(); }
  process.exit(answers ? 0 : 1);
} else if (args[0] === "compose") {
  const what = args[1];
  process.stderr.write('time="2026" level=warning msg="a variable is not set"\\n');
  if (what === "config") out(tag() + "\\nboxed:current");
  else if (what === "ps") out("box1");
  else if (what === "build") {
    if (s.failBuilds > 0) { s.failBuilds--; save(); process.exit(17); }
    const code = fs.readFileSync(path.join(dir, "app", "code.txt"), "utf8").trim();
    s.images[tag()] = "id-" + code;
    s.images["boxed:current"] = "boxed-" + code;
    save();
    if (s.killAt === "build") cut();
  } else if (what === "stop") {
    if (s.breaks === "stop" && s.stops++ === 0) { save(); process.exit(1); }
    s.box.running = false;
    save();
  }
  else if (what === "up") {
    const image = s.images[tag()];
    // Cut before Docker did it; with «restart: always» the container there was starts by itself.
    if (s.killAt === "before up") { s.box.running = true; cut(); }
    if (s.killAt === "going back" && image === "id-old") {
      s.box.running = true;
      fs.appendFileSync(path.join(dir, "data", "users", "1.db"), " opened by new again");
      cut();
    }
    if (s.breaks === "both" && image === "id-old") process.exit(1);
    if (s.box.image === image && s.box.running) process.exit(0);
    s.box = { image, running: true, restarts: 0, since: new Date().toISOString(), log: "", answers: true, dies: false };
    const db = path.join(dir, "data", "users", "1.db");
    if (image === "id-new") {
      fs.appendFileSync(db, " opened by new");
      if (["exits", "link", "both"].includes(s.breaks)) s.box.running = false;
      if (s.breaks === "link") {
        fs.renameSync(path.join(dir, "data", "users"), path.join(dir, "data", "moved"));
        fs.symlinkSync(path.join(home, "elsewhere"), path.join(dir, "data", "users"));
      }
      if (s.breaks === "mute") s.box.answers = false;
      if (s.breaks === "later") s.box.dies = true;
    }
    if (s.box.running) s.box.log = "boni-calendar-server on http://127.0.0.1:8787";
    save();
    if (s.killAt === "up" && image === "id-new") cut();
  }
}
`;

const AGENT_SUDO = `#!${process.execPath}
const { spawnSync } = require("node:child_process");
const [, , run, code, action, ...args] = process.argv;
if (run !== "run" || code !== "${CODE}" || action !== "boni-update") { console.log("wrong code"); process.exit(1); }
const r = spawnSync("python3", ["SCRIPT", ...args], { stdio: "inherit", env: { ...process.env, AGENT_SUDO_USER: "x" } });
process.exit(r.status ?? 1);
`;

// Undone at the end: the tests run at the same time, each on a machine of its own.
const cleanups: (() => void)[] = [];
afterAll(() => {
  for (const c of cleanups.reverse()) c();
});

/** A source archive as GitHub makes it: one folder on top, the commit in the header git writes. */
async function archive(
  dir: string,
  commit: string,
  version: string,
  kind: string,
): Promise<Buffer> {
  const py = `
import io, sys, tarfile
out, commit, version, kind = sys.argv[1:5]
with tarfile.open(out, "w:gz", format=tarfile.PAX_FORMAT, pax_headers={"comment": commit}) as t:
    def add(name, text, **more):
        i = tarfile.TarInfo(name)
        i.size = len(text.encode())
        for k, v in more.items(): setattr(i, k, v)
        t.addfile(i, io.BytesIO(text.encode()))
    add("boni-x/code.txt", "new")
    add("boni-x/scripts/run.sh", "#!/bin/sh", mode=0o775)
    add("boni-x/CHANGELOG.md", open(version).read())
    if kind == "escape": add("boni-x/../../../escaped.txt", "no")
    if kind == "link": add("boni-x/link", "", type=tarfile.SYMTYPE, linkname="/etc")
`;
  const text = join(dir, "changelog.txt");
  writeFileSync(text, changelog(version, OLD));
  const file = join(dir, `${commit.slice(0, 4)}.tgz`);
  await new Promise<void>((ok, no) =>
    execFile("python3", ["-c", py, file, commit, text, kind], (e) => (e ? no(e) : ok())),
  );
  return readFileSync(file);
}

/** What the stand-in Docker and the piece write, as the tests read it. */
interface Told {
  [key: string]: unknown;
  calls: string[];
  box: Record<string, unknown>;
  images: Record<string, string>;
}

interface Github {
  ci: { status: string; conclusion: string | null };
  /** The CHANGELOG at each commit of main that touched it, newest first. */
  commits: [string, string][];
  archiveOf: string;
  down: boolean;
  /** Called when the source is asked for; true: the connection is cut halfway through it. */
  onSource: () => boolean;
}

async function machine(o: { kind?: string; conf?: Record<string, unknown> } = {}) {
  const home = mkdtempSync(join(tmpdir(), "boni-update-"));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, "server");
  const bin = join(home, "bin");
  for (const d of ["app", "update/out", "update/in"]) mkdirSync(join(dir, d), { recursive: true });
  // The data in another filesystem than the copies, where the machine has one at hand: a rename between them fails.
  const data = mkdtempSync(join(existsSync("/dev/shm") ? "/dev/shm" : home, "boni-update-"));
  cleanups.push(() => rmSync(data, { recursive: true, force: true }));
  mkdirSync(join(data, "users"));
  symlinkSync(data, join(dir, "data"));
  mkdirSync(bin);
  writeFileSync(join(dir, "app", "code.txt"), "old");
  writeFileSync(join(dir, "data", "system.db"), "accounts");
  writeFileSync(join(dir, "data", "users", "1.db"), "rows");
  const compose = `services:\n  boni-calendar:\n    image: boni-calendar-server:${OLD}   # the tag\n    mem_limit: 2g\n`;
  writeFileSync(join(dir, "docker-compose.yml"), compose);
  const github: Github = {
    ci: { status: "completed", conclusion: "success" },
    commits: [
      [RELEASE, changelog(NEW, OLD)],
      [BEFORE, changelog(OLD)],
    ],
    archiveOf: RELEASE,
    down: false,
    onSource: () => false,
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (v: unknown) => res.end(JSON.stringify(v));
    if (github.down) return void res.writeHead(503).end();
    const raw = url.pathname.match(/^\/raw\/o\/r\/(\w+)\/CHANGELOG\.md$/);
    if (url.pathname === "/api/repos/o/r/commits")
      return json(github.commits.map(([sha]) => ({ sha })));
    if (url.pathname === "/api/repos/o/r/actions/runs")
      return json({
        workflow_runs: [
          {
            path: ".github/workflows/ci.yml",
            head_sha: url.searchParams.get("head_sha"),
            ...github.ci,
          },
        ],
      });
    if (raw) return res.end(github.commits.find(([sha]) => sha === raw[1])?.[1] ?? "");
    if (url.pathname.startsWith("/source/o/r/tar.gz/")) {
      if (github.onSource()) {
        res.writeHead(200, { "content-length": "100000" });
        return void res.write("half", () => res.destroy());
      }
      return res.end(await archive(home, github.archiveOf, NEW, o.kind ?? ""));
    }
    res.writeHead(404).end();
  });
  cleanups.push(() => void server.close());
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const conf = join(home, "conf.json");
  const script = join(home, "boni-update.py");
  writeFileSync(
    conf,
    JSON.stringify({
      dir,
      repo: "o/r",
      api: `${at}/api`,
      raw: `${at}/raw`,
      source: `${at}/source`,
      agentSudo: [join(bin, "agent-sudo")],
      startSeconds: 60,
      settleSeconds: 0.5,
      retrySeconds: 0,
      pollSeconds: 0.1,
      spareBytes: 0,
      ...o.conf,
    }),
  );
  const text = readFileSync(SCRIPT, "utf8");
  const mine = text
    .replace('CONF = "/etc/boni-update.json"', () => `CONF = ${JSON.stringify(conf)}`)
    .replace(
      /^PATH = ".*"$/m,
      () => `PATH = ${JSON.stringify(`${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`)}`,
    );
  expect(mine).not.toBe(text);
  writeFileSync(script, mine);
  writeFileSync(
    join(bin, "docker"),
    DOCKER.replace("process.env.HOME_OF_TEST ?? __dirname", () => JSON.stringify(home)),
  );
  writeFileSync(
    join(bin, "agent-sudo"),
    AGENT_SUDO.replace("SCRIPT", () => script),
  );
  chmodSync(join(bin, "docker"), 0o755);
  chmodSync(join(bin, "agent-sudo"), 0o755);
  const docker = join(home, "docker.json");
  const state = (more: Record<string, unknown> = {}) => {
    const s = existsSync(docker) ? JSON.parse(readFileSync(docker, "utf8")) : {};
    writeFileSync(docker, JSON.stringify({ ...s, ...more }));
    return { ...s, ...more } as Told;
  };
  state({
    calls: [],
    failBuilds: 0,
    breaks: "",
    stops: 0,
    down: false,
    killAt: "",
    images: { [`boni-calendar-server:${OLD}`]: "id-old", "boxed:current": "boxed-old" },
    box: {
      image: "id-old",
      running: true,
      restarts: 0,
      since: "2026-12-01T00:00:00Z",
      log: "boni-calendar-server on http://127.0.0.1:8787",
      answers: true,
      dies: false,
    },
  });
  const running: { pid?: number } = {};
  const run = (...args: string[]) =>
    new Promise<{ code: number | null; out: string }>((ok) => {
      const p = spawn("python3", [script, ...args]);
      running.pid = p.pid;
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
      p.on("close", (code) => ok({ code, out }));
    });
  const watch = () => {
    const p = spawn("python3", [script, "--watch"], { stdio: "ignore" });
    cleanups.push(() => void p.kill("SIGKILL"));
    return p;
  };
  const read = (f: string) => readFileSync(join(dir, f), "utf8");
  const told = (f: string) => JSON.parse(read(`update/out/${f}.json`)) as Told;
  /** Everything as it was before: the code, the image's name, the databases, the server running. */
  const asBefore = () => {
    expect(read("app/code.txt")).toBe("old");
    expect(read("docker-compose.yml")).toBe(compose);
    expect(read("data/users/1.db")).toBe("rows");
    expect(read("data/system.db")).toBe("accounts");
    const s = state();
    expect(s.box).toMatchObject({ image: "id-old", running: true });
    expect(s.images["boxed:current"]).toBe("boxed-old");
    expect(existsSync(join(dir, "update/journal.json"))).toBe(false);
  };
  return { dir, home, github, state, run, running, watch, read, told, asBefore, conf };
}

const until = (f: () => void) => vi.waitFor(f, { timeout: 20_000, interval: 50 });
const ID = "00000000-0000-4000-8000-000000000001";

describe("A-51 · the server is updated from outside, by a published release", {
  concurrent: true,
}, () => {
  it("installs the newest release: its code, its image's name, a copy of the databases, and nothing else changed", async () => {
    const m = await machine();
    mkdirSync(join(m.dir, "update/before-0.8.9"));
    const check = await m.run("--check");
    expect(check, check.out).toMatchObject({ code: 0, out: expect.stringContaining(NEW) });
    expect(readdirSync(join(m.dir, "update/out"))).toEqual([]);
    m.asBefore();
    const r = await m.run(NEW, RELEASE);
    expect(r.out).toContain("outcome=installed");
    expect(r.code).toBe(0);
    expect(m.read("app/code.txt")).toBe("new");
    expect(m.read("docker-compose.yml")).toContain(
      `image: boni-calendar-server:${NEW}   # the tag\n    mem_limit`,
    );
    expect(m.read(`update/before-${NEW}/users/1.db`)).toBe("rows");
    expect(m.read(`app.bak-${OLD}/code.txt`)).toBe("old");
    // One copy is kept, the last.
    expect(existsSync(join(m.dir, "update/before-0.8.9"))).toBe(false);
    expect(m.state().box).toMatchObject({ image: "id-new", running: true });
    expect(m.told("run")).toMatchObject({ version: NEW, previous: OLD, outcome: "installed" });
    expect(m.told("available").current).toBe(NEW);
    // The databases were copied with the server stopped.
    const calls = m.state().calls;
    expect(calls.indexOf("compose stop boni-calendar")).toBeGreaterThan(
      calls.indexOf("compose build"),
    );
    expect(calls.indexOf("compose up -d")).toBeGreaterThan(
      calls.indexOf("compose stop boni-calendar"),
    );
  });

  it("refuses what is not the newest published release, not newer, or not green, and touches nothing", async () => {
    const m = await machine();
    const reason = async (...args: string[]) => {
      const r = await m.run(...args);
      expect(r.code).toBe(3);
      m.asBefore();
      expect(m.state().calls.some((c) => /build|stop|up/.test(c))).toBe(false);
      return m.told("run").reason;
    };
    expect(await reason("0.8.99")).toBe("not-the-release");
    // The app is told at once which one is.
    expect(m.told("available").release).toMatchObject({ version: NEW });
    expect(await reason(NEW, BEFORE)).toBe("not-the-release");
    m.github.ci = { status: "in_progress", conclusion: null };
    expect(await reason(NEW)).toBe("ci-running");
    m.github.ci = { status: "completed", conclusion: "failure" };
    expect(await reason(NEW)).toBe("ci-red");
    m.github.ci = { status: "completed", conclusion: "success" };
    m.github.commits = [[BEFORE, changelog(OLD)]];
    expect(await reason(OLD)).toBe("not-newer");
    m.github.down = true;
    expect(await reason(NEW)).toBe("no-github");
    m.github.down = false;
    m.github.commits = [[RELEASE, changelog(NEW, OLD)]];
    m.state({ down: true });
    expect(await reason(NEW)).toBe("docker");
    m.state({ down: false });
    m.github.onSource = () => true;
    expect(await reason(NEW)).toBe("no-github");
    const full = await machine({ conf: { spareBytes: 1e18 } });
    expect((await full.run(NEW)).code).toBe(3);
    expect(full.told("run").reason).toBe("no-room");
    full.asBefore();
    expect((await m.run("../etc")).code).toBe(2);
    expect((await m.run(NEW, "main")).code).toBe(2);
  });

  it("the release is the commit that wrote its entry, not a later one that mends the CHANGELOG", async () => {
    const m = await machine();
    m.github.commits.unshift([LATER, changelog(NEW, OLD)]);
    expect((await m.run(NEW, LATER)).code).toBe(3);
    expect((await m.run(NEW, RELEASE)).code).toBe(0);
  });

  it("refuses an archive of another commit, or with a link or a path that leaves its folder", async () => {
    for (const kind of ["commit", "escape", "link"]) {
      const m = await machine({ kind });
      if (kind === "commit") m.github.archiveOf = LATER;
      expect((await m.run(NEW)).code).toBe(3);
      expect(m.told("run").reason).toBe("bad-source");
      expect(existsSync(join(m.home, "escaped.txt"))).toBe(false);
      m.asBefore();
    }
  });

  it("a build that fails once is tried again; twice, and nothing was touched", async () => {
    const m = await machine();
    m.state({ failBuilds: 2 });
    expect((await m.run(NEW)).code).toBe(3);
    expect(m.told("run")).toMatchObject({ outcome: "nothing-changed", reason: "build" });
    m.asBefore();
    expect(m.state().calls.includes("compose stop boni-calendar")).toBe(false);
    m.state({ failBuilds: 1 });
    expect((await m.run(NEW)).code).toBe(0);
  });

  it("a new version that does not start, does not answer, or stops soon after: the one before is back, with its data", async () => {
    for (const [breaks, reason] of [
      ["exits", "did-not-start"],
      ["mute", "did-not-answer"],
      ["later", "did-not-start"],
    ] as const) {
      const m = await machine({ conf: breaks === "mute" ? { startSeconds: 1 } : {} });
      m.state({ breaks });
      const r = await m.run(NEW);
      expect(r.code, r.out).toBe(4);
      expect(m.told("run")).toMatchObject({ outcome: "rolled-back", reason });
      m.asBefore();
      // What the failed version wrote is not lost: it is apart.
      expect(m.read(`update/failed-${NEW}/users/1.db`)).toBe("rows opened by new");
    }
  });

  it("stopping the server fails, or it leaves a link where its data was: the one before is back, and nothing else is written", async () => {
    const stop = await machine();
    stop.state({ breaks: "stop" });
    expect((await stop.run(NEW)).code).toBe(4);
    stop.asBefore();
    const link = await machine();
    mkdirSync(join(link.home, "elsewhere"));
    link.state({ breaks: "link" });
    expect((await link.run(NEW)).code).toBe(4);
    expect(readdirSync(join(link.home, "elsewhere"))).toEqual([]);
    link.asBefore();
  });

  it("the one before does not start either: said as broken, and nothing more is installed until someone looks", async () => {
    const m = await machine();
    m.state({ breaks: "both" });
    expect((await m.run(NEW)).code).toBe(5);
    expect(m.told("run")).toMatchObject({ outcome: "broken", reason: "did-not-start" });
    expect(m.read(`update/before-${NEW}/users/1.db`)).toBe("rows");
    const calls = m.state().calls.length;
    expect((await m.run(NEW)).code).toBe(2);
    m.watch();
    await until(() => expect(m.told("available").release).not.toBe(null));
    const id = await new ServerUpdate(join(m.dir, "update")).install({
      version: NEW,
      commit: RELEASE,
      code: CODE,
    });
    await until(() => expect(m.told("run")).toMatchObject({ id, outcome: "broken" }));
    expect(m.state().calls.length).toBe(calls);
  });

  it("cut halfway by a power cut, the watcher settles it: undone before the start, finished after it", async () => {
    const cut = await machine();
    cut.state({ killAt: "build" });
    expect((await cut.run(NEW)).code).toBe(null);
    expect(cut.read("app/code.txt")).toBe("new");
    cut.watch();
    await until(() => expect(cut.told("run").outcome).toBe("nothing-changed"));
    await until(() => cut.asBefore());

    const up = await machine();
    up.state({ killAt: "up" });
    expect((await up.run(NEW)).code).toBe(null);
    up.watch();
    await until(() => expect(up.told("run").outcome).toBe("installed"));
    expect(up.state().box).toMatchObject({ image: "id-new", running: true });
  });

  it("cut while it downloads, the app is not left waiting", async () => {
    const m = await machine();
    m.github.onSource = () => {
      process.kill(m.running.pid ?? 0, "SIGKILL");
      return true;
    };
    expect((await m.run(NEW)).code).toBe(null);
    expect(m.told("run").outcome).toBe(null);
    m.watch();
    await until(() =>
      expect(m.told("run")).toMatchObject({ outcome: "nothing-changed", reason: "cut" }),
    );
    m.asBefore();
  });

  it("cut where Docker then starts the wrong one by itself: the data of before is back all the same", async () => {
    for (const [breaks, killAt] of [
      ["", "before up"],
      ["exits", "up"],
      ["exits", "going back"],
    ] as const) {
      const m = await machine();
      m.state({ breaks, killAt });
      expect((await m.run(NEW)).code).toBe(null);
      m.watch();
      await until(() => expect(m.told("run").outcome).toBe("rolled-back"));
      await until(() => m.asBefore());
    }
  });

  it("the watcher tells the app what is published, and installs it only with a good code", async () => {
    const m = await machine();
    m.watch();
    await until(() =>
      expect(m.told("available")).toMatchObject({
        current: OLD,
        release: { version: NEW, commit: RELEASE, ci: "green", needs: "- The server first." },
      }),
    );
    // The server's own side of it (update.ts), as the app reaches it.
    const server = new ServerUpdate(join(m.dir, "update"));
    expect(server.view()).toMatchObject({ on: true, current: OLD, release: { version: NEW } });
    const refused = await server.install({ version: NEW, commit: RELEASE, code: "654321" });
    await until(() =>
      expect(server.view().run).toMatchObject({ id: refused, outcome: "refused", reason: "code" }),
    );
    m.asBefore();
    const id = await server.install({ version: NEW, commit: RELEASE, code: CODE });
    await until(() => expect(server.view().run).toMatchObject({ id, outcome: "installed" }));
    expect(server.view()).toMatchObject({ current: NEW, release: null });
    expect(existsSync(join(m.dir, "update/in/request.json"))).toBe(false);
    // The code is written nowhere.
    for (const f of ["update/last.log", "update/out/run.json", "update/out/available.json"])
      expect(m.read(f)).not.toContain(CODE);
  });

  it("trusts nothing in the folder the server writes: a link, a folder, a stale or odd request does nothing", async () => {
    const m = await machine();
    m.watch();
    await until(() => expect(m.told("available").current).toBe(OLD));
    const path = join(m.dir, "update/in/request.json");
    const good = { ask: "install", id: ID, version: NEW, commit: RELEASE, code: CODE };
    const secret = join(m.home, "secret.json");
    writeFileSync(secret, JSON.stringify(good));
    const gone = () => until(() => expect(readdirSync(join(m.dir, "update/in"))).toEqual([]));
    symlinkSync(secret, path);
    await gone();
    mkdirSync(path);
    await gone();
    execFileSync("mkfifo", [path]);
    await gone();
    for (const bad of [
      { ...good, version: "0.8.11; reboot" },
      { ...good, commit: "main" },
      { ...good, code: "--help" },
      { ...good, id: "../x" },
      [],
      { ...good, padding: "x".repeat(5000) },
    ]) {
      writeFileSync(path, JSON.stringify(bad));
      await gone();
    }
    const staged = join(m.home, "stale.json");
    writeFileSync(staged, JSON.stringify(good));
    utimesSync(staged, new Date(0), new Date(0));
    renameSync(staged, path);
    await gone();
    expect(existsSync(secret)).toBe(true);
    expect(existsSync(join(m.dir, "update/out/run.json"))).toBe(false);
    m.asBefore();
  });

  it("codes and looks are not without limit: the server cannot try codes until one is good, nor use up GitHub", async () => {
    const m = await machine();
    m.watch();
    await until(() => expect(m.told("available").current).toBe(OLD));
    const path = join(m.dir, "update/in/request.json");
    const send = (q: Record<string, unknown>) => {
      writeFileSync(`${path}.tmp`, JSON.stringify(q));
      renameSync(`${path}.tmp`, path);
    };
    const reasons: unknown[] = [];
    for (let i = 1; i <= 6; i++) {
      const id = `${ID.slice(0, -1)}${i}`;
      const code = i < 6 ? "654321" : CODE;
      send({ ask: "install", id, version: NEW, commit: RELEASE, code });
      await until(() => expect(m.told("run")).toMatchObject({ id, phase: "done" }));
      reasons.push(m.told("run").reason);
    }
    expect(reasons).toEqual([...Array(5).fill("code"), "too-many-codes"]);
    m.asBefore();
    for (let i = 1; i <= 10; i++) {
      const before = m.told("available").at;
      send({ ask: "look", id: ID });
      await until(() => expect(m.told("available").at).not.toBe(before));
    }
    expect(m.told("available")).toMatchObject({ error: "no-github", release: { version: NEW } });
  });

  it("does not run from a configuration or a folder others can write", async () => {
    const m = await machine();
    chmodSync(m.conf, 0o666);
    expect(await m.run(NEW)).toMatchObject({ code: 1, out: expect.stringContaining("not-safe") });
    chmodSync(m.conf, 0o644);
    chmodSync(join(m.dir, "docker-compose.yml"), 0o664);
    expect(await m.run(NEW)).toMatchObject({ code: 1, out: expect.stringContaining("not-safe") });
    m.asBefore();
  });
});
