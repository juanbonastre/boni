import type { By, UserStore } from "@boni/store";
import { kindFrom } from "@boni/views";
import { enterLines, planLines, storedLines } from "./bankLines.ts";
import { bankFeed } from "./bankState.ts";
import { storeBook } from "./book.ts";
import { categoryRows, ruleRows } from "./collections.ts";
import {
  type CloseResult,
  closeMonth,
  fmt,
  type ImportResult,
  importStatements,
} from "./reconcile.ts";

/**
 * The reconciliation for an account (Boni's MCP: `finanzas_import`, `finanzas_close`): its statements read as
 * files of "Archivos" (never written; the bank's bytes as they came), its rules and categories from the collections
 * Reglas and Categorías (`collections.ts`), its movements and debts in Boni (the collection Movimiento).
 */
/** The folder the bank statements are kept in, among the account's files (MCP `upload_file`). */
export const STATEMENTS = "registros/finanzas/extractos";
export interface MoneyFiles {
  files(dir: string, exts: string[]): string[];
  readBytes(rel: string): Uint8Array;
}

function ensureMovements(store: UserStore) {
  if (!store.schema().types.t_movimiento)
    throw new Error("esta cuenta no tiene movimientos en Boni (la coleccion Movimiento)");
}
const rulesOf = (store: UserStore) => ruleRows(store) ?? [];
const categoriesOf = (store: UserStore): string[] => (categoryRows(store) ?? []).map((c) => c.name);

export function reconcileImport(
  store: UserStore,
  files: MoneyFiles,
  o: { apply: boolean; today: string; run?: string; by?: By },
): ImportResult {
  ensureMovements(store);
  // What it would do with the statements depends on what comes in from «Banco»: a dry run does it, and takes it back.
  if (o.apply || !bankFeed(store)) return importAll(store, files, o);
  let dry: ImportResult | null = null;
  const back = new Error("dry run");
  try {
    store.batch(() => {
      dry = importAll(store, files, { today: o.today, apply: false });
      throw back;
    });
  } catch (e) {
    if (e !== back) throw e;
  }
  return dry as unknown as ImportResult;
}

function importAll(
  store: UserStore,
  files: MoneyFiles,
  o: { apply: boolean; today: string; run?: string; by?: By },
): ImportResult {
  // First what Boni read of the bank by itself: a statement brings none of that again.
  const read = enterRead(store, o);
  const names = files
    .files(STATEMENTS, [".csv", ".xlsx", ".xls"])
    .filter((n) => !n.includes(".sync-conflict-"));
  const statements = names.map((name) => ({
    name,
    bytes: files.readBytes(`${STATEMENTS}/${name}`),
  }));
  const feed = bankFeed(store);
  const r = importStatements(storeBook(store, o), statements, {
    rules: rulesOf(store),
    apply: o.apply,
    today: o.today,
    ...(feed ? { readBy: feed.readBy } : {}),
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

export function reconcileClose(
  store: UserStore,
  o: { month: string | null; apply: boolean; run?: string; by?: By },
): CloseResult {
  ensureMovements(store);
  const kinds = categoryRows(store);
  const r = closeMonth(storeBook(store, o), o.month, {
    cats: categoriesOf(store),
    rules: rulesOf(store),
    apply: o.apply,
    // An account Boni reads has a line for each movement, as one with statements.
    banked:
      bankFeed(store)?.accounts.flatMap((a): [string, string][] =>
        a.on ? [[a.label, a.from]] : [],
      ) ?? [],
    ...(kinds ? { kindOf: kindFrom(new Map(kinds.map((c) => [c.name, c.kind]))) } : {}),
  });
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
