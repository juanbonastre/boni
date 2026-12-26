/**
 * What an editor still owed the server as its account left (A-61, task 328): signed out, or its session closed from
 * elsewhere, before the save arrived. Kept on the device, unseen, for that account alone; opening the automation again
 * goes on with it, and «Nueva» with one that was not made yet.
 */
import type { Automation } from "@boni/automations";
import type { Opened } from "./client.ts";
import { change, clashed, type EditorState, openedEditor, sameDraft } from "./state.ts";

export interface LeftDraft {
  /** The word its making goes with (`NewDraft`), so sent again it is the same one. */
  once: string;
  /** The version of the server's it was written over. */
  rev: number;
  draft: Automation;
  places: EditorState["places"];
  asked: boolean;
  /** Those sent whose answer never came: the server may have one, which is nobody else's. */
  unanswered: Automation[];
  /** The editor that left it: only that one says later what became of it. */
  by: string;
}
/** One not made yet, by its word: there may be several, each trying to be made as he went on with another. */
const NEW = "new:";
type Left = Record<string, LeftDraft>;

const keyOf = (user: string) => `boni:automations:left:${user}`;
function read(user: string): Left {
  try {
    const k = JSON.parse(localStorage.getItem(keyOf(user)) ?? "null");
    return k && typeof k === "object" && !Array.isArray(k) ? k : {};
  } catch {
    return {};
  }
}

/** Kept for `user`; null: it is its editor's again, or the server has it. `once`: the word of one not made yet. */
export function keepLeft(user: string, id: string | null, once: string, d: LeftDraft | null): void {
  const { [id ?? NEW + once]: _was, ...rest } = read(user);
  const all = d ? { ...rest, [id ?? NEW + once]: d } : rest;
  try {
    if (Object.keys(all).length) localStorage.setItem(keyOf(user), JSON.stringify(all));
    else localStorage.removeItem(keyOf(user));
  } catch {}
}
/** What became of what the editor `d.by` left, known after its account had: not once it is another editor's. */
export function amendLeft(
  user: string,
  id: string | null,
  once: string,
  by: string,
  d: LeftDraft | null,
) {
  if (read(user)[id ?? NEW + once]?.by === by) keepLeft(user, id, once, d);
}
/** The one `by` left unmade was made after all, as `id`: what it still owes goes with that. */
export function madeLeft(user: string, once: string, by: string, id: string) {
  const d = read(user)[NEW + once];
  if (d?.by !== by) return;
  keepLeft(user, null, once, null);
  keepLeft(user, id, once, d);
}
/** The editors that may owe something: open, or closed with a save that did not arrive and is tried again. */
const editors = new Set<() => void>();
/** `keep` is called as the account leaves, to keep what the editor owes; until the answer is called. */
export function onLeaving(keep: () => void): () => void {
  editors.add(keep);
  return () => void editors.delete(keep);
}
/** The account leaves this window: each editor keeps what it owes at once, since the window may close. */
export function editorsLeft(): void {
  for (const keep of editors) keep();
  editors.clear();
}
export function leftOf(user: string, id: string | null): LeftDraft | null {
  const all = read(user);
  const d = all[id ?? Object.keys(all).find((k) => k.startsWith(NEW)) ?? ""];
  return d && Array.isArray(d.draft?.steps) ? d : null;
}
/** The automations `user` left with something the server does not have (null: one not made yet), with their names. */
export const allLeft = (user: string): { id: string | null; name: string }[] =>
  Object.entries(read(user)).map(([id, d]) => ({
    id: id.startsWith(NEW) ? null : id,
    name: d.draft?.name ?? "",
  }));

/** What an editor owes, to be kept; null when the server has it all. */
export const owedOf = (
  s: EditorState | null,
  once: string,
  unanswered: readonly Automation[],
  by: string,
): LeftDraft | null =>
  s && (s.owed.draft || s.owed.places.length > 0) && s.save !== "gone"
    ? {
        once,
        rev: s.rev,
        draft: s.draft,
        places: s.places,
        asked: s.asked,
        unanswered: [...unanswered],
        by,
      }
    : null;

/**
 * The automation as the server has it now, with what was left of it over it: owed again, or his to decide when somebody
 * changed it meanwhile.
 */
export function withLeft(now: Opened, left: LeftDraft): EditorState {
  const opened = openedEditor(now);
  const mine = change(opened, { draft: left.draft, places: { ...opened.places, ...left.places } });
  if (mine === opened || sameDraft(left.draft, now.automation)) return mine;
  const known = now.rev === left.rev || left.unanswered.some((d) => sameDraft(d, now.automation));
  return known ? mine : clashed(mine, now.rev);
}
