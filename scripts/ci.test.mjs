/**
 * CI runs what a change needs, and main never trusts what it should not (docs/principios.md, T-07, T-13): each e2e
 * suite's filter in `ci.yml` covers every file the suite loads, reads or starts; no suite reads the documents; and
 * main's plan (`scripts/ci-plan.mjs`) reuses only what the merged pull request passed on the very same tree, from a
 * workflow main already runs, and runs everything at any doubt.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { DOCS, failedTests, gate, JOBS, passed, planPush, reusable, summary } from "./ci-plan.mjs";
import {
  readTimings,
  SUITES as SHARDED,
  secondsFromLog,
  shard,
  specFiles,
  split,
} from "./e2e-shards.mjs";
import { ROOT, trackedFiles, workspaces } from "./map.mjs";

// ---------------------------------------------------------------------------------------------------------------
// What each suite loads, reads and starts.

/** Each output of the `changes` job: the suite's folder and its Playwright config. */
const SUITES = {
  calendar: { dir: "e2e", config: "playwright.config.ts" },
  boni: { dir: "e2e-boni", config: "playwright.boni.config.ts" },
  desktop: { dir: "e2e-boni-desktop", config: "playwright.boni-desktop.config.ts" },
  calendar_desktop: {
    dir: "e2e-calendar-desktop",
    config: "playwright.calendar-desktop.config.ts",
  },
};

/** What the suites write (screenshots, Playwright's results): never read as code. */
const OUTPUTS = /^(e2e-boni\/screenshots|e2e\/screenshots|test-results)(\/|$)/;

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const IMPORTS =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|\b(?:import|require)\(\s*["']([^"']+)["']\s*\)/g;
const LITERAL = /["'`]((?:\.\.\/)*(?:apps|packages|e2e[\w-]*|docs)\/[^"'`$\s]*)["'`]/g;
const JOINED = /join\(\s*ROOT\s*,\s*((?:["'][^"']+["']\s*,?\s*)+)\)/g;
const FILTERED = /--filter\s+(@?[\w/-]+)/g;

const byName = new Map(workspaces().map((w) => [w.name, w.dir]));

/** The file an import names, or null for one outside the repo (a dependency, a Node module). */
function resolveImport(from, spec) {
  const bare = spec.replace(/\?.*$/, "");
  let base;
  if (bare.startsWith(".")) base = resolve(dirname(from), bare);
  else {
    const parts = bare.split("/");
    const name = bare.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const dir = byName.get(name);
    if (!dir) return null;
    const sub = parts.slice(bare.startsWith("@") ? 2 : 1).join("/");
    const pkg = JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8"));
    const target =
      pkg.exports?.[sub ? `./${sub}` : "."] ?? (sub ? `./${sub}` : (pkg.main ?? "./src/index.ts"));
    base = join(
      ROOT,
      dir,
      typeof target === "string" ? target : (target.import ?? target.default ?? ""),
    );
  }
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** The paths a file names as a literal (`"apps/server/src/cli.ts"`, `join(ROOT, "apps", "sandbox")`). */
function namedPaths(file, src) {
  const out = [];
  for (const m of src.matchAll(LITERAL)) {
    const p = m[1].startsWith(".") ? relative(ROOT, resolve(dirname(file), m[1])) : m[1];
    out.push(p);
  }
  for (const m of src.matchAll(JOINED))
    out.push([...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]).join("/"));
  for (const m of src.matchAll(FILTERED)) if (byName.has(m[1])) out.push(byName.get(m[1]));
  return out.filter((p) => !OUTPUTS.test(p));
}

/**
 * Everything a suite depends on: its own files and config, what they import (through every workspace package), the
 * paths they name, and, for each app they name (one they build, start or open), every code file of that app and
 * what it imports.
 */
function dependencies({ dir, config }) {
  const files = new Set();
  const named = new Set();
  const apps = new Set();
  const todo = [...trackedFiles(dir).filter((f) => CODE.test(f)), config].map((f) => join(ROOT, f));
  while (todo.length > 0) {
    const file = todo.pop();
    if (files.has(file)) continue;
    files.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(IMPORTS)) {
      const r = resolveImport(file, m[1] ?? m[2]);
      if (r && !files.has(r)) todo.push(r);
    }
    const mine = relative(ROOT, file);
    // A suite's own files name the apps it builds or starts; an app's own files only import.
    if (!mine.startsWith(dir) && mine !== config) continue;
    for (const p of namedPaths(file, src)) {
      named.add(p);
      const app = p.match(/^apps\/[^/]+/)?.[0];
      if (app && !apps.has(app)) {
        apps.add(app);
        for (const f of trackedFiles(app))
          if (CODE.test(f) && !/\.test\.|\.test-util\./.test(f)) todo.push(join(ROOT, f));
      }
    }
  }
  return { files: [...files].map((f) => relative(ROOT, f)), named: [...named], apps: [...apps] };
}

const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");

/** A suite's filter in the `changes` job: the regex `has` is called with. */
function filterOf(key) {
  const re = ci.match(new RegExp(`echo "${key}=\\$\\(has '([^']+)'\\)"`))?.[1];
  assert.ok(re, `ci.yml's changes job has no ${key} filter`);
  return new RegExp(re);
}

const deps = Object.fromEntries(Object.entries(SUITES).map(([k, s]) => [k, dependencies(s)]));

