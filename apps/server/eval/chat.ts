/**
 * The chat as a person uses it, with real models (task 420), outside CI and run by hand with a budget (AGENTS.md): the
 * conversations of `lib/chats.ts` on the server's own agent, over an invented life of the usual size (`lib/life.ts`).
 * It says of each turn how long until something of the answer shows and until it ends, where the time went (each call to
 * a model, with its tokens and how many it spent reasoning), whether it did what was asked, and what the chat showed.
 *
 *   OPENROUTER_API_KEY=... NODE_USE_ENV_PROXY=1 node apps/server/eval/chat.ts [planner] [reader] --only=cena --max-cost=0.3
 *
 * `--max-cost=<dollars>` (0.3 without it): once spent, no call starts. The conversations run at once, so each may have one
 * under way then, paid all the same: with a dear model, a few at a time (`--only`). `--only=<name,name>` runs those conversations, `--times=<n>`
 * each n times, `--effort=low|medium|high|off` says how much the planner reasons (none: as the server asks).
 * `--doing=<name>` has him in that situation in every conversation, with the chat let know (D-180); its median of words says
 * whether the answers are shorter for it.
 * `--looks` asks with the chat that looks before it answers (D-176, as the server does unless he turns it off).
 * `--by-text`, with `--looks`: the model is given no tools, only a text that says them, and answers with one, as the
 * owner's Claude plan does (D-191, packages/agent/src/chatInText.ts).
 * `--json=<file>` keeps everything it saw. Start the code's box first (`node apps/sandbox/src/main.ts`, with
 * BONI_SANDBOX_SOCKET set for both), as the server has it.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, type LiveEvent, type TurnResult } from "@boni/agent";
import { maxCostFlag, newSpend } from "@boni/agent/evals";
import { AgentHost } from "../src/agent.ts";
import { addSituation, SITUATIONS, sayByHand, setChatKnows } from "../src/situations.ts";
import { CHATS, type Chat, lifeOf, type Said } from "./lib/chats.ts";
import { seedFullLife } from "./lib/fullLife.ts";
import { LIFE_NOW, seedLife } from "./lib/life.ts";
import { answerOf, type Call, cell, provider, shown } from "./lib/talking.ts";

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
const times = Number(flag("times")) || 1;
const effort = flag("effort");
const looks = process.argv.includes("--looks");
const byText = process.argv.includes("--by-text");
const doing = flag("doing");
const maxCost = maxCostFlag(process.argv, 0.3);
const spend = newSpend();
const paid = { key, byText, ...(effort ? { effort } : {}), maxCost, spend };

interface TurnSeen {
  chat: string;
  say: string;
  ok: boolean;
  note: string;
  /** Until the first of the answer shows (a reply, a question or a card), and until it ends. */
  firstMs: number;
  totalMs: number;
  /** How many times the person had to answer a question or say yes. */
  taps: number;
  status: string;
  error: string | null;
  shown: string;
  calls: Call[];
  tools: string[];
  /** The calls that were not done, and why, as the journal says it. */
  errors: string[];
  /** What the planner was told and answered each time, as the journal keeps it: a call refused before it was a step is only here. */
  answers: unknown[];
}

const personal = { kind: "turn" as const, trust: "personal" as const };
const seen: TurnSeen[] = [];

