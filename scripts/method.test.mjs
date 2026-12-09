/**
 * The method's check holds (docs/principios.md, T-19; `scripts/method.mjs`; the method's M-37 to M-39): this
 * repository's `docs/method.md` has the shape the check and the method's facts read; a branch that changes a
 * way-of-working file fails without its line under «Changes» and passes with it; a branch that adds a release fails
 * until «Last audit:» names it; and main is never held to what a branch cut before the check, or merged without its
 * line, left there. The repositories here are invented, in a temporary folder, with nothing of this machine's git.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { ROOT } from "./map.mjs";
import {
  changeLines,
  check,
  HEADINGS,
  lastAudit,
  matches,
  newestRelease,
  parseLine,
  section,
  watchedGlobs,
} from "./method.mjs";

const SCRIPT = join(ROOT, "scripts/method.mjs");
const TMP = mkdtempSync(join(tmpdir(), "boni-method-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

// git and the script as CI would run them on a branch, with nothing of this machine's or of a calling git's settings.
const ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !k.startsWith("GIT_") && k !== "GITHUB_BASE_REF" && k !== "METHOD_BASE",
  ),
);
Object.assign(ENV, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

function run(cwd, cmd, args, env = ENV) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const git = (cwd, ...args) => {
  const r = run(cwd, "git", args);
  assert.equal(r.status, 0, r.out);
  return r.out.trim();
};
const method = (cwd, env) => run(cwd, "node", [SCRIPT], env);

const METHOD = (
  changes = "",
  release = "2026-11-30 (fiftieth)",
) => `# The method this project follows

Method: metodo at 1a2b3c4 (set up 2026-12-04)
Last audit: 2026-12-04 · method 1a2b3c4 · release ${release} · 2 done, 0 partly, 0 missing, 0 does not apply

## Does not apply

## Way-of-working files

- \`AGENTS.md\`
- \`.claude/**\`, \`Makefile\`
- \`.github/workflows/**\`

## Changes

<!-- Shape:
- YYYY-MM-DD · project · Makefile · a target
-->
${changes}
## Last audit

| Id | State | Fact | What is missing |
|---|---|---|---|
`;
const CHANGES = (...releases) =>
  `# Changelog\n\n## Not released yet\n\n${releases.map((r) => `## ${r} — server 0.8.1\n\nText.\n`).join("\n")}`;

let n = 0;
/** An invented repository on main with a changelog and an AGENTS.md, committed; the method's file unless `before`. */
function repo({ before = false } = {}) {
  const dir = join(TMP, `r${n++}`);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Ejemplo");
  git(dir, "config", "user.email", "ejemplo@example.com");
  if (!before) write(dir, "docs/method.md", METHOD());
  write(dir, "CHANGELOG.md", CHANGES("2026-11-30 (fiftieth)"));
  write(dir, "AGENTS.md", "# AGENTS.md\n");
  write(dir, "src/app.ts", "export {};\n");
  commit(dir, "start");
  return dir;
}
function write(dir, file, text) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}
function commit(dir, msg) {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
}
const line = (files, sentence = "a rule; its incident") =>
  `- 2026-12-04 · method · ${files} · ${sentence}\n`;

describe("T-19 · M-37 · this repository's docs/method.md", () => {
  test("T-19 · M-37 · has the two lines and the four headings the check and the method's facts read", () => {
    const text = readFileSync(join(ROOT, "docs/method.md"), "utf8");
    assert.equal(text.match(/^(Method|Last audit):/gm)?.length, 2);
    for (const h of HEADINGS) assert.notEqual(section(text, h), null, h);
    assert.ok(lastAudit(text), "the «Last audit:» line has its shape");
    for (const l of changeLines(text)) assert.ok(parseLine(l), l);
    for (const g of [
      "AGENTS.md",
      ".claude/**",
      "Makefile",
      ".github/workflows/**",
      "scripts/method.mjs",
    ])
      assert.ok(watchedGlobs(text).includes(g), g);
  });

  test("T-19 · M-39 · its last audit names the newest release of CHANGELOG.md, or an older one main already had", () => {
    const audit = lastAudit(readFileSync(join(ROOT, "docs/method.md"), "utf8"));
    const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
    assert.ok(
      changelog.includes(`## ${audit.release}`),
      `CHANGELOG.md has the release «${audit.release}»`,
    );
  });

  test("T-19 · pnpm lint runs the check, so make check and CI's check do", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.match(pkg.scripts.lint, /node scripts\/method\.mjs/);
    assert.match(pkg.scripts["test:scripts"], /scripts\/method\.test\.mjs/);
    // Both checks run that list: the quick pass and the short one of a change of documents only (T-25).
    for (const pass of ["test", "test:fast", "test:docs"])
      assert.match(pkg.scripts[pass], /pnpm test:scripts$/, pass);
    const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const job = /\n {2}check:\n([\s\S]*?)\n {2}\w/.exec(ci)?.[1] ?? "";
    assert.match(
      job,
      /fetch-depth: 0/,
      "CI's check job fetches main's history to find the merge-base",
    );
  });
});

