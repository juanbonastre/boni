/**
 * A month closed by talking with Boni (task 89, D-152): what the month has, what is left to say of each movement with the
 * answers it may have. The rules of the reconciliation are its own (reconcile.ts, bankLines.ts): here is only what its
 * report left to be done by hand. What his answers write: monthWrites.ts; the agent's actions over both: monthActions.ts.
 */
import { createHash } from "node:crypto";
import { civilFromDays, isoToDay, type Locale, monthNames } from "@boni/calendar";
import { branch, join, type Label, label, sameName } from "@boni/entities";
import { closedToAi, languageOf, type UserStore } from "@boni/store";
import { currencyCode, EURO } from "@boni/views";
import { fieldNamed } from "../byName.ts";
import { dec, share } from "../v1/decimal.ts";
import { bankFeed, bankState } from "./bankState.ts";
import { moneyNotes, titleOf, withState } from "./book.ts";
import { categoryIds } from "./collections.ts";
import { bookOf, moneyColumn, moneyIn } from "./places.ts";
import { accountOf, type MoneyNote, type Need, owingOf, UNKNOWN } from "./reconcile.ts";
import { kindsOf, planBring, planCloseOf, type ToBring } from "./service.ts";
import type { BankLine } from "./statements.ts";
import { storeFiles } from "./storeFiles.ts";

/** The answers offered for one question. */
const MOST_ANSWERS = 8;
/** The categories offered: as many as the chat's card takes, since one left out can only be made again there. */
const MOST_CATEGORIES = 20;
/** The questions of one look: what is left is asked the next time. */
const MOST_ASKS = 5;
/** A shop gives back within this many days, for a purchase to be offered as what an income returns. */
const REFUND_DAYS = 120;

/** What he keeps from the models of what a month is closed with: the money, or what the bank gave; null when nothing. */
export function moneyKept(store: UserStore): "money" | "bank" | null {
  const levels = store.aiAccess();
  const kept = (t: string | null | undefined) =>
    !!t && (closedToAi(levels[t]) || levels[t] === "opaque");
  if (bookOf(store).some(kept)) return "money";
  return kept(bankFeed(store)?.type) ? "bank" : null;
}
/** The collections of the people he shares with: a movement's and a debt's. */
export function peopleTypes(store: UserStore): string[] {
  const { movements, debts } = moneyIn(store);
  const of = (type: string | null, name: string) => {
    const f = fieldNamed(store.schema().types[type ?? ""]?.fields ?? [], name);
    const target = f?.type === "relation" ? f.relation?.target : undefined;
    return target ? [target] : [];
  };
  return [...new Set([...of(movements, "people"), ...of(debts, "person")])];
}
/** Whether a month can be closed by talking here: he has his movements in Boni, and the models may see them. */
export const closesMonths = (store: UserStore): boolean =>
  moneyIn(store).movements !== null && !moneyKept(store);

/** Why something said of a month cannot be done; the chat's words for each are the app's. */
export class MonthError extends Error {
  readonly code: "not-found" | "settled" | "bad-answer" | "changed" | "foreign";
  constructor(code: MonthError["code"]) {
    super(code);
    this.code = code;
  }
}

// ------------------------------------------------------------------ words

