/**
 * The counts that may only go down hold (docs/principios.md, T-16 and T-17; `scripts/counts.mjs`): a test that does
 * not run needs its line in the list and `.only` always fails; a rule added is named by a test; the owner's data and
 * secrets only leave the repo. Each count is shown rising (it fails, saying where and what to do) and falling (it asks
 * for the baseline to be lowered). Every sample here is invented and built at run time, so this file adds nothing to
 * the counts it tests.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  aloneTests,
  checkRepo,
  checkSkips,
  codeOnly,
  commitProblems,
  compare,
  fold,
  HASHES,
  hashOf,
  LIST_START,
  loadHashes,
  lowered,
  mask,
  measure,
  namedIds,
  PRIVATE_HASHES,
  principleIds,
  privatePath,
  readBaseline,
  readHashes,
  repoSkips,
  scanRepo,
  scanText,
  stampOf,
  tally,
  testCalls,
  writeBaselineText,
} from "./counts.mjs";
import { ROOT } from "./map.mjs";

const at = (src) => testCalls(src).map((c) => [c.kind, c.title]);

// Invented samples, joined at run time so that none of them stands whole in this file.
const SALT = "sal-de-prueba";
const ACCOUNT = "ejemplana";
const SURNAME = ["Ejem", "plóriz"].join("");
const HOME = ["", "home", "ejemplino", "src"].join("/");
const ADDRESS = ["ejemplo.persona", "correo.es"].join("@");
const SAMPLE = ["ejemplo.persona", "example.com"].join("@");
const KEY = ["AK", "IA", "Q".repeat(16)].join("");
const TAILNET = ["nas", "casa", "ts", "net"].join(".");
const hashes = {
  salt: SALT,
  byHash: new Map([
    [hashOf(SALT, fold(ACCOUNT)), "account"],
    [hashOf(SALT, fold(SURNAME)), "name"],
  ]),
};
const kinds = (text) => scanText(text, hashes).map((f) => f.kind);

test("T-16 · a test declared with a modifier that keeps it from running is found, with its title", () => {
  assert.deepEqual(
    at(
      [
        'it("runs", () => {});',
        'it.skip("A-01 · skipped", () => {});',
        'test.fixme("fixme", async () => {});',
        'it.todo("AU-12 · pending");',
        'describe.skipIf(process.env.CI)("by hand", () => {});',
        'it.runIf(cond(1, 2))("measured", () => {});',
        'test("node skip", { skip: true }, () => {});',
        'test("node runs", { skip: false }, () => {});',
        'test.describe.serial("serial", () => {});',
        'test.step("a step", () => {});',
        'it("inner", (t) => { t.skip("why"); });',
        'it.only("focused", () => {});',
      ].join("\n"),
    ),
    [
      [null, "runs"],
      ["skip", "A-01 · skipped"],
      ["fixme", "fixme"],
      ["todo", "AU-12 · pending"],
      ["skipIf", "by hand"],
      ["runIf", "measured"],
      ["skip", "node skip"],
      [null, "node runs"],
      [null, "serial"],
      [null, "inner"],
      ["only", "focused"],
      ["skip", 'it("inner", (t) => { t.skip("why"); });'],
    ],
  );
});

test("T-16 · a test written inside a string, a template, a regular expression or a comment is not one", () => {
  const src = [
    "const a = \"it.skip('x', () => {})\";",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source of a template, as a test file holds it
    'const b = `test.only(${\'it.skip("y")\'}) and ${x} it.todo("z")`;',
    "const c = /it\\.only\\(/g;",
    "// it.only('comment')",
    "/* test.skip('block') */",
    'it("real", () => {});',
  ].join("\n");
  assert.deepEqual(at(src), [[null, "real"]]);
  // Lines and columns stay: only what is inside is blanked.
  assert.equal(codeOnly(src).split("\n").length, src.split("\n").length);
  assert.equal(codeOnly(src).length, src.length);
});

