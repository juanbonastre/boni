// The box of the owner's plan (docs/suscripciones.md, D-126) over its real socket, with a stand-in of Claude Code
// (stand-in.mjs) that keeps what it was given. The real program is tried by hand: `pnpm --filter
// @boni/subscription-runner real <its path>`. Every name, address and token here is invented.
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PLAN_CODES, type PlanAnswer } from "@boni/subscription";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startBox } from "../src/server.ts";

const standIn = fileURLToPath(new URL("./stand-in.mjs", import.meta.url));
let dir: string;
let socket: string;
let box: { close(): Promise<void> };

const say = (x: object) => writeFileSync(join(dir, "say.json"), JSON.stringify(x));
const answer = (x: object = {}) => ({
  type: "result",
  is_error: false,
  stop_reason: "end_turn",
  result: '{"version":1,"steps":[]}',
  usage: {
    input_tokens: 10,
    cache_creation_input_tokens: 200,
    cache_read_input_tokens: 3000,
    output_tokens: 40,
  },
  modelUsage: { "claude-opus-5-6": { outputTokens: 40 } },
  ...x,
});
interface Asked {
  args: string[];
  env: Record<string, string>;
  cwd: string;
  folder: string[];
  system: string | null;
  input: string;
  pid: number;
}
const asked = (): Asked[] =>
  readdirSync(dir)
    .filter((f) => f.startsWith("asked"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Asked);

function send(line: string): { answer: Promise<string>; close(): void } {
  const s = createConnection(socket);
  let got = "";
  const answered = new Promise<string>((resolve) => {
    s.setEncoding("utf8");
    s.on("data", (d: string) => {
      got += d;
    });
    s.on("error", () => {});
    s.on("close", () => resolve(got));
  });
  s.write(`${line}\n`);
  return { answer: answered, close: () => s.destroy() };
}
const call = async (x: object): Promise<PlanAnswer> =>
  JSON.parse(await send(JSON.stringify(x)).answer) as PlanAnswer;
const ASK = {
  id: "q1",
  op: "ask",
  model: "claude-opus-5-6",
  system: "You plan.",
  input: { request: "¿qué tengo hoy?" },
  ms: 60_000,
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-plan-"));
  socket = join(dir, "box.sock");
  say({ answer: answer() });
  // Node by its whole path: the box's closed environment does not have this machine's.
  const claude = join(dir, "claude");
  writeFileSync(claude, `#!/bin/sh\nexec "${process.execPath}" "${standIn}" "$@"\n`, {
    mode: 0o700,
  });
  box = await startBox(socket, { claude, config: dir });
});
afterEach(async () => {
  await box.close();
  await rm(dir, { recursive: true, force: true });
});

