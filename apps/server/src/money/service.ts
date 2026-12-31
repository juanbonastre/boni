import type { By, UserStore } from "@boni/store";
import { type KindOf, kindFrom } from "@boni/views";
import { enterLines, type LinesPlan, planLines, storedLines } from "./bankLines.ts";
import { bankFeed } from "./bankState.ts";
import { storeBook } from "./book.ts";
import { asksCategory, categoryRows, kindsSaid, ruleRows } from "./collections.ts";
import { moneyIn, refsElsewhere } from "./places.ts";
import {
  type ClosePlan,
  type CloseResult,
  closeMonth,
  fmt,
  type ImportPlan,
  type ImportResult,
  importStatements,
  planClose,
  planImport,
} from "./reconcile.ts";

/**
 * The reconciliation for an account (Boni's MCP: `finanzas_import`, `finanzas_close`): its statements read as
 * files of "Archivos" (never written; the bank's bytes as they came), its rules and categories from the collections
 * Reglas and Categorías (`collections.ts`), its movements and debts in Boni (the collection Movimiento).
 */
/** The folder the bank statements are kept in, among the account's files (MCP `upload_file`). */
export const STATEMENTS = "registros/finanzas/extractos";
/** What a statement comes in. */
export const SHEETS = [".csv", ".xlsx", ".xls"] as const;
export interface MoneyFiles {
  files(dir: string, exts: string[]): string[];
  readBytes(rel: string): Uint8Array;
}

function ensureMovements(store: UserStore) {
  if (!moneyIn(store).movements)
    throw new Error("esta cuenta no tiene movimientos en Boni (ninguna coleccion con «Dinero»)");
}
export const rulesOf = (store: UserStore) => ruleRows(store) ?? [];
const categoriesOf = (store: UserStore): string[] => (categoryRows(store) ?? []).map((c) => c.name);

export function reconcileImport(
  store: UserStore,
  files: MoneyFiles,
  o: { apply: boolean; today: string; run?: string; by?: By },
): ImportResult {
  ensureMovements(store);
  // What it would do with the statements depends on what comes in from «Banco»: a dry run does it, and takes it back.
  if (o.apply || !bankFeed(store)) return importAll(store, files, o);
  return store.rehearse(() => importAll(store, files, { today: o.today, apply: false }));
}

function importAll(
  store: UserStore,
  files: MoneyFiles,
  o: { apply: boolean; today: string; run?: string; by?: By },
): ImportResult {
  // First what Boni read of the bank by itself: a statement brings none of that again.
  const read = enterRead(store, o);
  const r = importStatements(storeBook(store, o), statementsIn(files), {
    ...importOptions(store, o.today),
    apply: o.apply,
  });
  return read
    ? {
        created: [...read.created, ...r.created],
        joined: [...read.joined, ...r.joined],
        unclear: [...read.unclear, ...r.unclear],
        report: [...read.report, ...r.report],
      }
    : r;
}

const statementsIn = (files: MoneyFiles) =>
  files
    .files(STATEMENTS, [...SHEETS])
    .filter((n) => !n.includes(".sync-conflict-"))
    .map((name) => ({ name, bytes: files.readBytes(`${STATEMENTS}/${name}`) }));
const importOptions = (store: UserStore, today: string) => {
  const feed = bankFeed(store);
  return {
    rules: rulesOf(store),
    today,
    elsewhere: refsElsewhere(store),
    ...(feed ? { readBy: feed.readBy } : {}),
  };
};

/** What there is to bring in, nothing written: what Boni read of the bank by itself (null: it reads none), and then the statements. */
export interface ToBring {
  banco: LinesPlan | null;
  statements: ImportPlan;
}
export function planBring(store: UserStore, files: MoneyFiles, today: string): ToBring {
  ensureMovements(store);
  const read = statementsIn(files);
  const statements = () => planImport(storeBook(store), read, importOptions(store, today));
  const feed = bankFeed(store);
  if (!feed) return { banco: null, statements: statements() };
  const banco = planLines(store, storedLines(store, feed.type), feed.accounts);
  if (!read.length || !(banco.link.length + banco.join.length + banco.create.length))
    return { banco, statements: statements() };
  // What the statements bring depends on what comes in from «Banco»: it is entered, and taken back.
  return store.rehearse(() => {
    enterLines(store, feed.type, feed.accounts, { ...importOptions(store, today), run: "dry" });
    return { banco, statements: statements() };
  });
}