const WORDS = {
  es: {
    needs: {
      category: "sin categoría",
      line: "sin su línea del banco",
      share: "falta tu parte",
      debts: "falta apuntar lo que te deben",
      repays: "falta decir qué devuelve",
      gone: "devuelve algo que ya no está",
    } satisfies Record<Need["what"], string>,
    which: "¿En qué categoría va?",
    whichOf: (n: number) => `¿En qué categoría van estos ${n}?`,
    returns: "¿Te devuelven algo con esto? Si no, ¿en qué categoría va?",
    shared: "¿Cómo lo repartís?",
    line: "El banco trae esto y no sé cuál es. ¿Es alguno de estos?",
    twice: "Lo apuntaste tú y también lo trajo el banco. ¿Son el mismo?",
    equal: (mine: string) => `A partes iguales: tu parte, ${mine}`,
    noted: (owed: string) => `Como está apuntado: te deben ${owed}`,
    invite: "Invito yo: nadie me debe nada",
    apart: "No, son dos distintos",
    fresh: "Es otro: apúntalo nuevo",
    skip: "No lo apuntes",
  },
  en: {
    needs: {
      category: "no category",
      line: "no line of the bank for it",
      share: "your share is missing",
      debts: "what you are owed is not noted",
      repays: "what it pays back is not said",
      gone: "it pays back something that is gone",
    } satisfies Record<Need["what"], string>,
    which: "Which category is it?",
    whichOf: (n: number) => `Which category are these ${n}?`,
    returns: "Is this paying something back? If not, which category is it?",
    shared: "How do you split it?",
    line: "The bank brings this and I can't tell which one it is. Is it any of these?",
    twice: "You noted it and the bank brought it too. Are they the same?",
    equal: (mine: string) => `In equal parts: yours, ${mine}`,
    noted: (owed: string) => `As it is noted: you are owed ${owed}`,
    invite: "It's on me: nobody owes me anything",
    apart: "No, they are two different ones",
    fresh: "It's another one: add it as new",
    skip: "Don't add it",
  },
};
const wordsOf = (store: UserStore) => WORDS[languageOf(store) === "en" ? "en" : "es"];

export const moneySaid = (amount: number, currency: unknown, lang: Locale): string => {
  const code = currencyCode(currency) || EURO;
  const as = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true };
  const f = new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", as);
  const text = f.format(Math.abs(amount));
  const sign = amount < 0 ? "−" : "";
  if (code !== EURO) return `${sign}${text} ${code}`;
  return lang === "en" ? `${sign}€${text}` : `${sign}${text} €`;
};
/** «3 nov», with no year: a month is closed in its own. */
const daySaid = (iso: unknown, lang: Locale): string => {
  const day = isoToDay(String(iso ?? ""));
  if (day === null) return "";
  const { m, d } = civilFromDays(day);
  return `${d} ${(monthNames(lang, "short")[m - 1] ?? "").toLowerCase()}`;
};
const dayLong = (iso: string, lang: Locale): string => {
  const { m, d } = civilFromDays(isoToDay(iso) ?? 0);
  const month = monthNames(lang, "long")[m - 1] ?? "";
  return lang === "es" ? `${d} de ${month.toLowerCase()}` : `${d} ${month}`;
};
export const monthSaid = (month: string, lang: Locale): string => {
  const [y, m] = month.split("-");
  const name = monthNames(lang, "long")[Number(m) - 1] ?? "";
  return lang === "es" ? `${name.toLowerCase()} de ${y}` : `${name} ${y}`;
};
export const said = (parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" · ");
export const amountOf = (n: MoneyNote) => Number(n.fm.amount ?? 0);

// ------------------------------------------------------------------ what a month has

/** A text the code made of his records, with where its words came from. */
export interface Said {
  text: string;
  label: Label;
}
/** An answer he may give: a record of his (`record`), or the code's own word for something else (`id`). */
export type Answer = { record: string } | { id: string; title: Said };
/** One thing to ask him, whole: his answer's id is what `settleMovements` or `settleBankLine` takes. */
export interface Question {
  what: "category" | "repays" | "share" | "line";
  /** The movements it is about, or the line of the bank. */
  ids: string[];
  /** How they were when it was asked (`seenOf`): an answer to something else is not written. */
  seen: string;
  title: Said;
  ask: Said;
  may: Answer[];
}
export interface MonthFacts {
  /** The code's text, in his language: what the month has and what is left. */
  summary: string;
  ready: number;
  /** How many closing it may reach at most: the pending ones, and what a doubtful line may still make. */
  pending: number;
  toBring: number;
  /** The pending movements that are not ready, with why. */
  left: { id: string; type: string; title: Said; needs: string }[];
  asks: Question[];
  lines: Question[];
}

