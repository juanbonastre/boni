/**
 * The map stays true and the rules stay checkable (docs/principios.md, T-01 to T-03, T-06): every app, package and
 * source file says what it is for (`scripts/map.mjs` reads it), the instructions for agents stay short, the principles
 * name files that exist, every agent of `.claude/agents/` names its model and effort, every skill of `.claude/skills/`
 * has a valid frontmatter and names files that exist, and a replacement given to
 * replace/replaceAll is a literal or a function (A-25). What still lacks a description is listed in
 * `map-pending.json`, a list that may only shrink. (Each e2e suite's CI filter, T-07, is `scripts/ci.test.mjs`'s.)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { headerOf, ROOT, trackedFiles, workspaces } from "./map.mjs";

const pending = JSON.parse(readFileSync(join(ROOT, "scripts/map-pending.json"), "utf8"));

/** Source files that must start with a comment saying what they are for (tests, evals and barrels need not). */
const isSource = (f) =>
  (/^(apps|packages)\/[^/]+\/src\//.test(f) || /^apps\/[^/]+\/[^/]+\.cjs$/.test(f)) &&
  /\.(ts|tsx|cjs|mjs)$/.test(f) &&
  !/\.(test|spec)\.|test-util|\/test\/|\/eval\/|\.d\.ts$/.test(f) &&
  !/^packages\/[^/]+\/src\/index\.ts$/.test(f);

test("every package and file says what it is", () => {
  const missingWorkspaces = workspaces()
    .filter((w) => !w.description)
    .map((w) => w.dir);
  const missingFiles = trackedFiles(".")
    .filter(isSource)
    .filter((f) => !headerOf(f));
  assert.deepEqual(
    missingWorkspaces.filter((d) => !pending.workspaces.includes(d)),
    [],
    "give these a description in their package.json (or a README.md)",
  );
  assert.deepEqual(
    missingFiles.filter((f) => !pending.files.includes(f)),
    [],
    "start these files with a comment saying what they are for",
  );
  // The pending list only shrinks: what has its description now leaves it.
  assert.deepEqual(
    [
      ...pending.workspaces.filter((d) => !missingWorkspaces.includes(d)),
      ...pending.files.filter((f) => !missingFiles.includes(f)),
    ],
    [],
    "these say what they are now: take them out of scripts/map-pending.json",
  );
});

test("AGENTS.md stays short", () => {
  // AGENTS.md is read by every session: a line more is a line less somewhere in it (D-197).
  for (const [f, most] of [
    ["AGENTS.md", 120],
    ["docs/agents/calendar.md", 170],
  ]) {
    const lines = readFileSync(join(ROOT, f), "utf8").split("\n").length;
    assert.ok(
      lines <= most,
      `${f} has ${lines} lines: at most ${most} (T-01); join or shorten what it says, or take it where it is used`,
    );
  }
  assert.doesNotMatch(
    readFileSync(join(ROOT, "AGENTS.md"), "utf8"),
    /^## Layout/m,
    "no inventory in AGENTS.md: `make map` computes it (T-02)",
  );
  // One instruction file: CLAUDE.md only loads AGENTS.md and adds what a thread of a Claude project needs.
  const claude = readFileSync(join(ROOT, "CLAUDE.md"), "utf8").split("\n");
  assert.equal(claude[0], "@AGENTS.md", "CLAUDE.md starts by loading AGENTS.md (T-01)");
  assert.ok(
    claude.length <= 20,
    `CLAUDE.md has ${claude.length} lines: at most 20 (T-01); a rule goes in AGENTS.md`,
  );
});

test("principles name files that exist", () => {
  const text = readFileSync(join(ROOT, "docs/principios.md"), "utf8");
  const named = [
    ...text.matchAll(/`((?:apps|packages|e2e[\w-]*|scripts|docs|bench)\/[^`\s]+)`/g),
  ].map((m) => (m[1] ?? "").replace(/[:#].*$/, ""));
  assert.ok(named.length > 20, "the principles name their tests");
  assert.deepEqual(
    named.filter((p) => !existsSync(join(ROOT, p))),
    [],
    "docs/principios.md names files that do not exist",
  );
});

test("every agent names its model and effort", () => {
  const dir = join(ROOT, ".claude/agents");
  const agents = readdirSync(dir).filter((f) => f.endsWith(".md"));
  assert.ok(
    agents.length >= 2,
    "the explorer and the conformance reviewer live in .claude/agents/",
  );
  for (const f of agents) {
    const front = readFileSync(join(dir, f), "utf8").match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
    assert.match(
      front,
      /^model: *claude-(opus|sonnet|haiku)-\d+(-\d+)*$/m,
      `.claude/agents/${f} declares no model by its full id, or the largest one, in its frontmatter (T-06)`,
    );
    assert.match(
      front,
      /^effort: *(low|medium)$/m,
      `.claude/agents/${f} declares no effort, or one above medium, in its frontmatter (T-06)`,
    );
  }
});

/** The review's canonical labels (docs/agents/conformance.md, T-27): what can go wrong in a PR that changes a screen. */
const WHAT_CAN_GO_WRONG = [
  "The server refuses it",
  "Over a limit",
  "No network",
  "Another tab changed it",
  "Reloaded halfway",
  "Esc and Tab",
  "Undo",
  "Mobile and English",
];
/** The entries of a design's «Cuando falla» (docs/agents/conformance.md, T-27). */
const CUANDO_FALLA = ["Límites", "Errores", "Conflicto", "Vacío", "Móvil"];

test("T-27 · the eight rows and the five entries of the review are written where it reads them", () => {
  const read = (f) => readFileSync(join(ROOT, f), "utf8");
  /** The labels a file lacks, or holds out of their order. */
  const lacking = (text, labels) => {
    let at = -1;
    return labels.filter((l) => {
      const i = text.indexOf(l, at + 1);
      if (i < 0) return true;
      at = i;
      return false;
    });
  };
  for (const f of ["docs/agents/conformance.md", ".claude/agents/conformance-reviewer.md"]) {
    const text = read(f);
    assert.ok(
      text.includes("Cuando falla"),
      `${f} names the design's section «Cuando falla» (T-27)`,
    );
    assert.deepEqual(
      lacking(text, CUANDO_FALLA),
      [],
      `${f} lacks entries of «Cuando falla», in order (T-27)`,
    );
    assert.ok(
      text.includes("What can go wrong"),
      `${f} names the PR's table «What can go wrong» (T-27)`,
    );
    assert.deepEqual(
      lacking(text, WHAT_CAN_GO_WRONG),
      [],
      `${f} lacks rows of «What can go wrong», in order (T-27)`,
    );
  }
  // What makes a missing table or section count: the verdict itself, not only the labels.
  const words = (f) => read(f).replace(/\s+/g, " ");
  const verdicts = [
    [
      ".claude/agents/conformance-reviewer.md",
      "lacking an entry, gets one row `missing` per entry",
    ],
    [".claude/agents/conformance-reviewer.md", "or no table, is `missing`"],
    ["docs/agents/conformance.md", "gets a row `missing` for each entry lacking"],
    ["docs/agents/conformance.md", "carries no table: the eight rows are `missing`"],
  ];
  for (const [f, verdict] of verdicts)
    assert.ok(words(f).includes(verdict), `${f} no longer says «${verdict}» (T-27)`);
  assert.deepEqual(
    lacking(
      read("docs/agents/conformance.md"),
      WHAT_CAN_GO_WRONG.map((l) => `| ${l} | |`),
    ),
    [],
    "docs/agents/conformance.md lacks rows of the table «What can go wrong», in order (T-27)",
  );
  // The skill holds the template a builder copies: each label as a row of the table, in order.
  const skill = read(".claude/skills/change-cycle/SKILL.md");
  assert.deepEqual(
    lacking(
      skill,
      WHAT_CAN_GO_WRONG.map((l) => `| ${l} |`),
    ),
    [],
    ".claude/skills/change-cycle/SKILL.md lacks rows of the template «What can go wrong», in order (T-27)",
  );
});

