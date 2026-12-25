// The names of addresses are read in one pass and are the same ones a pattern finds (A-55, task 321).
import { describe, expect, it } from "vitest";
import { namedAddresses } from "../src/namedAddresses.ts";

/** What it was until task 321, and what it must go on giving. */
const PATTERN = /^[ \t>*+\-\d.)]*\[(?:[^\]\\]|\\.){1,999}\]:/gm;
const found = (text: string) =>
  [...text.matchAll(PATTERN)].map((m) => ({ index: m.index, end: m.index + m[0].length }));

describe("A-55 · the names a text gives to addresses", () => {
  it("are the ones the pattern found, on random texts of what decides it", () => {
    let seed = 321;
    const dice = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >> 8) % n;
    };
    const parts = [
      "[",
      "[",
      "]",
      "]:",
      "]:",
      "\\",
      "\\]",
      "\\\\",
      "\n",
      "\n",
      "\r",
      "\u2028",
    ].concat(["a", ":", " ", ">", "1.", "- ", "![x]", "é", "😀"]);
    let names = 0;
    for (let i = 0; i < 40_000; i++) {
      const text = Array.from({ length: 1 + dice(24) }, () => parts[dice(parts.length)]).join("");
      const want = found(text);
      names += want.length;
      expect(namedAddresses(text), JSON.stringify(text)).toEqual(want);
    }
    expect(names).toBeGreaterThan(3000);
  });

  it("are as long as they may be and no longer, an escaped character counted once", () => {
    for (const unit of ["a", "\\]", "\n", "[", "\n["])
      for (const more of [-2, -1, 0, 1, 2])
        for (const head of ["", "a\n", "[\n", "[[\n"]) {
          const n = Math.floor(999 / (unit === "\n[" ? 2 : 1)) + more;
          const text = `${head}> [${unit.repeat(n)}]: https://ejemplo.example`;
          expect(namedAddresses(text), JSON.stringify([unit, more, head])).toEqual(found(text));
        }
    expect(namedAddresses(`[${"a".repeat(999)}]:`)).toHaveLength(1);
    expect(namedAddresses(`[${"a".repeat(1000)}]:`)).toHaveLength(0);
  });
});
