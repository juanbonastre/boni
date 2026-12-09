/**
 * The hooks that hold T-14 (no commit on main), T-15 (no commit or push of code make check did not pass), T-17 (no
 * commit made or pushed with a real address, the owner's name or a secret in it) and T-18 (Playwright only through
 * make). The git cases run real git in invented repositories under the system's temporary
 * folder, with this checkout's `scripts/git-hooks/`; the Claude Code cases feed the hook what a Bash tool call gives it.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { refusal } from "./claude-hook.mjs";

const ROOT = join(import.meta.dirname, "..");
const HOOKS = join(ROOT, "scripts/git-hooks");
const RULES = join(ROOT, "scripts/commit-rules.mjs");
const HOOK = join(ROOT, "scripts/claude-hook.mjs");
const TMP = mkdtempSync(join(tmpdir(), "boni-hooks-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

// git as the hooks see it, with nothing of this machine's or of a calling git's settings
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
Object.assign(ENV, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });

let n = 0;
function run(cwd, cmd, args, { env = ENV, input } = {}) {
  const r = spawnSync(cmd, args, { cwd, env, input, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const git = (cwd, ...args) => run(cwd, "git", args);
const ok = (r) => {
  assert.equal(r.status, 0, r.out);
  return r;
};

/** An invented repository with one file, its hooks this checkout's, on a branch (main unless said). */
function repo(hooksPath = HOOKS, branch = "main") {
  const dir = join(TMP, `r${n++}`);
  mkdirSync(dir);
  ok(git(dir, "init", "-q", "-b", branch));
  ok(git(dir, "config", "user.name", "Ejemplo"));
  ok(git(dir, "config", "user.email", "ejemplo@example.com"));
  ok(git(dir, "config", "core.hooksPath", hooksPath));
  writeFileSync(join(dir, "a.txt"), "a\n");
  ok(git(dir, "add", "-A"));
  return dir;
}

/** What `make check` does around its steps when they all pass. */
let runs = 0;
function check(dir) {
  const id = `t${runs++}`;
  ok(run(dir, "node", [RULES, "begin", id]));
  return ok(run(dir, "node", [RULES, "passed", id])).out;
}

/** A repository with a first commit, on branch `work`. */
function started() {
  const dir = repo(HOOKS, "work");
  check(dir);
  ok(git(dir, "commit", "-qm", "first"));
  return dir;
}

describe("T-14 · no commit on main", () => {
  test("T-14 · a commit on main is refused, even of checked code, and says to make a branch first", () => {
    const dir = repo();
    check(dir);
    const r = git(dir, "commit", "-qm", "on main");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /no commits on main/);
    assert.match(r.out, /git switch -c/);
    ok(git(dir, "switch", "-qc", "task"));
    ok(git(dir, "commit", "-qm", "on a branch"));
  });

  test("T-14 · a merge commit on main is refused too", () => {
    const dir = started();
    ok(git(dir, "switch", "-qc", "side"));
    writeFileSync(join(dir, "b.txt"), "b\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", "side"));
    ok(git(dir, "switch", "-qc", "main", "work"));
    const r = git(dir, "merge", "--no-ff", "--no-edit", "side");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /no commits on main/);
  });
});

