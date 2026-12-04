#!/usr/bin/env node
/**
 * The method's check (docs/principios.md, T-19; the method's practices M-37 to M-39; task 194). `docs/method.md`
 * records this repository's side of the method: which commit of it, the last audit, the way-of-working files and the
 * «Changes» log. `pnpm lint` runs this (so `make check` and CI's `check` do), and it reads only files of this
 * repository, never the method's folder. It refuses a branch that changes a way-of-working file without a new line
 * under «Changes» naming it, and a branch that adds a release to `CHANGELOG.md` whose audit «Last audit:» does not
 * name. A branch is judged against its merge-base with main, so on main itself (or a branch cut before this check)
 * nothing that is already there is held against anyone. `--report` prints what it looked at.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const METHOD_FILE = "docs/method.md";
export const CHANGELOG = "CHANGELOG.md";
export const HEADINGS = ["Does not apply", "Way-of-working files", "Changes", "Last audit"];
/** A «Changes» line: date · project|method · files · sentence (and ` · sent <commit>` once sent to the method). */
const LINE = /^- (\d{4}-\d{2}-\d{2}) · (project|method) · ([^·]+?) · (.+)$/;
const LAST_AUDIT =
  /^Last audit: (\d{4}-\d{2}-\d{2}) · method (\w+) · release (.+?) · (\d+) done, (\d+) partly, (\d+) missing, (\d+) does not apply$/m;

// ---------------------------------------------------------------------------------------------------------------
// Reading docs/method.md and CHANGELOG.md.

/** The text under a `## <name>` heading, to the next `## `; null without the heading. */
export function section(text, name) {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.trim() === `## ${name}`);
  if (at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  return lines.slice(at + 1, end < 0 ? undefined : end).join("\n");
}

/** The way-of-working globs: every `quoted` entry of the bullets under «Way-of-working files». */
export function watchedGlobs(text) {
  const body = section(text, "Way-of-working files") ?? "";
  const out = [];
  let inBullet = false;
  for (const l of body.split("\n")) {
    if (l.startsWith("- ")) inBullet = true;
    else if (!l.startsWith("  ")) inBullet = false;
    if (inBullet) for (const m of l.matchAll(/`([^`]+)`/g)) out.push(m[1]);
  }
  return out;
}

/** The bullet lines under «Changes» (a comment's lines are not bullets: they are indented or inside `<!-- -->`). */
export function changeLines(text) {
  const body = (section(text, "Changes") ?? "").replace(/<!--[\s\S]*?-->/g, "");
  return body.split("\n").filter((l) => l.startsWith("- "));
}

/** A «Changes» line's parts, or null when it does not have the shape. */
export function parseLine(line) {
  const m = LINE.exec(line);
  if (!m) return null;
  const files = m[3]
    .split(",")
    .map((f) => f.trim().replace(/^`|`$/g, ""))
    .filter(Boolean);
  return { date: m[1], kind: m[2], files, sentence: m[4], sent: /· sent \w+\s*$/.test(line) };
}

/** The «Last audit:» line's parts, or null. */
export function lastAudit(text) {
  const m = LAST_AUDIT.exec(text);
  return m ? { date: m[1], method: m[2], release: m[3].trim() } : null;
}

/** The newest release of CHANGELOG.md: its heading's text before « — » (`2026-12-03 (fifty-second)`), or null. */
export function newestRelease(changelog) {
  const m = /^## (\d{4}-\d{2}-\d{2}[^\n—]*?)\s*(?:—|$)/m.exec(changelog ?? "");
  return m ? m[1].trim() : null;
}

/** Whether a path matches an entry: the path itself, a folder ending in `/`, or a glob (`*` in a name, `**` any). */
export function matches(entry, path) {
  if (entry === path) return true;
  if (entry.endsWith("/")) return path.startsWith(entry);
  if (!entry.includes("*")) return false;
  const re = entry
    .split(/(\*\*\/?|\*)/)
    .map((p) =>
      p.startsWith("**") ? ".*" : p === "*" ? "[^/]*" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${re}$`).test(path);
}