/** What comes in: new movements, and the ones he had noted that gain their line of the bank. */
export const bringing = (b: ToBring) => ({
  fresh: (b.banco?.create.length ?? 0) + b.statements.creates.length,
  noted: (b.banco?.join.length ?? 0) + b.statements.edits.length,
});
/** What the card says of it: how many, the first of them and what they add up to. */
export function broughtList(b: ToBring, lang: Locale): string {
  const all = [
    ...(b.banco?.create ?? []).map(({ line }) => ({ ...line, name: line.party || line.text })),
    ...b.statements.creates.map(({ movement: { title, values: v } }) => ({
      amount: Number(v.amount ?? 0),
      currency: String(v.currency ?? ""),
      name: String(v.merchant ?? "") || title,
    })),
  ];
  const { fresh, noted } = bringing(b);
  const sums = new Map<string, { amount: number; currency: string }>();
  for (const x of all) {
    const currency = currencyCode(x.currency) || EURO;
    const key = `${currency} ${x.amount < 0}`;
    const was = sums.get(key)?.amount ?? 0;
    sums.set(key, { amount: was + x.amount, currency });
  }
  const es = lang === "es";
  const first = all
    .slice(0, SHOWN)
    .map((x) => `${x.name} ${moneySaid(x.amount, x.currency, lang)}`);
  if (all.length > SHOWN)
    first.push(es ? `y ${all.length - SHOWN} más` : `and ${all.length - SHOWN} more`);
  const total = [...sums.values()]
    .map(({ amount, currency }) => {
      const way = amount < 0 ? (es ? "salen" : "out") : es ? "entran" : "in";
      return `${way} ${moneySaid(Math.abs(amount), currency, lang)}`;
    })
    .join(", ");
  return [
    broughtSaid(fresh, noted, lang),
    first.join(", "),
    all.length > 1 && `${es ? "En total" : "In all"}, ${total}`,
  ]
    .filter(Boolean)
    .join(". ");
}
/** How many of what comes in the card names. */
const SHOWN = 5;
const CODE = label("own", "sensitive", [{ kind: "code", id: "conciliacion" }]);
/** A text of the bank: someone else's words. */
const BANK = label("external", "sensitive", [{ kind: "code", id: "conciliacion" }], true);
const mine = (text: string): Said => ({ text, label: CODE });

/** The movements and debts by id, each said in a line. */
export function reader(store: UserStore) {
  const lang: Locale = languageOf(store) === "en" ? "en" : "es";
  const notes = moneyNotes(store, { deleted: false });
  const movements = withState(store, notes.movements());
  const debts = notes.debts();
  const byId = new Map([...movements, ...debts].map((n) => [n.id, n]));
  /** What it is: his own words for it, or the shop's when the bank brought it. */
  const nameOf = (n: MoneyNote) =>
    n.fm.source === "manual" || !n.fm.bank_ref
      ? n.title
      : String(n.fm.merchant ?? "") || n.title || String(n.fm.bank_text ?? "");
  const labelled = (text: string, ids: readonly string[]): Said => ({
    text,
    label: join(
      CODE,
      ...ids.flatMap((id) => Object.values(store.get(id, { body: false })?.labels ?? {})),
    ),
  });
  const movement = (n: MoneyNote) =>
    said([
      daySaid(n.fm.date, lang),
      moneySaid(amountOf(n), n.fm.currency, lang),
      nameOf(n),
      String(n.fm.account ?? ""),
    ]);
  /** A movement, or a debt by who owes it and for what. */
  const titled = (id: string): Said => {
    const n = byId.get(id);
    if (!n) return mine("");
    if (!debts.includes(n)) return labelled(movement(n), [id]);
    const who = one(n.fm.person);
    const of = one(n.fm.movement);
    const from = of ? byId.get(of) : undefined;
    return labelled(
      said([
        who ? titleOf(store, who) : n.title,
        moneySaid(amountOf(n), EURO, lang),
        from && nameOf(from),
        daySaid(from?.fm.date ?? n.fm.date, lang),
      ]),
      [id, ...(who ? [who] : []), ...(from ? [from.id] : [])],
    );
  };
  return { lang, movements, debts, byId, nameOf, labelled, titled };
}
export const one = (v: unknown): string | null => {
  const x = Array.isArray(v) ? v[0] : v;
  return typeof x === "string" && x ? x : null;
};