const listed = (over = {}) => ({
  file: "packages/x/src/a.test.ts",
  kind: "skip",
  title: "A-01 · skipped",
  task: 193,
  since: LIST_START,
  why: "Por ahora",
  ...over,
});
const found = (over = {}) => ({
  file: "packages/x/src/a.test.ts",
  line: 3,
  kind: "skip",
  title: "A-01 · skipped",
  ...over,
});

test("T-16 · a skip with its line in the list passes; one without fails saying what to add", () => {
  assert.deepEqual(checkSkips([found()], [listed()]), []);
  assert.deepEqual(checkSkips([found()], [listed({ title: "A-01 · ski…" })]), [], "by its start");
  assert.equal(checkSkips([found()], [listed({ title: "A-02 · ski…" })]).length, 2);
  const [problem, ...rest] = checkSkips([found(), found({ line: 9 })], [listed()]);
  assert.deepEqual(rest, []);
  assert.match(problem, /a\.test\.ts:9: «skip» on «A-01 · skipped» has no line in/);
  assert.match(problem, /make it run, or add .*"task", "since", "why"/);
});

test("T-16 · a line of the list with no skip behind it fails", () => {
  const [problem] = checkSkips([], [listed()]);
  assert.match(problem, /is not there any more: remove its line/);
});

test("T-16 · a focused test (.only) always fails, listed or not", () => {
  const problems = checkSkips([found({ kind: "only" })], [listed({ kind: "only" })]);
  assert.ok(problems.some((p) => /remove «\.only»/.test(p)));
  assert.ok(problems.some((p) => /needs «kind»/.test(p)));
});

test("T-16 · a line says its task and date; «unknown» only for a skip older than the list", () => {
  assert.deepEqual(checkSkips([found()], [listed({ task: "unknown" })]), []);
  assert.match(
    checkSkips([found()], [listed({ task: "unknown", since: "2099-01-01" })]).join("\n"),
    /says its task: give it one/,
  );
  assert.match(
    checkSkips([found()], [listed({ task: undefined, since: "ayer", why: "" })]).join("\n"),
    /needs «task».*«since» \(YYYY-MM-DD\), «why»/,
  );
});

test("T-16 · a rule is named only by the title of a test that runs", () => {
  const text = [
    "| Id | Regla |",
    "| A-01 | una |",
    "| A-02 | otra |",
    "| T-99 | otra más |",
    "## Sustituidas",
    "| A-03 | vieja |",
  ].join("\n");
  assert.deepEqual(principleIds(text), ["A-01", "A-02", "T-99"]);
  const calls = testCalls(
    'it("A-01 · named", () => {});\nit.skip("A-02 · skipped", () => {});\n// it("T-99")',
  );
  assert.deepEqual([...namedIds([{ calls }])], ["A-01"]);
});

const empty = () => ({ rules: [], counts: new Map() });

test("T-16 · a rule nobody tests is a rise: a new one fails, one named since asks to lower the baseline", () => {
  const baseline = { ...empty(), rules: ["A-02", "A-05"] };
  assert.deepEqual(compare(baseline, new Set(["A-02", "A-05"]), new Map()), {
    rises: [],
    falls: [],
  });
  const up = compare(baseline, new Set(["A-02", "A-05", "T-99"]), new Map());
  assert.equal(up.rises.length, 1);
  assert.match(up.rises[0], /^T-16 · T-99: no test that runs names this rule/);
  const down = compare(baseline, new Set(["A-05"]), new Map());
  assert.deepEqual(down.rises, []);
  assert.match(down.falls[0], /^T-16 · A-02 is named by a test now.*--write/);
  assert.deepEqual(lowered(baseline, new Set(["A-05"]), new Map(), () => "").rules, ["A-05"]);
});

test("T-17 · the owner's data is found by its salted hash, accents and case folded", () => {
  assert.deepEqual(kinds(`Hola, ${SURNAME.toUpperCase()}.`), ["name"]);
  assert.deepEqual(kinds(`Hola, ${fold(SURNAME)}.`), ["name"]);
  assert.deepEqual(kinds("Hola, ejemplo."), []);
  // The hashes file is only its salt and hashes: a line of anything else is an error.
  assert.throws(() => readHashes(`salt ${SALT}\nname ${SURNAME}\n`), /is not «salt <hex>»/);
  assert.ok(readHashes(readFileSync(join(ROOT, HASHES), "utf8")).byHash.size > 0);
});

