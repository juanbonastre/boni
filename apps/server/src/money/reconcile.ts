import { type CategoryKind, currencyCode } from "@boni/views";
import { readRows } from "./sheets.ts";
import { asciiLow, type BankLine, parseStatement } from "./statements.ts";

/**
 * The monthly reconciliation (procedimiento-conciliacion.md in the owner's Boni),
 * ported from `finanzas.py` of the gastos-app repo (2026-10-23) so it runs on Boni's own movements once they live
 * in Boni: `importStatements` turns new bank lines into movements and joins them with what the owner noted in the app;
 * `closeMonth` checks a month's pending movements and marks the complete ones `conciliado`. Both are a dry run
 * unless `apply`; their report is the script's, line by line (Spanish without accents), for the owner or an AI. The
 * movements and debts come through a `Book` (the store, `book.ts`; plain records in the tests): the logic is the
 * script's and never touches the store itself. A record is known by its id; a relation (a debt's movement and
 * person, a movement's people and what it settles) holds ids; the report names records by their titles.
 */

/** A movement or a debt: its id, its title and its properties by name (a relation as the ids it points to). */
export interface MoneyNote {
  id: string;
  title: string;
  fm: Record<string, unknown>;
}
export type PropValue = string | number | boolean | string[] | null;
/** A movement to make: its title, its properties by name and its text. */
export interface NewMovement {
  title: string;
  values: Record<string, PropValue>;
  body: string;
}
export interface Book {
  movements(): MoneyNote[];
  debts(): MoneyNote[];
  /** A record's title ("" when there is none). */
  title(id: string): string;
  /** A new movement from that statement; returns its id. */
  create(m: NewMovement, statement: string): string;
  /** Some properties of a movement, by name. */
  update(id: string, props: Record<string, PropValue>, statement?: string): void;
}
/** A statement file: its name and bytes. */
export interface StatementFile {
  name: string;
  bytes: Uint8Array;
}

export const UNKNOWN = "otros/desconocido";
const NOT_EXPENSE = ["ingreso/", "inversion", "transferencia/"];
const MATCH_DAYS = 3;

const fmt = (x: number) => x.toFixed(2);
/** The report, a line at a time. */
function logger() {
  const lines: string[] = [];
  return Object.assign((s: string) => void lines.push(s), { lines });
}
const euro = (x: number) => Math.abs(x).toFixed(2).replace(".", ",");
const toFloat = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const asList = (v: unknown): unknown[] =>
  v === null || v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v];
/** A relation's ids (one or many); anything else (an old text value) as it is. */
const ids = (v: unknown): string[] =>
  asList(v)
    .map((x) => String(x).trim())
    .filter(Boolean);

// ------------------------------------------------------------------ rules

export type Rule = [pattern: string, merchant: string, category: string];

/** A bank text as rules compare it: ASCII, lower case. */
export const rulePattern = (s: string) => asciiLow(s).trim();
/** Longest pattern first (the first that matches wins). */
export const sortRules = (rules: Rule[]) => [...rules].sort((a, b) => b[0].length - a[0].length);

/** reglas.csv's rows (pattern,merchant,category,notes), in the file's order. */
export function parseRuleRows(
  csv: string,
): { pattern: string; merchant: string; category: string; notes: string }[] {
  const lines = csv.replace(/\r\n?/g, "\n").split("\n");
  const head = (lines.shift() ?? "").split(",").map((h) => h.trim());
  const col = (n: string) => head.indexOf(n);
  const rows: { pattern: string; merchant: string; category: string; notes: string }[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = splitCsvLine(line);
    const pattern = rulePattern(cells[col("pattern")] ?? "");
    if (pattern)
      rows.push({
        pattern,
        merchant: (cells[col("merchant")] ?? "").trim(),
        category: (cells[col("category")] ?? "").trim(),
        notes: col("notes") < 0 ? "" : (cells[col("notes")] ?? "").trim(),
      });
  }
  return rows;
}

