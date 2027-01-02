// How many times a day each part of Boni is used (task 445, D-199; docs/servidor.md, «Qué partes se usan»): what the apps count, kept in the account's own store, and what the store already knew of the chat and the automations. Names of Boni's code and numbers only.
import { STARTED_BY } from "@boni/automations";
import { dayToIso, MS_DAY, todayIn } from "@boni/calendar";
import type { UserStore } from "@boni/store";
import {
  DAILY_PARTS,
  isUsePart,
  USE_DAYS_LATE,
  USE_MOST,
  USE_PARTS,
  type UsePart,
} from "@boni/views";
import { ACTIONS } from "./actions.ts";
import { boniOwn } from "./automations/boni.ts";
import { usesSent } from "./usesSent.ts";

/** How far back the use is said, and how many of the last days are said one by one. */
export const USE_DAYS = 90;
export const USE_DAYS_ONE_BY_ONE = 14;
/** Where the store keeps them: the counts by day it has for the day's limits, under keys of their own. */
const PREFIX = "use:";

/** Counts a use of a part, today in the server's zone: for what only the server sees. */
export function usedHere(store: UserStore, part: UsePart, now: number, zone: string): void {
  add(store, dayToIso(todayIn(zone, now)), part, 1);
}

function add(store: UserStore, day: string, part: UsePart, n: number) {
  const key = `${PREFIX}${part}`;
  if (!DAILY_PARTS.has(part)) store.journal.spend(day, key, n);
  else if (!store.journal.spent(day, key)) store.journal.spend(day, key, 1);
}

/**
 * Keeps what an app counted (`usesSent`), by the civil day of its device; false when it is not that. Only the parts of
 * the list are ever written.
 */
export function takeUses(store: UserStore, body: unknown, now: number, zone: string): boolean {
  const sent = usesSent(body);
  if (!sent) return false;
  const today = todayIn(zone, now);
  const kept = sent.filter(({ at }) => at <= today + 1 && at >= today - USE_DAYS_LATE);
  if (kept.length)
    store.batch(() => {
      for (const { day, part, n } of kept) add(store, day, part, Math.min(n, USE_MOST));
    });
  return true;
}

/** A part and its use in the last `USE_DAYS`: how many times, on how many days, and the last of them. */
export interface PartUse {
  part: string;
  times: number;
  days: number;
  last: string;
}
export interface PartsUsed {
  days: number;
  /** The first day an app counted that it was opened: before it only the server counted; null: none yet (an app of before). */
  since: string | null;
  /** The most used first. */
  parts: PartUse[];
  /** Of `USE_PARTS`, those nobody used in these days. */
  never: UsePart[];
  /** The last days with something, the newest first. */
  byDay: { day: string; parts: Record<string, number> }[];
}

const HIS = new Set<string>(STARTED_BY);

export function partsUsed(store: UserStore, now: number, zone: string): PartsUsed {
  const today = todayIn(zone, now);
  const first = dayToIso(today - USE_DAYS + 1);
  const from = now - USE_DAYS * MS_DAY;
  const byDay = new Map<string, Record<string, number>>();
  const put = (day: string, part: string, n: number) => {
    if (day < first) return;
    const of = byDay.get(day) ?? {};
    of[part] = (of[part] ?? 0) + n;
    byDay.set(day, of);
  };
  const dayOfQ = new Map<number, string>();
  const dayOf = (q: number) => {
    let day = dayOfQ.get(q);
    if (day === undefined) {
      day = dayToIso(todayIn(zone, q * 15 * 60_000));
      dayOfQ.set(q, day);
    }
    return day;
  };
  const told = store.journal.countedUnder(PREFIX, first);
  for (const r of told.rows) if (isUsePart(r.key)) put(r.day, r.key, r.n);
  const { runs, automations } = store.journal.runsBegun(from);
  for (const r of runs) put(dayOf(r.q), r.origin === "turn" ? "chat.turn" : "inbox.accepted", r.n);
  // Boni's own run by themselves, every few minutes: apart from the person's.
  for (const r of automations)
    if (boniOwn(r.by)) put(dayOf(r.q), "automation.boni", r.n);
    else if (HIS.has(r.startedBy)) put(dayOf(r.q), `automation.${r.startedBy}`, r.n);
  for (const r of store.audit.toolCalls(from)) {
    // A name that is not one of Boni's actions (a package's function) is somebody's words.
    if (r.who === "turn" && ACTIONS.get(r.tool)) put(dayOf(r.q), `chat.${r.tool}`, r.n);
    else if (r.who === "assistant")
      put(dayOf(r.q), `assistant.${r.tool.slice("mcp.".length)}`, r.n);
  }
  const days = [...byDay].sort(([a], [b]) => (a < b ? 1 : -1));
  const parts = new Map<string, PartUse>();
  for (const [day, of] of days)
    for (const [part, n] of Object.entries(of)) {
      const p = parts.get(part);
      if (p) {
        p.times += n;
        p.days++;
      } else parts.set(part, { part, times: n, days: 1, last: day });
    }
  return {
    days: USE_DAYS,
    since: store.journal.countedUnder(`${PREFIX}app.`, first).since,
    parts: [...parts.values()].sort((a, b) => b.times - a.times || (a.part < b.part ? -1 : 1)),
    never: USE_PARTS.filter((p) => !parts.has(p)),
    byDay: days
      .filter(([day]) => day >= dayToIso(today - USE_DAYS_ONE_BY_ONE + 1))
      .map(([day, of]) => ({ day, parts: of })),
  };
}

/** The same without what would say that Boni records where he is (D-99): an automation that a situation of his starts. */
export function partsToldToModels(u: PartsUsed): PartsUsed {
  const hidden = "automation.situation";
  return {
    ...u,
    parts: u.parts.filter((p) => p.part !== hidden),
    byDay: u.byDay.flatMap(({ day, parts: { [hidden]: _, ...parts } }) =>
      Object.keys(parts).length ? [{ day, parts }] : [],
    ),
  };
}

/** The routes that are a use of a part by themselves, seen by the server alone. */
export const ROUTES_USED: Readonly<Record<string, UsePart>> = {
  "POST /api/apply": "calendar.change",
  "GET /api/shared/:owner/:type/rows": "share.guest",
};
/** What the phone's widgets ask by themselves, the app closed, saying so (`widget=1`): a day, or a view he saved. */
export const WIDGET_ROUTES: ReadonlySet<string> = new Set([
  "GET /api/data/today",
  "GET /api/data/types/:type/views/:view",
]);
