/**
 * What the owner is doing, as situations of his own (docs/situaciones.md §4, D-127 and D-179): «En el coche», by the name
 * he gives it, and what tells that it begins and ends, its signs. None is there until he makes one, and no code knows any
 * by its name. Closed in code are only the kinds of sign. Two are told by a device of his and by no other, which never says
 * which car it is: `bluetooth`, it joins one of those he chose in it, and `place`, it is where he gave a name to. Two the
 * server works out by itself (signTimes.ts): `event`, one of his calendars has something then, and `hours`. What is kept
 * of a situation is how it stands, since when and when it last ended: never what went before, but in the runs that it
 * started.
 *
 * News come late and in any order. So nothing here goes by the order they arrive in: how the signs stood is worked out for
 * the moment something happened (`joinedAt`), and what is told is put there.
 */
import { randomUUID } from "node:crypto";
import type { SituationWhen } from "@boni/automations";
import { dayToIso, MS_DAY, toLocal } from "@boni/calendar";
import { LIVE, type UserStore } from "@boni/store";
import {
  type EventSign,
  eventsRead,
  type HoursSign,
  isServerSign,
  ownEventAt,
  readServerSign,
  type SignState,
  serverSignAt,
  serverSignTurns,
} from "./signTimes.ts";

const HOUR = 60 * 60_000;
export const SITUATION_LIMITS = { most: 30, name: 60, signs: 5, turns: 6 } as const;

/**
 * Whether there are situations at all (docs/situaciones.md §9): off until all that goes with them is in main, and then
 * turned on here for everyone. Off, the server is as before them: no route, no trigger, and nothing of them is looked at.
 */
export const SITUATIONS = { on: false };

const SETTING = "situations";
/** How each stands now, apart: the store leaves it out of its daily copies (`LIVE`), which would be a record of his days. */
const NOW = `${LIVE}situations`;
/** With nothing heard for so long of the device that tells of a sign, it is not known any more. */
const SILENT_MS = 12 * HOUR;
/** The furthest end he may give one begun by hand. */
const HAND_MOST_MS = 31 * MS_DAY;
/** How long a run says which situation it began by. */
const RUN_MS = 30 * MS_DAY;
/** How long after it ended a situation still counts for «o lo ha estado hace poco». */
export const JUST_MS = 30 * 60_000;
/** How long after a moment one that begins still counts as then: a phone sees that he has left some minutes off. */
const SOON_MS = 5 * 60_000;
/** Two news of a sign closer than this, both on or both off, are one told twice. */
const SAME_MS = 60_000;

export interface Device {
  id: string;
  name: string;
}
type DeviceSign =
  | { id: string; kind: "bluetooth"; device: Device }
  | { id: string; kind: "place"; device: Device; place: string };
type Sign = DeviceSign | EventSign | HoursSign;
/** What may make his phone ring (D-127): his hand, a device of his and the hours, never what others write or another automation. */
const RINGING: ReadonlySet<Sign["kind"]> = new Set(["bluetooth", "place", "hours"]);

/** What was last known of a sign: on or not, since when, the moment of that news, and when it was last heard of. */
interface Told extends SignState {
  at: number;
  heard: number;
}
interface Live {
  told: Record<string, Told>;
  /**
   * What he said with his hand, which counts before any sign: begun, until an hour or until he ends it; or ended, which
   * stays so until its signs say that it went and came back; `hour`: it ended at its hour, which says nothing against them.
   */
  hand?:
    | { on: true; since: number; at: number; until?: number }
    | { on: false; at: number; hour?: true };
  /**
   * What an automation of his said (D-180): begun, until an hour or until something ends it. It counts before the signs, and
   * his hand before it, so anything he says takes this away.
   */
  auto?: { since: number; at: number; until?: number };
  /** The last time that it went on by one, from when to when: news of its signs from then, told late, change nothing. */
  autoWas?: { from: number; to: number };
  /** What last began it, or ended it, was an automation: nothing that comes of that makes his phone ring. */
  made?: true;
  /** When it last began, and when it last ended; `from`: when that one had begun, if it is known. */
  began?: number;
  over?: number;
  from?: number;
  /** His «No es así», once its signs have gone off: until it begins after that, no end of it is one. */
  hushed?: number;
  /** How many times it began in an hour of the clock: too many, and it starts nothing until the next one. */
  turns?: { hour: number; n: number };
}
interface Kept {
  id: string;
  name: string;
  /** None: only his hand begins and ends it. */
  signs: Sign[];
  /** All of its signs at once; without it, one is enough. */
  every?: true;
}
type Situation = Kept & Live;

