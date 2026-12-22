#!/usr/bin/env node
/**
 * Builds the public repository's single commit from a commit of `main`, in a folder outside the checkout, and checks
 * it (docs/principios.md, T-22; task 190): a fresh git repository with one commit of exactly that tree (the same tree
 * id), a neutral author and committer with the account's GitHub «noreply» address, the branch `main` and no other
 * ref, no reflog. Then: its structure, its commit's metadata against T-17 (`commitProblems`), the T-16/T-17 counts
 * of the copy by its own `scripts/counts.mjs` with every kind looked for and the owner's data (his quoted sentences
 * included) at zero, a secret scanner (betterleaks, in Docker with no network, by its image's digest, over the commit
 * and the tracked files; the findings known not to be secrets are listed in `scripts/secrets-known.txt`), and the
 * marker a reader would see: `#NNN` references to pull requests of the old repository. Nothing is pushed: what goes
 * to GitHub is the owner's word, step by step (task 190's «Pasos del cambio»).
 *
 *   node scripts/clean-repo.mjs --out <folder> [--commit origin/main] [--email <noreply>] [--name Boni]
 *                               [--message Boni] [--docker <path>] [--make-check]
 *   node scripts/clean-repo.mjs --check <folder>   (checks a copy already built)
 *
 * Exit 0: built and every check passed; 1: a check found something; 2: a check could not run (no Docker, or the
 * scanner's image is not on this machine: it is never pulled from here).
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BIOME, COMMIT_EMAIL, commitProblems, loadHashes, privatePath } from "./counts.mjs";
import { ROOT } from "./map.mjs";

/** The author's and committer's name when none is given: the project's, nobody's. */
export const NAME = "Boni";
/** The commit's message when none is given. */
export const MESSAGE = "Boni";

/**
 * Git with nothing of this machine's configuration: no global or system config (no user, signing key, template,
 * hooks or aliases of the laptop leak into the copy), and the identity only from what is passed.
 */
function git(cwd, args, { env = {}, input } = {}) {
  return execFileSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 1 << 28,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      LANG: "C",
      ...env,
    },
  }).trim();
}