describe("T-19 · M-38 · a change to the way of working leaves its line", () => {
  test("T-19 · M-38 · a branch that touches AGENTS.md fails without the line and passes with it", () => {
    const dir = repo();
    git(dir, "switch", "-q", "-c", "work");
    write(dir, "AGENTS.md", "# AGENTS.md\n\nA new rule.\n");
    const refused = method(dir);
    assert.equal(refused.status, 1, refused.out);
    assert.match(refused.out, /M-38 · this branch changes the way of working/);
    assert.match(refused.out, /^ {4}AGENTS\.md$/m, "it names the file");
    assert.match(
      refused.out,
      /- \d{4}-\d{2}-\d{2} · project · AGENTS\.md · <one sentence: what changed>/,
    );
    write(dir, "docs/method.md", METHOD(line("AGENTS.md")));
    const passed = method(dir);
    assert.equal(passed.status, 0, passed.out);
    commit(dir, "the rule, with its line");
    assert.equal(method(dir).status, 0, "and once committed");
  });

  test("T-19 · M-38 · a branch that changes no way-of-working file needs no line", () => {
    const dir = repo();
    git(dir, "switch", "-q", "-c", "work");
    write(dir, "src/app.ts", "export const a = 1;\n");
    commit(dir, "code");
    const r = method(dir);
    assert.equal(r.status, 0, r.out);
  });

  test("T-19 · M-38 · main is held only to what is already there: a change merged without its line, and a branch cut before the check, do not turn it red", () => {
    // A branch cut before the check existed changes a workflow; then the check reaches main; then the branch merges.
    const dir = repo({ before: true });
    git(dir, "switch", "-q", "-c", "early");
    write(dir, ".github/workflows/ci.yml", "on: push\n");
    commit(dir, "a time limit, cut before the check");
    git(dir, "switch", "-q", "main");
    write(dir, "docs/method.md", METHOD());
    commit(dir, "the check arrives");
    git(dir, "merge", "-q", "--no-ff", "-m", "merge early", "early");
    // And another, merged without its line (its CI passed before the check reached main).
    write(dir, "Makefile", "check:\n\ttrue\n");
    commit(dir, "a Makefile change without its line");
    const onMain = method(dir);
    assert.equal(onMain.status, 0, onMain.out);
    // A branch cut from that main is judged only by its own changes.
    git(dir, "switch", "-q", "-c", "next");
    write(dir, "src/app.ts", "export const b = 2;\n");
    commit(dir, "code");
    const next = method(dir);
    assert.equal(next.status, 0, next.out);
  });

  test("T-19 · M-38 · a stale origin/main beside a fresh main does not count main's changes as the branch's", () => {
    const dir = repo();
    git(dir, "update-ref", "refs/remotes/origin/main", "main");
    write(dir, "AGENTS.md", "# AGENTS.md\n\nmain moved on\n");
    commit(dir, "main moved on, without its line");
    git(dir, "switch", "-q", "-c", "work");
    write(dir, "src/app.ts", "export const c = 3;\n");
    commit(dir, "code");
    assert.equal(method(dir).status, 0);
  });

  test("T-19 · M-38 · main merged into a branch, checked before the merge commit, does not count main's changes as the branch's", () => {
    const dir = repo();
    git(dir, "switch", "-q", "-c", "work");
    write(dir, "src/app.ts", "export const d = 4;\n");
    commit(dir, "code");
    git(dir, "switch", "-q", "main");
    // main's change has no line: it reached main from a branch cut before the check.
    write(dir, ".claude/settings.json", "{}\n");
    commit(dir, "a hook setting, without its line");
    git(dir, "switch", "-q", "work");
    // make check runs on the merged files before the merge commit (T-15): the merge is in progress.
    git(dir, "merge", "-q", "--no-commit", "--no-ff", "main");
    const mid = method(dir);
    assert.equal(mid.status, 0, mid.out);
    // And a change of the branch's own, in the same merge, is still owed its line.
    write(dir, "AGENTS.md", "# AGENTS.md\n\nthe branch's rule\n");
    const owed = method(dir);
    assert.equal(owed.status, 1, owed.out);
    assert.match(owed.out, /^ {4}AGENTS\.md$/m);
    assert.doesNotMatch(owed.out, /^ {4}\.claude\/settings\.json$/m);
  });

  test("T-19 · M-38 · a folder or a glob covers the files under it; another file is still owed", () => {
    const text = METHOD();
    const changed = [
      ".claude/skills/a/SKILL.md",
      ".claude/settings.json",
      "Makefile",
      "src/app.ts",
    ];
    const p = check({
      text: METHOD(line(".claude/")),
      baseText: text,
      changed,
      today: "2026-12-04",
    });
    assert.equal(p.length, 1, p.join("\n"));
    assert.match(p[0], /^ {4}Makefile$/m);
    assert.doesNotMatch(p[0], /SKILL\.md|settings\.json|app\.ts/);
    assert.ok(matches(".github/workflows/**", ".github/workflows/ci.yml"));
    assert.ok(matches(".claude/*.json", ".claude/settings.json"));
    assert.ok(!matches(".claude/*.json", ".claude/agents/x.json"));
    assert.ok(!matches("AGENTS.md", "docs/AGENTS.md"));
  });

  test("T-19 · M-38 · a new line without the shape is refused, saying the shape; an old one is not re-judged", () => {
    const p = check({
      text: METHOD("- yesterday: changed the Makefile\n"),
      baseText: METHOD(),
      changed: [],
      today: "2026-12-04",
    });
    assert.equal(p.length, 1);
    assert.match(p[0], /YYYY-MM-DD · project\|method · <files, comma-separated> · <one sentence>/);
    const old = METHOD("- yesterday: changed the Makefile\n");
    assert.deepEqual(check({ text: old, baseText: old, changed: [], today: "2026-12-04" }), []);
    assert.deepEqual(
      parseLine("- 2026-12-04 · method · `a.mjs`, b/ · the rule; why · sent 1a2b3c4"),
      {
        date: "2026-12-04",
        kind: "method",
        files: ["a.mjs", "b/"],
        sentence: "the rule; why · sent 1a2b3c4",
        sent: true,
      },
    );
  });
});

