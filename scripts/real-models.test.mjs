/** T-29: no test asks a real, paid model with a key it found in the shell (packages/faults/src/realModels.ts). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const KEY = /process\.env\.(?:ANTHROPIC|OPENROUTER|TYPESAFE)_API_KEY/;
const LOADS =
  /import "[./]*(?:packages\/)?faults\/src\/(?:realModels|index)\.ts"|import "\.\/realModels\.ts"/;

/** The keys left after loading the file, in a shell that has them. */
function left(env) {
  const code = `await import(process.argv[1]); console.log(Object.keys(process.env).filter((k) => /_API_KEY$/.test(k)).sort().join())`;
  const file = join(ROOT, "packages/faults/src/realModels.ts");
  const shell = {
    PATH: process.env.PATH,
    ANTHROPIC_API_KEY: "a",
    OPENROUTER_API_KEY: "b",
    TYPESAFE_API_KEY: "c",
  };
  return execFileSync(process.execPath, ["--input-type=module", "-e", code, file], {
    env: { ...shell, ...env },
    encoding: "utf8",
  }).trim();
}

test("T-29 · the shell's keys of real models are gone before a test starts, unless the run says it is approved", () => {
  assert.equal(left({}), "");
  assert.equal(left({ BONI_REAL_MODELS: "1" }), "");
  assert.equal(
    left({ BONI_REAL_MODELS: "approved" }),
    "ANTHROPIC_API_KEY,OPENROUTER_API_KEY,TYPESAFE_API_KEY",
  );
});

test("T-29 · every suite that can reach a model loads it: the browser ones, the server they start, and who reads a key", () => {
  const suites = globSync("playwright*.config.ts", { cwd: ROOT });
  assert.ok(suites.length >= 4);
  const readers = globSync(["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"], { cwd: ROOT })
    .filter((f) => !f.includes(".test") && !f.startsWith("packages/faults/") && KEY.test(read(f)))
    .map((f) => join(f.split("/").slice(0, 2).join("/"), "vitest.config.ts"));
  assert.ok(readers.includes("apps/server/vitest.config.ts"));
  const must = [
    ...suites,
    ...new Set(readers),
    "packages/faults/src/index.ts",
    "apps/server/src/start.test-util.ts",
  ];
  assert.deepEqual(
    must.filter((f) => !LOADS.test(read(f))),
    [],
    "import packages/faults/src/realModels.ts there: it could ask a real model, and pay for it",
  );
});
