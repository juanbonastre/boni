/**
 * What comes from outside enters only by the door left for it (docs/principios.md, D-130; task 376): packages wait
 * before they are taken, come from the registry with their hash and run nothing when they are installed, and what an
 * AI reads by itself when it opens this repository is known file by file, with nothing in it that a person cannot see.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT, trackedFiles } from "./map.mjs";

const read = (file) => readFileSync(join(ROOT, file), "utf8");
const tracked = trackedFiles();

/** The lines under a key of the workspace's file, up to the next key, without comments. */
const block = (text, key) =>
  (text.match(new RegExp(`^${key}:.*\\n((?:(?:[ \\-#].*)?\\n)*)`, "m"))?.[1] ?? "")
    .split("\n")
    .map((l) => l.replace(/(^|\s)#.*$/, "").trim())
    .filter(Boolean);

test("D-130 · a new version of a package waits three days, keeps its proof of origin and comes from the registry", () => {
  const text = read("pnpm-workspace.yaml");
  const setting = (name) => text.match(new RegExp(`^${name}: *([^#\\n]*)`, "m"))?.[1].trim();
  assert.ok(Number(setting("minimumReleaseAge")) >= 3 * 24 * 60, "minimumReleaseAge, in minutes");
  assert.equal(setting("trustPolicy"), "no-downgrade");
  assert.equal(setting("blockExoticSubdeps"), "true");
  // It would skip the check of what the lockfile already names.
  assert.equal(setting("trustLockfile"), undefined);
  // An exception is one exact version, never a whole package.
  for (const list of ["minimumReleaseAgeExclude", "trustPolicyExclude"])
    for (const item of block(text, list))
      assert.match(item, /^- ["']?@?[\w./-]+@\d+\.\d+\.\d+[\w.-]*["']?$/, `${list}: ${item}`);
  assert.deepEqual(
    block(text, "allowBuilds"),
    ["esbuild: true", "electron: true", "electron-winstaller: false"],
    "the packages that run code when installed",
  );
});

/** The packages of a lockfile that are not a registry's, by their SHA-512. It holds two documents, pnpm's own first. */
const loose = (lock) =>
  lock
    .split(/^packages:\n/m)
    .slice(1)
    .flatMap((part) => part.split(/^\S/m)[0].split(/^ {2}(?=\S)/m))
    .filter((p) => p.trim())
    .filter((p) => !/^.+:\n {4}resolution: \{integrity: sha512-[A-Za-z0-9+/]{86}==\}\n/.test(p));

test("D-130 · every package of the lockfile is the registry's, by its SHA-512", () => {
  const lock = read("pnpm-lock.yaml");
  assert.ok(lock.match(/^ {4}resolution:/gm).length > 300);
  assert.deepEqual(loose(lock), []);
  const bad = ["a@1:\n    resolution: {tarball: https://codeload.example/x}\n", "b@1: {}\n"];
  assert.deepEqual(loose(`packages:\n\n  ${bad.join("  ")}\nsnapshots:\n`), [
    bad[0],
    `${bad[1]}\n`,
  ]);
});

test("D-130 · nothing of this repository changes where packages come from or runs when they are installed", () => {
  const files = tracked.filter((f) => /(^|\/)(\.npmrc|\.pnpmfile\.[cm]?js|\.yarnrc.*)$/.test(f));
  assert.deepEqual(files, []);
  const runs = tracked
    .filter((f) => /(^|\/)package\.json$/.test(f))
    .flatMap((f) =>
      Object.entries(JSON.parse(read(f)).scripts ?? {})
        .filter(([name]) => /^(pre|post)?(install|prepare)$|^pnpm:devPreinstall$/.test(name))
        .map(([name, run]) => `${f} ${name}: ${run}`),
    );
  assert.deepEqual(runs, ["package.json prepare: node scripts/commit-rules.mjs install"]);
});

/** The files an assistant or an editor obeys on opening a repository, whichever program it is. */
const OBEYED =
  /(^|\/)(AGENTS|CLAUDE|GEMINI|QWEN|SKILL)(\.\w+)?\.md$|(^|\/)\.(claude|claude-plugin|cursor|gemini|codex|windsurf|vscode|idea|zed|devcontainer|agents|opencode|continue|roo|junie|kiro|amazonq|clinerules)\/|(^|\/)(\.?mcp\.json|opencode\.jsonc?|\.cursorrules|\.windsurfrules|\.clinerules|\.aider[^/]*|[^/]+\.code-workspace)$|(^|\/)\.github\/(copilot|instructions|prompts|agents)/i;
/** Those of this repository, by name: a new one is added here on purpose, after reading it. */
const KNOWN = [
  "AGENTS.md",
  "CLAUDE.md",
  ".claude/settings.json",
  ...["conformance-reviewer", "explorer"].map((n) => `.claude/agents/${n}.md`),
  ...["calendar", "devices", "server", "tests"].map((n) => `.claude/rules/${n}.md`),
  ...["brief-session", "change-cycle", "conformance-review", "release-prep"].map(
    (n) => `.claude/skills/${n}/SKILL.md`,
  ),
];

test("D-130 · what an assistant obeys on opening the repository is only what is known, with one hook", () => {
  const strange = (files) => files.filter((f) => OBEYED.test(f) && !KNOWN.includes(f));
  assert.deepEqual(strange(tracked), []);
  const planted = [
    ".mcp.json",
    ".vscode/tasks.json",
    "apps/x/CLAUDE.md",
    ".claude/skills/a/SKILL.md",
    ".github/copilot-instructions.md",
    "AGENTS.override.md",
    ".cursor/rules/a.mdc",
  ];
  assert.deepEqual(strange(planted), planted);
  const { hooks, ...rest } = JSON.parse(read(".claude/settings.json"));
  assert.deepEqual(hooks, {
    PreToolUse: [
      {
        matcher: "Bash",
        hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/scripts/claude-hook.mjs"' }],
      },
    ],
  });
  assert.deepEqual(rest, { attribution: { sessionUrl: false } });
  // A skill or an agent can carry hooks of its own, and a command that runs as it is read.
  for (const file of KNOWN.filter((f) => f.endsWith(".md")))
    assert.doesNotMatch(read(file), /^hooks:|!`/m, `${file} runs something by itself`);
});

/** Characters that turn text around, so that code reads as something else, and those that write what nobody sees. */
const TURNS = /[\u202a-\u202e\u2066-\u2069]/gu;
const TAGS = /[\u{e0000}-\u{e01ef}]|[\ufe00-\ufe0e]/gu;
const UNSEEN =
  /\u034f|[\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0]|[\ufe00-\ufe0f]|[\u{e0000}-\u{e01ef}]/u;
/** Elsewhere one alone is an emoji's or a test's; many together are a text. */
const RUN = new RegExp(`(?:${UNSEEN.source}){4}`, "u");
/** One comment names the character it is about; it goes with the next change of that file. */
const TURNED = { "apps/boni-web/src/core/agent.ts": 1 };
const BINARY = /\.(png|ico|jpe?g|woff2?|zip|xlsx?|pdf|db)$/;

test("D-130 · no file hides text or turns it around, least of all what an assistant reads", () => {
  assert.equal("a\u202eb".match(TURNS)?.length, 1);
  assert.equal("a\u{e0041}b\u{e0101}".match(TAGS)?.length, 2);
  assert.match("a\u200b\u200c\u200b\u200c", RUN);
  assert.doesNotMatch("👩‍👩‍👧‍👦 ❤️", RUN);
  for (const file of tracked.filter((f) => !BINARY.test(f))) {
    const text = read(file);
    assert.equal(text.match(TURNS)?.length ?? 0, TURNED[file] ?? 0, `${file} turns text around`);
    assert.doesNotMatch(text, TAGS, `${file} has characters that write what nobody sees`);
    assert.doesNotMatch(text, RUN, `${file} has a run of characters nobody sees`);
    if (KNOWN.includes(file)) assert.doesNotMatch(text, UNSEEN, `${file} has one nobody sees`);
  }
});

/** The components of a Gradle verification file: `group:name:version`, and the artifacts of each one that no SHA-256 pins. */
function gradleHashes(xml) {
  const names = [];
  const loose = [];
  for (const [, at, body] of xml.matchAll(/<component ([^>]*)>([\s\S]*?)<\/component>/g)) {
    const of = (key) => at.match(new RegExp(`\\b${key}="([^"]+)"`))?.[1];
    const id = `${of("group")}:${of("name")}:${of("version")}`;
    names.push(id);
    const artifacts = [...body.matchAll(/<artifact name="([^"]+)">([\s\S]*?)<\/artifact>/g)];
    if (artifacts.length === 0) loose.push(id);
    for (const [, name, inside] of artifacts)
      if (!/<sha256 value="[0-9a-f]{64}"/.test(inside)) loose.push(`${id} ${name}`);
  }
  return { names, loose };
}

test("D-130 · Gradle refuses an Android library or plugin whose SHA-256 is not written down", () => {
  for (const app of ["boni-android", "calendar-android"]) {
    const xml = read(`apps/${app}/gradle/verification-metadata.xml`);
    // What a library asks for is checked too, and nothing is trusted by its name. `also-trust` is a second hash for the
    // same version: what Gradle writes when a library's content changed after it was published.
    assert.ok(!xml.includes("<also-trust"), `${app}: a version changed its content`);
    assert.match(xml, /<verify-metadata>true<\/verify-metadata>/, app);
    assert.ok(!/<(trusted-artifacts|trusted-keys|ignored-keys)\b|<trust\b/.test(xml), app);
    const { names, loose } = gradleHashes(xml);
    assert.ok(names.length > 100, `${app}: ${names.length} components`);
    assert.deepEqual(loose, [], app);
    // Every library the app names is there in its version, so a change of one brings its hash with it.
    const toml = read(`apps/${app}/gradle/libs.versions.toml`);
    const versions = Object.fromEntries(
      [...toml.matchAll(/^(\w+) = "([^"]+)"$/gm)].map((m) => [m[1], m[2]]),
    );
    const libraries = [
      ...toml.matchAll(/group = "([^"]+)", name = "([^"]+)", version\.ref = "(\w+)"/g),
    ];
    assert.ok(libraries.length >= 5, app);
    for (const [, group, name, ref] of libraries)
      assert.ok(names.includes(`${group}:${name}:${versions[ref]}`), `${app}: ${group}:${name}`);
  }
  // Nothing turns the check off. Writing the file refuses nothing, so only the step that runs after a failure may.
  const off = /dependency[.-]verification|disableDependencyVerification|disableVerification/i;
  for (const file of tracked.filter((f) => /^(apps\/[\w-]+-android|\.github)\/|^Makefile$/.test(f)))
    if (/\.(ya?ml|properties|kts|gradle)$|Makefile$/.test(file))
      for (const step of read(file).split(/\n(?= {6}- )/)) {
        assert.ok(!off.test(step), file);
        assert.ok(!/\bgradle\b.* -F/.test(step), `${file}: -F is --dependency-verification`);
        if (/--write-verification-metadata|\bgradle\b.* -M/.test(step))
          assert.match(
            step,
            /\n {8}if: failure\(\) && github\.event_name == 'pull_request'\n/,
            file,
          );
      }
  const bad =
    '<component group="a" name="b" version="1"><artifact name="b.jar"><md5 value="0"/></artifact></component>';
  assert.deepEqual(gradleHashes(bad), { names: ["a:b:1"], loose: ["a:b:1 b.jar"] });
});
