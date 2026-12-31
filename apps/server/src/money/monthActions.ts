/**
 * Closing a month with the bank by talking with Boni (D-152): its actions. `money.month` looks and writes nothing;
 * bringing in what the bank gave and saying which movement a line is are his touch on a card; what he answers of a movement and
 * closing the month are changes of his turn, which Undo takes back. What the month has is worked out by code
 * (month.ts, monthWrites.ts): the model carries questions and answers by their ids, and reads no text of the bank.
 */
import {
  codeLabel,
  deepLabel,
  entityVal,
  type Json,
  leaf,
  list,
  plain,
  type ReadStore,
  rec,
  ToolError,
  type ToolRegistry,
  type Val,
} from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import { join, type Label } from "@boni/entities";
import { type By, languageOf, type OpMeta, type UserStore } from "@boni/store";
import { closedLabel } from "../automations/closed.ts";
import { rowOf } from "../fileActions.ts";
import { bankFeed } from "./bankState.ts";
import { titleOf } from "./book.ts";
import {
  type Answer,
  broughtList,
  closesMonths,
  lineAsked,
  MonthError,
  monthFacts,
  monthSaid,
  peopleTypes,
  type Question,
  type Said,
} from "./month.ts";
import {
  bringIn,
  closeMonthOf,
  isStatement,
  type Settle,
  settleBankLine,
  settleMovements,
} from "./monthWrites.ts";
import { bookOf, moneyIn } from "./places.ts";
import { planBring } from "./service.ts";
import { storeFiles } from "./storeFiles.ts";

/** Not offered to the planner while there is no money to close here (agent.ts `idle`). */
export const MONEY_ACTIONS = [
  "money.month",
  "money.bring",
  "money.line",
  "money.settle",
  "money.close",
] as const;

/** What the server gives these actions for a run (`ToolDef.service` "money"). */
export interface MoneyService {
  store: UserStore;
  tz: string;
  now: () => number;
  meta: OpMeta & { actor: "agent"; run: string };
  by?: By;
}
const serviceOf = (s: unknown): MoneyService => {
  if (!s || typeof s !== "object" || !("tz" in s) || !("meta" in s))
    throw new ToolError("not-available");
  const m = s as MoneyService;
  if (!closesMonths(m.store)) throw new ToolError("not-available");
  return m;
};
const writingOf = (s: MoneyService) => ({
  meta: s.meta,
  today: dayToIso(todayIn(s.tz, s.now())),
  ...(s.by ? { by: s.by } : {}),
});

const code: Label = { ...codeLabel("money"), sensitivity: "sensitive" };
/**
 * Whether something this goes through is kept from the models (a rule, a field, one record): then nothing of what it says
 * is for them, not even how many there are (D-133).
 */
function hides(store: UserStore, seen: ReadStore): boolean {
  const all = { deep: true, body: false };
  return [
    ...bookOf(store),
    moneyIn(store).categories,
    ...peopleTypes(store),
    bankFeed(store)?.type,
  ].some((t) => {
    if (!t || !store.schema().types[t]) return false;
    const rows = seen.list(t, all);
    return (
      rows.length !== store.list(t, all).length ||
      rows.some((s) => Object.values(s.labels).some((l) => l.noModel))
    );
  });
}
/** The labels of what one call gives: as they are, or closed to the models. */
const labels = (store: UserStore, seen: ReadStore) =>
  hides(store, seen) ? closedLabel : (l: Label) => l;

const textOf = (v: Val | undefined): string | null => {
  const x = v ? plain(v) : null;
  if (x === null || x === "") return null;
  if (typeof x !== "string") throw new ToolError("bad-argument");
  return x;
};
const needed = (v: Val | undefined): string => {
  const x = textOf(v);
  if (x === null) throw new ToolError("bad-argument");
  return x;
};
const countOf = (v: Val | undefined): number => {
  const x = v ? plain(v) : null;
  if (typeof x !== "number" || !Number.isInteger(x) || x < 0) throw new ToolError("bad-argument");
  return x;
};
const monthOf = (v: Val | undefined): string => {
  const m = needed(v);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ToolError("bad-month");
  return m;
};
const idsOf = (v: Val | undefined): string[] => {
  const x = v ? plain(v) : null;
  const all = Array.isArray(x) ? x : [x];
  if (!all.length || all.some((i) => typeof i !== "string" || !i))
    throw new ToolError("bad-argument");
  return [...new Set(all as string[])];
};
/** A statement he dropped or points at: not in its folder yet. */
const fileOf = (s: MoneyService, v: Val | undefined): { file?: string } => {
  if (!v || plain(v) === null) return {};
  const file = rowOf(v);
  if (!isStatement(s.store, file)) throw new ToolError("not-a-statement");
  return { file };
};
/** Its own refusals, as the turn's words for them (the app's). */
function saying<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof MonthError) throw new ToolError(`money-${e.code}`);
    throw e;
  }
}

