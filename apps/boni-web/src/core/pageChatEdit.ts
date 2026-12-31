/**
 * What is being changed of a page's chat in its block or its panel (AU-137, task 361): only what was touched, over what
 * the server says of it now, and whether it can be saved. The limits are the server's (`CHAT_SETTINGS`, `CHAT_LIMITS`).
 */
import type { PageChat } from "./agent.ts";

export const PAGE_CHAT_MAX = {
  name: 80,
  instructions: 4000,
  welcome: 400,
  buttons: 6,
  label: 40,
  text: 300,
} as const;

export type ChatLevel = "no" | "read" | "ask" | "own" | "closed";
export type ChatAbility = "figures" | "value" | "block";
export const CHAT_ABILITIES: readonly ChatAbility[] = ["figures", "value", "block"];

export interface PageChatEdit {
  /** The version it was started over: another one since is said, not gone over unseen. Never sent as a change. */
  base?: number;
  name?: string;
  instructions?: string;
  welcome?: string;
  buttons?: { label: string; text: string }[];
  sees?: Record<string, ChatLevel>;
  does?: ChatAbility[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const filled = (b: { label: string; text: string }) => ({
  label: b.label.trim(),
  text: b.text.trim(),
});

/** What of `edit` is not already so in the chat, as it is sent: null when nothing is. */
export function changesOf(chat: PageChat, edit: PageChatEdit | undefined): PageChatEdit | null {
  if (!edit) return null;
  const out: PageChatEdit = {};
  for (const k of ["name", "instructions", "welcome"] as const) {
    const v = edit[k]?.trim();
    if (v !== undefined && v !== chat[k]) out[k] = v;
  }
  if (edit.buttons) {
    // A row nobody wrote in is no button.
    const buttons = edit.buttons.map(filled).filter((b) => b.label || b.text);
    if (!same(buttons, chat.buttons)) out.buttons = buttons;
  }
  const sees = Object.entries(edit.sees ?? {}).filter(
    ([k, level]) => chat.sees?.find((x) => x.collection === k)?.level !== level,
  );
  if (sees.length) out.sees = Object.fromEntries(sees);
  if (edit.does) {
    const does = CHAT_ABILITIES.filter((x) => edit.does?.includes(x));
    if (!same(does, chat.does)) out.does = does;
  }
  return Object.keys(out).length ? out : null;
}

/** The levels its block offers for a collection: one its page no longer shows is given no more than it has. */
export function levelsOf(x: { level: ChatLevel; shown: boolean }): ChatLevel[] {
  const own: ChatLevel[] = x.level === "own" ? ["own"] : [];
  if (x.shown || x.level === "ask") return ["no", "read", "ask", ...own];
  return x.level === "read" ? ["no", "read"] : ["no", ...own];
}

/** Whether something it cannot go without is empty: the name, what it is for, or half a button. */
export const missing = (c: PageChatEdit): boolean =>
  c.name === "" || c.instructions === "" || !!c.buttons?.some((b) => !b.label || !b.text);

/** Whether what changed fits, by the server's limits: the ones over it say so beside their box. */
export function fits(c: PageChatEdit): boolean {
  const text = (v: string | undefined, max: number, empty = false) =>
    v === undefined || (v.length <= max && (empty || v.length > 0));
  return (
    text(c.name, PAGE_CHAT_MAX.name) &&
    text(c.instructions, PAGE_CHAT_MAX.instructions) &&
    text(c.welcome, PAGE_CHAT_MAX.welcome, true) &&
    (c.buttons ?? []).every(
      (b) => text(b.label, PAGE_CHAT_MAX.label) && text(b.text, PAGE_CHAT_MAX.text),
    )
  );
}
