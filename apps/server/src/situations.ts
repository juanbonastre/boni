/**
 * What the owner is doing, as situations of his own (docs/llamadas.md §12, D-127): «En el coche», by the name he gives it,
 * and what tells that it begins and ends, its sign. None is there until he makes one, and no code knows any by its name.
 * Closed in code are only the kinds of sign: `bluetooth`, a device of his joining others that he chose in it. Only that
 * device tells of its sign, by its session, and never which ones they are. What is kept of a situation is whether it is
 * going on and since when: never what went before, but in the runs that it started.
 */
import { randomUUID } from "node:crypto";
import type { SituationWhen } from "@boni/automations";
import { MS_DAY } from "@boni/calendar";
import { LIVE, type UserStore } from "@boni/store";

const HOUR = 60 * 60_000;
export const SIGN_KINDS = ["bluetooth"] as const;
export const SITUATION_LIMITS = { most: 30, name: 60 } as const;

/**
 * Whether there are situations at all (docs/situaciones.md §9): off until all that goes with them is in main, and then
 * turned on here for everyone. Off, the server is as before them: no route, no trigger, and nothing of them is looked at.
 */
export const SITUATIONS = { on: false };

const SETTING = "situations";
/** How each stands now, apart: the store leaves it out of its daily copies (`LIVE`), which would be a record of his days. */
const NOW = `${LIVE}situations`;
/** With nothing heard for so long of the device that tells of it, it is not known any more. */
const SILENT_MS = 12 * HOUR;
/** The furthest end he may give one begun by hand. */
const HAND_MOST_MS = 31 * MS_DAY;
/** How long a run says which situation it began by. */
const RUN_MS = 30 * MS_DAY;

export interface Device {
  id: string;
  name: string;
}
interface Situation {
  id: string;
  name: string;
  /** None: only his hand begins and ends it. */
  signs: { id: string; kind: (typeof SIGN_KINDS)[number]; device: Device }[];
  /** What its sign says: going on or not, since when, the moment of that news, and when its device was last heard. */
  now?: { on: boolean; since: number | null; at: number; heard: number };
  /**
   * What he said with his hand, which counts before any sign: begun, until an hour or until he ends it; or ended, which
   * stays so until its sign goes and comes back; `hour`: it ended at its hour, which says nothing against its sign.
   */
  hand?:
    | { on: true; since: number; at: number; until?: number }
    | { on: false; at: number; hour?: true };
}

function listOf(store: UserStore): Situation[] {
  if (!SITUATIONS.on) return [];
  const now = read<Record<string, Pick<Situation, "now" | "hand">>>(store, NOW, {});
  const all = read<Situation[]>(store, SETTING, []);
  return Array.isArray(all) ? all.map((s) => ({ ...s, ...now[s.id] })) : [];
}
function read<T>(store: UserStore, key: string, none: T): T {
  try {
    return (JSON.parse(store.setting(key) ?? "null") as T | null) ?? none;
  } catch {
    return none;
  }
}
const keep = (store: UserStore, all: Situation[]) =>
  store.setSetting(SETTING, JSON.stringify(all.map(({ now, hand, ...s }) => s)));
const keepNow = (store: UserStore, all: Situation[]) =>
  store.setSetting(
    NOW,
    JSON.stringify(Object.fromEntries(all.map(({ id, now, hand }) => [id, { now, hand }]))),
  );

/** Whether its sign says that it goes on, and null when nobody knows. With no sign, there is nobody to say it. */
const signOn = (s: Situation, now: number): boolean | null => {
  if (!s.signs.length) return false;
  return !s.now || now - s.now.heard > SILENT_MS ? null : s.now.on;
};

interface Standing {
  /** Null: nobody knows. */
  on: boolean | null;
  since: number | null;
  by: "hand" | "sign" | null;
  until: number | null;
}
/** How it stands, by his hand first and then by its sign. */
function standing(s: Situation, now: number): Standing {
  const h = s.hand;
  // What he ended stays ended; but nobody knows what came after, once its device has said nothing for so long.
  const lost = signOn(s, now) === null && h && now - h.at > SILENT_MS;
  if (h && !h.on && !lost) return { on: false, since: h.at, by: "hand", until: null };
  if (h?.on && (h.until === undefined || now < h.until))
    return { on: true, since: h.since, by: "hand", until: h.until ?? null };
  const on = signOn(s, now);
  const known = on !== null && !!s.now;
  return {
    on,
    since: known ? (s.now?.since ?? null) : null,
    by: known ? "sign" : null,
    until: null,
  };
}

/** Whether what a run of it waited for still holds: it began and goes on, or it ended and has not begun again. */
export function stillHolds(
  store: UserStore,
  of: { id: string; when: SituationWhen },
  now: number,
): boolean {
  const s = listOf(store).find((x) => x.id === of.id);
  return !!s && standing(s, now).on === (of.when === "began");
}

