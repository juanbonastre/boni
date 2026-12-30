/**
 * The mail «Leer correo» could not finish reading for a passing reason, read again by itself (docs/automatizaciones.md
 * §5.17, AU-253; tasks 229 and 253). A failed run takes its mail off the queue; these say nothing of the mail and pass:
 *
 * - `room`: its «Preguntar» had to ask and 20 runs already waited for his answer. Read again once one is answered or
 *   expires, however long that takes: with room, it asks.
 * - `cap`: the day's cap of model calls was reached in the middle of the run. Read again with the next day's calls.
 * - `answer`: nothing of the model's answer could be used, it was cut off, it could not be read, or the model would not
 *   answer about this mail. Read again an hour
 *   later, then two. One judged by the check of before task 345, which refused an answer whole for one bad thing in it,
 *   is read once more even if its tries were spent (`judgedBefore`).
 * - `down`: no model could be asked: the provider was down or the network cut, its key refused, no credit, the month's
 *   budget spent, no model chosen. No mail is read until `downUntil`: five minutes after the first that found it so, then
 *   ten, up to an hour. The mail that found it goes to the end of the queue, so that one is not in the way of the rest.
 * - `cut`: the server stopped in the middle of the run, or it could not go on after his answer (a collection of its
 *   version deleted meanwhile). Read again at the first check, by the version published then.
 *
 * `cap`, `answer` and `cut` are tried three times in all, then left as failed: a mail that always fails cannot spend
 * calls for ever, nor one that stops the server do it for ever (its cuts are counted apart from the tries of a mail that
 * failed otherwise before). A `down` counts as a try only when a model answered some run since the last one: while
 * nothing does, every mail waits, whatever runs asked no model (a sender's rule skipped its mail) end meanwhile. A run his hand started is none of the tries
 * («Reintentar» past the cap makes no call and fails at once), nor is one from before he asked for the mail to be read again («Volver a leer», `from`). Which mails those are is read from the runs themselves (the last run of a mail, of the last 30 days),
 * never kept beside them: a mail read since by any way («Reintentar», «Otra vez», «Volver a leer») is no longer one,
 * a run that failed after waiting for an answer is, and so are the ones that failed before this file existed.
 *
 * What is read again never takes the calls of new mail: it goes after the queue, and no mail is started again once
 * the day's readings again have made 50 of the 150 calls.
 *
 * A run that ended by `room` is no failure for him: nothing went wrong, and nothing is his to do but answer. Its state
 * stays `failed` (that is how it is read again) and `held` says beside it that its mail waits (task 242).
 */

import { BAD_ANSWER } from "@boni/agent";
import { ASK_LIMITS, DAY_MS, type StepError } from "@boni/automations";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { MAIL_FLOW } from "../boniIds.ts";
import { mailHooksOf, refusalCode, stepErrorCode } from "./boni.ts";
import { mailCallsOf } from "./mailCap.ts";

export const AGAIN = {
  tries: 3,
  days: 30,
  waitMs: 3_600_000,
  /** The wait after the first run that found no model to ask; each one after it doubles it, up to `waitMs`. */
  downMs: 300_000,
  callsPerDay: 50,
} as const;

/**
 * Why a mail was not finished, by the code its run failed with: why a model's call was not answered (`refusalCode`,
 * the same for a Boni piece and for an AI step he added), else `stepErrorCode`. Any other failure is final.
 */
const WHY: Readonly<Record<string, UnreadWhy>> = {
  "ask.waiting": "room",
  "daily-cap": "cap",
  [BAD_ANSWER]: "answer",
  "model-not-json": "answer",
  "model-bad-body": "answer",
  "model-max-tokens": "answer",
  "model-refusal": "answer",
  "ai.reply": "answer",
  timeout: "down",
  budget: "down",
  "no-model": "down",
  "no-key": "down",
  "model-timeout": "down",
  "model-network": "down",
  "model-rate-limit": "down",
  "model-overloaded": "down",
  "model-server-error": "down",
  "model-forbidden": "down",
};
/** The same whoever's key it was (ai.ts `whoseKey`), and a provider's own fault by its status. */
const DOWN =
  /^model-(?:(?:bad-key|no-credit|spend-limit)(?:-account|-server)?|http-5\d\d(?:-.*)?)$/;
const whyOf = (error: string | null): UnreadWhy | undefined => {
  const e = parsed(error) as unknown as StepError | null;
  if (!e) return undefined;
  // In no step: it could not start, or could not go on after his answer (the version it ran is not valid any more).
  if ((e as { step?: unknown }).step === null) return "cut";
  const code = refusalCode(e) ?? stepErrorCode(e);
  return WHY[code] ?? (DOWN.test(code) ? "down" : undefined);
};

/**
 * Whether an answer was refused by the check of before task 345, which kept no reason: the one of now may take what is
 * good in it.
 */
const judgedBefore = (error: string | null): boolean => {
  const e = parsed(error) as unknown as StepError | null;
  // Only of Boni's pieces: an AI step he added keeps no reason either way, and would be read for ever.
  return !!e && !e.ai && refusalCode(e) === BAD_ANSWER && !e.failure?.detail?.why;
};

