/**
 * What his answers write when a month is closed by talking (D-152): what the bank gave brought in, a movement's category,
 * what an income pays back, how a purchase was split, which movement a line of the bank is, and the month closed. Each is
 * one run, taken back whole. What is asked, and the answers there are, are month.ts's.
 */

import type { Locale } from "@boni/calendar";
import { branch, type FieldDef, join, type Label, label, sameName } from "@boni/entities";
import { type By, languageOf, type OpMeta, type UserStore } from "@boni/store";
import { currencyCode, EURO } from "@boni/views";
import { fieldNamed, propWrites } from "../byName.ts";
import { FILE_FIELD, FOLDER_FIELD } from "../paths.ts";
import { bankType, LineError, settleLine } from "./bankLines.ts";
import { bankFeed } from "./bankState.ts";
import { categoryNameField, storeBook, titleOf } from "./book.ts";
import { categoryIds } from "./collections.ts";
import {
  amountOf,
  bringing,
  inEuros,
  listOf,
  MonthError,
  moneySaid,
  monthSaid,
  offerOf,
  one,
  type Reader,
  reader,
  type Said,
  said,
  seenOf,
  splitOf,
  waitsOf,
} from "./month.ts";
import { bankColumns, moneyIn } from "./places.ts";
import { joinedProps, type MoneyNote, newMovement, type PropValue, ruleOf } from "./reconcile.ts";
import {
  planBring,
  planCloseOf,
  reconcileClose,
  reconcileImport,
  rulesOf,
  SHEETS,
  STATEMENTS,
} from "./service.ts";
import { readRows } from "./sheets.ts";
import { parseStatement } from "./statements.ts";
import { statementRow, storeFiles } from "./storeFiles.ts";

export interface Writing {
  meta: OpMeta & { actor: "agent"; run: string };
  by?: By;
  today: string;
}

/** A file of his can be read as a statement of a bank. */
export function isStatement(store: UserStore, id: string): boolean {
  const e = store.get(id, { body: false })?.entity;
  const def = e && store.schema().types[e.type];
  const name = def ? String(e.values[def.titleField] ?? "") : "";
  const sha = e?.values[FILE_FIELD];
  const file = typeof sha === "string" ? store.getFile(sha) : null;
  if (!file || !SHEETS.some((x) => name.toLowerCase().endsWith(x))) return false;
  try {
    return parseStatement(readRows(file.data, name)).lines.length > 0;
  } catch {
    return false;
  }
}

/** The statement he dropped goes to its folder, once. */
function keepStatement(store: UserStore, o: Writing & { file?: string }): void {
  const kept = o.file === undefined ? null : statementRow(store, o.file);
  if (o.file === undefined || !kept) return;
  const l = label("own", "personal", [{ kind: "code", id: "conciliacion" }]);
  const was = store.get(o.file, { body: false });
  const title = { value: kept.name, label: was?.labels[kept.title] ?? l };
  store.update(
    o.file,
    { [FOLDER_FIELD]: { value: STATEMENTS, label: l }, [kept.title]: title },
    o.meta,
  );
}

/**
 * Brings into Movimientos what the bank gave, in one run: `file` goes first to the statements' folder. How much it is, his
 * card says it as it is then (`names`), and comes back when it changes before his «Sí».
 */
export function bringIn(
  store: UserStore,
  o: Writing & { file?: string },
): { fresh: number; noted: number } {
  return store.batch(() => {
    const now = bringing(planBring(store, storeFiles(store, o.file), o.today));
    keepStatement(store, o);
    reconcileImport(store, storeFiles(store), {
      apply: true,
      today: o.today,
      run: o.meta.run,
      ...(o.by ? { by: o.by } : {}),
    });
    return now;
  });
}

