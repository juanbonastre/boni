/**
 * What each sample table brings (D-181), in each language: only words and shapes, so that the browser specs' stand-in
 * server gives the same. `samples.ts` makes them.
 */
import type { NewColumn, Role } from "@boni/entities";
import type { AppLanguage } from "@boni/store";
import type { SavedView } from "@boni/views";

interface Sample {
  name: string;
  /** Its title's column. */
  title: string;
  columns: (NewColumn & { role?: Role })[];
  /** What its form is called where it is opened, when it is not the collection's name. */
  form?: string;
  /** Its tabs, the first is the one it opens with; `at` gives the id of the column at that place. */
  views: (at: (column: number) => string) => SavedView[];
}

export const SAMPLES: Readonly<Record<string, Record<AppLanguage, Sample>>> = {
  tasks: {
    es: {
      name: "Tareas",
      title: "Tarea",
      columns: [
        { name: "Hecha", type: "checkbox", role: "done" },
        { name: "Para el", type: "date", role: "date" },
        { name: "Prioridad", type: "select", options: ["Alta", "Media", "Baja"] },
      ],
      views: () => [
        { id: "v_lista", name: "Lista", layout: "list", box: true },
        { id: "v_tabla", name: "Tabla", layout: "table" },
      ],
    },
    en: {
      name: "Tasks",
      title: "Task",
      columns: [
        { name: "Done", type: "checkbox", role: "done" },
        { name: "Due", type: "date", role: "date" },
        { name: "Priority", type: "select", options: ["High", "Medium", "Low"] },
      ],
      views: () => [
        { id: "v_lista", name: "List", layout: "list", box: true },
        { id: "v_tabla", name: "Table", layout: "table" },
      ],
    },
  },
  expenses: {
    es: {
      name: "Gastos",
      title: "Concepto",
      columns: [
        { name: "Importe", type: "money", role: "amount" },
        { name: "Fecha", type: "date", role: "date" },
        {
          name: "Categoría",
          type: "select",
          options: ["Comida", "Casa", "Transporte", "Ocio", "Salud", "Otros"],
          role: "category",
        },
      ],
      views: (at) => [
        { id: "v_tabla", name: "Tabla", layout: "table", sort: { field: at(1), desc: true } },
      ],
    },
    en: {
      name: "Expenses",
      title: "What for",
      // The money's form has a name of its own, only in Spanish.
      form: "Add an expense",
      columns: [
        { name: "Amount", type: "money", role: "amount" },
        { name: "Date", type: "date", role: "date" },
        {
          name: "Category",
          type: "select",
          options: ["Food", "Home", "Transport", "Leisure", "Health", "Other"],
          role: "category",
        },
      ],
      views: (at) => [
        { id: "v_tabla", name: "Table", layout: "table", sort: { field: at(1), desc: true } },
      ],
    },
  },
  books: {
    es: {
      name: "Libros",
      title: "Título",
      columns: [
        { name: "Autor", type: "text" },
        { name: "Estado", type: "select", options: ["Por leer", "Leyendo", "Leído"] },
        { name: "Terminado el", type: "date" },
      ],
      views: (at) => [
        { id: "v_tabla", name: "Tabla", layout: "table" },
        { id: "v_tablero", name: "Tablero", layout: "board", group: at(1) },
      ],
    },
    en: {
      name: "Books",
      title: "Title",
      columns: [
        { name: "Author", type: "text" },
        { name: "Status", type: "select", options: ["To read", "Reading", "Read"] },
        { name: "Finished on", type: "date" },
      ],
      views: (at) => [
        { id: "v_tabla", name: "Table", layout: "table" },
        { id: "v_tablero", name: "Board", layout: "board", group: at(1) },
      ],
    },
  },
};

/** One as the app offers it: its name and the columns it would have. */
export const offered = (id: string, lang: AppLanguage) => {
  const s = SAMPLES[id]?.[lang];
  return s && { id, name: s.name, columns: [s.title, ...s.columns.map((c) => c.name)] };
};
/** All of them. */
export const offers = (lang: AppLanguage) =>
  Object.keys(SAMPLES).flatMap((id) => offered(id, lang) ?? []);
