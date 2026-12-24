// The real server over HTTP for the tests of what a turn of the conversation does with his automations
// (assistantRuns.test.ts): one account, a scripted planner (no model, no network), a personal device and Boni's MCP.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type Reply } from "@boni/agent";
import { issueSession } from "@boni/identity";
import { AgentHost } from "../agent.ts";
import { addUser } from "../auth.ts";
import { openDb } from "../db.ts";
import { Feeds } from "../feeds.ts";
import { makeApp, serve } from "../http.ts";
import { LoginGuard } from "../limits.ts";
import { seeded } from "./run.test-util.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const DEVICE = "portatil-ejemplo";

export interface TurnSaid {
  run: string;
  status: string;
  error: string | null;
  replies: Reply[];
  pending: {
    kind: string;
    id: string;
    control?: string;
    view: { rows: { arg: string; value: string; name?: string; detail?: string; empty?: true }[] };
  } | null;
  proposals: string[];
  changed: boolean;
  touched?: string[];
}

export async function turnServer(name: string) {
  const dir = mkdtempSync(join(tmpdir(), `boni-${name}-`));
  const db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  const plans: unknown[] = [];
  /** What the planner was given, turn by turn. */
  const given: Record<string, unknown>[] = [];
  const planner = fakePlanner([]);
  planner.complete = async (r) => {
    given.push((r as { input: Record<string, unknown> }).input);
    return { json: plans.shift(), usage: { input: 1, output: 1 }, model: "fake" };
  };
  const host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner } });
  const app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  const server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const store = host.store(1);
  seeded(store);
  const login = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device: DEVICE }),
  });
  const { token } = (await login.json()) as { token: string };
  const mcp = issueSession(db, "elena", "claude-code", { listener: "tailnet" })?.token as string;
  const send = async (method: string, path: string, body?: unknown, as = token) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${as}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  const said = async (path: string, body: unknown) =>
    (await send("POST", path, body)).body as unknown as TurnSaid;
  return {
    store,
    host,
    given,
    send,
    trust: (t: "personal" | "shared") =>
      db.prepare("UPDATE devices SET trust = ? WHERE name = ?").run(t, DEVICE),
    /** A turn whose plan is these steps. */
    turn: (text: string, steps: unknown[], more: Record<string, unknown> = {}) => {
      plans.push({ version: 1, steps });
      return said("/api/agent/turn", { text, ...more });
    },
    yes: (t: TurnSaid) =>
      said("/api/agent/confirm", { run: t.run, confirmation: t.pending?.id ?? "" }),
    no: (t: TurnSaid) =>
      said("/api/agent/decline", { run: t.run, confirmation: t.pending?.id ?? "" }),
    answer: (t: TurnSaid, a: Record<string, unknown>) =>
      said("/api/agent/answer", { run: t.run, ask: t.pending?.id ?? "", ...a }),
    /** The conversation as another device reads it, its last turn. */
    async last() {
      const { conversations } = (await send("GET", "/api/agent/conversations")).body as {
        conversations: { id: string }[];
      };
      const c = await send("GET", `/api/agent/conversations/${conversations[0]?.id}`);
      return (c.body.turns as (TurnSaid & { corrected: boolean })[]).at(-1);
    },
    async tool(tool: string, args: Record<string, unknown> = {}) {
      const params = { name: tool, arguments: args };
      const r = await send(
        "POST",
        "/api/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params },
        mcp,
      );
      const { content, isError } = r.body.result as {
        content: { text: string }[];
        isError: boolean;
      };
      const words = content[0]?.text ?? "";
      return { error: isError, text: words, json: isError ? null : JSON.parse(words) };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      app.close();
      host.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
