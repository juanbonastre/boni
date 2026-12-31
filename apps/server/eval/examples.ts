/**
 * The examples «Revisar instrucciones» suggests to an «Agente», with real models (docs/automatizaciones.md AU-211,
 * D-118), outside CI and run by hand with a budget (AGENTS.md). The cases and their graders are in `lib/examples.ts`:
 * invented data only, each in a store of its own under the system's temp, removed after. It prints a line per case and
 * what it spent; it writes nothing to the repo.
 *
 *   OPENROUTER_API_KEY=... node apps/server/eval/examples.ts [anthropic/claude-haiku-5.5] --reviewer=<model> --max-cost=0.5
 *   ANTHROPIC_API_KEY=... node apps/server/eval/examples.ts [claude-haiku-4-5]
 *
 * The first model is the «Agente»'s, and the «Revisora»'s too without `--reviewer`. `--max-cost=<dollars>` (0.5 without
 * it) is a hard cap over both: once the calls have spent it, no other call is made (`capped`). `--only=<text>` runs the
 * cases whose name has it and `--times=<n>` runs each n times. `--dry` calls no model and needs no key: it measures how
 * big each request is and what they would cost. Behind a proxy, Node's fetch needs NODE_USE_ENV_PROXY=1.
 */
import { anthropicCost, type ModelProvider, type ModelRequest } from "@boni/agent";
import { capped, evalKeys, evalProvider, maxCostFlag, newSpend } from "@boni/agent/evals";
import { EXAMPLE_CASES, evalExamples } from "./lib/examples.ts";

const argv = process.argv.slice(2);
const flag = (name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const dry = argv.includes("--dry");
const only = flag("only");
const times = Math.max(1, Math.floor(Number(flag("times") ?? 1)) || 1);
const maxCost = maxCostFlag(argv, 0.5);
const keys = evalKeys();
if (!dry && !keys) {
  console.error("no ANTHROPIC_API_KEY nor OPENROUTER_API_KEY: nothing to call (try --dry)");
  process.exit(2);
}
const model =
  argv.find((a) => !a.startsWith("--")) ??
  (keys?.router ? "anthropic/claude-haiku-5.5" : "claude-haiku-4-5");
const reviewer = flag("reviewer") ?? model;
const cases = EXAMPLE_CASES.filter((c) => !only || c.name.includes(only)).flatMap((c) =>
  Array.from({ length: times }, () => c),
);

/** What a dry run answers: nothing to suggest, and nothing to save. */
const nothing = (req: ModelRequest) =>
  req.role === "planner"
    ? {
        version: 1,
        steps: [{ id: "s1", op: "call", tool: "answer", args: { texto: { lit: "Nada" } } }],
      }
    : { rules: [], examples: [], instructions: null };
const sizes: number[] = [];
const measuring: ModelProvider = {
  id: "dry",
  privacy: "local",
  async complete(req) {
    sizes.push(
      req.system.length + JSON.stringify(req.input).length + JSON.stringify(req.schema).length,
    );
    return { json: nothing(req), usage: { input: 0, output: 0, cost: 0 }, model: "dry" };
  },
};

const spend = newSpend();
const t0 = Date.now();
console.error(dry ? "… dry run: no model is called" : `… ${model}, «Revisora»: ${reviewer}`);
const real = (name: string) =>
  dry || !keys ? measuring : capped(evalProvider(keys, name, true), maxCost, spend);
const r = await evalExamples(
  { reviewer: real(reviewer), agent: real(model) },
  {
    cases,
    each: (c) => {
      if (dry) return;
      console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name}${c.note ? ` (${c.note})` : ""}`);
      if (c.detail) console.log(`     ${c.detail}`);
    },
  },
);
if (dry) {
  // Spanish JSON runs at about three characters a token, the answer's schema counted too; a model that reasons writes
  // some thousands more of output. Each call is priced by itself: a long one costs more a token.
  const tokens = sizes.map((n) => Math.round(n / 3));
  const id = model.replace(/^anthropic\//, "").replaceAll(".", "-");
  const price = tokens.reduce((sum, n) => sum + anthropicCost(id, n, 2000), 0);
  console.log(
    `${sizes.length} calls, ~${tokens.reduce((n, x) => n + x, 0)} input tokens (the largest ~${Math.max(0, ...tokens)})`,
  );
  console.log(`at ${model}'s price with ~2000 output tokens a call: ~$${price.toFixed(2)}`);
} else {
  console.log(
    `\n${model}: ${r.right}/${r.total} as expected, ${Math.round((Date.now() - t0) / 1000)} s`,
  );
  console.log(`spent $${spend.cost.toFixed(4)} of $${maxCost} in ${spend.calls} calls`);
  process.exitCode = r.right === r.total ? 0 : 1;
}
