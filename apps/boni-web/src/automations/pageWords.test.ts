// How a page says what an automation showed in it, and why a button did not start one (AU-134, AU-131).
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { cellWords, fieldWords, notStartedWords, numbersOf } from "./pageWords.ts";

const t = translator("es");
const zone = "Europe/Madrid";
const say = (type: string, v: string | number | boolean | null, more = {}) =>
  cellWords(t, "es", zone, { key: "x", type, ...more }, v).replace(/\s/g, " ");

describe("what an automation showed, in the reader's words", () => {
  it("AU-134 · amounts carry their currency, a count carries none, a day and a moment are said in the reader's zone, and what is no day stays as it is", () => {
    expect(say("money", 25.5, { unit: "EUR" })).toBe("25,50 €");
    expect(say("money", 25.5, { unit: "USD" })).toBe("25,50 US$");
    expect(numbersOf([3], { key: "n", type: "money", unit: "", measure: "count" })(3)).toBe("3");
    expect(say("date", "2026-11-03")).toBe("3 nov 2026");
    expect(say("date", "mañana")).toBe("mañana");
    expect(say("datetime", "2026-11-03T23:30:00Z")).toContain("00:30");
    expect(say("checkbox", true)).toBe("Sí");
    expect(say("checkbox", false)).toBe("No");
    expect(say("text", null)).toBe("");
    expect(say("text", "<b>x</b>")).toBe("<b>x</b>");
  });
  it("AU-134 · a column is called by its measure and its field, and by its key only when nothing names it", () => {
    expect(fieldWords(t, { key: "n", measure: "count" })).toBe("Número de filas");
    expect(fieldWords(t, { key: "s", name: "Importe", measure: "sum" })).toBe("Suma de Importe");
    expect(fieldWords(t, { key: "s", name: "Importe" })).toBe("Importe");
    expect(fieldWords(t, { key: "s" })).toBe("s");
  });
  it("AU-131 · every reason of the server for not starting has its words in both languages, the field that is wrong named", () => {
    for (const lang of ["es", "en"] as const)
      for (const code of [
        "not-for-pages",
        "unpublished",
        "off",
        "running",
        "not-personal",
        "no-flow",
        "bad-value",
        "too-often",
        "needs-word",
      ]) {
        const words = notStartedWords(translator(lang), code, { name: "Mes" });
        expect(words, code).toBeTruthy();
        expect(words, code).not.toContain("button.start");
        expect(words, code).not.toContain("{");
      }
    expect(notStartedWords(t, "bad-value", { name: "Mes" })).toContain("Mes");
    expect(notStartedWords(t, "too-large", null)).toBeNull();
  });
});
