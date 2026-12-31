/**
 * «Cuando empieza o acaba una situación» on the server (docs/llamadas.md §12, D-127): one of his situations began or ended
 * (situations.ts keeps them), and each published, switched on automation that waits for that, on that day and hour, starts:
 * the first time of each day only, since a car is joined again after every stop. When it was is told, for his phone may
 * have had no network: past `GRACE_MS`, as a «Programada»'s hour, it does not run and «Ejecuciones» says so.
 */
import {
  type Box,
  parseAutomation,
  SCHEDULE_DAYS,
  SITUATION_TYPE,
  type SituationWhen,
  situationOf,
  situationStarts,
} from "@boni/automations";
import { fromLocal, MS_DAY, toLocal, weekday } from "@boni/calendar";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { type Device, endedByHour, forgetRuns, noteSign, sayByHand } from "../situations.ts";
import { publishedOf } from "./published.ts";
import { startBySituation } from "./runs.ts";

/** How late it may still run, as a «Programada» of each day. */
export const GRACE_MS = 3 * 60 * 60_000;

/** How long after it a device may still tell of its sign, and since when one that it repeats may go on. */
const MOST_AGO = MS_DAY;
const STILL_AGO = 366 * MS_DAY;

/**
 * One of his devices tells that a sign began or ended, `ago` milliseconds before; `still`, that it goes on as then, which
 * may be long ago. `gone`: it tells of no such sign.
 */
export async function toldSign(
  store: UserStore,
  me: Device,
  body: unknown,
  o: { now: number; zone: string },
): Promise<{ ok: true } | { gone: true } | "bad"> {
  const { sign, state, ago, still } = (body ?? {}) as Record<string, unknown>;
  if (still !== undefined && still !== true) return "bad";
  if (typeof sign !== "string" || (state !== "began" && state !== "ended")) return "bad";
  if (typeof ago !== "number" || !(ago >= 0 && ago <= (still ? STILL_AGO : MOST_AGO))) return "bad";
  const at = o.now - ago;
  await Promise.all(endDue(store, o));
  const of = noteSign(store, me, sign, state, { at, now: o.now, still: still === true });
  if (!of) return { gone: true };
  if (of.counts) await Promise.all(situationChanged(store, { ...o, id: of.id, when: state, at }));
  return { ok: true };
}

/** He begins or ends one with his hand (`sayByHand`), and what waits for that starts. */
export async function byHand(
  store: UserStore,
  id: string,
  said: unknown,
  o: { now: number; zone: string },
): Promise<"ok" | "bad" | "gone"> {
  await Promise.all(endDue(store, o));
  const r = sayByHand(store, id, said, o.now);
  if (typeof r === "string") return r;
  if (r.counts) await Promise.all(situationChanged(store, { ...o, id, when: r.counts, at: o.now }));
  return "ok";
}

/** Each minute (scheduler.ts): those whose hour has passed end, and what is old is forgotten. */
export function situationsTick(
  store: UserStore,
  o: { now: number; zone: string; box?: Box },
): Promise<unknown>[] {
  forgetBegun(store, o.now);
  return endDue(store, o);
}
const endDue = (store: UserStore, o: { now: number; zone: string; box?: Box }) =>
  endedByHour(store, o.now).flatMap(({ id, at }) =>
    situationChanged(store, { ...o, id, when: "ended", at }),
  );

/** Runs that began by a situation a month ago, or by one that is gone, no longer say so; one still open waits for its end. */
export const forgetBegun = (store: UserStore, now: number): void =>
  forgetRuns(store, now, (run) => store.journal.forgetWhatStarted(run));

function situationChanged(
  store: UserStore,
  o: { id: string; when: SituationWhen; at: number; now: number; zone: string; box?: Box },
): Promise<unknown>[] {
  const { at, zone } = o;
  const { day, minute } = toLocal(at, zone);
  const [from, to] = [fromLocal(day, 0, zone), fromLocal(day + 1, 0, zone)];
  const two = (n: number) => String(n).padStart(2, "0");
  const when = {
    id: o.id,
    when: o.when,
    day: SCHEDULE_DAYS[(weekday(day) + 6) % 7] as string,
    hour: `${two(Math.floor(minute / 60))}:${two(minute % 60)}`,
  };
  return store.journal.automations().flatMap((a) => {
    // What happened before it was published or turned on starts nothing.
    if (a.deleted || !a.enabled || a.published === null || at < (a.since ?? 0)) return [];
    const doc = publishedOf(store, a.id)?.automation;
    return (doc ? situationStarts(doc, when) : []).flatMap((s) => {
      if (store.journal.situationStarted(a.id, s.id, from, to)) return [];
      return (
        startBySituation(store, a.id, s.id, at, {
          ...o,
          situation: o.id,
          late: o.now - at > GRACE_MS,
        }) ?? []
      );
    });
  });
}

/** The names of the automations, published and turned on, that a situation starts. */
export function startedByIt(store: UserStore, id: string): string[] {
  return store.journal.automations().flatMap((a) => {
    if (a.deleted || !a.enabled || a.published === null) return [];
    const doc = publishedOf(store, a.id)?.automation;
    return doc?.steps.some((s) => situationOf(s)?.id === id) ? [doc.name] : [];
  });
}

/** What the run of a situation waited for, by the version that it runs; null when it cannot be told, or for any other run. */
export function situationOfRun(store: UserStore, r: AutomationRunRow) {
  if (r.startedBy !== SITUATION_TYPE) return null;
  const v = r.version === null ? null : store.journal.automationVersion(r.automation, r.version);
  const step = v && parseAutomation(JSON.parse(v.doc)).steps.find((s) => s.id === r.trigger);
  return step ? situationOf(step) : null;
}
