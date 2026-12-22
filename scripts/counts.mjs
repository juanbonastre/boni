#!/usr/bin/env node
/**
 * Counts that may only go down (docs/principios.md, T-16, T-17, T-23 and T-26; tasks 193, 199 and 212). Six of them,
 * over the files git keeps: tests that do not run (each needs a line in `scripts/skipped-tests.json` with its task and
 * date; a focused `.only` always fails), rules of `docs/principios.md` that no test that runs names by its id in its
 * title, the owner's personal data and secrets (his quoted sentences among them, task 190), the tests marked
 * `alone(reason)` (they hold the serial pass of `make check` and no bound proves they need it), the findings of three
 * accessibility rules of Biome that `biome.json` keeps off (`a11y`: Biome itself runs them over the `.tsx` and `.jsx`
 * files, and a suppression comment naming them counts as a finding), and date arithmetic done outside
 * `packages/calendar/src/time.ts` (`date-math`, read from the code of `apps/` and `packages/` without its tests). All
 * but the first are held by `scripts/counts-baseline.txt`, which may only go down.
 * `pnpm lint` runs it (so `make check` and CI's `check` do); `--write` lowers the baseline, `--init <kind>` writes the
 * first lines of a kind the baseline has none of, `--report` gives the numbers, `--hash` turns personal values read
 * from stdin into salted hashes: `name` and `account` go into `scripts/counts-hashes.txt`, `owner-email` and `machine`
 * into a private file outside git (`privatePath()`).
 */
import { execFileSync, spawn } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, trackedFiles } from "./map.mjs";

export const SKIP_LIST = "scripts/skipped-tests.json";
export const BASELINE = "scripts/counts-baseline.txt";
export const HASHES = "scripts/counts-hashes.txt";
/** The private hashes' file name, in the git folder every worktree of a clone shares; never in git. */
export const PRIVATE_HASHES = "boni-counts-private.txt";
export const PRINCIPLES = "docs/principios.md";
/** The day the skip list began: only a skip that was there that day may say its task is unknown. */
export const LIST_START = "2026-12-03";

/** Files whose tests count: what the runners of CI run (vitest, node --test, Playwright). */
const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|mjs|js|cjs)$/;

// ---------------------------------------------------------------------------------------------------------------
// Reading test files: their code without strings and comments, and the calls that declare tests.

/**
 * The source with the inside of every string, template text, regular expression and comment replaced by spaces
 * (newlines kept, so offsets and lines stay), so that a test written inside a string is not taken for one.
 */
export function codeOnly(src) {
  const n = src.length;
  const blanks = []; // [from, to) ranges whose characters become spaces
  const templates = []; // the brace depth at each `${` still open
  let depth = 0;
  let prev = "";
  let i = 0;
  const special = /[/"'`{}]/g;
  const inTemplate = /[`\\$]/g;
  const lastCode = (from, to) => {
    for (let k = to - 1; k >= from; k--) if (src.charCodeAt(k) > 32) return src[k];
    return prev;
  };
  // In a template's text: to its end, or into a `${`.
  const template = () => {
    const start = i;
    for (;;) {
      inTemplate.lastIndex = i;
      const m = inTemplate.exec(src);
      if (!m) {
        i = n;
        break;
      }
      i = m.index;
      if (src[i] === "\\") i += 2;
      else if (src[i] === "$" && src[i + 1] !== "{") i++;
      else break;
    }
    blanks.push([start, i]);
    if (i >= n) return;
    if (src[i] === "`") {
      i++;
      prev = "`";
    } else {
      templates.push(depth);
      i += 2;
      prev = "{";
    }
  };
  while (i < n) {
    special.lastIndex = i;
    const m = special.exec(src);
    if (!m) break;
    prev = lastCode(i, m.index);
    i = m.index;
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? n : e;
      blanks.push([i, end]);
      i = end;
    } else if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? n : e + 2;
      blanks.push([i, end]);
      i = end;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      blanks.push([i + 1, j]);
      i = j + 1;
      prev = c;
    } else if (c === "`") {
      i++;
      template();
    } else if (c === "/" && (src[i - 1] === "<" || (src[i + 1] === ">" && prev === "}"))) {
      // A JSX tag that closes: `</b>`, `n={1} />`.
      prev = "/";
      i++;
    } else if (c === "/") {
      if (
        prev === "" ||
        "(,=:[!&|?{};+-*%<>~^".includes(prev) ||
        /(?<![\w$.])(?:return|typeof|case|void|throw|await|yield)\s*$/.test(
          src.slice(Math.max(0, i - 20), i),
        )
      ) {
        let j = i + 1;
        let inClass = false;
        while (j < n && src[j] !== "\n") {
          if (src[j] === "\\") j++;
          else if (src[j] === "[") inClass = true;
          else if (src[j] === "]") inClass = false;
          else if (src[j] === "/" && !inClass) break;
          j++;
        }
        blanks.push([i + 1, j]);
        i = j + 1;
        prev = "a";
      } else {
        prev = "/";
        i++;
      }
    } else if (c === "{") {
      depth++;
      prev = c;
      i++;
    } else {
      // "}": the end of a `${` goes back into its template's text.
      i++;
      if (templates.length && templates[templates.length - 1] === depth) {
        templates.pop();
        template();
      } else {
        depth--;
        prev = c;
      }
    }
  }
  const parts = [];
  let at = 0;
  for (const [a, b] of blanks) {
    const to = Math.min(b, n);
    if (to <= a) continue;
    parts.push(src.slice(at, a), src.slice(a, to).replace(/[^\n]/g, " "));
    at = to;
  }
  parts.push(src.slice(at));
  return parts.join("");
}

/** The modifiers that keep a test from running, and `only`, which keeps the others from running. */
export const NOT_RUNNING = ["skip", "fixme", "todo", "skipIf", "runIf"];
const KINDS = new Set([...NOT_RUNNING, "only"]);

/** The index of the parenthesis that closes the one at `open`, in code without strings. */
function closing(code, open) {
  let d = 0;
  for (let k = open; k < code.length; k++) {
    if (code[k] === "(") d++;
    else if (code[k] === ")" && --d === 0) return k;
  }
  return -1;
}

/** The literal string at `at` (after spaces), as written between its quotes; null when there is none. */
function literalAt(src, at) {
  let k = at;
  while (k < src.length && /\s/.test(src[k])) k++;
  const q = src[k];
  if (q !== '"' && q !== "'" && q !== "`") return null;
  let j = k + 1;
  while (j < src.length && src[j] !== q) j += src[j] === "\\" ? 2 : 1;
  return src.slice(k + 1, j);
}

