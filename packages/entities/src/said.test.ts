/** What is said in a turn (said.ts) and the line of it a search shows (`lineSaying`). */
import { describe, expect, it } from "vitest";
import { turnLines } from "./said.ts";
import type { FieldDef, TypeDef, Value } from "./schema.ts";
import { lineSaying, searchText } from "./searchText.ts";

const label = { integrity: "model", sensitivity: "personal", thirdParty: false, sources: [] };
const v = (value: unknown) => ({ t: "v", value, label, derived: false });
const rec = (fields: Record<string, unknown>) => ({
  t: "rec",
  label,
  fields: Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, v(x)])),
});
const items = (...all: unknown[]) => ({ t: "list", items: all, label });
const reply = (component: string, data: Record<string, unknown>) => ({ component, data });
const turn = (request: string, replies: unknown[], more: Record<string, Value> = {}) => ({
  f_request: request,
  f_conversation: "e_01conversa",
  f_run: "mcp-corrida",
  f_status: "done",
  f_replies: JSON.stringify(replies),
  ...more,
});
/** Its lines as text, a value between angle brackets. */
const lines = (values: Record<string, Value>) =>
  turnLines(values).map(
    (l) =>
      `${l.mine ? "yo" : "Boni"}: ${l.parts
        .map((p) => (typeof p === "string" ? p : `<${JSON.stringify(p.value)}>`))
        .join("")}`,
  );
const def = {
  id: "turn",
  system: true,
  titleField: "f_request",
  fields: ["request", "conversation", "run", "status", "replies", "pending", "pointed"].map(
    (k) => ({ id: `f_${k}`, type: "longtext" }) as FieldDef,
  ),
} as unknown as TypeDef;

describe("what is said in a turn", () => {
  it("D-93 · line by line as the conversation shows it, and nothing of how it is kept", () => {
    const all = turn(
      "¿Cuándo es la cita?\n\nY el importe",
      [
        reply("text", {
          template: v("El {a} en {b}.\nLleva {c} y {z}"),
          a: v("2026-12-29"),
          b: v("Teruel"),
          c: items(v("DNI"), rec({ id: "e_01x", titulo: "Volante", hora: 9 })),
        }),
        reply("list", {
          caption: v("Tus citas"),
          fields: v("titulo, dia"),
          group: v("clase"),
          items: items(
            rec({
              id: "e_01cita",
              type: "t_cita",
              titulo: "Dentista",
              dia: "2026-12-29",
              clase: "Salud",
              nota: "oculta",
            }),
          ),
        }),
        reply("table", {
          rows: items(rec({ id: "e_01fila", type: "t_x", que: "Taxi", importe: 45.2 })),
        }),
        reply("number", { value: v(1234.5), unit: v("euros"), caption: v("Gastado") }),
        reply("asked", { prompt: v("¿Mañana o tarde?"), answer: v("tarde"), control: v("choice") }),
        reply("asked", { prompt: v("¿Seguro?"), answer: v(true) }),
        reply("run", { run: v("corrida-secreta"), caption: v("Lo hecho") }),
        reply("text", { template: v("{a}"), a: v({ proposal: "p1" }) }),
      ],
      {
        f_pointed: JSON.stringify([{ ref: { id: "e_01ref" }, title: "Factura.pdf" }]),
        f_pending: JSON.stringify({ kind: "ask", id: "q", prompt: v("¿Y el lugar?"), options: [] }),
      },
    );
    expect(lines(all)).toEqual([
      "yo: ¿Cuándo es la cita?",
      "yo: Y el importe",
      "yo: Factura.pdf",
      'Boni: El <"2026-12-29"> en <"Teruel">.',
      'Boni: Lleva <"DNI">, <"Volante"> y {z}',
      'Boni: <"Tus citas">',
      'Boni: <"Salud"> · <"Dentista"> · <"2026-12-29">',
      'Boni: <"Taxi"> · <45.2>',
      'Boni: <"Gastado">',
      'Boni: <1234.5> <"euros">',
      'Boni: <"¿Mañana o tarde?">',
      'yo: <"tarde">',
      'Boni: <"¿Seguro?">',
      'Boni: <"Lo hecho">',
      'Boni: <"¿Y el lugar?">',
    ]);
    const said = searchText(def, all, null);
    expect(said).not.toMatch(/e_01|corrida|done|integrity|oculta|template|proposal|¿Cuándo/);
    expect(said).toContain("Dentista");
  });

  it("what cannot be read says nothing, and breaks nothing", () => {
    for (const bad of [
      "{",
      "3",
      '[null,{"component":"text"},{"component":"list","data":{"items":4}}]',
    ])
      expect(lines({ f_request: "hola", f_replies: bad, f_pointed: bad, f_pending: bad })).toEqual([
        "yo: hola",
      ]);
    expect(turnLines({})).toEqual([]);
  });
});

