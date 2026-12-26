/**
 * What «Buscar» finds a record by, beside its title, and what a text sought asks for: one rule for the server's index
 * (packages/store searchText.ts) and for a device's copy without network (docs/datos.md §11.5). A record is what it says
 * in words, and nothing of how it is kept (D-93). Its texts, its addresses and phones, its options by their names, its
 * numbers and amounts, its body; of a page, which is kept as JSON, the words of its blocks and the ids of the files it
 * shows (the trash finds the pages that use one). A change of what is said here needs a migration that
 * has every record indexed again (`searchSaidMigration` in packages/store searchText.ts says how).
 */
import { type SaidPart, turnLines } from "./said.ts";
import type { FieldDef, SelectOption, TypeDef, Value } from "./schema.ts";

const WORDS = new Set(["text", "longtext", "url", "email", "phone"]);
/**
 * A character of the private zone, which SQLite's unicode61 takes as part of a word and nobody types: what has it is no
 * word of the owner's. It is a number's decimal point («1234¤50») and starts an option in the index (`optionWord`).
 */
const MARK = "\uE000";
/** What a page's JSON says in words, by the name it is kept under, and the files it shows. */
const SAID = new Set(["text", "title", "name", "label", "file", "value", "filterValue"]);
/** What a button or a link carries: each value by a key of its own, all of them the owner's. */
const CARRIED = new Set(["values", "set", "inputs", "pass"]);

/** Whether it is a message to Boni with what it answered (docs/conversacion.md §3.1). */
export const isTurn = (def: Pick<TypeDef, "id">) => def.id === "turn";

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

/** A number's figures as one word, with two decimals at least, so «45,2» and «45,20» both start it. */
const figures = (whole: string, decimals: string) =>
  `${whole.replace(/^0+(?=\d)/, "")}${MARK}${decimals.padEnd(2, "0")}`;
/**
 * The words a number is found by: whole, and as a table shows it, to two decimals (`Intl` rounds what is written, not
 * the binary number: 1.005 is «1,01», which `toFixed` makes 1.00). Its sign is none.
 */
function numberWords(n: number): string[] {
  const [, whole, decimals = ""] = /^(\d+)(?:\.(\d+))?$/.exec(String(Math.abs(n))) ?? [];
  if (!whole) return []; // so large or small that it is written with an «e»
  const words = [figures(whole, decimals)];
  if (decimals.length > 2) {
    const up = (decimals[2] as string) >= "5" ? 1n : 0n;
    const cents = String(BigInt(whole + decimals.slice(0, 2)) + up).padStart(3, "0");
    words.push(figures(cents.slice(0, -2), cents.slice(-2)));
  }
  return words;
}

