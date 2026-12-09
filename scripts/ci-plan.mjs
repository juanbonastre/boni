/**
 * What `main`'s CI run runs after a merge (docs/principios.md, T-13): every suite, except the ones the merged pull
 * request already passed on this very tree (its run left the tree it tested as the artifact `ci-tested`) and, for a
 * merge that touches only documents, the browser suites and the timed tests, which read none. Any doubt runs
 * everything.
 * Run by the `changes` job of `.github/workflows/ci.yml` on a push to main; `scripts/ci.test.mjs` tests it. With
 * `gate`, it is the step of the job `e2e`, the check main requires: every suite the plan asked for, and the timed
 * tests, passed in every shard (T-21, T-25). With `documents`, it says whether the paths on its input, one a line,
 * are documents only (T-25): `true` or `false`.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Each output of the `changes` job and the job of `ci.yml` it starts. `check` is its own required check; the rest
 * (the timed tests of T-12, then the browser suites) are read by the other one, `e2e`.
 */
export const JOBS = {
  check: "check",
  timed: "timed",
  calendar: "e2e-calendar",
  boni: "e2e-boni",
  desktop: "e2e-boni-desktop",
  calendar_desktop: "e2e-calendar-desktop",
};

/**
 * Files that say how CI runs. A merge that changes one reuses nothing: the run that would be reused was written by a
 * workflow of the pull request's own branch, which main has not run yet (the tree it claims to have tested is only
 * believed when the workflow that wrote it is one main already runs).
 */
export const CI_FILES = /^(\.github\/|scripts\/(ci-plan|e2e-shards)\.mjs$)/;

/** Files no browser suite reads: the documents and the changelog fragments (`scripts/ci.test.mjs` checks that no
 * suite or app code reads them). */
export const DOCS = /^(docs\/|changelog\/|[^/]+\.md$)/;

/** Whether a change is of documents only: it changed something, and every path is a document (T-13, T-25). */
export const onlyDocuments = (files) => files.length > 0 && files.every((f) => DOCS.test(f));

const WORKFLOW = ".github/workflows/ci.yml";

/** The jobs of a run that are `name`: the job itself, or its shards (`name (i/n)`) and other matrix legs. */
export function jobsOf(jobs, name) {
  return jobs.filter((j) => j.name === name || j.name.startsWith(`${name} (`));
}

/**
 * Whether the job `name` passed in a run (T-21): it ran, and every job of that name succeeded in its latest attempt.
 * A sharded job (`name (i/n)`) passes only with every shard from 1 to n there once, all with the same n: a shard that
 * failed, was cancelled, never started or is missing from the list leaves it not passed.
 */
export function passed(jobs, name) {
  const mine = jobsOf(jobs, name);
  if (mine.length === 0 || !mine.every((j) => j.conclusion === "success")) return false;
  const shards = mine.map((j) => j.name.slice(name.length).match(/^ \((\d+)\/(\d+)\)$/));
  if (shards.every((m) => !m)) return true;
  if (shards.some((m) => !m)) return false;
  const n = Number(shards[0][2]);
  const seen = new Set(shards.map((m) => Number(m[1])));
  return (
    shards.every((m) => Number(m[2]) === n) &&
    seen.size === mine.length &&
    mine.length === n &&
    [...seen].every((i) => i >= 1 && i <= n)
  );
}

/**
 * Which suites the run of a merge commit on main reuses from its pull request. `api(path)` returns GitHub's JSON for
 * a REST path; `download(runId)` the text of that run's `ci-tested` artifact (or throws). Returns the run that was
 * reused (`from`, its id) and the reused output names, or `{ reused: [], why }` when nothing can be: then everything
 * runs.
 */
