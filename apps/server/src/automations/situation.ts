/**
 * «Cuando empieza o acaba una situación» on the server (docs/llamadas.md §12, D-127): one of his situations began or ended
 * (situations.ts keeps them), and each published, switched on automation that waits for that, on that day and hour, starts:
 * the first time of each day only, since a car is joined again after every stop. When it was is told, for his phone may
 * have had no network: past `GRACE_MS`, as a «Programada»'s hour, it does not run and «Ejecuciones» says so.
 */
import {
  type Box,
  onlyOf,
  parseAutomation,
  SCHEDULE_DAYS,
  SITUATION_TYPE,
  situationOf,
  situationStarts,
  situationsIn,
} from "@boni/automations";
import { fromLocal, MS_DAY, toLocal, weekday } from "@boni/calendar";
import type { AutomationRunRow, UserStore } from "@boni/store";
import { type EventSign, eventsRead, keepEvents, type Stretch } from "../signTimes.ts";
import { noteNotSo } from "../situationHabits.ts";
import {
  type Device,
  endedByHour,
  eventSigns,
  forgetRuns,
  lookAtSigns,
  madeByAutomation,
  noteSign,
  onOrJust,
  saidByOthers,
  sayByHand,
  situationRings,
  type Turn,
  whatBegan,
} from "../situations.ts";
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
  { read, ...o }: { now: number; zone: string; read?: ReadCalendar },
): Promise<{ ok: true } | { gone: true } | "bad"> {
  const { sign, state, ago, still } = (body ?? {}) as Record<string, unknown>;
  if (still !== undefined && still !== true) return "bad";
  if (typeof sign !== "string" || (state !== "began" && state !== "ended")) return "bad";
  if (typeof ago !== "number" || !(ago >= 0 && ago <= (still ? STILL_AGO : MOST_AGO))) return "bad";
  const at = o.now - ago;
  // A phone tells what it kept as soon as the server is back: what his calendars say then goes with it, not after.
  if (read && !eventsRead(store)) await readCalendars(store, o.now, read);
  await Promise.all(endDue(store, o));
  const turns = noteSign(store, me, sign, state, { at, now: o.now, still: still === true });
  if (!turns) return { gone: true };
  await Promise.all(turns.flatMap((t) => situationChanged(store, { ...o, ...t })));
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
  if (r.notSo) noteNotSo(store, id);
  if (r.counts) await Promise.all(situationChanged(store, { ...o, id, when: r.counts, at: o.now }));
  return "ok";
}

/** What his calendars have from a moment to another, for some signs (happening.ts). */
export type ReadCalendar = (
  signs: readonly EventSign[],
  from: number,
  to: number,
) => Promise<ReadonlyMap<string, readonly Stretch[] | null>>;

/**
 * Each minute (scheduler.ts): those whose hour has passed end, what the clock and the calendar begin or end does, and
 * what is old is forgotten. The calendar is read only for a sign that looks at it.
 */
export function situationsTick(
  store: UserStore,
  o: { now: number; zone: string; box?: Box },
  read?: ReadCalendar,
): Promise<unknown>[] {
  forgetBegun(store, o.now);
  if (!read || !eventSigns(store).length) return endDue(store, o);
  return [readCalendars(store, o.now, read).then(() => Promise.all(endDue(store, o)))];
}
async function readCalendars(store: UserStore, now: number, read: ReadCalendar): Promise<void> {
  const signs = eventSigns(store);
  if (!signs.length) return;
  const [from, to] = [now - MS_DAY, now + MS_DAY];
  // Not read this time: what was known of the next day still holds.
  const none = () => new Map(signs.map((x) => [x.id, null]));
  keepEvents(store, { from, to, of: await read(signs, from, to).catch(none) });
}
const endDue = (store: UserStore, o: { now: number; zone: string; box?: Box }) =>
  [...endedByHour(store, o.now), ...lookAtSigns(store, o.now)].flatMap((t) =>
    situationChanged(store, { ...o, ...t }),
  );

/** Runs that began by a situation a month ago, or by one that is gone, no longer say so; one still open waits for its end. */
export const forgetBegun = (store: UserStore, now: number): void =>
  forgetRuns(store, now, (run) => store.journal.forgetWhatStarted(run));

/** What began or ended by an automation of his (situationPort.ts), once its step is over: what waits for that starts. */
export const turnsStart = (
  store: UserStore,
  turns: readonly Turn[],
  o: { now: number; zone: string; box?: Box },
): Promise<unknown>[] => turns.flatMap((t) => situationChanged(store, { ...o, ...t }));

/** One began or ended: each automation that waits for that starts. */
function situationChanged(
  store: UserStore,
  o: Turn & { now: number; zone: string; box?: Box },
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
      // «Solo si también está en curso…»: by bus it does not start, and the first time of that day is still to come.
      const only = onlyOf(s);
      if (only && !onOrJust(store, only, at, o.now)) return [];
      if (store.journal.situationStarted(a.id, s.id, from, to)) return [];
      return (
        startBySituation(store, a.id, s.id, at, {
          ...o,
          situation: {
            situation: o.id,
            ...(o.auto || (only && madeByAutomation(store, only)) ? { auto: true } : {}),
            ...(o.outside || (only && saidByOthers(store, only, at)) ? { outside: true } : {}),
          },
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
    return doc?.steps.some((s) => situationsIn(s).includes(id)) ? [doc.name] : [];
  });
}

/** What the run of a situation waited for, by the version that it runs; null when it cannot be told, or for any other run. */
export function situationOfRun(store: UserStore, r: AutomationRunRow) {
  const step = triggerOf(store, r);
  return step ? situationOf(step) : null;
}
function triggerOf(store: UserStore, r: AutomationRunRow) {
  if (r.startedBy !== SITUATION_TYPE) return null;
  const v = r.version === null ? null : store.journal.automationVersion(r.automation, r.version);
  return (v && parseAutomation(JSON.parse(v.doc)).steps.find((s) => s.id === r.trigger)) || null;
}
/**
 * Whether what started a run may still make his phone ring (D-127): his situations may have another sign since. Never one
 * that an automation had begun (D-180).
 */
export function runMayRing(store: UserStore, run: string): boolean {
  const r = store.journal.automationRun(run);
  if (r?.startedBy !== SITUATION_TYPE) return true;
  const step = triggerOf(store, r);
  if (whatBegan(store, run)?.auto) return false;
  return !!step && situationsIn(step).every((id) => situationRings(store, id));
}
