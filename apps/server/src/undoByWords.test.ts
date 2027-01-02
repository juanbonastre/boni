// «Deshaz eso» in the chat that looks before it answers (D-193): the model takes an earlier turn back by its path, also after
// looking at what there is, and only the owner's yes does it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConversation, ScriptedProvider } from "@boni/agent";
import { afterEach, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { seed } from "./seed.test-util.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
const calls = (name: string, args: Record<string, unknown>) => ({
  text: "",
  calls: [{ id: "t", name, args }],
});

it("an earlier turn is taken back by words: after a look, and with its path as the plan language writes it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-undo-words-"));
  const answers = [
    calls("entities_create", { type: "compra", values: { title: "pan" } }),
    { text: "Apuntado.", calls: [] },
    calls("entities_query", { type: "compra" }),
    calls("turns_undo", { turn: '{"ref": "$history[0].turn"}' }),
    { text: "Deshecho.", calls: [] },
  ];
  const planner = new ScriptedProvider("anthropic/m", () => answers.shift() ?? null);
  const host = new AgentHost({
    dataDir: dir,
    providers: { planner, reader: planner },
    tz: "Europe/Madrid",
  });
  cleanups.push(() => {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const store = host.store(1);
  seed(store, [{ key: "compra", name: "Compra", folder: "compra/" }], {});
  const conversation = createConversation(store, { now: Date.now() });
  const say = (text: string) =>
    host.agent(1).turn({
      text,
      origin: { kind: "turn", trust: "personal" },
      conversation,
      looks: true,
    });
  expect((await say("apunta pan")).status).toBe("done");
  expect(store.list("t_compra")).toHaveLength(1);

  const asks = await say("no, deshaz eso");
  expect([asks.error, asks.status, asks.pending?.kind]).toEqual([null, "waiting", "confirm"]);
  // Nothing before his yes.
  expect(store.list("t_compra")).toHaveLength(1);
  const done = await host.agent(1).confirm(asks.run, asks.pending?.id ?? "", "personal");
  expect([done.error, done.status]).toEqual([null, "done"]);
  expect(store.list("t_compra")).toHaveLength(0);
  const last = (planner.requests.at(-1)?.input as unknown[] | undefined)?.at(-1);
  expect(JSON.stringify(last)).not.toContain("error");

  // Taken back with the button and no word of it: the next turn is told so.
  answers.push(
    calls("entities_create", { type: "compra", values: { title: "leche" } }),
    { text: "Apuntada.", calls: [] },
    { text: "Ya no está.", calls: [] },
  );
  const milk = await say("apunta leche");
  host.agent(1).undoRun(milk.run);
  await say("¿está la leche?");
  const [first] = (planner.requests.at(-1)?.input ?? []) as { text: string }[];
  const earlier = JSON.parse(first?.text.slice("[Boni's code: ".length).split("]\n\n")[0] ?? "");
  expect(
    earlier.earlier_turns.map((t: { he: string; taken_back?: boolean }) => [t.he, !!t.taken_back]),
  ).toEqual([
    ["apunta pan", true],
    ["no, deshaz eso", false],
    ["apunta leche", true],
  ]);
});