const file = {
  role: "target",
  describe:
    'a statement he drops or points at, as "screen" gave it, whole; the same in each one that takes it',
} as const;

/** What the screen gives of the file he points at, but its title: his card names it by that. */
const OF_FILE = ["kind", "id", "type", "file", "at"].map((k) => `file.${k}`);

export function withMoneyActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "money.month",
    icon: "Landmark",
    effect: "read",
    area: "data",
    service: "money",
    wide: true,
    mixed: true,
    title: "Mirar cómo va un mes",
    describe: `Closing a month of his money with the bank starts here («cierra noviembre», «concilia el mes», «¿qué me falta para cerrar el mes?»): how it stands and what is left. Gives summary (a text to show whole), ready, pending and to_bring (counts), left (records with title and needs), asks and lines (questions the code wrote: n, id, what, seen, ask, may). To close it, one plan with these steps: a = money.month. b = money.bring, "when" $a.to_bring. m = money.month again. q0 = ask, control "choice", "when" $m.asks[0].n, prompt $m.asks[0].ask, options $m.asks[0].may; s0 = money.settle, "when" $m.asks[0].n, id $m.asks[0].id, what $m.asks[0].what, to $q0.id, seen $m.asks[0].seen; and so on, q1 and s1 with asks[1] up to q4 and s4 with asks[4]. ql = ask, control "choice", "when" $m.lines[0].n, prompt $m.lines[0].ask, options $m.lines[0].may; l = money.line, "when" $m.lines[0].n, line $m.lines[0].id, is $ql.id. c = money.close, pending $m.pending. Then a text reply with $c.summary. An answer goes by its .id and "when" by its .n: the whole one ($q0, $m.lines[0]) is refused. Asked only how it goes: this one, its summary and a list of left (fields title,needs)`,
    args: {
      month: {
        role: "value",
        required: true,
        describe: "YYYY-MM; the last whole one if he says none",
      },
      file,
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const as = labels(s.store, c.store);
      const f = monthFacts(s.store, {
        month: monthOf(a.month),
        today: writingOf(s).today,
        ...fileOf(s, a.file),
      });
      const own = as(code);
      const say = (x: Said) => leaf(x.text, as(x.label));
      const num = (n: number) => leaf(n, own);
      const answer = (x: Answer): Val | null => {
        if ("id" in x) return rec({ id: leaf(x.id, own), title: say(x.title) }, own);
        const row = c.store.get(x.record);
        return row ? entityVal(row, c.store.schema().types[row.entity.type]) : null;
      };
      const question = (q: Question) =>
        rec(
          {
            n: num(q.ids.length),
            id: leaf((q.ids.length === 1 ? q.ids[0] : q.ids) as Json, own),
            what: leaf(q.what, own),
            seen: leaf(q.seen, own),
            ask: say(q.ask),
            may: list(
              q.may.flatMap((x) => answer(x) ?? []),
              own,
            ),
          },
          own,
        );
      return rec(
        {
          summary: leaf(f.summary, own),
          ready: num(f.ready),
          pending: num(f.pending),
          to_bring: num(f.toBring),
          left: list(
            f.left.map((x) =>
              rec(
                {
                  id: leaf(x.id, own),
                  type: leaf(x.type, own),
                  title: say(x.title),
                  needs: leaf(x.needs, own),
                },
                own,
              ),
            ),
            own,
          ),
          asks: list(f.asks.map(question), own),
          lines: list(f.lines.map(question), own),
        },
        own,
      );
    },
  });
  r.register({
    name: "money.bring",
    icon: "ArrowDownToLine",
    undo: ["run"],
    effect: "touch",
    area: "data",
    service: "money",
    title: "Apuntar lo del banco",
    describe:
      "Bring into his movements what the bank gave (the statements he keeps, and what Boni reads by itself): new ones are made, the ones he had noted gain their line. He confirms it on a card",
    args: {
      lines: { role: "value", required: true, describe: "to_bring, as money.month gave it" },
      file,
    },
    hide: OF_FILE,
    names(c, a) {
      const s = serviceOf(c.service);
      const more = fileOf(s, a.file).file;
      const coming = planBring(s.store, storeFiles(s.store, more), writingOf(s).today);
      return { lines: broughtList(coming, languageOf(s.store) === "en" ? "en" : "es") };
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const own = labels(s.store, c.store)(code);
      const done = saying(() => bringIn(s.store, { ...writingOf(s), ...fileOf(s, a.file) }));
      return rec({ made: leaf(done.fresh, own), joined: leaf(done.noted, own) }, own);
    },
  });
  r.register({
    name: "money.line",
    icon: "Link",
    undo: ["run"],
    effect: "touch",
    area: "data",
    service: "money",
    title: "Decir qué es una línea del banco",
    describe:
      "Say which movement a doubtful line of the bank is, that it is a new one or that it is not to be added. He confirms it on a card",
    args: {
      line: { role: "value", required: true, describe: "the id of one of money.month's lines" },
      is: { role: "value", required: true, describe: "the id of the answer he chose for it" },
      file,
    },
    hide: OF_FILE,
    names(c, a) {
      const s = serviceOf(c.service);
      const q = lineAsked(s.store, needed(a.line), writingOf(s).today, fileOf(s, a.file).file);
      const chosen = q?.may.find((x) => "id" in x && x.id === textOf(a.is));
      return {
        ...(q ? { line: q.title.text } : {}),
        ...(chosen && "title" in chosen ? { is: chosen.title.text } : {}),
      };
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const own = labels(s.store, c.store)(code);
      saying(() =>
        settleBankLine(s.store, needed(a.line), needed(a.is), {
          ...writingOf(s),
          ...fileOf(s, a.file),
        }),
      );
      return rec({ done: leaf(true, own) }, own);
    },
  });
  r.register({
    name: "money.settle",
    icon: "Tags",
    undo: ["run"],
    effect: "write",
    area: "data",
    service: "money",
    title: "Completar un movimiento",
    describe:
      'Write what he says of a pending movement (or several) so it can be closed. what "category": to is the category\'s id or name; "repays": to is the id of the debt or the purchase that income pays back; "share": to is "equal", "noted", "invite" (nobody owes him) or his own part as a number: the others\' debts are noted by it. Only what he answered or said, never your guess',
    args: {
      id: { role: "entity", required: true, describe: "the movement's id, or a list of them" },
      what: { role: "value", required: true, describe: '"category", "repays" or "share"' },
      to: { role: "value", required: true, describe: "his answer: the id of the one he chose" },
      seen: { role: "value", describe: "the question's seen, as money.month gave it" },
    },
    // His card, past twenty at once: which ones and what he chose, by its name.
    hide: ["what", "seen"],
    names(c, a) {
      const to = textOf(a.to);
      const said: Record<string, string> = {};
      if (to && c.store.get(to)) said.to = titleOf(serviceOf(c.service).store, to);
      return said;
    },
    rows: (a) => {
      const x = a.id ? plain(a.id) : null;
      return Array.isArray(x) ? x.length : 1;
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const own = labels(s.store, c.store)(code);
      const what = needed(a.what);
      const to = a.to ? plain(a.to) : null;
      if (what !== "category" && what !== "repays" && what !== "share")
        throw new ToolError("bad-argument");
      if (typeof to !== "string" && !(what === "share" && typeof to === "number"))
        throw new ToolError("bad-argument");
      // Words of a statement are no answer of his: only an id he was offered, or what he said. The ones marked as from
      // outside wait for his «Sí» in the Bandeja (P4).
      if (deepLabel(a.to as Val).integrity === "imported") throw new ToolError("money-bad-answer");
      const seen = textOf(a.seen);
      const ids = idsOf(a.id);
      // One the models may not see is not there for them.
      if (ids.some((id) => !c.store.get(id))) throw new ToolError("not-found");
      const from = join(extra, deepLabel(a.to as Val));
      const n = saying(() =>
        settleMovements(s.store, ids, { what, to } as Settle, from, {
          ...writingOf(s),
          ...(seen === null ? {} : { seen }),
        }),
      );
      return rec({ done: leaf(n, own) }, own);
    },
  });
  r.register({
    name: "money.close",
    icon: "CheckCheck",
    undo: ["run"],
    effect: "write",
    area: "data",
    service: "money",
    title: "Cerrar un mes",
    describe:
      "Mark as reconciled the movements of a month that lack nothing; the rest stay pending. Gives summary (a text to show whole: how many, what is left, who owes him) and closed",
    args: {
      month: { role: "value", required: true, describe: "YYYY-MM" },
      pending: { role: "limit", required: true, describe: "pending, as money.month gave it last" },
    },
    names(c, a) {
      const s = serviceOf(c.service);
      return { month: monthSaid(monthOf(a.month), languageOf(s.store) === "en" ? "en" : "es") };
    },
    // At most: those that still lack something stay as they are.
    rows: (a) => {
      const x = a.pending ? plain(a.pending) : null;
      return typeof x === "number" && x > 0 ? x : 1;
    },
    run(c, a) {
      const s = serviceOf(c.service);
      const as = labels(s.store, c.store);
      const own = as(code);
      const { summary, closed } = saying(() =>
        closeMonthOf(s.store, monthOf(a.month), { ...writingOf(s), atMost: countOf(a.pending) }),
      );
      return rec(
        { summary: leaf(summary.text, as(summary.label)), closed: leaf(closed, own) },
        own,
      );
    },
  });
  return r;
}
