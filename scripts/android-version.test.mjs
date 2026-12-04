/**
 * Android's versions go on rising when the repository changes (docs/principios.md, A-50; task 190): each Android
 * workflow numbers its build as its run number plus a repository variable, the Gradle builds read that number for
 * versionCode and versionName, and every name the build makes (APK, tag, release title) uses it. The step's own shell
 * runs here with the run numbers a new repository gives. A phone refuses an update whose versionCode is lower than the
 * installed one, and GitHub starts a new repository's run numbers again at 1.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const TMP = mkdtempSync(join(tmpdir(), "boni-android-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const APPS = [
  {
    workflow: ".github/workflows/android.yml",
    variable: "CALENDAR_ANDROID_RUN_OFFSET",
    gradle: "apps/calendar-android/app/build.gradle.kts",
    versionCode: "versionCode = runNumber",
  },
  {
    workflow: ".github/workflows/boni-android.yml",
    variable: "BONI_ANDROID_RUN_OFFSET",
    gradle: "apps/boni-android/app/build.gradle.kts",
    versionCode: "versionCode = versionBase + runNumber",
  },
];
const read = (file) => readFileSync(join(ROOT, file), "utf8");

/** The «Build number» step of a workflow: its `env` value for OFFSET and its shell. */
function buildStep(text) {
  const m =
    /- name: Build number\n\s+id: number\n\s+env:\n\s+OFFSET: (.+)\n\s+run: \|\n((?:\s{10}.*\n)+)/.exec(
      text,
    );
  assert.ok(m, "the workflow has its «Build number» step");
  return { offset: m[1].trim(), shell: m[2].replace(/^ {10}/gm, "") };
}

/** The number the step writes to GITHUB_ENV for a run number and a variable's value (undefined: not set). */
function number(shell, run, offset) {
  const envFile = join(TMP, `env-${run}-${offset ?? "unset"}`);
  const outFile = `${envFile}-output`;
  const env = {
    PATH: process.env.PATH,
    GITHUB_RUN_NUMBER: String(run),
    GITHUB_ENV: envFile,
    GITHUB_OUTPUT: outFile,
  };
  // A repository variable that is not set reaches the step as an empty string.
  env.OFFSET = offset ?? "";
  const r = spawnSync("bash", ["-e", "-c", shell], { env, encoding: "utf8" });
  if (r.status !== 0) return { error: r.stderr.trim() };
  const value = /^ANDROID_BUILD_NUMBER=(\d+)$/m.exec(readFileSync(envFile, "utf8"))?.[1];
  // The same number goes out to the job's `release` (T-24).
  assert.equal(/^number=(\d+)$/m.exec(readFileSync(outFile, "utf8"))?.[1], value);
  return { value };
}

for (const app of APPS) {
  test(`A-50 · ${app.workflow}: the build's number is the run number plus ${app.variable}, and goes on in a new repository`, () => {
    const { offset, shell } = buildStep(read(app.workflow));
    assert.equal(offset, `\${{ vars.${app.variable} }}`);
    // Today's repository, with no variable: the run number, as before.
    assert.deepEqual(number(shell, 485, undefined), { value: "485" });
    // The new repository's first run, its variable set to the old one's last run: the next number, not 1.
    assert.deepEqual(number(shell, 1, "485"), { value: "486" });
    assert.deepEqual(number(shell, 3, "485"), { value: "488" });
    // A value with a leading zero is a decimal number, not an octal one.
    assert.deepEqual(number(shell, 1, "0485"), { value: "486" });
    // A value that is not a whole number stops the build instead of making a wrong version.
    assert.match(
      number(shell, 1, "48a").error ?? "",
      new RegExp(`${app.variable} must be a whole number`),
    );
    assert.match(number(shell, 1, "-5").error ?? "", /must be a whole number/);
  });

  test(`A-50 · ${app.workflow}: every name of the build uses that number, and the Gradle build reads it first`, () => {
    const text = read(app.workflow);
    assert.ok(!text.includes("github.run_number"), "no name is made of the run number alone");
    assert.ok(
      text.indexOf("- name: Build number") < text.indexOf("gradle :app:"),
      "numbered before Gradle runs",
    );
    // The release is its own job (T-24): it gets the number from `apk`'s output, which the step writes with it.
    assert.match(text, /\n {6}number: \$\{\{ steps\.number\.outputs\.number \}\}\n/);
    assert.match(
      text,
      /echo "number=\$\(\(GITHUB_RUN_NUMBER \+ 10#\$\{OFFSET:-0\}\)\)" >> "\$GITHUB_OUTPUT"/,
    );
    for (const name of [
      /tag_name: .*\$\{\{ needs\.apk\.outputs\.number \}\}/,
      /name: Boni .*\$\{\{ needs\.apk\.outputs\.number \}\}/,
      /cp .*\.\$ANDROID_BUILD_NUMBER\.apk"/,
    ])
      assert.match(text, name);
    const gradle = read(app.gradle);
    assert.match(
      gradle,
      /val runNumber: Int = \(System\.getenv\("ANDROID_BUILD_NUMBER"\) \?: System\.getenv\("GITHUB_RUN_NUMBER"\) \?: "1"\)\.toInt\(\)/,
    );
    assert.ok(gradle.includes(app.versionCode));
  });
}
