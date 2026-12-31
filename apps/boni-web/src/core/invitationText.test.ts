import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { invitationLines, repeatsText, seriesText, spanText } from "./invitationText.ts";

const es = translator("es");
const day = (d: string) => d.slice(5);
const rule = {
  freq: "weekly" as const,
  interval: 1,
  byWeekday: [],
  nth: null,
  on: null,
  until: null,
};

describe("what a card says of an invitation (task 288, D-101, D-102)", () => {
  it("from when to when, also past midnight and for whole days", () => {
    const span = { day: "2026-11-11", start: "22:00", end: "23:00", endDay: null };
    expect(spanText(day, span)).toBe("11-11, 22:00–23:00");
    expect(spanText(day, { ...span, end: "01:30", endDay: "2026-11-12" })).toBe(
      "11-11, 22:00 – 11-12, 01:30",
    );
    expect(spanText(day, { day: "2026-11-11", start: null, end: null, endDay: "2026-11-13" })).toBe(
      "11-11 – 11-13",
    );
  });

  it("how it repeats, with its days from Monday, in both languages", () => {
    const two = { ...rule, byWeekday: [0, 3, 1], until: "2026-12-02" };
    expect(repeatsText(es, day, "es", two)).toBe(
      "Se repite cada semana, lunes, miércoles y domingo, hasta el 12-02",
    );
    expect(repeatsText(translator("en"), day, "en", { ...two, interval: 2 })).toBe(
      "Repeats every 2 weeks, Monday, Wednesday and Sunday, until 12-02",
    );
    expect(repeatsText(es, day, "es", null)).toBe("Se repite varios días");
  });

  it("task 306 · which weekday of the month, in both languages", () => {
    const second = { ...rule, freq: "monthly" as const, byWeekday: [2], nth: 2 };
    expect(repeatsText(es, day, "es", second)).toBe("Se repite cada mes, el segundo martes");
    expect(repeatsText(es, day, "es", { ...second, interval: 2, nth: -1 })).toBe(
      "Se repite cada 2 meses, el último martes",
    );
    expect(repeatsText(translator("en"), day, "en", { ...second, byWeekday: [5] })).toBe(
      "Repeats every month, on the second Friday",
    );
  });

  it("D-116 · which days of the month, by their weekday or their number, in both languages", () => {
    const said = (lang: "es" | "en", ...on: [n: number, wd: number | null][]) =>
      repeatsText(translator(lang), day, lang, {
        ...rule,
        freq: "monthly",
        on: on.map(([n, wd]) => ({ n, wd })),
      });
    expect(said("es", [2, 2], [4, 2])).toBe("Se repite cada mes, el segundo y el cuarto martes");
    expect(said("en", [2, 2], [4, 2])).toBe(
      "Repeats every month, on the second and on the fourth Tuesday",
    );
    expect(said("es", [1, 1], [3, 0])).toBe(
      "Se repite cada mes, el primer lunes y el tercer domingo",
    );
    expect(said("es", [1, null], [15, null])).toBe("Se repite cada mes, el día 1 y el día 15");
    expect(said("en", [15, null], [-1, null])).toBe(
      "Repeats every month, on day 15 and on the last day",
    );
  });

  it("what of it is left out, and what a change does to the series", () => {
    const lines = (i: object) =>
      invitationLines(es, day, "es", {
        until: { day: "2026-11-12", time: "01:30" },
        endKept: true,
        where: null,
        hourLost: null,
        repeats: { rule, lost: false, kept: true },
        ...i,
      });
    expect(lines({})).toEqual(["Se repite cada semana"]);
    expect(lines({ where: "Sala 2.3", hourLost: "17:00–18:00", repeats: null })).toEqual([
      "Lugar: Sala 2.3",
      "Esta colección no guarda la hora (17:00–18:00): solo se guarda el día.",
    ]);
    expect(lines({ endKept: false, repeats: { rule, lost: false, kept: false } })).toEqual([
      "Se repite cada semana",
      "Esta colección no guarda series: solo se guarda el primer día.",
      "Esta colección no guarda en qué día termina: se guarda sin el final.",
    ]);
    expect(lines({ repeats: { rule: null, lost: true, kept: false } })[1]).toContain(
      "Boni no entiende cómo se repite",
    );
    expect(seriesText(es, { move: 3, take: 1, add: 0 })).toBe(
      "Toda la serie desde hoy: 3 días se mueven, 1 día se quita",
    );
  });
});