/** What an answer goes by, as it is now: these movements and what others owe of them. Its words go nowhere. */
export function seenOf(r: Reader, ids: readonly string[]): string {
  const of = ids.map((id) => {
    const fm = r.byId.get(id)?.fm ?? {};
    const owed = r.debts
      .filter((d) => one(d.fm.movement) === id)
      .map((d) => [d.id, d.fm.amount, d.fm.person]);
    const { date, amount, currency, category, my_share, settles, people, invited, status } = fm;
    return [id, date, amount, currency, category, my_share, settles, people, invited, status, owed];
  });
  return printOf(of);
}
const printOf = (x: unknown) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
/** What an income may be paying back, as it was when offered. What the same turn writes meanwhile is not in it. */
export function offerOf(r: Reader, id: string): string {
  const fm = r.byId.get(id)?.fm ?? {};
  return printOf([id, fm.amount, fm.currency, fm.person, fm.direction]);
}

/** What waits of one month: what would come in of it, and the lines he is to say. */
export function waitsOf(store: UserStore, r: Reader, month: string, today: string) {
  const bring = planBring(store, storeFiles(store), today);
  const at = (date: unknown) => String(date ?? "").startsWith(month);
  const joins = bring.statements.edits.filter((x) => at(r.byId.get(x.id)?.fm.date));
  const news = bring.statements.creates.filter((x) => at(x.movement.values.date));
  const lines = [...(bring.banco?.create ?? []), ...(bring.banco?.join ?? [])];
  return {
    bring: joins.length + news.length + lines.filter((x) => at(x.line.date)).length,
    lines: lineQuestions(store, r, bring, month).length,
  };
}

/** The month as it is now, nothing written. `file`: a statement of his that is not in its folder yet, by its row. */
export function monthFacts(
  store: UserStore,
  o: { month: string; today: string; file?: string },
): MonthFacts {
  const w = wordsOf(store);
  const bring = planBring(store, storeFiles(store, o.file), o.today);
  const plan = planCloseOf(store, o.month);
  const r = reader(store);
  const dayOf = (id: string) => String(r.byId.get(id)?.fm.date ?? "");
  const blocked = [...plan.blocked].sort((a, b) => (dayOf(a.id) < dayOf(b.id) ? -1 : 1));
  const { fresh, noted } = bringing(bring);
  const left = blocked.flatMap(({ id, needs }) => {
    const e = store.get(id, { body: false })?.entity;
    const type = e && store.schema().types[e.type]?.key;
    return type
      ? [{ id, type, title: r.titled(id), needs: needs.map((x) => w.needs[x.what]).join(", ") }]
      : [];
  });
  const lines = lineQuestions(store, r, bring, o.month);
  const closed = r.movements.filter(
    (n) => n.fm.status === "conciliado" && String(n.fm.date ?? "").startsWith(o.month),
  ).length;
  return {
    summary: summaryOf(store, r, o.month, { plan, bring, closed, lines: lines.length }),
    ready: plan.ready.length,
    pending: plan.ready.length + plan.blocked.length + lines.length,
    toBring: fresh + noted,
    left,
    asks: movementQuestions(store, r, blocked).slice(0, MOST_ASKS),
    lines,
  };
}

/** What a line of the bank is asked with now; null once it waits for nothing. */
export function lineAsked(
  store: UserStore,
  id: string,
  today: string,
  file?: string,
): Question | null {
  const bring = planBring(store, storeFiles(store, file), today);
  return lineQuestions(store, reader(store), bring, "").find((q) => q.ids[0] === id) ?? null;
}

export type Reader = ReturnType<typeof reader>;
type Blocked = ReturnType<typeof planCloseOf>["blocked"];

