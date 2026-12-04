/**
 * A Claude Code hook (PreToolUse, Bash; `.claude/settings.json`) that refuses the shell commands a session must not run
 * here: Playwright outside `make` (T-18), and the ways around the git hooks of T-14 and T-15 (`--no-verify`, another
 * `core.hooksPath`, a hand-made check stamp). It reads the command as a shell would split it (quotes, `&&`, `;`, pipes,
 * `$(…)`, `sh -c`, here-documents), so a word that only appears inside a quoted text or a file name refuses nothing.
 * It stops the accidents of a session, not someone set on getting round it. A refusal is exit 2 with its reason on
 * stderr; anything that goes wrong in here exits 1, which Claude Code shows and lets through (a broken hook never
 * blocks the session that has to fix it).
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

/** Finds the `)` that closes a `$(` opened just before `i`, skipping quotes; returns its index. */
function closing(src, i) {
  let depth = 1;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === "\\") j++;
    else if (c === "'") j = src.indexOf("'", j + 1) < 0 ? src.length : src.indexOf("'", j + 1);
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return j;
  }
  return src.length;
}

/**
 * The simple commands of a shell text, each as its words (quotes removed), with the commands inside `$(…)` and
 * backquotes as commands of their own. Redirection targets are not words of any command: they go to `targets`;
 * here-document bodies are nobody's words.
 */
export function commands(src, targets = []) {
  const out = [];
  let words = [];
  let word = null;
  let dropNext = false;
  const heredocs = [];
  const push = () => {
    if (word === null) return;
    if (dropNext) {
      dropNext = false;
      targets.push(word);
    } else words.push(word);
    word = null;
  };
  const end = () => {
    push();
    if (words.length) out.push(words);
    words = [];
  };
  const add = (s) => {
    word = (word ?? "") + s;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      if (src[i + 1] !== "\n") add(src[i + 1] ?? "");
      i++;
    } else if (c === "'") {
      const j = src.indexOf("'", i + 1);
      add(j < 0 ? src.slice(i + 1) : src.slice(i + 1, j));
      i = j < 0 ? src.length : j;
    } else if (c === '"') {
      let s = "";
      for (i++; i < src.length && src[i] !== '"'; i++) {
        if (src[i] === "\\" && i + 1 < src.length) s += src[++i];
        else if (src[i] === "$" && src[i + 1] === "(") {
          const j = closing(src, i + 2);
          out.push(...commands(src.slice(i + 2, j), targets));
          s += "$(…)";
          i = j;
        } else if (src[i] === "`") {
          const j = src.indexOf("`", i + 1) < 0 ? src.length : src.indexOf("`", i + 1);
          out.push(...commands(src.slice(i + 1, j), targets));
          i = j;
        } else s += src[i];
      }
      add(s);
    } else if (c === "$" && src[i + 1] === "(") {
      const j = closing(src, i + 2);
      out.push(...commands(src.slice(i + 2, j), targets));
      add("$(…)");
      i = j;
    } else if (c === "`") {
      const j = src.indexOf("`", i + 1) < 0 ? src.length : src.indexOf("`", i + 1);
      out.push(...commands(src.slice(i + 1, j), targets));
      add("$(…)");
      i = j;
    } else if (c === "#" && word === null) {
      while (i + 1 < src.length && src[i + 1] !== "\n") i++;
    } else if (c === "<" && src[i + 1] === "<" && src[i + 2] !== "<") {
      push();
      i += 2;
      const strip = src[i] === "-";
      if (strip) i++;
      while (src[i] === " " || src[i] === "\t") i++;
      let delim = "";
      while (i < src.length && !/[\s;&|<>()]/.test(src[i])) {
        if (src[i] !== "'" && src[i] !== '"' && src[i] !== "\\") delim += src[i];
        i++;
      }
      i--;
      heredocs.push({ delim, strip });
    } else if (c === "<" || c === ">" || (c === "&" && src[i + 1] === ">")) {
      if (word !== null && /^\d+$/.test(word)) word = null;
      push();
      while (src[i + 1] === ">" || src[i + 1] === "&" || src[i + 1] === "|" || src[i + 1] === "<")
        i++;
      while (src[i + 1] === " " || src[i + 1] === "\t") i++;
      dropNext = true;
    } else if (c === "\n") {
      end();
      // the bodies of the here-documents opened on this line: text, not commands
      for (const { delim, strip } of heredocs) {
        while (i + 1 < src.length) {
          const next = src.indexOf("\n", i + 1);
          const line = src.slice(i + 1, next < 0 ? src.length : next);
          i = next < 0 ? src.length : next;
          if ((strip ? line.replace(/^\t+/, "") : line) === delim) break;
        }
      }
      heredocs.length = 0;
    } else if (";&|()".includes(c)) {
      end();
    } else if (c === " " || c === "\t") {
      push();
    } else add(c);
  }
  end();
  return out;
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;

