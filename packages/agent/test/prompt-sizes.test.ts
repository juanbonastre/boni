/**
 * What Boni's models are told does not grow a line for each fault (docs/principios.md, D-197): the length of every
 * prompt is written here, and a longer one fails.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const SRC = join(import.meta.dirname, "../src");

/** Characters of each prompt. A number goes down with its prompt; it goes up only as the failure below says. */
const SIZES: Record<string, number> = {
  PLANNER_PROMPT: 18152,
  ASK_CHANGE_PROMPT: 6040,
  ASK_CODE_PROMPT: 3902,
  FILL_PROMPT: 979,
  NOTE_PROMPT: 667,
  LOOP_PROMPT: 6955,
  "READER_PROMPTS.extract_tasks": 1405,
  "READER_PROMPTS.classify": 258,
  "READER_PROMPTS.summarize": 1472,
  "READER_PROMPTS.rewrite": 223,
  "READER_PROMPTS.answer_about": 1483,
  "READER_PROMPTS.read_message": 4885,
  "READER_PROMPTS.fill": 979,
  "READER_PROMPTS.summarize_each": 2074,
  "READER_PROMPTS.label_each": 903,
  "READER_PROMPTS.review_reading": 2607,
  SUMMARIZE_LIST_PROMPT: 1628,
  REPLY_PROMPT: 1645,
  AGENT_PROMPT: 4526,
  PAGE_PROMPT: 1361,
  SEARCH_PROMPT: 653,
};

/** Every `…_PROMPT` and `…_PROMPTS` of the package, by the names they are exported with. */
async function prompts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const file of readdirSync(SRC).sort()) {
    if (!/^\w+\.ts$/.test(file)) continue;
    const declared = [
      ...readFileSync(join(SRC, file), "utf8").matchAll(/^(?:export )?const (\w*PROMPTS?)\b/gm),
    ].map((m) => m[1] as string);
    if (!declared.length) continue;
    const module = (await import(join(SRC, file))) as Record<string, unknown>;
    for (const name of declared) {
      const value = module[name];
      if (typeof value === "string") out[name] = value.length;
      else if (value && typeof value === "object")
        for (const [k, text] of Object.entries(value)) out[`${name}.${k}`] = String(text).length;
      else throw new Error(`D-197 · ${file}: export ${name}, so that its length can be held`);
    }
  }
  return out;
}

it("D-197 · no prompt grows: a fault goes to a test and the code, or to a line that is there already", async () => {
  const now = await prompts();
  const grown = Object.entries(now)
    .filter(([name, n]) => n > (SIZES[name] ?? 0))
    .map(
      ([name, n]) =>
        `${name}: ${n}, held at ${SIZES[name] ?? "nothing (a new prompt: write its length)"}`,
    );
  expect(
    grown,
    "A prompt is longer than it was. In this order: a case in the battery (apps/server/eval/everyday.ts) and code that " +
      "holds it; a general line of the prompt widened to cover it; a new line that takes the place of others. The number " +
      "goes up only for something new that Boni can do, or when the battery does better with the longer text: the pull " +
      "request says which, with the figures",
  ).toEqual([]);
  expect(SIZES, "a prompt is shorter or gone: write its length as it is now").toEqual(now);
});
