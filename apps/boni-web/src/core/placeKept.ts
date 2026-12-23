/**
 * Where this tab is, for a reload to come back to it (task 225, problem 352): the screen on it and those before it, for
 * Back. In the tab's own storage, so two tabs keep each its own and a window opened anew starts as ever.
 */
import type { State } from "../store.ts";
import { type Place, viewKey } from "./places.ts";

const KEY = "boni:place";
interface Kept {
  user: string;
  at: Place;
  trail: readonly Place[];
}

/** An automation is not run again, and an empty canvas is not something to come back to. */
const still = (p: Place): Place => {
  if (p.view.kind !== "flows") return p;
  if (p.view.automation === null) return { ...p, view: { kind: "flows" } };
  return p.view.runs?.start
    ? { ...p, view: { ...p.view, runs: p.view.runs.run ? { run: p.view.runs.run } : {} } }
    : p;
};

export function keepPlace(s: Pick<State, "tab" | "view" | "trail" | "settings">, phone: boolean) {
  const at = still({ tab: s.tab, view: s.view, phone });
  const kept: Kept = { user: s.settings.user, at, trail: s.trail };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {}
}

export const forgetPlace = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
};

/** What `user` left in this tab; null when there is nothing to come back to. */
export function placeKept(user: string): Omit<Kept, "user"> | null {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Kept | null;
    if (!k || k.user !== user || !Array.isArray(k.trail)) return null;
    // Written by this code: read as it is, unless it cannot be read at all.
    for (const p of [k.at, ...k.trail]) viewKey(p.view);
    return { at: k.at, trail: k.trail };
  } catch {
    return null;
  }
}