describe("T-15 · no commit or push of code make check did not pass", () => {
  test("T-15 · a commit is refused until make check passed on that content, then it goes", () => {
    const dir = repo(HOOKS, "task");
    const r = git(dir, "commit", "-qm", "unchecked");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /make check has not passed on the content of this commit/);
    assert.match(r.out, /make check && git commit/);
    assert.match(check(dir), /make check passed on tree/);
    ok(git(dir, "commit", "-qm", "checked"));
  });

  test("T-15 · git commit --amend of the same tree goes without a new check; a changed one does not", () => {
    const dir = started();
    ok(git(dir, "commit", "-q", "--amend", "-m", "first, reworded"));
    writeFileSync(join(dir, "a.txt"), "changed\n");
    ok(git(dir, "add", "-A"));
    assert.notEqual(git(dir, "commit", "-q", "--amend", "--no-edit").status, 0);
  });

  test("T-15 · a check that saw an untracked file covers only a commit that has it", () => {
    const dir = started();
    writeFileSync(join(dir, "a.txt"), "two\n");
    writeFileSync(join(dir, "new.txt"), "a test needs me\n");
    ok(git(dir, "add", "a.txt"));
    check(dir);
    const r = git(dir, "commit", "-qm", "without the new file");
    assert.notEqual(r.status, 0);
    assert.match(
      r.out,
      /passed on the files as they are in the worktree, but this commit is not all of them/,
    );
    assert.match(r.out, /new\.txt/);
    ok(git(dir, "add", "-A"));
    ok(git(dir, "commit", "-qm", "with it, no second check"));
  });

  test("T-15 · unstaged changes the check saw make a commit of the staged part alone refused", () => {
    const dir = started();
    writeFileSync(join(dir, "a.txt"), "staged\n");
    ok(git(dir, "add", "a.txt"));
    writeFileSync(join(dir, "a.txt"), "staged, then edited\n");
    check(dir);
    assert.notEqual(git(dir, "commit", "-qm", "staged part").status, 0);
    ok(git(dir, "commit", "-qam", "what was checked"));
  });

  test("T-15 · files changed while make check ran: nothing is stamped", () => {
    const dir = started();
    writeFileSync(join(dir, "a.txt"), "before\n");
    ok(run(dir, "node", [RULES, "begin", "edited"]));
    writeFileSync(join(dir, "a.txt"), "edited during the check\n");
    const said = ok(run(dir, "node", [RULES, "passed", "edited"])).out;
    assert.match(said, /files changed while make check ran/);
    assert.match(said, /a\.txt/);
    assert.notEqual(git(dir, "commit", "-qam", "edited").status, 0);
  });

  test("T-15 · a merge commit needs a check of the merged tree: the refused merge stays in place to check and commit", () => {
    const dir = started();
    ok(git(dir, "switch", "-qc", "side"));
    writeFileSync(join(dir, "b.txt"), "b\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", "side"));
    ok(git(dir, "switch", "-q", "work"));
    writeFileSync(join(dir, "c.txt"), "c\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", "c"));
    const r = git(dir, "merge", "--no-edit", "side");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /make check && git commit --no-edit/);
    assert.ok(existsSync(join(dir, "b.txt")), "the merged files are in the worktree");
    check(dir);
    ok(git(dir, "commit", "-q", "--no-edit"));
  });

  test("T-15 · a rebase makes commits no hook sees; the push of them is refused until make check", () => {
    const dir = started();
    const remote = join(TMP, `remote${n++}.git`);
    ok(git(TMP, "init", "-q", "--bare", remote));
    ok(git(dir, "remote", "add", "origin", remote));
    ok(git(dir, "push", "-q", "origin", "work"));
    ok(git(dir, "switch", "-qc", "topic"));
    writeFileSync(join(dir, "t.txt"), "t\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", "topic"));
    ok(git(dir, "switch", "-q", "work"));
    writeFileSync(join(dir, "w.txt"), "w\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", "work moves"));
    ok(git(dir, "switch", "-q", "topic"));
    ok(git(dir, "rebase", "-q", "work"));
    const r = git(dir, "push", "-q", "origin", "topic");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /make check has not passed on what this push sends/);
    assert.match(r.out, /refs\/heads\/topic/);
    check(dir);
    ok(git(dir, "push", "-q", "origin", "topic"));
    ok(git(dir, "push", "-q", "origin", "--delete", "topic"));
  });

  test("T-14, T-15 · a fresh worktree of a clone has the hooks without anyone installing them", () => {
    const dir = started();
    const wt = join(TMP, `wt${n++}`);
    ok(git(dir, "worktree", "add", "-q", "-b", "fresh", wt));
    writeFileSync(join(wt, "x.txt"), "x\n");
    ok(git(wt, "add", "-A"));
    assert.match(git(wt, "commit", "-qm", "x").out, /make check has not passed/);
    check(wt);
    ok(git(wt, "commit", "-qm", "x"));
  });
});

