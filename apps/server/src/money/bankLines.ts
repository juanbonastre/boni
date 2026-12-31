/**
 * What the bank gave (docs/bancos.md §5): the collection «Banco», a row per line as it came, and its way into Movimientos,
 * where nothing comes twice (D-123). A line that another source already brought is only tied to that movement; one he
 * noted by hand gains its reference; one that could be several waits for him; the rest become pending movements, as a
 * statement's do. The rows play no role: only Movimientos is money.
 */
import type { BankEntry } from "@boni/banks";
import { dayToIso, isoToDay } from "@boni/calendar";
import {
  type FieldDef,
  type Label,
  label,
  newId,
  rolesOf,
  type TypeDef,
  type Value,
} from "@boni/entities";
import type { By, UserStore, Writes } from "@boni/store";
import { type ByName, createByName, propWrites, TITLE } from "../byName.ts";
import { moneyNotes, withState } from "./book.ts";
import { BANK_KEY, bankColumns, moneyColumn, moneyIn } from "./places.ts";
import {
  accountOf,
  byAmount,
  joinable,
  joinCandidates,
  joinedProps,
  type MoneyNote,
  newMovement,
  READ_REF,
  type Rule,
  ruleOf,
  sameElsewhere,
  UNKNOWN,
} from "./reconcile.ts";
import type { BankLine } from "./statements.ts";

/** Who writes, in the log. */
export const DEVICE = "bancos";
/** What Boni writes in «Banco» by itself: no run, so taking a run back leaves it. */
const MINE = { actor: "import", device: DEVICE } as const;
const OURS = label("own", "personal", [{ kind: "code", id: DEVICE }]);

/** The columns, by ids of their own: a mother's never takes their place. */
const F = {
  title: "f_banco_titulo",
  date: "f_banco_fecha",
  booked: "f_banco_contabilizado",
  amount: "f_banco_importe",
  currency: "f_banco_moneda",
  text: "f_banco_texto",
  party: "f_banco_contraparte",
  account: "f_banco_cuenta",
  ref: "f_banco_referencia",
  movement: "f_banco_movimiento",
  skip: "f_banco_no_apuntar",
  /** The account it is of, by its key: he may call it otherwise later. */
  key: BANK_KEY,
  /** Boni already entered it by itself once: undone, it does not come back alone. */
  tried: "f_banco_ya",
  /** It and what he noted alike are two things: said once, it is asked no more. */
  apart: "f_banco_son_dos",
} as const;

const COLUMNS: [id: string, name: string, type: FieldDef["type"], hidden?: true][] = [
  [F.title, "Título", "text"],
  [F.date, "Fecha", "date"],
  [F.booked, "Contabilizado", "date"],
  [F.amount, "Importe", "number"],
  [F.currency, "Moneda", "text"],
  [F.text, "Texto del banco", "text"],
  [F.party, "Contraparte", "text"],
  [F.account, "Cuenta", "text"],
  [F.ref, "Referencia", "text"],
  [F.movement, "Movimiento", "relation"],
  [F.skip, "No apuntar", "checkbox"],
  [F.key, "Clave de la cuenta", "text", true],
  [F.tried, "Ya apuntada", "checkbox", true],
  [F.apart, "Son dos distintos", "checkbox", true],
];

/** Whether the account keeps its money in Boni: without its movements the lines are kept and nothing is entered. */
export const hasMoney = (store: UserStore): boolean => moneyIn(store).movements !== null;

/** The collection «Banco» this code made, or null when it is gone. */
export const bankType = (store: UserStore, id: string | null): TypeDef | null => {
  const t = id ? store.schema().types[id] : undefined;
  return t && !t.archived ? t : null;
};

const columnsFor = (store: UserStore): FieldDef[] => {
  const { movements } = moneyIn(store);
  return COLUMNS.filter(([, , type]) => type !== "relation" || movements).map(
    ([id, name, type, hidden]) => ({
      id,
      key: id.slice(2).replace(/_/g, "-"),
      name,
      type,
      ...(type === "relation" && movements ? { relation: { target: movements, many: false } } : {}),
      ...(hidden ? { hidden } : {}),
      label: OURS,
    }),
  );
};

