/**
 * Talking with Boni (docs/conversacion.md §3.7), with nothing of the browser in it: what is on the screen as it is said
 * aloud, a sentence at a time, and what the words heard are: an answer, Boni's own voice coming back, or half a phrase.
 */
import { ALOUD, type Lang } from "../i18n.ts";

// ---------- numbers in words ----------
/** «veintiuno» and «uno» before what they count: «veintiún euros», «un millón». */
const before = (words: string) =>
  words.replace(/veintiuno$/, () => ALOUD.es.twentyOne).replace(/uno$/, "un");
function es(n: number): string {
  if (n < 30) return ALOUD.es.small[n] ?? "";
  if (n < 100)
    return (
      (ALOUD.es.tens[Math.floor(n / 10)] ?? "") + (n % 10 ? ` y ${ALOUD.es.small[n % 10]}` : "")
    );
  if (n === 100) return "cien";
  if (n < 1000)
    return (ALOUD.es.hundreds[Math.floor(n / 100)] ?? "") + (n % 100 ? ` ${es(n % 100)}` : "");
  const [each, one, many] = n < 1e6 ? [1000, "mil", "mil"] : ([1e6, ...ALOUD.es.million] as const);
  const [times, rest] = [Math.floor(n / each), n % each];
  return `${times === 1 ? one : `${before(es(times))} ${many}`}${rest ? ` ${es(rest)}` : ""}`;
}
function en(n: number): string {
  if (n < 20) return ALOUD.en.small[n] ?? "";
  if (n < 100)
    return (ALOUD.en.tens[Math.floor(n / 10)] ?? "") + (n % 10 ? `-${ALOUD.en.small[n % 10]}` : "");
  if (n < 1000)
    return `${ALOUD.en.small[Math.floor(n / 100)]} hundred${n % 100 ? ` ${en(n % 100)}` : ""}`;
  const [each, name] = n < 1e6 ? [1000, "thousand"] : [1e6, "million"];
  return `${en(Math.floor(n / each))} ${name}${n % each ? ` ${en(n % each)}` : ""}`;
}
/** A whole number in words; one longer than anyone says is left in its digits. */
export const inWords = (n: number, lang: Lang) =>
  n < 1e9 ? (lang === "es" ? es(n) : en(n)) : String(n);

const FEMALE = /^(hora|una)/;

/** A number as the screen writes it («1.234,56 €», «$1,234.56», «12,5 %») as it is said. */
function numberAloud(lang: Lang, whole: string, part: string, unit: string): string {
  const n = Number(whole);
  const names = ALOUD[lang].units[unit];
  const money = unit === "€" || unit === "$";
  const exact = !part || Number(part) === 0;
  let words = inWords(n, lang);
  if (names && lang === "es")
    words = FEMALE.test(names[0]) ? words.replace(/uno$/, "una") : before(words);
  if (exact) return names ? `${words} ${names[n === 1 ? 0 : 1]}` : words;
  if (money && names) {
    const cents = inWords(Number(part.padEnd(2, "0").slice(0, 2)), lang);
    const with_ = lang === "es" ? "con" : "and";
    return n === 0
      ? `${before(cents)} ${ALOUD[lang].cents}`
      : `${words} ${names[n === 1 ? 0 : 1]} ${with_} ${cents}`;
  }
  // «coma cero cinco»: what starts with zeros is said with them.
  const zeros = /^0*/.exec(part)?.[0].length ?? 0;
  const digits = part.length > 3 ? [...part].map(Number) : [...Array(zeros).fill(0), Number(part)];
  const point = lang === "es" ? "coma" : "point";
  const said = digits.map((d) => inWords(d, lang)).join(" ");
  return `${inWords(n, lang)} ${point} ${said}${names ? ` ${names[1]}` : ""}`;
}

