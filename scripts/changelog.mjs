#!/usr/bin/env node
/**
 * Changelog fragments (docs/principios.md, T-20; task 198). A pull request leaves its line for the next release in a
 * file of its own under `changelog/`, never in `CHANGELOG.md`, so two branches never conflict on it and `main` is
 * merged into a branch only on a real conflict; the release collects every fragment into its entry and removes them.
 * `pnpm lint` runs the check (so `make check` and CI's `check` do). It refuses a branch that changes `CHANGELOG.md`
 * without adding a release heading, a branch that adds a release heading and leaves fragments (or «Not released
 * yet») behind, a release whose «Needs:» the server's updater would show cut, and a malformed fragment. Like T-19 (`scripts/method.mjs`, whose reading of git it reuses), a branch
 * is judged against its merge-base with main. `--report` lists the fragments in the order a release takes them;
 * `collect "<heading>"` writes the new release entry and removes the fragments (the `/release-prep` skill), and says
 * whether the server's Node image is behind (`node-image.mjs`, T-24), which stops nothing.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { baseOf, CHANGELOG, changedSince, newestRelease } from "./method.mjs";

export const DIR = "changelog";
/** The folder's own explanation, which is not a fragment. */
export const README = "README.md";
/** A fragment's name: the task's number (if it has one), words in lowercase joined by hyphens, `.md`. */
export const NAME = /^(?:(\d+)-)?[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
/** The part of CHANGELOG.md that branches wrote into before fragments; the next release folds it in, once. */
export const UNRELEASED = "Not released yet";
/** What a release writes, never a fragment: I-05 reads the first of these in CHANGELOG.md as the last release's. */
const VERSION = /\b(Boni desktop|Boni Calendar desktop) \d+\.\d+\.\d+/;
/** A release heading as `newestRelease` reads it: a day, then the release's name. */
const HEADING = /^\d{4}-\d{2}-\d{2} \([^)]+\)/;

/** How the server's updater reads an entry's «Needs:», and how much of it it shows (`boni-update.py`, `published`). */
export const UPDATER_NEEDS = String.raw`^Needs:\n(.*?)(?=^\S[^\n]*:\n|\Z)`;
export const UPDATER_MAX = 6000;
const cutsNeeds = (line) => /^\S.*:$/.test(line);

// ---------------------------------------------------------------------------------------------------------------
// Reading a fragment.

const CUT = (line) =>
  `«${line.slice(0, 60)}» ends in a colon at the margin: «Ajustes → Servidor» would show «Needs:» only up to it. End the line in another way, or break it elsewhere`;

/**
 * What the updater would cut of the newest release's «Needs:», as sentences; empty when nothing. It stops at the first
 * line at the margin that ends in a colon, meant for the title of the next part («What it brings:»): a bullet that ends
 * so, or a line with text just above, is no title. An entry with no server in its heading is not read by the updater.
 */
export function needsCut(changelog) {
  const lines = changelog.replace(/\r\n/g, "\n").split("\n");
  const from = lines.findIndex((l) => l.startsWith("## ") && HEADING.test(l.slice(3)));
  if (from < 0 || !/\bserver \d+\.\d+\.\d+\b/.test(lines[from])) return [];
  const next = lines.findIndex((l, i) => i > from && l.startsWith("## "));
  const entry = lines.slice(from + 1, next < 0 ? undefined : next);
  const needs = entry.indexOf("Needs:");
  if (needs < 0) return [];
  const body = entry.slice(needs + 1);
  const at = body.findIndex(cutsNeeds);
  const problems = [];
  if (at >= 0 && (/^[-*] /.test(body[at]) || (at > 0 && body[at - 1].trim() !== "")))
    problems.push(CUT(body[at]));
  const shown = body
    .slice(0, at < 0 ? undefined : at)
    .join("\n")
    .trim();
  if (shown.length > UPDATER_MAX)
    problems.push(
      `«Needs:» has ${shown.length} characters and «Ajustes → Servidor» shows the first ${UPDATER_MAX}`,
    );
  return problems;
}