function listOf(store: UserStore): Situation[] {
  if (!SITUATIONS.on) return [];
  const now = read<Record<string, Live>>(store, NOW, {});
  const all = read<Kept[]>(store, SETTING, []);
  return Array.isArray(all) ? all.map((s) => ({ ...s, ...(now[s.id] ?? { told: {} }) })) : [];
}
function read<T>(store: UserStore, key: string, none: T): T {
  try {
    return (JSON.parse(store.setting(key) ?? "null") as T | null) ?? none;
  } catch {
    return none;
  }
}
const keep = (store: UserStore, all: Situation[]) =>
  store.setSetting(
    SETTING,
    JSON.stringify(
      all.map(({ id, name, signs, every }) => ({ id, name, signs, ...(every ? { every } : {}) })),
    ),
  );
const keepNow = (store: UserStore, all: Situation[]) =>
  store.setSetting(
    NOW,
    JSON.stringify(
      Object.fromEntries(
        all.map(({ id, told, hand, auto, autoWas, made, began, over, from, hushed, turns }) => [
          id,
          { told, hand, auto, autoWas, made, began, over, from, hushed, turns },
        ]),
      ),
    ),
  );

/** How a sign stood then by what is known of it: before its last change, the other way. */
const stoodAt = (t: Told, at: number): SignState =>
  t.since !== null && at < t.since ? { on: !t.on, since: null } : { on: t.on, since: t.since };
/** The same of one that has to be told: with nothing heard for long, nobody knows. */
const toldAt = (t: Told | undefined, at: number): SignState | null =>
  !t || at - t.heard > SILENT_MS ? null : stoodAt(t, at);
function signAt(store: UserStore, s: Situation, x: Sign, at: number): SignState | null {
  // A calendar that nobody can read is as it was, as a phone that says nothing.
  if (isServerSign(x)) return serverSignAt(store, x, at) ?? toldAt(s.told[x.id], at);
  // A place that he forgot is nowhere.
  if (x.kind === "place" && !store.observations.places().some((p) => p.id === x.place)) return null;
  return toldAt(s.told[x.id], at);
}

/**
 * What its signs say together at a moment: on or not, null when what is not known could change it, and since when. `as`:
 * for one of them, what it is taken as, or undefined. With no signs, there is nobody to say it.
 */
function joinedAt(
  store: UserStore,
  s: Situation,
  at: number,
  as?: (x: Sign, at: number) => SignState | null | undefined,
): { on: boolean | null; since: number | null } {
  if (!s.signs.length) return { on: false, since: null };
  const all = s.signs.map((x) => {
    const is = as?.(x, at);
    return is === undefined ? signAt(store, s, x, at) : is;
  });
  // One that is `decides` settles it alone; else, all of them have to be the other way.
  const decides = !s.every;
  const alone = all.filter((x) => x?.on === decides) as SignState[];
  const sides = alone.length ? alone : all;
  if (!alone.length && all.includes(null)) return { on: null, since: null };
  const when = sides.map((x) => (x as SignState).since);
  // Settled by one alone, since the first of them; by all at once, since the last.
  const pick = alone.length ? Math.min : Math.max;
  return {
    on: alone.length ? decides : !decides,
    since: when.includes(null) ? null : pick(...(when as number[])),
  };
}

interface Standing {
  /** Null: nobody knows. */
  on: boolean | null;
  since: number | null;
  by: "hand" | "automation" | "sign" | null;
  until: number | null;
}
/** How it stands, by his hand first, then by an automation of his and then by its signs. */
function standing(store: UserStore, s: Situation, now: number): Standing {
  const h = s.hand;
  const a = s.auto;
  if (a && (a.until === undefined || now < a.until))
    return { on: true, since: a.since, by: "automation", until: a.until ?? null };
  const said = joinedAt(store, s, now);
  // What he ended stays ended; but nobody knows what came after, once its device has said nothing for so long.
  const lost = said.on === null && h && now - h.at > SILENT_MS;
  if (h && !h.on && !lost) return { on: false, since: h.at, by: "hand", until: null };
  if (h?.on && (h.until === undefined || now < h.until))
    return { on: true, since: h.since, by: "hand", until: h.until ?? null };
  // Never on that anyone knows, or made with no sign: nobody says it.
  const by = said.on === null || !s.signs.length ? null : "sign";
  return { on: said.on, since: said.since, by, until: null };
}

/** Whether what a run of it waited for still holds: it began and goes on, or it ended and has not begun again. */
export function stillHolds(
  store: UserStore,
  of: { id: string; when: SituationWhen },
  now: number,
): boolean {
  const s = listOf(store).find((x) => x.id === of.id);
  return !!s && standing(store, s, now).on === (of.when === "began");
}

/**
 * «Solo si está en curso, o lo ha estado en los últimos 30 minutos», those before `at`, which may be told long after: one
 * that began later says nothing of then. Not known, it is not.
 */
