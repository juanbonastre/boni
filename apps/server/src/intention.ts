/**
 * Whether Boni may interrupt him now (docs/situaciones.md §5, D-171): the one place that a call and a notice ask before
 * they sound, and what is kept of those that did not. Rules that he set and sees, never a model: his word for now, the
 * situations that a call of his may ring in, what he set for each situation, and, for calls alone, their hours and
 * whether an event is going on. The first of them that says anything decides. How many ring a day or go in an hour is
 * not asked here: each keeps its own limit (calls.ts, `Push`). Who sends is `NoticeDoor` (noticeDoor.ts).
 *
 * What others wrote may stop a call and silence a notice, never hold a notice back (`outside`). With the situations'
 * switch off nothing here says anything but the calls' hours and events, as before it.
 */
import { MS_DAY, toLocal } from "@boni/calendar";
import { LIVE, type UserStore } from "@boni/store";
import type { NoticeMore } from "./automations/waits.ts";
import { goingOn, SITUATIONS, situationNames } from "./situations.ts";

/** What a call, or a notice, does while a situation lasts, from the one that says least to the one that silences most. */
export const CALL_RULES = ["later", "notice", "no"] as const;
export const NOTICE_RULES = ["silent", "later", "no"] as const;
export type CallRule = (typeof CALL_RULES)[number];
export type NoticeRule = (typeof NOTICE_RULES)[number];
export interface Rule {
  calls?: CallRule;
  notices?: NoticeRule;
}

/** Kept by its situation's id. */
const RULES = "intention";
/** His word for now and what did not sound: out of the daily copies, which would be a record of his days (`LIVE`). */
const STATE = `${LIVE}intention`;

const HOUR = 60 * 60_000;
/** What waits is given up for silent after this long, unless who sends it says another term. */
export const HOLD_MS = 12 * HOUR;
/** How long what did not sound is kept, and how many at most. */
const KEPT_MS = 7 * MS_DAY;
export const MOST_MISSED = 200;
const TEXT = 500;
/** The furthest end of his word for now: the same hour of the next day, whatever the clocks do that night. */
export const NOW_MOST_MS = 25 * HOUR;

/** Why something did not sound, in code: the app has the words. `id`: the situation. */
export const REASONS = [
  "now",
  "situation",
  "hours",
  "event",
  // The calls' own limits, and what his phone says of itself.
  "off",
  "unreached",
  "late",
  "over",
  "outside",
  "another",
  "gap",
  "day",
  "silent",
  "in-call",
  "no-microphone",
  "no-voices",
  "no-screen",
  "other",
  // More notices than go in an hour.
  "many",
] as const;
export type Reason = (typeof REASONS)[number];
export interface Why {
  by: Reason;
  id?: string;
}
export type CallAnswer = { say: "yes" } | { say: CallRule; why: Why };
export type NoticeAnswer = { say: "yes" } | { say: NoticeRule; why: Why };

interface Now {
  mode: "quiet" | "open";
  until: number;
  at: number;
}
/** `came`: what waited was said after; `moot`: by then there was nothing left to answer, so it was not. */
export type Left = CallRule | NoticeRule | "came" | "moot";
/** Something that did not sound: `how` it was left. */
export interface Missed {
  id: string;
  at: number;
  what: "call" | "notice";
  /** A notice's, plain; of a call, the name he gave it. */
  text: string;
  how: Left;
  /** None: the situation it was by is gone. */
  why?: Why;
  about?: { automation: string; run: string };
  /** A notice held back: until when, and what it was to be sent with. */
  waits?: Waits;
}
export interface Waits {
  until: number;
  /** Nobody took it as it was let go: tried again from then. */
  next?: number;
  integrity: string;
  /** What it says, when the one in the list is another thing: the call that this notice stands for. */
  text?: string;
  where?: "desktop" | "phone";
  more: NoticeMore;
  /** It says that a step of its run asks something: answered meanwhile, there is nothing left to say. */
  asks?: string;
}
interface State {
  now?: Now;
  missed: Missed[];
}

function read<T>(store: UserStore, key: string, none: T): T {
  try {
    return { ...none, ...(JSON.parse(store.setting(key) ?? "{}") as Partial<T>) };
  } catch {
    return none;
  }
}
const rulesOf = (store: UserStore) =>
  read<{ rules: Record<string, Rule> }>(store, RULES, { rules: {} }).rules;
/** What he set for one of them. */
export const ruleOf = (store: UserStore, situation: string): Rule =>
  rulesOf(store)[situation] ?? {};
