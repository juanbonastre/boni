/**
 * What «Buscar» finds a record by, beside its title, and what a text sought asks for: one rule for the server's index
 * (packages/store searchText.ts) and for a device's copy without network (docs/datos.md §11.5). A record is what it says
 * in words, and nothing of how it is kept (D-93). Its texts, its addresses and phones, its body; of a page, which is
 * kept as JSON, the words of its blocks and the ids of the files it shows (the trash finds the pages that use one).
 */
import type { TypeDef, Value } from "./schema.ts";

const WORDS = new Set(["text", "longtext", "url", "email", "phone"]);
/** What a page's JSON says in words, by the name it is kept under, and the files it shows. */
const SAID = new Set(["text", "title", "name", "label", "file", "value", "filterValue"]);
/** What a button or a link carries: each value by a key of its own, all of them the owner's. */
const CARRIED = new Set(["values", "set", "inputs", "pass"]);

/** Whether it is the field that keeps a page's blocks. */
export const saysPage = (def: TypeDef, type: string) => def.id === "page" && type === "longtext";

/** The words of a page kept as JSON, one to a line; null when it cannot be read as one. */
function saidIn(json: string): string | null {
  let kept: unknown;
  try {
    kept = JSON.parse(json);
  } catch {
    return null;
  }
  const out: string[] = [];
  const read = (x: unknown, said: boolean) => {
    if (typeof x === "string") {
      if (said) out.push(x);
    } else if (Array.isArray(x)) for (const y of x) read(y, said);
    else if (x && typeof x === "object")
      for (const [k, v] of Object.entries(x)) read(v, SAID.has(k) || CARRIED.has(k) || said);
  };
  read(kept, false);
  return out.join("\n");
}

/** The fewest digits a phone is found by when they are not a group of its own: fewer would find it by chance. */
const PHONE_MIN = 6;
/**
 * A phone as it is written and its digits together, from each on: «612345678» finds «+34 612 34 56 78» and
 * «+34612345678», with its country or without it.
 */
function phone(v: string): string {
  const digits = v.replace(/\D/g, "");
  const from = Array.from({ length: Math.max(0, digits.length - PHONE_MIN + 1) }, (_, i) =>
    digits.slice(i),
  );
  return [v, ...from].join(" ");
}

/** What the index keeps of a record of that type, its title apart. */
export function searchText(
  def: TypeDef,
  values: Readonly<Record<string, Value>>,
  body: string | null | undefined,
): string {
  const texts: string[] = [];
  for (const f of def.fields) {
    const v = values[f.id];
    if (!WORDS.has(f.type) || f.id === def.titleField || typeof v !== "string") continue;
    if (f.type === "phone") texts.push(phone(v));
    else texts.push((saysPage(def, f.type) ? saidIn(v) : null) ?? v);
  }
  return [...texts, body ?? ""].join("\n");
}

/** Some words sought together: all of `each`, or any of `ways`; every one of them the start of a word. */
export interface Sought {
  each: string[];
  ways: string[];
}
/**
 * What a text sought asks for, all of it: every word as the start of one. Groups of digits one after another are also
 * sought as one number («612 34 56 78» finds «612345678»), and one written with its country («+34», «0034») without it
 * too. None when it has no word.
 */
export function soughtIn(text: string): Sought[] {
  // Composed (NFC), so an accent apart does not split a word; who looks folds accents and case.
  const words = [...text.normalize("NFC").matchAll(/(\+?)([\p{L}\p{N}]+)/gu)].map((m) => ({
    plus: m[1] === "+",
    word: m[2] as string,
  }));
  const out: Sought[] = [];
  for (let i = 0; i < words.length; ) {
    let end = i;
    while (/^\d+$/.test(words[end]?.word ?? "")) end++;
    const run = words.slice(i, Math.max(end, i + 1));
    const together = run.map((w) => w.word).join("");
    const ways = run.length > 1 ? [together] : [];
    // A country's code has one to three digits, and nothing says how many.
    const zeros = together.startsWith("00") ? 2 : 0;
    if (end > i && (run[0]?.plus || zeros))
      for (let n = zeros + (run[0]?.plus ? 1 : 0); n <= zeros + 3; n++)
        if (together.length - n > PHONE_MIN) ways.push(together.slice(n));
    out.push({ each: run.map((w) => w.word), ways });
    i += run.length;
  }
  return out;
}