/** Makes «Banco» beside Movimientos: in the same collection, unless that one would give it columns or a role. */
export function makeBankType(store: UserStore, now: number): TypeDef {
  const types = store.schema().types;
  const taken = new Set(Object.values(types).map((t) => t.key));
  let key = "banco";
  for (let i = 2; taken.has(key); i++) key = `banco${i}`;
  const mother = types[types[moneyIn(store).movements ?? ""]?.parent ?? ""];
  const plain =
    mother &&
    !mother.archived &&
    mother.fields.every((f) => f.id === mother.titleField) &&
    !Object.keys(rolesOf(store.schema(), mother.id)).length;
  const def: TypeDef = {
    id: newId("t", now),
    key,
    name: "Banco",
    ...(plain ? { parent: mother.id } : {}),
    description: {
      text: "Lo que da el banco, tal como llega: lo trae Boni solo y nadie lo escribe a mano. Los movimientos que cuentan están en tu colección de dinero; cada línea dice con cuál va.",
      label: OURS,
    },
    fields: columnsFor(store),
    titleField: F.title,
    sensitivity: "sensitive",
    thirdParty: true,
    schemaVersion: 1,
    label: OURS,
  };
  store.applySchema({ op: "create_type", type: def }, MINE);
  return store.schema().types[def.id] as TypeDef;
}

/**
 * «Banco» as reading and entering need it: out of the trash if he deleted it, with what he had said of its lines, and
 * with every column, for the ones he deleted and the one it had no use for before there was a Movimiento.
 */
export function mendBankType(store: UserStore, id: string): TypeDef | null {
  const t = store.schema().types[id];
  if (!t) return null;
  store.batch(() => {
    if (t.archived) store.applySchema({ op: "archive_type", type: id, archived: false }, MINE);
    for (const field of columnsFor(store)) {
      const has = t.fields.find((f) => f.id === field.id);
      if (!has) store.applySchema({ op: "add_field", type: id, field }, MINE);
      else if (has.archived)
        store.applySchema(
          { op: "archive_field", type: id, field: field.id, archived: false },
          MINE,
        );
      // His money goes in another collection now: from here on, a line's movement is one of that one.
      else if (field.relation && has.relation?.target !== field.relation.target)
        store.applySchema(
          {
            op: "change_field_type",
            type: id,
            field: field.id,
            to: "relation",
            relation: field.relation,
          },
          MINE,
        );
    }
  });
  return bankType(store, id);
}

/** A row of «Banco». */
export interface StoredLine {
  id: string;
  ref: string;
  date: string;
  /** The day the bank booked it: from which its first day is counted, as one bought before may come after. */
  booked: string;
  amount: number;
  currency: string;
  text: string;
  party: string;
  /** Its account, by its key. */
  key: string;
  movement: string | null;
  skip: boolean;
  tried: boolean;
  apart: boolean;
  /** Its movement, brought by a statement, is gone (that import undone, or thrown away): it waits for him, never alone. */
  again: boolean;
}

export function storedLines(store: UserStore, type: string): StoredLine[] {
  const { movements } = moneyIn(store);
  const here = new Set(
    movements ? store.entities(movements, { body: false }).map((e) => e.id) : [],
  );
  // One entered before he chose another collection for his money is in all the same, wherever that is.
  const elsewhere = (id: string) => {
    const e = movements ? store.get(id, { body: false })?.entity : undefined;
    return !!e && e.deleted === undefined && !store.schema().types[e.type]?.archived;
  };
  return store.entities(type, { body: false }).map(({ id, values: v }) => {
    const movement = typeof v[F.movement] === "string" ? (v[F.movement] as string) : null;
    const tried = v[F.tried] === true;
    // One Boni entered and he threw away stays away.
    const again = movement !== null && !tried && !here.has(movement) && !elsewhere(movement);
    return {
      id,
      ref: String(v[F.ref] ?? ""),
      date: String(v[F.date] ?? ""),
      booked: String(v[F.booked] ?? v[F.date] ?? ""),
      amount: Number(v[F.amount] ?? 0),
      currency: String(v[F.currency] ?? ""),
      text: String(v[F.text] ?? ""),
      party: String(v[F.party] ?? ""),
      key: String(v[F.key] ?? ""),
      movement: again ? null : movement,
      skip: v[F.skip] === true,
      tried,
      apart: v[F.apart] === true,
      again,
    };
  });
}

/** The references already kept of an account, the ones in the trash too: a line he threw away does not come back. */
export function keptRefs(store: UserStore, type: string, key: string): Set<string> {
  return new Set(
    store
      .list(type, { includeDeleted: true, body: false })
      .filter((s) => s.entity.values[F.key] === key)
      .map((s) => String(s.entity.values[F.ref] ?? "")),
  );
}