/** The month's movements that lack nothing, marked `conciliado`: how many, what is left and who owes. */
export function closeMonthOf(
  store: UserStore,
  month: string,
  o: Writing & { atMost: number },
): { summary: Said; closed: number } {
  const lang: Locale = languageOf(store) === "en" ? "en" : "es";
  const es = lang === "es";
  const plan = planCloseOf(store, month);
  const n = plan.ready.length;
  const left = plan.blocked.length;
  if (n > o.atMost) throw new MonthError("changed");
  if (n)
    reconcileClose(store, {
      month,
      apply: true,
      run: o.meta.run,
      ...(o.by ? { by: o.by } : {}),
    });
  const r = reader(store);
  const some = r.movements.some((x) => String(x.fm.date ?? "").startsWith(month));
  const waits = waitsOf(store, r, month, o.today);
  const name = monthSaid(month, lang);
  const out: string[] = [];
  if (n)
    out.push(
      es
        ? `He cerrado ${n} ${n === 1 ? "movimiento" : "movimientos"} de ${name}.`
        : `I have closed ${n} ${n === 1 ? "movement" : "movements"} of ${name}.`,
    );
  else if (left)
    out.push(
      es ? `No había nada listo para cerrar en ${name}.` : `Nothing was ready to close in ${name}.`,
    );
  if (left)
    out.push(
      es
        ? `${left === 1 ? "Queda 1" : `Quedan ${left}`} por cerrar: ${left === 1 ? "le" : "les"} falta algo.`
        : `${left} left: something is missing.`,
    );
  if (waits.bring)
    out.push(
      es
        ? `Del banco ${waits.bring === 1 ? "falta 1" : `faltan ${waits.bring}`} por apuntar.`
        : `${waits.bring} from the bank still to bring in.`,
    );
  if (waits.lines)
    out.push(
      es
        ? `${waits.lines === 1 ? "Queda 1 línea dudosa" : `Quedan ${waits.lines} líneas dudosas`} del banco.`
        : `${waits.lines} ${waits.lines === 1 ? "line" : "lines"} of the bank still in doubt.`,
    );
  if (left || waits.bring || waits.lines)
    out.push(
      es
        ? "Pídeme otra vez que cierre el mes y seguimos."
        : "Ask me again to close the month and we go on.",
    );
  else if (n) out.push(es ? "El mes queda cerrado entero." : "The whole month is closed.");
  else
    out.push(
      some
        ? es
          ? `${name.charAt(0).toUpperCase()}${name.slice(1)} ya estaba cerrado.`
          : `${name} was closed already.`
        : es
          ? `En ${name} no hay movimientos.`
          : `There are no movements in ${name}.`,
    );
  const owed = (m: Map<string, number>) =>
    [...m]
      .filter(([, v]) => Math.abs(v) >= 0.005)
      .sort((a, b) => b[1] - a[1])
      .map(([who, v]) => `${who} ${moneySaid(v, EURO, lang)}`)
      .join(", ");
  if (owed(plan.owed)) out.push(`${es ? "Te deben" : "You are owed"}: ${owed(plan.owed)}.`);
  if (owed(plan.owe)) out.push(`${es ? "Debes" : "You owe"}: ${owed(plan.owe)}.`);
  // It names who owes: as closed, or as much from outside, as their names are.
  const who = r.debts
    .filter((d) => d.fm.status === "pendiente")
    .flatMap((d) => one(d.fm.person) ?? []);
  return { summary: r.labelled(out.join("\n"), [...new Set(who)]), closed: n };
}

/** His part said in a number, or one of the answers a question gave. */
export type Settle =
  | { what: "category"; to: string }
  | { what: "repays"; to: string }
  | { what: "share"; to: string | number };

/** What he said of some pending movements, written whole or not at all; how many it changed. */
export function settleMovements(
  store: UserStore,
  ids: readonly string[],
  s: Settle,
  from: Label,
  o: Writing & { seen?: string },
): number {
  return store.batch(() => {
    const r = reader(store);
    const notes = ids.map((id) => {
      const n = r.byId.get(id);
      if (!n || !r.movements.includes(n)) throw new MonthError("not-found");
      if (n.fm.status !== "pendiente") throw new MonthError("settled");
      return n;
    });
    // He answered to what he read: changed since, it is asked again.
    if (o.seen !== undefined) {
      const [was, ...offered] = o.seen.split(".");
      const back = s.what === "repays" && r.byId.has(s.to) ? offerOf(r, s.to) : null;
      if (was !== seenOf(r, ids) || (back && !offered.includes(back)))
        throw new MonthError("changed");
    }
    for (const n of notes) {
      // Of an income he is asked both at once: what it pays back, or the category it is of.
      if (s.what === "category" || (s.what === "repays" && !r.byId.has(s.to))) {
        const id = categoryFor(store, s.to, amountOf(n), from, o);
        const pays = one(n.fm.settles);
        // What it said it paid back is gone: an income of that category it is.
        const gone: Record<string, PropValue> = pays && !r.byId.has(pays) ? { settles: null } : {};
        write(store, n.id, { category: id, ...gone }, from, o);
      } else if (s.what === "repays") repay(store, r, n, s.to, from, o);
      else split(store, r, n, s.to, from, o);
    }
    return notes.length;
  });
}