test("T-17 · the GitHub account is allowed in a repository's address and the applicationId, counted elsewhere", () => {
  assert.deepEqual(kinds(`https://github.com/${ACCOUNT}/boni`), []);
  assert.deepEqual(kinds(`git@github.com:${ACCOUNT}/boni.git`), []);
  assert.deepEqual(kinds(`applicationId = "io.github.${ACCOUNT}.boni"`), []);
  assert.deepEqual(kinds(`apps/x/src/main/java/io/github/${ACCOUNT}/boni/Net.kt`), []);
  assert.deepEqual(kinds(`${ACCOUNT}.github.io`), []);
  // `<account>/<repo>` is a repository's address too, and `boni@<account>` the uuid of Boni's Cinnamon applet.
  assert.deepEqual(kinds(`a clone of ${ACCOUNT}/boni-pruebas`), []);
  assert.deepEqual(kinds(`spices/boni@${ACCOUNT}`), []);
  assert.deepEqual(kinds(`by ${ACCOUNT} on his laptop`), ["account"]);
});

test("T-17 · home paths, tailnet hosts, addresses outside example domains and secrets are found by their shape", () => {
  assert.deepEqual(kinds(`cd ${HOME}/boni`), ["home-path"]);
  assert.deepEqual(kinds("cd /home/runner/work && cd /home/ejemplo/x"), []);
  assert.deepEqual(kinds(`ssh ${TAILNET}`), ["host"]);
  assert.deepEqual(kinds(`ssh ${["nas", "ejemplo", "ts", "net"].join(".")}`), []);
  assert.deepEqual(kinds(`to: ${ADDRESS}`), ["email"]);
  assert.deepEqual(kinds(`to: ${SAMPLE}, ${["a", "b.test"].join("@")}`), []);
  assert.deepEqual(kinds(`key = "${KEY}"`), ["secret"]);
  assert.deepEqual(kinds(`token = "${["gh", "p_"].join("")}${"a1".repeat(18)}"`), ["secret"]);
  assert.deepEqual(kinds(`url = "https://${["ana", "s3cr3t0"].join(":")}@db.correo.es/x"`), [
    "secret",
  ]);
  assert.deepEqual(kinds(`token = "${["gh", "p_"].join("")}EXAMPLE${"a".repeat(36)}"`), []);
  // A path into a value (its labels after the first never only digits) is not an address.
  assert.deepEqual(kinds(`["${["param.value", "rules.0.collection"].join("@")}"]`), []);
  // A lockfile is written from what others published: a third party's address in it is not counted.
  assert.ok(
    ![...scanRepo(hashes, ["pnpm-lock.yaml"]).values()].flat().some((f) => f.kind === "email"),
  );
});