const stateOf = (store: UserStore) => read<State>(store, STATE, { missed: [] });
/** Changes what is kept, all in one go: nothing else runs between what it reads and what it writes. */
function change(store: UserStore, now: number, f: (s: State) => void): void {
  const s = stateOf(store);
  const was = JSON.stringify(s);
  f(s);
  s.missed = s.missed.filter((m) => now - m.at < KEPT_MS);
  // Over the limit, what already ended goes before what still waits to be told.
  while (s.missed.length > MOST_MISSED) {
    const i = s.missed.findIndex((m) => !m.waits);
    s.missed.splice(Math.max(i, 0), 1);
  }
  if (s.now && s.now.until <= now) delete s.now;
  const is = JSON.stringify(s);
  if (is !== was) store.setSetting(STATE, is);
}

const wordForNow = (store: UserStore, now: number): Now | undefined => {
  const n = stateOf(store).now;
  return n && now < n.until ? n : undefined;
};

/** Of what he set for the situations going on, the one that silences most; one with no rule says nothing. */
function byRule<R extends string>(
  store: UserStore,
  now: number,
  order: readonly R[],
  of: (r: Rule) => R | undefined,
  /** The most that one told by others may do. */
  most: R,
): { say: R; why: Why } | null {
  const rules = rulesOf(store);
  let say: { say: R; why: Why } | null = null;
  for (const s of goingOn(store, now)) {
    const set = of(rules[s.id] ?? {});
    if (!set) continue;
    const r = s.outside ? most : set;
    if (!say || order.indexOf(r) > order.indexOf(say.say))
      say = { say: r, why: { by: "situation", id: s.id } };
  }
  return say;
}

/**
 * Whether a notice may sound now. `must`: one of the three that never wait (something of Boni's stopped working, a bank
 * asks for its consent again, the spending reaches its limit), which at most goes with no sound.
 */
export function mayNotify(store: UserStore, now: number, must = false): NoticeAnswer {
  if (!SITUATIONS.on) return { say: "yes" };
  const word = wordForNow(store, now);
  if (word?.mode === "open") return { say: "yes" };
  const a = word
    ? { say: "later" as const, why: { by: "now" as const } }
    : byRule(store, now, NOTICE_RULES, (r) => r.notices, "silent");
  if (!a) return { say: "yes" };
  return must ? { ...a, say: "silent" } : a;
}

/** Whether his phone may ring now to ask him something. The calls' limits of quantity hold whatever this says. */
export async function mayCall(
  store: UserStore,
  o: {
    now: number;
    tz: string;
    /** «Llamar también durante…»: the situations he chose in that question. */
    during?: readonly string[] | undefined;
    /** The hours of his calls, as minutes of the day. */
    from: number;
    to: number;
    /** Whether an event is going on. One that cannot be told is: it does not ring. */
    busy: () => Promise<boolean>;
  },
): Promise<CallAnswer> {
  if (SITUATIONS.on) {
    const word = wordForNow(store, o.now);
    if (word?.mode === "open") return { say: "yes" };
    if (word) return { say: "later", why: { by: "now" } };
    if (
      o.during?.length &&
      goingOn(store, o.now).some((s) => !s.outside && !s.auto && o.during?.includes(s.id))
    )
      return { say: "yes" };
    const a = byRule(store, o.now, CALL_RULES, (r) => r.calls, "notice");
    if (a) return a;
  }
  const { minute } = toLocal(o.now, o.tz);
  if (minute < o.from || minute >= o.to) return { say: "notice", why: { by: "hours" } };
  const busy = await o.busy().catch(() => true);
  return busy ? { say: "notice", why: { by: "event" } } : { say: "yes" };
}

// ---------------------------------------------------------------- what did not sound

/**
 * Keeps one that did not sound, with why. The same one again (its id) stays as it was first told of, and takes how it was
 * left and what it waits for now. A call's own notice is that call's: it changes only whether there is one.
 */
export function noteMissed(
  store: UserStore,
  m: Omit<Missed, "at" | "text"> & { text: string },
  now: number,
): void {
  if (!SITUATIONS.on) return;
  change(store, now, (s) => {
    const was = s.missed.find((x) => x.id === m.id);
    if (was) {
      if (m.waits) was.waits = { ...m.waits, text: m.text };
      if (m.what === was.what || m.how === "no") was.how = m.how;
      // A call held back may be left for another reason; with none said, it is the one it waited by.
      if (m.what === "call" && m.why) was.why = m.why;
      return;
    }
    s.missed.push({ ...m, text: Array.from(m.text).slice(0, TEXT).join(""), at: now });
  });
}
/** It sounded in the end, or he answered it elsewhere: there is nothing to say of it. */
export function dropMissed(store: UserStore, id: string, now: number): void {
  if (store.setting(STATE)?.includes(id))
    change(store, now, (s) => {
      s.missed = s.missed.filter((m) => m.id !== id);
    });
}

