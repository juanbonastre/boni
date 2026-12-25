/**
 * What the search index keeps of a record beside its title (the owner's «Buscar», an assistant's search): what it says
 * in words, and nothing of how it is kept (D-93). Its texts, its addresses and phones, its body; of a page, which is
 * kept as JSON, the words of its blocks and the ids of the files it shows (the trash finds the pages that use one).
 */
import type { DatabaseSync } from "node:sqlite";
import type { TypeDef, Value } from "@boni/entities";

const WORDS = new Set(["text", "longtext", "url", "email", "phone"]);
/** What a page's JSON says in words, by the name it is kept under, and the files it shows. */
const SAID = new Set(["text", "title", "name", "label", "file", "value", "filterValue"]);
/** What a button or a link carries: each value by a key of its own, all of them the owner's. */
const CARRIED = new Set(["values", "set", "inputs", "pass"]);

/** Whether it is the field that keeps a page's blocks. */
const ofPage = (def: TypeDef, type: string) => def.id === "page" && type === "longtext";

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
    else texts.push((ofPage(def, f.type) ? saidIn(v) : null) ?? v);
  }
  return [...texts, body ?? ""].join("\n");
}

/** What a text sought asks: of each part of it, the starts of all these words, or the start of one of these alone. */
interface Sought {
  each: string[];
  ways: string[];
}
/**
 * The parts of a text sought: every word, and groups of digits one after another, sought as one number too
 * («612 34 56 78» finds «612345678»); one written with its country («+34», «0034»), without it as well.
 */
function sought(text: string): Sought[] {
  // Composed (NFC), so an accent apart does not split a word; the index folds accents and case (unicode61).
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

/** What a text sought asks of the index: the start of each word, quoted (never FTS syntax). Null when it has no word. */
export function searchTerms(text: string): string | null {
  const start = (w: string) => `"${w}"*`;
  const terms = sought(text).map(({ each, ways }) => {
    const all = each.map(start).join(" AND ");
    return ways.length ? `((${all}) OR ${ways.map(start).join(" OR ")})` : all;
  });
  return terms.length ? terms.join(" AND ") : null;
}

/** Words as the index folds them (unicode61): without accents or case. */
const wordsOf = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether a text has what is sought, as the index would say: for one the index does not keep apart. */
export function saysIt(asked: string, text: string): boolean {
  const words = wordsOf(text);
  const has = (w: string) => wordsOf(w).every((a) => words.some((x) => x.startsWith(a)));
  return sought(asked).every(({ each, ways }) => each.every(has) || ways.some(has));
}

/** The records kept from before D-93, indexed as they are now: only those of the types whose words it changes. */
export function searchTextMigration(db: DatabaseSync): void {
  const types = (db.prepare("SELECT def FROM types").all() as { def: string }[]).map(
    (r) => JSON.parse(r.def) as TypeDef,
  );
  const put = db.prepare("UPDATE entities_fts SET text = ? WHERE rowid = ?");
  for (const def of types) {
    const changed = def.fields.some(
      (f) =>
        f.id !== def.titleField &&
        (["url", "email", "phone"].includes(f.type) || ofPage(def, f.type)),
    );
    if (!changed) continue;
    const rows = db
      .prepare(
        "SELECT f.rid, e.vals, e.body FROM entities e JOIN fts_rows f ON f.entity = e.id WHERE e.type = ? AND e.deleted IS NULL",
      )
      .iterate(def.id) as Iterable<{ rid: number; vals: string; body: string | null }>;
    for (const r of rows) put.run(searchText(def, JSON.parse(r.vals), r.body), r.rid);
  }
}
