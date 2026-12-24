/**
 * The mail «Leer correo» could not finish reading for a passing reason, read again by itself (docs/automatizaciones.md
 * §5.17, AU-253; task 229). A failed run takes its mail off the queue; three failures say nothing of the mail and pass:
 *
 * - `room`: its «Preguntar» had to ask and 20 runs already waited for his answer. Read again once one is answered or
 *   expires, however long that takes: with room, it asks.
 * - `cap`: the day's cap of model calls was reached in the middle of the run. Read again with the next day's calls.
 * - `answer`: the model's answer did not fit or could not be read. Read again an hour later, then two.
 *
 * `cap` and `answer` are tried three times in all, then left as failed: a mail that always fails cannot spend calls
 * for ever. A run his hand started is none of the three («Reintentar» past the cap makes no call and fails at once),
 * nor is one from before he asked for the mail to be read again («Volver a leer», `from`). Which mails those are is read from the runs themselves (the last run of a mail, of the last 30 days),
 * never kept beside them: a mail read since by any way («Reintentar», «Otra vez», «Volver a leer») is no longer one,
 * a run that failed after waiting for an answer is, and so are the ones that failed before this file existed.
 *
 * What is read again never takes the calls of new mail: it goes after the queue, and no mail is started again once
 * the day's readings again have made 50 of the 150 calls.
 *
 * A run that ended by `room` is no failure for him: nothing went wrong, and nothing is his to do but answer. Its state
 * stays `failed` (that is how it is read again) and `held` says beside it that its mail waits (task 242).
 */

import { ASK_LIMITS, DAY_MS, type StepError } from "@boni/automations";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { MAIL_FLOW } from "../flows.ts";
import { refusalCode, stepErrorCode } from "./boni.ts";
import { mailCallsOf } from "./mailCap.ts";

export const AGAIN = { tries: 3, days: 30, waitMs: 3_600_000, callsPerDay: 50 } as const;

/**
 * Why a mail was not finished, by the code its run failed with: why a model's call was not answered (`refusalCode`,
 * the same for a Boni piece and for an AI step he added), else `stepErrorCode`. Any other failure is final.
 */
const WHY: Readonly<Record<string, "room" | "cap" | "answer">> = {
  "ask.waiting": "room",
  "daily-cap": "cap",
  "model-bad-answer": "answer",
  "model-not-json": "answer",
  "model-bad-body": "answer",
  "ai.reply": "answer",
};
const whyOf = (error: string | null) => {
  const e = parsed(error) as unknown as StepError | null;
  return e ? WHY[refusalCode(e) ?? stepErrorCode(e)] : undefined;
};

export interface UnreadMail {
  mail: string;
  why: "room" | "cap" | "answer";
  /** How many of its runs that started alone failed by `cap` or `answer` since it was last read well. */
  tries: number;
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
export function unreadMails(
  store: UserStore,
  automation: string,
  now: number,
  from = 0,
): UnreadMail[] {
  const since = now - AGAIN.days * DAY_MS;
  // Nothing failed: no run is read (each check of the mailbox asks this).
  if (!store.journal.automationFailedIn(automation, since, Number.MAX_SAFE_INTEGER)) return [];
  const last = new Map<string, UnreadMail>();
  // Read from twice as far as a mail is still tried, so its first tries are counted until its last one is too old:
  // counted from the same day, a mail left as failed would get tries again as the first ones left the 30 days.
  for (const r of store.journal.automationRunsSince(automation, since - AGAIN.days * DAY_MS)) {
    const mail = parsed(r.fields)?.id;
    if (typeof mail !== "string") continue;
    // One a restart cut read nothing: what the mail was left as stays.
    if (r.state === "interrupted") continue;
    const tries = last.get(mail)?.tries ?? 0;
    // In the order they were asked, so what stays is each mail's last run.
    last.delete(mail);
    if (r.state !== "failed") continue;
    const why = whyOf(r.error);
    if (!why) continue;
    const alone = r.startedBy === "schedule" && r.retryOf === null;
    const n = why === "room" || !alone || r.at < from ? tries : tries + 1;
    const at = r.ended ?? r.at;
    const after = why === "answer" ? at + Math.max(1, n) * AGAIN.waitMs : 0;
    last.set(mail, { mail, why, tries: n, at: r.at, after });
  }
  return [...last.values()].filter(
    (m) => m.at >= since && (m.why === "room" || m.tries < AGAIN.tries),
  );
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