export const situationNames = (store: UserStore): { id: string; name: string }[] =>
  listOf(store).map(({ id, name }) => ({ id, name }));

/**
 * As «Ajustes» shows them. `signedIn`: whether that device still has a session, and so can tell; `starts`: the names of
 * the automations that a situation starts, said before he deletes it.
 */
export function situationsView(
  store: UserStore,
  o: {
    me: Device;
    now: number;
    signedIn: (device: string) => boolean;
    starts: (id: string) => string[];
  },
) {
  return {
    situations: listOf(store).map((s) => {
      return {
        id: s.id,
        name: s.name,
        ...standing(s, o.now),
        // Ended by him while its sign still says that it goes on: it begins again when that goes and comes back.
        waits: s.hand?.on === false && !s.hand.hour && signOn(s, o.now) === true,
        starts: o.starts(s.id),
        signs: s.signs.map((x) => ({
          id: x.id,
          kind: x.kind,
          device: x.device.name,
          here: x.device.id === o.me.id,
          reached: o.signedIn(x.device.id),
        })),
      };
    }),
  };
}

export type SituationRefusal = "bad" | "taken" | "full" | "gone";
const sign = (me: Device): Situation["signs"][number] => ({
  id: `g_${randomUUID()}`,
  kind: "bluetooth",
  device: { id: me.id, name: me.name },
});
/** A name of his, or why not; `but`: the one that has it already may keep it. */
function named(all: Situation[], name: unknown, but?: string): { name: string } | SituationRefusal {
  if (typeof name !== "string") return "bad";
  const said = name.replace(/\p{Cc}+/gu, " ").trim();
  if (!said || said.length > SITUATION_LIMITS.name) return "bad";
  const same = (x: string) => x.localeCompare(said, "es", { sensitivity: "base" }) === 0;
  return all.some((s) => s.id !== but && same(s.name)) ? "taken" : { name: said };
}

/** A new one, that this device tells of; `hand`: that only he begins and ends. Gives its id. */
export function addSituation(
  store: UserStore,
  me: Device,
  body: unknown,
): { id: string } | SituationRefusal {
  const b = (body ?? {}) as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== "name" && k !== "hand")) return "bad";
  if ("hand" in b && b.hand !== true) return "bad";
  const all = listOf(store);
  const n = named(all, b.name);
  if (typeof n === "string") return n;
  if (all.length >= SITUATION_LIMITS.most) return "full";
  const id = `s_${randomUUID()}`;
  keep(store, [...all, { id, ...n, signs: b.hand ? [] : [sign(me)] }]);
  return { id };
}

/** Another name, or its sign told by this device from now on, in the place of the one that did (`here`). */
export function changeSituation(
  store: UserStore,
  me: Device,
  id: string,
  body: unknown,
): "ok" | SituationRefusal {
  const b = (body ?? {}) as Record<string, unknown>;
  const keys = Object.keys(b);
  if (!keys.length || keys.some((k) => k !== "name" && k !== "here")) return "bad";
  if ("here" in b && b.here !== true) return "bad";
  const all = listOf(store);
  const s = all.find((x) => x.id === id);
  if (!s) return "gone";
  if ("name" in b) {
    const n = named(all, b.name, id);
    if (typeof n === "string") return n;
    s.name = n.name;
  }
  if (b.here && !s.signs.some((x) => x.device.id === me.id)) {
    s.signs = [sign(me)];
    delete s.now;
    keepNow(store, all);
  }
  keep(store, all);
  return "ok";
}

/** Gone: nothing starts by it any more, and an automation that waits for it is not published until it has another. */
export function removeSituation(store: UserStore, id: string): boolean {
  const all = listOf(store);
  const left = all.filter((s) => s.id !== id);
  if (left.length === all.length) return false;
  keep(store, left);
  keepNow(store, left);
  return true;
}

/**
 * He says with his hand that one begins, until an instant or until he ends it, or that it does not go on. Gives what that
 * counts as: `null`, as nothing. Ending what its sign said («No es así») is no end: it was not going on, and nothing that
 * waits for its end starts. `bad`, `gone`: refused.
 */
export function sayByHand(
  store: UserStore,
  id: string,
  said: unknown,
  now: number,
): { counts: SituationWhen | null } | "bad" | "gone" {
  const b = (said ?? {}) as Record<string, unknown>;
  if (typeof b.on !== "boolean" || Object.keys(b).some((k) => k !== "on" && k !== "until"))
    return "bad";
  const { until } = b;
  if (until !== undefined) {
    if (!b.on || typeof until !== "number" || !Number.isFinite(until)) return "bad";
    if (until <= now || until > now + HAND_MOST_MS) return "bad";
  }
  const all = listOf(store);
  const s = all.find((x) => x.id === id);
  if (!s) return "gone";
  const was = standing(s, now);
  // Ended already, there or by its sign: his word changes nothing.
  if (!b.on && was.on === false) return { counts: null };
  s.hand = b.on
    ? {
        on: true,
        since: was.on ? (was.since ?? now) : now,
        at: now,
        ...(typeof until === "number" ? { until } : {}),
      }
    : { on: false, at: now };
  keepNow(store, all);
  if (b.on) return { counts: was.on ? null : "began" };
  return { counts: was.by === "hand" ? "ended" : null };
}