export const heldOf = (store: UserStore): (Missed & { waits: Waits })[] =>
  stateOf(store).missed.filter((m): m is Missed & { waits: Waits } => !!m.waits);

/** These are tried again from `next`: also as they are about to be sent, for a server that stops halfway. */
export function tryAgain(store: UserStore, ids: readonly string[], now: number, next: number) {
  change(store, now, (s) => {
    for (const m of s.missed) if (m.waits && ids.includes(m.id)) m.waits.next = next;
  });
}
/** These wait no more, and were left `how`; `why`: when it is no longer what held them back. */
export function settle(
  store: UserStore,
  ids: readonly string[],
  now: number,
  how: "came" | "silent" | "no" | "moot",
  why?: Why,
): void {
  if (!ids.length) return;
  change(store, now, (s) => {
    for (const m of s.missed) {
      if (!m.waits || !ids.includes(m.id)) continue;
      delete m.waits;
      // Of a call, that it left a notice says it already.
      if (m.what === "notice" || how === "no" || how === "moot") m.how = how;
      if (why) m.why = why;
    }
  });
}

// ---------------------------------------------------------------- «Ajustes»

/**
 * Each tick, and as one is deleted: the rule of a situation that is gone goes with it, and what did not sound no longer
 * says that it was by it; and what is a week old is forgotten.
 */
export function tidyIntention(store: UserStore, now: number): void {
  if (!SITUATIONS.on) return;
  const there = new Set(situationNames(store).map((s) => s.id));
  const rules = rulesOf(store);
  const left = Object.fromEntries(Object.entries(rules).filter(([id]) => there.has(id)));
  if (Object.keys(left).length < Object.keys(rules).length)
    store.setSetting(RULES, JSON.stringify({ rules: left }));
  if (!store.setting(STATE)) return;
  change(store, now, (s) => {
    for (const m of s.missed) if (m.why?.id && !there.has(m.why.id)) delete m.why;
  });
}

/** As «Ajustes» shows it, the last that did not sound first: only ever to a device of his alone. */
export function intentionView(store: UserStore, now: number) {
  tidyIntention(store, now);
  const names = new Map(situationNames(store).map((s) => [s.id, s.name]));
  const word = wordForNow(store, now);
  return {
    now: word ? { mode: word.mode, until: word.until } : null,
    rules: rulesOf(store),
    missed: stateOf(store)
      .missed.map(({ why, waits, ...m }) => ({
        ...m,
        ...(why ? { why: { by: why.by, ...(why.id ? { name: names.get(why.id) } : {}) } } : {}),
        ...(waits ? { until: waits.until } : {}),
      }))
      .reverse(),
  };
}

/**
 * His word for now (`{ now }`, null takes it back), or what a situation does while it lasts (`{ situation, rule }`): only
 * what `rule` names changes, and null leaves that as if he had set nothing.
 */
export function setIntention(store: UserStore, body: unknown, now: number): "ok" | "bad" | "gone" {
  const b = (body ?? {}) as Record<string, unknown>;
  const only = (o: unknown, keys: string[]): o is Record<string, unknown> =>
    !!o && typeof o === "object" && Object.keys(o).every((k) => keys.includes(k));
  if (only(b, ["now"]) && "now" in b) {
    const n = b.now;
    if (n === null) {
      change(store, now, (s) => void delete s.now);
      return "ok";
    }
    if (!only(n, ["mode", "until"])) return "bad";
    const { mode, until } = n;
    if ((mode !== "quiet" && mode !== "open") || typeof until !== "number") return "bad";
    if (!(until > now && until <= now + NOW_MOST_MS)) return "bad";
    change(store, now, (s) => {
      s.now = { mode, until, at: now };
    });
    return "ok";
  }
  if (!only(b, ["situation", "rule"]) || typeof b.situation !== "string") return "bad";
  const { situation: id, rule } = b;
  if (!only(rule, ["calls", "notices"]) || !Object.keys(rule).length) return "bad";
  const known = { calls: CALL_RULES, notices: NOTICE_RULES } as Record<string, readonly unknown[]>;
  if (Object.entries(rule).some(([k, v]) => v !== null && !known[k]?.includes(v))) return "bad";
  if (!situationNames(store).some((s) => s.id === id)) return "gone";
  const { [id]: was, ...others } = rulesOf(store);
  const is = Object.fromEntries(Object.entries({ ...was, ...rule }).filter(([, v]) => v !== null));
  const set = Object.keys(is).length ? { ...others, [id]: is as Rule } : others;
  store.setSetting(RULES, JSON.stringify({ rules: set }));
  return "ok";
}