describe("the line a search shows", () => {
  const all = turn("Apunta la cita", [
    reply("text", {
      template: v("Hecho: mañana vas al médico.\nEl dentista es el {a}, {b}"),
      a: v("2026-12-29"),
      b: v("a las 10"),
    }),
    reply("number", { value: v({ amount: 1234.5, currency: "EUR" }) }),
  ]);
  const says = (q: string) => {
    const l = lineSaying(all, q);
    return l && [l.mine, ...l.parts];
  };

  it("D-93 · the one with most of the words, whatever its accents, with its values to be written as days and amounts", () => {
    expect(says("cita")).toEqual([true, "Apunta la cita"]);
    expect(says("MEDICO")).toEqual([false, "Hecho: mañana vas al médico."]);
    const dentist = [
      false,
      "El dentista es el ",
      { value: "2026-12-29" },
      ", ",
      { value: "a las 10" },
    ];
    expect(says("dentista 10")).toEqual(dentist);
    // Said between his message and the answer: the line that says more of it.
    expect(says("cita dentista las")).toEqual(dentist);
    expect(says("1.234,5")).toEqual([false, { value: { amount: 1234.5, currency: "EUR" } }]);
  });

  it("none when it does not say it all, or only how it is kept does", () => {
    for (const q of ["cita ausente", "integrity", "done", "e_01conversa", "ntista", "¿?", ""])
      expect(says(q), q).toBeNull();
  });

  it("D-93 · short words weigh little, a word is one from its start, and one with a format in a part of it is found", () => {
    const answer = (text: string) => [reply("text", { template: v(text) })];
    // «la» is in both lines; what is sought is in the second.
    const vaccine = turn("Prepara la maleta", answer("Hecho.\nNo olvides poner vacuna y cartilla"));
    expect(lineSaying(vaccine, "la vacuna")?.parts).toEqual(["No olvides poner vacuna y cartilla"]);
    const long = `El martes tienes ${"cosas que hacer por la casa ".repeat(8)}y el dentista a las siete.`;
    expect(String(lineSaying(turn("hola", answer(long)), "el dentista")?.parts[0])).toContain(
      "dentista",
    );
    const bread = turn("Quiero una empanada", answer("Compra pan"));
    expect(lineSaying(bread, "pan")).toEqual({ mine: false, parts: ["Compra pan"] });
    const marked = turn(
      "hola",
      answer(`Bien.\n${"algo de relleno ".repeat(20)}y esta pa**la**bra al final`),
    );
    const [cut] = lineSaying(marked, "palabra")?.parts ?? [];
    expect(cut).toMatch(/pa\*\*la\*\*bra al final$/);
  });

  it("a long line is cut around the word, between words, with its marks", () => {
    const filler = "palabras de relleno ".repeat(40);
    const long = turn(`${filler}aquí el barranco 🙂 ${filler}`, []);
    const text = String(lineSaying(long, "barranco")?.parts[0]);
    expect(text).toMatch(/^…\S.*aquí el barranco 🙂 palabras.*\S…$/u);
    expect(text.length).toBeLessThan(170);
    expect(
      text
        .slice(1, -1)
        .split(" ")
        .every((w) => filler.includes(w) || "aquí el barranco 🙂".includes(w)),
    ).toBe(true);
    // The word comes soon, for a narrow list to show it, in a line that would fit whole too.
    expect(text.indexOf("barranco")).toBeLessThan(35);
    const short =
      "de paso pregunta en la farmacia si abren el lunes porque queda lejos el barranco";
    expect(lineSaying(turn(short, []), "barranco")?.parts).toEqual(["…queda lejos el barranco"]);
    // One word longer than the room, and an emoji where it is cut.
    const one = lineSaying(
      turn("🙂".repeat(300), [reply("text", { template: v("hola") })]),
      "hola",
    );
    expect(one?.parts).toEqual(["hola"]);
    const wide = String(lineSaying(turn(`barranco${"🙂".repeat(300)}`, []), "barranco")?.parts[0]);
    expect(() => encodeURIComponent(wide)).not.toThrow();
    expect(wide.startsWith("barranco")).toBe(true);
    // Far in a value of the answer (what a reader wrote).
    const far = turn("resume", [
      reply("text", { template: v("Dice: {a}"), a: v(`${filler}barranco`) }),
    ]);
    expect(lineSaying(far, "barranco")?.parts.at(-1)).toMatch(/^…\S.*barranco$/);
  });
});
