import { expect, it } from "vitest";
import { blocksFor } from "./blockSearch.ts";

const item = (group: string, label: string) => ({ group, label });
const TABLE = "Colección";
const ITEMS = [
  item("Para escribir", "Título 1"),
  item("Para escribir", "Lista"),
  item("Para escribir", "Lista numerada"),
  item("Para escribir", "Archivo"),
  item("Cifras y gráficas", "Cifra"),
  item("Cifras y gráficas", "Lista de barras"),
  item("Cifras y gráficas", "Gráfica"),
  { ...item("Bases de datos", "Tabla nueva"), also: TABLE },
  { ...item("Bases de datos", "Archivos"), also: TABLE },
  item("Gráficas", "Gráfica para Inicio y widgets…"),
];
const labels = (q: string) => blocksFor(ITEMS, q).map((i) => i.label);

it("problem 95 · the block named by what is typed goes first, before the rest of its group", () => {
  for (const q of ["Gráfica", "grafica", "gráf"])
    expect(labels(q), q).toEqual([
      "Gráfica",
      "Cifra",
      "Lista de barras",
      "Gráfica para Inicio y widgets…",
    ]);
  expect(labels("archivo")).toEqual(["Archivo", "Archivos"]);
  expect(labels("lista")).toEqual(["Lista", "Lista numerada", "Lista de barras"]);
  expect(labels("numerada")).toEqual(["Lista numerada"]);
  // By the group alone, as before.
  expect(labels("cifras")).toEqual(["Cifra", "Lista de barras", "Gráfica"]);
  expect(labels("nada así")).toEqual([]);
  expect(labels("")).toEqual(ITEMS.map((i) => i.label));
});

it("D-145 · a table is found by «colección» too, whole or begun, and keeps its name", () => {
  for (const q of ["colección", "coleccion", "colecciones", "Col", "tabla", "bases"])
    expect(labels(q), q).toContain("Tabla nueva");
  expect(labels("colección")).toEqual(["Tabla nueva", "Archivos"]);
});