/** The formats' marks in a line of Markdown: bold, italics, struck, code, a link's and a mention's. */
const MARKS = /\*+|~~|`+|\]\((?:[^()\s]|\([^()\s]*\))*\)|\]\]|\[+/g;
const LETTER = /[\p{L}\p{N}\p{M}]/u;
/**
 * The words with a format in only a part of them, as they are read («**pala**bra»: «palabra»). They are sought
 * beside the text as it is written, so a mark that is only itself may join two words more («2*3» before a word in
 * italics), and none is lost; alone in its line it joins nothing («5*3»). `_` inside a word is no mark.
 */
function splitWords(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const kinds = new Map<string, number>();
    const all = [...line.matchAll(MARKS)].map((m) => {
      const kind = m[0][0] === "]" ? "[" : (m[0][0] as string);
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      return { kind, from: m.index, to: m.index + m[0].length };
    });
    const marks = all.filter((m) => (kinds.get(m.kind) ?? 0) > 1);
    // The letters before each mark, up to the one before it, joined with those just after it, and so on.
    let word = "";
    let parts = 0;
    let at = 0;
    const end = () => {
      if (parts > 1) out.push(word);
      word = "";
      parts = 0;
    };
    for (let i = 0; i <= marks.length; i++) {
      const to = marks[i]?.from ?? line.length;
      let head = at;
      while (head < to && LETTER.test(line[head] as string)) head++;
      if (head > at) {
        word += line.slice(at, head);
        parts++;
      }
      if (head < to) {
        end();
        let tail = to;
        while (tail > head && LETTER.test(line[tail - 1] as string)) tail--;
        if (tail < to) {
          word = line.slice(tail, to);
          parts = 1;
        }
      }
      at = marks[i]?.to ?? to;
    }
    end();
  }
  return out;
}

/**
 * An option as the index keeps it: by its ids, so a new name leaves no old word and writes no record. One word whatever
 * they have in them, and told from any other also once the index folds its case and accents.
 */
export const optionWord = (field: string, option: string) =>
  [field, option]
    .map((id) => MARK + id.replace(/[^a-z0-9]/gu, (c) => `\uE001${c.codePointAt(0)}\uE001`))
    .join("");

/** A value of an answer as the index keeps it: a text as it is, a number or an amount as `numberWords` says. */
function partWords(part: SaidPart): string {
  if (typeof part === "string") return part;
  const v = part.value;
  if (typeof v === "string") return v;
  const n = v && typeof v === "object" && "amount" in v ? v.amount : v;
  return typeof n === "number" ? [String(n), ...numberWords(n)].join(` ${MARK} `) : "";
}
/** What a turn says beside his message, which is its title: what Boni answered, and nothing of how it is kept (D-93). */
const turnText = (values: Readonly<Record<string, Value>>): string => {
  const said = turnLines(values)
    .filter((l) => !l.request)
    .map((l) => l.parts.map(partWords).join(""))
    .join("\n");
  return [said, ...splitWords(said)].join(`\n${MARK}\n`);
};

/**
 * The line of a turn that says most of what is sought, the first of those that say as much, cut to about `room`
 * characters from just before it; null when the turn does not say it, whatever its entry in the index holds (one of a
 * server from before has how it is kept too).
 */
export function lineSaying(
  values: Readonly<Record<string, Value>>,
  asked: string,
  room = 160,
): { mine: boolean; parts: SaidPart[] } | null {
  const lines = turnLines(values);
  // Each begins with a space (`foldedText`): the start of a word.
  const starts = [
    ...new Set(
      soughtIn(asked).flatMap(({ each, ways }) =>
        [...each.flatMap((w) => [w.word, ...w.also]), ...ways].map(foldedText),
      ),
    ),
  ];
  let best = lines[0];
  let most = 0;
  let around = "";
  for (const l of lines) {
    const written = l.parts.map(partWords).join("");
    const text = foldedText([written, ...splitWords(written)].join(` ${MARK} `));
    const here = starts.filter((w) => text.includes(w));
    // The longest say what is sought: «el» or «la» is in every line.
    const n = here.reduce((sum, w) => sum + w.length, 0);
    if (n <= most) continue;
    [best, most] = [l, n];
    around = here.reduce((a, b) => (b.length > a.length ? b : a), "");
    // It says it all: the rest of a long answer is not looked at.
    if (here.length === starts.length) return { mine: l.mine, parts: cutTo(l.parts, around, room) };
  }
  const whole = foldedText(
    withTitle(lines.map((l) => l.parts.map(partWords).join("")).join("\n"), turnText(values)),
  );
  if (!best || !matching(asked)?.(whole)) return null;
  return { mine: best.mine, parts: cutTo(best.parts, around, room) };
}

/** The parts of a line around the first word that starts as `sought`, about `room` characters of them. */
function cutTo(parts: readonly SaidPart[], sought: string, room: number): SaidPart[] {
  /** The text it is, or that it holds; a number or an amount is one word, never cut, nor is a day. */
  const textOf = (p: SaidPart) => {
    const v = typeof p === "string" ? p : p.value;
    return typeof v === "string" && (v === p || v.length > 40 || /\s/u.test(v)) ? v : null;
  };
  const size = (p: SaidPart) => (textOf(p) ?? partWords(p).split(MARK)[0] ?? "").length;
  let at = 0;
  let from = 0;
  for (const p of parts) {
    const text = textOf(p);
    let here = -1;
    if (text === null) here = sought && foldedText(partWords(p)).includes(sought) ? 0 : -1;
    else
      for (const m of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
        const word = foldedText(m[0]);
        // The first of several words sought as one («45 20») is where they start, and so are the letters before a mark
        // of a word with a format in a part of it.
        const marked = /[*~`\]]/.test(text[m.index + m[0].length] ?? "");
        if (
          (sought && word.startsWith(sought)) ||
          sought.startsWith(`${word} `) ||
          (marked && sought.startsWith(word))
        ) {
          here = m.index;
          break;
        }
      }
    if (here >= 0) {
      from = at + here;
      break;
    }
    at += size(p);
  }
  // A few words before it are kept, for what it says to be understood; few, or a narrow list would not show the word.
  const start = from <= LEAD * 1.5 ? 0 : from - LEAD;
  const out: SaidPart[] = [];
  let pos = 0;
  for (const p of parts) {
    const [a, b] = [pos, pos + size(p)];
    pos = b;
    if (b <= start || a >= start + room) continue;
    const text = textOf(p);
    if (text === null) {
      out.push(p);
      continue;
    }
    let [i, j] = [Math.max(0, start - a), Math.min(text.length, start + room - a)];
    // Cut between words, unless one alone is longer than the room.
    if (i > 0) {
      const next = text.slice(i, i + 30).search(/\s/u);
      if (next >= 0 && a + i + next < from) i += next + 1;
      else if (LOW.test(text[i] ?? "")) i++;
    }
    if (j < text.length) {
      let last = j - 1;
      while (last > i && !/\s/u.test(text[last] ?? "")) last--;
      if (last > i && a + last > from) j = last;
      else if (LOW.test(text[j] ?? "")) j--;
    }
    const cut = `${i > 0 ? "…" : ""}${text.slice(i, j)}${j < text.length ? "…" : ""}`;
    // A value whole is written as the conversation writes it (a day, by its name).
    out.push(typeof p === "string" || cut !== text ? cut : p);
  }
  return out;
}
/** How many characters are kept before the word. */
const LEAD = 20;
/** The second half of a character of two (an emoji's): a text is never cut before it. */
const LOW = /[\uDC00-\uDFFF]/;