export async function reusable({ repo, sha, tree, api, download }) {
  const none = (why) => ({ reused: [], why });
  const pulls = (await api(`repos/${repo}/commits/${sha}/pulls`)).filter(
    (p) => p.merged_at && p.merge_commit_sha === sha && p.base?.ref === "main",
  );
  if (pulls.length !== 1) return none(`no single pull request merged as ${sha}`);
  const pr = pulls[0];
  // A pull request from a fork runs in its own repository's name: never reused.
  if (pr.head?.repo?.full_name !== repo) return none(`#${pr.number} comes from another repository`);
  // No `status=` in the query: that filter reads an index of its own, which on 2026-12-03 still listed #578's run as
  // in progress twenty minutes after the run had completed (main then ran everything). The run's own record is read
  // instead, below.
  const { workflow_runs: runs = [] } = await api(
    `repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${pr.head.sha}&per_page=20`,
  );
  const mine = runs
    .filter(
      (r) =>
        r.path === WORKFLOW &&
        r.event === "pull_request" &&
        r.head_sha === pr.head.sha &&
        r.head_repository?.full_name === repo,
    )
    .sort((a, b) => b.run_number - a.run_number);
  if (mine.length === 0) return none(`#${pr.number} has no run of ci on ${pr.head.sha}`);
  // The newest run, as its own record says now: one still running (a newer one, or a re-run) reuses nothing, and an
  // older run is never read in its place.
  const run = await api(`repos/${repo}/actions/runs/${mine[0].id}`);
  if (run?.id !== mine[0].id || run.status !== "completed")
    return none(
      `run ${mine[0].id} of #${pr.number} on ${pr.head.sha} is not finished (${run?.status})`,
    );
  let tested;
  try {
    tested = JSON.parse(await download(run.id));
  } catch {
    return none(`run ${run.id} of #${pr.number} left no readable ci-tested`);
  }
  // The tree is the whole content: the same tree is the same code, tests and workflows, byte for byte.
  if (typeof tested?.tree !== "string" || tested.tree !== tree)
    return none(`run ${run.id} of #${pr.number} tested another tree (main moved after it)`);
  const { jobs = [] } = await api(
    `repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
  );
  const reused = Object.keys(JOBS).filter((k) => passed(jobs, JOBS[k]));
  return {
    reused,
    from: run.id,
    url: run.html_url,
    pr: pr.number,
    why: `#${pr.number} passed them on this tree`,
  };
}

/**
 * The plan of main's run: `run[output]` is "true" for each job to run here. `files` are the paths the merge changed.
 * A merge of documents only needs no browser suite; a suite its pull request passed on this tree is not run again,
 * unless the merge changes CI itself; everything else runs, and any error runs everything.
 */
export async function planPush({ files, ...where }) {
  const run = Object.fromEntries(Object.keys(JOBS).map((k) => [k, true]));
  const docsOnly = onlyDocuments(files);
  if (docsOnly) for (const k of Object.keys(JOBS)) if (k !== "check") run[k] = false;
  let reuse;
  try {
    const ci = files.find((f) => CI_FILES.test(f));
    reuse = ci
      ? { reused: [], why: `the merge changes how CI runs (${ci})` }
      : await reusable(where);
  } catch (e) {
    reuse = { reused: [], why: `could not read the pull request's run (${e?.message ?? e})` };
  }
  for (const k of reuse.reused) run[k] = false;
  return { ...reuse, run, docsOnly };
}

/** The lines `main`'s run shows in its summary: what it reused and from where, and what it runs. */
export function summary(plan) {
  const name = (k) => `\`${JOBS[k]}\``;
  const lines = ["### What this run of main runs (docs/principios.md, T-13)", ""];
  if (plan.reused.length > 0)
    lines.push(
      `Passed on this same tree in the run of #${plan.pr} (${plan.url}), not run again: ${plan.reused.map(name).join(", ")}.`,
    );
  else lines.push(`Nothing reused: ${plan.why}.`);
  if (plan.docsOnly)
    lines.push(
      "Only documents changed: no browser suite or timed test reads them, and `check` runs the tests that do (T-25).",
    );
  const here = Object.keys(JOBS).filter((k) => plan.run[k]);
  lines.push(
    `Runs here: ${here.length > 0 ? here.map(name).join(", ") : "nothing but this plan and `e2e`"}.`,
  );
  return `${lines.join("\n")}\n`;
}

/**
 * The verdict of the check `main` requires, `e2e` (T-21): `needs` is the workflow's `needs` context of that job, and
 * `jobs` this run's jobs as GitHub lists them now (null when they could not be read). Each suite the plan asked for
 * must have succeeded as a whole (`needs`) and in every shard (`jobs`); one it did not ask for must not have run red.
 * Returns whether it holds, a line per suite and the shards that did not pass.
 */
export function gate({ needs, jobs }) {
  const lines = [];
  const failed = [];
  const planned = needs.changes?.result === "success";
  let ok = planned;
  lines.push(`changes: ${needs.changes?.result}`);
  for (const [key, name] of Object.entries(JOBS)) {
    if (key === "check") continue;
    const wanted = planned && needs.changes?.outputs?.[key] === "true";
    const result = needs[name]?.result;
    const mine = jobs ? jobsOf(jobs, name) : [];
    const shards = mine.map((j) => `${j.name}: ${j.conclusion ?? j.status}`).join(", ");
    let good;
    if (!wanted) good = result === "skipped" || result === "success";
    else good = result === "success" && (jobs === null || passed(jobs, name));
    if (!good) {
      ok = false;
      failed.push(...mine.filter((j) => j.conclusion !== "success" && j.conclusion !== "skipped"));
    }
    lines.push(
      `${good ? "ok  " : "RED "} ${name}: ${wanted ? "asked for" : "not asked for"}, ${result}${shards ? ` (${shards})` : ""}`,
    );
  }
  if (jobs === null)
    lines.push("This run's jobs could not be read: the verdict stands on `needs` alone.");
  return { ok, lines, failed };
}