describe("T-17 · no commit made or pushed with a real address, the owner's name or a secret in it", () => {
  // Invented, joined at run time so that none of them stands whole in this file.
  const REAL = ["ejemplo.persona", "correo.es"].join("@");
  const NOREPLY = ["12345+ejemplana", "users.noreply.github.com"].join("@");
  const ACCESS = ["AK", "IA", "Q".repeat(16)].join("");

  /** A started repository with a bare remote it pushed its first commit to. */
  function pushed() {
    const dir = started();
    const remote = join(TMP, `remote${n++}.git`);
    ok(git(TMP, "init", "-q", "--bare", remote));
    ok(git(dir, "remote", "add", "origin", remote));
    ok(git(dir, "push", "-q", "origin", "work"));
    return dir;
  }

  test("T-17 · a commit by a real address is refused saying how to set the noreply one; a noreply one goes", () => {
    const dir = repo(HOOKS, "work");
    ok(git(dir, "config", "user.email", REAL));
    check(dir);
    const r = git(dir, "commit", "-qm", "first");
    assert.notEqual(r.status, 0);
    assert.match(
      r.out,
      /refused \(T-17\), the author and committer's address is not a GitHub «noreply» one/,
    );
    assert.match(r.out, /git config user\.email/);
    assert.ok(!r.out.includes(REAL), "the refusal never says the address");
    ok(git(dir, "config", "user.email", NOREPLY));
    ok(git(dir, "commit", "-qm", "first"));
  });

  test("T-17 · the push of a commit made round the hooks with a real address is refused, and goes once rewritten", () => {
    const dir = pushed();
    writeFileSync(join(dir, "b.txt"), "b\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(
      git(dir, "-c", "core.hooksPath=/dev/null", "-c", `user.email=${REAL}`, "commit", "-qm", "b"),
    );
    const r = git(dir, "push", "-q", "origin", "work");
    assert.notEqual(r.status, 0);
    assert.match(r.out, /commit [0-9a-f]{12}: its author's address is not a GitHub «noreply» one/);
    assert.ok(!r.out.includes(REAL));
    ok(git(dir, "config", "user.email", NOREPLY));
    ok(git(dir, "commit", "-q", "--amend", "--no-edit", "--reset-author"));
    ok(git(dir, "push", "-q", "origin", "work"));
  });

  test("T-17 · the push of a commit whose message holds a secret is refused, showing four characters of it", () => {
    const dir = pushed();
    writeFileSync(join(dir, "c.txt"), "c\n");
    ok(git(dir, "add", "-A"));
    check(dir);
    ok(git(dir, "commit", "-qm", `c\n\nthe key is ${ACCESS}`));
    const r = git(dir, "push", "-q", "origin", "work");
    assert.notEqual(r.status, 0);
    assert.match(
      r.out,
      /its message holds «secret» «AKIA…» \(20 characters\) at line 3, column 12/,
    );
    assert.ok(!r.out.includes(ACCESS));
  });

  test("T-17 · the remote's own history is not judged again: only the commits a push adds", () => {
    const dir = pushed();
    ok(git(dir, "config", "user.email", REAL));
    // The first commit, already on the remote, keeps its sample address; nothing new is pushed.
    ok(git(dir, "push", "-q", "origin", "work"));
  });

  test("T-17 · a remote's commits merged into the branch are not judged again, as main's are after a merge of main", () => {
    const dir = pushed();
    // Another branch of the remote holds a commit by a real address (as main holds GitHub's merges).
    ok(git(dir, "checkout", "-q", "-b", "other"));
    writeFileSync(join(dir, "d.txt"), "d\n");
    ok(git(dir, "add", "-A"));
    ok(
      git(dir, "-c", "core.hooksPath=/dev/null", "-c", `user.email=${REAL}`, "commit", "-qm", "d"),
    );
    ok(git(dir, "push", "-q", "--no-verify", "origin", "other"));
    ok(git(dir, "checkout", "-q", "work"));
    ok(git(dir, "merge", "-q", "--ff-only", "other"));
    check(dir);
    ok(git(dir, "push", "-q", "origin", "work"));
  });
});

describe("T-14, T-15 · a hook that cannot run lets git go on, loudly", () => {
  /** A copy of the hooks next to a rules file of our own. */
  function hooksWith(rules) {
    const dir = join(TMP, `hooks${n++}`);
    mkdirSync(join(dir, "git-hooks"), { recursive: true });
    for (const f of ["run.sh", "pre-commit", "pre-merge-commit", "pre-push"]) {
      copyFileSync(join(HOOKS, f), join(dir, "git-hooks", f));
    }
    if (rules !== null) writeFileSync(join(dir, "commit-rules.mjs"), rules);
    return join(dir, "git-hooks");
  }

  test("T-14, T-15 · a rules file that crashes: the commit goes, with a warning", () => {
    const dir = repo(hooksWith('throw new Error("broken on purpose");\n'));
    const r = ok(git(dir, "commit", "-qm", "on main, unchecked"));
    assert.match(r.out, /WARNING: the git hook pre-commit failed \(exit 1\).*UNCHECKED/);
  });

  test("T-14, T-15 · a rules file that is missing: the commit goes, with a warning", () => {
    const dir = repo(hooksWith(null));
    assert.match(ok(git(dir, "commit", "-qm", "x")).out, /WARNING.*UNCHECKED/);
  });

  test("T-14, T-15 · run.sh missing: the commit goes, with a warning", () => {
    const hooks = hooksWith("");
    rmSync(join(hooks, "run.sh"));
    const dir = repo(hooks);
    assert.match(ok(git(dir, "commit", "-qm", "x")).out, /WARNING: .*run\.sh is missing/);
  });

  test("T-14, T-15 · no node on PATH: the commit goes, with a warning", () => {
    const dir = repo();
    const bin = join(TMP, `bin${n++}`);
    mkdirSync(bin);
    for (const tool of ["git", "sh", "dirname"]) {
      const at = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
      symlinkSync(at, join(bin, tool));
    }
    const r = run(dir, "git", ["commit", "-qm", "x"], { env: { ...ENV, PATH: bin } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /needs node, which is not on PATH/);
  });
});

describe("T-14, T-15 · installed without anyone remembering", () => {
  test("T-14, T-15 · install points the clone at scripts/git-hooks once, and outside git does nothing", () => {
    const dir = repo();
    ok(git(dir, "config", "--unset", "core.hooksPath"));
    assert.match(
      ok(run(dir, "node", [RULES, "install"])).out,
      /core\.hooksPath = scripts\/git-hooks/,
    );
    assert.equal(ok(git(dir, "config", "--get", "core.hooksPath")).out.trim(), "scripts/git-hooks");
    assert.equal(ok(run(dir, "node", [RULES, "install"])).out, "");
    const plain = join(TMP, `plain${n++}`);
    mkdirSync(plain);
    assert.equal(ok(run(plain, "node", [RULES, "install"])).out, "");
  });

  test("T-14, T-15 · make setup and pnpm install install them; make check stamps around all its steps", () => {
    const make = readFileSync(join(ROOT, "Makefile"), "utf8");
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.match(pkg.scripts.prepare, /commit-rules\.mjs install/);
    assert.match(/^setup:.*\n((?:\t.*\n)+)/m.exec(make)?.[1] ?? "", /commit-rules\.mjs install/);
    const steps = (/^check:.*\n((?:\t.*\n)+)/m.exec(make)?.[1] ?? "").trim().split("\n");
    assert.match(steps[0], /commit-rules\.mjs begin \$\$PPID/);
    assert.match(steps.at(-1), /commit-rules\.mjs passed \$\$PPID/);
    assert.ok(existsSync(join(ROOT, "scripts/git-hooks/pre-commit")));
  });
});

describe("T-18 · Playwright only through make, and no way round the git hooks (Claude Code hook)", () => {
  test("T-18 · a direct Playwright call is refused, however it is written, with the make target to use", () => {
    const cases = {
      "pnpm exec playwright test -c playwright.boni.config.ts e2e-boni/inbox.spec.ts":
        'make e2e-boni ARGS="e2e-boni/inbox.spec.ts"',
      "npx playwright test": "make e2e",
      "cd apps/boni-web && npx -y @playwright/test test": "make e2e",
      "FOO=1 pnpm exec playwright test -c playwright.boni.config.ts": "make e2e-boni",
      "env -u ANTHROPIC_BASE_URL pnpm playwright test --config=playwright.calendar-desktop.config.ts":
        "make e2e-calendar-desktop",
      "./node_modules/.bin/playwright test": "make e2e",
      "node node_modules/@playwright/test/cli.js test": "make e2e",
      "sh -c 'pnpm exec playwright test'": "make e2e",
      "echo $(npx playwright test)": "make e2e",
      "pnpm e2e": "make e2e",
      "pnpm run e2e": "make e2e",
      "timeout 600 xvfb-run -a pnpm exec playwright test -c playwright.boni-desktop.config.ts":
        "make e2e-boni-desktop",
      "node scripts/queue.mjs -- pnpm exec playwright test -c playwright.boni.config.ts":
        "make e2e-boni",
      "pnpm --filter @boni/boni-web exec playwright test": "make e2e",
      "git status && pnpm exec playwright test -g 'Aceptar' 2>&1 | tail -20": "make e2e",
    };
    for (const [command, target] of Object.entries(cases)) {
      const why = refusal(command);
      assert.ok(why, `not refused: ${command}`);
      assert.match(why, /^Refused \(T-18\)/, command);
      assert.ok(why.includes(target), `${command} → ${why}`);
    }
  });

  test("T-18 · make, reading a report and the word in a text, a file name or a here-document are let through", () => {
    for (const command of [
      "make e2e-boni",
      'make e2e-boni ARGS="e2e-boni/inbox.spec.ts"',
      "env -u ANTHROPIC_BASE_URL make check",
      "grep -rn playwright e2e-boni | head",
      "cat playwright.boni.config.ts",
      "pnpm exec playwright show-report",
      'git commit -m "say: pnpm exec playwright test"',
      'gh pr create --title t --body "npx playwright test --no-verify"',
      "cat > body.md <<'EOF'\npnpm exec playwright test\ngit commit --no-verify\nEOF\ngh pr create --body-file body.md",
      "make check && git commit -m x && git push",
    ]) {
      assert.equal(refusal(command), null, command);
    }
  });

  test("T-14, T-15 · the ways round the git hooks are refused", () => {
    for (const command of [
      "git commit --no-verify -m x",
      "git commit -nm x",
      "git commit -am x -n",
      "git merge --no-verif side",
      "git push --no-verify",
      "git -c core.hooksPath=/dev/null commit -m x",
      "git config core.hooksPath .git/hooks",
      "git config --unset core.hooksPath",
      "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x",
      "touch ../.git/boni-checked/0123abcd",
      "echo > .git/boni-checked/0123abcd",
      "node scripts/commit-rules.mjs passed 1",
      "bash -lc 'git commit --no-verify -m x'",
    ]) {
      assert.match(refusal(command) ?? "", /^Refused \(T-1[45]/, command);
    }
    for (const command of [
      "git commit -m -n",
      "git commit --message --no-verify-is-just-a-message",
      "git config --get core.hooksPath",
      "git config core.hooksPath",
      "git push -n origin task",
      "ls .git/boni-checked",
      "node scripts/commit-rules.mjs install",
    ]) {
      assert.equal(refusal(command), null, command);
    }
  });

  test("T-18 · the hook as Claude Code runs it: exit 2 with the reason, 0 when allowed, 1 (lets it through) when it breaks", () => {
    const call = (command, tool = "Bash") =>
      JSON.stringify({
        session_id: "s-ejemplo",
        transcript_path: "/tmp/ejemplo.jsonl",
        cwd: ROOT,
        permission_mode: "auto",
        hook_event_name: "PreToolUse",
        tool_name: tool,
        tool_input: { command, description: "Run tests" },
        tool_use_id: "toolu_ejemplo",
      });
    const refused = run(ROOT, "node", [HOOK], { input: call("pnpm exec playwright test") });
    assert.equal(refused.status, 2);
    assert.match(refused.out, /Refused \(T-18\)/);
    const allowed = run(ROOT, "node", [HOOK], { input: call("make e2e-boni") });
    assert.equal(allowed.status, 0);
    assert.equal(allowed.out, "");
    assert.equal(run(ROOT, "node", [HOOK], { input: call("x", "Edit") }).status, 0);
    const broken = run(ROOT, "node", [HOOK], { input: "not json" });
    assert.equal(broken.status, 1);
    assert.match(broken.out, /WARNING/);
  });

  test("T-18 · the repo's Claude Code settings run the hook before every Bash call", () => {
    const settings = JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8"));
    const entry = settings.hooks.PreToolUse.find((h) => h.matcher === "Bash");
    const command = entry.hooks[0].command;
    assert.match(command, /\$CLAUDE_PROJECT_DIR\/scripts\/claude-hook\.mjs/);
    assert.ok(existsSync(join(ROOT, "scripts/claude-hook.mjs")));
  });

  test("T-17 · a commit made by a session carries no link to that session", () => {
    const settings = JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8"));
    assert.equal(
      settings.attribution?.sessionUrl,
      false,
      "attribution.sessionUrl is false: the history is public, and the link opens only for the owner",
    );
  });
});
