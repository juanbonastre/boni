/**
 * What «Nueva» holds before the server has it (docs/automatizaciones.md AU-61, AU-146): the first step or a template makes
 * the automation, and until its answer comes it is on this canvas alone. Kept in the tab's own storage, as what is written
 * of a function is (functionDrafts.ts), so a reload just then comes back to it (core/placeKept.ts); with the word it was
 * sent with (`once`), so sent again it is the same automation.
 */
import type { Automation } from "@boni/automations";
import type { EditorState } from "./state.ts";

export interface NewDraft {
  once: string;
  draft: Automation;
  places: EditorState["places"];
  /** What is left to choose is marked (AU-83), as a template leaves it. */
  asked: boolean;
}

const KEY = "boni:automation:new";

export function keepNew(user: string, kept: NewDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ user, ...kept }));
  } catch {}
}
/** With `once`, only the one that goes with that word: an earlier «Nueva» made late does not take away a later one's. */
export function forgetNew(once?: string): void {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { once?: string } | null;
    if (once === undefined || k?.once === once) sessionStorage.removeItem(KEY);
  } catch {}
}
/** What `user` had on the canvas of «Nueva» as this tab was reloaded; null when nothing. */
export function newKept(user: string): NewDraft | null {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as
      | (NewDraft & { user: string })
      | null;
    if (k?.user !== user || !Array.isArray(k.draft?.steps) || !k.draft.steps.length) return null;
    return { once: k.once, draft: k.draft, places: k.places ?? {}, asked: k.asked === true };
  } catch {
    return null;
  }
}