/** The text of the screen as it is read aloud: numbers, hours, dates and signs in words, and no marks. */
export function aloud(text: string, lang: Lang): string {
  const month = (m: string) => ALOUD[lang].months[Number(m) - 1];
  const day = (d: string, m: string, y?: string) => {
    const name = month(m);
    if (!name || Number(d) > 31) return null;
    if (lang === "es") return `${Number(d)} de ${name}${y ? ` de ${y}` : ""}`;
    return `${name} ${Number(d)}${y ? `, ${y}` : ""}`;
  };
  const group = lang === "es" ? "\\." : ",";
  const point = lang === "es" ? "," : "\\.";
  const NUMBER = new RegExp(
    `(?<![\\p{L}\\d.,])([€$])?(\\d{1,3}(?:${group}\\d{3})+|\\d+)(?:${point}(\\d+))?(?:\\s?(€|\\$|%|°C|°|(?:kg|km|min|g|m|h|s)(?![\\p{L}\\d])))?(?![\\d])`,
    "gu",
  );
  return text
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/https?:\/\/\S+/g, () => (lang === "es" ? "un enlace" : "a link"))
    .replace(/(\d{4})-(\d\d)-(\d\d)/g, (all, y, m, d) => day(d, m, y) ?? all)
    .replace(
      /(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?!\d)/g,
      (all, d, m, y) => day(d, m, y) ?? all,
    )
    .replace(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g, (_all, h, m) => {
      const hour = lang === "es" && Number(h) === 1 ? "una" : inWords(Number(h), lang);
      if (m === "00") return lang === "es" ? hour : `${hour} o'clock`;
      return `${hour} ${lang === "es" ? "y " : m < "10" ? "oh " : ""}${inWords(Number(m), lang)}`;
    })
    .replace(NUMBER, (all, sign = "", n, part = "", unit = "") => {
      const whole = n.replace(/\D/g, "");
      // A small one alone is said well as it is; a code, with its zeros in front, too.
      if (!sign && !unit && !part && (whole.length < 4 || whole.startsWith("0"))) return all;
      // A year: «de 2027».
      if (!sign && !unit && !part && n === whole && /^(19|20)\d\d$/.test(whole)) return all;
      return numberAloud(lang, whole, part, sign || unit);
    })
    .replace(/[«»"“”*_`#|<>[\]{}]/g, "")
    .replace(/\s+[·—–]\s+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

/** One is said while the next is made ready; a short one is not worth a breath of its own, and a long one waits. */
const LONG = 220;
/** What is on the screen is there to be read: aloud, only its beginning. */
const MOST = 700;

/** The texts of an answer as they are said, one after another; `more`, said after when there is more than is said. */
export function sentencesOf(texts: readonly string[], lang: Lang, more: string): string[] {
  const out: string[] = [];
  let length = 0;
  for (const text of texts) {
    for (const s of text.replace(/\s+/g, " ").split(/(?<=[.!?…:;])\s+(?=\S)/)) {
      const said = aloud(s, lang);
      if (!/[\p{L}\p{N}]/u.test(said)) continue;
      if (length + said.length > MOST && out.length) return [...out, more];
      length += said.length;
      // Too long for one breath: at its commas.
      let left = said;
      while (left.length > LONG) {
        const comma = left.lastIndexOf(", ", LONG);
        const at = comma > 40 ? comma + 1 : left.lastIndexOf(" ", LONG);
        if (at <= 0) break;
        out.push(left.slice(0, at).trim());
        left = left.slice(at).trim();
      }
      out.push(/[.!?…]$/.test(left) ? left : `${left.replace(/[,:;]$/, "")}.`);
    }
  }
  return out;
}

// ---------- what was heard ----------
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const wordsOf = (text: string) => plain(text).split(" ").filter(Boolean);

/** After one of these nobody has finished: he is thinking of what comes next. */
const HANGING = new Set(
  (
    "y e o u que de del a al el la los las un una unos unas en con por para sin sobre mi tu su mis tus sus este esta " +
    "pero porque como cuando si entonces pues eh em mm " +
    "and or the an of to in on with for my your his her this that but because when if so um uh"
  ).split(" "),
);
/** How long he has to be silent for what he said to be sent. */
export const turnRest = (said: string) =>
  // A «sí» alone is not the «si» that something follows.
  /[,…]\s*$/.test(said) || (yesOrNo(said) === null && HANGING.has(wordsOf(said).at(-1) ?? ""))
    ? 3000
    : 1300;

/** Boni's own voice, come back by the microphone: the words heard are, in their order, what it was saying. */
export function isEcho(heard: string, saying: string): boolean {
  const [a, b] = [wordsOf(heard), wordsOf(saying)];
  if (!a.length) return false;
  let row = new Array<number>(b.length + 1).fill(0);
  for (const word of a) {
    const next = [0];
    for (let j = 1; j <= b.length; j++)
      next[j] = word === b[j - 1] ? (row[j - 1] ?? 0) + 1 : Math.max(row[j] ?? 0, next[j - 1] ?? 0);
    row = next;
  }
  return (row[b.length] ?? 0) / a.length >= 0.7;
}

/** «Para», said over it: it is quiet, and nothing is sent. */
export const isHush = (heard: string) =>
  /^(para|para ya|calla|callate|silencio|basta|vale para|boni para|boni calla|stop|quiet|be quiet|shut up)$/.test(
    plain(heard),
  );

const ORDER = [
  /^(la |el )?(primer[ao]?|uno|una|1)$|^(the )?first( one)?$|^one$/,
  /^(la |el )?(segund[ao]|dos|2)$|^(the )?second( one)?$|^two$/,
  /^(la |el )?(tercer[ao]?|tres|3)$|^(the )?third( one)?$|^three$/,
  /^(la |el )?(cuart[ao]|cuatro|4)$|^(the )?fourth( one)?$|^four$/,
];
/** Which of a question's options he said, by its name or its place; -1 when it is none of them, or more than one. */
export function optionSaid(heard: string, options: readonly string[]): number {
  const said = plain(heard);
  const names = options.map(plain);
  const same = names.indexOf(said);
  if (same >= 0) return same;
  const inside = names.flatMap((n, i) => (n && ` ${said} `.includes(` ${n} `) ? [i] : []));
  if (inside.length === 1) return inside[0] ?? -1;
  const place = ORDER.findIndex((r) => r.test(said));
  return place < options.length ? place : -1;
}
/** A plain «sí» or «no», and nothing else said with it. */
export function yesOrNo(heard: string): boolean | null {
  const said = plain(heard);
  if (/^(si|si si|si claro|claro|vale|si por favor|yes|yes please|yeah|ok|okay)$/.test(said))
    return true;
  if (/^(no|no no|no gracias|que no|nope|no thanks|no thank you)$/.test(said)) return false;
  return null;
}