/** What to ask of the movements that are not ready: purchases of the same shop together, each income by itself. */
function movementQuestions(store: UserStore, r: Reader, blocked: Blocked): Question[] {
  const w = wordsOf(store);
  const groups = new Map<string, MoneyNote[]>();
  const out: Question[] = [];
  const categories = categoryIdeas(store, r);
  const offered = new Set<string>();
  /** A category to choose: his row, or the option of his list, which is its name. */
  const option = (x: string): Answer =>
    store.get(x, { body: false }) ? { record: x } : { id: x, title: mine(x) };
  const named = (x: string): Answer =>
    store.get(x, { body: false })
      ? { id: x, title: r.labelled(titleOf(store, x), [x]) }
      : { id: x, title: mine(x) };
  for (const { id, needs } of blocked) {
    const n = r.byId.get(id);
    if (!n) continue;
    const has = (what: Need["what"]) => needs.some((x) => x.what === what);
    const amount = amountOf(n);
    if (amount > 0 && (has("category") || has("repays") || has("gone"))) {
      const may = returnable(store, r, n);
      if (may.length) {
        // One thing is paid back once: two incomes it could be of are asked one at a time.
        if (!may.some((x) => offered.has(x))) {
          for (const x of may) offered.add(x);
          out.push({
            what: "repays",
            ids: [id],
            seen: [seenOf(r, [id]), ...may.map((x) => offerOf(r, x))].join("."),
            title: r.titled(id),
            ask: asked(w.returns, r.titled(id)),
            may: [
              ...may.map((x): Answer => ({ id: x, title: r.titled(x) })),
              // Or it is an income as any other.
              ...categories(n)
                .slice(0, MOST_CATEGORIES - may.length)
                .map(named),
            ],
          });
        }
        continue;
      }
    }
    if (has("category") || has("repays") || (amount > 0 && has("gone"))) {
      const shop = amount < 0 ? String(n.fm.merchant ?? "").trim() : "";
      const key = shop ? `shop ${shop.toLowerCase()}` : id;
      groups.set(key, [...(groups.get(key) ?? []), n]);
    } else if (has("share") || has("debts")) {
      const may = shares(store, r, n);
      if (may.length)
        out.push({
          what: "share",
          ids: [id],
          seen: seenOf(r, [id]),
          title: r.titled(id),
          ask: asked(w.shared, r.titled(id)),
          may,
        });
    }
  }
  const byShop = [...groups.values()].flatMap((all): Question[] => {
    const [first] = all as [MoneyNote];
    const may = categories(first);
    if (!may.length) return [];
    const ids = all.map((n) => n.id);
    const title =
      all.length === 1
        ? r.titled(first.id)
        : r.labelled(
            said([
              String(first.fm.merchant),
              ...all.slice(0, 4).map((n) => moneySaid(amountOf(n), n.fm.currency, r.lang)),
              all.length > 4 && "…",
            ]),
            ids,
          );
    return [
      {
        what: "category",
        ids,
        seen: seenOf(r, ids),
        title,
        ask: asked(all.length === 1 ? w.which : w.whichOf(all.length), title),
        may: may.map(option),
      },
    ];
  });
  // The one that settles most first.
  return [...byShop, ...out].sort((a, b) => b.ids.length - a.ids.length);
}
const asked = (question: string, about: Said): Said => ({
  text: `${question}\n${about.text}`,
  label: about.label,
});