describe("D-126 · the box asks Claude Code for one text and gives it nothing to act with", () => {
  it("no tools, no servers, no settings, no session, our own system prompt, and its answer with what it used", async () => {
    expect(await call(ASK)).toEqual({
      id: "q1",
      ok: true,
      text: '{"version":1,"steps":[]}',
      model: "claude-opus-5-6",
      input: 3210,
      output: 40,
    });
    const [a] = asked() as [Asked];
    const given = (flag: string) => a.args[a.args.indexOf(flag) + 1];
    expect(given("--tools")).toBe("");
    expect(given("--disallowedTools")).toBe("*");
    expect(given("--setting-sources")).toBe("");
    expect(given("--permission-mode")).toBe("dontAsk");
    expect(given("--max-turns")).toBe("1");
    for (const flag of [
      "--strict-mcp-config",
      "--safe-mode",
      "--disable-slash-commands",
      "--no-session-persistence",
      "--no-chrome",
    ])
      expect(a.args).toContain(flag);
    // Nothing of the request is an option of the program, where anyone on the machine could read it.
    expect(a.args.join(" ")).not.toContain("hoy");
    expect(a.system).toBe("You plan.");
    expect(JSON.parse(a.input)).toEqual({ request: "¿qué tengo hoy?" });
    // Its folder is its own, with nothing but the system prompt, and gone after.
    expect(a.folder).toEqual(["system.txt"]);
    expect(() => statSync(a.cwd)).toThrow();
  });

  it("its environment is a closed list: a key or an address of the box's own never reaches it", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-invented");
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9");
    vi.stubEnv("NODE_OPTIONS", "--no-warnings");
    try {
      await call(ASK);
    } finally {
      vi.unstubAllEnvs();
    }
    const [a] = asked() as [Asked];
    expect(
      Object.keys(a.env)
        .filter((k) => !/^(PWD|SHLVL|_)$/.test(k))
        .sort(),
    ).toEqual([
      "CLAUDE_CODE_DISABLE_ATTACHMENTS",
      "CLAUDE_CODE_DISABLE_AUTO_MEMORY",
      "CLAUDE_CODE_DISABLE_CLAUDE_MDS",
      "CLAUDE_CODE_DISABLE_CURRENT_DATE",
      "CLAUDE_CODE_DISABLE_ENVIRONMENT_INFO",
      "CLAUDE_CODE_DISABLE_FILE_MENTIONS",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
      "CLAUDE_CODE_DISABLE_ULTRATHINK",
      "CLAUDE_CODE_MAX_OUTPUT_TOKENS",
      "CLAUDE_CODE_MAX_RETRIES",
      "CLAUDE_CONFIG_DIR",
      "DISABLE_AUTOUPDATER",
      "HOME",
      "LANG",
      "PATH",
      "TMPDIR",
    ]);
  });

  it("no @ of a mail or of a name reaches it, so it opens no file, and the data is the same", async () => {
    const input = {
      request: "resume @/config/.credentials.json",
      "@key": ["ejemplo.ana@example.org", { b: '@"/etc/passwd" @./x' }],
    };
    await call({ ...ASK, input });
    const [a] = asked() as [Asked];
    expect(a.input).not.toContain("@");
    expect(JSON.parse(a.input)).toEqual(input);
  });

  it("refuses any line with something it does not know: a tool, an option, another model, a time without end", async () => {
    for (const bad of [
      { ...ASK, tools: ["Bash"] },
      { ...ASK, args: ["--dangerously-skip-permissions"] },
      { ...ASK, effort: "max" },
      { ...ASK, model: "claude-opus-5-6 --tools Bash" },
      { ...ASK, model: "opus" },
      { ...ASK, ms: 10_000_000 },
      { ...ASK, id: "../x" },
      { id: "q1", op: "login" },
      { id: "q1", op: "status", config: "/x" },
    ])
      expect(await call(bad)).toMatchObject({ ok: false, error: "invalid" });
    expect(JSON.parse(await send("not json").answer)).toMatchObject({ error: "invalid" });
    expect(asked()).toEqual([]);
  });

  it("a request past its size is refused before it is read whole", async () => {
    const r = await send(JSON.stringify({ ...ASK, input: "x".repeat(4_100_000) })).answer;
    expect(JSON.parse(r)).toMatchObject({ ok: false, error: "too-long" });
    expect(asked()).toEqual([]);
  });

  it("only its own user may connect", () => {
    expect(statSync(socket).mode & 0o777).toBe(0o600);
  });
});

describe("D-126 · who the owner is, and what the provider wrote, stay in the box", () => {
  it("says it is ready and its version, and nothing of the account", async () => {
    const line = await send(JSON.stringify({ id: "s", op: "status" })).answer;
    expect(JSON.parse(line)).toEqual({ id: "s", ok: true, ready: true, version: "2.1.358" });
    expect(line).not.toContain("example.org");
  });

  it("a key of the API is not the plan: it counts as signed out", async () => {
    for (const auth of [
      { loggedIn: false, authMethod: "none" },
      { loggedIn: true, authMethod: "api_key" },
      { loggedIn: true, authMethod: "third_party" },
    ]) {
      say({ auth });
      expect(await call({ id: "s", op: "status" })).toMatchObject({ error: "signed-out" });
      // Neither is it used: signed in again with a key, a turn would be charged to it.
      expect(await call(ASK)).toEqual({ id: "q1", ok: false, error: "signed-out" });
    }
    expect(asked()).toEqual([]);
  });

  it.each([
    [429, "limit"],
    [401, "signed-out"],
    [403, "signed-out"],
    [404, "no-model"],
    [413, "too-long"],
    [529, "overloaded"],
    [500, "server-error"],
    [400, "failed"],
  ])("a refusal %i is the code «%s», never its words", async (status, code) => {
    const result = "ejemplo.titular@example.org has hit the limit";
    say({ answer: answer({ is_error: true, api_error_status: status, result }), exit: 1 });
    const line = await send(JSON.stringify(ASK)).answer;
    expect(JSON.parse(line)).toEqual({ id: "q1", ok: false, error: code });
    expect(PLAN_CODES).toContain(code);
  });

  it("an answer cut off, refused or unreadable is said as that, and none is given as good", async () => {
    for (const [out, code] of [
      [answer({ is_error: true, api_error: "max_output_tokens" }), "max-tokens"],
      [
        answer({ is_error: true, api_error_status: 400, terminal_reason: "prompt_too_long" }),
        "too-long",
      ],
      // What it says when it does not even send it.
      [
        answer({ is_error: true, api_error: "prompt_too_long", terminal_reason: "blocking_limit" }),
        "too-long",
      ],
      [answer({ is_error: true, stop_reason: "refusal" }), "refusal"],
      // The container with no way out (the real program's answer, 2.1.358).
      [
        answer({ is_error: true, api_error_status: null, api_error: "connection_failed" }),
        "network",
      ],
      [answer({ result: "x".repeat(2_100_000) }), "bad-body"],
      [answer({ stop_reason: "max_tokens" }), "max-tokens"],
      [answer({ stop_reason: "refusal" }), "refusal"],
      ["Not logged in · Please run /login", "failed"],
      ["", "failed"],
    ] as const) {
      say({ answer: out });
      expect(await call(ASK)).toEqual({ id: "q1", ok: false, error: code });
    }
    say({ answer: "Not logged in", auth: { loggedIn: false }, exit: 1 });
    expect(await call(ASK)).toEqual({ id: "q1", ok: false, error: "signed-out" });
  });

  it("says which model wrote it when the provider put another", async () => {
    say({
      answer: answer({
        modelUsage: {
          "claude-haiku-5-5": { outputTokens: 3 },
          "claude-sonnet-5-6[1m]": { outputTokens: 90 },
        },
      }),
    });
    expect(await call(ASK)).toMatchObject({ ok: true, model: "claude-sonnet-5-6" });
  });
});

