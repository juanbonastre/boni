/**
 * Looks for regular expressions whose time grows faster than the text they read (A-54, task 165): every literal of a
 * source file, and for each one the texts most likely to make it try again and again. A text of outside chooses its own
 * shape, so a pattern that is quick on ordinary text and takes the square of its length on another one hangs the
 * server (task 164: a sheet attached to a mail).
 *
 * How: the pattern is walked once into the pieces of a text it matches (one character for each class, one turn of each
 * repetition). Each run of a few neighbouring pieces, repeated, is a text that keeps the engine inside one part of the
 * pattern, with what comes before it as a prefix, and an ending that makes the match fail. A pattern whose time on
 * such a text is far over the time of reading it once is not linear. It finds the shapes met here, it is no proof.
 */
import { clock, cpu } from "@boni/pace";

/** A regular expression written in a source file, and its line. */
export interface Literal {
  source: string;
  flags: string;
  line: number;
}

/** The words after which a `/` starts a pattern, not a division. */
const BEFORE = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "do",
  "else",
  "void",
  "yield",
  "await",
]);

/** Every regular expression literal of a TypeScript source, in order. Comments, strings and templates are stepped over. */
export function literalsOf(code: string): Literal[] {
  const out: Literal[] = [];
  let line = 1;
  /** What came before the `/`: true after a value (an identifier, a number, a closing mark), where it divides. */
  let value = false;
  /** Open templates: how many braces are open inside each one's `${…}`. */
  const templates: number[] = [];
  let i = 0;
  const template = () => {
    for (; i < code.length; i++) {
      const c = code[i];
      if (c === "\\") i++;
      else if (c === "\n") line++;
      else if (c === "`") {
        i++;
        value = true;
        return;
      } else if (c === "$" && code[i + 1] === "{") {
        i += 2;
        templates.push(0);
        value = false;
        return;
      }
    }
  };
  while (i < code.length) {
    const c = code[i] as string;
    if (c === "\n") line++;
    if (/\s/.test(c)) i++;
    else if (c === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
    } else if (c === "/" && code[i + 1] === "*") {
      for (i += 2; i < code.length && !(code[i] === "*" && code[i + 1] === "/"); i++)
        if (code[i] === "\n") line++;
      i += 2;
    } else if (c === '"' || c === "'") {
      for (i++; i < code.length && code[i] !== c; i++) if (code[i] === "\\") i++;
      i++;
      value = true;
    } else if (c === "`") {
      i++;
      template();
    } else if (c === "/" && !value) {
      const from = ++i;
      for (let inClass = false; i < code.length; i++) {
        const d = code[i];
        if (d === "\\") i++;
        else if (d === "[") inClass = true;
        else if (d === "]") inClass = false;
        else if (d === "/" && !inClass) break;
      }
      const source = code.slice(from, i);
      const f = ++i;
      while (/[a-z]/.test(code[i] ?? "")) i++;
      out.push({ source, flags: code.slice(f, i), line });
      value = true;
    } else if (/[\p{L}\d_$]/u.test(c)) {
      const from = i;
      while (/[\p{L}\d_$]/u.test(code[i] ?? "")) i++;
      value = !BEFORE.has(code.slice(from, i));
    } else {
      const open = templates.length - 1;
      if (c === "{" && open >= 0) (templates[open] as number)++;
      if (c === "}" && open >= 0 && (templates[open] as number)-- === 0) {
        templates.pop();
        i++;
        template();
        continue;
      }
      value = c === ")" || c === "]" || c === "}";
      i++;
    }
  }
  return out;
}

/** Characters tried for a class or an escape, until the engine itself says one is in it. */
const TRIED = [..."a0 .-_A,\"'\\/<>()[]{}!#$%&*+:;=?@|~x\t\n\r\u00a0é"];
const one = (atom: string, flags: string, tried: readonly string[]): string => {
  try {
    const re = new RegExp(`^(?:${atom})$`, flags.replace(/[gy]/g, ""));
    return tried.find((c) => re.test(c)) ?? "";
  } catch {
    return "";
  }
};