/**
 * The program a simple command really runs and its arguments, past what only wraps it: variable assignments, `env`,
 * `time`, `nice`, `nohup`, `timeout`, `xvfb-run`, `command`, `exec`, `stdbuf` and the test queue
 * (`node scripts/queue.mjs [--screen] --`). Returns the assignments too.
 */
export function unwrap(words) {
  const env = [];
  let w = [...words];
  for (;;) {
    while (w.length && ASSIGN.test(w[0])) env.push(w.shift());
    const p = basename(w[0] ?? "");
    if (p === "env") {
      w.shift();
      while (w.length && (w[0].startsWith("-") || ASSIGN.test(w[0]))) {
        const o = w.shift();
        if (ASSIGN.test(o)) env.push(o);
        else if (o === "-u" || o === "-C" || o === "-S") w.shift();
      }
    } else if (["time", "nohup", "command", "exec"].includes(p)) {
      w.shift();
      while (w.length && w[0].startsWith("-")) w.shift();
    } else if (p === "nice" || p === "stdbuf") {
      w.shift();
      while (w.length && w[0].startsWith("-")) if (["-n"].includes(w.shift())) w.shift();
    } else if (p === "timeout") {
      w.shift();
      while (w.length && w[0].startsWith("-")) if (["-s", "-k"].includes(w.shift())) w.shift();
      w.shift(); // the duration
    } else if (p === "xvfb-run") {
      w.shift();
      while (w.length && w[0].startsWith("-")) if (/^-[nsfpe]$/.test(w.shift())) w.shift();
    } else if (p === "node" && w[1] && basename(w[1]) === "queue.mjs") {
      const at = w.indexOf("--");
      w = at < 0 ? [] : w.slice(at + 1);
    } else break;
  }
  return { env, prog: w[0] ?? "", args: w.slice(1) };
}

/** Skips a package manager's own options (`--filter x`, `-C dir`, `-r`, …) and returns the rest. */
function pastOptions(args) {
  const valued = new Set([
    "--filter",
    "-F",
    "-C",
    "--dir",
    "--prefix",
    "--workspace",
    "-w",
    "--package",
    "-p",
  ]);
  const rest = [...args];
  while (rest.length && rest[0].startsWith("-")) {
    const o = rest.shift();
    if (valued.has(o) && !o.includes("=")) rest.shift();
  }
  return rest;
}

const PW_PACKAGES = /^(@playwright\/test|playwright)(@.*)?$/;
const PW_READ_ONLY = new Set([
  "show-report",
  "show-trace",
  "--version",
  "-V",
  "--help",
  "-h",
  "help",
]);

/** When a simple command runs Playwright: its arguments (after `playwright`); otherwise null. */
export function playwrightArgs(words) {
  const { prog, args } = unwrap(words);
  const p = basename(prog);
  if (p === "playwright") return args;
  if (p === "node" && args[0] && /playwright/.test(args[0]) && /cli\.js$/.test(args[0]))
    return args.slice(1);
  if (["npx", "bunx", "pnpx"].includes(p)) {
    const rest = pastOptions(args);
    return PW_PACKAGES.test(rest[0] ?? "") ? rest.slice(1) : null;
  }
  if (["pnpm", "npm", "yarn", "bun"].includes(p)) {
    const rest = pastOptions(args);
    const sub = rest[0];
    if (sub === "playwright") return rest.slice(1);
    if (["exec", "dlx", "x"].includes(sub)) {
      const after = pastOptions(rest.slice(1));
      return PW_PACKAGES.test(after[0] ?? "") ? after.slice(1) : null;
    }
    // the root package.json's own "e2e" script is a bare `playwright test`
    const script = ["run", "run-script"].includes(sub) ? rest[1] : sub;
    if (script === "e2e" && !args.some((a) => a.startsWith("--filter") || a === "-F" || a === "-C"))
      return ["test"];
  }
  return null;
}

/** The make target that runs what a Playwright command asked for, said as the command to use. */
function makeFor(args) {
  const at = args.findIndex((a) => a === "-c" || a === "--config" || a.startsWith("--config="));
  const config =
    at < 0 ? "" : args[at].startsWith("--config=") ? args[at].slice(9) : (args[at + 1] ?? "");
  const target = /boni-desktop/.test(config)
    ? "e2e-boni-desktop"
    : /calendar-desktop/.test(config)
      ? "e2e-calendar-desktop"
      : /boni/.test(config)
        ? "e2e-boni"
        : "e2e";
  const skip = new Set(at < 0 ? [] : [at, at + 1]);
  const rest = args.filter((a, i) => !skip.has(i) && a !== "test");
  if (target === "e2e" || rest.length === 0) return `make ${target}`;
  return `make ${target} ARGS="${rest.join(" ")}"`;
}

