/**
 * «Pedir a Boni» and «Escribir con IA» with a real model (docs/automatizaciones.md AU-141, AU-39; phase F19), outside
 * CI and run by hand with a budget (AGENTS.md). The cases and their graders are in `lib/asking.ts`: invented data only,
 * each in a store of its own under the system's temp, removed after. It prints a line per case and what it spent; it
 * writes nothing to the repo.
 *
 *   OPENROUTER_API_KEY=... node apps/server/eval/automations.ts [anthropic/claude-haiku-5.5] --max-cost=1
 *   ANTHROPIC_API_KEY=... node apps/server/eval/automations.ts [claude-haiku-4-5]
 *
 * `--max-cost=<dollars>` (1 without it) is a hard cap: once the calls have spent it, no other call is made (`capped`).
 * `--only=<text>` runs the cases whose name has it and `--times=<n>` runs each n times. A case not as expected prints
 * what the server gave, which holds only the invented data. `--dry` calls no model and needs no key: it measures how
 * big each request is. Behind a proxy, Node's fetch needs NODE_USE_ENV_PROXY=1.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { anthropicCost, type ModelProvider } from "@boni/agent";
import { capped, evalKeys, evalProvider, maxCostFlag, newSpend } from "@boni/agent/evals";
import { ASK_CASES, evalAsking } from "./lib/asking.ts";

const argv = process.argv.slice(2);
const flag = (name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const dry = argv.includes("--dry");
const only = flag("only");
const times = Math.max(1, Math.floor(Number(flag("times") ?? 1)) || 1);
const maxCost = maxCostFlag(argv, 1);
const keys = evalKeys();
if (!dry && !keys) {
  console.error("no ANTHROPIC_API_KEY nor OPENROUTER_API_KEY: nothing to call (try --dry)");
  process.exit(2);
}
const model =
  argv.find((a) => !a.startsWith("--")) ??
  (keys?.router ? "anthropic/claude-haiku-5.5" : "claude-haiku-4-5");
const cases = ASK_CASES.filter((c) => !only || c.name.includes(only)).flatMap((c) =>
  Array.from({ length: times }, () => c),
);

const spend = newSpend();
const sizes: number[] = [];
const measuring: ModelProvider = {
  id: "dry",
  privacy: "local",
  async complete(req) {
    sizes.push(req.system.length + JSON.stringify(req.input).length);
    return { json: { cannot: "dry" }, usage: { input: 0, output: 0, cost: 0 }, model: "dry" };
  },
};

const dir = mkdtempSync(join(tmpdir(), "boni-eval-box-"));
const socket = join(dir, "box.sock");
// The box as a server has it, a process of its own; its first line says that it listens. It is given none of the keys.
const box = spawn(
  process.execPath,
  [fileURLToPath(new URL("../../sandbox/src/main.ts", import.meta.url))],
  {
    env: { PATH: process.env.PATH ?? "", BONI_SANDBOX_SOCKET: socket },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
await Promise.race([
  once(box.stdout, "data"),
  once(box, "exit").then(() => Promise.reject(new Error("the box did not start"))),
]);
const t0 = Date.now();
try {
  console.error(dry ? "… dry run: no model is called" : `… ${model}`);
  const provider =
    dry || !keys ? measuring : capped(evalProvider(keys, model, true), maxCost, spend);
  const r = await evalAsking(provider, socket, {
    cases,
    each: (c) => {
      if (dry) return;
      console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name}${c.note ? ` (${c.note})` : ""}`);
      if (c.detail) console.log(`     ${c.detail}`);
    },
  });
  if (dry) {
    // Spanish JSON runs at about three characters a token; a model that reasons writes some thousands more of output.
    const tokens = Math.round(sizes.reduce((n, s) => n + s, 0) / 3);
    const price = anthropicCost(
      model.replace(/^anthropic\//, "").replaceAll(".", "-"),
      tokens,
      2000 * sizes.length,
    );
    console.log(
      `${sizes.length} calls, ~${tokens} input tokens (the largest ~${Math.round(Math.max(0, ...sizes) / 3)})`,
    );
    console.log(`at ${model}'s price with ~2000 output tokens a call: ~$${price.toFixed(2)}`);
  } else {
    console.log(
      `\n${model}: ${r.right}/${r.total} as expected, ${Math.round((Date.now() - t0) / 1000)} s`,
    );
    console.log(`spent $${spend.cost.toFixed(4)} of $${maxCost} in ${spend.calls} calls`);
    process.exitCode = r.right === r.total ? 0 : 1;
  }
} finally {
  box.kill();
  rmSync(dir, { recursive: true, force: true });
}
