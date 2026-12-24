/** What the editor says of Boni's own steps (AU-127): the caps its code keeps, and the pieces a copy cannot use. */
import {
  type Automation,
  BONI_PIECES,
  BONI_TRIGGER_OWNER,
  BONI_TRIGGERS,
  REVIEW_CAP,
} from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { boniProblems, capOf, copyLoses, strayPieces } from "./boni.ts";
import { said } from "./words.ts";

const t = translator("es");
const en = translator("en");

const doc = (types: readonly string[]): Automation => ({
  format: 1,
  id: "a_01k3vd9x7z0000000002",
  version: 0,
  name: "Leer correo (copia)",
  steps: types.map((type, i) => ({ id: `s_${i}`, name: `Paso ${i}`, type, params: {} })),
  arrows: [],
  settings: {},
});

describe("Boni's own steps in the editor (AU-127)", () => {
  it("AU-127 · AU-211 · the cap a piece's code keeps is said from the code's own figures, and a step with none says none", () => {
    expect(capOf(t, "boni.guideMeasure", true)).toBe(`${REVIEW_CAP.perDay} llamadas al día`);
    expect(capOf(en, "boni.guideMeasure", true)).toBe(`${REVIEW_CAP.perDay} calls a day`);
    expect(capOf(t, "boni.guideSuggest", true)).toBe("1 sugerencia al día");
    expect(capOf(t, BONI_TRIGGERS.spending, true)).toBe("1 aviso al mes");
    // «Llega un correo» keeps its queue only in Boni's own.
    expect(capOf(t, BONI_TRIGGERS.mail, true)).toContain("en cola");
    expect(capOf(t, BONI_TRIGGERS.mail, false)).not.toContain("en cola");
    for (const type of ["boni.mailSave", BONI_TRIGGERS.mailbox, "manual", "collection"])
      expect(capOf(t, type, true), type).toBeNull();
  });

  it("AU-127 · every piece and every trigger of only one of Boni's is marked in a copy, with why; «Llega un correo» and any other step are not", () => {
    const owned = [...BONI_PIECES.map((p) => p.type), ...Object.keys(BONI_TRIGGER_OWNER)];
    const stray = strayPieces(doc([...owned, BONI_TRIGGERS.mail, "collection", "notify"]));
    expect([...stray.keys()]).toEqual(owned.map((_, i) => `s_${i}`));
    for (const [problem] of stray.values())
      expect(said(t, "problem", problem as never, "es")).toBe(
        "Este paso solo funciona en la automatización de Boni",
      );
    // A type nobody knows is still said as one this version lacks.
    expect(
      said(t, "problem", { code: "step.unknownType", detail: { type: "del.futuro" } }, "es"),
    ).toBe("Este paso no existe en esta versión de Boni (del.futuro)");
  });

  it("AU-127 · AU-211 · in Boni's own, a number outside what its table allows says from what to what, as it is typed", () => {
    const of = (type: string, params: Record<string, number>) => {
      const a = doc([type]);
      const drawn = { ...a, steps: a.steps.map((s) => ({ ...s, params })) };
      return (boniProblems(drawn, true).get("s_0") ?? []).map(
        (p) => `${p.param}: ${said(t, "problem", p, "es")}`,
      );
    };
    expect(of(BONI_TRIGGERS.decisions, { every: 10 })).toEqual([]);
    expect(of(BONI_TRIGGERS.decisions, { every: 500 })).toEqual([]);
    for (const every of [9, 501, 20.5])
      expect(of(BONI_TRIGGERS.decisions, { every })).toEqual([
        "every: Un número entero de 10 a 500",
      ]);
    expect(of("boni.guideMeasure", { mails: 21 })).toEqual(["mails: Un número entero de 1 a 20"]);
    expect(of("boni.fold", { days: 0 })).toEqual(["days: Un número entero de 1 a 366"]);
    expect(boniProblems(doc(["boni.mailSave"]), true).size).toBe(0);
    expect(boniProblems(doc(["boni.mailSave"]), false).size).toBe(1);
  });

  it("AU-127 · the notice of «Duplicar» counts the steps the copy cannot use, one or several, and says nothing with none", () => {
    expect(copyLoses(t, doc(["manual", "notify"]))).toBeNull();
    expect(copyLoses(t, doc(["manual", "boni.mailSave"]))).toBe(
      "Un paso de Boni no funciona en la copia",
    );
    expect(copyLoses(en, doc(["boni.mailSave"]))).toBe(
      "One of Boni’s steps does not work in the copy",
    );
    expect(copyLoses(t, doc(["boni.mail", "boni.mailRule", "boni.mailReader"]))).toBe(
      "2 pasos de Boni no funcionan en la copia",
    );
  });
});
