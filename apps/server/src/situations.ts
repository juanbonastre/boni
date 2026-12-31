/**
 * What the owner is doing, as situations of his own (docs/llamadas.md §12, D-127): «En el coche», by the name he gives it,
 * and what tells that it begins and ends, its sign. None is there until he makes one, and no code knows any by its name.
 * Closed in code are only the kinds of sign: `bluetooth`, a device of his joining others that he chose in it. Only that
 * device tells of its sign, by its session, and never which ones they are. What is kept of a situation is whether it is
 * going on and since when: never what went before, but in the runs that it started.
 */
import { randomUUID } from "node:crypto";
import type { SituationWhen } from "@boni/automations";
import type { UserStore } from "@boni/store";

const HOUR = 60 * 60_000;
export const SIGN_KINDS = ["bluetooth"] as const;
export const SITUATION_LIMITS = { most: 30, name: 60 } as const;

/**
 * Whether there are situations at all (docs/situaciones.md §9): off until all that goes with them is in main, and then
 * turned on here for everyone. Off, the server is as before them: no route, no trigger, and nothing of them is looked at.
 */
export const SITUATIONS = { on: false };

const SETTING = "situations";
/** Going on with no news of it for so long, it is not known any more: its end was lost. */
const SILENT_MS = 12 * HOUR;

export interface Device {
  id: string;
  name: string;
}
interface Situation {
  id: string;
  name: string;
  signs: { id: string; kind: (typeof SIGN_KINDS)[number]; device: Device }[];
  /** As it was last told: going on or not, since when, and the moment of the last news. */
  now?: { on: boolean; since: number; heard: number };
}

function listOf(store: UserStore): Situation[] {
  if (!SITUATIONS.on) return [];
  try {
    const all = JSON.parse(store.setting(SETTING) ?? "[]") as unknown;
    return Array.isArray(all) ? (all as Situation[]) : [];
  } catch {
    return [];
  }
}
const keep = (store: UserStore, all: Situation[]) => store.setSetting(SETTING, JSON.stringify(all));

/** Whether it is going on, and null when nobody knows. */
const goingOn = (s: Situation, now: number): boolean | null =>
  !s.now || (s.now.on && now - s.now.heard > SILENT_MS) ? null : s.now.on;

/** Whether what a run of it waited for still holds: it began and goes on, or it ended and has not begun again. */
export function stillHolds(
  store: UserStore,
  of: { id: string; when: SituationWhen },
  now: number,
): boolean {
  const s = listOf(store).find((x) => x.id === of.id);
  return !!s && goingOn(s, now) === (of.when === "began");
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
      const on = goingOn(s, o.now);
      return {
        id: s.id,
        name: s.name,
        on,
        since: on === null ? null : (s.now?.since ?? null),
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

/** A new one, that this device tells of. Gives its id. */
export function addSituation(
  store: UserStore,
  me: Device,
  body: unknown,
): { id: string } | SituationRefusal {
  const b = (body ?? {}) as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== "name")) return "bad";
  const all = listOf(store);
  const n = named(all, b.name);
  if (typeof n === "string") return n;
  if (all.length >= SITUATION_LIMITS.most) return "full";
  const id = `s_${randomUUID()}`;
  keep(store, [...all, { id, ...n, signs: [sign(me)] }]);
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
  return true;
}

/**
 * A sign of that device's began or ended at `at`: the situation it is of and whether that counts as its beginning or end
 * (one that was not known to go on does not end), or null when this device tells of no such sign.
 * With one sign, the situation is as its sign. Told out of order (it had no network), the later moment says how it stands.
 */
export function noteSign(
  store: UserStore,
  me: Device,
  sign: string,
  state: SituationWhen,
  at: number,
): { id: string; counts: boolean } | null {
  const all = listOf(store);
  const s = all.find((x) => x.signs.some((y) => y.id === sign && y.device.id === me.id));
  if (!s) return null;
  const counts = state === "began" || goingOn(s, at) === true;
  if (!s.now || at >= s.now.heard) {
    // The device tells of a beginning once: again, its end was lost, and this is another. An end again is the same one.
    const on = state === "began";
    s.now = { on, since: !on && s.now && goingOn(s, at) === false ? s.now.since : at, heard: at };
    keep(store, all);
  }
  return { id: s.id, counts };
}