/**
 * What a record of that type says, its title apart. `option`: how an option is said, by its name unless told: the
 * server's index keeps it by `optionWord`.
 */
export function searchText(
  def: TypeDef,
  values: Readonly<Record<string, Value>>,
  body: string | null | undefined,
  option: (field: FieldDef, id: string) => string = (f, id) =>
    f.options?.find((o) => o.id === id)?.name ?? "",
): string {
  if (isTurn(def)) return turnText(values);
  const texts: string[] = [];
  const rest: string[] = [];
  for (const f of def.fields) {
    const v = values[f.id];
    if (f.id === def.titleField || v === null || v === undefined) continue;
    if (WORDS.has(f.type)) {
      if (typeof v !== "string") continue;
      if (f.type === "phone") texts.push(phone(v));
      else texts.push((saysPage(def, f.type) ? saidIn(v) : null) ?? v);
      continue;
    }
    // Boni's own records are found by their texts alone: their states and counts are how they are kept.
    if (def.system) continue;
    if (f.type === "select" || f.type === "multiselect") {
      for (const id of Array.isArray(v) ? v : [v])
        if (typeof id === "string") rest.push(option(f, id));
    } else if (f.type === "number" || f.type === "money") {
      const n = typeof v === "object" && "amount" in v ? v.amount : v;
      if (typeof n === "number") rest.push(...numberWords(n));
    }
  }
  const said = [...texts, body ?? ""].join("\n");
  // Each after a mark of its own: no two of them are read as one figure («45» and «20», «45,20»).
  return [said, ...splitWords(said), ...rest].join(`\n${MARK}\n`);
}

/** A record's title and what it says (`searchText`) as one text, for who looks in both: no figure is read across them. */
export const withTitle = (title: string, text: string) => `${title}\n${MARK}\n${text}`;

/** One word sought, by the start of one (or some one after another: «45 20»); or any of `also`, which mean it too. */
export interface Word {
  word: string;
  also: string[];
}
/** Some words sought together: all of `each`, or any of `ways`; every one of them the start of a word. */
export interface Sought {
  each: Word[];
  ways: string[];
}
/**
 * How a number written with its points and commas is kept (`numberWords`): «1.234,5», «1,234.5» and «1234.5» are one.
 * With a single one of them before three figures it may be either («1.234»): both. None when it is no number so.
 */