/**
 * A fragment's parts: the blocks for «What it brings:» and for «Needs:», each a bullet with its indented lines, and
 * what is wrong with it (empty when nothing). The text is bullets (`- `), lines indented under a bullet, blank lines,
 * and at most one line `Needs:` after which only what each app needs follows.
 */
export function parseFragment(text) {
  const brings = [];
  const needs = [];
  const problems = [];
  let part = brings;
  let block = null;
  let sawNeeds = false;
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  lines.forEach((l, i) => {
    const at = `line ${i + 1}`;
    if (l.trim() === "") {
      if (block) block.push("");
    } else if (l === "Needs:") {
      if (sawNeeds) problems.push(`${at}: a second «Needs:»`);
      sawNeeds = true;
      part = needs;
      block = null;
    } else if (/^- \S/.test(l)) {
      block = [l];
      part.push(block);
      if (sawNeeds && cutsNeeds(l)) problems.push(`${at}: ${CUT(l)}`);
    } else if (/^ {2,}\S/.test(l) && block) block.push(l);
    else
      problems.push(
        `${at}: «${l.slice(0, 60)}» is not a bullet (\`- \`), a line indented under one, or «Needs:»`,
      );
    const v = VERSION.exec(l);
    if (v)
      problems.push(
        `${at}: names «${v[0]}»: the release writes the versions, once (I-05 reads the first one in ${CHANGELOG})`,
      );
  });
  const trim = (b) => {
    while (b.length && b[b.length - 1] === "") b.pop();
    return b.join("\n");
  };
  const out = { brings: brings.map(trim), needs: needs.map(trim), problems };
  if (!out.brings.length && !out.needs.length && !problems.length)
    problems.push("it has no bullet: a pull request with nothing to say leaves no fragment");
  if (sawNeeds && !out.needs.length) problems.push("«Needs:» with no bullet under it");
  return out;
}

/** What is wrong with a file of `changelog/` (its name, then its text), as sentences; empty when nothing. */
export function fragmentProblems(name, text) {
  if (name === README) return [];
  if (text == null)
    return [`${DIR}/${name}: only fragments (\`.md\` files) go in ${DIR}/, no folders`];
  const problems = [];
  if (!NAME.test(name))
    problems.push(
      `${DIR}/${name}: a fragment is named «<task>-<words>.md» in lowercase, as \`198-changelog-fragments.md\``,
    );
  for (const p of parseFragment(text).problems) problems.push(`${DIR}/${name}: ${p}`);
  return problems;
}

/** The fragments' names in `changelog/` (every entry but the README), sorted. */
export function fragmentNames(entries) {
  return entries.filter((e) => e !== README).sort();
}

// ---------------------------------------------------------------------------------------------------------------
// The check, on texts and lists only (the tests call it directly).

/**
 * What does not hold, as sentences a session can act on without reading anything else.
 * `changed`: the paths the branch changed since its merge-base (null: no base to compare with); `changelog` and
 * `baseChangelog`: CHANGELOG.md now and at the merge-base; `fragments`: `{ name, text }` for each entry of
 * `changelog/` (text null for a folder). Without a base, every fragment is judged and nothing else.
 */
