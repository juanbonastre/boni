/**
 * The everyday questions and orders of `lib/everyday.ts` asked to the chat with real models, over the full life, outside CI
 * and by hand with a budget (AGENTS.md). Code judges each turn by what the store holds after it, record by record.
 *
 *   OPENROUTER_API_KEY=... NODE_USE_ENV_PROXY=1 node apps/server/eval/everyday.ts [planner] [reader] --core --times=3 --max-cost=1
 *
 * `--core`: the short set, for before a release. `--only=<name,name>`: those conversations. `--times=<n>`: each n times, and each
 * time said in another of its ways (written, with a phone's haste, dictated). One run of each proves little: what fails one
 * time in four shows from four on. `--at-once=<n>` (4) conversations at a time; `--max-cost=<dollars>` (0.3): once spent, no
 * call starts. `--json=<file>` keeps everything it saw: read what failed before believing the count.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, ScriptedProvider, type TurnResult } from "@boni/agent";
import { maxCostFlag, newSpend, wrongDays } from "@boni/agent/evals";
import type { Automation } from "@boni/automations";
import type { UserStore } from "@boni/store";
import { AgentHost } from "../src/agent.ts";
import { isAutomationProposal } from "../src/automations/assistant.ts";
import { wireAutomationModels } from "../src/automations/modelsOf.ts";
import {
  changesOf,
  type Did,
  type Drawn,
  EVERYDAY,
  type Everyday,
  Facts,
  rowsOf,
} from "./lib/everyday.ts";
import { LIFE_NOW } from "./lib/life.ts";
import { answerOf, type Call, type Painted, provider, shown } from "./lib/talking.ts";
import { seedYears, ZONE } from "./lib/years.ts";

const key = process.env.OPENROUTER_API_KEY;
if (!key) {
  console.error("OPENROUTER_API_KEY is not set");
  process.exit(2);
}
const flag = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const plannerModel = args[0] ?? "anthropic/claude-haiku-5.5";
const readerModel = args[1] ?? "deepseek/deepseek-v4.1-flash";
const only = flag("only")?.split(",");
const core = process.argv.includes("--core");
const times = Number(flag("times")) || 1;
const atOnce = Number(flag("at-once")) || 4;
const maxCost = maxCostFlag(process.argv, 0.3);
const spend = newSpend();
const paid = { key, maxCost, spend };

interface Seen {
  name: string;
  /** Which of its ways of saying it. */
  way: number;
  say: string;
  /** Why it is wrong; null when it is right. */
  wrong: string | null;
  ms: number;
  status: string;
  error: string | null;
  shown: string;
  did: Pick<Did, "made" | "gone" | "changed">;
  calls: Call[];
  steps: string[];
  /** What the model asked for, as it asked. */
  plan: unknown;
}
const seen: Seen[] = [];

/** The list a chart was given, as the app draws it: nothing for anything else. */
const listOf = (p: Painted | undefined): unknown[] | null =>
  p?.t === "list" ? p.items.map((i) => (i.t === "v" ? i.value : null)) : null;
const drawn = (r: TurnResult): Drawn[] =>
  r.replies
    .filter((x) => x.component === "chart")
    .map((x) => ({
      labels: listOf(x.data.labels)?.map(String) ?? null,
      values: listOf(x.data.values)?.map(Number) ?? null,
    }));

const tablesOf = (r: TurnResult): Did["tables"] =>
  r.replies
    .filter((x) => x.component === "table")
    .map(({ data: { rows, fields } }) => {
      const items = rows?.t === "list" ? rows.items : [];
      const first = items[0]?.t === "rec" ? Object.keys(items[0].fields) : [];
      const said = fields?.t === "v" ? String(fields.value).split(",") : first;
      return { columns: said.length, rows: items.length };
    });
/** The automations a turn left for him, out of the journal: no proposal of one is taken here. */
const proposedBy = (store: UserStore, ids: readonly string[]): Did["automations"] =>
  ids.flatMap((id) => {
    const p = store.journal.proposal(id);
    if (!p || !isAutomationProposal(p)) return [];
    const kept = (p.args as { values: { automation: { value: Automation } } }).values.automation;
    const { steps } = kept.value;
    return [
      {
        rules: steps.flatMap(
          (s) => (s.params.rules as Record<string, unknown>[] | undefined) ?? [],
        ),
        steps: steps.map((s) => s.type),
        reads: steps.some(
          (s) => s.type === "collection" || s.connections?.some((c) => c.read !== false),
        ),
      },
    ];
  });