// ---------------------------------------------------------------------------------------------------------------
// The check, on texts and lists only (the tests call it directly).

/**
 * What does not hold, as sentences a session can act on without reading anything else.
 * `text`/`baseText`: docs/method.md now and at the merge-base (null when absent); `changed`: the paths the branch
 * changed since the merge-base (null: no base to compare with); `changelog`/`baseChangelog` likewise; `today`.
 */
export function check({
  text,
  baseText = null,
  changed = null,
  changelog = "",
  baseChangelog = "",
  today,
}) {
  if (text == null)
    return [
      `T-19 · ${METHOD_FILE} is missing: it records this repository's side of the method (M-37).`,
    ];
  const problems = [];
  // M-37: the file's shape, which the method's facts and this check read.
  if (!/^Method: \S+ at \w+/m.test(text))
    problems.push(
      `T-19 · ${METHOD_FILE} needs its line «Method: <name> at <commit> (set up YYYY-MM-DD)» (M-37).`,
    );
  const audit = lastAudit(text);
  if (!audit)
    problems.push(
      `T-19 · ${METHOD_FILE} needs its line «Last audit: YYYY-MM-DD · method <commit> · release <newest heading of ${CHANGELOG}> · n done, n partly, n missing, n does not apply» (M-37).`,
    );
  for (const h of HEADINGS)
    if (section(text, h) == null)
      problems.push(`T-19 · ${METHOD_FILE} needs its heading «## ${h}» (M-37).`);
  if (changed == null) return problems;

  // Lines this branch added under «Changes»: each must have the shape.
  const before = new Set(baseText == null ? [] : changeLines(baseText));
  const added = changeLines(text).filter((l) => !before.has(l));
  const parsed = [];
  for (const l of added) {
    const p = parseLine(l);
    if (p) parsed.push(p);
    else
      problems.push(
        `T-19 · this line under «## Changes» in ${METHOD_FILE} does not have the shape «- YYYY-MM-DD · project|method · <files, comma-separated> · <one sentence>»:\n    ${l}`,
      );
  }

  // M-38: every way-of-working file the branch changed is named by a line it added.
  const globs = [
    ...new Set([...watchedGlobs(text), ...(baseText == null ? [] : watchedGlobs(baseText))]),
  ];
  const watched = changed.filter((f) => globs.some((g) => matches(g, f)));
  const owed = watched.filter((f) => !parsed.some((p) => p.files.some((e) => matches(e, f))));
  if (owed.length)
    problems.push(
      [
        `T-19 · M-38 · this branch changes the way of working, and no line it added under «## Changes» in ${METHOD_FILE} names ${owed.length > 1 ? "these files" : "this file"}:`,
        ...owed.map((f) => `    ${f}`),
        `  Add a line at the end of «## Changes» in ${METHOD_FILE} (newest last), in this shape:`,
        `    - ${today} · project · ${owed.join(", ")} · <one sentence: what changed>`,
        "  `project`: it only makes sense in this repository. `method`: the next project should have it too; then the",
        "  sentence says the rule and, after a semicolon, why (the incident), with no personal detail. When in doubt,",
        "  `method`. A folder ending in `/` covers every file under it. Then run `make check` again.",
      ].join("\n"),
    );

  // M-39: a branch that adds a release to CHANGELOG.md records that release's audit.
  const release = newestRelease(changelog);
  if (release && release !== newestRelease(baseChangelog) && audit && audit.release !== release)
    problems.push(
      [
        `T-19 · M-39 · this branch adds the release «${release}» to ${CHANGELOG}, and «Last audit:» in ${METHOD_FILE} names «${audit.release}».`,
        "  Record this release's audit first: run the method's facts (its `reference/facts.sh`, at this repository's",
        "  root), reopen the rows that the «Changes» lines since the last audit touch and the rows not «done», replace",
        `  the table under «## Last audit», and change the line to:`,
        `    Last audit: ${today} · method <the method's commit> · release ${release} · n done, n partly, n missing, n does not apply`,
        "  The method's `procedures/audit.md` says how («Release audit»); its folder is cloned beside the main checkout.",
      ].join("\n"),
    );
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------
// Reading git: the merge-base with main and what the branch changed since it, the working tree included.

function git(root, ...args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * The commit a branch is judged against: its merge-base with main, the newest of the candidates that exist
 * (`METHOD_BASE`, CI's `origin/<base ref>`, `origin/main`, `main`), so a stale `origin/main` beside a fresh `main`
 * (or the other way) does not count main's own changes as the branch's. Null when none exists.
 */
export function baseOf(root, env = process.env) {
  const refs = [
    env.METHOD_BASE,
    env.GITHUB_BASE_REF && `origin/${env.GITHUB_BASE_REF}`,
    "origin/main",
    "main",
  ];
  // During a merge not yet committed (make check runs before the merge commit, T-15), the branch is the merge being
  // made: `git merge-base <ref> HEAD MERGE_HEAD` is the base of <ref> and that merge, so main's own changes brought
  // in by it are not counted as the branch's.
  const tips = git(root, "rev-parse", "--verify", "-q", "MERGE_HEAD")
    ? ["HEAD", "MERGE_HEAD"]
    : ["HEAD"];
  let best = null;
  for (const ref of refs) {
    if (!ref || !git(root, "rev-parse", "--verify", "-q", `${ref}^{commit}`)) continue;
    const mb = git(root, "merge-base", ref, ...tips);
    if (!mb) continue;
    if (!best || git(root, "merge-base", "--is-ancestor", best, mb) != null) best = mb;
  }
  return best;
}

/** The paths changed since `base`: commits, staged and unstaged edits, deletions, renames' both sides, new files. */
export function changedSince(root, base) {
  const tracked = git(root, "diff", "--name-only", "--no-renames", base) ?? "";
  const fresh = git(root, "ls-files", "--others", "--exclude-standard") ?? "";
  return [...new Set([...tracked.split("\n"), ...fresh.split("\n")].filter(Boolean))].sort();
}

/** Everything the check needs, read from the repository at `root`. */
export function readRepo(root, env = process.env) {
  const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : null);
  const base = baseOf(root, env);
  const atBase = (f) => (base ? git(root, "show", `${base}:${f}`) : null);
  return {
    base,
    text: read(METHOD_FILE),
    baseText: atBase(METHOD_FILE),
    changed: base ? changedSince(root, base) : null,
    changelog: read(CHANGELOG) ?? "",
    baseChangelog: atBase(CHANGELOG) ?? "",
    today: new Date().toISOString().slice(0, 10),
  };
}

function main(argv) {
  const root = git(process.cwd(), "rev-parse", "--show-toplevel") ?? process.cwd();
  const repo = readRepo(root);
  const problems = check(repo);
  // CI on a pull request must see its base: without it the check of M-38 and M-39 would pass unseen.
  if (!repo.base && process.env.GITHUB_BASE_REF)
    problems.push(
      `T-19 · no merge-base with origin/${process.env.GITHUB_BASE_REF}: CI's checkout needs main's history (fetch-depth: 0).`,
    );
  if (argv.includes("--report")) {
    const text = repo.text ?? "";
    const globs = watchedGlobs(text);
    const watched = (repo.changed ?? []).filter((f) => globs.some((g) => matches(g, f)));
    const unsent = changeLines(text)
      .map(parseLine)
      .filter((p) => p && p.kind === "method" && !p.sent);
    console.log(`way-of-working files: ${globs.join(" ")}`);
    console.log(
      repo.base ? `merge-base: ${repo.base}` : "merge-base: none (no main to compare with)",
    );
    console.log(`changed on this branch: ${watched.length ? watched.join(", ") : "none of them"}`);
    console.log(
      `last audit: ${lastAudit(text)?.release ?? "none"}; newest release: ${newestRelease(repo.changelog)}`,
    );
    console.log(`«method» lines not sent to the method yet: ${unsent.length}`);
    if (!problems.length) console.log("no change without its line");
  }
  if (!repo.base && !process.env.GITHUB_BASE_REF && !argv.includes("--report"))
    console.log("method: no main to compare with, so only docs/method.md's shape was checked");
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
