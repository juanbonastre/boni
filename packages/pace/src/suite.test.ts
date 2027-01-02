// T-12 and T-23: the tests that bound a time (or need the machine to itself) run alone, after the rest; every other
// test, in parallel. Each is marked one by one, from `@boni/pace`; the packages split their tests with `suite()`, and
// the workspace's `pnpm test` is the parallel pass, then the serial one, one package at a time. `make check` and CI's
// `check` run the parallel pass; the serial one runs in CI's job `timed`, required to merge, and by hand with
// `make timed` (T-25). The marks are spelt in pieces here, so this file has no test in the serial pass.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  PACE_IMPORT,
  PARALLEL_FILTER,
  SERIAL_FILTER,
  SERIAL_MARK,
  serialFiles,
  suite,
  TAGS,
} from "./suite.ts";

const ROOT = join(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const PACE = ["@boni", "pace"].join("/");
const MARK = ["TIM", "ED"].join("");
const ALONE = ["alo", "ne"].join("");
const tracked = () =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
/** What every test process is started with. */
const FLAGS = ["--expose-gc", "--no-wasm-code-gc"];
const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|mjs|js|cjs)$/;

describe("the serial pass holds the marked tests, not their files (T-12, tasks 155 and 199)", () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-pace-suite-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "src/a"), { recursive: true });
  mkdirSync(join(dir, "node_modules/x"), { recursive: true });
  mkdirSync(join(dir, "empty"));
  writeFileSync(join(dir, "src/a/bounds.test.ts"), `it("x", ${MARK}, () => under(1, 2, "cpu"));\n`);
  writeFileSync(
    join(dir, "src/spread.test.tsx"),
    `it("x", { ...${ALONE}("a reason of twenty and more"), timeout: 9 }, f);\n`,
  );
  writeFileSync(
    join(dir, "src/called.test.ts"),
    `it("x", ${ALONE}("a reason of twenty and more"), f);\n`,
  );
  writeFileSync(join(dir, "src/imports.test.ts"), `import { clock, under } from "${PACE}";\n`);
  writeFileSync(join(dir, "src/named.test.ts"), `const standAlone = 1; x.${ALONE}(1);\n`);
  writeFileSync(join(dir, "src/helper.ts"), `it("x", ${MARK}, f);\n`);
  writeFileSync(join(dir, "node_modules/x/dep.test.ts"), `it("x", ${MARK}, f);\n`);

  it("T-12 · a file with a marked test is in the serial pass, which runs only its marked tests, one file at a time; the parallel pass runs every file but them; unset, the package runs whole", () => {
    expect(serialFiles(dir)).toEqual([
      "src/a/bounds.test.ts",
      "src/called.test.ts",
      "src/spread.test.tsx",
    ]);
    expect(TAGS.map((t) => t.name)).toEqual(["timed", "alone"]);
    const parallel = suite(dir, "parallel");
    expect(parallel).toEqual({
      exclude: expect.arrayContaining(["**/node_modules/**"]),
      tags: TAGS,
      tagsFilter: [PARALLEL_FILTER],
      passWithNoTests: true,
      execArgv: FLAGS,
    });
    expect(PARALLEL_FILTER).toBe("!timed && !alone");
    expect(SERIAL_FILTER).toBe("timed || alone");
    const timed = suite(dir, "timed");
    expect(timed).toEqual({
      include: ["src/a/bounds.test.ts", "src/called.test.ts", "src/spread.test.tsx"],
      tags: TAGS,
      tagsFilter: [SERIAL_FILTER],
      setupFiles: [join(import.meta.dirname, "serial.ts")],
      fileParallelism: false,
      passWithNoTests: true,
      execArgv: FLAGS,
    });
    expect(suite(join(dir, "empty"), "timed").include).toEqual([
      "no-test-of-this-package-is-serial",
    ]);
    vi.stubEnv("BONI_TESTS", undefined);
    try {
      expect(suite(dir)).toEqual({ tags: TAGS, execArgv: FLAGS });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(() => suite(dir, "todo")).toThrow(/BONI_TESTS/);
    expect(PACE_IMPORT.test(`import "${PACE}";`)).toBe(true);
    expect(SERIAL_MARK.test(`${ALONE}("x")`)).toBe(true);
  });

  it("T-12, T-25 · every package with a marked test splits its tests with suite() and has the serial pass's script; `pnpm test` is the parallel pass and then the serial one, one package at a time; `make check` and CI's `check` run the first, CI's `timed` every package's second", () => {
    const packages = ["apps", "packages"].flatMap((top) =>
      readdirSync(join(ROOT, top)).map((d) => `${top}/${d}`),
    );
    const serialPackages = packages.filter((p) => {
      try {
        return serialFiles(join(ROOT, p)).length > 0;
      } catch {
        return false;
      }
    });
    expect(serialPackages).toEqual(
      expect.arrayContaining(["apps/server", "apps/sandbox", "packages/store", "packages/pace"]),
    );
    for (const p of serialPackages) {
      const config = ["vitest.config.ts", "vite.config.ts"]
        .map((f) => {
          try {
            return read(`${p}/${f}`);
          } catch {
            return "";
          }
        })
        .join("\n");
      expect(config, `${p}'s vitest config`).toMatch(/\.\.\.suite\(import\.meta\.dirname\)/);
      const scripts = JSON.parse(read(`${p}/package.json`)).scripts as Record<string, string>;
      expect(scripts["test:timed"], `${p}'s test:timed`).toBe("BONI_TESTS=timed vitest run");
    }
    const root = JSON.parse(read("package.json")).scripts as Record<string, string>;
    expect(root.test).toBe("pnpm test:parallel && pnpm test:serial && pnpm test:scripts");
    // Without `--no-sort` pnpm runs a package's tests only after those of the packages it depends on: the server,
    // the longest, waited for all the others and then ran alone (task 206: 117 s, and 85 s in no order). No test
    // reads what another package's tests leave.
    expect(root["test:parallel"]).toBe("BONI_TESTS=parallel pnpm -r --no-sort --if-present test");
    expect(root["test:serial"]).toBe("pnpm -r --if-present --workspace-concurrency=1 test:timed");
    expect(root["test:fast"]).toBe("pnpm test:parallel && pnpm test:scripts");
    // The local check and CI's `check` run the pass that answers in a couple of minutes (T-25)...
    const ci = read(".github/workflows/ci.yml");
    const make = read("Makefile");
    expect(ci).toMatch(/\n {8}run: pnpm test:fast\n/);
    expect(make).toMatch(/\$\(QUEUE\) pnpm test:fast;/);
    expect(make).toMatch(/\ntimed:.*\n\t\$\(QUEUE\) pnpm test:serial\n/);
    // ...and CI's `timed` the serial pass of every package, in two parts that leave none out: one package, and
    // every package but it.
    expect(ci).toMatch(
      /- run: pnpm -r \$\{\{ matrix\.packages \}\} --if-present --workspace-concurrency=1 test:timed\n/,
    );
    const parts = [...ci.matchAll(/\n {12}packages: "--filter=([^"]+)"\n/g)].map((m) => m[1]);
    expect(parts).toHaveLength(2);
    const name = parts[0] ?? "";
    expect(parts[1]).toBe(`!${name}`);
    expect(serialPackages.map((d) => JSON.parse(read(`${d}/package.json`)).name)).toContain(name);
  });
});