/** Frontmatter keys Claude Code reads in a skill (code.claude.com/docs/en/skills, 2026-12-04); a typo fails here. */
const SKILL_KEYS = new Set([
  "name",
  "description",
  "when_to_use",
  "argument-hint",
  "arguments",
  "disable-model-invocation",
  "user-invocable",
  "allowed-tools",
  "disallowed-tools",
  "model",
  "effort",
  "context",
  "agent",
  "paths",
]);

test("every skill is valid and points to files that exist", () => {
  const dir = join(ROOT, ".claude/skills");
  const skills = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  assert.ok(skills.length >= 3, "the procedures live in .claude/skills/<name>/SKILL.md");
  for (const s of skills) {
    const file = `.claude/skills/${s}/SKILL.md`;
    assert.ok(existsSync(join(ROOT, file)), `${file} is missing`);
    const text = readFileSync(join(ROOT, file), "utf8");
    const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    assert.ok(front, `${file} starts with a frontmatter between --- lines`);
    const fields = new Map(
      front.split("\n").map((l) => {
        const m = l.match(/^([\w-]+): *(.*)$/);
        assert.ok(m, `${file}: «${l}» is not a «key: value» line`);
        return [m[1] ?? "", m[2] ?? ""];
      }),
    );
    for (const k of fields.keys()) assert.ok(SKILL_KEYS.has(k), `${file}: unknown key «${k}»`);
    assert.equal(fields.get("name"), s, `${file}: its name is its folder's`);
    assert.match(s, /^[a-z0-9-]{1,64}$/, `${file}: a name of lowercase letters, digits and -`);
    const description = fields.get("description") ?? "";
    assert.ok(
      description.length >= 40 && description.length <= 1024,
      `${file}: a description of 40 to 1024 characters says what it does and when to use it`,
    );
    for (const k of ["disable-model-invocation", "user-invocable"]) {
      if (fields.has(k)) assert.match(fields.get(k) ?? "", /^(true|false)$/, `${file}: ${k}`);
    }
    // Every path it names in backquotes exists, so a rename cannot leave a skill pointing nowhere.
    const named = [...text.matchAll(/`([^`\s]+)`/g)]
      .map((m) => m[1] ?? "")
      .filter((p) =>
        /^(\.claude|apps|packages|scripts|docs|e2e[\w-]*)\/|^[\w.-]+\.md$|^Makefile$/.test(p),
      )
      .map((p) => p.replace(/[:#].*$/, ""));
    assert.ok(named.length > 0, `${file} points to the document that holds its steps`);
    assert.deepEqual(
      named.filter((p) => !existsSync(join(ROOT, p))),
      [],
      `${file} names files that do not exist`,
    );
    // A skill named in it by «the `x` skill» exists too.
    const skillRefs = [...text.matchAll(/the `([a-z0-9-]+)` skill/g)].map((m) => m[1] ?? "");
    assert.deepEqual(
      skillRefs.filter((r) => !skills.includes(r)),
      [],
      `${file} names skills that do not exist`,
    );
  }
});

test("a replacement that is not a literal is a function (A-25)", () => {
  // The lint rule lint/replace-with-text.grit, run by `pnpm lint` over the repo: here, that it is on and catches.
  assert.ok(
    JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8")).plugins?.includes(
      "./lint/replace-with-text.grit",
    ),
    "biome.json loads lint/replace-with-text.grit",
  );
  const dir = mkdtempSync(join(tmpdir(), "a25-"));
  try {
    const config = readFileSync(join(ROOT, "biome.json"), "utf8").replace("./lint/", () =>
      join(ROOT, "lint/"),
    );
    writeFileSync(join(dir, "biome.json"), config);
    writeFileSync(
      join(dir, "probe.ts"),
      [
        'export const text = (y: string) => "a".replace("a", y);',
        'export const template = (y: string) => "a".replaceAll(/a/g, `<${y}>`);',
        'export const literal = "a".replace("a", "$1");',
        'export const fn = (y: string) => "a".replace("a", () => y);',
        'export const chained = (y: string, s?: string) => s?.replace("a", y);',
        "",
      ].join("\n"),
    );
    const run = spawnSync(
      join(ROOT, "node_modules/.bin/biome"),
      ["lint", `--config-path=${dir}`, "--vcs-enabled=false", "probe.ts"],
      { cwd: dir, encoding: "utf8" },
    );
    const lines = [...`${run.stdout}${run.stderr}`.matchAll(/probe\.ts:(\d+):\d+ plugin/g)].map(
      (m) => Number(m[1]),
    );
    assert.deepEqual(lines, [1, 2, 5], `${run.stdout}${run.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
