/** What Boni says aloud and what is heard of him (docs/conversacion.md §3.7). */
import { expect, it } from "vitest";
import {
  aloud,
  inWords,
  isEcho,
  isHush,
  optionSaid,
  sentencesOf,
  turnRest,
  yesOrNo,
} from "./aloud.ts";

it("says the numbers, hours and dates of the screen as a person does", () => {
  for (const [written, said] of [
    [
      "Has gastado 1.234,56 € este mes.",
      "Has gastado mil doscientos treinta y cuatro euros con cincuenta y seis este mes.",
    ],
    ["Quedan 1 € y 21 €", "Quedan un euro y veintiún euros"],
    ["Un café, 0,80 €", "Un café, ochenta céntimos"],
    ["Ha subido un 12,5 %.", "Ha subido un doce coma cinco por ciento."],
    ["Pesa 2,05 kg", "Pesa dos coma cero cinco kilos"],
    ["2.450 pasos y 7 minutos", "dos mil cuatrocientos cincuenta pasos y 7 minutos"],
    ["A las 18:30 y a la 1:00", "A las dieciocho y treinta y a la una"],
    ["El 03/02 o el 2027-01-14", "El 3 de febrero o el 14 de enero de 2027"],
    ["En 2027, 3 tareas", "En 2027, 3 tareas"],
    ["«Mis datos» · https://example.com/a?b", "Mis datos, un enlace"],
    ["Dura 1 h y 21 h", "Dura una hora y veintiuna horas"],
  ] as const)
    expect(aloud(written, "es")).toBe(said);
  expect(aloud("You spent $1,234.50 at 9:05", "en")).toBe(
    "You spent one thousand two hundred thirty-four dollars and fifty at nine oh five",
  );
  expect(inWords(1_021_100, "es")).toBe("un millón veintiún mil cien");
});

it("says an answer a sentence at a time, and of a long one only its beginning", () => {
  expect(sentencesOf(["Hecho. Mañana tienes: pan", "—"], "es", "Sigue.")).toEqual([
    "Hecho.",
    "Mañana tienes.",
    "pan.",
  ]);
  const long = sentencesOf([Array(90).fill("Esto es una frase.").join(" ")], "es", "Sigue.");
  expect(long.at(-1)).toBe("Sigue.");
  expect(long.length).toBeLessThan(45);
  const breath = sentencesOf([`${Array(60).fill("palabra").join(" ")}, y ya`], "es", "Sigue.");
  expect(Math.max(...breath.map((s) => s.length))).toBeLessThanOrEqual(221);
});

it("waits longer for who has not finished the phrase", () => {
  expect(turnRest("Apunta que mañana")).toBe(1300);
  expect(turnRest("Compra pan y")).toBe(3000);
  expect(turnRest("Sí.")).toBe(1300);
  expect(turnRest("No,")).toBe(3000);
  expect(turnRest("Apunta que...")).toBe(3000);
});

it("knows its own voice come back from his", () => {
  const saying = "Mañana tienes tres tareas. Llamar al taller y comprar pintura.";
  expect(isEcho("tienes tres tareas llamar al", saying)).toBe(true);
  expect(isEcho("Espera, borra la del taller", saying)).toBe(false);
  expect(isEcho("Mañana", saying)).toBe(true);
  expect(isEcho("Gracias", saying)).toBe(false);
  expect(isHush("¡Cállate!")).toBe(true);
  expect(isHush("Para mañana")).toBe(false);
});

it("takes an option by its name or its place, and a plain yes or no", () => {
  const options = ["Casa", "Casa rural", "Trabajo"];
  expect(optionSaid("Casa.", options)).toBe(0);
  expect(optionSaid("Ponlo en trabajo", options)).toBe(2);
  expect(optionSaid("en la casa rural", options)).toBe(-1);
  expect(optionSaid("La segunda", options)).toBe(1);
  expect(optionSaid("la cuarta", options)).toBe(-1);
  expect(yesOrNo("Sí.")).toBe(true);
  expect(yesOrNo("No, gracias")).toBe(false);
  expect(yesOrNo("Sí, pero mañana")).toBeNull();
});