describe("what puts a test in the serial pass is its mark, given where the passes see it (T-23, task 199)", () => {
  it("T-23 · no test names the two tags by hand, and only a test file (or @boni/pace itself) takes the marks: a mark passed through a helper would put its test in neither pass", () => {
    const byHand = new RegExp(`tags\\s*:\\s*\\[[^\\]]*["'](timed|${ALONE})["']`);
    const takes = new RegExp(
      `import\\s*\\{[^}]*\\b(${MARK}|${ALONE})\\b[^}]*\\}\\s*from\\s*["']${PACE}["']`,
    );
    const wrong: string[] = [];
    for (const f of tracked()) {
      if (!/\.(ts|tsx|mts|mjs|js|cjs)$/.test(f) || f.startsWith("packages/pace/")) continue;
      const src = read(f);
      if (byHand.test(src))
        wrong.push(`${f}: a tag written by hand; use ${MARK} or ${ALONE}(reason)`);
      if (!TEST_FILE.test(f) && takes.test(src))
        wrong.push(`${f}: not a test file, and it takes ${MARK} or ${ALONE} from ${PACE}`);
    }
    expect(wrong).toEqual([]);
  });

  it("T-23 · no runner retries a test: no vitest config sets retry, no Playwright config sets retries above 0", () => {
    const wrong: string[] = [];
    for (const f of tracked()) {
      const src = /(^|\/)(vitest|vite)\.config\.(ts|mts|js)$/.test(f)
        ? read(f)
        : /(^|\/)playwright[\w.-]*\.config\.ts$/.test(f)
          ? read(f)
          : null;
      if (src === null) continue;
      if (/\bretry\s*:/.test(src)) wrong.push(`${f}: retry`);
      for (const m of src.matchAll(/\bretries\s*:\s*([^,\n}]+)/g))
        if ((m[1] ?? "").trim() !== "0") wrong.push(`${f}: retries ${(m[1] ?? "").trim()}`);
    }
    expect(wrong).toEqual([]);
  });
});

it("T-32 · the process a test runs in keeps its WebAssembly code until it ends, which Node 24 can otherwise free twice and die of (task 443)", () => {
  expect(process.execArgv).toEqual(expect.arrayContaining(FLAGS));
});
