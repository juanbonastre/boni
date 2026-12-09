/**
 * The short check of a change of documents only (docs/principios.md, T-25): which unit tests of the packages read a
 * document, and running only those. A document cannot break code that does not read it, so such a change runs the
 * lint (the counts, the method's log, the changelog), the tests of `scripts/` (they read the documents, the workflows
 * and the Makefile) and these, instead of every package's tests, the type-check and the build.
 *
 * The list is computed, never kept by hand: a test file is in it when it, or a test helper it imports, names a
 * document in a string (a path under `docs/` or `changelog/`, a `.md` of the root by its name), or reads the files
 * git tracks without naming them. A string that is only a fixture puts its file in the list too: that costs seconds
 * and loses no test.
 *
 * `node scripts/docs-tests.mjs` runs them, a package after another; `list` prints them; `branch` says whether this
 * branch, with its working tree, changes documents only since its merge-base with main (`documents`) or not (`code`),
 * which is what `make check` asks. `scripts/ci.test.mjs` tests it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { onlyDocuments } from "./ci-plan.mjs";
import { ROOT, trackedFiles, workspaces } from "./map.mjs";
import { baseOf, changedSince } from "./method.mjs";

/** A unit test file of a package (vitest's). */
const TEST = /\.test\.tsx?$/;
/** A file only tests load: a test, a test helper, or anything in a package's `test/` folder. */
const TEST_ONLY = /\.test\.tsx?$|\.test-util\.tsx?$|(^|\/)test\//;
const RELATIVE_IMPORTS =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["'](\.[^"']+)["']|\bimport\(\s*["'](\.[^"']+)["']\s*\)/g;

/** The documents of the root, by name (`AGENTS.md`, `CHANGELOG.md`…). */
export function rootDocuments(files = trackedFiles()) {
  return files.filter((f) => /^[^/]+\.md$/.test(f));
}

/** Whether a source names a document in a string, or reads the tracked files without naming them. */
export function namesDocument(src, rootDocs = rootDocuments()) {
  // A folder of documents as a path's segment (`"docs"`, `"../docs/x.md"`, `\`\${ROOT}/docs/x.md\``); the words
  // `docs/x.md` in a comment or a test's name are not one.
  if (/["'`/](?:docs|changelog)["'`/]/.test(src)) return true;
  const names = rootDocs.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  if (names && new RegExp(`["'\`/](?:${names})["'\`]`).test(src)) return true;
  return /\bls-files\b|\btrackedFiles\(|\btracked\(/.test(src);
}

/** The file a relative import names, when it is a file of the repository. */
function imported(from, spec) {
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ""));
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** Whether a test file reads a document: itself, or a test-only file it imports (through others of them). */
function reads(file, rootDocs, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);
  const src = readFileSync(file, "utf8");
  if (namesDocument(src, rootDocs)) return true;
  for (const m of src.matchAll(RELATIVE_IMPORTS)) {
    const next = imported(file, m[1] ?? m[2]);
    if (next && TEST_ONLY.test(relative(ROOT, next)) && reads(next, rootDocs, seen)) return true;
  }
  return false;
}

/** The unit test files that read a document, by the package that runs them: `{ dir, files }`, files from `dir`. */
export function docsTests() {
  const rootDocs = rootDocuments();
  const out = [];
  for (const { dir } of workspaces()) {
    const files = trackedFiles(dir)
      .filter((f) => TEST.test(f) && reads(join(ROOT, f), rootDocs))
      .map((f) => relative(dir, f));
    if (files.length > 0) out.push({ dir, files });
  }
  return out;
}

/** `documents` when the branch at `root`, working tree included, changes documents only since main; else `code`. */
export function branchKind(root = ROOT, env = process.env) {
  const base = baseOf(root, env);
  return base && onlyDocuments(changedSince(root, base)) ? "documents" : "code";
}

function main() {
  const [mode] = process.argv.slice(2);
  if (mode === "branch") return void process.stdout.write(`${branchKind()}\n`);
  const tests = docsTests();
  if (mode === "list") {
    for (const { dir, files } of tests)
      for (const f of files) process.stdout.write(`${dir}/${f}\n`);
    return;
  }
  // Each package's files whole, marked tests too: no pass of T-12 is asked for, so vitest runs all of each file.
  const env = { ...process.env };
  delete env.BONI_TESTS;
  for (const { dir, files } of tests) {
    process.stdout.write(`docs-tests: ${dir} (${files.length} files that read a document)\n`);
    const r = spawnSync("pnpm", ["exec", "vitest", "run", ...files], {
      cwd: join(ROOT, dir),
      stdio: "inherit",
      env,
    });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
