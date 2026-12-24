/**
 * Changelog fragments hold (docs/principios.md, T-20; `scripts/changelog.mjs`; task 198): a fragment has its shape
 * and names no app version; a branch that writes CHANGELOG.md without adding a release fails, a release that leaves
 * fragments or «Not released yet» behind fails, and one that collected them passes; the collected entry is where
 * `newestRelease` and CI's I-05 read the last release; and a branch is judged against its merge-base, so main and the
 * branches cut before the check are not held to it. The repositories here are invented, in a temporary folder.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import {
  check,
  collect,
  DIR,
  fragmentProblems,
  needsCut,
  parseFragment,
  README,
  readFragments,
  UPDATER_MAX,
  UPDATER_NEEDS,
  unreleasedProse,
} from "./changelog.mjs";
import { ROOT } from "./map.mjs";
import { newestRelease } from "./method.mjs";

const SCRIPT = join(ROOT, "scripts/changelog.mjs");
const TMP = mkdtempSync(join(tmpdir(), "boni-changelog-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const HEAD = "# Changelog\n\nOne entry per release.\n";
const RELEASE = (r, body = "Needs:\n- The server.\n\nWhat it brings:\n- Old.\n") =>
  `## ${r} — server 0.8.1 · Boni desktop 0.4.1\n\n${body}`;
const LOG = (...releases) => `${HEAD}\n${releases.map((r) => RELEASE(r)).join("\n")}`;
const OLD = LOG("2026-11-30 (fiftieth)");
const NEW = LOG("2026-12-05 (fifty-first)", "2026-11-30 (fiftieth)");
const OK = "- **A thing** (task 1): it does this,\n  over two lines.\n";
const frag = (name, text = OK) => ({ name, text });

describe("T-20 · this repository's changelog/", () => {
  test("T-20 · has its README, and every fragment in it has its shape", () => {
    const fragments = readFragments(ROOT);
    assert.ok(fragments.some((f) => f.name === README));
    for (const f of fragments) assert.deepEqual(fragmentProblems(f.name, f.text), [], f.name);
  });
});

describe("T-20 · a fragment's shape", () => {
  test("T-20 · bullets with indented lines, nested bullets, a blank line inside a bullet and one «Needs:»", () => {
    const p = parseFragment(
      "- **One** (task 2):\n  - a nested one;\n\n  Nothing he sees changes.\n- Two.\n\nNeeds:\n- A store migration.\n",
    );
    assert.deepEqual(p.problems, []);
    assert.deepEqual(p.brings, [
      "- **One** (task 2):\n  - a nested one;\n\n  Nothing he sees changes.",
      "- Two.",
    ]);
    assert.deepEqual(p.needs, ["- A store migration."]);
  });

  test("T-20 · refuses a heading, prose, an empty file, an app's version, two «Needs:» and an empty «Needs:»", () => {
    const bad = {
      heading: "## Not released yet\n- One.\n",
      prose: "Some words.\n- One.\n",
      indented: "  - starts indented\n",
      empty: "\n",
      version: "- Needs Boni desktop 0.4.95.\n",
      calendar: "- Boni Calendar desktop 0.8.27 too.\n",
      twoNeeds: "- One.\nNeeds:\n- A.\nNeeds:\n- B.\n",
      emptyNeeds: "- One.\nNeeds:\n",
    };
    for (const [why, text] of Object.entries(bad))
      assert.notDeepEqual(parseFragment(text).problems, [], why);
  });

  test("T-20 · a fragment's name is <task>-<words>.md in lowercase, or <words>.md; no folders", () => {
    for (const ok of ["198-changelog-fragments.md", "149-186-editor.md", "ci-cache.md"])
      assert.deepEqual(fragmentProblems(ok, OK), [], ok);
    for (const bad of [
      "198_fragments.md",
      "198-Fragments.md",
      "198-fragments.txt",
      "198-.md",
      "notes",
    ])
      assert.notDeepEqual(fragmentProblems(bad, OK), [], bad);
    assert.notDeepEqual(fragmentProblems("folder", null), []);
    assert.deepEqual(fragmentProblems(README, "# Anything\n\nProse.\n"), []);
  });
});

describe("T-20 · the check of a branch", () => {
  test("T-20 · a branch that writes CHANGELOG.md without adding a release fails; with a fragment instead, it passes", () => {
    const edited = `${OLD}\n- A line added by hand.\n`;
    const p = check({ changed: ["CHANGELOG.md"], changelog: edited, baseChangelog: OLD });
    assert.equal(p.length, 1);
    assert.match(p[0], /T-20 · this branch changes CHANGELOG\.md and adds no release/);
    assert.deepEqual(
      check({
        changed: [`${DIR}/1-a-thing.md`],
        changelog: OLD,
        baseChangelog: OLD,
        fragments: [frag("1-a-thing.md")],
      }),
      [],
    );
  });

  test("T-20 · a branch that adds a release and leaves a fragment or «Not released yet» behind fails", () => {
    const left = check({
      changed: ["CHANGELOG.md"],
      changelog: NEW,
      baseChangelog: OLD,
      fragments: [frag(README, "# x\n"), frag("1-a-thing.md")],
    });
    assert.equal(left.length, 1);
    assert.match(
      left[0],
      /adds the release «2026-12-05 \(fifty-first\)».*leaves this fragment behind/,
    );
    assert.match(left[0], /changelog\/1-a-thing\.md/);
    const unreleased = NEW.replace(HEAD, () => `${HEAD}\n## Not released yet\n\n- One.\n`);
    const kept = check({ changed: ["CHANGELOG.md"], changelog: unreleased, baseChangelog: OLD });
    assert.equal(kept.length, 1);
    assert.match(kept[0], /keeps «## Not released yet»/);
    assert.deepEqual(
      check({
        changed: ["CHANGELOG.md", `${DIR}/1-a-thing.md`],
        changelog: NEW,
        baseChangelog: OLD,
      }),
      [],
    );
  });

  test("T-20 · a release whose «Needs:» the server's updater would show cut fails (task 242)", () => {
    const needs = (body) => `${HEAD}\n${RELEASE("2026-12-05 (fifty-first)", body)}`;
    const said = (body) =>
      check({ changed: ["CHANGELOG.md"], changelog: needs(body), baseChangelog: OLD });
    const after = "\n\nWhat it brings:\n- **New**:\n  - this.\n";

    // Whole: the next part's title ends it, and a colon inside a line or under a bullet does not.
    for (const whole of [
      `Needs:\n- The server: first.\n- Then:  the rest\n  in this order:\n  - the desktop.${after}`,
      "Needs:\n- The server.\n\nFor him to look at:\n- The trash.\n\nWhat it brings:\n- New.\n",
    ])
      assert.deepEqual(said(whole), [], whole);

    // Its first line, a later one, and a line that goes on from the one above.
    for (const cut of ["- In this order:\n  the server.", "- The server.\n- The apps:\n  - one."])
      assert.match(said(`Needs:\n${cut}${after}`).join("\n"), /ends in a colon at the margin/, cut);
    assert.match(
      said(`Needs:\n- The server.\nand after it:\n- the apps.${after}`).join("\n"),
      /«and after it:»/,
    );
    const long = `Needs:\n- ${"a".repeat(UPDATER_MAX)}.${after}`;
    assert.match(said(long).join("\n"), /shows the first 6000/);

    // Only the newest is read, and only one with a server; a fragment's need is refused before the release.
    assert.deepEqual(needsCut(`${NEW}\n${RELEASE("2026-11-01 (first)", "Needs:\n- So:\n")}`), []);
    assert.deepEqual(needsCut("## 2026-12-05 (x) — Boni desktop 0.4.1\n\nNeeds:\n- So:\n"), []);
    assert.match(
      fragmentProblems("1-a.md", "- One:\n  - this.\n\nNeeds:\n- The apps:\n  - one.\n").join("\n"),
      /^changelog\/1-a\.md: line 5: «- The apps:»[^\n]*$/,
    );
  });

  test("T-20 · the check cuts «Needs:» where the updater does (task 242)", () => {
    const updater = readFileSync(join(ROOT, "apps/server/updater/boni-update.py"), "utf8");
    assert.ok(updater.includes(`re.search(r"${UPDATER_NEEDS}", body, re.M | re.S)`));
    assert.ok(updater.includes(`needs.group(1).strip()[:${UPDATER_MAX}]`));
  });

  test("T-20 · a malformed fragment fails the branch that adds or changes it, and only that branch", () => {
    const bad = frag("1-a-thing.md", "# Heading\n");
    const mine = check({
      changed: [`${DIR}/1-a-thing.md`],
      changelog: OLD,
      baseChangelog: OLD,
      fragments: [bad],
    });
    assert.equal(mine.length, 1);
    assert.match(mine[0], /T-20 · changelog\/1-a-thing\.md: line 1/);
    // A fragment already on main is not this branch's (main passed its own check when it came in).
    assert.deepEqual(
      check({ changed: ["src/app.ts"], changelog: OLD, baseChangelog: OLD, fragments: [bad] }),
      [],
    );
    // Without a base (no main to compare with) every fragment is judged, and nothing about releases.
    assert.equal(
      check({ changed: null, changelog: NEW, baseChangelog: "", fragments: [bad] }).length,
      1,
    );
    assert.deepEqual(
      check({ changed: null, changelog: NEW, baseChangelog: "", fragments: [frag("1-a.md")] }),
      [],
    );
  });

  test("T-20 · main itself and a branch cut before the check, with no changelog/ at all, pass", () => {
    assert.deepEqual(check({ changed: [], changelog: OLD, baseChangelog: OLD }), []);
    assert.deepEqual(
      check({ changed: ["src/app.ts"], changelog: OLD, baseChangelog: OLD, fragments: [] }),
      [],
    );
  });
});

describe("T-20 · collecting at the release", () => {
  const unreleased = OLD.replace(
    HEAD,
    () =>
      `${HEAD}\n## Not released yet\n\nWhat it brings so far (needs both apps):\n- **Older** (task 0): in the file.\n  Two lines.\n`,
  );
  const heading =
    "2026-12-05 (fifty-first) — server 0.8.2 · Boni desktop 0.4.2 · Boni Calendar desktop 0.8.9";
  const fragments = [
    frag("2-second.md", "- Second.\n\nNeeds:\n- A store migration: a backup first.\n"),
    frag("1-first.md", "- First.\n  - nested.\n"),
  ];

  test("T-20 · the entry goes first, with «Not released yet»'s bullets, then the fragments in the order given", () => {
    const out = collect(unreleased, fragments, heading);
    assert.equal(
      out,
      `${HEAD}\n## ${heading}\n\nNeeds:\n- A store migration: a backup first.\n\nWhat it brings:\n- **Older** (task 0): in the file.\n  Two lines.\n- Second.\n- First.\n  - nested.\n\n${RELEASE("2026-11-30 (fiftieth)")}`,
    );
    assert.equal(newestRelease(out), "2026-12-05 (fifty-first)");
    assert.deepEqual(unreleasedProse(unreleased), ["What it brings so far (needs both apps):"]);
    // What the release's branch then is: CHANGELOG.md with the new release, the fragments gone. It passes.
    assert.deepEqual(
      check({
        changed: ["CHANGELOG.md", `${DIR}/1-first.md`, `${DIR}/2-second.md`],
        changelog: out,
        baseChangelog: unreleased,
        fragments: [frag(README, "# x\n")],
      }),
      [],
    );
  });

  test("T-20 · CI's version check still reads the last release's desktop versions from CHANGELOG.md's first mention", () => {
    const out = collect(OLD, fragments, heading);
    // ci.yml: grep -oEm1 "$3 [0-9]+\.[0-9]+\.[0-9]+" CHANGELOG.md
    assert.equal(/Boni desktop ([0-9]+\.[0-9]+\.[0-9]+)/.exec(out)?.[1], "0.4.2");
    assert.equal(/Boni Calendar desktop ([0-9]+\.[0-9]+\.[0-9]+)/.exec(out)?.[1], "0.8.9");
  });

  test("T-20 · refuses a heading without its day and name, one the file has, and a malformed fragment", () => {
    assert.throws(
      () => collect(OLD, fragments, "fifty-first — server 0.8.2"),
      /starts with the day/,
    );
    assert.throws(
      () => collect(OLD, fragments, "2026-11-30 (fiftieth) — server 0.8.2"),
      /already has/,
    );
    assert.throws(() => collect(OLD, [frag("1-a.md", "prose\n")], heading), /1-a\.md: line 1/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The script as `make check` and the release run it, in invented repositories.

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
function write(dir, file, text) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}
function commit(dir, msg, at) {
  git(dir, "add", "-A");
  const env = { ...ENV, GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at };
  const r = run(dir, "git", ["commit", "-q", "-m", msg], env);
  assert.equal(r.status, 0, r.out);
}
let n = 0;
function repo() {
  const dir = join(TMP, `r${n++}`);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Ejemplo");
  git(dir, "config", "user.email", "ejemplo@example.com");
  write(dir, "CHANGELOG.md", OLD);
  write(dir, `${DIR}/${README}`, "# Changelog fragments\n");
  commit(dir, "start", "2026-12-01T10:00:00Z");
  return dir;
}

describe("T-20 · the script on a branch", () => {
  test("T-20 · refuses a branch that edits CHANGELOG.md, passes it with a fragment instead", () => {
    const dir = repo();
    git(dir, "checkout", "-q", "-b", "work");
    write(dir, "CHANGELOG.md", `${OLD}\n- By hand.\n`);
    const r = run(dir, "node", [SCRIPT]);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /T-20 · this branch changes CHANGELOG\.md/);
    git(dir, "checkout", "-q", "main", "--", "CHANGELOG.md");
    write(dir, `${DIR}/1-a-thing.md`, OK);
    assert.equal(run(dir, "node", [SCRIPT]).status, 0);
  });

  test("T-20 · collect writes the entry in the order the fragments merged, removes them, and the branch passes", () => {
    const dir = repo();
    write(dir, `${DIR}/9-merged-first.md`, "- Merged first.\n");
    commit(dir, "#1", "2026-12-02T10:00:00Z");
    write(dir, `${DIR}/1-merged-second.md`, "- Merged second.\n");
    commit(dir, "#2", "2026-12-03T10:00:00Z");
    git(dir, "checkout", "-q", "-b", "release");
    // The Node image is looked at too, and stops nothing (T-24; a tag alone is said without asking the registry).
    write(dir, "box/Dockerfile", "FROM node:24-alpine\n");
    git(dir, "add", "-A");
    const heading = "2026-12-05 (fifty-first) — server 0.8.2";
    const r = run(dir, "node", [SCRIPT, "collect", heading]);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /box\/Dockerfile: .*T-24/);
    const out = readFileSync(join(dir, "CHANGELOG.md"), "utf8");
    assert.ok(out.includes("What it brings:\n- Merged first.\n- Merged second.\n"), out);
    assert.ok(!existsSync(join(dir, DIR, "9-merged-first.md")));
    assert.ok(existsSync(join(dir, DIR, README)));
    assert.equal(run(dir, "node", [SCRIPT]).status, 0);
    // A fragment merged after the release was written is left behind: the release's branch fails until it is in.
    write(dir, `${DIR}/3-late.md`, "- Late.\n");
    const late = run(dir, "node", [SCRIPT]);
    assert.equal(late.status, 1, late.out);
    assert.match(late.out, /leaves this fragment behind/);
  });
});