/** Keeps a page of an account's lines, whole or not at all; `known` gains them. Gives how many were new. */
export function keepEntries(
  store: UserStore,
  type: string,
  account: { key: string; label: string },
  entries: readonly BankEntry[],
  known: Set<string>,
): number {
  const source = { kind: "bank" as const, id: account.key };
  // Words are someone else's; a day, an amount and a currency can say nothing but themselves.
  const words = label("external", "sensitive", [source], true);
  const plain = label("imported", "sensitive", [source], true);
  const fresh = entries.filter((e) => !known.has(e.ref));
  store.batch(() => {
    for (const e of fresh) {
      if (known.has(e.ref)) continue;
      const w = (value: Value, l: Label) => ({ value, label: l });
      const writes: Writes = {
        [F.title]: w(e.party || e.text || "Movimiento", words),
        [F.date]: w(e.date, plain),
        [F.booked]: w(e.booked, plain),
        [F.amount]: w(e.cents / 100, plain),
        [F.currency]: w(e.currency, plain),
        [F.text]: w(e.text, words),
        [F.party]: w(e.party, words),
        [F.account]: w(account.label, plain),
        [F.ref]: w(e.ref, plain),
        [F.key]: w(account.key, plain),
      };
      store.create(type, writes, MINE);
      known.add(e.ref);
    }
  });
  return fresh.length;
}

/** An account Boni reads, as its lines go into Movimientos. */
export interface FedAccount {
  key: string;
  /** What `account` says in his movements. */
  label: string;
  on: boolean;
  /** Its lines from this day on are entered; the ones before are only kept. */
  from: string;
  /** False while a reading has brought some of its lines and not all: none is matched then. */
  whole?: boolean;
}

export interface LinesPlan {
  /** Already a movement, brought by another source or by this same line. */
  link: { line: StoredLine; movement: string }[];
  /** What he noted by hand, which gains the line's reference. */
  join: { line: StoredLine; note: MoneyNote }[];
  create: { line: StoredLine }[];
  /** Which one it is, he says: each with the movements it could be. */
  doubtful: { line: StoredLine; candidates: string[] }[];
  /** Entered already, and he noted the same by hand afterwards. */
  repeated: { line: StoredLine; note: string }[];
  /** By an account's key, what his movements seem to call it: none has the name it was given here. */
  called: Map<string, string>;
}

export const asBankLine = (l: StoredLine, account: string): BankLine => ({
  account,
  date: l.date,
  time: "",
  text: l.text,
  amount: l.amount,
  currency: l.currency,
  ref: l.ref,
  body: [],
  kind: "",
  party: l.party,
});

/** The movements of the account, as the reconciliation reads them. */
const movementsOf = (store: UserStore) => withState(moneyNotes(store).movements());

/** Whether Boni made this movement from a line and nobody has renamed it since. */
const madeHere = (store: UserStore, id: string): boolean => {
  const s = store.get(id, { body: false });
  const title = s && store.schema().types[s.entity.type]?.titleField;
  return (
    !!s && !!title && !!s.labels[title]?.sources.some((x) => x.kind === "bank" && x.id === DEVICE)
  );
};

/**
 * An account whose name no movement of his has may be there under another: a line that says the same as one of those is
 * not entered as new, and the name that most of them have is offered (D-123).
 */
function otherName(plan: LinesPlan, notes: readonly MoneyNote[], accounts: readonly FedAccount[]) {
  const his = notes.filter(
    (n) => n.fm.account && !String(n.fm.bank_ref ?? "").startsWith(READ_REF),
  );
  const names = new Set(his.map((n) => accountOf(n.fm.account)));
  const unknown = new Set(accounts.filter((a) => !names.has(accountOf(a.label))).map((a) => a.key));
  if (!unknown.size) return;
  const read = new Set(accounts.map((a) => accountOf(a.label)));
  const joined = new Set(plan.join.map((j) => j.note.id));
  const others = his.filter(
    (n) => n.fm.account !== "efectivo" && !read.has(accountOf(n.fm.account)) && !joined.has(n.id),
  );
  const near = byAmount(others);
  const seen = new Map<string, Map<string, number>>();
  plan.create = plan.create.filter(({ line }) => {
    if (!unknown.has(line.key)) return true;
    // One at a time, as if it were of the account: the same rules say whether it could be it.
    const same = near(line.amount).filter((n) =>
      joinable(asBankLine(line, String(n.fm.account)), n),
    );
    if (!same.length) return true;
    const count = seen.get(line.key) ?? new Map<string, number>();
    seen.set(line.key, count);
    for (const name of new Set(same.map((n) => String(n.fm.account))))
      count.set(name, (count.get(name) ?? 0) + 1);
    plan.doubtful.push({ line, candidates: same.map((n) => n.id) });
    return false;
  });
  // One alone may be chance: two accounts that paid the same.
  for (const [key, count] of seen) {
    const [name, n] = [...count].sort((a, b) => b[1] - a[1])[0] as [string, number];
    if (n > 1) plan.called.set(key, name);
  }
}