export function onOrJust(store: UserStore, id: string, at: number, now: number): boolean {
  const s = listOf(store).find((x) => x.id === id);
  if (!s) return false;
  const { on, since } = standing(store, s, now);
  const by = (began: number | null | undefined) => (began ?? 0) <= at + SOON_MS;
  if (on && by(s.began !== undefined && s.began >= (s.over ?? 0) ? s.began : since)) return true;
  return s.over !== undefined && s.over >= at - JUST_MS && by(s.from);
}

/** Whether what goes on, or went on last, was begun by an automation of his. */
export const madeByAutomation = (store: UserStore, id: string): boolean =>
  listOf(store).some((s) => s.id === id && (!!s.auto || !!s.made));

/** Whether it is over, and by what an automation of his chose. */
export const endedByAutomation = (store: UserStore, id: string, now: number): boolean =>
  listOf(store).some((s) => s.id === id && !!s.made && standing(store, s, now).on === false);

const rings = (s: Situation) => s.signs.every((x) => RINGING.has(x.kind));
/** Whether what begins it may make his phone ring (`RINGING`); not one that is not there. */
export const situationRings = (store: UserStore, id: string): boolean =>
  listOf(store).some((s) => s.id === id && rings(s));

export const situationNames = (store: UserStore): { id: string; name: string; rings: boolean }[] =>
  listOf(store).map((s) => ({ id: s.id, name: s.name, rings: rings(s) }));

/** The ids of its signs, in their order; none of one that is not there. */
export const situationSigns = (store: UserStore, id: string): string[] =>
  listOf(store)
    .find((s) => s.id === id)
    ?.signs.map((x) => x.id) ?? [];

/** The named places that a sign is of: forgetting one takes its sign away. */
export const placesInUse = (store: UserStore): ReadonlySet<string> =>
  new Set(
    listOf(store).flatMap((s) => s.signs.flatMap((x) => (x.kind === "place" ? x.place : []))),
  );

/** The calendar's signs there are, for the server to look at them (automations/situation.ts). */
export const eventSigns = (store: UserStore): EventSign[] =>
  listOf(store).flatMap((s) => s.signs.flatMap((x) => (x.kind === "event" ? [x] : [])));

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
    /** How he took the calls of when each went on (situationHabits.ts), by its id. */
    calls?: Readonly<Record<string, object>>;
  },
) {
  const places = store.observations.places();
  return {
    situations: listOf(store).map((s) => ({
      id: s.id,
      name: s.name,
      every: !!s.every,
      ...standing(store, s, o.now),
      // Ended by him while its signs still say that it goes on: it begins again when they go and come back.
      waits:
        s.hand?.on === false && !s.hand.hour && !s.auto && joinedAt(store, s, o.now).on === true,
      // It began too many times this hour: it starts nothing until the next one.
      restless: tooMany(s, o.now),
      starts: o.starts(s.id),
      calls: o.calls?.[s.id] ?? null,
      signs: s.signs.map((x) => {
        const on = signAt(store, s, x, o.now)?.on ?? null;
        if (isServerSign(x)) return { ...x, on };
        return {
          id: x.id,
          kind: x.kind,
          on,
          device: x.device.name,
          here: x.device.id === o.me.id,
          reached: o.signedIn(x.device.id),
          // Null: he has forgotten it.
          ...(x.kind === "place" ? { place: places.find((p) => p.id === x.place) ?? null } : {}),
        };
      }),
    })),
  };
}

export type SituationRefusal = "bad" | "taken" | "full" | "gone";
/** A name of his, or why not; `but`: the one that has it already may keep it. */
function named(all: Situation[], name: unknown, but?: string): { name: string } | SituationRefusal {
  if (typeof name !== "string") return "bad";
  const said = name.replace(/\p{Cc}+/gu, " ").trim();
  if (!said || said.length > SITUATION_LIMITS.name) return "bad";
  const same = (x: string) => x.localeCompare(said, "es", { sensitivity: "base" }) === 0;
  return all.some((s) => s.id !== but && same(s.name)) ? "taken" : { name: said };
}

/**
 * The signs he leaves it with: one that it has by its id alone, as it was, whoever tells of it; and a new one whole. This
 * device tells of the new ones that a device tells of.
 */
