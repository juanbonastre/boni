import { describe, expect, it } from "vitest";
import { dayText, lineOf, moneyText } from "./recordLine.ts";

const plain = (s: string) => s.replace(/\u00a0|\u202f/g, " ");

describe("a record's line in a list (task 221, 126)", () => {
  it("money in the app's language, with its sign and its cents", () => {
    const v = { amount: -1106.4, currency: "EUR" };
    expect(plain(moneyText(v, "es"))).toBe("−1.106,40 €");
    expect(plain(moneyText(v, "en"))).toBe("−€1,106.40");
    expect(plain(moneyText({ amount: 3, currency: "no es" }, "es"))).toBe("3,00");
  });
  it("a day has its year when it is not this one", () => {
    expect(dayText("2026-12-21", "es", "2026-12-22")).toBe("21 dic");
    expect(dayText("2025-12-21", "es", "2026-12-22")).toBe("21 dic 2025");
    expect(dayText("no", "es")).toBe("");
  });
  it("what is named by a code is told by its line; anything else by its name", () => {
    const says = { amount: { amount: -2, currency: "EUR" }, words: "Metro", date: "2020-01-02" };
    const code = lineOf("2026-12-21-62-662", says, "es");
    expect(plain(code.title)).toBe("−2,00 € · Metro");
    expect(code.sub).toBe("2 ene 2020");
    expect(plain(lineOf("Billete", says, "es").sub)).toBe("−2,00 € · Metro · 2 ene 2020");
    // Nothing better to be called by.
    expect(lineOf("2026-12-21-62-662", {}, "es").title).toBe("2026-12-21-62-662");
  });
});