export function check({ changed = null, changelog = "", baseChangelog = "", fragments = [] }) {
  const problems = [];
  const judged =
    changed == null
      ? fragments
      : fragments.filter((f) =>
          changed.some((c) => c === `${DIR}/${f.name}` || c.startsWith(`${DIR}/${f.name}/`)),
        );
  for (const f of judged)
    problems.push(...fragmentProblems(f.name, f.text).map((p) => `T-20 · ${p}`));
  if (changed == null) return problems;

  const release = newestRelease(changelog);
  const adds = release != null && release !== newestRelease(baseChangelog);
  if (!adds && changed.includes(CHANGELOG))
    problems.push(
      [
        `T-20 · this branch changes ${CHANGELOG} and adds no release to it: only a release writes there.`,
        `  Put this change's line for the next release in a fragment of its own, ${DIR}/<task>-<words>.md (its`,
        `  shape: ${DIR}/${README}), and leave ${CHANGELOG} as main has it: \`git checkout <merge-base> -- ${CHANGELOG}\`.`,
      ].join("\n"),
    );
  if (adds) {
    problems.push(...needsCut(changelog).map((p) => `T-20 · ${CHANGELOG}, «${release}»: ${p}`));
    const left = fragmentNames(fragments.map((f) => f.name));
    if (left.length)
      problems.push(
        [
          `T-20 · this branch adds the release «${release}» to ${CHANGELOG} and leaves ${left.length > 1 ? "these fragments" : "this fragment"} behind:`,
          ...left.map((f) => `    ${DIR}/${f}`),
          `  The release collects them: \`node scripts/changelog.mjs collect "<heading>"\` writes them into its entry`,
          "  and removes them (a fragment merged after the release was written goes in by hand, then is removed).",
        ].join("\n"),
      );
    if (/^## Not released yet\s*$/m.test(changelog))
      problems.push(
        `T-20 · this branch adds the release «${release}» and keeps «## ${UNRELEASED}» in ${CHANGELOG}: the release folds it into its entry (\`collect\` does).`,
      );
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------
// Collecting at the release.

/** The bullets of «## Not released yet» (from its first bullet to the next heading), or [] without it. */
export function unreleasedBlocks(changelog) {
  const lines = changelog.split("\n");
  const at = lines.findIndex((l) => l.trim() === `## ${UNRELEASED}`);
  if (at < 0) return [];
  const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  const body = lines.slice(at + 1, end < 0 ? undefined : end);
  const first = body.findIndex((l) => l.startsWith("- "));
  if (first < 0) return [];
  return [body.slice(first).join("\n").trimEnd()];
}

/** The lines of «## Not released yet» before its first bullet (what it said of the whole batch), blank ones out. */
export function unreleasedProse(changelog) {
  const lines = changelog.split("\n");
  const at = lines.findIndex((l) => l.trim() === `## ${UNRELEASED}`);
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (l.startsWith("- ") || l.startsWith("## ")) break;
    if (l.trim()) out.push(l);
  }
  return out;
}

/**
 * CHANGELOG.md with the new release entry: `heading` (`2026-12-05 (fifty-third) — server 0.8.129 · …`), then
 * «Needs:» with the fragments' needs and «What it brings:» with «Not released yet»'s bullets and the fragments' own,
 * in the order given. «Not released yet» leaves the file. Throws on a heading `newestRelease` would not read as the
 * newest, or one the file already has.
 */
export function collect(changelog, fragments, heading) {
  if (!HEADING.test(heading ?? ""))
    throw new Error(
      `the heading starts with the day and the release's name, as «2026-12-05 (fifty-third) — server 0.8.129»; got «${heading}»`,
    );
  const name = newestRelease(`## ${heading}`);
  if (changelog.split("\n").some((l) => l.startsWith("## ") && newestRelease(l) === name))
    throw new Error(`${CHANGELOG} already has the release «${name}»`);
  const parsed = fragments.map((f) => ({ ...f, ...parseFragment(f.text) }));
  const bad = parsed.flatMap((f) => fragmentProblems(f.name, f.text));
  if (bad.length) throw new Error(bad.join("\n"));

  const needs = parsed.flatMap((f) => f.needs);
  const brings = [...unreleasedBlocks(changelog), ...parsed.flatMap((f) => f.brings)];
  const entry = [
    `## ${heading}`,
    "",
    "Needs:",
    ...needs,
    "",
    "What it brings:",
    ...brings,
    "",
  ].join("\n");

  // Out with «Not released yet», then the entry before the first heading of a release.
  const lines = changelog.split("\n");
  const at = lines.findIndex((l) => l.trim() === `## ${UNRELEASED}`);
  if (at >= 0) {
    const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
    lines.splice(at, (end < 0 ? lines.length : end) - at);
  }
  const first = lines.findIndex((l) => l.startsWith("## "));
  const head = lines
    .slice(0, first < 0 ? lines.length : first)
    .join("\n")
    .trimEnd();
  const rest = first < 0 ? "" : lines.slice(first).join("\n");
  return `${head}\n\n${entry}${rest ? `\n${rest}` : ""}`.replace(/\n*$/, "\n");
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the repository.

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

/** Every entry of `changelog/` with its text (null for a folder). */
export function readFragments(root) {
  const dir = join(root, DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => {
      const p = join(dir, name);
      return { name, text: statSync(p).isDirectory() ? null : readFileSync(p, "utf8") };
    });
}

/**
 * The fragments in the order a release takes them: when each entered the history (its last addition, the merge of
 * its pull request on main), then by name; one not committed yet goes last.
 */
export function inOrder(root, fragments) {
  const when = new Map();
  const log =
    git(root, "log", "--diff-filter=A", "--format=@%ct", "--name-only", "--", `${DIR}/`) ?? "";
  let t = 0;
  for (const l of log.split("\n")) {
    if (l.startsWith("@")) t = Number(l.slice(1));
    else if (l.startsWith(`${DIR}/`) && !when.has(l.slice(DIR.length + 1)))
      when.set(l.slice(DIR.length + 1), t);
  }
  const key = (f) => when.get(f.name) ?? Number.POSITIVE_INFINITY;
  return fragments
    .filter((f) => f.name !== README)
    .sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name));
}

/** Everything the check needs, read from the repository at `root`. */
export function readRepo(root, env = process.env) {
  const base = baseOf(root, env);
  const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : "");
  return {
    base,
    changed: base ? changedSince(root, base) : null,
    changelog: read(CHANGELOG),
    baseChangelog: base ? (git(root, "show", `${base}:${CHANGELOG}`) ?? "") : "",
    fragments: readFragments(root),
  };
}