describe("T-19 · M-39 · a release records its audit", () => {
  test("T-19 · M-39 · a branch that adds a release fails until «Last audit:» names it", () => {
    const dir = repo();
    git(dir, "switch", "-q", "-c", "release");
    write(dir, "CHANGELOG.md", CHANGES("2026-12-05 (fifty-third)", "2026-11-30 (fiftieth)"));
    const refused = method(dir);
    assert.equal(refused.status, 1, refused.out);
    assert.match(refused.out, /M-39 · this branch adds the release «2026-12-05 \(fifty-third\)»/);
    assert.match(
      refused.out,
      /Last audit: \d{4}-\d{2}-\d{2} · method <the method's commit> · release 2026-12-05/,
    );
    write(dir, "docs/method.md", METHOD("", "2026-12-05 (fifty-third)"));
    const passed = method(dir);
    assert.equal(passed.status, 0, passed.out);
  });

  test("T-19 · M-39 · a release that reached main without its audit does not turn main red", () => {
    const dir = repo();
    write(dir, "CHANGELOG.md", CHANGES("2026-12-05 (fifty-third)", "2026-11-30 (fiftieth)"));
    commit(dir, "a release merged from a branch cut before the check");
    const r = method(dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(newestRelease(CHANGES("2026-12-05 (fifty-third)")), "2026-12-05 (fifty-third)");
    assert.equal(newestRelease("# Changelog\n\n## Not released yet\n"), null);
  });

  test("T-19 · M-37 · a file without its lines or headings is refused, saying which", () => {
    const p = check({ text: "# The method\n", changed: null, today: "2026-12-04" });
    assert.equal(p.length, 2 + HEADINGS.length);
    assert.match(p.join("\n"), /«Method: <name> at <commit>/);
    assert.match(check({ text: null, today: "2026-12-04" })[0], /docs\/method\.md is missing/);
  });
});