test("every e2e suite runs on a change to the code it starts", () => {
  // T-07: a pull request skips a suite only when it changes nothing the suite loads, reads or starts (2026-11-12:
  // #387 changed the inbox's accept, skipped e2e-calendar, whose specs start Boni's server, and left main red).
  for (const [key, { files, named, apps }] of Object.entries(deps)) {
    const filter = filterOf(key);
    assert.ok(files.length > 10, `${key}: found only ${files.length} files; update this test`);
    const missed = [...files, ...named.map((p) => (/\.\w+$/.test(p) ? p : `${p}/`))].filter(
      (f) => !filter.test(f),
    );
    assert.deepEqual(
      [...new Set(missed)].sort(),
      [],
      `${JOBS[key]} loads or reads these, but its filter in ci.yml skips a change to them (T-07)`,
    );
    assert.ok(
      apps.length > 0,
      `${key}: no app found that the suite builds or starts; update this test`,
    );
  }
  // The cases that taught it, named, so a change to the scan cannot lose them unseen.
  assert.ok(deps.calendar.apps.includes("apps/server"), "e2e/server*.spec.ts start Boni's server");
  assert.ok(
    deps.desktop.named.some((p) => p.startsWith("e2e-boni/__screens__")),
    "the desktop suite reads captures",
  );
  assert.ok(deps.desktop.apps.includes("apps/sandbox"), "the desktop suite starts the sandbox");
  for (const path of ["apps/server/src/agent.ts", "packages/store/src/store.ts"])
    for (const key of Object.keys(SUITES))
      assert.ok(filterOf(key).test(path), `${key} skips a change to ${path}`);
});

test("T-13 · no e2e suite and no code it loads reads the documents", () => {
  // Why main may skip the browser suites after a merge of documents only (`DOCS` of scripts/ci-plan.mjs).
  for (const [key, { files, named }] of Object.entries(deps)) {
    const docs = [...files, ...named].filter((f) => DOCS.test(f) || /\.md$/.test(f));
    assert.deepEqual(
      docs,
      [],
      `${JOBS[key]} reads documents: a merge of documents only must run it (T-13)`,
    );
  }
  for (const f of [
    "docs/principios.md",
    "README.md",
    "CHANGELOG.md",
    "AGENTS.md",
    "changelog/198-changelog-fragments.md",
  ])
    assert.ok(DOCS.test(f), f);
  for (const f of [
    "docs.ts",
    "apps/x/README.md",
    "e2e/a.spec.ts",
    "package.json",
    ".github/workflows/ci.yml",
  ])
    assert.ok(!DOCS.test(f), f);
});

// ---------------------------------------------------------------------------------------------------------------
// Main's plan (T-13), against a fake GitHub.

const REPO = "dueno/boni";
const SHA = "m".repeat(40);
const HEAD = "h".repeat(40);
const TREE = "t".repeat(40);

/** A GitHub where pull request #7, from this repository, merged as SHA; its run 70 tested TREE. */
function github({ pulls, runs, jobs, tested = { tree: TREE }, fail } = {}) {
  const calls = [];
  const listed = () =>
    (
      runs ?? [
        {
          id: 70,
          run_number: 70,
          path: ".github/workflows/ci.yml",
          event: "pull_request",
          head_sha: HEAD,
          head_repository: { full_name: REPO },
          html_url: "https://example.com/run/70",
        },
      ]
    ).map((r) => ({ status: "completed", ...r }));
  const api = async (path) => {
    calls.push(path);
    if (fail && path.includes(fail)) throw new Error("502");
    if (path === `repos/${REPO}/commits/${SHA}/pulls`)
      return (
        pulls ?? [
          {
            number: 7,
            merged_at: "2026-12-03T10:00:00Z",
            merge_commit_sha: SHA,
            base: { ref: "main" },
            head: { sha: HEAD, repo: { full_name: REPO } },
          },
        ]
      );
    if (path.startsWith(`repos/${REPO}/actions/workflows/ci.yml/runs?`)) {
      // Like GitHub, a `status=` filter answers from its own index (`indexed`), which may lag the run's `status`.
      const status = new URLSearchParams(path.split("?")[1]).get("status");
      const all = listed().map(({ indexed, ...r }) => ({ ...r, indexed: indexed ?? r.status }));
      return {
        workflow_runs: all
          .filter((r) => !status || r.indexed === status)
          .map(({ indexed, ...r }) => r),
      };
    }
    const one = path.match(/^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)$/);
    if (one) {
      const r = listed().find((x) => x.id === Number(one[1]));
      if (!r) throw new Error("404");
      const { indexed, ...run } = r;
      return run;
    }
    if (path === `repos/${REPO}/actions/runs/70/jobs?filter=latest&per_page=100`)
      return {
        jobs: jobs ?? [
          { name: "changes", conclusion: "success" },
          { name: "check", conclusion: "success" },
          { name: "e2e-calendar", conclusion: "success" },
          { name: "e2e-boni", conclusion: "success" },
          { name: "e2e-boni-desktop", conclusion: "success" },
          { name: "e2e-calendar-desktop", conclusion: "success" },
          { name: "e2e", conclusion: "success" },
        ],
      };
    throw new Error(`unexpected ${path}`);
  };
  const download = async (id) => {
    calls.push(`download ${id}`);
    if (tested instanceof Error) throw tested;
    return typeof tested === "string" ? tested : JSON.stringify(tested);
  };
  return { api, download, calls };
}