function main(argv) {
  const root = git(process.cwd(), "rev-parse", "--show-toplevel") ?? process.cwd();
  if (argv[0] === "collect") {
    const heading = argv[1];
    const fragments = inOrder(root, readFragments(root));
    const before = readFileSync(join(root, CHANGELOG), "utf8");
    const prose = unreleasedProse(before);
    let next;
    try {
      next = collect(before, fragments, heading);
    } catch (e) {
      console.error(`changelog: ${e.message}`);
      process.exit(1);
    }
    writeFileSync(join(root, CHANGELOG), next);
    for (const f of fragments) rmSync(join(root, DIR, f.name));
    console.log(
      `changelog: «${newestRelease(`## ${heading}`)}» written into ${CHANGELOG} from ${fragments.length} fragment(s), and they were removed.`,
    );
    console.log(
      "  Now, by hand: under «Needs:» what each app needs and in what order (server, desktop, APK; a migration, a backup),\n  and read «What it brings:» as the owner will (what he can try, what was not verified).",
    );
    if (prose.length)
      console.log(
        [
          `  «${UNRELEASED}» also said this of the batch; it is not in the entry:`,
          ...prose.map((l) => `    ${l}`),
        ].join("\n"),
      );
    const image = fileURLToPath(new URL("./node-image.mjs", import.meta.url));
    spawnSync(process.execPath, [image], { cwd: root, stdio: "inherit" });
    process.exit(0);
  }
  const repo = readRepo(root);
  const problems = check(repo);
  if (argv.includes("--report")) {
    const order = inOrder(root, repo.fragments);
    console.log(
      repo.base ? `merge-base: ${repo.base}` : "merge-base: none (no main to compare with)",
    );
    console.log(`fragments, in the order a release takes them: ${order.length ? "" : "none"}`);
    for (const f of order) console.log(`    ${DIR}/${f.name}`);
    if (unreleasedBlocks(repo.changelog).length)
      console.log(`«${UNRELEASED}» in ${CHANGELOG}: the next release folds it in`);
    if (!problems.length)
      console.log("no fragment malformed, and CHANGELOG.md is written only by a release");
  }
  for (const p of problems) console.error(p);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