function signsOf(
  store: UserStore,
  me: Device,
  body: unknown,
  was: readonly Sign[],
): Sign[] | "bad" {
  if (!Array.isArray(body) || body.length > SITUATION_LIMITS.signs) return "bad";
  const out: Sign[] = [];
  for (const b of body as (Record<string, unknown> | null)[]) {
    if (!b || typeof b !== "object") return "bad";
    const { id: same, kind, place, ...rest } = b;
    const more = Object.keys(rest).length > 0;
    const id = `g_${randomUUID()}`;
    if (same !== undefined) {
      const x = was.find((y) => y.id === same);
      if (!x || more || kind !== undefined || place !== undefined || out.includes(x)) return "bad";
      out.push(x);
    } else if (kind === "bluetooth" && !more && place === undefined)
      out.push({ id, kind, device: { id: me.id, name: me.name } });
    else if (kind === "place" && !more) {
      const is = store.observations.places().find((p) => p.id === place);
      if (!is) return "bad";
      out.push({ id, kind, device: { id: me.id, name: me.name }, place: is.id });
    } else {
      const x = place === undefined && readServerSign(kind, rest);
      if (!x) return "bad";
      out.push({ id, ...x });
    }
  }
  return out;
}

/** A new one. Gives its id. */
export function addSituation(
  store: UserStore,
  me: Device,
  body: unknown,
): { id: string } | SituationRefusal {
  const { name, signs: said = [], every, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (Object.keys(rest).length || (every !== undefined && typeof every !== "boolean")) return "bad";
  const all = listOf(store);
  const n = named(all, name);
  if (typeof n === "string") return n;
  const signs = signsOf(store, me, said, []);
  if (signs === "bad") return "bad";
  if (all.length >= SITUATION_LIMITS.most) return "full";
  const id = `s_${randomUUID()}`;
  keep(store, [...all, { id, ...n, signs, ...(every ? { every: true } : {}), told: {} }]);
  return { id };
}

/** Another name, other signs, or all of them needed or one enough. It neither begins nor ends by being changed. */
export function changeSituation(
  store: UserStore,
  me: Device,
  id: string,
  body: unknown,
): "ok" | SituationRefusal {
  const b = (body ?? {}) as Record<string, unknown>;
  const { name, signs: said, every, ...rest } = b;
  if (!Object.keys(b).length || Object.keys(rest).length) return "bad";
  if (every !== undefined && typeof every !== "boolean") return "bad";
  const all = listOf(store);
  const s = all.find((x) => x.id === id);
  if (!s) return "gone";
  if ("name" in b) {
    const n = named(all, name, id);
    if (typeof n === "string") return n;
    s.name = n.name;
  }
  if (said !== undefined) {
    const signs = signsOf(store, me, said, s.signs);
    if (signs === "bad") return "bad";
    s.signs = signs;
    s.told = Object.fromEntries(
      Object.entries(s.told).filter(([x]) => signs.some((y) => y.id === x)),
    );
  }
  if (every !== undefined) {
    if (every) s.every = true;
    else delete s.every;
  }
  keep(store, all);
  keepNow(store, all);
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
 * waits for its end starts. `notSo`: that is what he said, of its signs. `bad`, `gone`: refused.
 */
export function sayByHand(
  store: UserStore,
  id: string,
  said: unknown,
  now: number,
): { counts: SituationWhen | null; notSo?: true } | "bad" | "gone" {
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
  const was = standing(store, s, now);
  // Ended already, there or by its sign: his word changes nothing.
  if (!b.on && was.on === false) return { counts: null };
  noAuto(s, now);
  if (b.on) delete s.made;
  s.hand = b.on
    ? {
        on: true,
        since: was.on ? (was.since ?? now) : now,
        at: now,
        ...(typeof until === "number" ? { until } : {}),
      }
    : { on: false, at: now };
  const ended = !b.on && was.by === "hand";
  if (ended) ends(s, now);
  if (b.on && !was.on) begins(s, now);
  keepNow(store, all);
  if (b.on) return { counts: was.on ? null : "began" };
  return { counts: ended ? "ended" : null, ...(was.by === "sign" ? { notSo: true as const } : {}) };
}

/**
 * An automation of his says that one begins, until an instant or until something ends it, or that it is over (D-180). Gives
 * what that counts as, or null: nothing changed. What he began with his hand stays as he said it; and what something else
 * began is not an automation's to end.
 */
export function sayByAutomation(
  store: UserStore,
  id: string,
  said: { when: SituationWhen; until: number | null; test: boolean },
  now: number,
): { did: boolean; turns: Turn[] } | "gone" {
  // One whose hour has passed ends first, whoever began it.
  const late = said.test ? [] : endedByHour(store, now);
  const all = listOf(store);
  const s = all.find((x) => x.id === id);
  if (!s) return "gone";
  const was = standing(store, s, now);
  const began = said.when === "began";
  if (began ? was.by === "hand" && was.on : was.by !== "automation")
    return { did: false, turns: late };
  if (said.test) return { did: true, turns: [] };
  if (!began) {
    // Its calendar not read yet, the first look after ends it, if that does not say that it goes on.
    const wait = unread(store, s);
    if (wait && s.auto) s.auto.until = now;
    const turns = wait ? [] : autoOver(store, s, now, now);
    keepNow(store, all);
    return { did: true, turns: [...late, ...turns] };
  }
  s.auto = {
    since: was.on ? (was.since ?? now) : now,
    // Said again while it goes on by one, it is since the first.
    at: s.auto?.at ?? now,
    ...(said.until === null ? {} : { until: said.until }),
  };
  const turns = was.on ? [] : counted(s, [{ id, when: "began", at: now }], true);
  keepNow(store, all);
  return { did: true, turns: [...late, ...turns] };
}
/** Whether the server has started again and has not read yet the calendar that one of its signs looks at. */
const unread = (store: UserStore, s: Situation): boolean =>
  !eventsRead(store) && s.signs.some((x) => x.kind === "event");
/** What an automation said is over at `at`. */
function noAuto(s: Situation, at: number): void {
  if (s.auto) s.autoWas = { from: s.auto.at, to: at };
  delete s.auto;
}
/**
 * What an automation said is over at `at`, unless its signs say, as is known now, that it goes on: from then on it is as if
 * they had begun it. It ends when the automation chose, even if a sign had begun it, so that end rings no phone either.
 */
function autoOver(store: UserStore, s: Situation, at: number, now: number): Turn[] {
  noAuto(s, at);
  if (standing(store, s, now).on) {
    delete s.made;
    return [];
  }
  s.made = true;
  return counted(s, [{ id: s.id, when: "ended", at }], true);
}

/**
 * Those begun by hand or by an automation whose hour has passed: each ends then, unless its signs say that it goes on. Looked at before
 * anything else is told of one (situation.ts), so between two looks none is past its hour.
 */
export function endedByHour(store: UserStore, now: number): Turn[] {
  const all = listOf(store);
  const ended: Turn[] = [];
  let due = false;
  for (const s of all) {
    if (unread(store, s)) continue;
    if (s.auto?.until !== undefined && now >= s.auto.until) {
      due = true;
      ended.push(...autoOver(store, s, s.auto.until, now));
    }
    const h = s.hand;
    if (!h?.on || h.until === undefined || now < h.until) continue;
    due = true;
    if (joinedAt(store, s, now).on === true) delete s.hand;
    else {
      ends(s, h.until);
      s.hand = { on: false, at: h.until, hour: true };
      ended.push({ id: s.id, when: "ended", at: h.until });
    }
  }
  if (due) keepNow(store, all);
  return ended;
}

/** One begins or ends, at a moment that may be long before it is known. */
export interface Turn {
  id: string;
  when: SituationWhen;
  at: number;
  /** An automation of his had begun it: what starts by it rings no phone. */
  auto?: true;
  /** Its signs say it only by what others may have written: an automation that it starts says nothing of his situations. */
  outside?: true;
}

const tooMany = (s: Situation, at: number): boolean =>
  s.turns?.hour === Math.floor(at / HOUR) && s.turns.n > SITUATION_LIMITS.turns;

/** From the moment before to that one, by how it is joined then: it begins, it ends, or neither. */
function turnAt(on: (t: number) => boolean | null, t: number): SituationWhen | null {
  const [before, then] = [on(t - 1), on(t)];
  if (then === true && before !== true) return "began";
  return then === false && before === true ? "ended" : null;
}

/**
 * A sign that a device tells of went on or off at `at`, known at `now`. Gives what that counts as, for the situation: each time that,
 * with this news, it begins or ends from then to now, but those that were so without it. It may be another sign, on its
 * own since later, that made it begin or end. Nothing, when the others settle it the same either way, when it was not
 * known to go on and so does not end, or when his hand says otherwise. `still`: nothing happened, it is only repeated,
 * and what was lost is put right with nobody told.
 */
function turned(
  store: UserStore,
  s: Situation,
  x: DeviceSign,
  on: boolean,
  o: { at: number; now: number; still: boolean },
): Turn[] {
  const { at, now, still } = o;
  const told = s.told[x.id];
  // The same news again: its answer was lost.
  if (told?.on === on && told.since !== null && Math.abs(at - told.since) < SAME_MS) {
    told.heard = now;
    return [];
  }
  const was = (t: number) => toldAt(told, t);
  const newest = still ? toldAt(told, now)?.on !== on : !told || at >= told.at;
  const is = (t: number) => {
    // An end counts if it was known to go on then.
    if (t < at) return on ? { on: false, since: null } : was(t);
    return told && !newest && t >= (told.since ?? told.at) ? was(t) : { on, since: at };
  };
  const by = (side: typeof is) => (t: number) =>
    joinedAt(store, s, t, (y, m) => (y === x ? side(m) : undefined)).on;
  const later = s.signs.flatMap((y) => [
    s.told[y.id]?.since ?? at,
    ...(isServerSign(y) ? serverSignTurns(store, y, at, now).map((t) => t.at) : []),
  ]);
  const turns = [...new Set([at, ...later])]
    .filter((t) => t >= at && t <= now)
    .sort((a, b) => a - b)
    .flatMap((t): Turn[] => {
      const when = turnAt(by(is), t);
      return when && when !== turnAt(by(was), t) ? [{ id: s.id, when, at: t }] : [];
    });
  // A device tells of a beginning once: again, its end was lost, and this is another. An end again is the same one; and
  // only repeated, with none known before it, nobody knows when that was.
  const since = on ? at : told?.on === false ? told.since : still && !told ? null : at;
  if (newest || !told) s.told[x.id] = { on, since, at, heard: now };
  else told.heard = now;
  const { on: goes, since: from } = joinedAt(store, s, now);
  const left = byHisWord(s, turns, goes, at);
  // Another sign had it on since before his «No es así»: that is what he said no to, and it has not begun since.
  const no = s.hushed;
  if (!s.hand && no !== undefined && (s.began ?? 0) <= no && goes && from !== null && from <= no)
    s.hand = { on: false, at: no };
  if (!still) return left;
  // Only repeated, nobody is told; but since when it goes on is known.
  for (const t of left) {
    if (t.when === "began") delete s.made;
    (t.when === "began" ? begins : ends)(s, t.at);
  }
  return [];
}

/**
 * Those that his hand lets count, and whether his word is over: `on`, how its signs leave it, by news of `at`. Of what he
 * ended, only what begins after his word counts: what was on its way as he said it was there already.
 */
function byHisWord(s: Situation, turns: Turn[], on: boolean | null, at: number): Turn[] {
  const h = s.hand;
  if (h && !h.on) {
    const back = turns.some((t) => t.when === "began" && t.at > h.at);
    const gone = at > h.at && on === false;
    // What was begun by hand and reached its hour goes on by its signs, if they say so, whenever it is told.
    if (h.hour ? on === true : back || gone) delete s.hand;
    if (!h.hour && gone && !back) s.hushed = h.at;
  }
  if (h?.on || s.auto) return [];
  const { from, to } = s.autoWas ?? { from: 0, to: 0 };
  let live = !h;
  return turns.filter((t) => {
    if (t.at >= from && t.at < to) return false;
    if (h && t.at <= h.at) return false;
    live ||= t.when === "began";
    return live;
  });
}

/** Whether, without what others may have written, or what cannot be read of a calendar, its signs would not say it. */
function byOthers(store: UserStore, s: Situation, at: number): boolean {
  if (!s.signs.some((x) => x.kind === "event")) return false;
  const own = (x: Sign) =>
    x.kind === "event" ? ownEventAt(store, x, at) : signAt(store, s, x, at)?.on === true;
  return !(s.every ? s.signs.every(own) : s.signs.some(own));
}
/** What its signs began or ended, with whether others may have. */
const bySigns = (store: UserStore, s: Situation, turns: readonly Turn[]): Turn[] =>
  turns.map((t) =>
    byOthers(store, s, t.when === "began" ? t.at : t.at - 1) ? { ...t, outside: true } : t,
  );

/** It begins or ends then: kept for «Solo si también está en curso» (`onOrJust`). */
const begins = (s: Situation, at: number) => {
  s.began = Math.max(s.began ?? 0, at);
};
const ends = (s: Situation, at: number) => {
  if (at < (s.over ?? 0)) return;
  s.over = at;
  if (s.began !== undefined && s.began <= at) s.from = s.began;
  else delete s.from;
};
/**
 * Those of `turned` that may start something: none twice, and none of one that begins too many times in that hour. `made`:
 * an automation says it. News of before what came last do not change who that was.
 */
const counted = (s: Situation, turns: readonly Turn[], made = false): Turn[] =>
  turns.flatMap((t) => {
    if (t.at === (t.when === "began" ? s.began : s.over)) return [];
    if (t.when === "ended" && s.hushed !== undefined && (s.began ?? 0) <= s.hushed) return [];
    const last = t.at >= Math.max(s.began ?? 0, s.over ?? 0);
    if (made) s.made = true;
    else if (last) delete s.made;
    if (t.when === "ended") ends(s, t.at);
    else {
      begins(s, t.at);
      const hour = Math.floor(t.at / HOUR);
      if (s.turns?.hour === hour) s.turns.n++;
      else if (!s.turns || s.turns.hour < hour) s.turns = { hour, n: 1 };
    }
    return tooMany(s, t.at) ? [] : [{ ...t, ...(made ? { auto: true as const } : {}) }];
  });

/**
 * A sign of that device's began or ended at `at`, told at `now`: what begins or ends by it (`turned`), or null when this
 * device tells of no such sign. Told out of order (it had no network), the later moment says how it stands.
 */
export function noteSign(
  store: UserStore,
  me: Device,
  sign: string,
  state: SituationWhen,
  o: { at: number; now: number; still: boolean },
): Turn[] | null {
  const all = listOf(store);
  for (const s of all)
    for (const x of s.signs) {
      if (isServerSign(x) || x.id !== sign || x.device.id !== me.id) continue;
      if (x.kind === "place" && !store.observations.hasPlace(x.place)) return null;
      const turns = bySigns(store, s, counted(s, turned(store, s, x, state === "began", o)));
      keepNow(store, all);
      return turns;
    }
  return null;
}

/** Whether only what others may have written said, at that moment, that it was going on. */
export const saidByOthers = (store: UserStore, id: string, at: number): boolean =>
  listOf(store).some(
    (s) => s.id === id && !s.hand?.on && !s.auto && !s.made && byOthers(store, s, at),
  );

/** When each sign of the server was last looked at: what is written later into a time before it starts nothing. */
const looked = new WeakMap<UserStore, Map<string, number>>();
/** How often that is kept too (`Told.heard`), for a server that starts again. */
const KEEP_MS = 15 * 60_000;
/** What began or ended by the clock and the calendar since the last look, each at its moment. */
export function lookAtSigns(store: UserStore, now: number): Turn[] {
  const all = listOf(store);
  const seen = looked.get(store) ?? new Map<string, number>();
  looked.set(store, seen);
  const out: Turn[] = [];
  let changed = false;
  for (const s of all) {
    // Started again, its calendar has not been read yet: what the hours did meanwhile waits for it.
    if (unread(store, s)) continue;
    const moved = s.signs.flatMap((x) => {
      if (!isServerSign(x)) return [];
      const is = serverSignAt(store, x, now);
      const told = s.told[x.id];
      // Nobody can read that calendar now, or the clock was put back: as it was, and from then it is looked at later.
      if (!is || (told && now < told.at)) return [];
      if (!told) {
        // Made now: it neither begins nor ends by being made.
        s.told[x.id] = { ...is, at: now, heard: now };
        changed = true;
        return [];
      }
      let from = Math.max(seen.get(x.id) ?? told.heard, told.at);
      seen.set(x.id, now);
      let { on } = told;
      // The server was off for long: what passed more than a day ago starts nothing, and no more of a calendar is read.
      const back = now - MS_DAY;
      const then = from < back && serverSignAt(store, x, back);
      if (then) from = back;
      if (then && then.on !== on) {
        s.told[x.id] = { ...then, at: back, heard: now };
        on = then.on;
        changed = true;
      } else if (now - told.heard >= KEEP_MS) {
        told.heard = now;
        changed = true;
      }
      const turns = serverSignTurns(store, x, from, now).filter((t) => {
        if (t.on === on) return false;
        on = t.on;
        return true;
      });
      // What he wrote or took away in the calendar meanwhile: from now.
      if (is.on !== on) turns.push({ at: x.kind === "hours" ? (is.since ?? now) : now, on: is.on });
      return turns.map((t) => ({ x, ...t }));
    });
    // Moment by moment, each sign as its own changes leave it so far: two that change at once are one turn, or none.
    const soFar = (t: number) =>
      joinedAt(store, s, t, (x) => (isServerSign(x) ? toldAt(s.told[x.id], t) : undefined)).on;
    for (const at of [...new Set(moved.map((m) => m.at))].sort((a, b) => a - b)) {
      changed = true;
      const before = soFar(at - 1);
      for (const { x, on } of moved.filter((m) => m.at === at))
        s.told[x.id] = { on, since: at, at, heard: now };
      const then = soFar(at);
      const when = turnAt((t) => (t < at ? before : then), at);
      const turns: Turn[] = when ? [{ id: s.id, when, at }] : [];
      out.push(...bySigns(store, s, counted(s, byHisWord(s, turns, then, at))));
    }
  }
  if (changed) keepNow(store, all);
  return out;
}

/**
 * Which situation began each run (docs/situaciones.md §7), kept apart from the run so that it can be forgotten: with no
 * situation any more, or a month later, the run no longer says that one began it. Gives the runs to forget. A server of
 * before, with the situations off, forgets all that it finds in `situation-runs`, so it is kept by another name: gone back
 * to it and come here again, the first time of that day is still the first.
 */
const RUNS = "situations-began";
/** `auto`: an automation of his had begun it (D-180); `outside`: what made it go on is something that others write. */
export type Began = {
  run: string;
  situation: string;
  at: number;
  auto?: true;
  outside?: true;
};
const runsOf = (store: UserStore): Began[] => read<Began[]>(store, RUNS, []);
export function beganRun(store: UserStore, b: Began): void {
  store.setSetting(RUNS, JSON.stringify([...runsOf(store), b]));
}
/** What is still kept of the situation that began a run; null for any other run, and for one that has forgotten it. */
export const whatBegan = (store: UserStore, run: string): Began | null =>
  runsOf(store).find((b) => b.run === run) ?? null;
/** A run repeated is forgotten with the one it repeats. */
export function repeatedRun(store: UserStore, run: string, was: string): void {
  const b = runsOf(store).find((x) => x.run === was);
  if (b) beganRun(store, { ...b, run });
}
export function forgetRuns(store: UserStore, now: number, forget: (run: string) => boolean): void {
  const all = runsOf(store);
  if (!all.length) return;
  const there = new Set(listOf(store).map((s) => s.id));
  // Turned off, none is there, and none is gone.
  const is = (id: string) => !SITUATIONS.on || there.has(id);
  const left = all.filter((b) => (is(b.situation) && now - b.at < RUN_MS) || !forget(b.run));
  if (left.length < all.length) store.setSetting(RUNS, JSON.stringify(left));
}

/**
 * Those going on now, for who asks whether to interrupt him (intention.ts); one that nobody knows of is not among them.
 * `outside`: what says it is something that others write too, which may silence a notice and never hold it back. `auto`: an
 * automation of his says it, so no call may ring for it.
 */
export const goingOn = (
  store: UserStore,
  now: number,
): { id: string; name: string; since: number | null; outside: boolean; auto: boolean }[] =>
  listOf(store).flatMap((s) => {
    const { on, since, by } = standing(store, s, now);
    if (!on) return [];
    const outside = by === "sign" && byOthers(store, s, now);
    return [{ id: s.id, name: s.name, since, outside, auto: by === "automation" }];
  });
/**
 * A stretch of where he has been is gone for good, and with it what the runs of then said of it: those that a situation
 * with a place began (docs/situaciones.md §7). One still open forgets at its end.
 */
export function forgetStretch(
  store: UserStore,
  cut: { from: number; to: number },
  forget: (run: string) => boolean,
): void {
  const placed = new Set(
    listOf(store).flatMap((s) => (s.signs.some((x) => x.kind === "place") ? s.id : [])),
  );
  const left = runsOf(store).flatMap((b) => {
    if (!placed.has(b.situation) || b.at < cut.from || b.at >= cut.to) return [b];
    return forget(b.run) ? [] : [{ ...b, at: 0 }];
  });
  store.setSetting(RUNS, JSON.stringify(left));
}

// ---------------------------------------------------------------- what the chat knows of it (§7, D-180)

/** From when he let the models know what he is doing and, closed again, until when; none, never. */
const CHAT = "situations-chat";
interface ChatKnows {
  from: number;
  to?: number;
}

/** Whether the model of the chat is told what goes on: born closed, and his alone to open (Ajustes › Privacidad). */
export function chatKnows(store: UserStore): boolean {
  const c = SITUATIONS.on ? read<ChatKnows | null>(store, CHAT, null) : null;
  return !!c && c.to === undefined;
}
/** `{ chat }`: he opens it or closes it. */
export function setChatKnows(store: UserStore, body: unknown, now: number): "ok" | "bad" {
  const { chat, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (typeof chat !== "boolean" || Object.keys(rest).length) return "bad";
  if (chat === chatKnows(store)) return "ok";
  // From the first time: what was said then is closed by each time he closes it.
  const from = read<ChatKnows | null>(store, CHAT, null)?.from ?? now;
  store.setSetting(CHAT, JSON.stringify({ from, ...(chat ? {} : { to: now }) }));
  return "ok";
}
/** What goes on, by the names he gave and since when, as the chat's model gets it: never what tells of it, or where. */
export function doingNow(
  store: UserStore,
  now: number,
  zone: string,
): { name: string; since?: string }[] {
  if (!chatKnows(store)) return [];
  return goingOn(store, now).map(({ name, since }) => {
    if (!since) return { name };
    const at = toLocal(since, zone);
    const [h, m] = [at.minute / 60, at.minute % 60].map((n) =>
      String(Math.floor(n)).padStart(2, "0"),
    );
    return { name, since: `${dayToIso(at.day)} ${h}:${m}` };
  });
}
/** Whether this run may have been told what he was doing, and he has closed that since: what it said is told no more. */
export function toldBefore(store: UserStore, run: string): boolean {
  const c = read<ChatKnows | null>(store, CHAT, null);
  if (!c || chatKnows(store)) return false;
  const r = store.journal.run(run);
  // By all the time it took: one that waited its turn as he opened it was told.
  return !!r && (r.finished ?? c.from) >= c.from && r.started <= (c.to ?? r.started);
}
