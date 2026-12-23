// What tells apart the records a mention may name (problem 383).
import { describe, expect, it } from "vitest";
import type { PageInfo, Titled } from "../core/agent.ts";
import { mentionLines } from "./mentionLines.ts";

const t = (key: string) =>
  ({ "mention.page": "Página", "page.untitled": "Sin título" })[key] ?? key;
const note = (id: string, updated: number, more: Partial<Titled> = {}): Titled => ({
  id,
  type: "t_notas",
  collection: "Notas",
  title: "Reunión",
  updated,
  ...more,
});
const DAY = Date.UTC(2026, 11, 21, 10, 5);
const said = (rows: Titled[], pages: PageInfo[] = []) =>
  mentionLines(rows, pages, "es", t).map((l) => [l.where, l.when, l.more]);

describe("the records of one title a mention may name", () => {
  it("each says how its text starts, without its marks, and what its fields say", () => {
    expect(
      said([
        note("a", DAY, { start: "**Presupuesto** del [viaje](https://example.org)" }),
        note("b", DAY, { start: "Horarios", says: { words: "Trabajo" } }),
      ]),
    ).toEqual([
      ["Notas", "21 dic 2026", "Presupuesto del viaje"],
      ["Notas", "21 dic 2026", "Trabajo · Horarios"],
    ]);
  });
  it("two that read the same say the time they changed, to the second when the minute is one", () => {
    const lines = said([
      note("a", DAY),
      note("b", DAY + 60_000),
      note("c", DAY + 61_000),
      note("d", DAY + 86_400_000),
    ]);
    expect(new Set(lines.map((l) => l.join())).size).toBe(4);
    expect(lines[0]?.[1]).toMatch(/^21 dic 2026,? \d\d:05$/);
    expect(lines[1]?.[1]).toMatch(/:06:00$/);
    expect(lines[3]?.[1]).toBe("22 dic 2026");
  });
  it("a page says where it is", () => {
    const page = (id: string, title: string, parent: string | null): PageInfo => ({
      id,
      title,
      parent,
      icon: "",
      position: 1,
    });
    const pages = [page("p1", "Trabajo", null), page("p2", "Reunión", "p1")];
    expect(said([note("p2", DAY, { type: "page" })], pages)).toEqual([
      ["Página", "21 dic 2026", "Trabajo"],
    ]);
  });
});
