import { SYS } from "@boni/views";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import type { DataRow, DataType, PageInfo } from "./agent.ts";
import { blockTitle, hasUnknownOption, ownName, pageIn, rowsIn, typesIn } from "./ownNames.ts";

/** Boni's own names in the app's language, and the user's as he wrote them (problems 138 and 299). */
const en = translator("en");
const es = translator("es");
const type = (d: Partial<DataType>) => ({ fields: [], ...d }) as unknown as DataType;
const activity = type({
  id: SYS.activity.id,
  name: "Actividad de Boni",
  system: true,
  fields: [
    {
      id: SYS.activity.who,
      name: "Quién",
      type: "select",
      options: [{ id: "o_q_1", name: "Tú · portatil" }],
    },
  ] as never,
});

describe("problem 138 · Boni's own names", () => {
  it("are said in the app's language, there and back", () => {
    const [there] = typesIn(en, [activity]);
    expect(there?.name).toBe("Boni's activity");
    expect(there?.fields[0]).toMatchObject({ name: "Who", options: [{ name: "You · portatil" }] });
    expect(typesIn(es, [there as DataType])).toEqual([activity]);
  });
  it("the user's are never touched, though they are called the same", () => {
    const mine = type({ id: "t_01mine", name: "Actividad" });
    expect(typesIn(en, [mine])[0]).toBe(mine);
    const page = (p: Partial<PageInfo>) => pageIn(en, p as PageInfo).title;
    expect(page({ title: "Actividad" })).toBe("Actividad");
    expect(page({ title: "Actividad", template: "actividad" })).toBe("Activity");
    expect(page({ title: "Lo de Boni", template: "actividad" })).toBe("Lo de Boni");
    expect(blockTitle(en, "Llamadas", "t_01mine")).toBe("Llamadas");
    expect(blockTitle(en, "Llamadas", SYS.calls.id)).toBe("Calls");
  });
  it("a sentence with something in it is said whole", () => {
    expect(ownName(en, "Cada día a las 08:00", "start")).toBe("Every day at 08:00");
    // A page's button that starts an automation (AU-133).
    expect(ownName(en, "Botón «Calcular» de «Mis gastos»", "start")).toBe(
      "Button «Calcular» of «Mis gastos»",
    );
    expect(ownName(en, "Botón «Calcular» de «Mis gastos» y 2 más", "start")).toBe(
      "Button «Calcular» of «Mis gastos» and 2 more",
    );
    // A control he changes, and a page that opens (AU-116).
    expect(ownName(en, "Control «Mes» de «Mis gastos»", "start")).toBe(
      "Control «Mes» of «Mis gastos»",
    );
    expect(ownName(en, "Control «Mes» de «Mis gastos» y 2 más", "start")).toBe(
      "Control «Mes» of «Mis gastos» and 2 more",
    );
    expect(ownName(en, "Al abrir «Mis gastos»", "start")).toBe("On opening «Mis gastos»");
    expect(ownName(en, "Al abrir «Mis gastos» y 2 más", "start")).toBe(
      "On opening «Mis gastos» and 2 more",
    );
    // The ones that call it (AU-112).
    expect(ownName(en, "La llama «Cerrar el mes»", "start")).toBe("Called by «Cerrar el mes»");
    expect(ownName(en, "La llama «Cerrar el mes» y 2 más", "start")).toBe(
      "Called by «Cerrar el mes» and 2 more",
    );
    // A change of his data (AU-113, AU-117).
    expect(ownName(en, "Cuando cambia una colección", "start")).toBe("When a collection changes");
    expect(ownName(en, "Al subir un archivo", "start")).toBe("When a file is uploaded");
    const row = {
      id: "a",
      values: {
        f_titulo: "Tú · portatil · cambió Libros",
        [SYS.activity.what]: SYS.activity.wrote,
      },
    } as unknown as DataRow;
    expect(rowsIn(en, SYS.activity.id, [row])[0]?.values.f_titulo).toBe(
      "You · portatil · changed Libros",
    );
    const said = (type: string, f_titulo: string) =>
      rowsIn(en, type, [{ id: "b", values: { f_titulo } } as unknown as DataRow])[0]?.values
        .f_titulo;
    expect(said(SYS.activity.id, "Tú · borró Libros")).toBe("You · deleted Libros");
    // An automation's name is the owner's, whatever is in it.
    expect(said(SYS.activity.id, "Automatización · Cierre · openai/uno · cambió Libros")).toBe(
      "Automation · Cierre · openai/uno · changed Libros",
    );
    expect(said(SYS.runs.id, "Propuesta aceptada: Un libro")).toBe("Proposal accepted: Un libro");
    expect(said(SYS.runs.id, "Propuesta: Un libro")).toBe("Proposal: Un libro");
    expect(said(SYS.runs.id, "Prueba: Ordenar")).toBe("Test: Ordenar");
  });
});

it("problem 299 · a row of Boni's with an option not read yet asks for the collection again", () => {
  const by = (o: string) => [{ values: { [SYS.activity.who]: o } }] as unknown as DataRow[];
  expect(hasUnknownOption(activity, by("o_q_1"))).toBe(false);
  expect(hasUnknownOption(activity, by("o_q_2"))).toBe(true);
  expect(hasUnknownOption(type({ ...activity, id: "t_01mine" }), by("o_q_2"))).toBe(false);
});