/** The pieces of texts the pattern matches: one list per way through its alternatives (the first few). */
function piecesOf(source: string, flags: string, tried: readonly string[]): string[][] {
  let i = 0;
  const cap = 12;
  const join = (a: string[][], b: string[][]): string[][] =>
    a.flatMap((x) => b.map((y) => [...x, ...y])).slice(0, cap);
  const alternatives = (): string[][] => {
    const all: string[][] = [];
    let way: string[][] = [[]];
    while (i < source.length && source[i] !== ")") {
      if (source[i] === "|") {
        i++;
        all.push(...way);
        way = [[]];
        continue;
      }
      way = join(way, atom());
    }
    all.push(...way);
    return all.slice(0, cap);
  };
  const atom = (): string[][] => {
    const c = source[i] as string;
    let got: string[][];
    if (c === "(") {
      const look = /^\(\?(?:=|!|<=|<!)/.exec(source.slice(i, i + 4))?.[0];
      i += look ? look.length : 1;
      if (!look && source[i] === "?")
        i = source[i + 1] === ":" ? i + 2 : source.indexOf(">", i) + 1;
      got = alternatives();
      i++;
      // What a lookahead asks for is what a text needs to keep it busy; the others say what must not be there.
      if (look && look !== "(?=") got = [[]];
    } else if (c === "[") {
      const from = i;
      for (i++; source[i] !== "]"; i++) if (source[i] === "\\") i++;
      i++;
      got = [[one(source.slice(from, i), flags, tried)]];
    } else if (c === "\\") {
      const m = /^\\(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|k<[^>]*>|.)/s.exec(
        source.slice(i),
      );
      const esc = m?.[0] ?? c;
      i += esc.length;
      got = /^\\[bB1-9k]/.test(esc) ? [[]] : [[one(esc, flags, tried)]];
    } else {
      i++;
      got = c === "^" || c === "$" ? [[]] : [[c === "." ? "a" : c]];
    }
    const q = /^(?:[*+?]|\{(\d+)(?:,\d*)?\})\??/.exec(source.slice(i));
    if (q) {
      i += q[0].length;
      const least = Number(q[1] ?? 1);
      if (least > 1)
        got = got.map((g) => Array.from({ length: Math.min(least, 8) }, () => g).flat());
      // Something optional is also left out: the pieces on both sides of it may be neighbours.
      if (q[0][0] === "*" || q[0][0] === "?") got = [...got, []];
    }
    return got;
  };
  return alternatives();
}

/** What is repeated, after what, and how it ends: a text that keeps a pattern trying. */
export interface Pump {
  head: string;
  unit: string;
  end: string;
}

/** The texts most likely to keep a pattern trying. None for one that repeats nothing without end: it is linear. */
export function pumpsOf(source: string, flags: string): Pump[] {
  if (!/[*+]|\{\d+,\}/.test(source)) return [];
  const out = new Map<string, Pump>();
  const add = (head: string, unit: string, end: string) =>
    out.set(JSON.stringify([head, unit, end]), { head, unit, end });
  // A class is stood for by an ordinary character, by one the pattern names elsewhere («.» in `[^@]+\.`), and by each
  // mark that is in two of its classes: where one may end and the other start is what the engine tries over and over.
  const named = TRIED.filter((c) => source.includes(c));
  const classes = [...new Set(source.match(/\[(?:[^\]\\]|\\.)+\]/g) ?? [])];
  const shared = TRIED.filter(
    (c) => /[^\w\s]/.test(c) && classes.filter((k) => one(k, flags, [c])).length > 1,
  );
  for (const tried of [TRIED, [...named, ...TRIED], ...shared.map((c) => [c, ...TRIED])])
    for (const way of piecesOf(source, flags, tried)) {
      const p = way.filter(Boolean);
      for (let from = 0; from < p.length; from++)
        for (let to = from + 1; to <= Math.min(p.length, from + 14); to++) {
          const unit = p.slice(from, to).join("");
          const head = p.slice(0, from).join("");
          const tail = p.slice(to).join("");
          for (const end of ["\u0001", "\u0001\n\u0001", `\u0001${tail}`]) {
            add(head, unit, end);
            add("\u0001", unit, end);
          }
          if (flags.includes("m")) add("", `\r${unit}`, "\u0001");
        }
    }
  return [...out.values()];
}

/** The text a pump makes, of about `size` characters. */
export const textOf = (p: Pump, size: number): string =>
  p.head + p.unit.repeat(Math.ceil(size / p.unit.length)) + p.end;

/** The sizes tried, growing slowly at first: a pattern whose time doubles with each character is caught while small. */
const SIZES = [
  16, 18, 20, 22, 24, 26, 28, 30, 33, 36, 40, 45, 50, 60, 70, 80, 100, 120, 140, 170, 200, 300, 500,
  1000, 2000,
];
/** Milliseconds over which a text of those sizes was not read in one pass, on any machine that runs this. */
const SLOW_MS = 12;
/**
 * For what stays under it: longer texts, each four times the one before. The first two leave out what is linear (4
 * times the time, and not 16); the last one says: read in one pass, looking up to some tens of characters ahead from
 * each place, it takes some 10 ms, and what takes its square, over 250. So far apart that neither a loaded machine nor
 * a CPU clock that moves in steps of 4 ms can confuse them (2026-12-23, both did when the bound was closer).
 */
const LONG = 6000;
const LONGER = 4;
const GROWS = 7;
const LONGEST_MS = 150;

/** The first text found on which a pattern is not linear, or null. */
export function slowOn(source: string, flags: string): Pump | null {
  const re = new RegExp(source, `${flags.replace(/[gy]/g, "")}g`);
  const time = (p: Pump, size: number, now: () => number) => {
    const text = textOf(p, size);
    const t = now();
    text.replace(re, "");
    return now() - t;
  };
  // In this thread's own time, the least of three: once may be the collector's.
  const least = (p: Pump, size: number) => Math.min(...[0, 0, 0].map(() => time(p, size, cpu)));
  for (const p of pumpsOf(source, flags)) {
    for (const size of SIZES)
      if (time(p, size, clock) > SLOW_MS && least(p, size) > SLOW_MS) return p;
    const ms = time(p, LONG, clock);
    if (ms < 1 || time(p, LONG * LONGER, clock) < ms * GROWS) continue;
    // One already over it on the second text is not asked for the third: that would take minutes.
    for (const size of [LONG * LONGER, LONG * LONGER * LONGER])
      if (time(p, size, cpu) > LONGEST_MS && time(p, size, cpu) > LONGEST_MS) return p;
  }
  return null;
}
