/**
 * The git side of three working rules: no commit on `main` (T-14), no commit, merge commit or push of a tree that
 * `make check` did not pass (T-15), and no commit made or pushed whose author, committer or message holds what T-17
 * keeps out of the tree (a real address instead of GitHub's «noreply» one, the owner's name, a secret; task 190). `make check` calls `begin` before its first step and `passed` after its last: when
 * nothing changed in between, it keeps a stamp named by the tree of the worktree as it was checked (tracked and
 * untracked files that are not ignored), in the git directory every worktree shares. The hooks in
 * `scripts/git-hooks/` call this file: a commit is let through when the tree it records has a stamp, a push when the
 * tree of every branch it sends has one. `install` points git at those hooks (`make setup` and `pnpm install` run it).
 * Exit 3 is a decided «no»; any other failure of this file lets the commit through, said loudly (`run.sh`).
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { COMMIT_EMAIL, commitProblems, loadHashes, SAMPLE_DOMAIN } from "./counts.mjs";

/** The exit code of a decided «no»; `run.sh` turns any other failure into a warning that lets git go on. */
export const REFUSED = 3;
export const HOOKS_PATH = "scripts/git-hooks";
const STAMPS = "boni-checked";
const DAY = 24 * 60 * 60 * 1000;

function git(args, cwd, env = process.env, input = undefined) {
  return execFileSync("git", args, {
    cwd,
    env,
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

/** Whether a git command succeeds (`cat-file -e`: whether this clone has an object). */
function gitOk(args, cwd) {
  try {
    git(args, cwd);
    return true;
  } catch {
    return false;
  }
}

function gitDir(cwd) {
  return resolve(cwd, git(["rev-parse", "--git-dir"], cwd));
}

function stampDir(cwd) {
  return join(resolve(cwd, git(["rev-parse", "--git-common-dir"], cwd)), STAMPS);
}

/**
 * The tree of the worktree as it is on disk: every file git would take with `git add -A` (tracked, changed or not,
 * and untracked unless ignored), written through a copy of the index so the real one is left as it was.
 */
export function worktreeTree(cwd) {
  const top = git(["rev-parse", "--show-toplevel"], cwd);
  const index = join(gitDir(cwd), "index");
  const copy = join(gitDir(cwd), `boni-check-index-${process.pid}`);
  try {
    if (existsSync(index)) copyFileSync(index, copy);
    const env = { ...process.env, GIT_INDEX_FILE: copy };
    git(["add", "-A"], top, env);
    return git(["write-tree"], top, env);
  } finally {
    rmSync(copy, { force: true });
  }
}

export function isStamped(cwd, tree) {
  return existsSync(join(stampDir(cwd), tree));
}

/** The paths that differ between two trees, at most `max` of them. */
function differ(cwd, a, b, max = 12) {
  const lines = git(["diff-tree", "-r", "--name-status", a, b], cwd).split("\n").filter(Boolean);
  const more = lines.length > max ? [`… and ${lines.length - max} more`] : [];
  return [...lines.slice(0, max), ...more].map((l) => `    ${l.replace("\t", " ")}`).join("\n");
}

function runFile(cwd, run) {
  return join(gitDir(cwd), `boni-check-run-${run}`);
}

/** Before `make check`'s first step: the tree it is about to check, kept under this run's id. */
export function begin(cwd, run) {
  const dir = gitDir(cwd);
  for (const f of readdirSync(dir)) {
    if (!f.startsWith("boni-check-run-")) continue;
    const p = join(dir, f);
    if (Date.now() - statSync(p).mtimeMs > DAY) rmSync(p, { force: true });
  }
  const tree = worktreeTree(cwd);
  writeFileSync(runFile(cwd, run), tree);
  return tree;
}

/**
 * After `make check`'s last step: when the worktree is still the tree `begin` saw, that tree gets its stamp. Returns
 * what to print; it never fails, so a stamp that could not be kept costs a new check, not a red `make check`.
 */
export function passed(cwd, run) {
  const file = runFile(cwd, run);
  if (!existsSync(file))
    return `boni: no tree was recorded when this make check began; nothing stamped (T-15)`;
  const before = readFileSync(file, "utf8").trim();
  rmSync(file, { force: true });
  const now = worktreeTree(cwd);
  if (now !== before) {
    return [
      "boni: files changed while make check ran, so no commit can rely on this run (T-15). Changed:",
      differ(cwd, before, now),
      "Run make check again once nothing is being edited.",
    ].join("\n");
  }
  const dir = stampDir(cwd);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (Date.now() - statSync(p).mtimeMs > 30 * DAY) rmSync(p, { force: true });
  }
  writeFileSync(join(dir, now), "");
  return `boni: make check passed on tree ${now.slice(0, 12)}; a commit of exactly these files may go (T-15)`;
}

const BRANCH_FIRST = [
  "boni: refused, no commits on main in this repository (T-14).",
  "Make a branch first and commit there; your changes come with it:",
  "    git switch -c <task-branch>",
  "then make check && git commit && git push, and a PR.",
].join("\n");

/** Why the commit about to be made (the tree of the index git is committing) has no check, and what to do. */
function notChecked(cwd, tree, merge) {
  const how = merge
    ? "The merge is in place but not committed (git merge --abort undoes it). Check the merged files, then commit:\n    make check && git commit --no-edit"
    : "Run the check on exactly what you commit:\n    make check && git commit … && git push";
  let why = "make check has not passed on the content of this commit.";
  const disk = worktreeTree(cwd);
  if (disk !== tree && isStamped(cwd, disk)) {
    why =
      "make check passed on the files as they are in the worktree, but this commit is not all of them (unstaged " +
      "changes or untracked files the check included). Differences (status of the worktree against the commit):\n" +
      differ(cwd, tree, disk) +
      "\nStage them (git add -A) to commit what was checked, or remove them and run make check again.";
  }
  return `boni: refused (T-15). ${why}\n${how}`;
}

/** How to set the address T-17 asks for, said in a refusal. */
const NOREPLY_HOW = [
  "Commit with the account's GitHub «noreply» address, in this clone (every worktree shares it):",
  `    git config user.email "$(gh api user --jq '"\\(.id)+\\(.login)@users.noreply.github.com"')"`,
].join("\n");

/** A commit about to be made: its author's and committer's addresses are GitHub «noreply» ones (T-17). */
export function identityDecision(cwd, env = process.env) {
  const bad = [];
  for (const role of ["AUTHOR", "COMMITTER"]) {
    const ident = git(["var", `GIT_${role}_IDENT`], cwd, env);
    const address = /<([^>]*)>/.exec(ident)?.[1] ?? "";
    if (
      !COMMIT_EMAIL.test(address) &&
      !SAMPLE_DOMAIN.test(address.toLowerCase().split("@")[1] ?? "")
    )
      bad.push(role.toLowerCase());
  }
  if (!bad.length) return null;
  return `boni: refused (T-17), the ${bad.join(" and ")}'s address is not a GitHub «noreply» one: a pushed commit keeps it in public for good.\n${NOREPLY_HOW}`;
}

/** The decision of a pre-commit or pre-merge-commit hook: null to let git go on, or why not. */
export function commitDecision(cwd, env = process.env, merge = false) {
  const identity = identityDecision(cwd, env);
  if (identity) return identity;
  let branch = null;
  try {
    branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd, env);
  } catch {
    // detached HEAD: a rebase stopped on a commit, or a checkout of a commit; not main
  }
  if (branch === "main") return BRANCH_FIRST;
  const tree = git(["write-tree"], cwd, env);
  if (isStamped(cwd, tree)) return null;
  return notChecked(cwd, tree, merge);
}

/**
 * The decision of a pre-push hook, from the lines git gives it on stdin (`<local ref> <local sha> <remote ref>
 * <remote sha>`): every branch it sends must be a tree `make check` passed. A rebase, a cherry-pick or a revert make
 * commits without running a hook; this is where they are caught.
 */
export function pushDecision(cwd, stdin, hashes = loadHashes()) {
  const missing = [];
  const leaks = [];
  for (const line of stdin.split("\n")) {
    const [localRef, sha, remoteRef, remoteSha] = line.trim().split(/\s+/);
    if (!sha || /^0+$/.test(sha) || !remoteRef?.startsWith("refs/heads/")) continue;
    const tree = git(["rev-parse", `${sha}^{tree}`], cwd);
    if (!isStamped(cwd, tree)) missing.push(`    ${localRef} → ${remoteRef} (${sha.slice(0, 12)})`);
    // The commits this push makes public (T-17): the new ones of the branch, never what a remote already has (main
    // merged into the branch brings main's own commits, GitHub's merges among them). A remote commit this clone has
    // not fetched (a force push from elsewhere) leaves only the second bound, never no check at all.
    const known =
      remoteSha &&
      !/^0+$/.test(remoteSha) &&
      gitOk(["cat-file", "-e", `${remoteSha}^{commit}`], cwd);
    const range = known ? [`${remoteSha}..${sha}`] : [sha];
    for (const c of git(["rev-list", ...range, "--not", "--remotes"], cwd)
      .split("\n")
      .filter(Boolean))
      leaks.push(
        ...commitProblems(git(["cat-file", "-p", c], cwd), hashes, `commit ${c.slice(0, 12)}`),
      );
  }
  if (leaks.length)
    return [
      "boni: refused (T-17), what this push would make public for good holds what the repo keeps out:",
      ...leaks.map((l) => `    ${l}`),
      "Rewrite those commits (an address: git rebase -x 'git commit --amend --no-edit --reset-author'), then push.",
      NOREPLY_HOW,
    ].join("\n");
  if (missing.length === 0) return null;
  return [
    "boni: refused (T-15), make check has not passed on what this push sends:",
    ...missing,
    "A rebase, cherry-pick or revert makes commits no check saw. Check the branch as it is, then push:",
    "    make check && git push",
  ].join("\n");
}

/** Points this clone's git at the versioned hooks; the setting is shared by every worktree of the clone. */
export function install(cwd) {
  let current = "";
  try {
    if (git(["rev-parse", "--is-inside-work-tree"], cwd) !== "true") return null;
  } catch {
    return null; // not a git checkout (a Docker build, a tarball): nothing to install
  }
  try {
    current = git(["config", "--get", "core.hooksPath"], cwd);
  } catch {
    // not set
  }
  if (current === HOOKS_PATH) return null;
  git(["config", "core.hooksPath", HOOKS_PATH], cwd);
  return `boni: git hooks on (core.hooksPath = ${HOOKS_PATH}${current ? `, was ${current}` : ""}): T-14, T-15`;
}

function main() {
  const [cmd, arg] = process.argv.slice(2);
  const cwd = process.cwd();
  if (cmd === "install") {
    try {
      const said = install(cwd);
      if (said) console.log(said);
    } catch (e) {
      console.error(
        `boni: WARNING: could not install the git hooks (${e.message}); run make setup again`,
      );
    }
    return;
  }
  if (cmd === "begin") {
    begin(cwd, arg);
    return;
  }
  if (cmd === "passed") {
    console.log(passed(cwd, arg));
    return;
  }
  let refusal;
  if (cmd === "pre-commit") refusal = commitDecision(cwd);
  else if (cmd === "pre-merge-commit") refusal = commitDecision(cwd, process.env, true);
  else if (cmd === "pre-push") refusal = pushDecision(cwd, readFileSync(0, "utf8"));
  else throw new Error(`unknown command ${cmd}`);
  if (refusal) {
    console.error(refusal);
    process.exit(REFUSED);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