export type UnreadWhy = "room" | "cap" | "answer" | "down" | "cut";

export interface UnreadMail {
  mail: string;
  why: UnreadWhy;
  /** How many of its runs that started alone failed by anything but `room` since it was last read well. */
  tries: number;
  /** How many of its runs a restart cut since a failure of another kind, which is still why it is not read. */
  cuts: number;
  /** When its last run was asked. */
  at: number;
  /** From when it may be read again. */
  after: number;
}

const parsed = (json: string | null): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(json ?? "null") as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * The mails whose last run of `automation` failed for a passing reason in the last 30 days and that have tries left,
 * the one that failed first before. No failure before `from` counts as a try.
 */
export const unreadMails = (
  store: UserStore,
  automation: string,
  now: number,
  from = 0,
): UnreadMail[] => lookBack(store, automation, now, from).mails;

/** Until when no mail is read, the last runs having found no model to ask; 0 once one answered. */
export const downUntil = (store: UserStore, automation: string, now: number): number =>
  lookBack(store, automation, now, 0).down;

function lookBack(
  store: UserStore,
  automation: string,
  now: number,
  from: number,
): { mails: UnreadMail[]; spent: UnreadMail[]; down: number } {
  const since = now - AGAIN.days * DAY_MS;
  // Nothing failed or was cut: no run is read (each check of the mailbox asks this).
  if (!store.journal.automationUnfinished(automation, since))
    return { mails: [], spent: [], down: 0 };
  const last = new Map<string, UnreadMail>();
  // Read from twice as far as a mail is still tried, so its first tries are counted until its last one is too old:
  // counted from the same day, a mail left as failed would get tries again as the first ones left the 30 days.
  // How many runs in a row, up to the last, found no model to ask, and until when the next one waits.
  let downs = 0;
  let down = 0;
  for (const r of store.journal.automationRunsSince(automation, since - AGAIN.days * DAY_MS)) {
    const mail = parsed(r.fields)?.id;
    if (typeof mail !== "string") continue;
    const before = last.get(mail);
    const tries = before?.tries ?? 0;
    const cut = r.state === "interrupted";
    // One a restart cut read nothing: a mail that waited for room, the cap or a model still does.
    if (cut && before && before.why !== "cut") {
      if (r.startedBy === "schedule" && r.at >= from) before.cuts++;
      continue;
    }
    // In the order they were asked, so what stays is each mail's last run.
    last.delete(mail);
    const why = cut ? "cut" : r.state === "failed" ? whyOf(r.error) : undefined;
    const at = r.ended ?? r.at;
    const wasDown = downs > 0;
    if (why === "down") {
      down = at + Math.min(AGAIN.waitMs, AGAIN.downMs * 2 ** Math.min(downs, 9));
      downs++;
    } else if (downs && !cut && store.journal.modelAnswered(r.id)) downs = down = 0;
    if (!why) continue;
    const alone = r.startedBy === "schedule" && r.retryOf === null;
    const counts = why !== "room" && !(why === "down" && wasDown) && alone && r.at >= from;
    const spent = counts ? tries + 1 : tries;
    const n = judgedBefore(r.error) ? Math.min(spent, AGAIN.tries - 1) : spent;
    const after = why === "answer" ? at + Math.max(1, n) * AGAIN.waitMs : 0;
    last.set(mail, { mail, why, tries: n, cuts: before?.cuts ?? 0, at: r.at, after });
  }
  const mails: UnreadMail[] = [];
  const spent: UnreadMail[] = [];
  for (const m of last.values()) {
    if (m.at < since) continue;
    const left = m.cuts < AGAIN.tries && (m.why === "room" || m.tries < AGAIN.tries);
    (left ? mails : spent).push(m);
  }
  return { mails, spent, down };
}

/**
 * What becomes of the mail of a run of «Leer correo» that has just failed or was cut: `lost`, its tries are spent,
 * whatever the last of them failed by, and it is left unread; `again`, the model's answer about it was of no use and it
 * is read again by itself. Null for any other run.
 */
export function mailLeft(store: UserStore, r: RunKept, now: number): "again" | "lost" | null {
  if (r.automation !== MAIL_FLOW || r.test) return null;
  if (r.state !== "failed" && r.state !== "interrupted") return null;
  const mail = parsed(r.fields)?.id;
  if (typeof mail !== "string") return null;
  const { mails, spent } = lookBack(store, MAIL_FLOW, now, mailHooksOf(store)?.rereadAt?.() ?? 0);
  if (spent.some((m) => m.mail === mail)) return "lost";
  const answered = r.state === "failed" && whyOf(r.error) === "answer";
  return answered && mails.some((m) => m.mail === mail) ? "again" : null;
}

const KEY = (automation: string) => `mail-again\u0000${automation}`;