/** reglas.csv as rules: longest pattern first. */
export const parseRules = (csv: string): Rule[] =>
  sortRules(parseRuleRows(csv).map((r) => [r.pattern, r.merchant, r.category]));
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cell);
      cell = "";
    } else cell += ch;
  }
  out.push(cell);
  return out;
}

/** The longest rule whose pattern is in the text; a pattern starting with "=" must be the whole text. */
export function matchRule(rules: Rule[], text: unknown): Rule | null {
  const t = asciiLow(text).split(/\s+/).filter(Boolean).join(" ");
  return (
    rules.find((r) => (r[0].startsWith("=") ? t === r[0].slice(1).trim() : t.includes(r[0]))) ??
    null
  );
}

/** A merchant's name from a bank text: ASCII, no * or #, Title Case when the bank shouts. */
export function prettyMerchant(text: string): string {
  const t = (text ?? "")
    .normalize("NFKD")
    .replace(/[^\p{ASCII}]/gu, "")
    .replace(/[*#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /[A-Z]/.test(t) && t === t.toUpperCase()
    ? t
        .toLowerCase()
        .replace(/(^|[^a-z])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase())
    : t;
}

// ------------------------------------------------------------------ import

function minutesApart(aDate: string, aTime: string, bDate: string, bTime: string): number {
  const da = Date.parse(`${aDate}T00:00:00Z`);
  const db = Date.parse(`${bDate}T00:00:00Z`);
  if (Number.isNaN(da) || Number.isNaN(db)) throw new Error("bad date");
  let m = Math.abs(Math.round((da - db) / 86_400_000)) * 1440;
  if (aTime && bTime && da === db) {
    const [ah, am] = aTime.split(":").map(Number) as [number, number];
    const [bh, bm] = bTime.split(":").map(Number) as [number, number];
    m = Math.abs(ah * 60 + am - (bh * 60 + bm));
  }
  return m;
}

/** Whether a note may be in a line's currency: one said in other words than a code («yenes») is not told apart. */
const sameCurrency = (ln: BankLine, n: MoneyNote) => {
  const noted = currencyCode(n.fm.currency);
  return !/^[A-Z]{3}$/.test(noted) || noted === currencyCode(ln.currency);
};

/**
 * Each bank line with at most one app note (same account or none, same amount and currency, at most MATCH_DAYS apart), the
 * closest first; a tie for the best pair makes both sides unclear (never a guess, never a possible duplicate). `other`:
 * the notes each line would have been joined with if they were in its currency.
 */
export function joinCandidates(
  lines: BankLine[],
  notes: MoneyNote[],
): { joined: Map<number, string>; unclear: Map<number, string[]>; other: Map<number, string[]> } {
  const pairs: [number, number, string][] = [];
  const other = new Map<number, string[]>();
  lines.forEach((ln, i) => {
    for (const n of notes) {
      const acc = String(n.fm.account ?? "");
      if (acc !== "" && acc !== ln.account) continue;
      const amt = toFloat(n.fm.amount);
      if (amt === null || Math.abs(amt - ln.amount) > 0.005) continue;
      let gap: number;
      try {
        gap = minutesApart(ln.date, ln.time, String(n.fm.date ?? ""), String(n.fm.time ?? ""));
      } catch {
        continue;
      }
      if (gap > MATCH_DAYS * 1440) continue;
      // 1.500 yen are not the 1.500 euros noted: joined, the bank's would count as euros (task 285).
      if (sameCurrency(ln, n)) pairs.push([gap, i, n.id]);
      else other.set(i, [...(other.get(i) ?? []), n.id]);
    }
  });
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  const usedL = new Set<number>();
  const usedN = new Set<string>();
  const unclearNotes = new Set<string>();
  const joined = new Map<number, string>();
  const unclear = new Map<number, string[]>();
  for (const [gap, i, p] of pairs) {
    if (usedL.has(i) || usedN.has(p)) continue;
    const tie = pairs.filter(
      (q) => q[0] === gap && (q[1] === i) !== (q[2] === p) && !usedL.has(q[1]) && !usedN.has(q[2]),
    );
    if (tie.length) {
      const groupLines = new Set([i, ...tie.map((q) => q[1])]);
      const groupNotes = new Set([p, ...tie.map((q) => q[2])]);
      for (const l of groupLines) {
        const cand = new Set(pairs.filter((q) => q[1] === l && !usedN.has(q[2])).map((q) => q[2]));
        if (l === i) for (const n of groupNotes) cand.add(n);
        unclear.set(l, [...cand].sort());
      }
      for (const l of groupLines) usedL.add(l);
      for (const n of groupNotes) {
        usedN.add(n);
        unclearNotes.add(n);
      }
      continue;
    }
    joined.set(i, p);
    usedL.add(i);
    usedN.add(p);
  }
  // A line that could have been one of the unclear notes is unclear too.
  for (const [, i, p] of pairs)
    if (!joined.has(i) && unclearNotes.has(p)) {
      const list = unclear.get(i) ?? [];
      if (!list.includes(p)) list.push(p);
      unclear.set(i, list);
    }
  return { joined, unclear, other };
}

function newMovement(ln: BankLine, rule: Rule | null, created: string) {
  const merchant = rule?.[1] || prettyMerchant(ln.text) || "Movimiento";
  const category = rule?.[2] || UNKNOWN;
  const values: Record<string, PropValue> = {
    date: ln.date,
    time: ln.time || null,
    amount: Number(fmt(ln.amount)),
    currency: ln.currency,
    account: ln.account,
    category,
    merchant,
    status: "pendiente",
    source: ln.account,
    bank_ref: ln.ref,
    bank_text: ln.text,
    created,
  };
  const movement: NewMovement = {
    title: `${merchant} ${euro(ln.amount)} ${ln.currency}`,
    values,
    body: ln.body.join("\n"),
  };
  return { category, movement };
}

export interface ImportResult {
  /** The new movements' titles. */
  created: string[];
  /** The titles of the movements a bank line was joined with. */
  joined: string[];
  unclear: string[];
  report: string[];
}

/**
 * What an import would do, nothing written: the app's notes each bank line joins (by id, with what it adds), the new
 * movements, the doubtful lines with the notes each could be, and the report so far. The box's `importar` (preset.ts)
 * gives it back as a change set; `importStatements` writes it.
 */
export interface ImportPlan {
  edits: { id: string; props: Record<string, PropValue>; file: string }[];
  creates: { movement: NewMovement; file: string }[];
  unclear: { line: BankLine; candidates: string[] }[];
  result: ImportResult;
}

/** New bank lines as movements, joined with the app's notes, nothing written. */
export function planImport(
  book: Book,
  files: StatementFile[],
  o: { rules: Rule[]; today: string },
): ImportPlan {
  const out = logger();
  const all = book.movements();
  const known = new Set(
    all
      .map((n) => n.fm.bank_ref)
      .filter(Boolean)
      .map(String),
  );
  const openApp = all.filter(
    (n) => !n.fm.bank_ref && n.fm.status === "pendiente" && n.fm.account !== "efectivo",
  );
  if (!files.length) {
    out("No hay extractos");
    return {
      edits: [],
      creates: [],
      unclear: [],
      result: { created: [], joined: [], unclear: [], report: out.lines },
    };
  }
  const lines: (BankLine & { file: string })[] = [];
  for (const f of files) {
    try {
      const st = parseStatement(readRows(f.bytes, f.name));
      let msg = `${f.name}: ${st.bank}, ${st.lines.length} lineas`;
      const list = (m: Map<string, number>) =>
        [...m.entries()]
          .sort((a, b) => (a[0] < b[0] ? -1 : 1))
          .map(([k, v]) => `${k} ${v}`)
          .join(", ");
      if (st.skipped.size) msg += `; descartadas: ${list(st.skipped)}`;
      if (st.products.size) msg += `; productos: ${list(st.products)}`;
      out(msg);
      lines.push(...st.lines.map((l) => ({ ...l, file: f.name })));
    } catch (e) {
      out(`ERROR ${f.name}: ${(e as Error).message}`);
    }
  }
  // The same line can come in two overlapping statements: one is kept.
  const fresh: (BankLine & { file: string })[] = [];
  const seen = new Set<string>();
  let already = 0;
  for (const ln of lines) {
    if (known.has(ln.ref)) already++;
    else if (!seen.has(ln.ref)) {
      seen.add(ln.ref);
      fresh.push(ln);
    }
  }
  fresh.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.time !== b.time
        ? a.time < b.time
          ? -1
          : 1
        : a.ref < b.ref
          ? -1
          : 1,
  );
  const { joined, unclear, other } = joinCandidates(fresh, openApp);
  const byId = new Map(openApp.map((n) => [n.id, n]));
  const edits = new Map<
    string,
    { note: MoneyNote; props: Record<string, PropValue>; file: string }
  >();
  const creates: { movement: NewMovement; file: string }[] = [];
  let byRule = 0;
  let unknown = 0;
  fresh.forEach((ln, i) => {
    const rule = matchRule(o.rules, ln.text);
    const p = joined.get(i);
    if (p !== undefined) {
      const note = byId.get(p) as MoneyNote;
      const props: Record<string, PropValue> = { bank_ref: ln.ref, bank_text: ln.text };
      if (!note.fm.account) props.account = ln.account;
      if (!note.fm.merchant) props.merchant = rule?.[1] || prettyMerchant(ln.text);
      if (!note.fm.time && ln.time) props.time = ln.time;
      edits.set(p, { note, props, file: ln.file });
    } else if (!unclear.has(i)) {
      const { category, movement } = newMovement(ln, rule, o.today);
      creates.push({ movement, file: ln.file });
      if (category === UNKNOWN) unknown++;
      else byRule++;
    }
  });
  const named = (id: string) => byId.get(id)?.title || book.title(id) || id;
  out(`Lineas del banco: ${lines.length}; ya importadas: ${already}; nuevas: ${fresh.length}`);
  out(
    `Unidas a notas de la app: ${edits.size}; notas nuevas: ${creates.length} (categoria por regla ${byRule}, sin categoria ${unknown}); dudosas: ${unclear.size}`,
  );
  for (const [i, p] of [...joined.entries()].sort((a, b) => a[0] - b[0])) {
    const ln = fresh[i] as BankLine;
    out(`  UNIDA   ${ln.date} ${fmt(ln.amount)} ${ln.text}  ->  ${named(p)}`);
  }
  for (const [i, cands] of [...unclear.entries()].sort((a, b) => a[0] - b[0])) {
    const ln = fresh[i] as BankLine;
    out(
      `  DUDOSA  ${ln.date} ${fmt(ln.amount)} ${ln.text} [${ln.ref}]  posibles notas: ${cands.map(named).join(", ")}`,
    );
  }
  for (const [i, notes] of other) {
    if (joined.has(i) || unclear.has(i)) continue;
    const ln = fresh[i] as BankLine;
    out(
      `  OTRA MONEDA  ${ln.date} ${fmt(ln.amount)} ${ln.currency} ${ln.text}  nueva, sin unir a: ${notes.map(named).join(", ")}`,
    );
  }
  if (unclear.size)
    out(
      "  (las dudosas no se importan: en la nota correcta pon bank_ref y vuelve a importar, o pon 'separadas')",
    );
  const doubtful = [...unclear.entries()].sort((a, b) => a[0] - b[0]);
  return {
    edits: [...edits.entries()].map(([id, e]) => ({ id, props: e.props, file: e.file })),
    creates,
    unclear: doubtful.map(([i, candidates]) => ({ line: fresh[i] as BankLine, candidates })),
    result: {
      created: creates.map((c) => c.movement.title),
      joined: [...edits.keys()].map(named),
      unclear: doubtful.map(([i]) => (fresh[i] as BankLine).ref),
      report: out.lines,
    },
  };
}

/** New bank lines into movements, joined with the app's notes; the script's `import`. */
export function importStatements(
  book: Book,
  files: StatementFile[],
  o: { rules: Rule[]; apply: boolean; today: string },
): ImportResult {
  const plan = planImport(book, files, o);
  const report = plan.result.report;
  if (!files.length) return plan.result;
  if (!o.apply) {
    for (const c of plan.creates.slice(0, 2)) {
      const props = Object.entries(c.movement.values)
        .filter(([, v]) => v !== null && v !== "")
        .map(([k, v]) => `${k}: ${String(v)}`);
      report.push(`\n=== ${c.movement.title}\n${props.join("\n")}`);
    }
    report.push("\n(simulacion: no se ha escrito nada)");
    return plan.result;
  }
  for (const e of plan.edits) book.update(e.id, e.props, e.file);
  for (const c of plan.creates) book.create(c.movement, c.file);
  report.push(
    `Escrito: ${plan.edits.length} notas unidas, ${plan.creates.length} notas nuevas en Movimiento`,
  );
  return plan.result;
}

// ------------------------------------------------------------------ close

/** A category's kind by its name (the first Boni's rule, @boni/views' `kindByName`). */
export const byName = (category: string): CategoryKind =>
  category.startsWith("ingreso/")
    ? "ingreso"
    : NOT_EXPENSE.some((p) => category.startsWith(p))
      ? "otro"
      : "gasto";

/**
 * Why a pending movement (its id and properties) cannot be `conciliado` yet (empty: ready). People, debts and
 * what it settles are ids; `nameOf` names them in the report.
 */
export function movementProblems(
  fm: Record<string, unknown>,
  id: string,
  cats: string[],
  debtsByMovement: Map<string, Record<string, unknown>[]>,
  targets: Set<string>,
  kindOf: (category: string) => CategoryKind = byName,
  nameOf: (id: string) => string = (x) => x,
): string[] {
  const isSpending = (c: string) => kindOf(c) === "gasto";
  const probs: string[] = [];
  const cat = String(fm.category ?? "");
  const amount = toFloat(fm.amount) ?? 0;
  if (!cat || cat === UNKNOWN) probs.push("sin categoria");
  else if (cats.length && !cats.includes(cat))
    probs.push(`categoria '${cat}' no esta en las categorias`);
  if ((fm.account === "revolut" || fm.account === "ing") && !fm.bank_ref)
    probs.push("sin linea del banco (no esta en los extractos importados)");
  const invited = new Set(ids(fm.invited));
  const owing = ids(fm.people).filter((x) => !invited.has(x));
  if (amount < 0 && owing.length && isSpending(cat)) {
    if (toFloat(fm.my_share) === null)
      probs.push(`compartido sin my_share (${owing.map(nameOf).join(", ")})`);
    const have = new Set((debtsByMovement.get(id) ?? []).flatMap((d) => ids(d.person)));
    const missing = owing.filter((x) => !have.has(x));
    if (missing.length) probs.push(`faltan deudas de: ${missing.map(nameOf).join(", ")}`);
  }
  const settles = ids(fm.settles)[0];
  if (amount > 0 && isSpending(cat) && !settles)
    probs.push(
      "ingreso de una categoria de gasto sin settles (de que deuda o gasto es el reembolso?)",
    );
  if (settles && !targets.has(settles))
    probs.push(`settles apunta a un registro que no existe: ${settles}`);
  return probs;
}

export interface CloseResult {
  /** The titles of the movements marked (or to mark) `conciliado`. */
  ready: string[];
  /** The titles of those that stay pending, with why. */
  blocked: [string, string[]][];
  report: string[];
}

/** What closing a month would do, nothing written: the ids of the movements ready to be `conciliado`, and the report. */
export interface ClosePlan {
  ready: string[];
  result: CloseResult;
}

/** A month's pending movements checked, nothing written. */
export function planClose(
  book: Book,
  month: string | null,
  o: { cats: string[]; rules: Rule[]; kindOf?: (category: string) => CategoryKind },
): ClosePlan {
  const out = logger();
  const notes = book.movements();
  const debts = book.debts();
  const debtsByMovement = new Map<string, Record<string, unknown>[]>();
  for (const d of debts) {
    const k = ids(d.fm.movement)[0] ?? "";
    debtsByMovement.set(k, [...(debtsByMovement.get(k) ?? []), d.fm]);
  }
  const targets = new Set([...notes, ...debts].map((n) => n.id));
  const nameOf = (id: string) => book.title(id) || id;
  const pending = notes.filter(
    (n) => n.fm.status === "pendiente" && (!month || String(n.fm.date ?? "").startsWith(month)),
  );
  const ready: MoneyNote[] = [];
  const blocked: [MoneyNote, string[]][] = [];
  const noRule = new Set<string>();
  for (const n of pending) {
    const probs = movementProblems(n.fm, n.id, o.cats, debtsByMovement, targets, o.kindOf, nameOf);
    if (probs.length) blocked.push([n, probs]);
    else ready.push(n);
    if (n.fm.bank_text && !probs.length && !matchRule(o.rules, n.fm.bank_text))
      noRule.add(
        `${String(n.fm.bank_text)}  ->  ${String(n.fm.merchant ?? "")}, ${String(n.fm.category ?? "")}`,
      );
  }
  out(
    `Movimientos pendientes${month ? ` de ${month}` : ""}: ${pending.length}; listos para conciliar: ${ready.length}; siguen pendientes: ${blocked.length}`,
  );
  for (const [n, probs] of blocked)
    out(
      `  PENDIENTE ${String(n.fm.date)} ${fmt(toFloat(n.fm.amount) ?? 0)} ${n.title}: ${probs.join("; ")}`,
    );
  if (noRule.size) {
    out("Textos del banco sin regla (candidatos para Reglas):");
    for (const r of [...noRule].sort()) out(`  ${r}`);
  }
  const owed = new Map<string, number>();
  const owe = new Map<string, number>();
  for (const d of debts) {
    if (d.fm.status !== "pendiente") continue;
    const m = (d.fm.direction ?? "me-deben") === "me-deben" ? owed : owe;
    const who = nameOf(ids(d.fm.person)[0] ?? "");
    m.set(who, (m.get(who) ?? 0) + (toFloat(d.fm.amount) ?? 0));
  }
  const sum = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([k, v]) => `${k} ${euro(v)} EUR`)
      .join(", ");
  if (owed.size) out(`Te deben: ${sum(owed)}`);
  if (owe.size) out(`Debes: ${sum(owe)}`);
  return {
    ready: ready.map((n) => n.id),
    result: {
      ready: ready.map((n) => n.title),
      blocked: blocked.map(([n, p]) => [n.title, p]),
      report: out.lines,
    },
  };
}

/** A month's pending movements checked, the complete ones marked `conciliado`; the script's `close`. */
export function closeMonth(
  book: Book,
  month: string | null,
  o: {
    cats: string[];
    rules: Rule[];
    apply: boolean;
    kindOf?: (category: string) => CategoryKind;
  },
): CloseResult {
  const plan = planClose(book, month, o);
  if (!o.apply) {
    plan.result.report.push("(simulacion: no se ha escrito nada)");
    return plan.result;
  }
  for (const id of plan.ready) book.update(id, { status: "conciliado" });
  plan.result.report.push(`Marcados como conciliado: ${plan.ready.length}`);
  return plan.result;
}
