import { fold, type Profile } from "./chart.ts";
import { currencyCode, EURO } from "./currency.ts";
import type { Day } from "./dates.ts";
import { pySum } from "./pyround.ts";

/**
 * Money movements as chart records, and the single definition of "spending" (gasto), ported from the
 * first Boni's `stats/spending.py` and `stats/engine.py` (the archived repo boni-pruebas; same as gastos-app's
 * tools/finanzas.py and the vault's registros/finanzas/README.md). Change it in all of them together.
 *
 * - Only spending categories count: not `ingreso/`, `inversion`, `transferencia/` (by default; with the
 *   account's "Categorías" collection, each category's kind says it: `CategoryKind`).
 * - An expense counts as the owner's share: `my_share` if set, else the whole amount.
 * - A positive movement of a spending category that `settles` a debt is a friend paying back: 0.
 * - A positive movement that `settles` an expense (a shop refund) reduces spending.
 * - A debt the owner decided not to collect (`perdonada`, `invitacion`, direction `me-deben`) becomes his
 *   spending, on the date and with the fields of the original expense.
 * - The totals are in euros. A movement in another currency is not one of them (10,000 yen are not 10,000 €): it is
 *   left out, and the chart says how many are (task 257); only counting purchases counts it.
 */

export interface Movement {
  name: string;
  date: Day;
  amount: number;
  /** "EUR" when it says none. */
  currency?: string;
  category: string;
  my_share?: number | null;
  settles?: string;
  people?: string[];
  invited?: string[];
  related?: string[];
  /** The ids of the records those three name, by the field's name. */
  ids?: Record<string, string[]>;
  account?: string;
  merchant?: string;
  concept?: string;
  status?: string;
  source?: string;
}

export interface Debt {
  name: string;
  movement: string;
  amount: number;
  direction: string;
  status: string;
}

export interface MoneyRec {
  /** The movement it is of (a forgiven debt's, its expense). */
  name: string;
  date: Day;
  /** The owner's spending (negative = refund); 0 if not spending. */
  spending: number;
  /** Income (ingreso/...), positive. */
  income: number;
  /** An expense of the owner's (for count and average). */
  counted: boolean;
  /** The movement's signed amount, as in the bank. */
  amount: number;
  /** In a currency that is not the totals'. */
  foreign: boolean;
  category: string;
  account: string;
  merchant: string;
  concept: string;
  status: string;
  source: string;
  people: string[];
  invited: string[];
  related: string[];
  ids: Record<string, string[]>;
}

const NOT_SPENDING = ["ingreso/", "inversion", "transferencia/"];
const FORGIVEN = new Set(["perdonada", "invitacion"]);

/** What a category is: spending, income, or neither (money between own accounts, investments, loans). */
export type CategoryKind = "gasto" | "ingreso" | "otro";
/** `amount`: the movement's, asked only where the categories do not say what they are. */
export type KindOf = (category: string, amount?: number) => CategoryKind;
/** The kind by the category's name, as the first Boni defined it (and a category the list does not have). */
export const kindByName: KindOf = (category) =>
  (category || "").startsWith("ingreso/")
    ? "ingreso"
    : NOT_SPENDING.some((p) => (category || "").startsWith(p))
      ? "otro"
      : "gasto";
/**
 * The kinds the account's categories say, by name; one it does not list, by its name. Where they say none (`said`
 * false: a table of his own), what comes in is income and what goes out is spending.
 */
export const kindFrom =
  (kinds: ReadonlyMap<string, CategoryKind>, said = true): KindOf =>
  (category, amount = 0) => {
    const kind = kinds.get(category) ?? kindByName(category);
    return !said && kind === "gasto" && amount > 0 ? "ingreso" : kind;
  };

export const isSpending = (category: string, kindOf: KindOf = kindByName, amount = 0) =>
  kindOf(category, amount) === "gasto";
/** What pays something back goes with what it pays back, whatever its sign. */
const signOf = (m: Movement) => (m.settles ? 0 : m.amount);

export function movementSpending(
  m: Movement,
  debtNames: ReadonlySet<string>,
  kindOf: KindOf = kindByName,
): number {
  if (!isSpending(m.category, kindOf, signOf(m))) return 0;
  if (m.amount < 0) return m.my_share !== null && m.my_share !== undefined ? m.my_share : -m.amount;
  if (m.amount > 0 && m.settles && !debtNames.has(m.settles)) return -m.amount;
  return 0;
}

const rec = (m: Movement, spending: number, income: number, counted: boolean): MoneyRec => ({
  name: m.name,
  date: m.date,
  spending,
  income,
  counted,
  amount: m.amount,
  foreign: currencyCode(m.currency) !== EURO,
  category: m.category,
  account: m.account ?? "",
  merchant: m.merchant ?? "",
  concept: m.concept ?? "",
  status: m.status ?? "",
  source: m.source ?? "",
  people: m.people ?? [],
  invited: m.invited ?? [],
  related: m.related ?? [],
  ids: m.ids ?? {},
});