const plan = (files, gh = github()) => planPush({ files, repo: REPO, sha: SHA, tree: TREE, ...gh });
const runs = (p) => Object.keys(JOBS).filter((k) => p.run[k]);
const ALL = Object.keys(JOBS);
const SERVER = ["apps/server/src/agent.ts"];

test("T-13 · main runs nothing again that its pull request passed on this same tree", async () => {
  const p = await plan(SERVER);
  assert.deepEqual(runs(p), []);
  assert.deepEqual(p.reused, ALL);
  assert.match(summary(p), /Passed on this same tree in the run of #7/);
});

test("T-13 · the 2026-11-12 case: a suite the pull request skipped runs on main", async () => {
  // #387's pull request skipped e2e-calendar (its filter missed the server): main must run it, whatever the filter.
  const gh = github({
    jobs: [
      { name: "changes", conclusion: "success" },
      { name: "check", conclusion: "success" },
      { name: "e2e-calendar", conclusion: "skipped" },
      { name: "e2e-boni", conclusion: "success" },
      { name: "e2e-boni-desktop", conclusion: "skipped" },
      { name: "e2e-calendar-desktop", conclusion: "skipped" },
      { name: "e2e", conclusion: "success" },
    ],
  });
  const p = await plan(SERVER, gh);
  assert.deepEqual(runs(p), ["calendar", "desktop", "calendar_desktop"]);
  assert.deepEqual(p.reused, ["check", "boni"]);
});

test("T-13 · a job that failed, was cancelled, or has a shard that did not pass is run again", async () => {
  const gh = github({
    jobs: [
      { name: "check", conclusion: "failure" },
      { name: "e2e-calendar (1)", conclusion: "success" },
      { name: "e2e-calendar (2)", conclusion: "cancelled" },
      { name: "e2e-boni (1/4)", conclusion: "success" },
      { name: "e2e-boni (2/4)", conclusion: "success" },
      { name: "e2e-boni (3/4)", conclusion: "success" },
      { name: "e2e-boni (4/4)", conclusion: "success" },
      { name: "e2e-boni-desktop (1/2)", conclusion: "success" },
      { name: "e2e-boni-desktop (2/2)", conclusion: null },
      { name: "e2e-calendar-desktop (1)", conclusion: "success" },
      { name: "e2e-calendar-desktop (2)", conclusion: "success" },
    ],
  });
  const p = await plan(SERVER, gh);
  assert.deepEqual(runs(p), ["check", "calendar", "desktop"]);
  assert.deepEqual(p.reused, ["boni", "calendar_desktop"]);
});

test("T-13 · when main moved after the run, the tree differs and everything runs", async () => {
  const p = await plan(SERVER, github({ tested: { tree: "o".repeat(40) } }));
  assert.deepEqual(runs(p), ALL);
  assert.match(p.why, /another tree/);
});

test("T-13 · any doubt runs everything", async () => {
  const pr = (over) => ({
    number: 7,
    merged_at: "2026-12-03T10:00:00Z",
    merge_commit_sha: SHA,
    base: { ref: "main" },
    head: { sha: HEAD, repo: { full_name: REPO } },
    ...over,
  });
  const run = (over) => ({
    id: 70,
    run_number: 70,
    path: ".github/workflows/ci.yml",
    event: "pull_request",
    head_sha: HEAD,
    head_repository: { full_name: REPO },
    ...over,
  });
  const cases = {
    "no pull request (a push to main)": github({ pulls: [] }),
    "two pull requests": github({ pulls: [pr(), pr({ number: 8 })] }),
    "a pull request not merged as this commit": github({
      pulls: [pr({ merge_commit_sha: "x".repeat(40) })],
    }),
    "not merged": github({ pulls: [pr({ merged_at: null })] }),
    "into another branch": github({ pulls: [pr({ base: { ref: "otra" } })] }),
    "from a fork": github({
      pulls: [pr({ head: { sha: HEAD, repo: { full_name: "otro/boni" } } })],
    }),
    "no finished run": github({ runs: [] }),
    "a run of another workflow file": github({
      runs: [run({ path: ".github/workflows/otro.yml" })],
    }),
    "a run of another event": github({ runs: [run({ event: "pull_request_target" })] }),
    "a run on another commit": github({ runs: [run({ head_sha: "x".repeat(40) })] }),
    "a run from a fork": github({ runs: [run({ head_repository: { full_name: "otro/boni" } })] }),
    "no ci-tested": github({ tested: new Error("no artifact") }),
    "an unreadable ci-tested": github({ tested: "{nope" }),
    "a ci-tested without a tree": github({ tested: { merge: SHA } }),
    "GitHub fails": github({ fail: "/jobs" }),
    "GitHub fails at once": github({ fail: "/pulls" }),
  };
  for (const [what, gh] of Object.entries(cases)) {
    const p = await plan(SERVER, gh);
    assert.deepEqual(runs(p), ALL, what);
    assert.deepEqual(p.reused, [], what);
    assert.ok(p.why, what);
  }
});

test("T-13 · the newest run on the pull request's last commit is the one read", async () => {
  const base = { path: ".github/workflows/ci.yml", event: "pull_request", head_sha: HEAD };
  const gh = github({
    runs: [
      { ...base, id: 69, run_number: 69, head_repository: { full_name: REPO } },
      { ...base, id: 70, run_number: 70, head_repository: { full_name: REPO } },
    ],
  });
  const p = await reusable({ repo: REPO, sha: SHA, tree: TREE, ...gh });
  assert.equal(p.from, 70);
  assert.ok(gh.calls.includes("download 70"));
});

test("T-13 · the 2026-12-03 case: a run GitHub's status filter still lists as in progress is reused", async () => {
  // #578's run 1332 had completed at 18:09:29Z; at 18:09:44Z, and still twenty minutes later, the listing filtered by
  // `status=completed` left it out (filtered by `status=in_progress`, it came back with `status: "completed"`), so
  // main read «no finished run» and ran everything. The run's own record is what counts.
  const run = {
    id: 70,
    run_number: 1332,
    path: ".github/workflows/ci.yml",
    event: "pull_request",
    head_sha: HEAD,
    head_repository: { full_name: REPO },
    status: "completed",
    conclusion: "success",
    indexed: "in_progress",
  };
  const gh = github({ runs: [run] });
  const p = await plan(SERVER, gh);
  assert.deepEqual(p.reused, ALL);
  assert.deepEqual(runs(p), []);
  assert.ok(gh.calls.includes(`repos/${REPO}/actions/runs/70`));
});

test("T-13 · the newest run still running reuses nothing, not even an older run that passed", async () => {
  const base = {
    path: ".github/workflows/ci.yml",
    event: "pull_request",
    head_sha: HEAD,
    head_repository: { full_name: REPO },
  };
  const cases = {
    "a newer run on the same commit": [
      { ...base, id: 70, run_number: 70 },
      { ...base, id: 71, run_number: 71, status: "in_progress", indexed: "in_progress" },
    ],
    "a run the status filter lists as completed while its record does not": [
      { ...base, id: 70, run_number: 70, status: "queued", indexed: "completed" },
    ],
  };
  for (const [what, list] of Object.entries(cases)) {
    const gh = github({ runs: list });
    const p = await plan(SERVER, gh);
    assert.deepEqual(runs(p), ALL, what);
    assert.match(p.why, /is not finished/, what);
    assert.ok(!gh.calls.some((c) => c.startsWith("download")), what);
  }
});

test("T-13 · a merge that changes CI itself reuses nothing, without asking GitHub", async () => {
  // The run would have been written by the pull request's own workflow, which main has not run yet.
  for (const f of [
    ".github/workflows/ci.yml",
    ".github/workflows/screens.yml",
    "scripts/ci-plan.mjs",
    "scripts/e2e-shards.mjs",
  ]) {
    const gh = github();
    const p = await plan([...SERVER, f], gh);
    assert.deepEqual(runs(p), ALL, f);
    assert.deepEqual(gh.calls, [], f);
  }
});

test("T-13 · a merge of documents only runs `check` and no browser suite", async () => {
  const p = await plan(["docs/principios.md", "CHANGELOG.md"], github({ pulls: [] }));
  assert.deepEqual(runs(p), ["check"]);
  assert.match(summary(p), /Only documents changed/);
  // With its pull request's run on this tree, not even `check`.
  assert.deepEqual(runs(await plan(["docs/principios.md"])), []);
  // A document and anything else is not a merge of documents only.
  assert.deepEqual(runs(await plan(["docs/a.md", "apps/x/README.md"], github({ pulls: [] }))), ALL);
  assert.deepEqual(runs(await plan([], github({ pulls: [] }))), ALL);
});

test("T-13 · the pull request's run records the tree it tested, and main's run reads it", () => {
  // The recording (ci.yml's `changes` job, on a pull request) and the reading (ci-plan.mjs) agree on the artifact.
  assert.match(ci, /printf '\{"tree":"%s"[^\n]*git rev-parse 'HEAD\^\{tree\}'/);
  assert.match(ci, /name: ci-tested\n\s+path: \$\{\{ runner\.temp \}\}\/ci-tested\.json/);
  assert.match(readFileSync(join(ROOT, "scripts/ci-plan.mjs"), "utf8"), /"-n", "ci-tested"/);
  // Every job of the plan is a job of ci.yml, gated by its output; the required checks keep their names.
  for (const [key, job] of Object.entries(JOBS)) {
    assert.match(ci, new RegExp(`\\n  ${job}:\\n`), job);
    assert.match(ci, new RegExp(`needs\\.changes\\.outputs\\.${key} `), key);
  }
  assert.match(ci, /\n {2}e2e:\n {4}needs: \[changes,/);
  // `check` is required: on a pull request it always runs (a skipped required check counts as passed).
  assert.match(
    ci,
    /\n {2}check:\n {4}needs: changes\n {4}if: \$\{\{ !cancelled\(\) && \(github\.event_name != 'push' \|\|/,
  );
});

test("T-13 · both required checks report on every pull request, whatever it changes", () => {
  // main's protection applies to everyone: a required check that never reports leaves a pull request unmergeable.
  // A workflow skipped by a path filter leaves its checks pending, so `ci` runs on every pull request, unfiltered.
  const on = ci.slice(ci.indexOf("\non:"), ci.indexOf("\nconcurrency:"));
  // The trigger has no settings of its own: the next line starts another trigger or a comment.
  assert.match(
    on,
    /\n {2}pull_request:\n {2}(#|[a-z_]+:)/,
    "ci.yml's pull_request trigger is filtered",
  );
  // `e2e` runs whatever its needs did (failed, skipped or cancelled); it fails unless each passed or was skipped.
  assert.match(
    ci,
    /\n {2}e2e:\n {4}needs: \[changes, e2e-calendar, e2e-boni, e2e-boni-desktop, e2e-calendar-desktop\]\n {4}if: always\(\)\n/,
  );
  // `check` runs on a pull request even when `changes` failed (a version not bumped, I-05): only `!cancelled()`
  // and the event gate it, never an output of `changes`.
  const check = ci.slice(ci.indexOf("\n  check:"), ci.indexOf("\n  changes:"));
  assert.match(check, /if: \$\{\{ !cancelled\(\) && \(github\.event_name != 'push' \|\| /);
  // No other job is named like a required check.
  assert.equal(ci.match(/\n {2}(check|e2e):\n/g)?.length, 2);
});

test("task 147 · each desktop suite gets Electron's binary from the cache, keyed by version, before its tests", () => {
  // Electron has no postinstall: without this step the first test downloads it, and a network cut fails the suite.
  for (const [job, app] of [
    ["e2e-boni-desktop", "boni-desktop"],
    ["e2e-calendar-desktop", "calendar-desktop"],
  ]) {
    const start = ci.indexOf(`\n  ${job}:\n`);
    const body = ci.slice(start, ci.indexOf("\n\n", start));
    const step = body.indexOf(
      `uses: ./.github/actions/electron\n        with:\n          app: ${app}\n`,
    );
    assert.ok(
      step > 0 && step < body.indexOf(`make ${job}`),
      `${job} installs Electron before its tests`,
    );
  }
  // main fills it (its runs skip the suites a pull request passed), under the same key: the version is pinned exactly.
  const fill = ci.slice(
    ci.indexOf("\n  electron-cache:\n"),
    ci.indexOf("\n\n", ci.indexOf("\n  electron-cache:\n")),
  );
  assert.match(fill, /if: github\.event_name == 'push'/);
  assert.match(fill, /uses: \.\/\.github\/actions\/electron/);
  for (const app of ["boni-desktop", "calendar-desktop"]) {
    const pkg = JSON.parse(readFileSync(join(ROOT, "apps", app, "package.json"), "utf8"));
    assert.match(pkg.devDependencies.electron, /^\d+\.\d+\.\d+$/, `${app} pins Electron exactly`);
  }
  const action = readFileSync(join(ROOT, ".github/actions/electron/action.yml"), "utf8");
  assert.match(
    action,
    /key: electron-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-\$\{\{ steps\.version\.outputs\.electron \}\}/,
  );
  assert.match(action, /require\('electron\/package\.json'\)\.version/);
  assert.match(
    action,
    /for i in 1 2 3; do\n\s+timeout \d+ node node_modules\/electron\/install\.js && exit 0/,
  );
});

test("M-18 · every job of every workflow has a time limit", () => {
  // A hung job would otherwise run until GitHub's default of six hours.
  const dir = join(ROOT, ".github/workflows");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".yml"))) {
    const text = readFileSync(join(dir, file), "utf8");
    const jobs = text
      .slice(text.indexOf("\njobs:\n"))
      .split(/\n(?= {2}[a-z][a-z0-9-]*:\n)/)
      .slice(1);
    assert.ok(jobs.length > 0, file);
    for (const job of jobs) {
      const name = job.slice(0, job.indexOf(":"));
      assert.match(job, /\n {4}timeout-minutes: \d+/, `${file}: ${name} has no timeout-minutes`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// T-24: the workflows run code that cannot move under them, with a token that can do no more than each job needs.

/** Every workflow and composite action of the repository: its path and text. */
function workflowFiles() {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(ROOT, path)).isDirectory()) walk(path);
      else if (/\.ya?ml$/.test(name)) files.push(path);
    }
  };
  walk(".github/workflows");
  if (existsSync(join(ROOT, ".github/actions"))) walk(".github/actions");
  return files.map((path) => ({ path, text: readFileSync(join(ROOT, path), "utf8") }));
}

/** A workflow's jobs: each one's id and text, as the M-18 test reads them. */
const jobsIn = (text) =>
  text
    .slice(text.indexOf("\njobs:\n"))
    .split(/\n(?= {2}[a-z][a-z0-9-]*:\n)/)
    .slice(1)
    .map((body) => ({ id: body.slice(0, body.indexOf(":")).trim(), body }));

/** The scopes a `permissions:` block at an indent grants, as `scope: level` lines; null when there is none. */
function permissionsAt(text, indent) {
  const m = new RegExp(
    `\\n${" ".repeat(indent)}permissions:( \\{\\})?\\n((?:${" ".repeat(indent + 2)}[a-z-]+: [a-z]+\\n)*)`,
  ).exec(`\n${text}`);
  if (!m) return null;
  return m[2]
    .split("\n")
    .filter(Boolean)
    .map((l) => l.trim());
}

test("T-24 · every action a workflow uses is pinned to a full commit SHA, with its version beside it", () => {
  // A tag can be moved to other code without the repository changing (2025-03: a compromised action's tags were
  // all moved to a commit that printed the runner's secrets); a commit's SHA cannot.
  let seen = 0;
  for (const { path, text } of workflowFiles()) {
    for (const [line] of text.matchAll(/^\s*(?:- )?uses: .*$/gm)) {
      seen++;
      const ref = line.replace(/^\s*(?:- )?uses: /, "");
      if (ref.startsWith("./")) continue; // this repository's own, at the same commit
      assert.match(
        ref,
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/,
        `${path}: «${ref}» is not pinned to a 40-character SHA followed by «# vX.Y.Z»`,
      );
    }
  }
  assert.ok(seen > 20, "the workflows' actions were read");
  // The same action is pinned to one commit everywhere, so a version comment can only mean one thing.
  const byAction = new Map();
  for (const { text } of workflowFiles())
    for (const [, owner, sha, version] of text.matchAll(
      /uses: ([^/@\s]+\/[^/@\s]+)[^@\s]*@([0-9a-f]{40}) # (v\S+)/g,
    )) {
      const earlier = byAction.get(owner);
      if (earlier)
        assert.deepEqual(earlier, { sha, version }, `${owner} is pinned twice differently`);
      byAction.set(owner, { sha, version });
    }
  // A docker:// image would be pulled by its tag: none is used.
  for (const { path, text } of workflowFiles()) assert.ok(!text.includes("docker://"), path);
});

test("T-24 · every workflow's token reads at most by default, and only the jobs that publish may write", () => {
  // A job-level block sets every scope it leaves out to none; a workflow-level one is every job's default.
  const writes = [];
  for (const { path, text } of workflowFiles().filter((f) =>
    f.path.startsWith(".github/workflows/"),
  )) {
    const top = permissionsAt(text, 0);
    assert.ok(top, `${path} has no top-level permissions`);
    for (const scope of top) assert.match(scope, /: read$/, `${path}: top-level «${scope}»`);
    assert.ok(top.length === 0 || top.includes("contents: read"), path);
    assert.ok(!/\bpull_request_target\b/.test(text), `${path} runs on pull_request_target`);
    assert.ok(!/^permissions: (read|write)-all/m.test(text), path);
    for (const { id, body } of jobsIn(text)) {
      assert.ok(!/\n {4}permissions: (read|write)-all/.test(body), `${path}: ${id}`);
      for (const scope of permissionsAt(body, 4) ?? [])
        if (scope.endsWith(": write")) writes.push(`${path} ${id} ${scope}`);
    }
  }
  // What reads GitHub's API holds what it reads, and no more (scripts/ci-plan.mjs): main's plan reads the merged pull
  // request, its run's jobs and its `ci-tested` artifact; `e2e` this run's jobs and their annotations.
  const jobs = Object.fromEntries(jobsIn(ci).map((j) => [j.id, permissionsAt(j.body, 4)]));
  assert.deepEqual(jobs.changes, ["contents: read", "actions: read", "pull-requests: read"]);
  assert.deepEqual(jobs.e2e, ["contents: read", "actions: read", "checks: read"]);
  for (const [id, scopes] of Object.entries(jobs))
    if (!["changes", "e2e"].includes(id))
      assert.equal(scopes, null, `ci.yml: ${id} needs no scope of its own`);
  assert.deepEqual(writes.sort(), [
    ".github/workflows/android.yml release contents: write",
    ".github/workflows/boni-android.yml release contents: write",
  ]);
});

test("T-24 · the jobs that publish hold no secret and run no build; no checkout keeps its token; no script is written from the event", () => {
  for (const { path, text } of workflowFiles().filter((f) =>
    f.path.startsWith(".github/workflows/"),
  )) {
    for (const { id, body } of jobsIn(text)) {
      if ((permissionsAt(body, 4) ?? []).some((s) => s.endsWith(": write"))) {
        assert.ok(!body.includes("secrets."), `${path}: ${id} writes and reads a secret`);
        assert.ok(
          !/\n {6}- (run|name):|actions\/checkout@/.test(body),
          `${path}: ${id} writes and runs code`,
        );
      }
    }
    // The token stays out of .git/config, where every later step (a dependency's install script) could read it.
    const checkouts = text
      .split(/(?=\n\s*- uses: )/)
      .filter((s) => /- uses: actions\/checkout@/.test(s));
    for (const step of checkouts)
      assert.match(
        step,
        /\n\s+persist-credentials: false(\n|$)/,
        `${path}: a checkout keeps its token`,
      );
    // A value of the event is passed as a variable, never written into a script (a branch name is anyone's text).
    assert.ok(
      !/\$\{\{\s*(github\.(event\.|head_ref|base_ref)|inputs\.)/.test(
        text
          .split("\n")
          .filter((l) => !/^\s*(if|[A-Za-z_]+|- if):/.test(l) || /^\s*run:/.test(l))
          .join("\n"),
      ),
      `${path} writes an event's value into a script`,
    );
  }
});

// ---------------------------------------------------------------------------------------------------------------
// The sharded suites (T-21): a job in parts is green only when every part is, and every spec file is in one part.

const four = (conclusions) =>
  conclusions.map((c, i) => ({ name: `e2e-boni (${i + 1}/${conclusions.length})`, conclusion: c }));

test("T-21 · a sharded job passed only when every shard from 1 to n passed, each once", () => {
  assert.equal(passed(four(["success", "success", "success", "success"]), "e2e-boni"), true);
  for (const bad of ["failure", "cancelled", "skipped", null, "timed_out"])
    assert.equal(
      passed(four(["success", bad, "success", "success"]), "e2e-boni"),
      false,
      String(bad),
    );
  // A shard missing from the list, one twice, or parts of two different splits.
  const all = four(["success", "success", "success", "success"]);
  assert.equal(passed(all.slice(1), "e2e-boni"), false);
  assert.equal(passed([...all, all[0]], "e2e-boni"), false);
  assert.equal(
    passed([...all.slice(0, 3), { name: "e2e-boni (4/5)", conclusion: "success" }], "e2e-boni"),
    false,
  );
  assert.equal(
    passed([...all, { name: "e2e-boni (extra)", conclusion: "success" }], "e2e-boni"),
    false,
  );
  // Another job whose name starts the same is not one of its shards; no job at all is not a pass.
  assert.equal(
    passed([...all, { name: "e2e-boni-desktop (1/2)", conclusion: "failure" }], "e2e-boni"),
    true,
  );
  assert.equal(passed([], "e2e-boni"), false);
  // An unsharded job, or legs without a count, as before.
  assert.equal(passed([{ name: "e2e-calendar", conclusion: "success" }], "e2e-calendar"), true);
});

/** `needs` of the job `e2e` as GitHub gives it: the plan asked for `asked`, and each suite's overall result. */
function needsOf(asked, results = {}) {
  const outputs = Object.fromEntries(
    Object.keys(JOBS).map((k) => [k, String(k === "check" || asked.includes(k))]),
  );
  const needs = { changes: { result: "success", outputs } };
  for (const [k, name] of Object.entries(JOBS))
    if (k !== "check")
      needs[name] = { result: results[k] ?? (asked.includes(k) ? "success" : "skipped") };
  return needs;
}

test("T-21 · `e2e` is green only when every suite asked for passed in every shard", () => {
  const green = [
    ...four(["success", "success", "success", "success"]),
    { name: "e2e-boni-desktop (1/2)", conclusion: "success", status: "completed" },
    { name: "e2e-boni-desktop (2/2)", conclusion: "success", status: "completed" },
  ];
  const asked = ["boni", "desktop"];
  assert.equal(gate({ needs: needsOf(asked), jobs: green }).ok, true);
  // A red shard under a result that says success: red, and the shard is named.
  const red = green.map((j) => (j.name === "e2e-boni (3/4)" ? { ...j, conclusion: "failure" } : j));
  const v = gate({ needs: needsOf(asked), jobs: red });
  assert.equal(v.ok, false);
  assert.deepEqual(
    v.failed.map((j) => j.name),
    ["e2e-boni (3/4)"],
  );
  assert.match(
    v.lines.join("\n"),
    /RED {2}e2e-boni: asked for, success \(.*e2e-boni \(3\/4\): failure/,
  );
  // A red suite does not change how the suites after it are read: the desktop's, asked for and skipped, is named too.
  const after = gate({ needs: needsOf(asked, { boni: "failure", desktop: "skipped" }), jobs: red });
  assert.match(after.lines.join("\n"), /RED {2}e2e-boni-desktop: asked for, skipped/);
  // A shard missing from this run's jobs.
  assert.equal(gate({ needs: needsOf(asked), jobs: green.slice(1) }).ok, false);
  // A suite asked for that was skipped or cancelled is never taken as passed.
  for (const r of ["skipped", "cancelled", "failure"])
    assert.equal(gate({ needs: needsOf(asked, { boni: r }), jobs: green }).ok, false, r);
  // A suite not asked for (a pull request that does not touch it, or main reusing it): skipped is fine.
  assert.equal(gate({ needs: needsOf([]), jobs: [] }).ok, true);
  assert.equal(gate({ needs: needsOf([], { calendar: "failure" }), jobs: [] }).ok, false);
  // `changes` not green: red, whatever the rest.
  const broken = needsOf(asked);
  broken.changes.result = "failure";
  assert.equal(gate({ needs: broken, jobs: green }).ok, false);
  // The jobs could not be read: the verdict stands on the results alone, and says so.
  const alone = gate({ needs: needsOf(asked), jobs: null });
  assert.equal(alone.ok, true);
  assert.match(alone.lines.join("\n"), /could not be read/);
  assert.equal(gate({ needs: needsOf(asked, { desktop: "failure" }), jobs: null }).ok, false);
});

test("T-21 · `e2e` names each failed test of a red shard by spec, line and title", () => {
  // As GitHub gave them for this pull request's probe (task 200): the runner's own error, then Playwright's.
  const notes = [
    { annotation_level: "notice", path: ".github", start_line: 1, message: "2 flaky" },
    {
      annotation_level: "failure",
      path: ".github",
      start_line: 208,
      title: "",
      message: "Process completed with exit code 1.",
    },
    {
      annotation_level: "failure",
      path: "e2e-boni/page-buttons.spec.ts",
      start_line: 218,
      title: "e2e-boni/page-buttons.spec.ts:217:1 › a button runs its automation",
      message:
        "  1) e2e-boni/page-buttons.spec.ts:217:1 › a button runs its automation ──────\n\n Error",
    },
  ];
  assert.deepEqual(failedTests(notes), [
    "  e2e-boni/page-buttons.spec.ts:217:1 › a button runs its automation (failed at e2e-boni/page-buttons.spec.ts:218)",
  ]);
  assert.deepEqual(failedTests(notes.slice(0, 2)), [
    "  (no failed test named: read the job's log)",
  ]);
  assert.deepEqual(failedTests(undefined), ["  (no failed test named: read the job's log)"]);
});

test("T-21 · every spec file of a sharded suite runs in exactly one part, and names only itself", () => {
  const timings = readTimings();
  for (const suite of Object.keys(SHARDED)) {
    const files = specFiles(suite);
    assert.ok(files.length > 0, suite);
    for (let n = 1; n <= 8; n++) {
      const parts = Array.from({ length: n }, (_, i) => shard(suite, i + 1, n, { timings }).files);
      assert.deepEqual(parts.flat().sort(), files, `${suite} in ${n}`);
    }
    // Playwright reads each file given as a case-insensitive regular expression over the file's path: each one must
    // match its own file and no other of the suite.
    for (const f of files) {
      const re = new RegExp(f, "i");
      assert.deepEqual(
        files.filter((g) => re.test(join(ROOT, g))),
        [f],
        f,
      );
    }
  }
});

test("T-21 · a stale table costs balance, never a test", () => {
  const files = ["a.spec.ts", "b.spec.ts", "c.spec.ts", "new.spec.ts"];
  const parts = split(
    files,
    { "a.spec.ts": 100, "b.spec.ts": 60, "c.spec.ts": 40, "gone.spec.ts": 500 },
    2,
  );
  assert.deepEqual(parts.flatMap((p) => p.files).sort(), files);
  // The unknown file weighs the median of the known (60); the gone one, nothing.
  assert.deepEqual(
    parts.map((p) => p.seconds),
    [140, 120],
  );
  // The same files and table give the same parts, whatever order the files come in.
  assert.deepEqual(
    split([...files].reverse(), { "a.spec.ts": 100 }, 3),
    split(files, { "a.spec.ts": 100 }, 3),
  );
  // More parts than files leaves some empty (ci.yml stops on an empty part rather than run the whole suite).
  assert.equal(split(["a.spec.ts"], {}, 3).filter((p) => p.files.length === 0).length, 2);
  assert.throws(() => split(files, {}, 0));
});

test("T-21 · the parts are about even with the table of CI's minutes", () => {
  const timings = readTimings();
  for (const [suite, dir] of Object.entries(SHARDED)) {
    const files = specFiles(suite);
    // A new spec file needs no line in the table (it weighs the median until `timings` rewrites it from a CI log).
    const weights = split(files, timings[dir] ?? {}, files.length).map((p) => p.seconds);
    const total = weights.reduce((a, b) => a + b, 0);
    const longest = Math.max(...weights);
    for (let n = 2; n <= 6; n++) {
      const most = Math.max(...split(files, timings[dir] ?? {}, n).map((p) => p.seconds));
      assert.ok(
        most <= Math.max(longest, (total / n) * 1.15),
        `${dir} in ${n}: ${most} of ${total}`,
      );
    }
  }
});

test("T-21 · a file's seconds come from the times GitHub puts on a CI log's lines", () => {
  const log = [
    "2026-12-04T09:38:28.0000000Z Running 3 tests using 1 worker",
    "2026-12-04T09:38:41.0000000Z   ✓    1 e2e-boni/agent.spec.ts:102:1 › a (12.1s)",
    "2026-12-04T09:38:43.5000000Z   -    2 e2e-boni/agent.spec.ts:200:1 › b",
    "2026-12-04T09:38:50.0000000Z   ✘    3 e2e-boni/app.spec.ts:10:1 › c (6.0s)",
    "2026-12-04T09:38:51.0000000Z   1 failed",
  ].join("\n");
  assert.deepEqual(secondsFromLog(log), {
    "e2e-boni/agent.spec.ts": 15.5,
    "e2e-boni/app.spec.ts": 6.5,
  });
});

test("T-21 · ci.yml runs each sharded suite in parts named i/n, every part to its end, and `e2e` checks them", () => {
  for (const [suite, dir] of Object.entries(SHARDED)) {
    const job = dir; // The suite's job is named as its folder: e2e-boni, e2e-boni-desktop.
    const start = ci.indexOf(`\n  ${job}:\n`);
    assert.ok(start > 0, job);
    const body = ci.slice(start, ci.indexOf("\n\n", start));
    assert.match(
      body,
      new RegExp(
        `\n {4}name: ${job} \\(\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ strategy\\.job-total \\}\\}\\)\n`,
      ),
    );
    assert.match(body, /\n {6}fail-fast: false\n/);
    assert.match(body, /\n {8}shard: \[1(, \d+)+\]\n/);
    assert.match(
      body,
      new RegExp(
        `files=\\$\\(node scripts/e2e-shards\\.mjs ${suite} "\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ strategy\\.job-total \\}\\}"\\)\n\\s+test -n "\\$files"\n`,
      ),
    );
    // Each part's screenshots under a name of its own.
    assert.match(
      body,
      new RegExp(`name: screenshots-${job.slice(4)}-\\$\\{\\{ matrix\\.shard \\}\\}`),
    );
  }
  const e2e = ci.slice(ci.indexOf("\n  e2e:\n"), ci.indexOf("\n\n", ci.indexOf("\n  e2e:\n")));
  assert.match(e2e, /run: node scripts\/ci-plan\.mjs gate\n/);
  assert.match(e2e, /NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  // Its own token reads this run's jobs and their annotations (T-24: the workflow's default reads the code only).
  assert.deepEqual(permissionsAt(e2e, 4), ["contents: read", "actions: read", "checks: read"]);
  // In CI every suite also reports its failures as annotations, which `e2e` reads.
  for (const config of [
    "playwright.config.ts",
    "playwright.boni.config.ts",
    "playwright.boni-desktop.config.ts",
    "playwright.calendar-desktop.config.ts",
  ])
    assert.match(
      readFileSync(join(ROOT, config), "utf8"),
      /reporter: process\.env\.CI \? \[\["list"\], \["github"\]\]/,
      config,
    );
});
