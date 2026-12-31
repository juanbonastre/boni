/**
 * One call to Claude Code (docs/suscripciones.md, D-126): the official program, unmodified, signed in by the owner
 * inside this box. It is asked for one text and given nothing to act with: no tools, no MCP servers, no hooks,
 * no settings, no memory files, no session kept. Its environment is this file's list and no more, and its working
 * folder is an empty one of this call.
 *
 * Without a single tool it would still open files by itself: `@/a/path` anywhere in what it is given is replaced by
 * that file's contents (seen with 2.1.358), and a mail of the owner's may say that. So the attachments are off and no
 * `@` reaches it: the request goes as JSON with each one written as its escape, which the model reads the same.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MAX_ANSWER_BYTES,
  type PlanAnswer,
  type PlanCode,
  type PlanModel,
} from "@boni/subscription";

export interface ClaudeAt {
  /** The program, by its whole path. */
  claude: string;
  /** The folder where it keeps its own sign-in. Nothing of Boni reads it. */
  config: string;
  /** Tests only: where a stand-in of the provider listens, and its invented sign-in. */
  testEnv?: Record<string, string>;
}

type Out = PlanAnswer extends infer A ? (A extends PlanAnswer ? Omit<A, "id"> : never) : never;
const no = (error: PlanCode): Out => ({ ok: false, error });

/** What it writes at most, thinking included (the planner's own room, packages/agent). */
const MAX_OUTPUT_TOKENS = 16_000;

/** The whole of its environment: nothing of this process's goes in (a key there would be charged instead of the plan). */
export const environment = (at: ClaudeAt, home: string): Record<string, string> => ({
  PATH: "/usr/local/bin:/usr/bin:/bin",
  HOME: home,
  TMPDIR: home,
  LANG: "C.UTF-8",
  CLAUDE_CONFIG_DIR: at.config,
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  CLAUDE_CODE_DISABLE_FILE_MENTIONS: "1",
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_ULTRATHINK: "1",
  // The day too: this box is on another clock than the owner, and Boni says theirs in the request.
  CLAUDE_CODE_DISABLE_CURRENT_DATE: "1",
  CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_AUTOUPDATER: "1",
  CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(MAX_OUTPUT_TOKENS),
  CLAUDE_CODE_MAX_RETRIES: "2",
  ...at.testEnv,
});

export const flags = (model: PlanModel, systemFile: string): string[] => [
  "-p",
  "--model",
  model,
  "--effort",
  "medium",
  "--tools",
  "",
  "--disallowedTools",
  "*",
  "--strict-mcp-config",
  "--setting-sources",
  "",
  "--disable-slash-commands",
  "--safe-mode",
  "--no-chrome",
  "--no-session-persistence",
  "--permission-mode",
  "dontAsk",
  "--max-turns",
  "1",
  "--system-prompt-file",
  systemFile,
  "--output-format",
  "json",
];

/** The request as it is written to it: JSON, with no `@` in it. */
export const written = (input: unknown): string => JSON.stringify(input).replaceAll("@", "\\u0040");

/** Runs it once: what it printed, or why it did not (`cut`: `signal`; `timeout`; `size`). It never outlives the call. */
function run(
  at: ClaudeAt,
  args: string[],
  dir: string,
  o: { input?: string; ms: number; signal?: AbortSignal | undefined },
): Promise<{ out: string; code: number | null; cut: null | "aborted" | "timeout" | "size" }> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    let out = "";
    let size = 0;
    let cut: null | "aborted" | "timeout" | "size" = null;
    let hard: NodeJS.Timeout | undefined;
    // Its own group, so nothing it started stays behind either.
    const kill = (how: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, how);
      } catch {
        // Already gone.
      }
    };
    const stop = (why: "aborted" | "timeout" | "size") => {
      if (cut) return;
      cut = why;
      kill("SIGTERM");
      hard = setTimeout(() => kill("SIGKILL"), 2_000);
    };
    const aborted = () => stop("aborted");
    const timer = setTimeout(() => stop("timeout"), o.ms);
    const end = (code: number | null) => {
      clearTimeout(timer);
      clearTimeout(hard);
      o.signal?.removeEventListener("abort", aborted);
      kill("SIGKILL");
      resolve({ out, code, cut });
    };
    child = spawn(at.claude, args, {
      cwd: dir,
      env: environment(at, dir),
      // What it complains of may carry the request or who the owner is: nobody reads it.
      stdio: ["pipe", "pipe", "ignore"],
      detached: true,
    });
    child.once("error", () => end(null));
    child.once("close", (code) => end(code));
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (d: string) => {
      size += Buffer.byteLength(d);
      if (size > MAX_ANSWER_BYTES) stop("size");
      else out += d;
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(o.input ?? "");
    if (o.signal?.aborted) aborted();
    else o.signal?.addEventListener("abort", aborted, { once: true });
  });
}

