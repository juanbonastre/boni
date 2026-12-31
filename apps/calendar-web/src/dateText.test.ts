/** How the calendar writes days, moments, repetitions and colours, and what it reads as an hour or as a link. */
import { daysFromCivil, formatMinute, fromLocal, PALETTE } from "@boni/calendar";
import { afterEach, describe, expect, it } from "vitest";
import { COLORS, colorName } from "./colors.ts";
import { asLink } from "./components/EventDetail.tsx";
import { parseTime } from "./components/fields.tsx";
import { dayText, monthWord, stampText } from "./dateText.ts";
import { setLocale } from "./i18n.ts";
import { recurrenceLabel } from "./recurrence.ts";

const spaces = (s: string) => s.replace(/\u00a0/g, " ");
const day = daysFromCivil(2026, 12, 22);
afterEach(() => setLocale("es"));

describe("a day and a moment (368, 416, 516)", () => {
  it("writes the day first, its month as a word, and the year whole when it is not this one", () => {
    expect(spaces(dayText(day, "es", 2026))).toBe("Mar 22 dic ’26");
    expect(spaces(dayText(day, "en", 2026))).toBe("Tue 22 Dec ’26");
    expect(spaces(dayText(daysFromCivil(1900, 1, 1), "es", 2026))).toBe("Lun 1 ene 1900");
    expect(spaces(dayText(day, "es", 2026, { bare: true }))).toBe("Mar 22 dic");
    expect(spaces(dayText(day, "es", 2027, { bare: true, name: false }))).toBe("22 dic 2026");
  });

  it("writes «Creado» with its year, in one piece, in both languages and both hour formats", () => {
    const at = fromLocal(day, 18 * 60 + 44, "Europe/Madrid");
    const es = stampText(at, "Europe/Madrid", "es", true);
    expect(spaces(es)).toBe("22 dic 2026, 18:44");
    expect(es).not.toContain(" ");
    expect(spaces(stampText(at, "Europe/Madrid", "es", false))).toBe("22 dic 2026, 6:44 p. m.");
    expect(spaces(stampText(at, "Europe/Madrid", "en", false))).toBe("22 Dec 2026, 6:44 PM");
  });

  it("writes a month's name as each language does (527)", () => {
    expect([monthWord(12, "es"), monthWord(12, "en"), monthWord(1, "en")]).toEqual([
      "dic",
      "Dec",
      "Jan",
    ]);
  });
});

describe("what is typed", () => {
  it("reads an hour as people write it, and nothing impossible (415, 416)", () => {
    const read = (all: string[]) => all.map(parseTime);
    expect(read(["21h", "9", "9:5", "0930", "21:00", "24:00"])).toEqual([
      1260, 540, 545, 570, 1260, 1440,
    ]);
    expect(read(["3 p. m.", "3 pm", "3:15 P.M.", "12 a. m.", "12 pm"])).toEqual([
      900, 900, 915, 0, 720,
    ]);
    expect(read(["25:61", "25h", "9:60", "24:01", "tarde", ""])).toEqual(Array(6).fill(null));
  });

  it("reads back every hour of the day as the calendar writes it (D-151)", () => {
    for (let m = 0; m < 1440; m++)
      for (const text of [
        formatMinute(m, true),
        formatMinute(m, false, "es"),
        formatMinute(m, false, "en"),
        `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`,
        `${Math.floor(m / 60)}.${String(m % 60).padStart(2, "0")}`,
      ])
        expect(parseTime(text), text).toBe(m);
  });

  it("completes a link's address, and takes no text that is none (550)", () => {
    expect(asLink(" ejemplo.com/a?b=1 ")).toBe("https://ejemplo.com/a?b=1");
    expect(asLink("http://ejemplo.com")).toBe("http://ejemplo.com");
    for (const s of ["hola", "hola mundo.com", "javascript:alert(1)", "ana@ejemplo.com", ""])
      expect(asLink(s), s).toBeNull();
  });
});

describe("words", () => {
  it("says the end of a repetition as the dates are written", () => {
    const rule = { freq: "weekly", interval: 1, until: day } as const;
    expect(spaces(recurrenceLabel(rule, "es", 2026))).toContain("hasta el 22 dic");
    expect(spaces(recurrenceLabel(rule, "es", 2026))).not.toContain("2026");
    expect(spaces(recurrenceLabel(rule, "es", 2025))).toContain("22 dic 2026");
  });

  it("has a name for every colour of the palette, in both languages (426)", () => {
    for (const locale of ["es", "en"] as const) {
      setLocale(locale);
      const names = COLORS.map(colorName);
      expect(new Set(names).size).toBe(Object.keys(PALETTE).length);
      for (const n of names) expect(n).toMatch(/^\p{Lu}\p{Ll}+$/u);
    }
  });
});