async function run(chat: Chat): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boni-eval-chat-"));
  let clock = LIFE_NOW;
  let calls: Call[] = [];
  const heard = (c: Call) => void calls.push(c);
  const out: string[] = [];
  const host = new AgentHost({
    dataDir: dir,
    providers: {
      planner: provider("planner", plannerModel, heard, paid),
      reader: provider("reader", readerModel, heard, paid),
    },
    tz: "Europe/Madrid",
    now: () => clock,
  });
  try {
    const store = host.store(1);
    (chat.full ? seedFullLife : seedLife)(store);
    const now = chat.doing ?? doing;
    if (now) {
      SITUATIONS.on = true;
      const s = addSituation(store, { id: "d_ejemplo", name: "Móvil" }, { name: now });
      if (typeof s === "string") throw new Error(s);
      sayByHand(store, s.id, { on: true }, LIFE_NOW - 1_800_000);
      setChatKnows(store, { chat: true }, LIFE_NOW - 1_800_000);
    }
    const agent = host.agent(1);
    const conversation = createConversation(store, { now: LIFE_NOW });
    for (const turn of chat.turns) {
      if (spend.cost >= maxCost) return void console.log(`— [${chat.name}] the cap is spent`);
      clock += 60_000;
      calls = [];
      const before: Said = { text: "", asked: false, status: "", ...lifeOf(store) };
      const t0 = performance.now();
      let first = 0;
      const tools: string[] = [];
      const live = (e: LiveEvent) => {
        if (!first && (e.type === "reply" || e.type === "waiting" || (e.type === "text" && e.text)))
          first = performance.now() - t0;
        if (e.type === "step" && e.state === "start" && e.op !== "reply") tools.push(e.what);
      };
      const lines: string[] = [];
      let r: TurnResult = await agent.turn({
        text: turn.say,
        origin: personal,
        conversation,
        live,
        looks,
      });
      let taps = 0;
      const take = (x: TurnResult, from: number) => {
        for (const y of x.replies.slice(from)) lines.push(shown(y));
        return x.replies.length;
      };
      let n = take(r, 0);
      while (r.status === "waiting" && r.pending && taps < 6) {
        const p = r.pending;
        taps++;
        if (p.kind === "ask") {
          lines.push(`¿${cell(p.prompt)}? [${p.control}: ${p.options.map(cell).join(" / ")}]`);
          const a = answerOf(p);
          if (!a) break;
          r = await agent.answer(r.run, p.id, a);
        } else {
          lines.push(`[card: ${p.view.tool}]`);
          r = await agent.confirm(r.run, p.id, "personal");
        }
        n = take(r, n);
      }
      for (const x of r.notices)
        lines.push(`(notice ${x.code}${x.in ? ` ${x.in.join(", ")}` : ""})`);
      const totalMs = performance.now() - t0;
      // What it proposes waits on a card under the turn: the person says yes to it.
      for (const id of r.proposals)
        if ((await agent.acceptProposal(id, "personal")).status === "done") taps++;
      const said: Said = {
        text: lines.join("\n"),
        asked: taps > 0,
        status: r.status,
        ...lifeOf(store),
      };
      // One that did what was asked and then ended with an error, or with no word of it, is not right either.
      const mute = r.status === "stopped" ? "stopped" : said.text.trim() ? null : "says nothing";
      const wrong = turn.check(said, before) ?? mute;
      const t: TurnSeen = {
        chat: chat.name,
        say: turn.say,
        ok: !wrong,
        note: wrong ?? "",
        firstMs: Math.round(first || totalMs),
        totalMs: Math.round(totalMs),
        taps,
        status: r.status,
        error: r.error,
        shown: said.text,
        calls,
        tools,
        errors: store.journal
          .steps(r.run)
          .filter((x) => x.kind === "error")
          .map((x) => `${x.step} ${JSON.stringify(x.detail)}`),
        answers: store.journal
          .modelCalls(r.run)
          .filter((x) => x.role === "planner")
          .map((x) => ({ told: x.request, said: x.response })),
      };
      seen.push(t);
      const s = (ms: number) => (ms / 1000).toFixed(1);
      out.push(
        `\n${t.ok ? "ok  " : "FAIL"} [${chat.name}] «${turn.say}» first ${s(t.firstMs)} s, end ${s(t.totalMs)} s${t.note ? ` — ${t.note}` : ""}${t.error ? ` — ${t.error}` : ""}`,
      );
      out.push(
        `     ${calls.map((c) => `${c.role} ${s(c.ms)} s in ${c.input} (cached ${c.cached}) out ${c.output} (reasoning ${c.reasoning}) $${c.cost.toFixed(4)}`).join("; ")}`,
      );
      out.push(`     did: ${tools.join(", ") || "nothing"}`);
      if (t.errors.length) out.push(`     not done: ${t.errors.join("; ")}`);
      out.push(said.text.replace(/^/gm, "   | "));
    }
  } finally {
    // The conversations run at once: each is printed whole.
    console.log(out.join("\n"));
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
await Promise.all(
  CHATS.filter((x) => !only || only.includes(x.name)).flatMap((c) =>
    Array.from({ length: times }, () => run(c)),
  ),
);

const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const sum = (f: (t: TurnSeen) => number) => seen.reduce((n, t) => n + f(t), 0);
const waited = sum((t) => t.totalMs);
const inModel = (role: string) =>
  sum((t) => t.calls.filter((c) => c.role === role).reduce((n, c) => n + c.ms, 0));
console.log(
  `\n${plannerModel}${effort ? ` (${effort})` : ""}: ${seen.filter((t) => t.ok).length}/${seen.length} turns as asked; first shown ${(mid(seen.map((t) => t.firstMs)) / 1000).toFixed(1)} s, ended ${(mid(seen.map((t) => t.totalMs)) / 1000).toFixed(1)} s (medians), ${mid(seen.map((t) => t.shown.trim().split(/\s+/).length))} words, slowest ${(Math.max(0, ...seen.map((t) => t.totalMs)) / 1000).toFixed(1)} s`,
);
console.log(
  `of the wait: planner ${Math.round((100 * inModel("planner")) / waited)} %, readers ${Math.round((100 * inModel("reader")) / waited)} %, Boni's own code the rest; spent $${spend.cost.toFixed(4)} in ${spend.calls} calls`,
);
const file = flag("json");
if (file)
  writeFileSync(
    file,
    JSON.stringify({ planner: plannerModel, reader: readerModel, effort, seen }, null, 1),
  );