/** What entering the lines that wait would do, nothing written. */
export function planLines(
  store: UserStore,
  lines: readonly StoredLine[],
  accounts: readonly FedAccount[],
): LinesPlan {
  const plan: LinesPlan = {
    link: [],
    join: [],
    create: [],
    doubtful: [],
    repeated: [],
    called: new Map(),
  };
  const on = new Map(accounts.filter((a) => a.on && a.whole !== false).map((a) => [a.key, a]));
  const mine = lines.filter((l) => on.has(l.key));
  if (!mine.length || !hasMoney(store)) return plan;
  const said = (l: StoredLine) => asBankLine(l, (on.get(l.key) as FedAccount).label);
  const notes = movementsOf(store);
  const byRef = new Map(notes.filter((n) => n.fm.bank_ref).map((n) => [String(n.fm.bank_ref), n]));
  const tied = new Set(lines.map((l) => l.movement).filter((x) => x !== null));

  let open = mine.filter((l) => !l.movement && !l.skip);
  // Its own movement, from before «Banco» was made again.
  open = open.filter((line) => {
    const n = byRef.get(line.ref);
    if (n) plan.link.push({ line, movement: n.id });
    return !n;
  });
  // The statements' movements. Lines from before `from` take part too: each takes its own, and leaves none to another's.
  const elsewhere = notes.filter(
    (n) => n.fm.bank_ref && !String(n.fm.bank_ref).startsWith(READ_REF) && !tied.has(n.id),
  );
  const same = sameElsewhere(open.map(said), elsewhere);
  for (const [i, movement] of same) plan.link.push({ line: open[i] as StoredLine, movement });
  open = open.filter((l, i) => !same.has(i) && l.booked >= (on.get(l.key) as FedAccount).from);
  open.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.ref < b.ref ? -1 : 1));

  // What he noted, closed already or not: a month of an account with no statements may be closed with no line.
  const noted = notes.filter(
    (n) => !n.fm.bank_ref && n.fm.account !== "efectivo" && !tied.has(n.id),
  );
  const byId = new Map(noted.map((n) => [n.id, n]));
  const { joined, unclear } = joinCandidates(open.map(said), noted);
  open.forEach((line, i) => {
    const note = joined.get(i);
    const candidates = unclear.get(i);
    if (note !== undefined) plan.join.push({ line, note: byId.get(note) as MoneyNote });
    else if (candidates) plan.doubtful.push({ line, candidates });
    else plan.create.push({ line });
  });
  otherName(plan, notes, [...on.values()]);

  // Noted by hand once the bank's was in: the same rules, against what Boni made alone.
  const taken = new Set([...joined.values(), ...[...unclear.values()].flat()]);
  const left = noted.filter((n) => !taken.has(n.id) && n.fm.status === "pendiente");
  if (left.length) {
    const live = new Map(notes.map((n) => [n.id, n]));
    const made = mine.filter((l) => {
      const n = l.movement ? live.get(l.movement) : undefined;
      return !l.apart && n?.fm.status === "pendiente" && n.fm.bank_ref === l.ref;
    });
    const again = joinCandidates(made.map(said), left);
    const pairs: [number, string | undefined][] = [
      ...again.joined,
      ...[...again.unclear].map(([i, c]) => [i, c[0]] as [number, string | undefined]),
    ];
    const used = new Set<string>();
    for (const [i, note] of pairs) {
      const line = made[i] as StoredLine;
      if (!note || used.has(note) || !madeHere(store, line.movement as string)) continue;
      used.add(note);
      plan.repeated.push({ line, note });
    }
  }
  // The same line's twice: undone, entered again, and the first one brought back from the trash.
  const byLine = new Map(mine.filter((l) => l.movement && !l.apart).map((l) => [l.ref, l]));
  for (const n of notes) {
    const line = byLine.get(String(n.fm.bank_ref ?? ""));
    if (line && line.movement !== n.id) plan.repeated.push({ line, note: n.id });
  }
  return plan;
}