test("T-17 · the owner's addresses and machines are looked for only where their private file is; elsewhere it says so and passes", () => {
  const MACHINE = ["portatil", "ejemplar"].join("");
  const ADDR = ["ejemplo.dueno", "correo.es"].join("@");
  const publicText = `salt ${SALT}\nname ${hashOf(SALT, fold(SURNAME))}\n`;
  const privateText = `# private\nmachine ${hashOf(SALT, fold(MACHINE))}\nowner-email ${hashOf(SALT, ADDR)}\n`;
  const both = readHashes(publicText, privateText);
  assert.deepEqual(
    scanText(`ssh ${MACHINE}, to ${ADDR}`, both)
      .map((f) => f.kind)
      .sort(),
    ["machine", "owner-email"],
  );
  // Without the private file the same text holds no owner's data: an address outside example domains still counts.
  const alone = readHashes(publicText);
  assert.deepEqual(
    scanText(`ssh ${MACHINE}, to ${ADDR}`, alone).map((f) => f.kind),
    ["email"],
  );
  // Each kind in its own file: a private hash in the repo's, or a public one in the private file, is an error.
  assert.throws(() => readHashes(`${publicText}${privateText}`), /belongs in the private file/);
  assert.throws(() => readHashes(publicText, publicText.split("\n")[1]), /belongs in scripts/);
  // Where it is: the clone's common git folder, outside the tree git keeps; an environment variable names another.
  assert.ok(privatePath({}).endsWith(PRIVATE_HASHES));
  assert.ok(!privatePath({}).startsWith(`${ROOT}/scripts`));
  assert.equal(privatePath({ BONI_COUNTS_PRIVATE: "/nada/x.txt" }), "/nada/x.txt");
  const missing = loadHashes({ BONI_COUNTS_PRIVATE: join(tmpdir(), "boni-counts-none.txt") });
  assert.deepEqual([...missing.notLooked].sort(), ["machine", "owner-email"]);
  // Not looked for: its lines of the baseline neither rise nor fall, and --write keeps them.
  const baseline = {
    rules: [],
    counts: new Map([
      ["machine apps/x/a.ts", { n: 2, stamp: "s" }],
      ["email apps/x/a.ts", { n: 1, stamp: "s" }],
    ]),
  };
  const counts = new Map([["email apps/x/a.ts", 1]]);
  assert.deepEqual(compare(baseline, new Set(), counts, new Map(), missing.notLooked), {
    rises: [],
    falls: [],
  });
  assert.equal(compare(baseline, new Set(), counts).falls.length, 1);
  const kept = lowered(baseline, new Set(), counts, () => "", missing.notLooked);
  assert.deepEqual(kept.counts.get("machine apps/x/a.ts"), { n: 2, stamp: "s" });
  // The whole check without the file: one line says what was not looked for, and it passes.
  const run = spawnSync(process.execPath, [join(ROOT, "scripts", "counts.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, BONI_COUNTS_PRIVATE: join(tmpdir(), "boni-counts-none.txt") },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.match(/owner-email and machine not looked for/g)?.length, 1);
});

test("T-17 · a sentence of the owner's quoted or a decision dated in his name is found; his role and a label are not", () => {
  // Written in pieces, so that this file holds none of the shapes it tests.
  const OWNER = ["the", "owner"].join(" ");
  const DUENO = ["el", "dueño"].join(" ");
  const DATE = ["2026", "11", "17"].join("-");
  // A decision dated in his name, in English and in Spanish, at a sentence's start or inside a parenthesis.
  assert.deepEqual(kinds(`(${OWNER}, ${DATE}, task 64)`), ["quote"]);
  assert.deepEqual(kinds(`(${DUENO}, ${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`${DUENO} el ${DATE}: así`), ["quote"]);
  assert.deepEqual(kinds(`por decisión del dueño (${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`The ${OWNER.split(" ")[1]} ${DATE}: así`), ["quote"]);
  // His words right after his name, or told with a past «said».
  assert.deepEqual(kinds(`(task 91, ${OWNER}: «se debería poder ocultar»)`), ["quote"]);
  assert.deepEqual(kinds(`${DUENO}, «todo un poco liado»`), ["quote"]);
  assert.deepEqual(kinds(`${OWNER} said: «muy lento»`), ["quote"]);
  assert.deepEqual(kinds(`as ${OWNER} wrote it, an «Agente»`), []);
  // His role, a label next to it, and a decision written in a neutral voice are not quotes.
  assert.deepEqual(kinds(`${OWNER} presses «Aceptar»; ${OWNER}'s «Solo»`), []);
  assert.deepEqual(kinds(`Decided ${DATE}: development had become slow.`), []);
  assert.deepEqual(kinds(`Decidido el ${DATE}, tras un día de diez PR.`), []);
  // A decision of his right before a date, in English and in Spanish.
  assert.deepEqual(kinds(`(AU-253; ${OWNER} decided on ${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`(${OWNER} chose it, ${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`(decided by ${OWNER} on ${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`(${OWNER}'s decision of ${DATE})`), ["quote"]);
  assert.deepEqual(kinds(`El ${DUENO.split(" ")[1]} confirmó el ${DATE} estas palabras`), [
    "quote",
  ]);
  // His role next to a neutral «decided», and a past act of his in the app with no date, are not.
  assert.deepEqual(kinds(`waiting for ${OWNER} (decided ${DATE}: one queue)`), []);
  assert.deepEqual(kinds(`the rows ${OWNER} accepted in the proposal`), []);
  // An attribution that a line break splits, in prose or in a comment, is seen.
  assert.deepEqual(kinds(`as decided by ${OWNER},\n  ${DATE}, the list`), ["quote"]);
  assert.deepEqual(kinds(` * a card (${OWNER},\n * ${DATE}): one`), ["quote"]);
  // What it cannot tell: an attribution further from his words than one line break.
  assert.deepEqual(kinds(`(${OWNER}, task 91:\nwhy:\n«se debería poder ocultar»)`), []);
  // A commit message or a pull request's text is held to it as a tracked file is.
  const object = `tree x\nauthor Boni <ejemplo@example.com> 1 +0000\n\nx (${OWNER}, ${DATE})\n`;
  assert.match(commitProblems(object, hashes).join("\n"), /its message holds .*quote/);
});

test("T-17 · a rise fails saying the kind, the file, by how much and where, without the value", () => {
  const text = `const k = "${KEY}";\nconst who = "${SURNAME}";\n`;
  const byFile = new Map([["apps/x/src/a.ts", scanText(text, hashes)]]);
  const counts = tally(byFile);
  const baseline = {
    rules: [],
    counts: new Map([["name apps/x/src/a.ts", { n: 1, stamp: "0" }]]),
  };
  const { rises, falls } = compare(baseline, new Set(), counts, byFile);
  assert.deepEqual(falls, []);
  assert.equal(rises.length, 1);
  assert.match(
    rises[0],
    /^T-17 · secret: apps\/x\/src\/a\.ts has 1, the baseline allows 0 \(\+1\)/,
  );
  assert.match(rises[0], /At apps\/x\/src\/a\.ts:1:12 «AKIA…» \(20 characters\)\. .*revoke it/);
  assert.match(rises[0], /Never raise the baseline$/);
  for (const p of rises) {
    assert.ok(!p.includes(KEY), "a secret is never printed whole");
    assert.ok(!p.includes(SURNAME), "the owner's data is never printed");
  }
  assert.equal(mask({ kind: "name", value: SURNAME }), "");
});

test("T-17 · a fall passes the code and asks to lower the baseline, which never rises", () => {
  const baseline = {
    rules: [],
    counts: new Map([
      ["email apps/x/a.ts", { n: 3, stamp: "aaaaaaaa" }],
      ["secret apps/x/b.ts", { n: 1, stamp: "bbbbbbbb" }],
      ["host docs/c.md", { n: 2, stamp: "cccccccc" }],
    ]),
  };
  const now = new Map([
    ["email apps/x/a.ts", 2],
    ["host docs/c.md", 4],
  ]);
  const { rises, falls } = compare(baseline, new Set(), now);
  assert.deepEqual(
    falls.map((f) => f.slice(0, 41)),
    ["T-17 · email: apps/x/a.ts fell from 3 to ", "T-17 · secret: apps/x/b.ts fell from 1 to"],
  );
  assert.equal(rises.length, 1, "the host's rise stays a rise");
  const next = lowered(baseline, new Set(), now, (file) => `contenido de ${file}`);
  assert.deepEqual(
    [...next.counts],
    [
      ["email apps/x/a.ts", { n: 2, stamp: stampOf("contenido de apps/x/a.ts") }],
      ["host docs/c.md", { n: 2, stamp: "cccccccc" }],
    ],
  );
  assert.deepEqual(readBaseline(writeBaselineText(next)), next);
});

test("T-23 · a test marked alone(reason) is counted where it is called, spread or not, never in a string or in @boni/pace itself; a new one fails, one gone asks to lower the baseline", () => {
  const files = [
    {
      file: "apps/x/src/a.test.ts",
      source: [
        'it("one", alone("the watchdog\'s threshold is a time"), () => {});',
        'it("two", { ...alone("a limit of the box is a time"), timeout: 9 }, f);',
        '// alone("in a comment") and "alone(in a string)"',
        "const standAlone = x.alone(1);",
      ].join("\n"),
    },
    { file: "packages/pace/src/pace.test.ts", source: 'alone("its own test of it");' },
    { file: "apps/x/src/b.test.ts", source: 'it("plain", () => {});' },
  ];
  const byFile = aloneTests(files);
  assert.deepEqual(
    [...byFile].map(([f, found]) => [f, found.map((x) => [x.kind, x.line, x.col])]),
    [
      [
        "apps/x/src/a.test.ts",
        [
          ["alone", 1, 11],
          ["alone", 2, 16],
        ],
      ],
    ],
  );
  const counts = tally(byFile);
  const empty = { rules: [], counts: new Map() };
  const { rises } = compare(empty, new Set(), counts, byFile);
  assert.equal(rises.length, 1);
  assert.match(
    rises[0],
    /^T-23 · alone: apps\/x\/src\/a\.test\.ts has 2, the baseline allows 0 \(\+2\)\. At apps\/x\/src\/a\.test\.ts:1:11, apps\/x\/src\/a\.test\.ts:2:16\. .*TIMED/,
  );
  const was = {
    rules: [],
    counts: new Map([["alone apps/x/src/a.test.ts", { n: 3, stamp: "aaaaaaaa" }]]),
  };
  assert.deepEqual(
    compare(was, new Set(), counts, byFile).falls.map((f) => f.slice(0, 51)),
    ["T-23 · alone: apps/x/src/a.test.ts fell from 3 to 2"],
  );
});

test("T-16, T-17 · two PRs that lower the same count conflict in git; lowering different counts merges", () => {
  const dir = mkdtempSync(join(tmpdir(), "counts-"));
  try {
    const base = {
      rules: ["A-02", "A-05"],
      counts: new Map([
        ["email apps/x/a.ts", { n: 3, stamp: "aaaaaaaa" }],
        ["email apps/y/b.ts", { n: 1, stamp: "bbbbbbbb" }],
        ["email docs/z.md", { n: 5, stamp: "dddddddd" }],
      ]),
    };
    const merge = (ours, theirs) => {
      const files = { base, ours, theirs };
      for (const [name, b] of Object.entries(files))
        writeFileSync(join(dir, name), writeBaselineText(b));
      return spawnSync("git", ["merge-file", "-p", "ours", "base", "theirs"], {
        cwd: dir,
        encoding: "utf8",
      }).status;
    };
    const lower = (key, n, content) => {
      const counts = new Map(base.counts);
      counts.set(key, { n, stamp: stampOf(content) });
      return { ...base, counts };
    };
    // Both took the same address out of the same file, each its own: 3 to 2 twice is 1, not 2.
    assert.notEqual(
      merge(lower("email apps/x/a.ts", 2, "pr one"), lower("email apps/x/a.ts", 2, "pr two")),
      0,
    );
    // Both named a rule: the same line changes.
    assert.notEqual(merge({ ...base, rules: ["A-05"] }, { ...base, rules: ["A-02"] }), 0);
    // Counts of different files are different lines: they merge (two lines next to each other conflict, as any
    // change in git does; taking main's side and running --write again settles it).
    assert.equal(
      merge(lower("email apps/x/a.ts", 2, "pr one"), lower("email docs/z.md", 4, "pr two")),
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T-16, T-17 · the repo holds its counts", () => {
  const m = measure();
  assert.deepEqual(checkRepo(m), []);
  assert.ok(m.ids.length > 100, "the rules of docs/principios.md are read");
  assert.ok(m.ids.includes("T-16") && m.ids.includes("T-17"));
  assert.ok(!m.untested.has("T-16") && !m.untested.has("T-17"), "T-16 and T-17 are named here");
  assert.ok(repoSkips().length > 0, "the tests that do not run today are found");
});