/** Git's own options before its subcommand (`-C dir`, `-c key=value`, …), and the subcommand with its arguments. */
function gitParts(args) {
  const config = [];
  const rest = [...args];
  while (rest.length && rest[0].startsWith("-")) {
    const o = rest.shift();
    if (o === "-c") config.push(rest.shift() ?? "");
    else if (o.startsWith("-c") && o.length > 2) config.push(o.slice(2));
    else if (o.startsWith("--config-env")) config.push(o.includes("=") ? o : (rest.shift() ?? ""));
    else if (["-C", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(o))
      rest.shift();
  }
  return { config, sub: rest[0] ?? "", rest: rest.slice(1) };
}

/** `git commit`'s short options that take a value: what follows them in a cluster is that value, not more options. */
const COMMIT_VALUED = new Set(["m", "F", "C", "c", "t", "u", "S"]);

function skipsHooks(sub, args) {
  let value = false; // the previous word was an option whose value is this word
  for (const a of args) {
    if (value) {
      value = false;
      continue;
    }
    if (a === "--") break;
    if (a.length >= 9 && "--no-verify".startsWith(a)) return true;
    if (sub === "commit" && /^-[^-]/.test(a)) {
      const cluster = a.slice(1);
      for (let k = 0; k < cluster.length; k++) {
        if (cluster[k] === "n") return true;
        if (COMMIT_VALUED.has(cluster[k])) {
          value = k === cluster.length - 1 && !["u", "S"].includes(cluster[k]);
          break;
        }
      }
    }
    if (
      sub === "commit" &&
      ["--message", "--file", "--reuse-message", "--reedit-message", "--template"].includes(a)
    ) {
      value = true;
    }
  }
  return false;
}

const HOOKS_PATH = /core\.hookspath/i;
const STAMP_WRITERS = new Set(["touch", "cp", "mv", "tee", "ln", "install", "dd", "rsync"]);

/** Why the shell text must not run, or null. */
export function refusal(command) {
  const targets = [];
  const cmds = commands(command, targets);
  for (const words of cmds) {
    const { env, prog, args } = unwrap(words);
    const p = basename(prog);

    // a shell or eval running a text: what that text runs is checked as well
    if (["sh", "bash", "zsh", "dash"].includes(p)) {
      const at = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
      if (at >= 0 && args[at + 1] !== undefined) {
        const inner = refusal(args[at + 1]);
        if (inner) return inner;
      }
    }
    if (p === "eval") {
      const inner = refusal(args.join(" "));
      if (inner) return inner;
    }

    const pw = playwrightArgs(words);
    if (pw && !PW_READ_ONLY.has(pw[0] ?? "")) {
      return (
        `Refused (T-18): Playwright runs only through make, which waits its turn in the test queue every worktree ` +
        `shares (T-08) and builds and starts what the suite needs. Use instead:\n    ${makeFor(pw)}\n` +
        `ARGS passes spec files or options to the single-suite targets (make e2e-boni, make e2e-boni-desktop, ` +
        `make e2e-calendar-desktop). Reading a report needs no make: playwright show-report / show-trace.`
      );
    }

    if (env.some((e) => HOOKS_PATH.test(e))) {
      return "Refused (T-14, T-15): this sets core.hooksPath through the environment, which turns off the repo's git hooks.";
    }
    if (p === "git") {
      const { config, sub, rest } = gitParts(args);
      if (config.some((c) => HOOKS_PATH.test(c))) {
        return "Refused (T-14, T-15): `git -c core.hooksPath=…` runs git without the repo's hooks. Run it plainly.";
      }
      if (sub === "config" && rest.some((a) => HOOKS_PATH.test(a))) {
        const reads = rest.some((a) =>
          ["--get", "--get-all", "--show-origin", "-l", "--list", "get"].includes(a),
        );
        const bare = rest.length === 1;
        if (!reads && !bare) {
          return "Refused (T-14, T-15): core.hooksPath is set by make setup (scripts/git-hooks) and is not changed by hand.";
        }
      }
      if (skipsHooks(sub, rest)) {
        return (
          `Refused (T-14, T-15): \`git ${sub}\` without its hooks. The hooks refuse a commit on main and a commit or ` +
          "push of code make check did not pass. Do what the hook's message says instead: a branch first, or\n" +
          "    make check && git commit … && git push"
        );
      }
    }

    // the check's stamps are written by make check alone
    const touchesStamps = args.some((a) => a.includes("boni-checked"));
    const runsStamping =
      p === "node" &&
      args[0] &&
      basename(args[0]) === "commit-rules.mjs" &&
      ["begin", "passed"].includes(args[1]);
    if (runsStamping || (STAMP_WRITERS.has(p) && touchesStamps)) {
      return "Refused (T-15): the stamp that a check passed is written by make check alone. Run make check.";
    }
  }
  if (targets.some((t) => t.includes("boni-checked"))) {
    return "Refused (T-15): the stamp that a check passed is written by make check alone. Run make check.";
  }
  return null;
}

function main() {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (input.tool_name !== "Bash") return;
  const why = refusal(String(input.tool_input?.command ?? ""));
  if (why) {
    process.stderr.write(`${why}\n`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    process.stderr.write(
      `boni: WARNING: scripts/claude-hook.mjs failed (${e?.message}); the command goes on unchecked\n`,
    );
    process.exit(1);
  }
}