export interface Entered {
  linked: number;
  joined: number;
  created: number;
}

/** What he says of one line: it is that movement, it is a new one, or it is not to be entered. */
export type Say =
  | { movement: string }
  | { new: true }
  | { skip: boolean }
  /** What looked repeated is two things: it is asked no more. */
  | { apart: true };

const code = label("own", "sensitive", [{ kind: "code", id: DEVICE }]);
const meta = (run: string, by?: By) => ({
  actor: "import" as const,
  device: DEVICE,
  run,
  ...(by ? { by } : {}),
});

/**
 * Ties a line to the movement `f` makes or changes, in the same run; first, and outside it, that Boni entered it once
 * (`tried`).
 */
function tie(store: UserStore, line: StoredLine, run: string, f: () => string) {
  if (!line.tried) store.update(line.id, { [F.tried]: { value: true, label: code } }, MINE);
  const movement = f();
  store.update(line.id, { [F.movement]: { value: movement, label: code } }, meta(run));
}

/** The lines whose movement is in already are tied to it: nothing of his changes, so it waits for nobody. */
export function tieKnown(store: UserStore, type: string, accounts: readonly FedAccount[]): number {
  return store.batch(() => {
    const { link } = planLines(store, storedLines(store, type), accounts);
    for (const { line, movement } of link)
      store.update(line.id, { [F.movement]: { value: movement, label: code } }, MINE);
    return link.length;
  });
}

const source = { kind: "bank" as const, id: DEVICE };
function createFrom(
  store: UserStore,
  ln: BankLine,
  o: { rules: Rule[]; today: string; run: string; by?: By },
): string {
  const rule = ruleOf(o.rules, ln);
  const { movement } = newMovement(ln, rule, o.today);
  const type = moneyIn(store).movements as string;
  const { category, ...rest } = movement.values;
  // A list of his has no option for «not known»: the category is left empty for him.
  const list = moneyColumn(store.schema(), type, "category")?.type === "select";
  const said = {
    ...rest,
    ...(list && category === UNKNOWN ? {} : { category }),
  } as ByName["values"];
  const values = bankColumns(store, type, said, meta(o.run, o.by));
  const column = (name: string) => moneyColumn(store.schema(), type, name)?.id ?? name;
  return createByName(store, type, { ...movement, values }, DEVICE, {
    from: {
      integrity: "imported",
      source,
      // A name his rule gives is his; the bank's is someone else's text.
      words: [column("bank_text"), ...(rule?.[1] ? [] : [column("merchant"), TITLE])],
    },
    run: o.run,
    ...(o.by ? { by: o.by } : {}),
  });
}
function joinTo(
  store: UserStore,
  note: MoneyNote,
  ln: BankLine,
  o: { rules: Rule[]; run: string; by?: By },
): string {
  const rule = ruleOf(o.rules, ln);
  const m = meta(o.run, o.by);
  const l = (integrity: "imported" | "external") => (f: FieldDef | null) =>
    label(integrity, f?.sensitivity ?? "sensitive", [source]);
  const { bank_text, merchant, ...rest } = joinedProps(note, ln, rule);
  const words = { bank_text: bank_text ?? null, ...(merchant && !rule?.[1] ? { merchant } : {}) };
  const his = { ...rest, ...(merchant && rule?.[1] ? { merchant } : {}) };
  const type = moneyIn(store).movements as string;
  store.update(
    note.id,
    {
      ...propWrites(store, type, bankColumns(store, type, his, m), l("imported"), m),
      ...propWrites(store, type, bankColumns(store, type, words, m), l("external"), m),
    },
    m,
  );
  return note.id;
}

/** Whether Boni may enter it by itself: not what he undid, nor what lost the movement it had. */
export const entersAlone = (l: StoredLine): boolean => !l.tried && !l.again;

/**
 * Enters the lines that wait, all or nothing, as one run: its Undo takes the movements back and leaves the lines waiting.
 * `alone`: Boni does it by itself, and leaves out the ones it entered once and he undid.
 */