/** `f` with an empty folder of its own, removed after. */
async function inFolder<T>(f: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "boni-ask-"));
  try {
    return await f(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const parsed = (text: string): Record<string, unknown> | null => {
  try {
    const x = JSON.parse(text) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * Whether it is signed in with a plan, as it says itself. Its answer also has the account's address and organization:
 * only the way it signed in is looked at. A key of the API counts as signed out: that would be charged.
 */
async function signedIn(at: ClaudeAt, dir: string, signal?: AbortSignal): Promise<boolean> {
  const r = await run(at, ["auth", "status", "--json"], dir, { ms: 20_000, signal });
  const s = parsed(r.out);
  return s?.loggedIn === true && (s.authMethod === "claude.ai" || s.authMethod === "oauth_token");
}

export const status = (at: ClaudeAt, signal?: AbortSignal): Promise<Out> =>
  inFolder(async (dir) => {
    const v = await run(at, ["--version"], dir, { ms: 20_000, signal });
    const version = /^(\d+\.\d+\.\d+)\b/.exec(v.out)?.[1];
    if (!version) return no("failed");
    return (await signedIn(at, dir, signal))
      ? { ok: true, ready: true, version }
      : no("signed-out");
  });

/** Why the provider refused, by its status alone: its words stay here. */
const refused = (s: number): PlanCode =>
  s === 401 || s === 403
    ? "signed-out"
    : s === 429
      ? "limit"
      : s === 404
        ? "no-model"
        : s === 413
          ? "too-long"
          : s === 529
            ? "overloaded"
            : s === 504
              ? "timeout"
              : s >= 500
                ? "server-error"
                : "failed";

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

export const ask = (
  at: ClaudeAt,
  q: { model: PlanModel; system: string; input: unknown; ms: number },
  signal?: AbortSignal,
): Promise<Out> =>
  inFolder(async (dir) => {
    // Looked at before every call: signed in again with a key of the API, the program would use it, and charge it.
    if (!(await signedIn(at, dir, signal))) return no(signal?.aborted ? "failed" : "signed-out");
    const system = join(dir, "system.txt");
    await writeFile(system, q.system, { mode: 0o600 });
    const r = await run(at, flags(q.model, system), dir, {
      input: written(q.input),
      ms: q.ms,
      signal,
    });
    if (r.cut)
      return no(r.cut === "timeout" ? "timeout" : r.cut === "size" ? "bad-body" : "failed");
    const a = parsed(r.out);
    if (!a || a.is_error === true || typeof a.result !== "string") {
      // Codes of its own first, then the provider's status; never the sentence it writes beside them.
      if (a?.terminal_reason === "prompt_too_long" || a?.api_error === "prompt_too_long")
        return no("too-long");
      if (a?.api_error === "max_output_tokens") return no("max-tokens");
      if (a?.stop_reason === "refusal") return no("refusal");
      if (a?.api_error === "connection_failed") return no("network");
      const s = a?.api_error_status;
      if (typeof s === "number") return no(refused(s));
      // It says why in words, for a person at a terminal: whether it is signed in is asked, never read there.
      return no((await signedIn(at, dir)) ? "failed" : "signed-out");
    }
    if (a.stop_reason === "max_tokens") return no("max-tokens");
    if (a.stop_reason === "refusal") return no("refusal");
    const u = (a.usage ?? {}) as Record<string, unknown>;
    // The model that wrote it: the one asked for, unless the provider put another in its place.
    const by = Object.entries((a.modelUsage ?? {}) as Record<string, { outputTokens?: unknown }>)
      .sort((x, y) => num(y[1]?.outputTokens) - num(x[1]?.outputTokens))
      .map(([m]) => m.replace(/\[.*$/, ""))[0];
    return {
      ok: true,
      text: a.result,
      model: by && /^claude-[a-z0-9.-]{1,50}$/.test(by) ? by : q.model,
      input:
        num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens),
      output: num(u.output_tokens),
    };
  });
