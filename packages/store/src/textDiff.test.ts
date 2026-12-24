import { describe, expect, it } from "vitest";
import { backwards, forwards, type Splice, splices } from "./textDiff.ts";

/** Texts as splices (docs/datos.md DT-09), with invented texts. */
const both = (a: string, b: string): Splice[] => {
  const s = splices(a, b);
  expect(forwards(a, s)).toBe(b);
  expect(backwards(b, s)).toBe(a);
  return s;
};
/** The same numbers every time (a small generator with a seed). */
const dice = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

describe("DT-09 · a change of a text as splices", () => {
  it("DT-09 · goes forwards and backwards, and holds only the words that changed", () => {
    const note = Array.from({ length: 300 }, (_, i) => `Línea ${i} de una nota inventada.`);
    const next = [...note];
    next[10] = "Línea 10 de una nota corregida.";
    next.splice(200, 1);
    next.push("Y una más, sin punto");
    const s = both(note.join("\n"), next.join("\n"));
    expect(s.map(([, gone, came]) => [gone, came])).toEqual([
      ["inventada", "corregida"],
      ["Línea 200 de una nota inventada.\n", ""],
      ["", "\nY una más, sin punto"],
    ]);
    expect(both("", "algo")).toEqual([[0, "", "algo"]]);
    expect(both("algo", "")).toEqual([[0, "algo", ""]]);
    expect(both("igual", "igual")).toEqual([]);
  });

  it("DT-09 · never cuts a character in two: an emoji, a joined one, an accent apart, a flag", () => {
    const pairs: [string, string][] = [
      ["hola 😀 fin", "hola 😁 fin"],
      ["👩‍👩‍👧 va", "👩‍👩‍👦 va"],
      ["cafe\u0301 solo", "cafe solo"],
      ["🇪🇸 aquí", "🇪🇪 aquí"],
      ["❤️ y ❤", "❤ y ❤️"],
      ["👍🏻", "👍🏿"],
    ];
    const whole = (t: string) =>
      Buffer.from(t).toString() === t && !/^(\p{M}|\u200d|\ufe0f)/u.test(t);
    for (const [a, b] of pairs)
      for (const [at, gone, came] of both(a, b)) {
        expect([a.slice(0, at), a.slice(at), gone, came].every(whole), `${a} → ${b}`).toBe(true);
      }
  });

  it("DT-09 · a file's hash named in a text is whole in what went and in what came (DT-03)", () => {
    const [a, b] = [`${"ab".repeat(31)}cd`, `${"ab".repeat(31)}ce`];
    const [s] = both(`![foto](boni:${a}) fin`, `![foto](boni:${b}) fin`);
    expect(s?.slice(1)).toEqual([a, b]);
  });

  it("DT-09 · any two texts, also ones with nothing in common and very long ones", () => {
    const roll = dice(7);
    const words = ["uno", "dos", "tres", "😀", "e\u0301", "\n", "\n", " ", "\r\n", "👩‍👧"];
    const text = (n: number) =>
      Array.from({ length: n }, () => words[Math.floor(roll() * words.length)]).join("");
    for (let i = 0; i < 400; i++) {
      const a = text(Math.floor(roll() * 60));
      const at = Math.floor(roll() * a.length);
      both(a, i % 2 ? text(40) : a.slice(0, at) + text(3) + a.slice(at + 4));
    }
    both("a\n".repeat(3000), "b\n".repeat(3000));
    expect(forwards("otro texto", [[0, "algo", "nada"]])).toBeNull();
  });
});