export function enterLines(
  store: UserStore,
  type: string,
  accounts: readonly FedAccount[],
  o: { rules: Rule[]; today: string; run: string; by?: By; alone?: boolean },
): Entered {
  return store.batch(() => {
    if (bankType(store, type)) mendBankType(store, type);
    const linked = tieKnown(store, type, accounts);
    const plan = planLines(store, storedLines(store, type), accounts);
    const labels = new Map(accounts.map((a) => [a.key, a.label]));
    const said = (l: StoredLine) => asBankLine(l, labels.get(l.key) as string);
    const may = (l: StoredLine) => !o.alone || entersAlone(l);
    const done: Entered = { linked, joined: 0, created: 0 };
    for (const { line, note } of plan.join) {
      if (!may(line)) continue;
      tie(store, line, o.run, () => joinTo(store, note, said(line), o));
      done.joined++;
    }
    for (const { line } of plan.create) {
      if (!may(line)) continue;
      tie(store, line, o.run, () => createFrom(store, said(line), o));
      done.created++;
    }
    return done;
  });
}

/** Why what he said of a line cannot be: it, or the movement, is no longer as he saw it. */
export class LineError extends Error {
  readonly code: "not-found" | "settled";
  constructor(c: "not-found" | "settled") {
    super(c);
    this.code = c;
  }
}

/** What he said of one line, done. */
export function settleLine(
  store: UserStore,
  type: string,
  accounts: readonly FedAccount[],
  id: string,
  say: Say,
  o: { rules: Rule[]; today: string; run: string; by?: By },
): void {
  store.batch(() => {
    if (bankType(store, type)) mendBankType(store, type);
    const lines = storedLines(store, type);
    const line = lines.find((l) => l.id === id);
    const account = accounts.find((a) => a.key === line?.key);
    if (!line || !account || !hasMoney(store)) throw new LineError("not-found");
    if ("skip" in say) {
      if (line.movement) throw new LineError("settled");
      store.update(line.id, { [F.skip]: { value: say.skip, label: code } }, meta(o.run));
      return;
    }
    if ("apart" in say) {
      const twice = planLines(store, lines, accounts).repeated.some((r) => r.line.id === line.id);
      if (!twice) throw new LineError("settled");
      store.update(line.id, { [F.apart]: { value: true, label: code } }, meta(o.run));
      return;
    }
    const ln = asBankLine(line, account.label);
    // He said in another place that it is not to be entered.
    if (line.skip) throw new LineError("settled");
    if ("new" in say) {
      if (line.movement) throw new LineError("settled");
      tie(store, line, o.run, () => createFrom(store, ln, o));
      return;
    }
    const note = movementsOf(store).find((n) => n.id === say.movement);
    if (!note) throw new LineError("not-found");
    if (line.movement && note.fm.bank_ref === line.ref && note.id !== line.movement) {
      // Its movement twice: the one Boni made and nobody touched goes to the trash.
      const mine = madeHere(store, line.movement);
      store.remove(mine ? line.movement : note.id, meta(o.run, o.by));
      if (mine)
        store.update(line.id, { [F.movement]: { value: note.id, label: code } }, meta(o.run));
      return;
    }
    if (note.fm.bank_ref) {
      // A statement brought it, under another name of the account: the line is that one, and it stays as it is.
      const free = !String(note.fm.bank_ref).startsWith(READ_REF) && !line.movement;
      if (!free || lines.some((l) => l.movement === note.id)) throw new LineError("settled");
      store.update(line.id, { [F.movement]: { value: note.id, label: code } }, meta(o.run));
      return;
    }
    if (line.movement) {
      // Boni's own, made before he noted it: his stays, with the bank's reference; the other goes to the trash.
      const plan = planLines(store, lines, accounts);
      if (!plan.repeated.some((r) => r.line.id === line.id)) throw new LineError("settled");
      store.remove(line.movement, meta(o.run, o.by));
    }
    tie(store, line, o.run, () => joinTo(store, note, ln, o));
  });
}

/** He calls an account otherwise: the lines still waiting say so. */
export function relabelLines(store: UserStore, type: string, key: string, name: string): void {
  store.batch(() => {
    for (const l of storedLines(store, type))
      if (l.key === key && !l.movement)
        store.update(l.id, { [F.account]: { value: name, label: code } }, MINE);
  });
}

/** The day after the last movement of the account that a statement brought; null when none did. */
export function afterImported(store: UserStore, account: string): string | null {
  if (!hasMoney(store)) return null;
  let last = "";
  for (const n of movementsOf(store)) {
    const d = String(n.fm.date ?? "");
    const ref = String(n.fm.bank_ref ?? "");
    if (accountOf(n.fm.account) !== accountOf(account) || !ref || ref.startsWith(READ_REF))
      continue;
    if (d > last) last = d;
  }
  const day = isoToDay(last);
  return day === null ? null : dayToIso(day + 1);
}
