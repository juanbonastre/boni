// Which tests run in the serial pass (T-12, tasks 155 and 199): the tests marked with `TIMED` (they bound a time) or
// `alone(reason)` (they need the machine to itself), both from `@boni/pace`, as vitest tags. `pnpm test` runs every
// package's other tests in parallel first (`BONI_TESTS=parallel`: every file, the marked tests filtered out), then
// the marked ones alone, one package and one file at a time (`BONI_TESTS=timed`), so no heavy neighbour shares the
// machine with a bound. The test is the unit, not its file: a file with one bound among forty tests runs the forty in
// parallel and the one alone (task 199; before, the whole file went to the serial pass, 9.7 of `make check`'s 11.7
// minutes on the laptop). Unset, a package's `vitest run` runs all of its tests at once, as before.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { configDefaults } from "vitest/config";

/** A test file of vitest's. */
const TEST = /\.test\.tsx?$/;
const SKIP = new Set(["node_modules", "dist", "build", "out", ".git", "test-results"]);
/** An import of `@boni/pace`. */
export const PACE_IMPORT = /(?:from|import)\s+["']@boni\/pace["']/;
/** A test marked for the serial pass: `TIMED` or `alone(…)` (a false match only costs the serial pass an import). */
export const SERIAL_MARK = /\bTIMED\b|(?<=^|[^\w$.]|\.\.\.)alone\s*\(/;

/** The two tags, as vitest's `strictTags` wants them declared (an unknown tag fails). */
export const TAGS = [
  {
    name: "timed",
    description: "bounds a time with under() from @boni/pace: runs in the serial pass (T-12, T-23)",
  },
  {
    name: "alone",
    description:
      "needs the machine to itself, for the reason given to alone(): runs in the serial pass (T-23)",
  },
];
/** The tests of the parallel pass: every test that is not marked. */
export const PARALLEL_FILTER = "!timed && !alone";
/** The tests of the serial pass. */
export const SERIAL_FILTER = "timed || alone";

/** The package's test files with a test marked for the serial pass, relative to `dir`, sorted. */
export function serialFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (TEST.test(e.name) && SERIAL_MARK.test(readFileSync(p, "utf8")))
        out.push(relative(dir, p).split(sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

/** Which run vitest is in: the parallel one, the serial one, or (unset) the whole package at once. */
export type TestRun = "parallel" | "timed" | undefined;

/** What a package's vitest config adds for the run it is in (`dir`: the package's folder). */
export function suite(
  dir: string,
  run: string | undefined = process.env.BONI_TESTS,
): {
  include?: string[];
  exclude?: string[];
  tags: typeof TAGS;
  tagsFilter?: string[];
  setupFiles?: string[];
  fileParallelism?: boolean;
  passWithNoTests?: boolean;
  execArgv: string[];
} {
  // Every run reaches V8's collector, so `measure` settles the heap before it times (task 182).
  // Node 24 can free the same piece of compiled WebAssembly twice, when the collection of one thread lets it go as
  // another looks it up to use it, and the whole process dies with no test failing (T-32, task 443; nodejs/node#66366).
  // Node strips the types of each .ts file with WebAssembly, so each thread a test starts is a chance of it. Keeping
  // that code until the process ends avoids it, and a test process is short. Node 26 does not have the fault: this goes
  // when the tests run on it.
  const execArgv = ["--expose-gc", "--no-wasm-code-gc"];
  // Every file runs here; a file whose every test is marked (the store's volume tests) has nothing to run, and passes.
  if (run === "parallel")
    return {
      exclude: [...configDefaults.exclude],
      tags: TAGS,
      tagsFilter: [PARALLEL_FILTER],
      passWithNoTests: true,
      execArgv,
    };
  if (run === "timed") {
    const serial = serialFiles(dir);
    // One file at a time; a package with none passes with nothing to run. The setup fails a `TIMED` test that checked
    // no bound: it would hold the serial pass for nothing.
    return {
      include: serial.length ? serial : ["no-test-of-this-package-is-serial"],
      tags: TAGS,
      tagsFilter: [SERIAL_FILTER],
      setupFiles: [join(import.meta.dirname, "serial.ts")],
      fileParallelism: false,
      passWithNoTests: true,
      execArgv,
    };
  }
  if (run !== undefined)
    throw new Error(`BONI_TESTS is "parallel", "timed" or unset, not "${run}"`);
  return { tags: TAGS, execArgv };
}
