/** Invented money for the tests of the banks: categories, a rule, and movements by hand or from a statement. */
import type { BankEntry } from "@boni/banks";
import { openUserStore, type UserStore } from "@boni/store";
import { DEBT_COLUMNS, MOVEMENT_COLUMNS, seed, type TypeSpec } from "../seed.test-util.ts";
import { storeNotes } from "./book.ts";

const DIR = "registros/finanzas";
export const TYPES: TypeSpec[] = [
  { key: "persona", name: "Persona", folder: "registros/personas/", thirdParty: true },
  {
    key: "categoria",
    name: "Categorías",
    folder: `${DIR}/categorias/`,
    fields: { tipo: { type: "select", options: ["gasto", "ingreso", "otro"] } },
  },
  {
    key: "regla",
    name: "Reglas",
    folder: `${DIR}/reglas/`,
    fields: { categoria: { type: "relation", to: "categoria" } },
  },
  {
    key: "movimiento",
    name: "Movimiento",
    folder: `${DIR}/movimientos/`,
    sensitivity: "sensitive",
    fields: {
      ...MOVEMENT_COLUMNS,
      date: "date",
      amount: "number",
      category: { type: "relation", to: "categoria" },
      account: { type: "select", options: ["revolut", "ing", "efectivo"] },
      status: { type: "select", options: ["pendiente", "conciliado"] },
    },
  },
  {
    key: "deuda",
    name: "Deuda",
    folder: `${DIR}/deudas/`,
    sensitivity: "sensitive",
    thirdParty: true,
    fields: {
      ...DEBT_COLUMNS,
      date: "date",
      movement: { type: "relation", to: "movimiento" },
    },
  },
  { key: "archivo", name: "Archivos", folder: `${DIR}/`, files: true },
];
const RULES: Record<string, string> = {
  [`${DIR}/categorias/suscripciones.md`]:
    "---\nnombre: suscripciones\ntipo: gasto\n---\n\n# suscripciones\n",
  [`${DIR}/categorias/otros-desconocido.md`]:
    "---\nnombre: otros/desconocido\ntipo: gasto\n---\n\n# otros/desconocido\n",
  [`${DIR}/reglas/musica.md`]:
    '---\ntexto: musica ejemplo\ncomercio: Música Ejemplo\ncategoria: "[[suscripciones]]"\n---\n\n# musica\n',
};

export interface Noted {
  title: string;
  date: string;
  amount: number;
  account?: string;
  status?: string;
  bank_ref?: string;
}
/** A store with those movements; `rev-` references are a statement's. */
export function moneyStore(
  notes: Noted[] = [],
  more: Record<string, string> = {},
  store: UserStore = openUserStore(":memory:"),
): UserStore {
  const files = { ...RULES, ...more };
  // One always, for its columns to be there.
  const all = [{ title: "Pan", date: "2026-01-02", amount: -1.1, account: "efectivo" }, ...notes];
  all.forEach((n: Noted, i) => {
    files[`${DIR}/movimientos/${n.date}-${i}.md`] =
      `---\ndate: ${n.date}\namount: ${n.amount}\ncurrency: EUR\naccount: ${n.account ?? ""}\nmerchant:\nstatus: ${n.status ?? "pendiente"}\nsource: manual\nbank_ref: ${n.bank_ref ?? ""}\nbank_text:\n---\n\n# ${n.title}\n`;
  });
  seed(store, TYPES, files);
  return store;
}

export const entry = (ref: string, date: string, cents: number, text = "Tienda Ejemplo") =>
  ({
    ref: `eb-${ref}`,
    date,
    booked: date,
    cents,
    currency: "EUR",
    text,
    party: "",
  }) satisfies BankEntry;

/** The movements by their title, with what a test looks at. */
export const movementsIn = (store: UserStore) =>
  storeNotes(store)("t_movimiento")
    .filter((n) => n.title !== "Pan")
    .map((n) => ({
      title: n.title,
      date: n.fm.date,
      amount: n.fm.amount,
      ref: n.fm.bank_ref ?? null,
      category: n.fm.category ?? null,
    }));