/** One record per movement, plus one per forgiven debt (on its expense's date and fields). */
export function moneyRecords(
  movements: Movement[],
  debts: Debt[],
  kindOf: KindOf = kindByName,
): MoneyRec[] {
  const debtNames = new Set(debts.map((d) => d.name));
  const out = movements.map((m) => {
    const sp = movementSpending(m, debtNames, kindOf);
    const inc = kindOf(m.category, signOf(m)) === "ingreso" && m.amount > 0 ? m.amount : 0;
    return rec(m, sp, inc, m.amount < 0 && isSpending(m.category, kindOf) && sp > 0);
  });
  const byName = new Map(movements.map((m) => [m.name, m]));
  for (const d of debts)
    if (FORGIVEN.has(d.status) && d.direction === "me-deben") {
      const m = byName.get(d.movement);
      if (m && isSpending(m.category, kindOf)) out.push(rec(m, d.amount, 0, false));
    }
  return out;
}

/** Months ("YYYY-MM") with any movement: a time bucket without one is a gap, not zero spending. */
export const monthsWithData = (movements: Movement[]) =>
  new Set(movements.map((m) => m.date.slice(0, 7)));

// ---------------------------------------------------------------- the money profile

const MULTI = new Set(["people", "invited", "related"]);
const group = (r: MoneyRec) => (r.category || "otros").split("/", 1)[0] || "otros";
const nice = (s: string) => {
  const t = s.replaceAll("-", " ").trim();
  return (t[0]?.toUpperCase() ?? "") + t.slice(1);
};
/**
 * A person as the chart names her: by her name (Boni gives a record's title); a key that is still a note's file
 * name ("ana-ejemplo", the first Boni's) reads as its words (Python's title_from_slug).
 */
const personLabel = (k: string) =>
  /^[a-z0-9]+(-[a-z0-9]+)*$/.test(k)
    ? k
        .split("-")
        .map((w) => (w[0]?.toUpperCase() ?? "") + w.slice(1))
        .join(" ")
    : k;
/** An account as it is said: as it was written, and one all in small letters as a name, or as initials («ing»: «ING»). */
export const accountName = (k: string) =>
  k !== k.toLowerCase() ? k : /^[a-z]{2,4}$/.test(k) ? k.toUpperCase() : nice(k);
const EMPTY_LABEL: Record<string, string> = {
  group: "(sin grupo)",
  category: "(sin categoria)",
  account: "(sin cuenta)",
  merchant: "(sin comercio)",
  concept: "(sin concepto)",
  people: "(nadie)",
  invited: "(nadie)",
  related: "(sin proyecto ni evento)",
  status: "(sin estado)",
  source: "(sin origen)",
};

const takesPart = (r: MoneyRec, measure: string) =>
  measure === "income" ? r.income > 0 : r.spending !== 0 || r.counted;

export const moneyProfile: Profile<MoneyRec> = {
  day: (r) => r.date,
  values(r, field) {
    if (MULTI.has(field)) {
      const vals = r[field as "people"];
      return vals.length ? [...vals] : [""];
    }
    if (field === "group") return [group(r)];
    if (field === "date") return [r.date];
    if (field === "amount") return [String(Math.abs(r.amount))];
    const v = (r as unknown as Record<string, unknown>)[field];
    return [typeof v === "string" ? v : ""];
  },
  ids: (r, field) => (MULTI.has(field) ? (r.ids[field] ?? []) : []),
  folded: new Set(["category", "group", "account", "status", "source"]),
  pathLike: new Set(["category", "group"]),
  number: (r, field) => (field === "amount" ? Math.abs(r.amount) : null),
  isNumber: (field) => field === "amount",
  labeler(field, rawKeys) {
    const keys = rawKeys.filter((k) => k !== "_rest" && k !== "_other");
    if (field === "category") {
      const groups = new Set(keys.filter((k) => k).map((k) => k.split("/", 1)[0]));
      const oneGroup = groups.size <= 1;
      return (k) => {
        if (!k) return EMPTY_LABEL.category as string;
        const i = k.indexOf("/");
        const g = i < 0 ? k : k.slice(0, i);
        const sub = i < 0 ? "" : k.slice(i + 1);
        if (!sub) return nice(g);
        return oneGroup ? nice(sub) : `${nice(sub)} (${g})`;
      };
    }
    return (k) => {
      if (!k) return EMPTY_LABEL[field] ?? "(vacio)";
      if (field === "group") return nice(k);
      if (field === "account") return accountName(k);
      if (field === "people" || field === "invited") return personLabel(k);
      if (field === "status" || field === "source") return nice(k);
      return k;
    };
  },
  measure(measure, recs) {
    if (measure === "income") return pySum(recs.map((r) => r.income));
    if (measure === "count") return recs.filter((r) => r.counted).length;
    if (measure === "average") {
      const n = recs.filter((r) => r.counted).length;
      return n ? pySum(recs.map((r) => r.spending)) / n : 0;
    }
    return pySum(recs.map((r) => r.spending));
  },
  relevant: (r, measure) => takesPart(r, measure) && (!r.foreign || measure === "count"),
  leftOut: (r, measure) => takesPart(r, measure) && r.foreign && measure !== "count",
  unit: (measure) => (measure === "count" ? "" : "EUR"),
  allStart: "2024-01-01",
  isAverage: (measure) => measure === "average",
};

export { fold };