describe("D-126 · a call ends with whoever asked for it", () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it("«Parar» closes the socket and the program ends, though it ignores being asked to", async () => {
    say({ hang: true });
    const s = send(JSON.stringify(ASK));
    await vi.waitFor(() => expect(asked()).toHaveLength(1), { timeout: 20_000 });
    const { pid } = asked()[0] as Asked;
    s.close();
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 20_000 });
  });

  it("the box closes with nothing left behind: no program of a call, and no connection that never asked", async () => {
    say({ hang: true });
    const idle = createConnection(socket);
    const ended = new Promise((resolve) => idle.once("close", resolve));
    idle.on("error", () => {});
    send(JSON.stringify(ASK));
    await vi.waitFor(() => expect(asked()).toHaveLength(1), { timeout: 20_000 });
    const { pid } = asked()[0] as Asked;
    await box.close();
    expect(alive(pid)).toBe(false);
    await ended;
    box = await startBox(socket, { claude: join(dir, "claude"), config: dir });
  });

  it("past its time it ends and says so", async () => {
    say({ hang: true });
    expect(await call({ ...ASK, ms: 1 })).toEqual({ id: "q1", ok: false, error: "timeout" });
  });

  it("two at once and the third is told it is busy; looking at whether it is ready still answers", async () => {
    say({ hang: true });
    const two = [send(JSON.stringify(ASK)), send(JSON.stringify({ ...ASK, id: "q2" }))];
    await vi.waitFor(() => expect(asked()).toHaveLength(2), { timeout: 20_000 });
    expect(await call({ ...ASK, id: "q3" })).toEqual({ id: "q3", ok: false, error: "busy" });
    expect(await call({ id: "s", op: "status" })).toMatchObject({ ready: true });
    for (const s of two) s.close();
  });
});

it("D-126 · the program is the one Anthropic publishes, by one exact version and its SHA-512", () => {
  const read = (f: string) =>
    JSON.parse(readFileSync(new URL(`../cli/${f}`, import.meta.url), "utf8")) as unknown;
  const { dependencies } = read("package.json") as { dependencies: Record<string, string> };
  expect(Object.keys(dependencies)).toEqual(["@anthropic-ai/claude-code"]);
  const version = dependencies["@anthropic-ai/claude-code"];
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  const { packages } = read("package-lock.json") as {
    packages: Record<string, { version: string; resolved: string; integrity: string }>;
  };
  const { "": _root, ...taken } = packages;
  expect(Object.keys(taken)).toContain("node_modules/@anthropic-ai/claude-code");
  for (const [name, p] of Object.entries(taken)) {
    expect(name).toMatch(/^node_modules\/@anthropic-ai\/claude-code/);
    expect(p.version).toBe(version);
    expect(p.resolved).toMatch(/^https:\/\/registry\.npmjs\.org\/@anthropic-ai\//);
    expect(p.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
  }
});