/** Whether every job of a suite the plan asked for has finished, as GitHub lists them now. */
function settled(needs, jobs) {
  return Object.entries(JOBS).every(
    ([key, name]) =>
      key === "check" ||
      needs.changes?.outputs?.[key] !== "true" ||
      jobsOf(jobs, name).every((j) => j.status === "completed"),
  );
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** GitHub's JSON for a REST path (or a whole API URL), with the run's token. */
async function api(path) {
  const url = path.startsWith("https://") ? path : `https://api.github.com/${path}`;
  const res = await fetch(url, {
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

/**
 * What one shard's annotations say failed, a line each: the test (its spec, line and title) and the line it failed at,
 * from the errors of Playwright's
 * `github` reporter. GitHub keeps at most ten errors per step, so a very red shard names only its first ten; none
 * named (a build or setup failure) sends the reader to the job's log.
 */
export function failedTests(annotations) {
  // The runner's own «Process completed with exit code 1» comes as an error on `.github`: it names no test.
  const errors = (annotations ?? []).filter(
    (a) => a.annotation_level === "failure" && a.path !== ".github",
  );
  if (errors.length === 0) return ["  (no failed test named: read the job's log)"];
  return errors.map(
    (a) =>
      `  ${
        a.title ||
        String(a.message ?? "")
          .trim()
          .split("\n")[0]
      } (failed at ${a.path}:${a.start_line})`,
  );
}

/**
 * `e2e`'s step: the verdict of `gate`, with this run's jobs read again while a shard GitHub lists is not finished yet
 * (its list can lag a moment behind `needs`), and what each shard that did not pass says failed: the spec, the line
 * and the test, from the annotations of Playwright's `github` reporter. Exits 1 unless it holds.
 */
async function gateMain() {
  const needs = JSON.parse(process.env.NEEDS ?? "{}");
  const path = `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?filter=latest&per_page=100`;
  let jobs = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const listed = (await api(path)).jobs ?? [];
      jobs = listed;
      if (settled(needs, listed)) break;
    } catch (e) {
      process.stdout.write(
        `Reading this run's jobs failed (attempt ${attempt} of 6): ${e?.message ?? e}\n`,
      );
    }
    if (attempt < 6) await new Promise((r) => setTimeout(r, 10_000));
  }
  const verdict = gate({ needs, jobs });
  const out = [...verdict.lines];
  for (const j of verdict.failed) {
    out.push("", `${j.name} (${j.conclusion ?? j.status}): ${j.html_url ?? ""}`);
    try {
      out.push(...failedTests(await api(`${j.check_run_url}/annotations?per_page=50`)));
    } catch (e) {
      out.push(`  (its annotations could not be read: ${e?.message ?? e})`);
    }
  }
  const text = `${out.join("\n")}\n`;
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### e2e (T-21)\n\n\`\`\`\n${text}\`\`\`\n`);
  if (!verdict.ok) process.exit(1);
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  const download = async (id) => {
    const dir = mkdtempSync(join(tmpdir(), "ci-tested-"));
    try {
      execFileSync(
        "gh",
        ["run", "download", String(id), "-n", "ci-tested", "-D", dir, "-R", repo],
        { stdio: "pipe" },
      );
      const [file] = readdirSync(dir);
      return readFileSync(join(dir, file), "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  let plan;
  try {
    const files = git("diff", "--name-only", "HEAD^1", "HEAD").split("\n").filter(Boolean);
    plan = await planPush({
      files,
      repo,
      sha,
      tree: git("rev-parse", "HEAD^{tree}"),
      api,
      download,
    });
  } catch (e) {
    plan = {
      run: Object.fromEntries(Object.keys(JOBS).map((k) => [k, true])),
      reused: [],
      why: String(e),
    };
  }
  const out = Object.entries(plan.run).map(([k, v]) => `${k}=${v}`);
  // `check`'s short path (T-25).
  out.push(`docs=${plan.docsOnly === true}`);
  out.push(`reused=${plan.reused.join(",")}`);
  appendFileSync(process.env.GITHUB_OUTPUT, `${out.join("\n")}\n`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(plan));
  process.stdout.write(summary(plan));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] === "gate") await gateMain();
  else if (process.argv[2] === "documents")
    process.stdout.write(`${onlyDocuments(readFileSync(0, "utf8").split("\n").filter(Boolean))}\n`);
  else await main();
}