/** Is `inner` inside `outer` (or the same folder)? */
const inside = (inner, outer) => {
  const rel = relative(outer, inner);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** The account's «noreply» address, read from GitHub (`gh api user`, read-only). */
export function noreplyOfAccount() {
  const out = execFileSync("gh", ["api", "user", "--jq", '"\\(.id)+\\(.login)"'], {
    encoding: "utf8",
  }).trim();
  return `${out}@users.noreply.github.com`;
}

/**
 * Builds the copy: `source` (a git checkout) at `commit`, into `out` (absent or empty, outside the checkout and its
 * clone). Returns `{ sha, tree, identity }`. The date is the source commit's own, so the same commit, identity and
 * message always give the same commit id.
 */
export function build({
  source = ROOT,
  commit = "origin/main",
  out,
  email,
  name = NAME,
  message = MESSAGE,
}) {
  if (!out) throw new Error("--out <folder> is needed");
  if (!email || !COMMIT_EMAIL.test(email))
    throw new Error(
      "the address must be a GitHub «noreply» one (<id>+<login>@users.noreply.github.com)",
    );
  const target = resolve(out);
  const common = resolve(source, git(source, ["rev-parse", "--git-common-dir"]));
  const top = realpathSync(source);
  for (const forbidden of [top, dirname(common)])
    if (inside(existsSync(target) ? realpathSync(target) : target, forbidden))
      throw new Error(`${target} is inside the checkout or its clone: give a folder outside it`);
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);
  mkdirSync(target, { recursive: true });

  const sha = git(source, ["rev-parse", "--verify", `${commit}^{commit}`]);
  const tree = git(source, ["rev-parse", `${sha}^{tree}`]);
  const date = git(source, ["log", "-1", "--format=%cI", sha]);
  // The tree as git keeps it, files only: no .git, nothing untracked or ignored of the checkout.
  const tar = spawnSync("git", ["archive", "--format=tar", sha], {
    cwd: source,
    maxBuffer: 1 << 30,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  if (tar.status !== 0) throw new Error(`git archive failed: ${tar.stderr}`);
  const untar = spawnSync("tar", ["-x", "-C", target], { input: tar.stdout, maxBuffer: 1 << 30 });
  if (untar.status !== 0) throw new Error(`tar failed: ${untar.stderr}`);

  git(target, ["init", "--quiet", "--initial-branch=main", "--template="]);
  git(target, ["config", "core.logAllRefUpdates", "false"]);
  // Every file the archive gave, ignored ones included: a tracked file can match .gitignore.
  git(target, ["add", "--all", "--force", "."]);
  const identity = {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  };
  git(target, ["-c", "commit.gpgsign=false", "commit", "--quiet", "--no-verify", "-m", message], {
    env: identity,
  });
  git(target, ["reflog", "expire", "--expire=now", "--all"]);
  git(target, ["gc", "--quiet", "--prune=now"]);
  return { sha, tree, identity: `${name} <${email}>`, date };
}

/**
 * The copy's shape: one commit with no parent on `main`, no other ref, no reflog, no object outside that commit,
 * the tree `tree` (when given), author and committer `identity` (when given). Sentences, empty when all is well.
 */
export function structureProblems(dir, { tree, identity } = {}) {
  const problems = [];
  const refs = git(dir, ["for-each-ref", "--format=%(refname)"]).split("\n").filter(Boolean);
  if (refs.join(" ") !== "refs/heads/main")
    problems.push(`refs: ${refs.join(", ") || "none"}, not refs/heads/main alone`);
  const commits = git(dir, ["rev-list", "--all"]).split("\n").filter(Boolean);
  if (commits.length !== 1) problems.push(`${commits.length} commits, not one`);
  const head = git(dir, ["cat-file", "-p", "HEAD"]);
  if (/^parent /m.test(head)) problems.push("the commit has a parent");
  if (tree && git(dir, ["rev-parse", "HEAD^{tree}"]) !== tree)
    problems.push("its tree is not the source commit's tree");
  if (identity)
    for (const role of ["author", "committer"])
      if (git(dir, ["log", "-1", `--format=%${role[0]}n <%${role[0]}e>`]) !== identity)
        problems.push(`its ${role} is not ${identity}`);
  const reflogs = join(git(dir, ["rev-parse", "--absolute-git-dir"]), "logs");
  if (
    existsSync(reflogs) &&
    readdirSync(reflogs, { recursive: true }).some((f) => {
      const s = statSync(join(reflogs, String(f)));
      return s.isFile() && s.size > 0;
    })
  )
    problems.push("a reflog remains");
  const loose = git(dir, ["fsck", "--unreachable", "--no-reflogs", "--no-progress"]);
  if (loose) problems.push(`objects outside the commit: ${loose.split("\n").length}`);
  for (const extra of ["refs/stash", "refs/notes"])
    if (git(dir, ["for-each-ref", extra])) problems.push(`${extra} exists`);
  return problems;
}

/** A reference to a pull request by number, as written in this repo's texts (`#599`, `(#600)`, `#584, #586`). */
export const PR_REF = /(?<![\w&#/-])#\d{2,4}(?![\w;])/g;

/**
 * How many `#NNN` references there are, per file of the copy's texts. (The owner's quoted sentences, the other
 * marker a reader would see, are a kind of T-17's counts now, held at 0 by the copy's own `scripts/counts.mjs`.)
 */
export function markers(dir) {
  const refs = new Map();
  for (const file of git(dir, [
    "ls-files",
    "--",
    "*.md",
    "*.mjs",
    "*.ts",
    "*.tsx",
    "*.cjs",
    "*.kt",
    "*.kts",
    "*.yml",
  ])
    .split("\n")
    .filter(Boolean)) {
    const text = readFileSync(join(dir, file), "utf8");
    // CSS colours (`#123`) are not references: only Markdown and the comments of code count, roughly.
    const r = file.endsWith(".md") ? (text.match(PR_REF) ?? []).length : 0;
    if (r) refs.set(file, r);
  }
  return { refs };
}

const total = (m) => [...m.values()].reduce((a, b) => a + b, 0);
const top = (m, n = 8) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([f, k]) => `${f} ${k}`)
    .join(", ");

/** The scanner's exit code when it finds something, so that 1, its exit on an error, means it did not run. */
const LEAKS_EXIT = 3;

/**
 * The secret scanner's image: betterleaks v1.10.1, the stable release on 2026-12-04, by its digest, so that the image
 * run is exactly the one examined; the script never pulls it (`docker pull` of this name, by hand, if it is missing).
 */
export const BETTERLEAKS_IMAGE =
  "ghcr.io/betterleaks/betterleaks@sha256:f345c1ac502abc51ec334c3d815ad18a79fb1509555fc4496b2cb88e760681b3";

/** The scanner's rules, in the copy: its default rules less the values that are not secrets here. */
export const BETTERLEAKS_CONFIG = ".betterleaks.toml";

/** The findings known not to be secrets, in the copy: `<rule> <file> <at most n> <why>`, one a line. */
export const KNOWN_FINDINGS = "scripts/secrets-known.txt";

/**
 * The container's limits: no network, a read-only root, no capabilities, no new privileges, and a `/tmp` in memory
 * that runs nothing (git needs one). Its user is the one running this script, never root (nobody when that is root),
 * so that it reads the copy as its owner does and git trusts the folder. The scanned folder is the only mount,
 * read-only; the config is given with `-c`, never loaded from the folder on its own; `--validation` (which calls live
 * APIs) is never passed.
 */
export function sandbox(uid = process.getuid?.() ?? 65534, gid = process.getgid?.() ?? 65534) {
  const user = uid === 0 ? "65534:65534" : `${uid}:${gid}`;
  return [
    "--rm",
    "--pull",
    "never",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--user",
    user,
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,nodev,size=512m",
  ];
}

/** The known findings of a `secrets-known.txt`: `Map<"rule file", at most n>`; `#` starts a comment line. */
export function knownFindings(text) {
  const known = new Map();
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const [rule, file, n] = t.split(/\s+/);
    if (!rule || !file || !/^\d+$/.test(n ?? ""))
      throw new Error(`${KNOWN_FINDINGS}: not «<rule> <file> <n> <why>»: ${t}`);
    known.set(`${rule} ${file}`, Number(n));
  }
  return known;
}

/**
 * The findings the known list does not explain: every finding of a rule and file whose count is over the list's (or
 * not in it), so that a new one in a file with known findings is still seen, wherever its lines have moved.
 */
export function unexplained(findings, known) {
  const by = new Map();
  for (const f of findings) {
    const k = `${f.rule} ${f.file}`;
    by.set(k, [...(by.get(k) ?? []), f]);
  }
  return [...by].flatMap(([k, fs]) => (fs.length > (known.get(k) ?? 0) ? fs : []));
}

/**
 * The secret scanner: betterleaks, in Docker under `sandbox()`, over the commit (the patch of a commit with no parent is
 * the whole tree) and over the tracked files alone, exported from git to a folder of their own (never the copy's
 * folder, where `make check` puts `node_modules`). Each scan: `{ scan, status: "clean" | "found" | "not run", findings:
 * [{ rule, file, line }], known, text }`: `findings` are the ones the copy's `KNOWN_FINDINGS` does not explain,
 * `known` how many it does, `text` why it did not run. A finding never carries what it matched (`--redact`, and only
 * the rule, file and line are read).
 */
export function betterleaks(dir, { docker = "docker", image = BETTERLEAKS_IMAGE } = {}) {
  const notRun = (text) => [
    { scan: "commit and tree", status: "not run", findings: [], known: 0, text },
  ];
  const inspect = spawnSync(docker, ["image", "inspect", "--format", "{{.Id}}", image], {
    encoding: "utf8",
  });
  if (inspect.error) return notRun(`${docker} is not on PATH (${inspect.error.code})`);
  if (inspect.status !== 0)
    return notRun(
      `the image is not on this machine (docker pull ${image}):\n${`${inspect.stderr}`.trim()}`,
    );
  if (!existsSync(join(dir, BETTERLEAKS_CONFIG)))
    return notRun(`the copy has no ${BETTERLEAKS_CONFIG}, the scanner's rules`);
  const knownPath = join(dir, KNOWN_FINDINGS);
  const known = existsSync(knownPath) ? knownFindings(readFileSync(knownPath, "utf8")) : new Map();
  const work = mkdtempSync(join(tmpdir(), "boni-betterleaks-"));
  try {
    const tree = join(work, "tree");
    mkdirSync(tree);
    execFileSync("sh", ["-c", 'git -C "$1" archive HEAD | tar -x -C "$2"', "sh", dir, tree]);
    return [
      ["commit", "git", dir],
      ["tree", "dir", tree],
    ].map(([scan, command, base]) => {
      const r = spawnSync(
        docker,
        [
          "run",
          ...sandbox(),
          "-v",
          `${base}:/repo:ro`,
          image,
          command,
          "/repo",
          "--no-banner",
          "--no-color",
          "--redact",
          "--exit-code",
          String(LEAKS_EXIT),
          "-c",
          `/repo/${BETTERLEAKS_CONFIG}`,
          "-f",
          "json",
          "-r",
          "-",
        ],
        { encoding: "utf8", maxBuffer: 1 << 28 },
      );
      let found = null;
      try {
        found = JSON.parse(r.stdout);
      } catch {
        // no report: the scanner did not get as far as writing one
      }
      const ran = Array.isArray(found) && (r.status === 0 || r.status === LEAKS_EXIT);
      const all = (ran ? found : []).map((f) => ({
        rule: f.RuleID,
        file: `${f.File}`.replace(/^\/repo\//, ""),
        line: f.StartLine,
      }));
      const left = unexplained(all, known);
      return {
        scan,
        status: !ran ? "not run" : left.length ? "found" : "clean",
        findings: left,
        known: all.length - left.length,
        text: ran
          ? ""
          : `exit ${r.status}${r.error ? ` (${r.error.code})` : ""}: ${`${r.stderr ?? ""}`.trim().slice(-2000)}`,
      };
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * The copy's own `scripts/counts.mjs`, run in it. The copy has no `node_modules`, so the counts that Biome gives (T-26)
 * run with the Biome of `source`, the clone the copy was made from; the private hashes are that clone's too.
 */
export function runCounts(dir, { source = ROOT, args = [] } = {}) {
  return spawnSync("node", ["scripts/counts.mjs", ...args], {
    cwd: dir,
    env: {
      ...process.env,
      BONI_COUNTS_PRIVATE: privatePath(process.env, source),
      BONI_COUNTS_BIOME: join(source, BIOME),
    },
    encoding: "utf8",
  });
}

/** Every check of a built copy, printed; returns the exit code (0, 1 found something, 2 something could not run). */
export function checkCopy(dir, { tree, identity, docker, makeCheck, source = ROOT } = {}) {
  let found = 0;
  let notRun = 0;
  const say = (ok, what) => {
    console.log(`${ok === null ? "NOT RUN" : ok ? "ok     " : "FOUND  "} ${what}`);
    if (ok === false) found++;
    if (ok === null) notRun++;
  };

  const shape = structureProblems(dir, { tree, identity });
  say(
    shape.length === 0,
    `structure: one commit on main, no other ref or reflog${shape.length ? `: ${shape.join("; ")}` : ""}`,
  );

  const privateFile = privatePath(process.env, source);
  const env = { ...process.env, BONI_COUNTS_PRIVATE: privateFile };
  const hashes = loadHashes(env);
  if (hashes.notLooked.size)
    say(
      null,
      `the owner's ${[...hashes.notLooked].join(" and ")}: their private hashes are not on this machine`,
    );
  const meta = commitProblems(git(dir, ["cat-file", "-p", "HEAD"]), hashes, "the commit");
  say(
    meta.length === 0,
    `the commit's author, committer and message (T-17)${meta.length ? `: ${meta.join("; ")}` : ""}`,
  );

  const counts = runCounts(dir, { source });
  say(
    counts.status === 0,
    `T-16/T-17/T-26 counts held by the copy's own scripts/counts.mjs${counts.status ? `:\n${counts.stderr}${counts.stdout}` : ""}`,
  );
  const report = runCounts(dir, { source, args: ["--report"] });
  const personal = /personal data and secrets: (\d+)/.exec(report.stdout)?.[1];
  const notLooked = /not looked for/.test(report.stdout);
  say(
    notLooked ? null : personal === "0",
    `the owner's data and secrets in the tree (T-17, every kind): ${personal ?? "?"}${notLooked ? " (some kinds not looked for)" : ""}`,
  );

  for (const r of betterleaks(dir, { docker }))
    say(
      r.status === "clean" ? true : r.status === "found" ? false : null,
      `secret scanner: betterleaks over the ${r.scan}: ${r.status}${
        r.status === "not run" ? `:\n${r.text}` : `, ${r.known} known (${KNOWN_FINDINGS})`
      }${
        r.status === "found"
          ? `, ${r.findings.length} not known:\n${r.findings.map((f) => `    ${f.rule} ${f.file}:${f.line}`).join("\n")}`
          : ""
      }`,
    );

  const { refs } = markers(dir);
  console.log(
    `info    #NNN references to pull requests in Markdown: ${total(refs)} in ${refs.size} files (${top(refs)})`,
  );

  if (makeCheck) {
    // The copy's own `make check`, inside this clone's queue (T-08): the copy's queue is its own, so the shared one
    // is held from outside for the whole run.
    const install = spawnSync("pnpm", ["install", "--frozen-lockfile"], {
      cwd: dir,
      stdio: "inherit",
    });
    say(install.status === 0, "pnpm install --frozen-lockfile in the copy");
    if (install.status === 0) {
      const r = spawnSync(
        "node",
        [join(source, "scripts/queue.mjs"), "--", "make", "-C", dir, "check"],
        {
          cwd: source,
          stdio: "inherit",
          env,
        },
      );
      say(r.status === 0, `make check in the copy (exit ${r.status})`);
    }
  }
  return found ? 1 : notRun ? 2 : 0;
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--make-check") o.makeCheck = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
  }
  return o;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2));
  try {
    if (o.check) {
      process.exit(checkCopy(resolve(o.check), { docker: o.docker, makeCheck: o.makeCheck }));
    }
    const email = o.email ?? noreplyOfAccount();
    const built = build({ commit: o.commit, out: o.out, email, name: o.name, message: o.message });
    console.log(
      `built  ${resolve(o.out)}: one commit of ${built.sha.slice(0, 12)}'s tree ${built.tree.slice(0, 12)}`,
    );
    console.log(`       author and committer «${built.identity}», date ${built.date}`);
    process.exit(
      checkCopy(resolve(o.out), {
        tree: built.tree,
        identity: built.identity,
        docker: o.docker,
        makeCheck: o.makeCheck,
      }),
    );
  } catch (e) {
    console.error(`clean-repo: ${e.message}`);
    process.exit(1);
  }
}