/**
 * Those begun by hand whose hour has passed: each ends then, unless its sign says that it goes on. Looked at before
 * anything else is told of one (situation.ts), so between two looks none is past its hour.
 */
export function endedByHour(store: UserStore, now: number): { id: string; at: number }[] {
  const all = listOf(store);
  const ended: { id: string; at: number }[] = [];
  let due = false;
  for (const s of all) {
    const h = s.hand;
    if (!h?.on || h.until === undefined || now < h.until) continue;
    due = true;
    if (signOn(s, now) === true) delete s.hand;
    else {
      s.hand = { on: false, at: h.until, hour: true };
      ended.push({ id: s.id, at: h.until });
    }
  }
  if (due) keepNow(store, all);
  return ended;
}

/**
 * A sign of that device's began or ended at `at`, told at `now`: the situation it is of and whether that counts as its
 * beginning or end (one that was not known to go on does not end, nor does his hand's), or null when this device tells of
 * no such sign. Told out of order (it had no network), the later moment says how it stands.
 * `still`: nothing happened, the device only repeats how it is: it was heard, and nothing begins or ends by it.
 */
export function noteSign(
  store: UserStore,
  me: Device,
  sign: string,
  state: SituationWhen,
  o: { at: number; now: number; still: boolean },
): { id: string; counts: boolean } | null {
  const all = listOf(store);
  const s = all.find((x) => x.signs.some((y) => y.id === sign && y.device.id === me.id));
  if (!s) return null;
  const { at, now } = o;
  const on = state === "began";
  // As it was when that happened, not when it is told: an end counts if it was known to go on then.
  const wasOn = signOn(s, at) === true;
  const newest = o.still ? signOn(s, now) !== on : !s.now || at >= s.now.at;
  // The device tells of a beginning once: again, its end was lost, and this is another. An end again is the same one; and
  // only repeated, with none known before it, nobody knows when that was.
  const since = on ? at : s.now?.on === false ? s.now.since : o.still && !s.now ? null : at;
  if (newest || !s.now) s.now = { on, since, at, heard: now };
  else s.now.heard = now;
  const h = s.hand;
  // Of what he ended, only what came after his word counts: what was on its way as he said it was there already.
  const after = !h || h.on || at > h.at;
  // What was begun by hand and reached its hour goes on by its sign, if that says so, whenever it is told.
  if (h && !h.on && (h.hour ? on : after)) delete s.hand;
  const counts = !o.still && !h?.on && (on ? after : !h && wasOn);
  keepNow(store, all);
  return { id: s.id, counts };
}

/**
 * Which situation began each run (docs/situaciones.md §7), kept apart from the run so that it can be forgotten: with no
 * situation any more, or a month later, the run no longer says that one began it. Gives the runs to forget.
 */
const RUNS = "situation-runs";
type Began = { run: string; situation: string; at: number };
const runsOf = (store: UserStore): Began[] => read<Began[]>(store, RUNS, []);
export function beganRun(store: UserStore, b: Began): void {
  store.setSetting(RUNS, JSON.stringify([...runsOf(store), b]));
}
/** A run repeated is forgotten with the one it repeats. */
export function repeatedRun(store: UserStore, run: string, was: string): void {
  const b = runsOf(store).find((x) => x.run === was);
  if (b) beganRun(store, { ...b, run });
}
export function forgetRuns(store: UserStore, now: number, forget: (run: string) => boolean): void {
  const all = runsOf(store);
  if (!all.length) return;
  const there = new Set(listOf(store).map((s) => s.id));
  const left = all.filter((b) => (there.has(b.situation) && now - b.at < RUN_MS) || !forget(b.run));
  if (left.length < all.length) store.setSetting(RUNS, JSON.stringify(left));
}

/**
 * Those going on now, for who asks whether to interrupt him (intention.ts); one that nobody knows of is not among them.
 * `outside`: what says it is something that others write too, which may silence a notice and never hold it back.
 */
export const goingOn = (
  store: UserStore,
  now: number,
): { id: string; name: string; since: number | null; outside: boolean }[] =>
  listOf(store).flatMap((s) => {
    const { on, since } = standing(s, now);
    return on ? [{ id: s.id, name: s.name, since, outside: false }] : [];
  });