/** Where each line of a text starts, to turn an offset into a line and a column. */
export function lines(text) {
  const starts = [0];
  for (let k = text.indexOf("\n"); k >= 0; k = text.indexOf("\n", k + 1)) starts.push(k + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const text_ = (line) => text.slice(starts[line - 1], (starts[line] ?? text.length + 1) - 1);
  return { lineOf, col: (index) => index - starts[lineOf(index) - 1] + 1, text: text_ };
}

/**
 * Every call that declares a test or a group in a test file: `[{ line, kind, title }]`. `kind` is the modifier that
 * keeps it from running (`skip`, `fixme`, `todo`, `skipIf`, `runIf`), `only`, or null for a test that runs; `title`
 * is its first argument as written, or the line when it is not a literal. A skip from inside a test (`t.skip()`,
 * `ctx.skip()`, `testInfo.skip()`) and node's `{ skip | todo | only }` option count too.
 */
export function testCalls(source) {
  const code = codeOnly(source);
  const at = lines(source);
  const calls = [];
  const call = /(?<![\w$.])(it|test|describe|suite|bench)((?:\.\w+)*)\s*\(/g;
  for (const m of code.matchAll(call)) {
    const mods = m[2].split(".").filter(Boolean);
    const open = m.index + m[0].length - 1;
    let kind = mods.find((w) => KINDS.has(w)) ?? null;
    if (mods.some((w) => !KINDS.has(w) && !MODIFIERS.has(w))) continue; // test.step, test.use, describe.configure…
    let titleAt = open + 1;
    if (kind === "skipIf" || kind === "runIf") {
      const end = closing(code, open);
      if (end < 0) continue;
      const next = code.slice(end + 1).match(/^\s*\(/);
      if (!next) continue;
      titleAt = end + 1 + next[0].length;
    }
    if (!kind) {
      const opt = code
        .slice(open)
        .match(/^\(\s*(["'`])[^"'`]*\1\s*,\s*\{\s*(skip|todo|only)\b(?!\s*:\s*false\b)/);
      if (opt) kind = opt[2];
    }
    const line = at.lineOf(m.index);
    const title = literalAt(source, titleAt) ?? at.text(line).trim();
    calls.push({ line, kind, title });
  }
  const inside = /(?<![\w$.])(t|ctx|context|testInfo)\.(skip|todo|fixme)\s*\(/g;
  for (const m of code.matchAll(inside)) {
    const line = at.lineOf(m.index);
    calls.push({ line, kind: m[2], title: at.text(line).trim() });
  }
  return calls;
}
/** Words a test call may chain that change neither whether it runs nor what it is. */
const MODIFIERS = new Set(["describe", "serial", "parallel", "concurrent", "sequential", "each"]);

/** The repo's test files, read once. */
function testFiles(tracked = trackedFiles(".")) {
  return tracked
    .filter((f) => TEST_FILE.test(f))
    .map((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return { file, source, calls: testCalls(source) };
    });
}

// ---------------------------------------------------------------------------------------------------------------
// (a) Tests that do not run, against the list (T-16).

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What does not hold between the tests that do not run and the list: sentences, empty when all is well.
 * `found`: `[{ file, line, kind, title }]`; `list`: the entries of `scripts/skipped-tests.json`.
 */
export function checkSkips(found, list) {
  const problems = [];
  const key = (e) => `${e.file}\u0000${e.kind}\u0000${e.title}`;
  const listed = new Map();
  list.forEach((e, i) => {
    const at = `${SKIP_LIST} entry ${i + 1}`;
    const bad = [];
    if (typeof e.file !== "string" || !e.file) bad.push("«file»");
    if (!NOT_RUNNING.includes(e.kind)) bad.push(`«kind» (one of ${NOT_RUNNING.join(", ")})`);
    if (typeof e.title !== "string" || !e.title) bad.push("«title»");
    if (!(Number.isInteger(e.task) && e.task > 0) && e.task !== "unknown")
      bad.push('«task» (its number, or "unknown" for one older than the list)');
    if (typeof e.since !== "string" || !DATE.test(e.since)) bad.push("«since» (YYYY-MM-DD)");
    if (typeof e.why !== "string" || !e.why.trim()) bad.push("«why»");
    if (bad.length) problems.push(`${at}: needs ${bad.join(", ")}`);
    if (e.task === "unknown" && typeof e.since === "string" && e.since > LIST_START)
      problems.push(
        `${at} (${e.file}): a skip added after ${LIST_START} says its task: give it one, or make the test run`,
      );
    listed.set(key(e), [...(listed.get(key(e)) ?? []), e]);
  });
  for (const f of found) {
    if (f.kind === "only") {
      problems.push(
        `${f.file}:${f.line}: a focused test (.only) keeps every other test of its file from running: remove «.only»`,
      );
      continue;
    }
    const same = listed.get(key(f));
    if (same?.length) {
      same.pop();
      continue;
    }
    // A long title may be listed by its start, ended in «…» (so the list need not copy all of it).
    const start = [...listed.entries()].find(
      ([, es]) =>
        es.length &&
        es[0].title.endsWith("…") &&
        es[0].file === f.file &&
        es[0].kind === f.kind &&
        f.title.startsWith(es[0].title.slice(0, -1)),
    );
    if (start) {
      start[1].pop();
      continue;
    }
    problems.push(
      `${f.file}:${f.line}: «${f.kind}» on «${short(f.title)}» has no line in ${SKIP_LIST}: make it run, or add {"file", "kind": "${f.kind}", "title" (as written, or its start ended in «…»), "task", "since", "why"}`,
    );
  }
  for (const rest of listed.values())
    for (const e of rest)
      problems.push(
        `${SKIP_LIST}: «${e.kind}» on «${short(e.title)}» in ${e.file} is not there any more: remove its line`,
      );
  return problems;
}

const short = (s) => (s.length > 70 ? `${s.slice(0, 70)}…` : s);

/** The tests of the repo that do not run, and the focused ones. */
export function repoSkips(files = testFiles()) {
  return files.flatMap(({ file, calls }) =>
    calls.filter((c) => c.kind).map((c) => ({ file, ...c })),
  );
}

// ---------------------------------------------------------------------------------------------------------------
// (b) Rules of docs/principios.md that no test that runs names (T-16).

/** The ids of the rules in force (the tables before «Sustituidas»). */
export function principleIds(text) {
  const inForce = text.split(/\n## Sustituidas/)[0];
  return [...inForce.matchAll(/^\| ([A-Z]+-\d+) \|/gm)].map((m) => m[1]);
}

/** The ids named in the title of a test or group that runs. */
export function namedIds(files) {
  const named = new Set();
  for (const { calls } of files)
    for (const c of calls)
      if (!c.kind || c.kind === "only")
        for (const m of c.title.matchAll(/\b([A-Z]+-\d+)\b/g)) named.add(m[1]);
  return named;
}

// ---------------------------------------------------------------------------------------------------------------
// (c) The owner's personal data and secrets (T-17).

/**
 * The kinds counted. `name` and `account` come from the salted hashes of `scripts/counts-hashes.txt`;
 * `owner-email` and `machine` from those of the private file, looked for only where it is; the rest from patterns.
 */
export const KINDS_C = [
  "name",
  "account",
  "owner-email",
  "machine",
  "home-path",
  "host",
  "email",
  "secret",
  "alone",
  "quote",
  "a11y",
  "date-math",
];
const HASHED = new Set(["name", "account", "owner-email", "machine"]);
/** The kinds that are not the owner's data: the rule each answers to, and how `--report` names it. */
const RULE_KINDS = new Map([
  ["alone", { rule: "T-23", label: "tests alone" }],
  ["a11y", { rule: "T-26", label: "a11y findings of the rules biome.json keeps off" }],
  ["date-math", { rule: "T-26", label: "date math outside packages/calendar/src/time.ts" }],
]);
/** Kinds whose rise lists every finding of the file (the others list eight). */
const LIST_ALL = new Set(["a11y", "date-math"]);
/** The kinds whose hashes live outside git (decided 2026-12-03): not even their hashes are public. */
export const PRIVATE_KINDS = new Set(["owner-email", "machine"]);
const PUBLIC_KINDS = new Set([...HASHED].filter((k) => !PRIVATE_KINDS.has(k)));

/** A token as compared: accents and case folded. */
export const fold = (s) =>
  !/[^\x20-\x7e]/.test(s)
    ? s.toLowerCase()
    : s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const hashOf = (salt, value) => hash("sha256", `${salt}\u0000${value}`);

/**
 * `scripts/counts-hashes.txt` read: `{ salt, byHash: Map<hash, kind> }`, with only the public kinds. With
 * `privateText`, the private file's lines are added: only the private kinds, under the same salt.
 */
export function readHashes(text, privateText = null) {
  let salt = "";
  const byHash = new Map();
  const read = (body, kinds, file) => {
    for (const raw of body.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const [kind, value] = line.split(/\s+/);
      if (kind === "salt" && file === HASHES) salt = value;
      else if (kinds.has(kind) && /^[0-9a-f]{64}$/.test(value)) byHash.set(value, kind);
      else if (HASHED.has(kind) && /^[0-9a-f]{64}$/.test(value))
        throw new Error(
          `${file}: a «${kind}» hash belongs in ${file === HASHES ? `the private file (${PRIVATE_HASHES}, outside git)` : HASHES}`,
        );
      else
        throw new Error(
          `${file}: «${line.slice(0, 20)}…» is not ${file === HASHES ? "«salt <hex>» or " : ""}«<kind> <sha256>»`,
        );
    }
  };
  read(text, PUBLIC_KINDS, HASHES);
  if (!salt) throw new Error(`${HASHES} has no «salt» line`);
  if (privateText !== null) read(privateText, PRIVATE_KINDS, PRIVATE_HASHES);
  return { salt, byHash };
}

/**
 * Where the private hashes are: `BONI_COUNTS_PRIVATE` when set, else `boni-counts-private.txt` in the clone's
 * common git folder, the one its worktrees share (like the stamps of `scripts/commit-rules.mjs`). Outside git.
 */
export function privatePath(env = process.env, cwd = ROOT) {
  if (env.BONI_COUNTS_PRIVATE) return env.BONI_COUNTS_PRIVATE;
  try {
    const dir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return join(resolve(cwd, dir), PRIVATE_HASHES);
  } catch {
    return "";
  }
}

/**
 * The hashes the check uses: `{ salt, byHash, notLooked }`. `notLooked` holds the private kinds when their file is
 * not here (CI, a fresh clone): those are then neither counted nor compared, and the check says so in one line.
 */
export function loadHashes(env = process.env) {
  const text = readFileSync(join(ROOT, HASHES), "utf8");
  const path = privatePath(env);
  const present = path !== "" && existsSync(path);
  const hashes = readHashes(text, present ? readFileSync(path, "utf8") : null);
  return { ...hashes, notLooked: present ? new Set() : new Set(PRIVATE_KINDS) };
}

/** Domains reserved for examples and tests (RFC 2606, RFC 6761) and the repo's own `example.*`. */
export const SAMPLE_DOMAIN = /(^|\.)(example|ejemplo)(\.|$)|\.(test|invalid|localhost|example)$/;
/** User names of home folders that are nobody's: CI's, placeholders, invented ones. */
const SAMPLE_USERS = new Set([
  "runner",
  "user",
  "username",
  "usuario",
  "you",
  "me",
  "ubuntu",
  "node",
  "nobody",
  "ejemplo",
  "example",
  "name",
  "test",
  "dev",
]);
/** A value that says it is invented. */
const PLACEHOLDER = /example|ejemplo|fake|dummy|test|redacted|placeholder|x{6,}|0{8,}|\.\.\./i;

/** Secrets by their shape (ideas from public scanners' rule sets; no rule copied). */
const SECRETS = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
  /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\b[sr]k_live_[0-9A-Za-z]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g,
];
/** A password inside an address: a scheme, a user and a password before the host's «@». */
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"`]+:[^\s/@'"`]{3,}@[^\s/'"`]+/g;
SECRETS.push(URL_CREDENTIALS);
/** An address, matched around each «@» (a pattern that starts anywhere costs ten times more on a large file). */
const EMAIL_LOCAL = /[A-Za-z0-9._%+-]+$/;
const EMAIL_DOMAIN = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/;
function* emails(text) {
  for (let k = text.indexOf("@"); k >= 0; k = text.indexOf("@", k + 1)) {
    const local = EMAIL_LOCAL.exec(text.slice(Math.max(0, k - 64), k));
    const domain = local && EMAIL_DOMAIN.exec(text.slice(k + 1, k + 256));
    // Not addresses: a remote (`git@github.com:owner/repo`), a frame of a stack (`fn@file.js:7:10`) and a path
    // into a value (`param.value@rules.0.collection`), whose labels after the first are never only digits.
    const next = text.slice(k + 1 + (domain?.[0].length ?? 0), k + 3 + (domain?.[0].length ?? 0));
    if (
      domain &&
      !(next[0] === ":" && (local[0] === "git" || /\d/.test(next[1] ?? ""))) &&
      !/\.\d+\./.test(domain[0])
    )
      yield { index: k - local[0].length, 0: `${local[0]}@${domain[0]}` };
  }
}
const HOME = /(?<![\w.])(?:\/home\/|\/Users\/|[A-Za-z]:\\{1,2}Users\\{1,2})([A-Za-z0-9._-]+)/g;
/** A word as compared with the hashes: letters (Latin, accented included) and digits. */
const TOKEN = /[A-Za-z0-9\u00C0-\u024F]+/g;
const HOST = /\b(?:[a-z0-9-]+\.)+ts\.net\b/gi;

/**
 * A sentence of the owner's quoted, or a decision dated in his name (decided 2026-12-04, task 190): the reason of a
 * decision is written in a neutral voice («Decided 2026-11-17: …»), his own words stay in Boni. His role is «the
 * owner» or «el dueño» (capitalised or not), «del dueño», «al dueño». Four shapes: his role followed by a date (after
 * an optional comma or colon, «(», «el» or «on»); his role followed by «…» after a colon or a comma; a past «said /
 * wrote / asked» (or «dijo / escribió / pidió») right before «…»; and a past decision of his («decided, chose,
 * confirmed, accepted, approved», «decidió, eligió, confirmó, aceptó, aprobó, la dejó así», or «'s decision») right
 * before a date. Between his role and what follows there may be one line break, with the next line's comment marker
 * (`*`, `//`, `#`). Not seen: an attribution further away from what it attributes, his words with no mention of him,
 * a paraphrase. «The owner» as a role (who does or sees something) and «…» around a label are not counted.
 */
const OWNER = "(?:[Tt]he owner|[Ee]l dueño|del dueño|al dueño)";
const GAP = "[ \\t]*(?:\\r?\\n[ \\t]*(?:\\*|//|#)?[ \\t]*)?";
const DAY = "20\\d\\d-\\d\\d-\\d\\d";
const DECIDED =
  "decided|chose|confirmed|accepted|approved|decidió|eligió|confirmó|aceptó|aprobó|l[ao] dejó así";
export const OWNER_QUOTES = [
  new RegExp(`\\b${OWNER}[,:]?${GAP}\\(?(?:(?:el|on)${GAP})?${DAY}`, "g"),
  new RegExp(`\\b${OWNER}[ \\t]*[:,]${GAP}«`, "g"),
  new RegExp(`\\b${OWNER}[ \\t]+(?:said|wrote|asked|dijo|escribió|pidió)[ \\t]*[:,]?${GAP}«`, "g"),
  new RegExp(
    `\\b${OWNER}(?:'s decision(?: of)?|[ \\t]+(?:${DECIDED})(?:[ \\t]+(?:it|so))?)[,:]?${GAP}\\(?(?:(?:el|on)${GAP})?${DAY}`,
    "g",
  ),
];
/**
 * Where the GitHub account may stand: a repository's address (also written `<account>/<repo>`), the Android
 * applicationId with its folders, and the uuid of Boni's Cinnamon applet (`boni@<account>`, a name the installed
 * applet's folder depends on). The account is public with the repo; what T-17 keeps out is the rest of its uses.
 */
const ACCOUNT_BEFORE =
  /(github\.com[/:]|githubusercontent\.com\/|io\.github\.|io\/github\/|io\\github\\|\bboni@)$/;
const ACCOUNT_AFTER = /^(\.github\.io\b|\/[A-Za-z0-9_.-]+)/;
/** Written by a tool from what others published: a third party's address in it is not the repo's to change. */
const GENERATED = new Set(["pnpm-lock.yaml"]);

/** Not text: never read (an archive or a picture says nothing these patterns can see). */
const BINARY = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".zip",
  ".xls",
  ".xlsx",
  ".pdf",
  ".jar",
  ".apk",
  ".keystore",
  ".jks",
  ".woff",
  ".woff2",
  ".ttf",
  ".mp3",
  ".mp4",
  ".wav",
]);

/**
 * What one text holds: `[{ kind, line, col, value }]` (`value` only to mask in a message, never stored). `hashes`
 * is what `readHashes` gives; `cache` keeps each token's kind between files.
 */
export function scanText(text, hashes, cache = new Map()) {
  const found = [];
  const at = lines(text);
  const add = (kind, index, value) =>
    found.push({ kind, line: at.lineOf(index), col: at.col(index), value });
  // Each token's kind, cached as written: most tokens repeat, and a hash per occurrence would be the whole cost.
  const kindOf = (token) => {
    let k = cache.get(token);
    if (k === undefined) {
      // No value hashed is shorter than 3, longer than 40 or only digits.
      k =
        token.length < 3 || token.length > 40 || /^\d+$/.test(token)
          ? null
          : (hashes.byHash.get(hashOf(hashes.salt, fold(token))) ?? null);
      cache.set(token, k);
    }
    return k;
  };
  const spans = [];
  for (const re of SECRETS) {
    if (re === URL_CREDENTIALS && !(text.includes("://") && text.includes("@"))) continue;
    for (const m of text.matchAll(re))
      if (!PLACEHOLDER.test(m[0])) {
        add("secret", m.index, m[0]);
        spans.push([m.index, m.index + m[0].length]);
      }
  }
  for (const m of emails(text)) {
    if (spans.some(([a, b]) => m.index >= a && m.index < b)) continue;
    spans.push([m.index, m.index + m[0].length]);
    const address = m[0].toLowerCase();
    if (hashes.byHash.get(hashOf(hashes.salt, address)) === "owner-email")
      add("owner-email", m.index, m[0]);
    else if (!SAMPLE_DOMAIN.test(address.split("@")[1])) add("email", m.index, m[0]);
  }
  if (/\/home\/|\/Users\/|Users\\/.test(text))
    for (const m of text.matchAll(HOME))
      if (!SAMPLE_USERS.has(m[1].toLowerCase()) && !kindOf(m[1])) add("home-path", m.index, m[0]);
  if (/ts\.net/i.test(text))
    for (const m of text.matchAll(HOST))
      if (!m[0].split(".").some((l) => /^(example|ejemplo)$/i.test(l))) add("host", m.index, m[0]);
  if (/owner|dueño/i.test(text))
    for (const re of OWNER_QUOTES) for (const m of text.matchAll(re)) add("quote", m.index, m[0]);
  // The owner's tokens, outside what was already counted as an address or a secret.
  let rest = text;
  if (spans.length) {
    const parts = [];
    let from = 0;
    for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
      if (a < from) continue;
      parts.push(text.slice(from, a), " ".repeat(b - a));
      from = b;
    }
    parts.push(text.slice(from));
    rest = parts.join("");
  }
  // Most files hold none of them: a quick pass over the words first, their places only when one is there.
  if (!(rest.match(TOKEN) ?? []).some(kindOf)) return found;
  for (const m of rest.matchAll(TOKEN)) {
    const kind = kindOf(m[0]);
    if (!kind) continue;
    if (kind === "account") {
      const before = text.slice(Math.max(0, m.index - 30), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (ACCOUNT_BEFORE.test(before) || ACCOUNT_AFTER.test(after)) continue;
    }
    add(kind, m.index, m[0]);
  }
  return found;
}

/** Every tracked text file scanned, its path included: `Map<file, found[]>`, files with nothing left out. */
export function scanRepo(hashes, files = trackedFiles(".")) {
  const own = new Set([BASELINE, HASHES]);
  const cache = new Map();
  const byFile = new Map();
  for (const file of files) {
    if (own.has(file)) continue;
    const found = scanText(file, hashes, cache).map((f) => ({ ...f, line: 0 }));
    if (!BINARY.has(extname(file).toLowerCase())) {
      const buf = readFileSync(join(ROOT, file));
      if (!buf.subarray(0, 8000).includes(0))
        found.push(
          ...scanText(buf.toString("utf8"), hashes, cache).filter(
            (f) => !(f.kind === "email" && GENERATED.has(file)),
          ),
        );
    }
    if (found.length) byFile.set(file, found);
  }
  return byFile;
}

/**
 * Addresses a commit may carry as its author or committer (task 190): a GitHub «noreply» address (the account's own
 * `<id>+<login>@users.noreply.github.com`, a bot's, or GitHub's own «noreply» address on a merge it makes) or one of
 * the sample domains. Anything else is someone's real address, public for good once pushed.
 */
export const COMMIT_EMAIL =
  /^(\d+\+)?[A-Za-z0-9._[\]-]+@users\.noreply\.github\.com$|^noreply@github\.com$/i;

/**
 * Whether a finding in a commit's message or a pull request's text is an address nobody reads (task 190): a
 * «noreply» one, such as a co-author line's (`Co-Authored-By: … <noreply@…>`) or another account's GitHub one. A real
 * address there is still found.
 */
const nobodys = (f) =>
  f.kind === "email" && (COMMIT_EMAIL.test(f.value) || /^no-?reply(\+[^@]*)?@/i.test(f.value));

/** A finding said without its value: its kind, and of a secret its first four characters and its length. */
const what = (f) => `«${f.kind}»${f.kind === "secret" ? ` ${mask(f)}` : ""}`;

/**
 * What a commit's metadata holds that it must not (T-17, task 190): `git cat-file -p <commit>` read, its author and
 * committer by their address and name, and its message by `scanText`, as a tracked file is. Sentences that never say
 * a value, empty when all is well.
 */
export function commitProblems(object, hashes, label = "the commit") {
  const problems = [];
  const head = object.slice(0, object.indexOf("\n\n") >>> 0);
  const message = object.indexOf("\n\n") < 0 ? "" : object.slice(object.indexOf("\n\n") + 2);
  for (const m of head.matchAll(/^(author|committer) (.*) <([^>]*)> \d+ [+-]\d{4}$/gm)) {
    const [, role, name, address] = m;
    const domain = address.toLowerCase().split("@")[1] ?? "";
    if (!COMMIT_EMAIL.test(address) && !SAMPLE_DOMAIN.test(domain))
      problems.push(
        `T-17 · ${label}: its ${role}'s address is not a GitHub «noreply» one (users.noreply.github.com)`,
      );
    for (const f of scanText(name, hashes))
      if (f.kind !== "account")
        problems.push(`T-17 · ${label}: its ${role}'s name holds ${what(f)}`);
  }
  for (const f of scanText(message, hashes).filter((f) => !nobodys(f)))
    problems.push(
      `T-17 · ${label}: its message holds ${what(f)} at line ${f.line}, column ${f.col}`,
    );
  return problems;
}

/**
 * A pull request's title and body, where CI runs for one (`GITHUB_EVENT_PATH`, task 190): what a commit message or a
 * tracked file may not hold, they may not either, for they stay on GitHub after a merge. Checked when the run starts
 * (the pull request opened, or a push to it); an edit of the body alone is read by the next push.
 */
export function pullRequestProblems(hashes, env = process.env) {
  if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return [];
  const pr = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")).pull_request;
  if (!pr) return [];
  const problems = [];
  for (const [part, text] of [
    ["title", pr.title ?? ""],
    ["body", pr.body ?? ""],
  ])
    for (const f of scanText(text, hashes).filter((f) => !nobodys(f)))
      problems.push(
        `T-17 · the pull request's ${part} holds ${what(f)} at line ${f.line}, column ${f.col}: edit it, then push again`,
      );
  return problems;
}

/** How a finding is shown: never the value of the owner's data, and at most four characters of a secret. */
export function mask(f) {
  if (f.kind === "secret") return `«${f.value.slice(0, 4)}…» (${f.value.length} characters)`;
  return "";
}

// ---------------------------------------------------------------------------------------------------------------
// (d) Tests that need the machine to itself (T-23, task 199).

/** Where `@boni/pace` declares `alone` and tests it: not counted. */
const ALONE_HOME = "packages/pace/";

/**
 * Every test marked `alone(reason)`: `Map<file, found[]>`, kind `alone`. Such a test runs in the serial pass of
 * `make check`, alone, for a reason only a person can weigh (a `TIMED` test proves its own with `under`).
 */
export function aloneTests(files) {
  const byFile = new Map();
  for (const { file, source } of files) {
    if (file.startsWith(ALONE_HOME)) continue;
    const at = lines(source);
    const found = [...codeOnly(source).matchAll(/(?<=^|[^\w$.]|\.\.\.)alone\s*\(/g)].map((m) => ({
      kind: "alone",
      line: at.lineOf(m.index),
      col: at.col(m.index),
    }));
    if (found.length) byFile.set(file, found);
  }
  return byFile;
}

// ---------------------------------------------------------------------------------------------------------------
// (e) Accessibility rules of Biome that biome.json keeps off (T-26, task 212).

/**
 * Off in `biome.json` on purpose, and counted here per file instead (decided 2026-12-22, task 212): turning them on
 * would mean a suppression comment in some forty files that other branches are editing. Biome's `--only` runs a rule
 * even when the configuration has it off.
 */
export const A11Y_RULES = [
  "lint/a11y/noStaticElementInteractions",
  "lint/a11y/useKeyWithClickEvents",
  "lint/a11y/useSemanticElements",
];
const A11Y_FILE = /\.(tsx|jsx)$/;
/** The repository's own Biome, the version `package.json` pins: never one from the network. */
export const BIOME = "node_modules/.bin/biome";
/**
 * Where that Biome is: `BONI_COUNTS_BIOME` when set (`scripts/clean-repo.mjs` counts a copy that has no
 * `node_modules`, with the Biome of the clone it was made from), else this checkout's.
 */
export const biomePath = (env = process.env) => env.BONI_COUNTS_BIOME || join(ROOT, BIOME);

/**
 * Biome's arguments for the three rules over `files`. The `json` reporter is the one that says how many files Biome looked
 * at, so a file it skips (over its size limit, or left out by `biome.json`) is noticed. Its shape may change with
 * Biome, whose version is pinned: `parseBiome` refuses a shape it does not know.
 * `--max-diagnostics=none`: the default prints twenty and drops the rest.
 */
export const biomeArgs = (files) => [
  "lint",
  ...A11Y_RULES.map((r) => `--only=${r.slice("lint/".length)}`),
  "--reporter=json",
  "--max-diagnostics=none",
  "--colors=off",
  ...files,
];

const NO_FILES = JSON.stringify({ summary: { changed: 0, unchanged: 0 }, diagnostics: [] });

/**
 * Biome run over `files` from `cwd`: `{ status, signal, stdout, stderr, error }` once it ends. Started at once and
 * awaited later, so it runs while the rest of the counts are read.
 */
export function runBiome(files, { cwd = ROOT, bin = biomePath() } = {}) {
  return new Promise((done) => {
    if (!files.length) {
      done({ status: 0, signal: null, stdout: NO_FILES, stderr: "", error: null });
      return;
    }
    const out = [];
    const err = [];
    let child;
    try {
      child = spawn(bin, biomeArgs(files), { cwd, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      done({ status: null, signal: null, stdout: "", stderr: "", error });
      return;
    }
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("error", (error) =>
      done({ status: null, signal: null, stdout: "", stderr: "", error }),
    );
    child.on("close", (status, signal) =>
      done({
        status,
        signal,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
        error: null,
      }),
    );
  });
}

/**
 * Biome's findings read: `Map<file, found[]>`, kind `a11y`, each with its `line` and `rule`. Throws when the run did
 * not work, so that a broken run never reads as zero findings (which would ask to lower the baseline). Biome exits 1
 * both when it found something and when it could not run, so the output decides: exit 0 or 1, a JSON report, as many
 * files looked at as `files`, every entry one of the three rules on one of them with a line, and exit 1 only with a
 * finding.
 */
export function parseBiome({ status, signal, stdout, stderr, error }, files) {
  const tail = () => (stderr ?? "").trim().split("\n").slice(-6).join(" ").slice(0, 400);
  if (error)
    throw new Error(`Biome did not run (${error.code ?? error.message}): run pnpm install`);
  if (signal || (status !== 0 && status !== 1))
    throw new Error(`Biome stopped (exit ${status ?? signal}): ${tail()}`);
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error(`Biome's output is not its JSON report: «${stdout.slice(0, 80)}» ${tail()}`);
  }
  const { summary, diagnostics } = report ?? {};
  const looked = (summary?.changed ?? Number.NaN) + (summary?.unchanged ?? Number.NaN);
  if (!Array.isArray(diagnostics) || !Number.isInteger(looked))
    throw new Error("Biome's JSON report has another shape: did --reporter=json change?");
  const listed = new Set(files);
  const byFile = new Map();
  for (const d of diagnostics) {
    const rule = d?.category;
    const file = d?.location?.path;
    const line = d?.location?.start?.line;
    if (!A11Y_RULES.includes(rule))
      throw new Error(
        `Biome reported «${rule}» on ${file}, not one of the three rules: ${d?.message ?? ""}`,
      );
    if (!listed.has(file) || !Number.isInteger(line) || line < 1)
      throw new Error(
        `Biome reported a finding without a known file and line: ${JSON.stringify(d).slice(0, 200)}`,
      );
    byFile.set(file, [...(byFile.get(file) ?? []), { kind: "a11y", line, rule }]);
  }
  if (looked !== files.length)
    throw new Error(
      `Biome looked at ${looked} of ${files.length} files: one is left out by biome.json, or too large`,
    );
  if (status === 1 && diagnostics.length === 0)
    throw new Error(`Biome failed and reported nothing: ${tail()}`);
  return byFile;
}

/**
 * The suppression comments of a file that silence one of the three rules, one finding per rule named; a
 * comment may name several rules. Not seen: several findings of the same rule on the one line it silences. `wide` marks one that may hide any number of
 * findings: `-all` or `-start`, the group `lint/a11y`, or the whole `lint`. Read from the source as it is (comments
 * are what it looks for).
 */
export function a11ySuppressions(source) {
  const at = lines(source);
  const found = [];
  for (const m of source.matchAll(/biome-ignore(-all|-start)?[^\S\n]+([^\n:]*)/g))
    for (const written of m[2].split(/[\s,]+/)) {
      const name = written.replace(/\(.*/, ""); // `lint/a11y/rule(value)` is still that rule
      const group = name === "lint" || name === "lint/a11y";
      if (!group && !A11Y_RULES.includes(name)) continue;
      const rule = `biome-ignore${m[1] ?? ""} ${name}`;
      found.push({ kind: "a11y", line: at.lineOf(m.index), rule, wide: group || !!m[1] });
    }
  return found;
}

/**
 * The `a11y` count of each file: Biome's findings (`parseBiome`) plus its suppression comments. `files`:
 * `[{ file, source }]` of the `.tsx` and `.jsx` files. Throws on a wide suppression: what it hides cannot be counted.
 */
export function a11yFindings(fromBiome, files) {
  const byFile = new Map();
  for (const { file, source } of files) {
    const silenced = a11ySuppressions(source);
    const wide = silenced.find((f) => f.wide);
    if (wide)
      throw new Error(
        `${file}:${wide.line} «${wide.rule}» hides findings that cannot be counted: name each rule, on its line`,
      );
    const found = [...(fromBiome.get(file) ?? []), ...silenced].sort((a, b) => a.line - b.line);
    if (found.length) byFile.set(file, found);
  }
  return byFile;
}

// ---------------------------------------------------------------------------------------------------------------
// (f) Date arithmetic outside packages/calendar/src/time.ts (T-26, task 212).

/** The one file where wall-clock and civil-day math lives (AGENTS.md). */
export const TIME_HOME = "packages/calendar/src/time.ts";
const DATE_MATH_FILE = /^(apps|packages)\/.*\.(ts|tsx|mts|mjs|js|cjs)$/;
/** Not counted: tests' helpers and folders, and code a tool writes (`*.gen.js`: its source is what is counted). */
const NOT_SOURCE = /\.test-util\.|\.gen\.\w+$|(^|\/)(test|tests|__tests__|e2e[\w-]*)\//;

/** Whether the `date-math` kind reads `file`. */
export const dateMathFile = (file) =>
  DATE_MATH_FILE.test(file) &&
  !TEST_FILE.test(file) &&
  !NOT_SOURCE.test(file) &&
  file !== TIME_HOME;

const UNITS = "FullYear|Month|Date|Day|Hours|Minutes|Seconds|Milliseconds";
/**
 * One occurrence each (decided 2026-12-22, task 212): a UTC or local getter or setter of a date's parts,
 * `getTimezoneOffset`, `Date.UTC(`, and a day cut out of `toISOString()`. Found apart, because a pattern is not enough:
 * `new Date(` with two arguments or more, and a day's length in milliseconds written by hand (`dayByHand`). Not counted:
 * `new Date()`, `new Date(x)`, `Date.now()`, `Date.parse`, `.getTime()`, `.toISOString()` alone, `Intl.DateTimeFormat`,
 * and hours or minutes written by hand (mostly durations and timeouts).
 */
const DATE_MATH = [
  [new RegExp(`\\.(?:get|set)UTC(?:${UNITS})\\s*\\(`, "g"), "UTC getter or setter"],
  [
    new RegExp(`\\.(?:get|set)(?:${UNITS}|Year)\\s*\\(|\\.getTimezoneOffset\\s*\\(`, "g"),
    "local getter or setter",
  ],
  [/(?<![\w$.])Date\s*\.\s*UTC\s*\(/g, "Date.UTC"],
  [
    /\.toISOString\s*\(\s*\)\s*\??\.\s*(?:(?:slice|substring|substr)\s*\(\s*0\s*,\s*10\s*\)|split\s*\(\s*(["'`])\s\1(?!\s*\)\s*\[\s*1\s*\]))/g,
    "a day cut from toISOString()",
  ],
];

const DAY_MS = 86_400_000;
const NUMBER = "\\d[\\d_]*(?:\\.\\d+)?(?:[eE]\\d+)?";
/** Numbers multiplied one after another, or one alone; an hour by its constant may stand at either end (`24 * MS_HOUR`). */
const PRODUCT = new RegExp(
  `(?<![\\w$.])(?:((?:[\\w$.]*[_.])?HOURS?(?:_MS)?)\\s*\\*\\s*)?(${NUMBER}(?:\\s*\\*\\s*${NUMBER})*)(?:\\s*\\*\\s*((?:[\\w$.]*[_.])?HOURS?(?:_MS)?)\\b)?(?![\\w.])`,
  "g",
);

/**
 * Whether a product written in the code holds a day in milliseconds: factors next to each other that make one, or the
 * whole a number of days up to a leap year (a longer number alone may be an instant).
 */
function dayByHand([, before, numbers, after]) {
  const factors = numbers.split("*").map((x) => Number(x.replaceAll("_", "")));
  if (before) factors.unshift(DAY_MS / 24);
  if (after) factors.push(DAY_MS / 24);
  for (let from = 0; from < factors.length; from++) {
    let run = 1;
    for (let to = from; to < factors.length; to++) {
      run *= factors[to];
      if (run === DAY_MS) return true;
    }
  }
  const n = factors.reduce((x, y) => x * y, 1);
  return n > 0 && n <= 366 * DAY_MS && n % DAY_MS === 0;
}

/** Whether the parentheses that open at `open` hold two arguments: a comma outside any nested bracket, not trailing. */
function topLevelComma(code, open) {
  let d = 0;
  for (let k = open; k < code.length; k++) {
    const c = code[k];
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--d === 0) return false;
    } else if (c === "," && d === 1) return !/^\s*\)/.test(code.slice(k + 1));
  }
  return false;
}

/**
 * The date arithmetic of one source: `[{ kind: "date-math", line, col, rule }]`, read from its code without strings
 * and comments (`codeOnly`), so a pattern written in a string or a comment is not counted. Text of JSX is read as
 * code: after an apostrophe or `//` in it, the rest of that line is not seen (the apps' texts live in `i18n.ts`, I-02).
 * Not seen either: a day made with other names or a division (`24 * 60 * MINUTE`, `/ 1000 / 60 / 60 / 24`), or cut with a
 * regular expression.
 */
export function dateMath(source) {
  const code = codeOnly(source);
  const at = lines(source);
  const found = [];
  const add = (index, rule) =>
    found.push({ kind: "date-math", line: at.lineOf(index), col: at.col(index), rule });
  for (const [re, rule] of DATE_MATH)
    for (const m of code.matchAll(re)) {
      // The cut by «T»: the string's text is blanked in the code, so the source says which letter it was.
      if (m[1] && source[m.index + m[0].indexOf(m[1]) + 1] !== "T") continue;
      add(m.index, rule);
    }
  for (const m of code.matchAll(PRODUCT)) if (dayByHand(m)) add(m.index, "a day in ms by hand");
  for (const m of code.matchAll(/(?<![\w$.])new\s+Date\s*\(/g))
    if (topLevelComma(code, m.index + m[0].length - 1)) add(m.index, "new Date(a, b, …)");
  return found.sort((a, b) => a.line - b.line || a.col - b.col);
}

/** The `date-math` count of each file: `Map<file, found[]>`; `files`: `[{ file, source }]`, filtered here. */
export function dateMathFindings(files) {
  const byFile = new Map();
  for (const { file, source } of files) {
    if (!dateMathFile(file)) continue;
    const found = dateMath(source);
    if (found.length) byFile.set(file, found);
  }
  return byFile;
}

// ---------------------------------------------------------------------------------------------------------------
// The baseline of (b) to (f): one line per count, which may only go down.

/**
 * `scripts/counts-baseline.txt` read: `{ rules: string[] | null, counts: Map<"kind file", { n, stamp }> }`. A
 * count's line is `<kind> <file> <n> <stamp>`: the stamp (the first characters of the file's hash when its line was
 * written) makes two PRs that lower the same count to the same number conflict in git instead of merging cleanly
 * into a number neither of them checked. The rules' line lists the ids themselves, which does the same.
 */
export function readBaseline(text) {
  let rules = null;
  const counts = new Map();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(" ");
    if (parts[0] === "rules") {
      rules = parts.slice(2);
      if (Number(parts[1]) !== rules.length)
        throw new Error(`${BASELINE}: the rules' line says ${parts[1]} and lists ${rules.length}`);
      continue;
    }
    const [kind, file, n, stamp] = parts;
    if (!KINDS_C.includes(kind) || !file || !/^\d+$/.test(n ?? "") || !stamp || parts.length !== 4)
      throw new Error(`${BASELINE}: «${line.slice(0, 60)}» is not «<kind> <file> <count> <stamp>»`);
    counts.set(`${kind} ${file}`, { n: Number(n), stamp });
  }
  return { rules, counts };
}

const HEADER = `# Counts that may only go down (docs/principios.md, T-16, T-17, T-23 and T-26). \`node scripts/counts.mjs\` checks them
# inside \`pnpm lint\` (so \`make check\` and CI); \`node scripts/counts.mjs --write\` lowers them when they fell. Nothing
# raises them: a rule added is named in a test, the owner's data and secrets only leave the repo, a test alone is made
# to hold under load or bounds its time with TIMED, an a11y finding (three Biome rules biome.json keeps off, a
# suppression comment naming them included) becomes the real element, and date math
# outside packages/calendar/src/time.ts moves into a helper there. One line per count, with
# a stamp, so that two PRs that change the same count conflict in git instead of merging into a wrong number.
`;

export function writeBaselineText({ rules, counts }) {
  const lines = [HEADER.trimEnd()];
  lines.push(`rules ${rules.length} ${[...rules].sort(byId).join(" ")}`.trimEnd());
  const keys = [...counts.keys()].sort();
  for (const k of keys) {
    const { n, stamp } = counts.get(k);
    lines.push(`${k} ${n} ${stamp}`);
  }
  return `${lines.join("\n")}\n`;
}

const byId = (a, b) => {
  const [pa, na] = a.split("-");
  const [pb, nb] = b.split("-");
  return pa === pb ? Number(na) - Number(nb) : pa < pb ? -1 : 1;
};

export const stampOf = (content) => hash("sha256", content).slice(0, 8);

/** Counts per «kind file» of what a scan found. */
export function tally(byFile) {
  const counts = new Map();
  for (const [file, found] of byFile)
    for (const f of found)
      counts.set(`${f.kind} ${file}`, (counts.get(`${f.kind} ${file}`) ?? 0) + 1);
  return counts;
}

/**
 * What does not hold between today's counts and the baseline: `{ rises, falls }`, sentences. `untested`: the ids
 * no test names now; `counts`: `Map<"kind file", n>`; `byFile`: the findings, to say where; `notLooked`: kinds not
 * looked for here, whose lines are left alone.
 */
export function compare(baseline, untested, counts, byFile = new Map(), notLooked = new Set()) {
  const rises = [];
  const falls = [];
  const listed = new Set(baseline.rules ?? []);
  const fresh = [...untested].filter((id) => !listed.has(id)).sort(byId);
  if (fresh.length)
    rises.push(
      `T-16 · ${fresh.join(", ")}: no test that runs names ${fresh.length > 1 ? "these rules" : "this rule"} of ${PRINCIPLES} in its title. A rule added, or one whose test went away, is named by its id in the title of a test that runs (\`it("${fresh[0]} · …")\`); the list of rules without one may only shrink`,
    );
  const named = [...listed].filter((id) => !untested.has(id)).sort(byId);
  if (named.length)
    falls.push(
      `T-16 · ${named.join(", ")} ${named.length > 1 ? "are" : "is"} named by a test now (or no longer a rule): lower the baseline with \`node scripts/counts.mjs --write\` and commit ${BASELINE}`,
    );
  const keys = new Set([...counts.keys(), ...baseline.counts.keys()]);
  for (const key of [...keys].sort()) {
    const now = counts.get(key) ?? 0;
    const was = baseline.counts.get(key)?.n ?? 0;
    const [kind, file] = [key.slice(0, key.indexOf(" ")), key.slice(key.indexOf(" ") + 1)];
    if (notLooked.has(kind)) continue;
    const rule = RULE_KINDS.get(kind)?.rule ?? "T-17";
    if (now > was) {
      const where = (byFile.get(file) ?? [])
        .filter((f) => f.kind === kind)
        .slice(0, LIST_ALL.has(kind) ? undefined : 8)
        .map(
          (f) =>
            `${file}:${f.line}${f.col ? `:${f.col}` : ""}${f.rule ? ` ${f.rule}` : ""}${mask(f) ? ` ${mask(f)}` : ""}`,
        )
        .join(", ");
      rises.push(
        `${rule} · ${kind}: ${file} has ${now}, the baseline allows ${was} (+${now - was}). At ${where}. ${ADVICE[kind]} Never raise the baseline`,
      );
    } else if (now < was)
      falls.push(
        `${rule} · ${kind}: ${file} fell from ${was} to ${now}: lower the baseline with \`node scripts/counts.mjs --write\` and commit ${BASELINE}`,
      );
  }
  return { rises, falls };
}

const ADVICE = {
  name: "The owner's name: write «the owner» (and quote nobody).",
  account:
    "The owner's GitHub account: allowed only in a repository's address (github.com/<account>/…) and in the Android applicationId with its folders.",
  "owner-email": "The owner's address: use an invented one (ejemplo.*@example.*).",
  machine:
    "A name of the owner's machines (a host, a user, a folder): use an invented one, or a path relative to the repo.",
  "home-path":
    "A home folder's path: use a path relative to the repo, or an invented user (/home/ejemplo/).",
  host: "A tailnet name: use an invented one (nas.ejemplo.ts.net).",
  email: "An address outside example domains: use an invented one (ejemplo.*@example.*).",
  secret:
    "Something shaped like a key or a token: if it is real, revoke it first; in a test, build an invented one at run time.",
  alone:
    "A test marked alone(reason) runs alone in every make check: make it hold on a loaded machine and take the mark off, or, if it bounds a time, mark it TIMED and check the bound with under() (docs/agents/tests.md, rule 2).",
  quote:
    "A sentence of the owner's quoted, or a decision dated in his name: write the reason in a neutral voice («Decided 2026-11-17: …»), without his words (AGENTS.md).",
  a11y: "Use the element that already does it: a <button> (or <a>) for what answers a click, a <fieldset>, <ul> or <input> for what a role would name; a role with a tabIndex and a key handler only changes one finding for another. A biome-ignore comment naming one of these rules counts as the finding it silences (decided 2026-12-22, task 212).",
  "date-math":
    "Civil-day and wall-clock computation goes through packages/calendar/src/time.ts (MS_DAY, daysFromCivil, civilFromDays, toLocal, fromLocal, todayIn, addMonths…): use its helper, or add the missing one there (AGENTS.md, decided 2026-12-22, task 212).",
};

// ---------------------------------------------------------------------------------------------------------------
// The whole repo.

/**
 * Today's counts of the repo: `{ skips, skipProblems, untested, byFile, counts, ids, notLooked, toolProblems }`.
 * Biome starts first and runs while the rest is read. When it did not work, `toolProblems` says why (the check
 * fails) and `a11y` joins `notLooked`, so its lines of the baseline neither fall nor are lowered by `--write`.
 */
export async function measure({ bin = biomePath() } = {}) {
  const tracked = trackedFiles(".");
  const a11yFiles = tracked.filter((f) => A11Y_FILE.test(f));
  const biome = runBiome(a11yFiles, { bin });
  const files = testFiles(tracked);
  const skips = repoSkips(files);
  const list = JSON.parse(readFileSync(join(ROOT, SKIP_LIST), "utf8")).skipped;
  const skipProblems = checkSkips(skips, list);
  const ids = principleIds(readFileSync(join(ROOT, PRINCIPLES), "utf8"));
  const named = namedIds(files);
  const untested = new Set(ids.filter((id) => !named.has(id)));
  const hashes = loadHashes();
  const byFile = scanRepo(hashes, tracked);
  const merge = (more) => {
    for (const [file, found] of more) byFile.set(file, [...(byFile.get(file) ?? []), ...found]);
  };
  merge(aloneTests(files));
  const read = (file) => ({ file, source: readFileSync(join(ROOT, file), "utf8") });
  merge(dateMathFindings(tracked.filter(dateMathFile).map(read)));
  const notLooked = new Set(hashes.notLooked);
  const toolProblems = [];
  try {
    merge(a11yFindings(parseBiome(await biome, a11yFiles), a11yFiles.map(read)));
  } catch (e) {
    toolProblems.push(
      `T-26 · a11y: not counted, so the check fails (it never reads as zero): ${e.message}`,
    );
    notLooked.add("a11y");
  }
  return {
    skips,
    skipProblems,
    ids,
    untested,
    byFile,
    counts: tally(byFile),
    notLooked,
    toolProblems,
  };
}

/** The problems of the repo, from `measure()`'s result: sentences, empty when all is well. */
export function checkRepo(m) {
  const path = join(ROOT, BASELINE);
  if (!existsSync(path)) return [`${BASELINE} is missing`];
  const baseline = readBaseline(readFileSync(path, "utf8"));
  const { rises, falls } = compare(baseline, m.untested, m.counts, m.byFile, m.notLooked);
  return [
    ...m.skipProblems.map((p) => `T-16 · ${p}`),
    ...(m.toolProblems ?? []),
    ...rises,
    ...falls,
  ];
}

/**
 * The first lines of a kind the baseline has none of (a kind added to this script): today's counts of that kind,
 * each with its stamp. Refused for a kind that has a line already: `--write` only lowers, and nothing raises.
 */
export function initKind(baseline, kind, counts, contentOf) {
  if (!KINDS_C.includes(kind)) throw new Error(`«${kind}» is not a kind (${KINDS_C.join(", ")})`);
  if ([...baseline.counts.keys()].some((k) => k.startsWith(`${kind} `)))
    throw new Error(
      `${BASELINE} has lines of «${kind}» already: --init <kind> only starts a kind; --write lowers it`,
    );
  const out = new Map(baseline.counts);
  for (const [key, n] of counts)
    if (key.startsWith(`${kind} `))
      out.set(key, { n, stamp: stampOf(contentOf(key.slice(key.indexOf(" ") + 1))) });
  return { rules: baseline.rules ?? [], counts: out };
}

/**
 * The baseline lowered to today's counts: never raised, a rise stays and keeps failing. Lines of a kind not looked
 * for here (`notLooked`) stay as they are.
 */
export function lowered(baseline, untested, counts, contentOf, notLooked = new Set()) {
  const rules = (baseline.rules ?? []).filter((id) => untested.has(id));
  const out = new Map();
  for (const [key, { n, stamp }] of baseline.counts) {
    if (notLooked.has(key.slice(0, key.indexOf(" ")))) {
      out.set(key, { n, stamp });
      continue;
    }
    const now = counts.get(key) ?? 0;
    if (now === 0) continue;
    if (now >= n) out.set(key, { n, stamp });
    else out.set(key, { n: now, stamp: stampOf(contentOf(key.slice(key.indexOf(" ") + 1))) });
  }
  return { rules, counts: out };
}

const fileContent = (file) => (existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file)) : "");

/** Numbers only, per kind and per top-level folder: for a PR's body. */
export function report(m) {
  const lines = [
    `tests that do not run: ${m.skips.filter((s) => s.kind !== "only").length}`,
    `rules of ${PRINCIPLES}: ${m.ids.length}, named by a test that runs: ${m.ids.length - m.untested.size}, not named: ${m.untested.size}`,
  ];
  const byKind = new Map();
  const byFolder = new Map();
  for (const [key, n] of m.counts) {
    const [kind, file] = [key.slice(0, key.indexOf(" ")), key.slice(key.indexOf(" ") + 1)];
    const top = file.includes("/") ? `${file.split("/")[0]}/` : "(root)";
    byKind.set(kind, (byKind.get(kind) ?? 0) + n);
    const row = byFolder.get(top) ?? new Map();
    row.set(kind, (row.get(kind) ?? 0) + n);
    byFolder.set(top, row);
  }
  const personal = KINDS_C.filter((k) => !RULE_KINDS.has(k));
  lines.push(
    `personal data and secrets: ${personal.reduce((a, k) => a + (byKind.get(k) ?? 0), 0)}`,
  );
  for (const k of personal)
    lines.push(`  ${k}: ${m.notLooked?.has(k) ? "not looked for" : (byKind.get(k) ?? 0)}`);
  for (const [k, { rule, label }] of RULE_KINDS)
    lines.push(
      `${label} (${k}, ${rule}): ${m.notLooked?.has(k) ? "not counted (Biome did not run)" : (byKind.get(k) ?? 0)}`,
    );
  lines.push("per top-level folder:");
  for (const [top, row] of [...byFolder].sort())
    lines.push(
      `  ${top} ${[...row]
        .sort()
        .map(([k, n]) => `${k} ${n}`)
        .join(", ")}`,
    );
  return lines;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg === "--hash") {
    // Lines «<kind> <value>» from stdin, to their hash lines; the values are never written anywhere. A line of
    // `owner-email` or `machine` goes into the private file (privatePath()), the others into scripts/counts-hashes.txt.
    const { salt } = readHashes(readFileSync(join(ROOT, HASHES), "utf8"));
    const input = readFileSync(0, "utf8");
    for (const raw of input.split("\n")) {
      const [kind, ...rest] = raw.trim().split(/\s+/);
      if (!kind || !rest.length) continue;
      if (!HASHED.has(kind)) throw new Error(`a kind of ${[...HASHED].join(", ")}`);
      const value =
        kind === "owner-email" && rest[0].includes("@")
          ? rest[0].toLowerCase()
          : fold(rest.join(""));
      console.log(`${kind} ${hashOf(salt, value)}`);
    }
    process.exit(0);
  }
  const started = performance.now();
  const m = await measure();
  if (arg === "--report") {
    for (const line of report(m)) console.log(line);
    process.exit(0);
  }
  if (arg === "--write" || arg === "--init") {
    const path = join(ROOT, BASELINE);
    const kind = arg === "--init" ? process.argv[3] : undefined;
    const refuse = (why) => {
      console.error(why);
      process.exit(1);
    };
    const old = existsSync(path) ? readBaseline(readFileSync(path, "utf8")) : null;
    let next;
    if (kind) {
      // The first lines of a kind added to this script (task 212): only for a kind with no line yet.
      if (m.notLooked.has(kind)) refuse(`«${kind}» was not counted here: nothing written`);
      try {
        next = initKind(old ?? { rules: [], counts: new Map() }, kind, m.counts, fileContent);
      } catch (e) {
        refuse(e.message);
      }
    } else if (arg === "--init") {
      if (old)
        refuse(
          `${BASELINE} exists: --init only starts it (or, as --init <kind>, a kind it has no line of); --write lowers it`,
        );
      const stamped = ([k, n]) => [
        k,
        { n, stamp: stampOf(fileContent(k.slice(k.indexOf(" ") + 1))) },
      ];
      next = { rules: [...m.untested], counts: new Map([...m.counts].map(stamped)) };
    } else {
      if (!old) refuse(`${BASELINE} is missing`);
      next = lowered(old, m.untested, m.counts, fileContent, m.notLooked);
    }
    writeFileSync(path, writeBaselineText(next));
    console.log(`${BASELINE} written`);
  }
  const problems = [...checkRepo(m), ...pullRequestProblems(loadHashes())];
  const ms = Math.round(performance.now() - started);
  for (const p of problems) console.error(p);
  const privateKinds = [...m.notLooked].filter((k) => PRIVATE_KINDS.has(k));
  if (privateKinds.length)
    console.log(
      `counts (T-17): ${privateKinds.join(" and ")} not looked for: the private hashes (${PRIVATE_HASHES}, outside git) are not on this machine`,
    );
  console.log(
    `counts (T-16, T-17, T-23, T-26): ${problems.length ? `${problems.length} to fix` : "held"}, in ${ms} ms`,
  );
  process.exit(problems.length ? 1 : 0);
}