/** The categories to offer for a movement: what he used for that shop first, then what he uses most for its sign. */
function categoryIdeas(store: UserStore, r: Reader): (n: MoneyNote) => string[] {
  const byName = categoryIds(store);
  const known = (n: MoneyNote) => {
    const c = String(n.fm.category ?? "");
    return c && c !== UNKNOWN && byName.has(c) ? c : null;
  };
  const kindOf = kindsOf(store);
  const most = (notes: readonly MoneyNote[]) => {
    const count = new Map<string, number>();
    for (const n of notes) {
      const c = known(n);
      if (c) count.set(c, (count.get(c) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
  };
  /** An income in one of spending pays something back, which is another question. */
  const fits = (spent: boolean) => (c: string) => spent || kindOf(c, 1) !== "gasto";
  const shopOf = (n: MoneyNote) => String(n.fm.merchant ?? "").trim();
  const usual = new Map(
    [true, false].map((spent) => [
      spent,
      [
        ...most(r.movements.filter((n) => amountOf(n) < 0 === spent)).filter(fits(spent)),
        // An account that has hardly any movement yet still has its categories.
        ...[...byName.keys()].filter(
          (c) => c !== UNKNOWN && kindOf(c, spent ? -1 : 1) === (spent ? "gasto" : "ingreso"),
        ),
      ],
    ]),
  );
  return (n) => {
    const shop = shopOf(n);
    const spent = amountOf(n) < 0;
    const before = shop
      ? most(
          r.movements.filter((x) => amountOf(x) < 0 === spent && sameName(shopOf(x), shop)),
        ).filter(fits(spent))
      : [];
    return [...new Set([...before, ...(usual.get(spent) ?? [])])]
      .slice(0, MOST_CATEGORIES)
      .map((c) => byName.get(c) as string);
  };
}

/** What an income may be paying back: what somebody owes him, or a purchase, of that same amount. */
function returnable(store: UserStore, r: Reader, n: MoneyNote): string[] {
  const same = (a: number) => Math.abs(Math.abs(a) - amountOf(n)) < 0.005;
  const euros = currencyCode(n.fm.currency) === EURO || !n.fm.currency;
  // A column that points to one collection alone takes no record of another.
  const places = moneyIn(store);
  const settles = moneyColumn(store.schema(), places.movements ?? "", "settles");
  if (!settles) return [];
  const to = settles.type === "relation" ? settles.relation?.target : undefined;
  const takes = (type: string | null) =>
    !!type && (!to || branch(store.schema(), to).includes(type));
  const owed = r.debts.filter(
    (d) =>
      euros &&
      takes(places.debts) &&
      d.fm.status === "pendiente" &&
      (d.fm.direction ?? "me-deben") === "me-deben" &&
      same(amountOf(d)),
  );
  const kindOf = kindsOf(store);
  const back = new Set(r.movements.map((x) => one(x.fm.settles)));
  const day = isoToDay(String(n.fm.date ?? ""));
  const bought = r.movements.filter((x) => {
    const d = isoToDay(String(x.fm.date ?? ""));
    return (
      takes(places.movements) &&
      amountOf(x) < 0 &&
      same(amountOf(x)) &&
      currencyCode(x.fm.currency) === currencyCode(n.fm.currency) &&
      kindOf(String(x.fm.category ?? "")) === "gasto" &&
      !back.has(x.id) &&
      day !== null &&
      d !== null &&
      d <= day &&
      day - d <= REFUND_DAYS
    );
  });
  // The latest first: what is paid back is seldom old.
  const latest = (a: MoneyNote, b: MoneyNote) => (String(a.fm.date) < String(b.fm.date) ? 1 : -1);
  return [...owed, ...bought.sort(latest)].slice(0, MOST_ANSWERS - 1).map((x) => x.id);
}

const moneyHas = (store: UserStore, name: string) =>
  !!moneyColumn(store.schema(), moneyIn(store).movements ?? "", name);
/** How a shared purchase may be split: as he noted it, equally, or all on him. */
function shares(store: UserStore, r: Reader, n: MoneyNote): Answer[] {
  const w = wordsOf(store);
  if (!inEuros(n)) return [];
  const say = (x: number) => moneySaid(x / 100, EURO, r.lang);
  const out: Answer[] = [];
  const s = splitOf(r, n);
  if (s.noted !== null) out.push({ id: "noted", title: mine(w.noted(say(s.all - s.noted))) });
  else if (s.equal !== null) out.push({ id: "equal", title: mine(w.equal(say(s.equal))) });
  // What they owe is noted already: he did not pay it all himself.
  if (!s.known && moneyHas(store, "invited")) out.push({ id: "invite", title: mine(w.invite) });
  return out;
}
/**
 * How a shared purchase stands, in cents: what it cost, what is noted that others owe of it, who owes and has nothing
 * noted, and his part as it is noted or split equally; null where what is noted does not fit it.
 */
export function splitOf(r: Reader, n: MoneyNote) {
  const cents = (x: number) => Math.round(x * 100);
  const all = cents(-amountOf(n));
  const debts = r.debts.filter((d) => one(d.fm.movement) === n.id);
  const known = debts.reduce((sum, d) => sum + cents(amountOf(d)), 0);
  const has = new Set(debts.map((d) => one(d.fm.person)));
  const owing = owingOf(n.fm).filter((p) => !has.has(p));
  /** Whether that part of his leaves each one who has nothing noted something to owe, and nothing over. */
  const fits = (his: number) => {
    const rest = all - his - known;
    return his >= 0 && (owing.length ? rest >= owing.length : rest === 0);
  };
  const part = n.fm.my_share;
  const noted =
    typeof part === "number" ? cents(part) : debts.length && !owing.length ? all - known : null;
  const equal = cents(equalShare(n));
  // A cent apart is what is left over of the division.
  const each = cents(equalShare(n, 0));
  const even = debts.every((d) => Math.abs(cents(amountOf(d)) - each) <= 1);
  return {
    all,
    known,
    owing,
    fits,
    noted: noted !== null && fits(noted) ? noted : null,
    equal: typeof part !== "number" && even && fits(equal) ? equal : null,
  };
}
export const inEuros = (n: MoneyNote) => !n.fm.currency || currencyCode(n.fm.currency) === EURO;
export const listOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x)).filter(Boolean);
/** His part of a purchase when it is split equally, the invited ones on him; with 0, one person's part. */
export function equalShare(n: MoneyNote, invited?: number): number {
  const people = listOf(n.fm.people).length;
  const s = share(dec(amountOf(n).toFixed(2)), people, invited ?? people - owingOf(n.fm).length);
  return Number(s.n) / 10 ** s.scale;
}

/** The lines of the bank that wait for him, of that month («»: of any): which of his movements each one is, or none. */
function lineQuestions(store: UserStore, r: Reader, b: ToBring, month: string): Question[] {
  const w = wordsOf(store);
  const about = (
    ln: Pick<BankLine, "date" | "amount" | "currency" | "party" | "text">,
    account: string,
  ) => ({
    text: said([
      daySaid(ln.date, r.lang),
      moneySaid(ln.amount, ln.currency, r.lang),
      ln.party || ln.text,
      account,
    ]),
    label: BANK,
  });
  const accounts = new Map(bankFeed(store)?.accounts.map((a) => [a.key, a.label]));
  const question = (id: string, title: Said, ask: string, notes: string[], rest: Answer[]) => ({
    what: "line" as const,
    ids: [id],
    seen: "",
    title,
    ask: asked(ask, title),
    may: [
      // As he noted them, never by their ids: two of one moment would change places from one time to another.
      ...r.movements
        .filter((n) => notes.includes(n.id))
        .slice(0, MOST_ANSWERS)
        .map((n): Answer => ({ id: n.id, title: r.titled(n.id) })),
      ...rest,
    ],
  });
  const fresh = { id: "new", title: mine(w.fresh) };
  const all = [
    ...(b.banco?.doubtful ?? []).map(({ line, candidates }) => ({
      date: line.date,
      q: question(line.id, about(line, accounts.get(line.key) ?? ""), w.line, candidates, [
        fresh,
        { id: "skip", title: mine(w.skip) },
      ]),
    })),
    ...b.statements.unclear.map(({ line, candidates }) => ({
      date: line.date,
      q: question(line.ref, about(line, line.account), w.line, candidates, [fresh]),
    })),
    ...(b.banco?.repeated ?? []).map(({ line, note }) => ({
      date: line.date,
      q: question(
        line.id,
        about(line, accounts.get(line.key) ?? ""),
        w.twice,
        [note],
        [{ id: "none", title: mine(w.apart) }],
      ),
    })),
  ];
  return all.filter((x) => x.date.startsWith(month)).map((x) => x.q);
}

function summaryOf(
  store: UserStore,
  r: Reader,
  month: string,
  o: {
    plan: ReturnType<typeof planCloseOf>;
    bring: ToBring;
    closed: number;
    lines: number;
  },
): string {
  const es = r.lang === "es";
  const { plan, closed } = o;
  const { fresh, noted } = bringing(o.bring);
  const ready = plan.ready.length;
  const left = plan.blocked.length;
  const all = ready + left + closed;
  const name = monthSaid(month, r.lang);
  const out: string[] = [];
  if (!all) out.push(es ? `En ${name} no hay movimientos.` : `There are no movements in ${name}.`);
  else {
    const parts = es
      ? [
          closed && `${closed} ya ${closed === 1 ? "cerrado" : "cerrados"}`,
          ready && `${ready} ${ready === 1 ? "listo" : "listos"} para cerrar`,
          left && `${left} a falta de algo`,
        ]
      : [
          closed && `${closed} already closed`,
          ready && `${ready} ready to close`,
          left && `${left} with something missing`,
        ];
    out.push(
      `${es ? `En ${name} hay ${all} ${all === 1 ? "movimiento" : "movimientos"}` : `${name} has ${all} ${all === 1 ? "movement" : "movements"}`}: ${parts.filter(Boolean).join(", ")}.`,
    );
  }
  if (fresh + noted)
    out.push(
      es
        ? `Del banco ${fresh + noted === 1 ? "falta 1 por apuntar" : `faltan ${fresh + noted} por apuntar`}: ${broughtSaid(fresh, noted, r.lang)}.`
        : `From the bank, ${fresh + noted} to bring in: ${broughtSaid(fresh, noted, r.lang)}.`,
    );
  if (o.lines)
    out.push(
      es
        ? `Hay ${o.lines} ${o.lines === 1 ? "línea dudosa" : "líneas dudosas"} del banco.`
        : `${o.lines} ${o.lines === 1 ? "line" : "lines"} of the bank in doubt.`,
    );
  const reach = [...reachOf(store, o.bring)].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (reach.length) {
    const list = reach.map(([a, d]) => `${a}, ${dayLong(d, r.lang)}`).join("; ");
    out.push(
      es
        ? `Lo que sé del banco llega hasta: ${list}.`
        : `What I know of the bank goes up to: ${list}.`,
    );
  }
  const unread = o.bring.statements.unread.length;
  if (unread)
    out.push(
      es
        ? `${unread === 1 ? "Hay 1 extracto que no puedo leer" : `Hay ${unread} extractos que no puedo leer`}.`
        : `${unread} ${unread === 1 ? "statement" : "statements"} I can't read.`,
    );
  return out.join("\n");
}
/** «12 nuevos y 3 que ya habías apuntado». */
export function broughtSaid(fresh: number, noted: number, lang: Locale): string {
  return (
    lang === "es"
      ? [
          fresh && `${fresh} ${fresh === 1 ? "nuevo" : "nuevos"}`,
          noted && `${noted} que ya ${noted === 1 ? "tenías apuntado" : "tenías apuntados"}`,
        ]
      : [fresh && `${fresh} new`, noted && `${noted} you had already noted`]
  )
    .filter(Boolean)
    .join(lang === "es" ? " y " : " and ");
}
/** Up to which day each account's lines are known, by the statements and by what Boni reads. */
function reachOf(store: UserStore, b: ToBring): Map<string, string> {
  const out = new Map([...b.statements.covers].map(([a, c]) => [a, c.upTo]));
  for (const a of b.banco ? bankState(store).accounts : []) {
    if (!a.on || !a.upTo) continue;
    const name = [...out.keys()].find((x) => accountOf(x) === accountOf(a.label)) ?? a.label;
    if ((out.get(name) ?? "") < a.upTo) out.set(name, a.upTo);
  }
  return out;
}
