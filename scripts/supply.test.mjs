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

test("D-130 · a new version of a package waits three days, keeps its proof of origin and comes from the registry", () => {
  const text = read("pnpm-workspace.yaml");
  const setting = (name) => text.match(new RegExp(`^${name}: *([^#\\n]*)`, "m"))?.[1].trim();
  assert.ok(Number(setting("minimumReleaseAge")) >= 3 * 24 * 60, "minimumReleaseAge, in minutes");
  assert.equal(setting("trustPolicy"), "no-downgrade");
  assert.equal(setting("blockExoticSubdeps"), "true");
  // It would skip the check of what the lockfile already names.
  assert.equal(setting("trustLockfile"), undefined);
  const builds = text.match(/^allowBuilds:\n((?: {2}.*\n)+)/m)?.[1] ?? "";
  const allowed = [...builds.matchAll(/^ {2}(\S+): true$/gm)].map((m) => m[1]);
  assert.deepEqual(allowed, ["esbuild", "electron"], "the packages that run code when installed");
});

/** What of a lockfile is not a registry's package with its SHA-512. */
const loose = (lock) =>
  lock
    .split("\n")
    .filter((l) => /^ {4}resolution:/.test(l))
    .filter((l) => !/^ {4}resolution: \{integrity: sha512-[A-Za-z0-9+/]{86}==\}$/.test(l));

test("D-130 · every package of the lockfile is the registry's, by its SHA-512", () => {
  const lock = read("pnpm-lock.yaml");
  assert.ok(lock.match(/^ {4}resolution:/gm).length > 300);
  assert.deepEqual(loose(lock), []);
  const bad = "    resolution: {tarball: https://codeload.example/x/tar.gz/abc}";
  assert.deepEqual(loose(`${bad}\n`), [bad]);
});

/** The files an assistant or an editor obeys on opening a repository, whichever program it is. */
const OBEYED =
  /(^|\/)(AGENTS|CLAUDE|CLAUDE\.local|GEMINI|SKILL)\.md$|(^|\/)\.(claude|cursor|gemini|codex|windsurf|vscode|idea|devcontainer)\/|(^|\/)\.(mcp\.json|cursorrules|windsurfrules|clinerules)|copilot-instructions/i;
const KNOWN =
  /^(AGENTS\.md|CLAUDE\.md|\.claude\/(settings\.json|agents\/[\w-]+\.md|rules\/[\w-]+\.md|skills\/[\w-]+\/SKILL\.md))$/;

test("D-130 · what an assistant obeys on opening the repository is only what is known, with one hook", () => {
  const strange = (files) => files.filter((f) => OBEYED.test(f) && !KNOWN.test(f));
  assert.deepEqual(strange(tracked), []);
  const planted = [
    ".mcp.json",
    ".vscode/tasks.json",
    "apps/x/CLAUDE.md",
    ".claude/skills/a/run.sh",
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
});

/** Characters that turn text around, so that code reads as something else, and those that write what nobody sees. */
const TURNS = /[\u202a-\u202e\u2066-\u2069]|[\u{e0000}-\u{e007f}]/gu;
const UNSEEN =
  /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]|[\u202a-\u202e\u2066-\u2069]|[\u{e0000}-\u{e007f}]/gu;
/** One comment names the character it is about; it goes with the next change of that file. */
const TURNED = { "apps/boni-web/src/core/agent.ts": 1 };
const BINARY = /\.(png|ico|jpe?g|woff2?|zip|xlsx?|pdf|db)$/;

test("D-130 · no file hides text or turns it around, least of all what an assistant reads", () => {
  assert.equal("a\u202eb".match(TURNS)?.length, 1);
  assert.equal("a\u200bb\u{e0041}".match(UNSEEN)?.length, 2);
  for (const file of tracked.filter((f) => !BINARY.test(f))) {
    const text = read(file);
    assert.equal(text.match(TURNS)?.length ?? 0, TURNED[file] ?? 0, `${file} turns text around`);
    if (KNOWN.test(file) || /^docs\/.*\.md$/.test(file))
      assert.equal(text.match(UNSEEN)?.length ?? 0, 0, `${file} has characters nobody sees`);
  }
});
