import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { literalsOf, slowOn } from "./regexPump.test-util.ts";

/**
 * No regular expression of the server takes more than the time of reading its text once (A-54, task 165). A text from
 * outside chooses its own shape, and a pattern that goes back over it again and again hangs the server for minutes: in
 * task 164 one over a sheet attached to a mail, in task 165 forty-nine more. Every pattern written in the server and
 * in the packages it runs is tried, whether or not what it reads today comes from outside.
 */
const ROOT = join(import.meta.dirname, "../../..");
const PACKAGES = ["agent", "automations", "calendar", "entities", "export", "extensions"].concat(
  ["identity", "mail", "net", "sandbox", "store", "views"], // `pace` is the tests' own
);

/** Patterns that are slow on some text and may stay: why no text from outside reaches them whole. */
const NEAR = "reads only the 400 characters before the caret (`NEAR`), in the editor";
const ALLOWED: Record<string, string> = {
  STEP_ROW: NEAR,
  ROWS_OF: NEAR,
  WORD: NEAR,
};
const ALLOWED_IN = "packages/automations/src/javascript.ts";

const sources = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.ts$/.test(e.name) && !/\.test\.ts$|\.test-util\.ts$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

describe("A-54 · the server's regular expressions read a text in one pass", () => {
  const files = ["apps/server/src", ...PACKAGES.map((p) => `packages/${p}/src`)].flatMap(sources);

  // Some 450 patterns, each on up to some thousand texts: ten seconds here, longer beside the other packages' tests.
  it("every one, on the texts most likely to keep it trying", { timeout: 120_000 }, () => {
    const tried = new Set<string>();
    const allowed = new Set<string>();
    const slow: string[] = [];
    for (const file of files) {
      const code = readFileSync(join(ROOT, file), "utf8");
      const lines = code.split("\n");
      for (const { source, flags, line } of literalsOf(code)) {
        // Its name, on its line or alone on the one before.
        const said = `${lines[line - 2]?.endsWith("=") ? lines[line - 2] : ""}${lines[line - 1]}`;
        const name = /^const (\w+) =/.exec(said)?.[1] ?? "";
        if (file === ALLOWED_IN && name in ALLOWED) {
          allowed.add(name);
          continue;
        }
        const key = `/${source}/${flags}`;
        if (tried.has(key)) continue;
        tried.add(key);
        const p = slowOn(source, flags);
        if (p) slow.push(`${file}:${line} ${key} on ${JSON.stringify(p)}`);
      }
    }
    expect(tried.size).toBeGreaterThan(400);
    expect(slow, "patterns that may hang the server (rewrite them, or read by hand)").toEqual([]);
    expect([...allowed].sort(), "exceptions that no longer exist").toEqual(
      Object.keys(ALLOWED).sort(),
    );
  });

  it("finds the ones it is there for, and lets the linear ones be", { timeout: 60_000 }, () => {
    // Shapes that were in the server until task 165: a lazy body with a tail that fails, spaces before an end, two
    // repetitions that may split a text anywhere, and one inside another.
    for (const [source, flags] of [
      ["```json\\s*([\\s\\S]*?)\\s*```", ""],
      ["\\s+$", ""],
      ["[^\\s@]+@[^\\s@]+\\.[^\\s@]+", ""],
      ["(a+)+$", ""],
      ["([^<>]+)>\\s*$", ""],
    ] as const)
      expect(slowOn(source, flags), source).not.toBeNull();
    for (const [source, flags] of [
      ["(?<!\\s)\\s+$", ""],
      ["^\\s+", ""],
      ["\\d{4}-\\d{2}-\\d{2}", ""],
      ["<[^<>]*>", "g"],
    ] as const)
      expect(slowOn(source, flags), source).toBeNull();
  });

  it("finds the patterns of a source, and nothing else that has a slash", () => {
    const code = [
      "const half = a / 2 / b; // not /this/",
      'const s = "/nor this/g";',
      "const re = /[/\\]]+x/gi;",
      "/* nor /this/ */",
      `const t = \`$\{c.replace(/in a template/g, "")} / 2\`;`,
      "return /last/;",
    ].join("\n");
    expect(literalsOf(code)).toEqual([
      { source: "[/\\]]+x", flags: "gi", line: 3 },
      { source: "in a template", flags: "g", line: 5 },
      { source: "last", flags: "", line: 6 },
    ]);
  });
});
