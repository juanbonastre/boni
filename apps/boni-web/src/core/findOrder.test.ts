import { describe, expect, it } from "vitest";
import type { Found } from "./agent.ts";
import { fits, recordFits, sameTogether } from "./findOrder.ts";

const row = (id: string, title: string, inTitle = true, date?: string): Found => ({
  id,
  type: "t",
  collection: "C",
  title,
  updated: 0,
  inTitle,
  ...(date ? { says: { date } } : {}),
});

describe("the order of «Buscar» (task 221, 279)", () => {
  it("what was typed, then a word that starts so, then the rest", () => {
    expect(fits("cafe", ["cafe"])).toBe(0);
    expect(fits("bebida/cafe", ["cafe"])).toBe(1);
    expect(fits("cafe con leche", ["leche", "caf"])).toBe(1);
    expect(fits("descafeinado", ["cafe"])).toBe(2);
    // The first place it is in is not the one that counts.
    expect(fits("descafeinado y cafe", ["cafe"])).toBe(1);
    expect(fits("te", ["cafe"])).toBeNull();
  });
  it("a record found in its text or named by a code goes last, unless its code was typed whole", () => {
    expect(recordFits(row("a", "Café"), "cafe", ["cafe"])).toBe(0);
    expect(recordFits(row("a", "Lista", false), "lista", ["cafe"])).toBe(3);
    const code = "2025-12-27-03-303";
    expect(recordFits(row("a", code, false), code, ["cafe"])).toBe(4);
    expect(recordFits(row("a", code), code, ["2025"])).toBe(4);
    expect(recordFits(row("a", code), code, [code])).toBe(0);
  });
  it("those of one name go together, the latest day first", () => {
    const rows = [
      row("1", "Comida", true, "2026-01-02"),
      row("2", "Cena"),
      row("3", "Comida", true, "2026-03-02"),
      row("4", "Comida"),
    ];
    expect(sameTogether(rows).map((r) => r.id)).toEqual(["3", "1", "4", "2"]);
  });
});