async function run(chat: Everyday, way: number, full: string): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boni-eval-everyday-"));
  cpSync(full, dir, { recursive: true });
  let clock = LIFE_NOW;
  let calls: Call[] = [];
  const heard = (c: Call) => void calls.push(c);
  const host = new AgentHost({
    dataDir: dir,
    providers: {
      planner: provider("planner", plannerModel, heard, paid),
      reader: provider("reader", readerModel, heard, paid),
    },
    tz: ZONE,
    now: () => clock,
  });
  try {
    const store = host.store(1);
    const agent = host.agent(1);
    const conversation = createConversation(store, { now: LIFE_NOW });
    let life = rowsOf(store);
    const facts = new Facts(life, LIFE_NOW);
    let last = "";
    for (const ask of chat.turns) {
      if (spend.cost >= maxCost) return void console.log(`— [${chat.name}] the cap is spent`);
      clock += 60_000;
      calls = [];
      const say = ask.say[way % ask.say.length] as string;
      if (ask.before === "undo" && last) {
        agent.undoRun(last);
        life = rowsOf(store);
      }
      const t0 = performance.now();
      const cards: string[] = [];
      let r: TurnResult = await agent.turn({
        text: say,
        origin: { kind: "turn", trust: "personal" },
        conversation,
        looks: true,
      });
      for (let taps = 0; r.status === "waiting" && r.pending && taps < 6; taps++) {
        const p = r.pending;
        if (p.kind === "ask") {
          const a = answerOf(p);
          if (!a) break;
          r = await agent.answer(r.run, p.id, a);
        } else {
          cards.push(p.view.tool);
          if (ask.tap === "no") break;
          r = await agent.confirm(r.run, p.id, "personal");
        }
      }
      last = r.run;
      const ms = Math.round(performance.now() - t0);
      const automations = proposedBy(store, r.proposals);
      for (const id of r.proposals) {
        cards.push("proposal");
        if (ask.tap !== "no" && !isAutomationProposal(store.journal.proposal(id)))
          await agent.acceptProposal(id, "personal");
      }
      const now = rowsOf(store);
      const did = changesOf(life, now);
      life = now;
      const text = [
        ...r.replies.map(shown),
        ...r.notices.map((x) => `(notice ${x.code}${x.in ? ` ${x.in.join(", ")}` : ""})`),
      ].join("\n");
      const days = wrongDays(text, facts.today);
      const wrong =
        ask.check(
          {
            text,
            status: r.status,
            cards,
            charts: drawn(r),
            tables: tablesOf(r),
            automations,
            ...did,
          },
          facts,
        ) ?? (days.length ? `no such day: ${days.join(", ")}` : null);
      const steps = store.journal
        .steps(r.run)
        .map((x) => `${x.kind} ${x.step} ${JSON.stringify(x.detail)}`.slice(0, 800));
      seen.push({
        name: chat.name,
        way: way % ask.say.length,
        say,
        wrong,
        ms,
        status: r.status,
        error: r.error,
        shown: text,
        did,
        // Each call is sent all of the ones before it: the last one is enough to read.
        calls: calls.map((c, i) => (i < calls.length - 1 ? { ...c, sent: [] } : c)),
        steps,
        plan: store.journal.run(r.run)?.plan ?? null,
      });
      const cost = calls.reduce((n, c) => n + c.cost, 0);
      console.log(
        [
          `${wrong ? "FAIL" : "ok  "} [${chat.name}] «${say}» ${(ms / 1000).toFixed(1)} s, ${calls.length} calls, $${cost.toFixed(4)}`,
          ...(wrong
            ? [
                `       ${wrong}${r.error ? ` — ${r.error}` : ""}${cards.length ? ` (cards ${cards.join(", ")})` : ""}`,
                text.replace(/^/gm, "       | "),
              ]
            : []),
        ].join("\n"),
      );
    }
  } finally {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

// The server's own log of each turn, out of the way.
for (const k of ["error", "log", "warn", "info"] as const) {
  const write = console[k].bind(console);
  console[k] = (...a: unknown[]) => {
    if (!/^agent \d+: /.test(String(a[0]))) write(...a);
  };
}

// An automation he asks for is written by the same planner (D-193).
wireAutomationModels({
  models: {
    stepProvider: () => ({
      provider: provider("planner", plannerModel, () => {}, paid),
      model: plannerModel,
      tag: null,
      key: "server",
    }),
    overBudget: () => false,
    resolveModel: () => ({ refused: "no-model" }),
    offered: () => false,
  },
  accountOf: () => 1,
});

// The life is made once, and each conversation has its own copy.
const full = mkdtempSync(join(tmpdir(), "boni-eval-full-"));
// The code box the server has beside it: with none, an automation with one expression fails its test (D-193).
const socket = join(tmpdir(), `boni-eval-box-${process.pid}.sock`);
process.env.BONI_SANDBOX_SOCKET = socket;
const { OPENROUTER_API_KEY: _key, ...bare } = process.env;
const sandbox = spawn(
  process.execPath,
  [new URL("../../sandbox/src/main.ts", import.meta.url).pathname],
  { env: bare, stdio: ["ignore", "pipe", "inherit"] },
);
process.on("exit", () => sandbox.kill());
await once(sandbox.stdout, "data");
try {
  const nobody = new ScriptedProvider("nobody", () => null);
  const host = new AgentHost({
    dataDir: full,
    providers: { planner: nobody, reader: nobody },
    tz: ZONE,
    now: () => LIFE_NOW,
  });
  seedYears(host.store(1), LIFE_NOW);
  host.close();

  const chats = EVERYDAY.filter((c) => (only ? only.includes(c.name) : !core || c.core));
  // Every conversation once, then again: a cap reached early still leaves something of each.
  const queue = Array.from({ length: times }, (_, way) =>
    chats.map((c) => [c, way] as const),
  ).flat();
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await run(next[0], next[1], full);
    }),
  );
} finally {
  sandbox.kill();
  rmSync(full, { recursive: true, force: true });
}

const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const right = seen.filter((t) => !t.wrong).length;
console.log("");
for (const name of new Set(seen.map((t) => t.name))) {
  const of = seen.filter((t) => t.name === name);
  const bad = of.filter((t) => t.wrong).length;
  if (bad) console.log(`${name}: ${of.length - bad} of ${of.length}`);
}
console.log(
  `${plannerModel}: ${right}/${seen.length} turns right; ${(mid(seen.map((t) => t.ms)) / 1000).toFixed(1)} s (median), slowest ${(Math.max(0, ...seen.map((t) => t.ms)) / 1000).toFixed(1)} s; spent $${spend.cost.toFixed(4)} in ${spend.calls} calls`,
);
const file = flag("json");
if (file)
  writeFileSync(
    file,
    JSON.stringify({ planner: plannerModel, reader: readerModel, seen }, null, 1),
  );
