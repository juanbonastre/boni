// What the owner types as a number or a duration, read as he writes it in his language: a question's card
// (docs/conversacion.md §3.4) and a table's cell, before it goes to the server.
import { lengthInWords } from "@boni/calendar";

/** Digits in groups of three («1.250», «12.500.000»); a group never starts with a zero («0.500» is not 500). */
const GROUPED = /^[1-9]\d{0,2}([.,\s]\d{3})+$/;

/**
 * A number as the owner writes it in his language: «12,5» and «1.250» in Spanish (a comma decimal, dots in thousands),
 * «12.5» and «1,250» in English. With both, the last one is the decimal in either language. The other language's
 * decimal alone is read as one («12.5» in Spanish) unless three digits follow it, which could be either. Spaces are
 * allowed between groups. Null when it is not a number.
 */
export function parseNumber(text: string, lang: string): number | null {
  const x = text.trim().replace(/^\u2212/, "-");
  const sign = /^[+-]/.test(x) ? x[0] : "";
  let body = (sign ? x.slice(1) : x).trim();
  if (/\s/.test(body)) {
    const m = /^([\d\s]+)([.,]\d+)?$/.exec(body);
    if (!m?.[1] || !GROUPED.test(m[1])) return null;
    body = body.replace(/\s/g, "");
    // Its thousands are the spaces; what follows is a decimal, by the same rule as below.
    if (m[2]) {
      const own = m[2].startsWith(lang === "en" ? "." : ",");
      return own || m[2].length !== 4 ? finite(sign + body.replace(",", ".")) : null;
    }
  }
  if (!/^[\d.,]+$/.test(body) || !/\d/.test(body)) return null;
  const last = Math.max(body.lastIndexOf("."), body.lastIndexOf(","));
  if (last < 0) return finite(sign + body);
  const both = body.includes(".") && body.includes(",");
  const decimal = both ? body[last] : lang === "en" ? "." : ",";
  let whole = body;
  let frac = "";
  if (body[last] === decimal) {
    whole = body.slice(0, last);
    frac = body.slice(last + 1);
    if (!frac) return null;
  } else if (!GROUPED.test(body)) {
    // «12.5» in Spanish, «12,5» in English: the other way of writing a decimal, as people do.
    whole = body.slice(0, last);
    frac = body.slice(last + 1);
    if (!whole || !frac || frac.length === 3) return null;
  }
  if (/[.,]/.test(whole)) {
    if (!GROUPED.test(whole) || whole.includes(decimal ?? "") || (frac && !both)) return null;
    whole = whole.replace(/[.,]/g, "");
  }
  return finite(`${sign}${whole || "0"}${frac ? `.${frac}` : ""}`);
}

const finite = (s: string) => {
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) <= 1e15 ? n : null;
};

/** «1.5e-7» in figures, every one of them. */
function noExponent(s: string): string {
  const [, sign = "", one = "", more = "", power = "0"] =
    /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s) ?? [];
  const zeros = "0".repeat(
    Math.max(0, Math.abs(Number(power)) - (Number(power) < 0 ? 1 : more.length)),
  );
  return Number(power) < 0 ? `${sign}0.${zeros}${one}${more}` : `${sign}${one}${more}${zeros}`;
}

/**
 * `n` as a cell shows it and opens it to edit: the language's decimal sign and no thousands, so it reads back the same.
 * `decimals`: at least that many, with zeros («-118,80» in a column that has «-120,96»); none of its own is cut.
 */
export function numberText(n: number, lang: string, decimals = 0): string {
  const s = String(n);
  const plain = s.includes("e") ? noExponent(s) : s;
  const own = plain.split(".")[1]?.length ?? 0;
  const even = own < decimals ? `${plain}${own ? "" : "."}${"0".repeat(decimals - own)}` : plain;
  return lang === "en" ? even : even.replace(".", ",");
}

/** Minutes as a cell writes them, and the calendar too (its `formatDuration`): «45min», «1h», «1h 15min». */
export const durationText = (min: number) => durationWords(min).replace(/ (?=h|min)/g, "");

/** Minutes as they are said: «45 min», «2 h», «1 h 30 min». */
export const durationWords = (min: number) =>
  [min >= 60 ? `${Math.floor(min / 60)} h` : "", min % 60 || min < 60 ? `${min % 60} min` : ""]
    .filter(Boolean)
    .join(" ");

const HOURS = "(?:h|hr|hrs|horas?|hours?)";
const MINUTES = "(?:m|min|mins|minutos?|minutes?)";

/**
 * A duration in minutes, as a cell writes it («1h 30min») and as people do: «90» (minutes), «1:30», «1h30», «2h»,
 * «1h 15min», «45 min», «1,5h», «media hora». Null when it is none of them (a bare «1,5» says no unit) or not whole minutes.
 */
export function parseDuration(text: string): number | null {
  const x = text.trim().toLowerCase();
  const whole = (n: number) => {
    const r = Math.round(n);
    return Math.abs(r - n) < 1e-6 && Number.isSafeInteger(r) ? r : null;
  };
  let m = new RegExp(`^(\\d+)\\s*${MINUTES}?$`).exec(x);
  if (m) return whole(Number(m[1]));
  m = new RegExp(`^(\\d+)(?:[.,](\\d+))?\\s*${HOURS}$`).exec(x);
  if (m) return whole(Number(`${m[1]}.${m[2] ?? 0}`) * 60);
  m =
    /^(\d+):([0-5]\d)$/.exec(x) ??
    new RegExp(`^(\\d+)\\s*${HOURS}\\s*([0-5]?\\d)\\s*${MINUTES}?$`).exec(x);
  return m ? whole(Number(m[1]) * 60 + Number(m[2])) : lengthInWords(x);
}
