/**
 * Where this tab is, for a reload to come back to it (task 225, problem 352): the screen on it and those before it, for
 * Back. In the tab's own storage, so two tabs keep each its own and a window opened anew starts as ever.
 */
import { newKept } from "../automations/newDraft.ts";
import type { State } from "../store.ts";
import { type Place, shownOnce, viewKey } from "./places.ts";

const KEY = "boni:place";
interface Kept {
  user: string;
  at: Place;
  trail: readonly Place[];
}

/** An automation is not run again nor opened on its cell, and an empty canvas is not something to come back to. */
const still = (p: Place): Place => {
  if (p.view.kind !== "flows") return p;
  if (p.view.automation === null) return { ...p, view: { kind: "flows" } };
  return { ...p, view: shownOnce(p.view) };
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
    // What was on the canvas of «Nueva» and the server may not have (AU-61): back to it, no longer empty.
    if (k.at.view.kind === "flows" && !k.at.phone && newKept(user))
      return { at: { ...k.at, view: { kind: "flows", automation: null } }, trail: k.trail };
    return { at: k.at, trail: k.trail };
  } catch {
    return null;
  }
}
