// A value a card of the Bandeja says as text, as its field holds it: what «Corregir» paints and compares (task 249).
import { describe, expect, it } from "vitest";
import { proposedValue } from "./corrections.ts";

describe("a proposed value, as its field holds it (task 249)", () => {
  it("a box, a number, an amount and a list come out of their text; a text stays one, whatever it reads as", () => {
    expect(proposedValue("checkbox", "true")).toBe(true);
    expect(proposedValue("number", "7")).toBe(7);
    expect(proposedValue("multiselect", '["o_casa"]')).toEqual(["o_casa"]);
    expect(proposedValue("money", '{"amount":7,"currency":"EUR"}')).toEqual({
      amount: 7,
      currency: "EUR",
    });
    expect(proposedValue("relation", '["e_1"]')).toEqual(["e_1"]);
    for (const type of ["text", "longtext", "select", "date", "time", "phone", "url", "relation"])
      expect(proposedValue(type, "34"), type).toBe("34");
  });

  it("what is no value of the field, a field not known and a value already typed stay as they are", () => {
    expect(proposedValue("number", "siete")).toBe("siete");
    expect(proposedValue(undefined, "true")).toBe("true");
    expect(proposedValue("checkbox", false)).toBe(false);
    expect(proposedValue("number", null)).toBeNull();
  });
});