function write(
  store: UserStore,
  id: string,
  props: Record<string, PropValue>,
  from: Label,
  o: Writing,
): void {
  const type = store.get(id, { body: false })?.entity.type;
  if (!type) throw new MonthError("not-found");
  const l = (f: FieldDef | null): Label => ({
    ...from,
    sensitivity: f?.sensitivity ?? "sensitive",
  });
  const isDebt = branch(store.schema(), moneyIn(store).debts ?? "").includes(type);
  const said = isDebt ? props : bankColumns(store, type, props, o.meta);
  const writes = propWrites(store, type, said, l, o.meta);
  // `propWrites` leaves out what has no value; here it empties it.
  for (const [prop, v] of Object.entries(said)) {
    const f = v === null ? fieldNamed(store.schema().types[type]?.fields ?? [], prop) : null;
    if (f) writes[f.id] = { value: null, label: l(f) };
  }
  store.update(id, writes, o.meta);
}

/** The category he means, by its id or its name. One made in the question's card gains the name and kind it goes by. */
function categoryFor(
  store: UserStore,
  to: string,
  amount: number,
  from: Label,
  o: Writing,
): string {
  const e = store.get(to, { body: false })?.entity;
  const { categories } = moneyIn(store);
  const inside =
    e &&
    categories &&
    branch(store.schema(), categories).includes(e.type) &&
    e.deleted === undefined;
  const names = categoryIds(store);
  if (!inside) {
    const id = names.get(to) ?? [...names].find(([name]) => sameName(name, to))?.[1];
    if (!id) throw new MonthError("bad-answer");
    return id;
  }
  const name = String(e.values[categoryNameField(store.schema(), e.type)] ?? "").trim();
  if (name) return e.id;
  const title = titleOf(store, e.id).trim();
  if (!title) throw new MonthError("bad-answer");
  const fields = store.schema().types[e.type]?.fields ?? [];
  const kind = amount < 0 ? "gasto" : "ingreso";
  const option = fields.find((f) => f.id === "f_tipo")?.options?.some((x) => x.id === `o_${kind}`);
  const l = { ...from, sensitivity: "personal" as const };
  store.update(
    e.id,
    {
      ...(fields.some((f) => f.id === "f_nombre") ? { f_nombre: { value: title, label: l } } : {}),
      ...(option && !e.values.f_tipo ? { f_tipo: { value: `o_${kind}`, label: l } } : {}),
    },
    o.meta,
  );
  return e.id;
}

/** An income that pays back a debt or a purchase: it goes in that purchase's category, and the debt is paid. */
function repay(store: UserStore, r: Reader, n: MoneyNote, to: string, from: Label, o: Writing) {
  const target = r.byId.get(to);
  const mine = amountOf(n);
  if (!target || target.id === n.id || mine <= 0) throw new MonthError("bad-answer");
  // It pays back one thing, and says already which.
  const was = one(n.fm.settles);
  if (was && was !== to && r.byId.has(was)) throw new MonthError("settled");
  const debt = r.debts.includes(target);
  if (debt) {
    if (target.fm.status !== "pendiente") throw new MonthError("settled");
    if (!inEuros(n)) throw new MonthError("foreign");
    // Less than what is owed does not pay it, nor what he owes himself.
    if ((target.fm.direction ?? "me-deben") !== "me-deben" || mine < amountOf(target) - 0.005)
      throw new MonthError("bad-answer");
  } else {
    if (currencyCode(target.fm.currency) !== currencyCode(n.fm.currency))
      throw new MonthError("foreign");
    // No more comes back than what it cost.
    const back = r.movements
      .filter((x) => x.id !== n.id && one(x.fm.settles) === to)
      .reduce((sum, x) => sum + amountOf(x), 0);
    if (amountOf(target) >= 0 || mine > -amountOf(target) + 0.005)
      throw new MonthError("bad-answer");
    if (back + mine > -amountOf(target) + 0.005) throw new MonthError("settled");
  }
  const bought = debt ? r.byId.get(one(target.fm.movement) ?? "") : target;
  const category = categoryIds(store).get(String(bought?.fm.category ?? ""));
  const who = debt ? one(target.fm.person) : null;
  write(
    store,
    n.id,
    {
      settles: target.id,
      ...(category ? { category } : {}),
      ...(who && !listOf(n.fm.people).length ? { people: [who] } : {}),
    },
    from,
    o,
  );
  if (!debt) return;
  const by = fieldNamed(
    store.schema().types[moneyIn(store).debts ?? ""]?.fields ?? [],
    "settled_by",
  );
  write(store, target.id, { status: "pagada", ...(by ? { settled_by: n.id } : {}) }, from, o);
}

