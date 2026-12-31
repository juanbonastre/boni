/**
 * What a person types as a number, an amount or a duration, tried with thousands of invented ones (task 399, D-151):
 * each is written from a value that is known, in the ways people and Boni write it, and has to be read as that value.
 * The seed is fixed; to look for more by hand, change it and the number of lines.
 */
import { describe, expect, it } from "vitest";
import { rng } from "../../../../packages/entities/src/random.test-util.ts";
import { durationText, durationWords, numberText, parseDuration, parseNumber } from "./answers.ts";
import { readCell } from "./cellInput.ts";
import { parseAmount } from "./formLogic.ts";

const SEED = 399;
const LINES = 4000;
type Random = ReturnType<typeof rng>;

/** Every line that is not read as what it says, to see them together. */
function wrongOf<T>(make: (r: Random) => { text: string; lang: string; is: T; got: T }) {
  const r = rng(SEED);
  const wrong: unknown[] = [];
  for (let i = 0; i < LINES && wrong.length < 25; i++) {
    const { text, lang, is, got } = make(r);
    if (!Object.is(got, is)) wrong.push({ text, lang, is, got });
  }
  return wrong;
}

/** A number as people write it in their language, and which one it is. */
function someNumber(r: Random, decimals = r.int(4)) {
  const lang = r.pick(["es", "en"]);
  const [thousands, point] = lang === "es" ? [".", ","] : [",", "."];
  const whole = String(r.int(10 ** (1 + r.int(9))));
  const frac = decimals ? String(r.int(10 ** decimals)).padStart(decimals, "0") : "";
  const between = r.pick(["", thousands, thousands, " ", "\u00a0", "\u202f"]);
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, () => between);
  const n = Number(`${whole}${frac ? `.${frac}` : ""}`);
  const minus = n !== 0 && r.int(3) === 0;
  const sign = minus ? r.pick(["-", "−", "- "]) : r.pick(["", "", "+"]);
  return { lang, sign, digits: `${grouped}${frac ? point + frac : ""}`, n: minus ? -n : n };
}

describe("D-151 · numbers, amounts and durations, with invented ones", () => {
  it(`reads a number as its language writes it (seed ${SEED})`, () => {
    expect(
      wrongOf((r) => {
        const { lang, sign, digits, n } = someNumber(r);
        const text = `${sign}${digits}`;
        return { text, lang, is: n, got: parseNumber(text, lang) };
      }),
    ).toEqual([]);
  });

  it(`opens a value in its cell so that it reads back the same (seed ${SEED})`, () => {
    expect(
      wrongOf((r) => {
        const lang = r.pick(["es", "en"]);
        const n = (r.next() - 0.5) * 10 ** (r.int(31) - 15);
        const is = r.int(2) ? n : Number(n.toFixed(r.int(6))) || 0;
        const text = numberText(is, lang);
        return { text, lang, is, got: parseNumber(text, lang) };
      }),
    ).toEqual([]);
  });

  it(`never drops nor adds a figure of whatever is typed (seed ${SEED})`, () => {
    const figures = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");
    const r = rng(SEED);
    const bits = ["0", "1", "5", "12", "250", "000", ".", ",", " ", "-", "+", "€", "EUR", "e", "h"];
    let read = 0;
    for (let i = 0; i < LINES * 3; i++) {
      const text = Array.from({ length: 1 + r.int(6) }, () => r.pick(bits)).join("");
      const lang = r.pick(["es", "en"]);
      const n = parseAmount(text, lang);
      if (n === null) continue;
      read++;
      const back = numberText(Math.abs(n), lang);
      // Its zeros at the end of a decimal part say nothing: «2,50» is 2,5.
      const cut = (s: string) => figures(s).replace(/0+$/, "");
      expect(cut(back), `${JSON.stringify(text)} ${lang} ${n}`).toBe(cut(text));
      expect(/\d\s*(?:€|EUR)\s*[\d.,]*\d/.test(text), `${JSON.stringify(text)} ${n}`).toBe(false);
    }
    expect(read).toBeGreaterThan(LINES / 4);
  });

  it(`reads an amount with its currency, as the cells write it and as people do (seed ${SEED})`, () => {
    expect(
      wrongOf((r) => {
        const { lang, sign, digits, n } = someNumber(r, r.pick([0, 2]));
        const currency = r.pick(["EUR", "EUR", "GBP", "USD", "JPY", "CHF"]);
        const locale = lang === "es" ? "es-ES" : "en-GB";
        const own =
          new Intl.NumberFormat(locale, { style: "currency", currency })
            .formatToParts(0)
            .find((x) => x.type === "currency")?.value ?? currency;
        const mark = r.pick([own, currency]);
        const text = r.pick([
          `${sign}${digits}${r.pick(["", " ", "\u00a0"])}${mark}`,
          `${sign}${mark}${r.pick(["", " "])}${digits}`,
        ]);
        const read = readCell({ id: "f_x", name: "X", type: "money" }, text, {
          lang,
          was: { amount: 1, currency },
        });
        const got = read.ok && (read.value as { amount: number; currency: string });
        return { text, lang, is: `${n} ${currency}`, got: got && `${got.amount} ${got.currency}` };
      }),
    ).toEqual([]);
  });

  it(`reads a duration as the cells write it and as people do (seed ${SEED})`, () => {
    expect(
      wrongOf((r) => {
        const is = r.int(10 ** (1 + r.int(4)));
        const [h, m] = [Math.floor(is / 60), is % 60];
        const mm = String(m).padStart(2, "0");
        const forms = [
          String(is),
          `${is} min`,
          `${is} minutos`,
          durationText(is),
          durationWords(is),
          `${h}:${mm}`,
          `${h}h${mm}`,
          `${h} horas ${m} minutos`,
          `${h} hours ${m} min`,
        ];
        if (h > 0) forms.push(`${h} ${h === 1 ? "hora" : "horas"} y ${m} minutos`);
        if (is === 30) forms.push("media hora");
        if (m % 3 === 0)
          forms.push(
            `${String(is / 60)
              .split(".")
              .join(r.pick([",", "."]))} h`,
          );
        const text = r.pick(forms);
        return { text, lang: "", is, got: parseDuration(text) };
      }),
    ).toEqual([]);
  });
});