/** The lines of «Banco» that wait, entered and told in the same report; null when Boni reads no bank. */
function enterRead(
  store: UserStore,
  o: { today: string; run?: string; by?: By },
): ImportResult | null {
  const feed = bankFeed(store);
  if (!feed) return null;
  const p = planLines(store, storedLines(store, feed.type), feed.accounts);
  const book = storeBook(store, o);
  const named = (id: string) => book.title(id) || id;
  const said = (l: (typeof p.create)[number]["line"]) =>
    `${l.date} ${fmt(l.amount)} ${l.currency} ${l.party || l.text}`;
  const report = [
    `Banco (lo que Boni lee solo): unidas a notas de la app: ${p.join.length}; nuevas: ${p.create.length}; dudosas: ${p.doubtful.length}; apuntadas a mano despues: ${p.repeated.length}`,
    ...p.join.map((x) => `  UNIDA   ${said(x.line)}  ->  ${named(x.note.id)}`),
    ...p.create.map((x) => `  NUEVA   ${said(x.line)}`),
    ...p.doubtful.map(
      (x) => `  DUDOSA  ${said(x.line)}  posibles notas: ${x.candidates.map(named).join(", ")}`,
    ),
    ...p.repeated.map((x) => `  REPETIDA  ${said(x.line)}  tambien a mano: ${named(x.note)}`),
    ...(p.doubtful.length || p.repeated.length
      ? ["  (las dudosas y las repetidas las decide el en Ajustes > Bancos)"]
      : []),
  ];
  enterLines(store, feed.type, feed.accounts, {
    rules: rulesOf(store),
    today: o.today,
    run: o.run ?? "conciliacion",
    ...(o.by ? { by: o.by } : {}),
  });
  return {
    created: p.create.map((x) => x.line.party || x.line.text),
    joined: p.join.map((x) => named(x.note.id)),
    unclear: p.doubtful.map((x) => x.line.ref),
    report,
  };
}

/** What closing goes by in this account: its categories and rules, and from which day each account has its lines. */
function closeOptions(store: UserStore) {
  return {
    cats: categoriesOf(store),
    rules: rulesOf(store),
    // An account Boni reads has a line for each movement, as one with statements.
    banked:
      bankFeed(store)?.accounts.flatMap((a): [string, string][] =>
        a.on ? [[a.label, a.from]] : [],
      ) ?? [],
    kindOf: kindsOf(store),
    // What his table has no place for is not missing from a movement of it.
    category: asksCategory(store),
    debts: moneyIn(store).debts !== null,
  };
}
/** What each category of the account is: spending, income, or neither. */
export const kindsOf = (store: UserStore): KindOf =>
  kindFrom(new Map((categoryRows(store) ?? []).map((c) => [c.name, c.kind])), kindsSaid(store));

/** A month's pending movements: which are ready and what each of the others needs, nothing written. */
export function planCloseOf(store: UserStore, month: string): ClosePlan {
  ensureMovements(store);
  return planClose(storeBook(store), month, closeOptions(store));
}

export function reconcileClose(
  store: UserStore,
  o: { month: string | null; apply: boolean; run?: string; by?: By },
): CloseResult {
  ensureMovements(store);
  const r = closeMonth(storeBook(store, o), o.month, { ...closeOptions(store), apply: o.apply });
  const feed = bankFeed(store);
  if (feed) {
    const p = planLines(store, storedLines(store, feed.type), feed.accounts);
    const waits = [...p.join, ...p.create, ...p.doubtful].filter(
      (x) => !o.month || x.line.date.startsWith(o.month),
    ).length;
    if (waits)
      r.report.push(
        `AVISO: ${waits} lineas del banco${o.month ? ` de ${o.month}` : ""} sin apuntar todavia (Ajustes > Bancos, o finanzas_import)`,
      );
  }
  if (o.apply)
    r.report.push(
      "(export/ ya no se regenera: los movimientos estan en Boni, que los exporta desde Ajustes > Tus datos)",
    );
  return r;
}
