/** T-31: what the server and its apps both read is written once, in `packages/entities/src/shared.ts`, and in no other file. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import * as shared from "../packages/entities/src/shared.ts";

const ROOT = join(import.meta.dirname, "..");
const HOME = join(ROOT, "packages", "entities", "src", "shared.ts");
const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(at);
    return /\.tsx?$/.test(e.name) && !/\.(test|test-util)\./.test(e.name) && at !== HOME
      ? [at]
      : [];
  });
/** Three words or more in a row, as a list (`["a", "b", "c"]`) or as a type (`"a" | "b" | "c"`). */
const ROW = /"[\w-]+"(?:\s*(?:\/\*[\s\S]*?\*\/\s*)?[,|]\s*(?:\/\*[\s\S]*?\*\/\s*)?"[\w-]+"){2,}/g;
const said = (words) => [...new Set(words)].sort().join(" ");
const lists = Object.entries(shared).filter(([, x]) => Array.isArray(x));
const byWords = new Map(lists.map(([name, words]) => [said(words), name]));
/** A long list with a word more or a word less is the same list, already drifted; of a short one that says nothing. */
const LONG = 8;
/** The same words in an order of its own, which the types hold to the list. */
const ORDERS = new Set(["apps/boni-web/src/core/optionColor.ts writes OPTION_COLORS"]);
/** The shared lists that a text writes again. */
const again = (text) =>
  [...text.replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, "").matchAll(ROW)].flatMap(([row]) => {
    const words = new Set([...row.matchAll(/"([\w-]+)"/g)].map((m) => m[1]));
    const same = byWords.get(said([...words]));
    if (same) return [same];
    return lists
      .filter(([, l]) => l.length >= LONG && Math.abs(words.size - l.length) <= 1)
      .filter(([, l]) => l.filter((w) => words.has(w)).length >= Math.max(words.size, l.length) - 1)
      .map(([name]) => name);
  });

test("T-31 · a list the server and the apps share is written once", () => {
  const found = [
    join(ROOT, "apps", "server", "src"),
    join(ROOT, "apps", "boni-web", "src"),
    ...readdirSync(join(ROOT, "packages")).map((p) => join(ROOT, "packages", p, "src")),
  ].flatMap((dir) =>
    sources(dir).flatMap((file) =>
      again(readFileSync(file, "utf8")).map((name) => `${relative(ROOT, file)} writes ${name}`),
    ),
  );
  assert.deepEqual(new Set(found), ORDERS, "import it from @boni/entities/shared");
});

test("T-31 · one written again is found, as a list or as a type, in any order", () => {
  assert.deepEqual(again('const KINDS = ["task", "event", "item"];'), ["CARD_KINDS"]);
  assert.deepEqual(again('kind:\n  | "event"\n  /** A day. */\n  | "task"\n  | "item";'), [
    "CARD_KINDS",
  ]);
  assert.deepEqual(again('["event", "task"]'), []);
  // A long one with a word left out, which is how two copies drift apart.
  const colors = shared.OPTION_COLORS.slice(1).map((c) => `"${c}", // ${c}\n`);
  assert.deepEqual(again(`[${colors.join("")}]`), ["OPTION_COLORS"]);
  assert.deepEqual(again(`[${colors.slice(1).join("")}]`), []);
});

test("T-31 · no shared list says a word twice, and no two are the same", () => {
  for (const [name, words] of lists) assert.equal(new Set(words).size, words.length, name);
  assert.equal(byWords.size, lists.length);
});