function readings(written: string): string[] {
  const grouped = (s: string) => /^\d{1,3}(?:\.\d{3})+$/.test(s) || /^\d{1,3}(?:,\d{3})+$/.test(s);
  const plain = (s: string) => s.replace(/[.,]/g, "");
  const out: string[] = grouped(written) ? [plain(written).replace(/^0+(?=\d)/, "")] : [];
  const [, whole = "", point, decimals = ""] = /^(.*)([.,])(\d+)$/.exec(written) ?? [];
  if (/^\d+$/.test(whole) || (grouped(whole) && !whole.includes(point as string))) {
    // As typed so far: «45,2» starts «45,20», and the zeros past the second say nothing.
    let to = decimals.length;
    while (to > 2 && decimals[to - 1] === "0") to--;
    out.push(`${plain(whole).replace(/^0+(?=\d)/, "")}${MARK}${decimals.slice(0, to)}`);
  }
  return out;
}
/** A number with points or commas in it; a word, or some figures. */
const TYPED = /(\+?)(?:(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)+)(?![\p{L}\p{N}])|([\p{L}\p{N}]+))/gu;
/** Those that ask for something more: not one that is there twice, nor the start of another («a», with «ana»). */
function asking(words: readonly Word[]): Word[] {
  const starts = words.map((w) => foldedText(w.word));
  return words.filter(
    (w, i) =>
      w.also.length > 0 ||
      !starts.some(
        (s, j) =>
          i !== j &&
          !words[j]?.also.length &&
          s.startsWith(starts[i] as string) &&
          (s !== starts[i] || j < i),
      ),
  );
}
/**
 * What a text sought asks for, all of it: every word as the start of one. Groups of digits one after another are also
 * sought as one number («612 34 56 78» finds «612345678»), and one written with its country («+34», «0034») without it
 * too. A number with its points and commas is sought as those figures one after another, and as the number it is
 * (`readings`). None when it has no word.
 */
export function soughtIn(text: string): Sought[] {
  // Composed (NFC), so an accent apart does not split a word; who looks folds accents and case.
  const words = [...text.normalize("NFC").matchAll(TYPED)].flatMap(([, plus, number, word]) => {
    const also = number ? readings(number) : [];
    const said = number && !also.length ? number.split(/[.,]/) : [number ?? (word as string)];
    return said.map((w, i) => ({ plus: plus === "+" && !i, word: w, also }));
  });
  const out: Sought[] = [];
  for (let i = 0; i < words.length; ) {
    let end = i;
    while (/^\d[\d.,]*$/.test(words[end]?.word ?? "")) end++;
    const run = words.slice(i, Math.max(end, i + 1));
    const together = run.map((w) => w.word.replace(/[.,]/g, "")).join("");
    // One written as a number may be a phone with a single point («93.4123456»).
    const ways =
      run.length > 1 || (run[0]?.also.length && together.length > PHONE_MIN) ? [together] : [];
    // A country's code has one to three digits, and nothing says how many.
    const zeros = together.startsWith("00") ? 2 : 0;
    if (end > i && (run[0]?.plus || zeros))
      for (let n = zeros + (run[0]?.plus ? 1 : 0); n <= zeros + 3; n++)
        if (together.length - n > PHONE_MIN) ways.push(together.slice(n));
    out.push({
      each: asking(run.map((w) => ({ word: w.word.replace(/[.,]/g, " "), also: w.also }))),
      ways,
    });
    i += run.length;
  }
  // Each word asks the index for every option it names: one repeated would cost it as many times.
  const alone = asking(out.flatMap((s) => (s.ways.length ? [] : s.each)));
  return [...out.filter((s) => s.ways.length), ...alone.map((w) => ({ each: [w], ways: [] }))];
}

/** Without accents or case, each word after a space: what the server's index makes of a text (unicode61). */
export const foldedText = (text: string): string =>
  ` ${text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Co}]+/gu, " ")
    .trim()}`;

/** Whether a folded text (`foldedText`) says what is sought, as the index would; null when that has no word. */
export function matching(asked: string): ((folded: string) => boolean) | null {
  const sought = soughtIn(asked).map(({ each, ways }) => ({
    each: each.map((w) => [w.word, ...w.also].map(foldedText)),
    ways: ways.map(foldedText),
  }));
  if (!sought.length) return null;
  return (text) => {
    const has = (w: string) => text.includes(w);
    return sought.every(({ each, ways }) => each.every((w) => w.some(has)) || ways.some(has));
  };
}

/** The options of those types that a word sought names, by the names they have now, as the index keeps them. */
export function optionsNamed(types: readonly TypeDef[]): (words: readonly string[]) => string[] {
  const named: { field: FieldDef; option: SelectOption; name: string }[] = types
    .filter((t) => !t.system)
    .flatMap((t) => t.fields)
    .flatMap((field) =>
      (field.options ?? []).map((option) => ({ field, option, name: foldedText(option.name) })),
    );
  return (words) => {
    const starts = words.map(foldedText);
    return [
      ...new Set(
        named
          .filter((o) => starts.some((w) => o.name.includes(w)))
          .map((o) => optionWord(o.field.id, o.option.id)),
      ),
    ];
  };
}
