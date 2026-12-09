/**
 * Which spec files each runner of a sharded e2e suite runs in CI (docs/principios.md, T-21): the suite's files split
 * into parts of about equal time, by each file's seconds in CI (`scripts/e2e-timings.json`), the longest first into
 * the part with the least so far. Every file is in exactly one part whatever the table says: a file it does not know
 * weighs the median, one it lists that is gone weighs nothing, so a stale table costs balance, never a test.
 *
 * Playwright's own `--shard` cuts the files, in order, into runs of equal test counts: on Boni's suite in four parts
 * that left one of 7.7 minutes and one of 3.7 (task 200), because test counts and minutes differ a lot between files.
 *
 * `node scripts/e2e-shards.mjs <suite> <i>/<n>` prints part i's files; `node scripts/e2e-shards.mjs timings <suite>
 * <log>...` rewrites the suite's row of the table from CI job logs (`gh api …/actions/jobs/<id>/logs`), the mean of
 * each file's seconds over the logs given. Run by `.github/workflows/ci.yml`; `scripts/ci.test.mjs` tests it.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const TIMINGS = join(ROOT, "scripts", "e2e-timings.json");

/** Each sharded suite: its folder, the one its Playwright config names as `testDir`. */
export const SUITES = { boni: "e2e-boni", desktop: "e2e-boni-desktop", calendar: "e2e" };

/** Playwright's default `testMatch`, which the configs keep. */
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/;

/** The suite's spec files, relative to the repo, sorted. */
export function specFiles(suite, root = ROOT) {
  const dir = SUITES[suite];
  if (!dir) throw new Error(`unknown suite ${suite}`);
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p);
      } else if (SPEC.test(e.name)) out.push(relative(root, p));
    }
  };
  walk(join(root, dir));
  return out.sort();
}

/** The table: per suite, each file's seconds in CI. */
export function readTimings(path = TIMINGS) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * The files split into `n` parts: longest first, each into the part with the least time so far (the first such part
 * on a tie), so the same files and table always give the same parts. Returns the parts with their files (sorted) and
 * their expected seconds.
 */
export function split(files, seconds, n) {
  if (!Number.isInteger(n) || n < 1) throw new Error(`bad shard total ${n}`);
  const known = files.map((f) => seconds[f]).filter((s) => typeof s === "number" && s >= 0);
  const sorted = [...known].sort((a, b) => a - b);
  const median = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 1;
  const weight = (f) => (typeof seconds[f] === "number" && seconds[f] >= 0 ? seconds[f] : median);
  const parts = Array.from({ length: n }, () => ({ files: [], seconds: 0 }));
  const order = [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0));
  for (const f of order) {
    let k = 0;
    for (let i = 1; i < n; i++) if (parts[i].seconds < parts[k].seconds) k = i;
    parts[k].files.push(f);
    parts[k].seconds += weight(f);
  }
  for (const p of parts) p.files.sort();
  return parts;
}

/** Part `i` of `n` (1-based) of the suite, as the CI's matrix asks for it. */
export function shard(suite, i, n, { root = ROOT, timings = readTimings() } = {}) {
  if (!Number.isInteger(i) || i < 1 || i > n) throw new Error(`bad shard ${i}/${n}`);
  return split(specFiles(suite, root), timings[SUITES[suite]] ?? {}, n)[i - 1];
}

/**
 * Each spec file's seconds in one CI job log of Playwright's `list` reporter: the time between one test's line and
 * the one before it (the first from «Running N tests»), added up by file. GitHub prefixes every line with its time.
 */
export function secondsFromLog(text) {
  const out = {};
  let prev;
  for (const line of text.split("\n")) {
    const at = Date.parse(line.slice(0, 28));
    if (/Running \d+ tests? using/.test(line)) {
      prev = at;
      continue;
    }
    const m = line.match(
      /Z\s+(?:✓|✘|-|×)\s+\d+ (?:\[[^\]]+\] › )?([^\s:]+\.(?:spec|test)\.[cm]?[jt]sx?):/,
    );
    if (!m || prev === undefined || Number.isNaN(at)) continue;
    out[m[1]] = (out[m[1]] ?? 0) + (at - prev) / 1000;
    prev = at;
  }
  return out;
}

function main(argv) {
  const [cmd, suite, ...rest] = argv;
  if (cmd === "timings") {
    const logs = rest.map((f) => secondsFromLog(readFileSync(f, "utf8")));
    const files = [...new Set(logs.flatMap((l) => Object.keys(l)))].sort();
    const row = {};
    for (const f of files) {
      const seen = logs.map((l) => l[f]).filter((s) => s !== undefined);
      row[f] = Math.round(seen.reduce((a, b) => a + b, 0) / seen.length);
    }
    const all = readTimings();
    all[SUITES[suite]] = row;
    writeFileSync(TIMINGS, `${JSON.stringify(all, null, 2)}\n`);
    process.stdout.write(`${files.length} files of ${SUITES[suite]}\n`);
    return;
  }
  const [i, n] = String(suite ?? "")
    .split("/")
    .map(Number);
  const part = shard(cmd, i, n);
  process.stderr.write(
    `${SUITES[cmd]} part ${i}/${n}: ${part.files.length} files, about ${Math.round(part.seconds / 60)} min in CI\n`,
  );
  process.stdout.write(`${part.files.join(" ")}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
