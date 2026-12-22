/**
 * The public repository's single commit is built and checked as T-22 says (docs/principios.md; `scripts/clean-repo.mjs`;
 * task 190): one commit of exactly the source tree, by the «noreply» identity, with no other ref, reflog or object of
 * the old history; refused into the checkout or over a folder with files; the same input gives the same commit. With
 * T-17's checks of a commit's metadata and of a pull request's title and body, and the license the repository carries.
 * Real git in invented repositories.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  BETTERLEAKS_CONFIG,
  BETTERLEAKS_IMAGE,
  betterleaks,
  build,
  KNOWN_FINDINGS,
  knownFindings,
  markers,
  runCounts,
  structureProblems,
  unexplained,
} from "./clean-repo.mjs";
import {
  biomePath,
  commitProblems,
  fold,
  hashOf,
  privatePath,
  pullRequestProblems,
} from "./counts.mjs";

const TMP = mkdtempSync(join(tmpdir(), "boni-clean-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

// Invented, joined at run time so that none of them stands whole in this file.
const REAL = ["ejemplo.persona", "correo.es"].join("@");
const NOREPLY = ["12345+ejemplana", "users.noreply.github.com"].join("@");
const SURNAME = ["Ejem", "plóriz"].join("");
const SALT = "sal-de-prueba";
const hashes = { salt: SALT, byHash: new Map([[hashOf(SALT, fold(SURNAME)), "name"]]) };

const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
Object.assign(ENV, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();

let n = 0;
/** An old history: two commits by a real address, a tag, another branch, a tracked file that .gitignore matches. */
function oldRepo() {
  const dir = join(TMP, `old${n++}`);
  mkdirSync(join(dir, "docs"), { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", SURNAME);
  git(dir, "config", "user.email", REAL);
  writeFileSync(join(dir, "a.txt"), "first\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", `first, by ${SURNAME}`);
  writeFileSync(join(dir, "a.txt"), "second\n");
  writeFileSync(join(dir, ".gitignore"), "*.log\n");
  writeFileSync(join(dir, "kept.log"), "tracked though ignored\n");
  writeFileSync(join(dir, "docs/x.md"), "Fixed in #599.\ncolor: #123;\n");
  git(dir, "add", "-A");
  git(dir, "add", "-f", "kept.log");
  git(dir, "commit", "-qm", "second");
  git(dir, "tag", "v1");
  git(dir, "branch", "other");
  writeFileSync(join(dir, "untracked.txt"), "not in git\n");
  return dir;
}

test("T-22 · the copy is one commit of exactly the source tree, by the noreply identity, with no other ref or reflog", () => {
  const old = oldRepo();
  const out = join(TMP, `out${n++}`);
  const built = build({ source: old, commit: "main", out, email: NOREPLY });
  assert.equal(built.tree, git(old, "rev-parse", "main^{tree}"));
  assert.equal(git(out, "rev-parse", "HEAD^{tree}"), built.tree, "the very same tree id");
  assert.equal(git(out, "rev-list", "--all", "--count"), "1");
  assert.equal(git(out, "for-each-ref", "--format=%(refname)"), "refs/heads/main");
  assert.equal(
    git(out, "log", "-1", "--format=%an <%ae>|%cn <%ce>"),
    `Boni <${NOREPLY}>|Boni <${NOREPLY}>`,
  );
  assert.equal(git(out, "log", "-1", "--format=%B"), "Boni");
  assert.ok(existsSync(join(out, "kept.log")), "a tracked file .gitignore matches is kept");
  assert.ok(!existsSync(join(out, "untracked.txt")), "nothing untracked of the checkout");
  assert.deepEqual(structureProblems(out, { tree: built.tree, identity: built.identity }), []);
  // An empty folder of reflogs is no reflog.
  mkdirSync(join(out, ".git/logs/refs/heads"), { recursive: true });
  assert.deepEqual(structureProblems(out, { tree: built.tree, identity: built.identity }), []);
  assert.deepEqual(commitProblems(git(out, "cat-file", "-p", "HEAD"), hashes), []);
  const objects = git(out, "cat-file", "--batch-all-objects", "--batch-check=%(objecttype)").split(
    "\n",
  );
  assert.equal(
    objects.filter((t) => t === "commit").length,
    1,
    "no commit object of the old history",
  );
});

test("T-22 · the same commit, identity and message give the same commit id, so the build is repeatable", () => {
  const old = oldRepo();
  const a = join(TMP, `out${n++}`);
  const b = join(TMP, `out${n++}`);
  build({ source: old, commit: "main", out: a, email: NOREPLY });
  build({ source: old, commit: "main", out: b, email: NOREPLY });
  assert.equal(git(a, "rev-parse", "HEAD"), git(b, "rev-parse", "HEAD"));
});

test("T-22 · it refuses a real address, a folder inside the checkout and a folder with files in it", () => {
  const old = oldRepo();
  assert.throws(
    () => build({ source: old, out: join(TMP, `out${n++}`), email: REAL }),
    /«noreply»/,
  );
  assert.throws(
    () => build({ source: old, commit: "main", out: join(old, "copy"), email: NOREPLY }),
    /inside the checkout/,
  );
  const full = join(TMP, `out${n++}`);
  mkdirSync(full);
  writeFileSync(join(full, "x"), "x");
  assert.throws(
    () => build({ source: old, commit: "main", out: full, email: NOREPLY }),
    /not empty/,
  );
});

test("T-22 · a copy with another ref, a second commit or another author is said to be wrong", () => {
  const old = oldRepo();
  const out = join(TMP, `out${n++}`);
  const built = build({ source: old, commit: "main", out, email: NOREPLY });
  git(out, "tag", "x");
  writeFileSync(join(out, "b.txt"), "b\n");
  git(out, "add", "-A");
  git(out, "-c", `user.email=${REAL}`, "-c", "user.name=x", "commit", "-qm", "b");
  const problems = structureProblems(out, built).join("\n");
  assert.match(problems, /refs: refs\/heads\/main, refs\/tags\/x, not refs\/heads\/main alone/);
  assert.match(problems, /2 commits, not one/);
  assert.match(problems, /the commit has a parent/);
  assert.match(problems, /its tree is not the source commit's tree/);
  assert.match(problems, /its author is not Boni/);
});

test("T-22 · the copy's counts run with the Biome and the private hashes of the clone it was made from", () => {
  const copy = join(TMP, `out${n++}`);
  mkdirSync(join(copy, "scripts"), { recursive: true });
  // A stand-in for the copy's own script: it says what it was given.
  writeFileSync(
    join(copy, "scripts/counts.mjs"),
    "console.log(JSON.stringify([process.env.BONI_COUNTS_BIOME, process.env.BONI_COUNTS_PRIVATE, process.cwd(), process.argv[2]]));",
  );
  const r = runCounts(copy, { args: ["--report"] });
  const [biome, hidden, cwd, arg] = JSON.parse(r.stdout);
  assert.ok(existsSync(biome), `${biome} is there`);
  assert.equal(biome, biomePath({ BONI_COUNTS_BIOME: biome }), "and the script takes it");
  assert.equal(hidden, privatePath(), "the private hashes' place is this clone's, not the copy's");
  assert.equal(cwd, realpathSync(copy));
  assert.equal(arg, "--report");
});

test("T-22 · the markers: a #NNN reference in Markdown, not a CSS colour", () => {
  const old = oldRepo();
  const out = join(TMP, `out${n++}`);
  build({ source: old, commit: "main", out, email: NOREPLY });
  const { refs } = markers(out);
  assert.deepEqual([...refs], [["docs/x.md", 1]]);
});

test("T-17 · a commit's metadata: a real address, the owner's name or a secret in its message is found, never said", () => {
  const object = (who, message) =>
    `tree ${"a".repeat(40)}\nauthor ${who} 1764800000 +0000\ncommitter ${who} 1764800000 +0000\n\n${message}\n`;
  assert.deepEqual(commitProblems(object(`Boni <${NOREPLY}>`, "Boni"), hashes), []);
  assert.deepEqual(
    commitProblems(object(`GitHub <${["noreply", "github.com"].join("@")}>`, "x (#3)"), hashes),
    [],
  );
  assert.deepEqual(commitProblems(object("Ejemplo <ejemplo@example.com>", "x"), hashes), []);
  // A co-author line's «noreply» address is nobody's; a real address in a message is still found.
  const coauthor = `x\n\nCo-Authored-By: Ayudante <${["noreply", "ejemplo-ia.com"].join("@")}>`;
  assert.deepEqual(commitProblems(object(`Boni <${NOREPLY}>`, coauthor), hashes), []);
  assert.deepEqual(
    commitProblems(object(`Boni <${NOREPLY}>`, `x\n\nCo-Authored-By: Ejem <${REAL}>`), hashes),
    ["T-17 · the commit: its message holds «email» at line 3, column 23"],
  );
  const found = commitProblems(
    object(`${SURNAME} <${REAL}>`, `fixed\n\nas ${SURNAME} said`),
    hashes,
  );
  assert.deepEqual(found, [
    "T-17 · the commit: its author's address is not a GitHub «noreply» one (users.noreply.github.com)",
    "T-17 · the commit: its author's name holds «name»",
    "T-17 · the commit: its committer's address is not a GitHub «noreply» one (users.noreply.github.com)",
    "T-17 · the commit: its committer's name holds «name»",
    "T-17 · the commit: its message holds «name» at line 3, column 4",
  ]);
  assert.ok(!found.join("\n").includes(SURNAME) && !found.join("\n").includes(REAL));
});

test("T-17 · in CI, a pull request's title and body are checked as a file is; elsewhere, nothing to read", () => {
  const event = join(TMP, `event${n++}.json`);
  writeFileSync(
    event,
    JSON.stringify({
      pull_request: { title: "Task 1: a fix", body: `What ${SURNAME} asked.\n\nMail ${REAL}` },
    }),
  );
  assert.deepEqual(pullRequestProblems(hashes, { GITHUB_EVENT_PATH: event }), [
    "T-17 · the pull request's body holds «email» at line 3, column 6: edit it, then push again",
    "T-17 · the pull request's body holds «name» at line 1, column 6: edit it, then push again",
  ]);
  writeFileSync(event, JSON.stringify({ pull_request: { title: "Task 1", body: null } }));
  assert.deepEqual(pullRequestProblems(hashes, { GITHUB_EVENT_PATH: event }), []);
  writeFileSync(event, JSON.stringify({ push: {} }));
  assert.deepEqual(pullRequestProblems(hashes, { GITHUB_EVENT_PATH: event }), []);
  assert.deepEqual(pullRequestProblems(hashes, {}), []);
});

/**
 * A stand-in for `docker`: `image inspect` answers for the pinned image only (or for none), and `run` plays
 * betterleaks over the mounted folder: two `generic-password` findings in a commit scan's `a.txt` and one in a tree
 * scan's `docs/x.md`, plus a «saw-git» finding if the tree it is given holds a .git folder or node_modules (the tracked
 * files alone are scanned). Every call's arguments go to `<bin>.log`, one call a line.
 */
function fakeDocker({ image = BETTERLEAKS_IMAGE, scanExit } = {}) {
  const bin = join(TMP, `docker${n++}`);
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(`${bin}.log`)}, JSON.stringify(a) + "\\n");
if (a[0] === "image") process.exit(a.includes(${JSON.stringify(image)}) ? 0 : 1);
const mount = a[a.indexOf("-v") + 1].replace(/:\\/repo:ro$/, "");
const command = a[a.indexOf(${JSON.stringify(BETTERLEAKS_IMAGE)}) + 1];
const exit = ${scanExit === undefined ? 'Number(a[a.indexOf("--exit-code") + 1])' : scanExit};
const found = command === "git"
  ? [1, 2].map((l) => ({ RuleID: "generic-password", File: "a.txt", StartLine: l, Secret: "REDACTED" }))
  : [{ RuleID: "generic-password", File: "/repo/docs/x.md", StartLine: 1, Secret: "REDACTED" }];
if (command === "dir" && (fs.existsSync(path.join(mount, ".git")) || fs.existsSync(path.join(mount, "node_modules"))))
  found.push({ RuleID: "saw-git", File: "/repo/x", StartLine: 1 });
if (${scanExit === undefined}) console.log(JSON.stringify(found));
process.exit(found.length ? exit : 0);
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

test("T-22 · betterleaks runs in a sandboxed container by its digest over the commit and the tracked files alone; a finding passes only while its rule and file are within the known list", () => {
  const old = oldRepo();
  writeFileSync(join(old, BETTERLEAKS_CONFIG), "title = 'x'\n");
  mkdirSync(join(old, "scripts"));
  writeFileSync(
    join(old, KNOWN_FINDINGS),
    "# comment\ngeneric-password a.txt 1 one known\ngeneric-password docs/x.md 1 a label\n",
  );
  git(old, "add", "-A");
  git(old, "commit", "-qm", "scanner");
  const out = join(TMP, `out${n++}`);
  build({ source: old, commit: "main", out, email: NOREPLY });
  mkdirSync(join(out, "node_modules"));

  const docker = fakeDocker();
  const scans = betterleaks(out, { docker });
  // The commit's second finding in a.txt is over the known one: both are said, by rule, file and line. The tree's
  // one in docs/x.md is known; the scan is given the tracked files alone (no «saw-git»).
  assert.deepEqual(scans, [
    {
      scan: "commit",
      status: "found",
      findings: [
        { rule: "generic-password", file: "a.txt", line: 1 },
        { rule: "generic-password", file: "a.txt", line: 2 },
      ],
      known: 0,
      text: "",
    },
    { scan: "tree", status: "clean", findings: [], known: 1, text: "" },
  ]);
  const calls = readFileSync(`${docker}.log`, "utf8").trim().split("\n").map(JSON.parse);
  for (const run of calls.filter((c) => c[0] === "run")) {
    const at = run.indexOf(BETTERLEAKS_IMAGE);
    assert.ok(at > 0, "the image by its digest");
    const flags = run.slice(0, at).join(" ");
    for (const f of [
      "--pull never",
      "--network none",
      "--read-only",
      "--cap-drop ALL",
      "--security-opt no-new-privileges",
      "--tmpfs /tmp:rw,noexec,nosuid,nodev",
    ])
      assert.ok(flags.includes(f), f);
    assert.match(flags, /--user (?!0:)\d+:\d+/);
    assert.match(flags, /-v \S+:\/repo:ro/);
    assert.equal(run.filter((a) => a.startsWith("-v")).length, 1, "one mount");
    const after = run.slice(at + 1);
    assert.ok(after.includes("--redact"));
    assert.deepEqual(after.slice(after.indexOf("-c"), after.indexOf("-c") + 2), [
      "-c",
      `/repo/${BETTERLEAKS_CONFIG}`,
    ]);
    assert.ok(!after.some((a) => /validation|unsafe-auto-load-config/.test(a)));
  }

  // With the known list allowing both of a.txt's, the commit is clean too.
  assert.deepEqual(
    unexplained(scans[0].findings, knownFindings("generic-password a.txt 2 two\n")),
    [],
  );

  // No docker, no image, a scanner that exits on an error: a check that did not run, never a finding or a pass.
  assert.deepEqual(
    betterleaks(out, { docker: join(TMP, "no-such-docker") }).map((r) => r.status),
    ["not run"],
  );
  assert.deepEqual(
    betterleaks(out, { docker: fakeDocker({ image: "another" }) }).map((r) => r.status),
    ["not run"],
  );
  assert.deepEqual(
    betterleaks(out, { docker: fakeDocker({ scanExit: 1 }) }).map((r) => r.status),
    ["not run", "not run"],
  );
  assert.throws(() => knownFindings("generic-password a.txt\n"), /not «<rule> <file> <n> <why>»/);
});

test("T-22 · the repository carries its license: LICENSE is the AGPL's text and every tracked package.json names it by its SPDX id", () => {
  const root = join(import.meta.dirname, "..");
  const license = readFileSync(join(root, "LICENSE"), "utf8");
  assert.match(
    license.slice(0, 120),
    /^\s+GNU AFFERO GENERAL PUBLIC LICENSE\n\s+Version 3, 19 November 2007\n/,
  );
  const packages = execFileSync("git", ["ls-files", "*package.json"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  assert.ok(packages.length > 10, "the workspaces' package.json files");
  assert.deepEqual(
    packages.filter(
      (p) => JSON.parse(readFileSync(join(root, p), "utf8")).license !== "AGPL-3.0-or-later",
    ),
    [],
    'give these «"license": "AGPL-3.0-or-later"»',
  );
});