/** Whether `m` may be read again now: its time has come, there is room to ask, and today's share is not spent. */
export function mayReadAgain(
  store: UserStore,
  automation: string,
  m: UnreadMail,
  day: string,
  now: number,
): boolean {
  if (m.after > now || store.journal.spent(day, KEY(automation)) >= AGAIN.callsPerDay) return false;
  return m.why !== "room" || store.journal.automationWaiting(automation) < ASK_LIMITS.waiting;
}

/** Runs `read` and counts the model calls it made as today's readings again. */
export async function countedAgain<T>(
  store: UserStore,
  automation: string,
  day: string,
  read: () => Promise<T>,
): Promise<T> {
  const before = mailCallsOf(store, automation, day);
  try {
    return await read();
  } finally {
    const made = mailCallsOf(store, automation, day) - before;
    if (made > 0) store.journal.spend(day, KEY(automation), made);
  }
}

/** The code a «Preguntar» ends a run by when 20 already wait: the one that `WHY` calls `room`. */
export const NO_ROOM = "ask.waiting";

/**
 * What became of the mail of a run that ended by `room`: it is `waiting`, to be read again by itself, or it is `past`,
 * read again since. One given up (after 30 days, or its mail is gone) is neither: that run failed.
 */
export type Held = "waiting" | "past";

type RunKept = Pick<AutomationRunRow, "id" | "automation" | "state" | "at" | "fields" | "error"> & {
  test?: boolean;
};

/** Whether a run is one of «Leer correo» that ended by `room`. His own automations read nothing again: they failed. */
export const noRoom = (r: Omit<RunKept, "fields" | "id" | "at">): boolean =>
  r.automation === MAIL_FLOW &&
  r.state === "failed" &&
  !r.test &&
  (parsed(r.error)?.people as { code?: unknown } | undefined)?.code === NO_ROOM;

/** Whether a mail that waits is read again no more: 30 days went by, or it is in the trash or gone. */
function givenUp(store: UserStore, r: { at: number; fields: string }, now: number): boolean {
  if (r.at < now - AGAIN.days * DAY_MS) return true;
  const mail = store.get(String(parsed(r.fields)?.id));
  return !mail || mail.entity.deleted !== undefined;
}

/**
 * Of `some` runs that ended by `room`, those whose mail had no other run after them, but one a restart cut, which read
 * nothing (`unreadMails`). Looked for in the 30 days a mail is tried and no more, so a page deep in the years reads a
 * month of runs and not all that came after it.
 */
function lastOf(store: UserStore, some: readonly { id: string; at: number }[]): Set<string> {
  if (!some.length) return new Set();
  const at = some.map((r) => r.at);
  const last = new Map<string, string>();
  const [from, to] = [Math.min(...at), Math.max(...at) + AGAIN.days * DAY_MS];
  for (const r of store.journal.automationRunsSince(MAIL_FLOW, from, to)) {
    const mail = parsed(r.fields)?.id;
    if (typeof mail === "string" && r.state !== "interrupted") last.set(mail, r.id);
  }
  return new Set(last.values());
}

/** What `held` says of each run of `rows`, by its id: nothing of one that did not end by `room`. */
export function heldOf(
  store: UserStore,
  rows: readonly RunKept[],
  now = Date.now(),
): Map<string, Held> {
  const some = rows.filter(noRoom);
  const last = lastOf(store, some);
  const out = new Map<string, Held>();
  for (const r of some) {
    if (!last.has(r.id)) out.set(r.id, "past");
    else if (!givenUp(store, r, now)) out.set(r.id, "waiting");
  }
  return out;
}

/**
 * What the store leaves out of an automation's failures: the runs that ended by `room`, but those of a mail given up.
 * Nothing for any other automation.
 */
export function notFailures(
  store: UserStore,
  automation: string,
  now = Date.now(),
): { code: string; but: string[] } | undefined {
  if (automation !== MAIL_FLOW) return undefined;
  const all = store.journal.automationRunsEndedBy(MAIL_FLOW, NO_ROOM);
  const last = lastOf(store, all);
  const but = all.filter((r) => last.has(r.id) && givenUp(store, r, now)).map((r) => r.id);
  return { code: NO_ROOM, but };
}

/**
 * Whether `r` is the one to tell that mail waits: no mail waited when it ended that he was told of, nor had this one
 * told it before. One his hand started tells nothing (notices.ts), so it is not counted as told.
 */
export function firstHeld(store: UserStore, r: RunKept, now = Date.now()): boolean {
  const told = new Map<string, { at: number; fields: string }>();
  const since = now - AGAIN.days * DAY_MS;
  // `r` has just ended and runs go one at a time: every other one was before it.
  for (const x of store.journal.automationRunsSince(MAIL_FLOW, since)) {
    const mail = parsed(x.fields)?.id;
    if (x.id === r.id || typeof mail !== "string" || x.state === "interrupted") continue;
    if (!noRoom({ ...x, automation: MAIL_FLOW })) told.delete(mail);
    else if (x.startedBy === "schedule" && x.retryOf === null) told.set(mail, x);
  }
  return ![...told.values()].some((x) => !givenUp(store, x, now));
}