/** How a purchase was split: his part, and a debt of each one who has none, to the cent. */
function split(
  store: UserStore,
  r: Reader,
  n: MoneyNote,
  to: string | number,
  from: Label,
  o: Writing,
) {
  const people = listOf(n.fm.people);
  if (amountOf(n) >= 0 || !people.length) throw new MonthError("bad-answer");
  const { all, known, owing, fits, noted, equal } = splitOf(r, n);
  const his = typeof to === "number" ? Math.round(to * 100) : to === "equal" ? equal : noted;
  if (to === "invite" || (his === all && !known)) {
    if (known) throw new MonthError("bad-answer");
    return write(store, n.id, { invited: people }, from, o);
  }
  if (!inEuros(n)) throw new MonthError("foreign");
  if (his === null || !fits(his)) throw new MonthError("bad-answer");
  if (n.fm.my_share !== his / 100) write(store, n.id, { my_share: his / 100 }, from, o);
  const rest = all - his - known;
  owing.forEach((person, i) => {
    const cents = Math.floor(rest / owing.length) + (i < rest % owing.length ? 1 : 0);
    const def = store.schema().types[moneyIn(store).debts ?? ""];
    if (!def) throw new MonthError("not-found");
    const l = (f: FieldDef | null): Label => ({
      ...from,
      sensitivity: f?.sensitivity ?? def.sensitivity,
      thirdParty: from.thirdParty || !!def.thirdParty,
    });
    const props = {
      person,
      movement: n.id,
      amount: cents / 100,
      direction: "me-deben",
      status: "pendiente",
      date: String(n.fm.date ?? "") || null,
    };
    store.create(
      def.id,
      {
        ...propWrites(store, def.id, props, l, o.meta),
        [def.titleField]: {
          value: said([titleOf(store, person), r.nameOf(n)]),
          label: join(l(null), r.labelled("", [person, n.id]).label),
        },
      },
      o.meta,
    );
  });
}

/** What he said of one line of the bank: which movement it is, that it is new, or that it is not to be entered. */
export function settleBankLine(
  store: UserStore,
  id: string,
  is: string,
  o: Writing & { file?: string },
): void {
  const rules = rulesOf(store);
  const feed = bankFeed(store);
  const row = store.get(id, { body: false })?.entity;
  if (feed && row && bankType(store, feed.type)?.id === row.type) {
    const say =
      is === "new"
        ? { new: true as const }
        : is === "skip"
          ? { skip: true }
          : is === "none"
            ? { apart: true as const }
            : { movement: is };
    try {
      store.batch(() => {
        // What he dropped is kept whichever line he is asked of first.
        keepStatement(store, o);
        settleLine(store, feed.type, feed.accounts, id, say, {
          rules,
          today: o.today,
          run: o.meta.run,
          ...(o.by ? { by: o.by } : {}),
        });
      });
    } catch (e) {
      if (e instanceof LineError) throw new MonthError(e.code);
      throw e;
    }
    return;
  }
  store.batch(() => {
    keepStatement(store, o);
    const found = planBring(store, storeFiles(store), o.today).statements.unclear.find(
      (x) => x.line.ref === id,
    );
    if (!found) throw new MonthError("settled");
    const { line, candidates, file } = found;
    const rule = ruleOf(rules, line);
    const book = storeBook(store, { run: o.meta.run, ...(o.by ? { by: o.by } : {}) });
    if (is === "new") {
      book.create(newMovement(line, rule, o.today).movement, file);
      return;
    }
    const note = candidates.includes(is) ? book.movements().find((n) => n.id === is) : undefined;
    if (!note) throw new MonthError("bad-answer");
    book.update(note.id, joinedProps(note, line, rule), file);
  });
}
